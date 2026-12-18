import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import AccountHead from '@/models/AccountHead';
import Voucher from '@/models/Voucher';
import DailyCashClosing from '@/models/DailyCashClosing';
import { BankAccount, BankTransaction } from '@/models/BankAccount';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest } from '@/lib/auth';
import { ensureDefaultChartOfAccounts, postBalancedVoucher } from '@/lib/accounting';

const CASH_OPERATOR_ROLES = [
  'Branch Manager',
  'Operations In-Charge',
  'Treasurer',
  'Secretary',
  'Vice Chairman',
  'Chairman',
  'Super Admin',
];

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }

    await connectDB();
    await ensureDefaultChartOfAccounts();

    const { searchParams } = new URL(req.url);
    const todayKey = new Date().toISOString().slice(0, 10);
    const dateKey = (searchParams.get('date') || todayKey).trim();
    const branch = (searchParams.get('branch') || 'All').trim();

    const dayStart = new Date(`${dateKey}T00:00:00`);
    const dayEnd = new Date(`${dateKey}T23:59:59.999`);

    const cashHead = await AccountHead.findOne({ code: '1101' }).lean();
    const currentCashGL = cashHead?.balance || 0;

    // All posted vouchers touching 1101 from start of selected date onward
    const fromDayVouchers = await Voucher.find({
      status: 'posted',
      date: { $gte: dayStart },
      'entries.accountCode': '1101',
      ...(branch !== 'All' ? { branch } : {}),
    })
      .sort({ date: -1, createdAt: -1 })
      .lean();

    let netFromDayOnward = 0;
    let cashReceived = 0;
    let cashPaid = 0;
    let contraTransferIn = 0;
    let contraTransferOut = 0;

    const dayCashLedger: Array<{
      voucherId: string;
      voucherNo: string;
      date: Date;
      type: string;
      narration: string;
      sourceModule?: string;
      debit: number;
      credit: number;
      preparedBy: string;
      branch: string;
    }> = [];

    for (const v of fromDayVouchers) {
      let dayLineDebit = 0;
      let dayLineCredit = 0;
      for (const e of v.entries || []) {
        if (e.accountCode !== '1101') continue;
        const delta = (e.debit || 0) - (e.credit || 0);
        netFromDayOnward += delta;

        if (v.date >= dayStart && v.date <= dayEnd) {
          dayLineDebit += e.debit || 0;
          dayLineCredit += e.credit || 0;
          if (v.type === 'contra') {
            contraTransferIn += e.debit || 0;
            contraTransferOut += e.credit || 0;
          } else {
            cashReceived += e.debit || 0;
            cashPaid += e.credit || 0;
          }
        }
      }
      if (v.date >= dayStart && v.date <= dayEnd && (dayLineDebit > 0 || dayLineCredit > 0)) {
        dayCashLedger.push({
          voucherId: String(v._id),
          voucherNo: v.voucherNo,
          date: v.date,
          type: v.type,
          narration: v.narration,
          sourceModule: v.sourceModule,
          debit: dayLineDebit,
          credit: dayLineCredit,
          preparedBy: v.preparedBy,
          branch: v.branch,
        });
      }
    }

    const closingRecord = await DailyCashClosing.findOne({
      dateKey,
      branch: branch === 'All' ? 'Consolidated' : branch,
    }).lean();

    const prevClosing = await DailyCashClosing.findOne({
      dateKey: { $lt: dateKey },
      branch: branch === 'All' ? 'Consolidated' : branch,
    })
      .sort({ dateKey: -1 })
      .lean();

    const calculatedOpening = Math.round((currentCashGL - netFromDayOnward) * 100) / 100;
    const openingCash = prevClosing ? prevClosing.actualPhysicalCash : calculatedOpening;
    const netDayMovement =
      cashReceived + contraTransferIn - (cashPaid + contraTransferOut);
    const expectedClosing = Math.round((openingCash + netDayMovement) * 100) / 100;

    const closingHistory = await DailyCashClosing.find(
      branch !== 'All' ? { branch } : {}
    )
      .sort({ dateKey: -1 })
      .limit(20)
      .lean();

    const bankAccounts = await BankAccount.find({ status: 'active' }).sort({ bankName: 1 }).lean();

    return NextResponse.json({
      dateKey,
      branch,
      summary: {
        openingCash,
        cashReceived: Math.round(cashReceived * 100) / 100,
        cashPaid: Math.round(cashPaid * 100) / 100,
        contraTransferIn: Math.round(contraTransferIn * 100) / 100,
        contraTransferOut: Math.round(contraTransferOut * 100) / 100,
        expectedClosing,
        currentCashGL: Math.round(currentCashGL * 100) / 100,
        isDayClosed: Boolean(closingRecord),
      },
      closingRecord,
      dayCashLedger,
      closingHistory,
      bankAccounts,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to load cash ledger';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (!CASH_OPERATOR_ROLES.includes(sessionUser.role)) {
      return NextResponse.json(
        { error: 'Forbidden — insufficient role for Cash Management operations.' },
        { status: 403 }
      );
    }

    await connectDB();
    await ensureDefaultChartOfAccounts();

    const body = await req.json();
    const action = body.action as 'transfer' | 'close_day';
    const branch = String(body.branch || sessionUser.branch || 'Head Office (Dhaka)').trim();

    if (action === 'transfer') {
      const direction = body.direction as 'cash_to_bank' | 'bank_to_cash';
      const bankAccountId = String(body.bankAccountId || '');
      const amount = Math.round((Number(body.amount) || 0) * 100) / 100;
      const notes = String(body.notes || '').trim();
      const referenceNo = String(body.referenceNo || '').trim();

      if (!amount || amount <= 0) {
        return NextResponse.json({ error: 'Transfer amount must be greater than zero.' }, { status: 400 });
      }

      let targetBank = bankAccountId ? await BankAccount.findById(bankAccountId) : null;
      if (!targetBank) {
        const firstBank = await BankAccount.findOne({ status: 'active' });
        targetBank = firstBank;
      }

      const bankGlCode = targetBank?.accountCode || '1102';
      const bankHead = await AccountHead.findOne({ code: bankGlCode }).lean();
      const bankGlName = bankHead?.name || targetBank?.bankName || 'Bank Account - Dhaka Bank';
      const cashHead = await AccountHead.findOne({ code: '1101' }).lean();
      const cashBalance = cashHead?.balance || 0;

      if (direction === 'cash_to_bank') {
        if (cashBalance < amount) {
          return NextResponse.json(
            { error: `Insufficient Cash in Hand (৳${cashBalance.toLocaleString()}) for transfer of ৳${amount.toLocaleString()}.` },
            { status: 400 }
          );
        }

        const now = new Date();
        const voucher = await postBalancedVoucher({
          type: 'contra',
          date: now,
          entries: [
            {
              accountCode: bankGlCode,
              accountName: bankGlName,
              debit: amount,
              credit: 0,
              narration: `Cash deposited to ${bankGlName}${referenceNo ? ` (Ref: ${referenceNo})` : ''}`,
            },
            {
              accountCode: '1101',
              accountName: 'Cash in Hand',
              debit: 0,
              credit: amount,
              narration: 'Cash transfer out to bank',
            },
          ],
          narration: notes || `Contra: Cash in Hand transferred to ${bankGlName}`,
          preparedBy: sessionUser.name,
          makerId: sessionUser.id,
          approvedBy: sessionUser.name,
          approvedById: sessionUser.id,
          branch,
          status: 'posted',
          sourceModule: 'cash',
          sourceRef: referenceNo || undefined,
          paymentMethod: 'Bank Transfer',
          paymentReference: referenceNo || undefined,
        });

        if (targetBank) {
          targetBank.currentBalance = Math.round(((targetBank.currentBalance || 0) + amount) * 100) / 100;
          await targetBank.save();
          await BankTransaction.create({
            bankAccountId: targetBank._id,
            bankAccountNumber: targetBank.accountNumber,
            date: now,
            type: 'deposit',
            amount,
            balanceAfter: targetBank.currentBalance,
            counterAccountCode: '1101',
            referenceNo: referenceNo || voucher.voucherNo,
            voucherNo: voucher.voucherNo,
            description: notes || 'Cash deposited from Cash Counter',
            createdBy: sessionUser.name,
            branch,
          });
        }

        return NextResponse.json({ success: true, voucher }, { status: 201 });
      }

      if (direction === 'bank_to_cash') {
        if (targetBank && targetBank.currentBalance < amount) {
          return NextResponse.json(
            { error: `Insufficient balance in ${targetBank.bankName} (৳${targetBank.currentBalance.toLocaleString()}).` },
            { status: 400 }
          );
        }

        const now = new Date();
        const voucher = await postBalancedVoucher({
          type: 'contra',
          date: now,
          entries: [
            {
              accountCode: '1101',
              accountName: 'Cash in Hand',
              debit: amount,
              credit: 0,
              narration: `Cash withdrawn from ${bankGlName}`,
            },
            {
              accountCode: bankGlCode,
              accountName: bankGlName,
              debit: 0,
              credit: amount,
              narration: `Bank transfer out to Cash in Hand${referenceNo ? ` (Cheque/Ref: ${referenceNo})` : ''}`,
            },
          ],
          narration: notes || `Contra: Cash withdrawn from ${bankGlName} to Cash in Hand`,
          preparedBy: sessionUser.name,
          makerId: sessionUser.id,
          approvedBy: sessionUser.name,
          approvedById: sessionUser.id,
          branch,
          status: 'posted',
          sourceModule: 'cash',
          sourceRef: referenceNo || undefined,
          paymentMethod: 'Cash',
          paymentReference: referenceNo || undefined,
        });

        if (targetBank) {
          targetBank.currentBalance = Math.round(((targetBank.currentBalance || 0) - amount) * 100) / 100;
          await targetBank.save();
          await BankTransaction.create({
            bankAccountId: targetBank._id,
            bankAccountNumber: targetBank.accountNumber,
            date: now,
            type: 'withdrawal',
            amount,
            balanceAfter: targetBank.currentBalance,
            counterAccountCode: '1101',
            referenceNo: referenceNo || voucher.voucherNo,
            voucherNo: voucher.voucherNo,
            description: notes || 'Cash withdrawn for branch counter',
            createdBy: sessionUser.name,
            branch,
          });
        }

        return NextResponse.json({ success: true, voucher }, { status: 201 });
      }

      return NextResponse.json({ error: 'Invalid transfer direction.' }, { status: 400 });
    }

    if (action === 'close_day') {
      const dateKey = String(body.dateKey || new Date().toISOString().slice(0, 10)).trim();
      const targetBranch = branch === 'All' ? 'Consolidated' : branch;
      const actualCash = Math.round((Number(body.actualCash) || 0) * 100) / 100;
      const notes = String(body.notes || '').trim();

      if (actualCash < 0) {
        return NextResponse.json({ error: 'Actual physical cash count cannot be negative.' }, { status: 400 });
      }

      const existing = await DailyCashClosing.findOne({ dateKey, branch: targetBranch }).lean();
      if (existing) {
        return NextResponse.json(
          { error: `Daily cash book for ${dateKey} (${targetBranch}) is already closed by ${existing.closedBy}.` },
          { status: 409 }
        );
      }

      const dayStart = new Date(`${dateKey}T00:00:00`);
      const dayEnd = new Date(`${dateKey}T23:59:59.999`);
      const cashHead = await AccountHead.findOne({ code: '1101' }).lean();
      const currentCashGL = cashHead?.balance || 0;

      const fromDayVouchers = await Voucher.find({
        status: 'posted',
        date: { $gte: dayStart },
        'entries.accountCode': '1101',
        ...(targetBranch !== 'Consolidated' ? { branch: targetBranch } : {}),
      }).lean();

      let netFromDayOnward = 0;
      let cashReceived = 0;
      let cashPaid = 0;
      let cashTransferIn = 0;
      let cashTransferOut = 0;

      for (const v of fromDayVouchers) {
        for (const e of v.entries || []) {
          if (e.accountCode !== '1101') continue;
          netFromDayOnward += (e.debit || 0) - (e.credit || 0);
          if (v.date >= dayStart && v.date <= dayEnd) {
            if (v.type === 'contra') {
              cashTransferIn += e.debit || 0;
              cashTransferOut += e.credit || 0;
            } else {
              cashReceived += e.debit || 0;
              cashPaid += e.credit || 0;
            }
          }
        }
      }

      const prevClosing = await DailyCashClosing.findOne({
        dateKey: { $lt: dateKey },
        branch: targetBranch,
      })
        .sort({ dateKey: -1 })
        .lean();

      const openingCash = prevClosing
        ? prevClosing.actualPhysicalCash
        : Math.round((currentCashGL - netFromDayOnward) * 100) / 100;

      const expectedClosing =
        Math.round((openingCash + cashReceived + cashTransferIn - (cashPaid + cashTransferOut)) * 100) / 100;
      const variance = Math.round((actualCash - expectedClosing) * 100) / 100;

      const closing = await DailyCashClosing.create({
        dateKey,
        branch: targetBranch,
        openingCash,
        cashReceived: Math.round(cashReceived * 100) / 100,
        cashPayment: Math.round(cashPaid * 100) / 100,
        cashTransfersIn: Math.round(cashTransferIn * 100) / 100,
        cashTransfersOut: Math.round(cashTransferOut * 100) / 100,
        expectedClosingCash: expectedClosing,
        actualPhysicalCash: actualCash,
        variance,
        notes: notes || undefined,
        status: 'closed',
        closedBy: sessionUser.name,
        closedById: sessionUser.id,
        closedAt: new Date(),
      });

      await AuditLog.create({
        userId: sessionUser.id,
        userEmail: sessionUser.email,
        userRole: sessionUser.role,
        action: 'DAILY_CASH_CLOSED',
        resource: 'DailyCashClosing',
        resourceId: String(closing._id),
        outcome: 'success',
        details: `Closed Cash Book for ${dateKey} (${targetBranch}). Expected: ৳${expectedClosing}, Physical: ৳${actualCash}, Variance: ৳${variance}`,
        branch: targetBranch,
      });

      return NextResponse.json({ success: true, closing }, { status: 201 });
    }

    return NextResponse.json({ error: 'Unsupported Cash Management action.' }, { status: 400 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Cash operation failed';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
