import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import AccountHead from '@/models/AccountHead';
import { BankAccount, BankTransaction } from '@/models/BankAccount';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest, hasMinRole } from '@/lib/auth';
import { ensureDefaultChartOfAccounts, postBalancedVoucher } from '@/lib/accounting';

async function ensurePrimaryBankAccount(branch = 'Head Office (Dhaka)') {
  await ensureDefaultChartOfAccounts();
  const count = await BankAccount.countDocuments();
  if (count === 0) {
    const head1102 = await AccountHead.findOne({ code: '1102' }).lean();
    const initialBal = head1102?.balance || 0;
    await BankAccount.create({
      accountCode: '1102',
      bankName: 'Dhaka Bank PLC',
      branchName: 'Motijheel Corporate Branch',
      accountName: head1102?.name || 'Somity Primary Current Account',
      accountNumber: '0112-100045921',
      routingNo: '090274351',
      branch,
      openingBalance: initialBal,
      currentBalance: initialBal,
      statementBalance: initialBal,
      status: 'active',
    });
  }
}

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }

    await connectDB();
    await ensurePrimaryBankAccount();

    const { searchParams } = new URL(req.url);
    const bankAccountId = searchParams.get('bankAccountId') || '';
    const reconciledFilter = searchParams.get('reconciled') || 'all';
    const fromParam = searchParams.get('from');
    const toParam = searchParams.get('to');

    const accounts = await BankAccount.find().sort({ createdAt: 1 }).lean();

    const txQuery: Record<string, unknown> = {};
    if (bankAccountId && bankAccountId !== 'all') {
      txQuery.bankAccountId = bankAccountId;
    }
    if (reconciledFilter === 'true') txQuery.reconciled = true;
    if (reconciledFilter === 'false') txQuery.reconciled = false;
    if (fromParam || toParam) {
      const range: Record<string, Date> = {};
      if (fromParam) range.$gte = new Date(`${fromParam}T00:00:00`);
      if (toParam) range.$lte = new Date(`${toParam}T23:59:59.999`);
      txQuery.date = range;
    }

    const transactions = await BankTransaction.find(txQuery)
      .populate('bankAccountId', 'bankName accountNumber accountCode')
      .sort({ date: -1, createdAt: -1 })
      .limit(200)
      .lean();

    const totalBankBalance = accounts.reduce((s, a) => s + (a.currentBalance || 0), 0);
    const unreconciledCount = transactions.filter((t) => !t.reconciled).length;

    return NextResponse.json({
      accounts,
      transactions,
      summary: {
        totalBankBalance: Math.round(totalBankBalance * 100) / 100,
        activeAccountsCount: accounts.filter((a) => a.status === 'active').length,
        unreconciledCount,
      },
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to load bank accounts';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (!hasMinRole(sessionUser.role, 'Branch Manager')) {
      return NextResponse.json(
        { error: 'Forbidden — Branch Manager, Treasurer, or Executive role required.' },
        { status: 403 }
      );
    }

    await connectDB();
    await ensurePrimaryBankAccount();

    const body = await req.json();
    const action = String(body.action || '');
    const branch = String(body.branch || sessionUser.branch || 'Head Office (Dhaka)');
    const now = new Date();

    if (action === 'create_account') {
      if (!hasMinRole(sessionUser.role, 'Treasurer')) {
        return NextResponse.json(
          { error: 'Forbidden — Treasurer or higher role required to register new bank accounts.' },
          { status: 403 }
        );
      }

      const bankName = String(body.bankName || '').trim();
      const accountName = String(body.accountName || '').trim();
      const accountNumber = String(body.accountNumber || '').trim();
      const branchName = String(body.branchName || 'Main Branch').trim() || 'Main Branch';
      const routingNo = String(body.routingNo || body.routingNumber || '').trim();
      const openingBalance = Math.round((Number(body.openingBalance) || 0) * 100) / 100;

      if (!bankName || !accountName || !accountNumber) {
        return NextResponse.json(
          { error: 'Bank name, account title, and account number are required.' },
          { status: 400 }
        );
      }

      const duplicate = await BankAccount.findOne({ accountNumber }).lean();
      if (duplicate) {
        return NextResponse.json(
          { error: `Bank account number ${accountNumber} already exists.` },
          { status: 409 }
        );
      }

      // Generate next available 11xx Bank GL Head (1103..1199)
      const cashBankHeads = await AccountHead.find({ code: { $regex: '^11\\d+$' } })
        .sort({ code: -1 })
        .lean();
      const maxCodeNum = cashBankHeads
        .filter((h) => h.code !== '1100' && h.code !== '1101')
        .reduce((mx, h) => Math.max(mx, parseInt(h.code, 10) || 1102), 1102);
      const glAccountCode = String(maxCodeNum + 1);
      const glName = `Bank Account - ${bankName} (${accountNumber.slice(-4)})`;

      await AccountHead.create({
        code: glAccountCode,
        name: glName,
        group: 'Asset',
        type: 'detail',
        parentCode: '1100',
        balance: 0,
        status: 'active',
        isSystem: false,
      });

      const created = await BankAccount.create({
        accountCode: glAccountCode,
        bankName,
        branchName,
        accountName,
        accountNumber,
        routingNo: routingNo || undefined,
        branch,
        openingBalance,
        currentBalance: openingBalance,
        statementBalance: openingBalance,
        status: 'active',
      });

      if (openingBalance > 0) {
        const voucher = await postBalancedVoucher({
          type: 'journal',
          date: now,
          entries: [
            {
              accountCode: glAccountCode,
              accountName: glName,
              debit: openingBalance,
              credit: 0,
              narration: `Opening balance for ${bankName} (${accountNumber})`,
            },
            {
              accountCode: '3200',
              accountName: 'Retained Earnings',
              debit: 0,
              credit: openingBalance,
              narration: 'Opening equity offset for new bank account',
            },
          ],
          narration: `New Bank Account Opening Balance — ${bankName} (${accountNumber})`,
          preparedBy: sessionUser.name,
          makerId: sessionUser.id,
          approvedBy: sessionUser.name,
          approvedById: sessionUser.id,
          branch,
          status: 'posted',
          sourceModule: 'bank',
          sourceRef: accountNumber,
        });

        await BankTransaction.create({
          bankAccountId: created._id,
          bankAccountNumber: created.accountNumber,
          date: now,
          type: 'deposit',
          amount: openingBalance,
          balanceAfter: openingBalance,
          counterAccountCode: '3200',
          referenceNo: voucher.voucherNo,
          voucherNo: voucher.voucherNo,
          description: 'Initial opening bank balance',
          createdBy: sessionUser.name,
          branch,
        });
      }

      await AuditLog.create({
        userId: sessionUser.id,
        userEmail: sessionUser.email,
        userRole: sessionUser.role,
        action: 'BANK_ACCOUNT_CREATED',
        resource: 'BankAccount',
        resourceId: String(created._id),
        outcome: 'success',
        details: `Created Bank Account ${bankName} #${accountNumber} mapped to GL ${glAccountCode}`,
        branch,
      });

      return NextResponse.json({ success: true, account: created }, { status: 201 });
    }

    if (action === 'deposit' || action === 'withdrawal') {
      const bankAccountId = String(body.bankAccountId || '');
      const amount = Math.round((Number(body.amount) || 0) * 100) / 100;
      const referenceNo = String(body.referenceNo || '').trim();
      const narration = String(body.narration || '').trim();

      if (!bankAccountId || amount <= 0) {
        return NextResponse.json({ error: 'Valid bank account and positive amount required.' }, { status: 400 });
      }

      const bankAcc = await BankAccount.findById(bankAccountId);
      if (!bankAcc || bankAcc.status !== 'active') {
        return NextResponse.json({ error: 'Active bank account not found.' }, { status: 404 });
      }

      const bankHead = await AccountHead.findOne({ code: bankAcc.accountCode }).lean();
      const bankGlName = bankHead?.name || `${bankAcc.bankName} (${bankAcc.accountNumber})`;

      if (action === 'deposit') {
        const cashHead = await AccountHead.findOne({ code: '1101' }).lean();
        if ((cashHead?.balance || 0) < amount) {
          return NextResponse.json(
            { error: `Insufficient Cash in Hand (৳${(cashHead?.balance || 0).toLocaleString()}) to deposit.` },
            { status: 400 }
          );
        }

        const voucher = await postBalancedVoucher({
          type: 'contra',
          date: now,
          entries: [
            {
              accountCode: bankAcc.accountCode,
              accountName: bankGlName,
              debit: amount,
              credit: 0,
              narration: `Bank deposit into ${bankAcc.accountNumber}`,
            },
            {
              accountCode: '1101',
              accountName: 'Cash in Hand',
              debit: 0,
              credit: amount,
              narration: 'Cash deposited to bank',
            },
          ],
          narration: narration || `Bank Deposit: ${bankAcc.bankName} #${bankAcc.accountNumber}`,
          preparedBy: sessionUser.name,
          makerId: sessionUser.id,
          approvedBy: sessionUser.name,
          approvedById: sessionUser.id,
          branch,
          status: 'posted',
          sourceModule: 'bank',
          sourceRef: referenceNo || bankAcc.accountNumber,
          paymentMethod: 'Bank Transfer',
          paymentReference: referenceNo || undefined,
        });

        bankAcc.currentBalance = Math.round(((bankAcc.currentBalance || 0) + amount) * 100) / 100;
        await bankAcc.save();

        const tx = await BankTransaction.create({
          bankAccountId: bankAcc._id,
          bankAccountNumber: bankAcc.accountNumber,
          date: now,
          type: 'deposit',
          amount,
          balanceAfter: bankAcc.currentBalance,
          counterAccountCode: '1101',
          referenceNo: referenceNo || voucher.voucherNo,
          voucherNo: voucher.voucherNo,
          description: narration || `Cash deposit to ${bankAcc.bankName}`,
          createdBy: sessionUser.name,
          branch,
        });

        return NextResponse.json({ success: true, transaction: tx, voucher }, { status: 201 });
      }

      if (action === 'withdrawal') {
        if ((bankAcc.currentBalance || 0) < amount) {
          return NextResponse.json(
            { error: `Insufficient balance in ${bankAcc.bankName} (৳${(bankAcc.currentBalance || 0).toLocaleString()}).` },
            { status: 400 }
          );
        }

        const voucher = await postBalancedVoucher({
          type: 'contra',
          date: now,
          entries: [
            {
              accountCode: '1101',
              accountName: 'Cash in Hand',
              debit: amount,
              credit: 0,
              narration: `Cash received from ${bankAcc.bankName}`,
            },
            {
              accountCode: bankAcc.accountCode,
              accountName: bankGlName,
              debit: 0,
              credit: amount,
              narration: `Bank withdrawal from ${bankAcc.accountNumber}`,
            },
          ],
          narration: narration || `Bank Withdrawal: ${bankAcc.bankName} #${bankAcc.accountNumber}`,
          preparedBy: sessionUser.name,
          makerId: sessionUser.id,
          approvedBy: sessionUser.name,
          approvedById: sessionUser.id,
          branch,
          status: 'posted',
          sourceModule: 'bank',
          sourceRef: referenceNo || bankAcc.accountNumber,
          paymentMethod: 'Cash',
          paymentReference: referenceNo || undefined,
        });

        bankAcc.currentBalance = Math.round(((bankAcc.currentBalance || 0) - amount) * 100) / 100;
        await bankAcc.save();

        const tx = await BankTransaction.create({
          bankAccountId: bankAcc._id,
          bankAccountNumber: bankAcc.accountNumber,
          date: now,
          type: 'withdrawal',
          amount,
          balanceAfter: bankAcc.currentBalance,
          counterAccountCode: '1101',
          referenceNo: referenceNo || voucher.voucherNo,
          voucherNo: voucher.voucherNo,
          description: narration || 'Withdrawal to Cash in Hand',
          createdBy: sessionUser.name,
          branch,
        });

        return NextResponse.json({ success: true, transaction: tx, voucher }, { status: 201 });
      }
    }

    if (action === 'transfer') {
      const fromBankId = String(body.fromBankId || '');
      const toBankId = String(body.toBankId || '');
      const amount = Math.round((Number(body.amount) || 0) * 100) / 100;
      const referenceNo = String(body.referenceNo || '').trim();
      const narration = String(body.narration || '').trim();

      if (!fromBankId || !toBankId || fromBankId === toBankId || amount <= 0) {
        return NextResponse.json(
          { error: 'Select two distinct bank accounts and enter a positive transfer amount.' },
          { status: 400 }
        );
      }

      const [fromBank, toBank] = await Promise.all([
        BankAccount.findById(fromBankId),
        BankAccount.findById(toBankId),
      ]);
      if (!fromBank || !toBank) {
        return NextResponse.json({ error: 'Source or destination bank account not found.' }, { status: 404 });
      }
      if ((fromBank.currentBalance || 0) < amount) {
        return NextResponse.json(
          { error: `Insufficient funds in ${fromBank.bankName} (৳${(fromBank.currentBalance || 0).toLocaleString()}).` },
          { status: 400 }
        );
      }

      const [fromHead, toHead] = await Promise.all([
        AccountHead.findOne({ code: fromBank.accountCode }).lean(),
        AccountHead.findOne({ code: toBank.accountCode }).lean(),
      ]);

      const voucher = await postBalancedVoucher({
        type: 'contra',
        date: now,
        entries: [
          {
            accountCode: toBank.accountCode,
            accountName: toHead?.name || toBank.bankName,
            debit: amount,
            credit: 0,
            narration: `Bank transfer received from ${fromBank.bankName} (${fromBank.accountNumber})`,
          },
          {
            accountCode: fromBank.accountCode,
            accountName: fromHead?.name || fromBank.bankName,
            debit: 0,
            credit: amount,
            narration: `Bank transfer sent to ${toBank.bankName} (${toBank.accountNumber})`,
          },
        ],
        narration: narration || `Bank-to-Bank Transfer: ${fromBank.bankName} → ${toBank.bankName}`,
        preparedBy: sessionUser.name,
        makerId: sessionUser.id,
        approvedBy: sessionUser.name,
        approvedById: sessionUser.id,
        branch,
        status: 'posted',
        sourceModule: 'bank',
        sourceRef: referenceNo || `${fromBank.accountNumber}->${toBank.accountNumber}`,
        paymentMethod: 'Bank Transfer',
        paymentReference: referenceNo || undefined,
      });

      fromBank.currentBalance = Math.round(((fromBank.currentBalance || 0) - amount) * 100) / 100;
      toBank.currentBalance = Math.round(((toBank.currentBalance || 0) + amount) * 100) / 100;
      await Promise.all([fromBank.save(), toBank.save()]);

      await BankTransaction.create([
        {
          bankAccountId: fromBank._id,
          bankAccountNumber: fromBank.accountNumber,
          date: now,
          type: 'transfer_out',
          amount,
          balanceAfter: fromBank.currentBalance,
          counterAccountCode: toBank.accountCode,
          referenceNo: referenceNo || voucher.voucherNo,
          voucherNo: voucher.voucherNo,
          description: narration || `Transferred to ${toBank.bankName} #${toBank.accountNumber}`,
          createdBy: sessionUser.name,
          branch,
        },
        {
          bankAccountId: toBank._id,
          bankAccountNumber: toBank.accountNumber,
          date: now,
          type: 'transfer_in',
          amount,
          balanceAfter: toBank.currentBalance,
          counterAccountCode: fromBank.accountCode,
          referenceNo: referenceNo || voucher.voucherNo,
          voucherNo: voucher.voucherNo,
          description: narration || `Received from ${fromBank.bankName} #${fromBank.accountNumber}`,
          createdBy: sessionUser.name,
          branch,
        },
      ]);

      return NextResponse.json({ success: true, voucher }, { status: 201 });
    }

    return NextResponse.json({ error: 'Invalid bank management action.' }, { status: 400 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Bank operation failed';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (!hasMinRole(sessionUser.role, 'Treasurer')) {
      return NextResponse.json(
        { error: 'Forbidden — Treasurer or higher role required to reconcile bank statements.' },
        { status: 403 }
      );
    }

    await connectDB();
    const body = await req.json();
    const { bankAccountId, transactionIds, statementBalance, statementRef } = body;

    if (!bankAccountId || !Array.isArray(transactionIds) || transactionIds.length === 0) {
      return NextResponse.json(
        { error: 'Bank account ID and at least one transaction ID are required for reconciliation.' },
        { status: 400 }
      );
    }

    const now = new Date();
    await BankTransaction.updateMany(
      { _id: { $in: transactionIds }, bankAccountId },
      {
        $set: {
          reconciled: true,
          reconciledAt: now,
          reconciledBy: sessionUser.name,
          statementRef: String(statementRef || `REC-${now.toISOString().slice(0, 10)}`),
        },
      }
    );

    const bankAcc = await BankAccount.findById(bankAccountId);
    if (bankAcc) {
      bankAcc.lastReconciledAt = now;
      if (statementBalance !== undefined && statementBalance !== '') {
        bankAcc.statementBalance = Number(statementBalance) || 0;
      }
      await bankAcc.save();
    }

    await AuditLog.create({
      userId: sessionUser.id,
      userEmail: sessionUser.email,
      userRole: sessionUser.role,
      action: 'BANK_RECONCILED',
      resource: 'BankAccount',
      resourceId: String(bankAccountId),
      outcome: 'success',
      details: `Reconciled ${transactionIds.length} bank statement entries on ${bankAcc?.bankName || bankAccountId}. Ref: ${statementRef || 'N/A'}`,
      branch: sessionUser.branch,
    });

    return NextResponse.json({
      success: true,
      reconciledCount: transactionIds.length,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Bank reconciliation failed';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
