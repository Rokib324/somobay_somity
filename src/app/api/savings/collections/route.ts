import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/db';
import Collection, { type PaymentMethodType } from '@/models/Collection';
import DepositAccount from '@/models/DepositAccount';
import Member from '@/models/Member';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest, hasMinRole } from '@/lib/auth';
import { nextSequentialCode, isDuplicateKeyError } from '@/lib/sequence';
import { sendTransactionSms } from '@/lib/sms';
import {
  postBalancedVoucher,
  resolveCashOrBankHead,
  resolveDepositLiabilityHead,
} from '@/lib/accounting';

const ALLOWED_PAYMENT_METHODS: PaymentMethodType[] = [
  'Cash',
  'bKash',
  'Nagad',
  'Rocket',
  'Bank Transfer',
  'Card/POS',
  'Other Digital Payment',
];

function formatDateYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

export async function GET(req: NextRequest) {
  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    const memberId = (searchParams.get('memberId') || '').trim();
    const date = searchParams.get('date');
    const branch = searchParams.get('branch') || '';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(searchParams.get('limit') || '30', 10) || 30));

    // Member-specific query: returns last multi-account collection details + recent member collection history
    if (memberId) {
      if (!mongoose.Types.ObjectId.isValid(memberId)) {
        return NextResponse.json({ error: 'Invalid member ID' }, { status: 400 });
      }

      const recent = await Collection.find({ memberId, type: 'savings' })
        .sort({ date: -1, createdAt: -1 })
        .limit(20)
        .lean();

      let lastCollection = null;
      if (recent.length > 0) {
        const latest = recent[0];
        const batchDocs = latest.receiptNo
          ? await Collection.find({ memberId, type: 'savings', receiptNo: latest.receiptNo })
              .sort({ createdAt: 1 })
              .lean()
          : [latest];

        const items = batchDocs.map((doc) => ({
          accountId: doc.accountId ? String(doc.accountId) : '',
          accountNo: doc.accountNo,
          accountType: doc.accountType || 'Savings',
          amount: Number(doc.amount) || 0,
        }));

        lastCollection = {
          receiptNo: latest.receiptNo || latest.reference || `LEGACY-${String(latest._id).slice(-6).toUpperCase()}`,
          date: latest.date || latest.createdAt,
          paymentMethod: latest.paymentMethod || 'Cash',
          paymentReference: latest.paymentReference || '',
          collectedBy: latest.collectedBy,
          totalAmount:
            typeof latest.batchTotalAmount === 'number' && latest.batchTotalAmount > 0
              ? latest.batchTotalAmount
              : items.reduce((s, x) => s + x.amount, 0),
          items,
        };
      }

      return NextResponse.json({
        lastCollection,
        recentCollections: recent,
      });
    }

    const query: Record<string, unknown> = { type: 'savings' };
    if (branch) query.branch = branch;
    if (date) {
      const d = new Date(date);
      const next = new Date(d);
      next.setDate(next.getDate() + 1);
      query.date = { $gte: d, $lt: next };
    }

    const total = await Collection.countDocuments(query);
    const collections = await Collection.find(query)
      .sort({ date: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();

    const totalAgg = await Collection.aggregate([
      { $match: query },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);

    return NextResponse.json({
      collections,
      totalAmount: totalAgg[0]?.total ?? 0,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) },
    });
  } catch {
    return NextResponse.json({ error: 'Failed to fetch savings collections' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (!hasMinRole(sessionUser.role, 'Field Employee')) {
      return NextResponse.json(
        { error: 'Forbidden — authenticated cooperative staff required to post collections.' },
        { status: 403 }
      );
    }

    await connectDB();
    const body = await req.json();

    const memberId = String(body.memberId || '').trim();
    if (!memberId || !mongoose.Types.ObjectId.isValid(memberId)) {
      return NextResponse.json({ error: 'A valid Member ID is required.' }, { status: 400 });
    }

    // Normalize both multi-account `items[]` and legacy single `{ accountId, amount }`
    const rawItems: Array<{ accountId: string; amount: number }> = Array.isArray(body.items)
      ? body.items
      : body.accountId
      ? [{ accountId: String(body.accountId), amount: Number(body.amount) }]
      : [];

    if (rawItems.length === 0) {
      return NextResponse.json(
        { error: 'Select at least one active savings account and enter a positive collection amount.' },
        { status: 400 }
      );
    }

    // Deduplicate and validate account line items
    const seenAccountIds = new Set<string>();
    const items: Array<{ accountId: string; amount: number }> = [];
    for (const raw of rawItems) {
      const aid = String(raw.accountId || '').trim();
      const amt = Number(raw.amount);
      if (!aid || !mongoose.Types.ObjectId.isValid(aid)) {
        return NextResponse.json({ error: 'Invalid deposit account ID in selection.' }, { status: 400 });
      }
      if (seenAccountIds.has(aid)) {
        return NextResponse.json(
          { error: 'Duplicate account entry detected in the same collection batch.' },
          { status: 400 }
        );
      }
      if (!Number.isFinite(amt) || amt <= 0) {
        return NextResponse.json(
          { error: 'Each selected account collection amount must be greater than zero (BDT).' },
          { status: 400 }
        );
      }
      seenAccountIds.add(aid);
      items.push({ accountId: aid, amount: Math.round(amt * 100) / 100 });
    }

    const totalAmount = items.reduce((sum, item) => sum + item.amount, 0);
    if (totalAmount <= 0) {
      return NextResponse.json({ error: 'Total collection amount must be positive.' }, { status: 400 });
    }

    // Enforce user transaction limit if configured > 0
    if (sessionUser.transactionLimit && sessionUser.transactionLimit > 0 && totalAmount > sessionUser.transactionLimit) {
      return NextResponse.json(
        {
          error: `Total collection (৳ ${totalAmount.toLocaleString()}) exceeds your authorized single-transaction limit (৳ ${sessionUser.transactionLimit.toLocaleString()}).`,
        },
        { status: 403 }
      );
    }

    const paymentMethod = String(body.paymentMethod || 'Cash').trim();
    if (!ALLOWED_PAYMENT_METHODS.includes(paymentMethod as PaymentMethodType)) {
      return NextResponse.json({ error: `Unsupported payment method "${paymentMethod}".` }, { status: 400 });
    }

    const paymentReference = String(body.paymentReference || '').trim();
    if (paymentMethod !== 'Cash' && !paymentReference) {
      return NextResponse.json(
        { error: `Transaction/Reference ID is required for ${paymentMethod} payments.` },
        { status: 400 }
      );
    }

    const idempotencyKey = body.idempotencyKey ? String(body.idempotencyKey).trim() : '';
    if (idempotencyKey) {
      const existing = await Collection.findOne({ idempotencyKey }).lean();
      if (existing) {
        return NextResponse.json(
          {
            error: `Duplicate submission prevented — this collection was already processed under Receipt ${existing.receiptNo || existing.reference || ''}.`,
            duplicateReceiptNo: existing.receiptNo,
          },
          { status: 409 }
        );
      }
    }

    const member = await Member.findById(memberId).lean();
    if (!member) {
      return NextResponse.json({ error: 'Selected member not found.' }, { status: 404 });
    }
    if (member.status !== 'active') {
      return NextResponse.json(
        { error: `Member ${member.name} is "${member.status}". Only active members may post collections.` },
        { status: 400 }
      );
    }

    // Always use server-generated timestamp and authenticated collector identity
    const now = new Date();
    const receiptPrefix = `RCP-${formatDateYmd(now)}-`;
    const notes = String(body.notes || '').trim();

    interface ReceiptLineSummary {
      accountId: string;
      accountNo: string;
      accountType: string;
      previousBalance: number;
      collectedAmount: number;
      newBalance: number;
    }

    const runTransactionalSave = async (mongoSession?: mongoose.ClientSession) => {
      const receiptNo = await nextSequentialCode(Collection, 'receiptNo', receiptPrefix, 1001, 4);
      const lineSummaries: ReceiptLineSummary[] = [];

      for (const item of items) {
        const account = mongoSession
          ? await DepositAccount.findById(item.accountId).session(mongoSession)
          : await DepositAccount.findById(item.accountId);

        if (!account) {
          throw new Error(`Savings account (${item.accountId}) not found.`);
        }
        if (String(account.memberId) !== String(member._id)) {
          throw new Error(`Account ${account.accountNo} does not belong to member ${member.name}.`);
        }
        if (account.status !== 'active') {
          throw new Error(`Account ${account.accountNo} (${account.type}) is "${account.status}" and cannot accept deposits.`);
        }
        if (account.maxBalance && account.maxBalance > 0 && account.balance + item.amount > account.maxBalance) {
          throw new Error(
            `Deposit exceeds maximum allowed balance (৳ ${account.maxBalance.toLocaleString()}) on account ${account.accountNo}.`
          );
        }

        const previousBalance = Number(account.balance) || 0;
        const newBalance = previousBalance + item.amount;

        account.balance = newBalance;
        account.transactions = account.transactions || [];
        account.transactions.push({
          date: now,
          type: 'deposit',
          amount: item.amount,
          balance: newBalance,
          reference: receiptNo,
          collectedBy: sessionUser.name,
          paymentMethod,
          notes:
            notes ||
            `${paymentMethod}${paymentReference ? ` (Ref: ${paymentReference})` : ''} savings collection`,
        });

        // Reconcile pending/overdue/partial schedule rows forward cleanly without duplicating rows
        if (Array.isArray(account.schedule) && account.schedule.length > 0) {
          let toApply = item.amount;
          const sorted = [...account.schedule].sort((a, b) => a.installmentNo - b.installmentNo);
          for (const row of sorted) {
            if (toApply <= 0) break;
            if (row.status === 'paid') continue;
            const remainingForRow = Math.max(0, (row.amount || 0) - (row.paidAmount || 0));
            if (remainingForRow <= 0) continue;

            if (toApply >= remainingForRow) {
              row.paidAmount = row.amount;
              row.status = 'paid';
              row.paidDate = now;
              row.receiptNo = receiptNo;
              toApply -= remainingForRow;
            } else {
              row.paidAmount = (row.paidAmount || 0) + toApply;
              row.status = 'partial';
              row.paidDate = now;
              row.receiptNo = receiptNo;
              toApply = 0;
            }
          }
          account.schedule = sorted;
        }

        await account.save(mongoSession ? { session: mongoSession } : undefined);

        await Collection.create(
          [
            {
              date: now,
              memberId: member._id,
              memberName: member.name,
              memberAccountNo: member.accountNo,
              accountNo: account.accountNo,
              accountType: account.type,
              branch: account.branch || member.branch || sessionUser.branch,
              type: 'savings',
              accountId: account._id,
              amount: item.amount,
              batchTotalAmount: totalAmount,
              receiptNo,
              paymentMethod,
              paymentReference: paymentReference || undefined,
              idempotencyKey: idempotencyKey || undefined,
              collectedBy: sessionUser.name,
              collectedById: sessionUser.id,
              reference: receiptNo,
              notes: notes || `Multi-account savings collection (${account.type})`,
            },
          ],
          mongoSession ? { session: mongoSession } : undefined
        );

        lineSummaries.push({
          accountId: String(account._id),
          accountNo: account.accountNo,
          accountType: account.type,
          previousBalance,
          collectedAmount: item.amount,
          newBalance,
        });
      }

      await Member.findByIdAndUpdate(
        member._id,
        { $inc: { totalDeposit: totalAmount } },
        mongoSession ? { session: mongoSession } : undefined
      );

      const cashOrBankHead = await resolveCashOrBankHead(paymentMethod, mongoSession);
      const glEntries: Array<{
        accountCode: string;
        accountName?: string;
        debit: number;
        credit: number;
        narration?: string;
      }> = [
        {
          accountCode: cashOrBankHead.code,
          accountName: cashOrBankHead.name,
          debit: totalAmount,
          credit: 0,
          narration: `Savings collection (${paymentMethod}) — ${member.name} (${receiptNo})`,
        },
      ];
      for (const summary of lineSummaries) {
        const liabilityHead = await resolveDepositLiabilityHead(summary.accountType, mongoSession);
        glEntries.push({
          accountCode: liabilityHead.code,
          accountName: liabilityHead.name,
          debit: 0,
          credit: summary.collectedAmount,
          narration: `${summary.accountType} ${summary.accountNo} collection`,
        });
      }

      await postBalancedVoucher({
        type: 'receipt',
        date: now,
        entries: glEntries,
        narration: `Savings Collection ${receiptNo} — ${member.name} (${member.accountNo}) via ${paymentMethod}`,
        preparedBy: sessionUser.name,
        makerId: sessionUser.id,
        branch: member.branch || sessionUser.branch || 'Main Branch',
        status: 'posted',
        sourceModule: 'collection',
        sourceRef: receiptNo,
        memberId: member._id,
        paymentMethod,
        paymentReference: paymentReference || undefined,
        idempotencyKey: idempotencyKey ? `${idempotencyKey}:voucher` : undefined,
        session: mongoSession,
      });

      await AuditLog.create(
        [
          {
            userId: sessionUser.id,
            userEmail: sessionUser.email,
            userRole: sessionUser.role,
            action: 'SAVINGS_COLLECTION_POSTED',
            resource: 'Collection',
            resourceId: receiptNo,
            outcome: 'success',
            details: `Collected ৳${totalAmount} across ${lineSummaries.length} account(s) for ${member.name} (${member.accountNo}) via ${paymentMethod}. Receipt: ${receiptNo}`,
            branch: member.branch,
          },
        ],
        mongoSession ? { session: mongoSession } : undefined
      );

      return { receiptNo, lineSummaries };
    };

    let committed!: { receiptNo: string; lineSummaries: ReceiptLineSummary[] };
    for (let attempt = 1; attempt <= 3; attempt++) {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          committed = await runTransactionalSave(session);
        });
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('replica set') || msg.includes('Transaction numbers')) {
          committed = await runTransactionalSave();
          break;
        }
        if (isDuplicateKeyError(err, 'receiptNo') && attempt < 3) {
          continue;
        }
        if (isDuplicateKeyError(err, 'idempotencyKey')) {
          return NextResponse.json(
            { error: 'Duplicate collection submission blocked.' },
            { status: 409 }
          );
        }
        throw err;
      } finally {
        await session.endSession();
      }
    }

    // Dispatch collection confirmation SMS AFTER atomic DB commit
    const accountBreakdownText = committed.lineSummaries
      .map((l) => `${l.accountType}(${l.accountNo}): BDT ${l.collectedAmount.toLocaleString()}`)
      .join(', ');
    const smsMessage = `Dear ${member.name}, received BDT ${totalAmount.toLocaleString()} [${accountBreakdownText}] via ${paymentMethod}. Receipt: ${committed.receiptNo}. Thank you. -Somity Online`;

    const smsResult = await sendTransactionSms({
      recipient: member.name,
      phone: member.mobile,
      message: smsMessage,
      type: 'Transaction',
      sentBy: sessionUser.name,
      branch: member.branch,
    });

    return NextResponse.json(
      {
        success: true,
        receiptNo: committed.receiptNo,
        collectedAt: now.toISOString(),
        collectorName: sessionUser.name,
        paymentMethod,
        paymentReference,
        notes,
        totalAmount,
        member: {
          _id: String(member._id),
          accountNo: member.accountNo,
          name: member.name,
          mobile: member.mobile,
          branch: member.branch,
          newTotalDeposit: (member.totalDeposit || 0) + totalAmount,
        },
        items: committed.lineSummaries,
        smsResult,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to save savings collection';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
