import { NextRequest, NextResponse } from 'next/server';
import { esErrorResponse, orderDocsByEsIds, searchIndexIds } from '@/lib/search-queries';
import connectDB from '@/lib/db';
import Collection from '@/models/Collection';
import DepositAccount from '@/models/DepositAccount';
import LoanAccount from '@/models/LoanAccount';
import Member from '@/models/Member';
import { getSessionUserFromRequest, hasMinRole } from '@/lib/auth';
import {
  postBalancedVoucher,
  resolveCashOrBankHead,
  resolveDepositLiabilityHead,
  resolveLoanReceivableHead,
} from '@/lib/accounting';

export async function GET(req: NextRequest) {
  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    const type = searchParams.get('type') || '';
    const search = searchParams.get('search') || '';

    let collections;
    if (search.trim()) {
      try {
        const esRes = await searchIndexIds('collections', {
          queryText: search.trim(),
          exactTerms: {
            type: type || undefined,
          },
          size: 100,
        });
        const raw = esRes.ids.length
          ? await Collection.find({ _id: { $in: esRes.ids } }).lean()
          : [];
        collections = orderDocsByEsIds(raw, esRes.ids);
      } catch (esErr) {
        return esErrorResponse(esErr);
      }
    } else {
      const query: Record<string, unknown> = {};
      if (type) query.type = type;
      collections = await Collection.find(query).sort({ date: -1 }).limit(100).lean();
    }

    // Compute totals
    const depositTotal = await Collection.aggregate([
      { $match: { type: 'savings' } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);

    const withdrawalTotal = await Collection.aggregate([
      { $match: { type: 'withdrawal' } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);

    return NextResponse.json({
      collections,
      totals: {
        totalDeposits: depositTotal[0]?.total || 0,
        totalWithdrawals: withdrawalTotal[0]?.total || 0,
      },
    });
  } catch {
    return NextResponse.json({ error: 'Failed to fetch collections' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (!hasMinRole(sessionUser.role, 'Field Officer')) {
      return NextResponse.json({ error: 'Forbidden — insufficient role.' }, { status: 403 });
    }

    await connectDB();
    const body = await req.json();
    const { type, accountId, amount, notes, collectedBy, paymentMethod = 'Cash', paymentReference } = body;

    const collAmount = Number(amount);
    if (!type || !accountId || isNaN(collAmount) || collAmount <= 0) {
      return NextResponse.json({ error: 'Valid collection type, account, and positive amount required' }, { status: 400 });
    }

    const now = new Date();
    const collectorLabel = sessionUser.name || collectedBy || 'Field Officer';

    // 1. Savings Deposit Collection
    if (type === 'savings') {
      const account = await DepositAccount.findById(accountId);
      if (!account) return NextResponse.json({ error: 'Deposit account not found' }, { status: 404 });

      const member = await Member.findById(account.memberId);
      if (!member) return NextResponse.json({ error: 'Member not found' }, { status: 404 });

      // Update account balance
      account.balance += collAmount;
      account.transactions = account.transactions || [];
      account.transactions.push({
        date: new Date(),
        type: 'deposit',
        amount: collAmount,
        balance: account.balance,
        collectedBy: collectedBy || 'Field Officer',
        notes: notes || 'Centralized Counter Deposit',
      });
      await account.save();

      // Update member total
      member.totalDeposit = (member.totalDeposit || 0) + collAmount;
      await member.save();

      const record = await Collection.create({
        date: now,
        memberId: member._id,
        memberName: member.name,
        accountNo: account.accountNo,
        branch: member.branch || 'Main Branch',
        type: 'savings',
        accountId: account._id,
        amount: collAmount,
        paymentMethod,
        paymentReference,
        collectedBy: collectorLabel,
        collectedById: sessionUser.id,
        notes: notes || 'Deposit Collection',
      });

      const cashOrBankHead = await resolveCashOrBankHead(paymentMethod);
      const liabilityHead = await resolveDepositLiabilityHead(account.type);
      await postBalancedVoucher({
        type: 'receipt',
        date: now,
        entries: [
          {
            accountCode: cashOrBankHead.code,
            accountName: cashOrBankHead.name,
            debit: collAmount,
            credit: 0,
            narration: `Counter deposit (${account.accountNo})`,
          },
          {
            accountCode: liabilityHead.code,
            accountName: liabilityHead.name,
            debit: 0,
            credit: collAmount,
            narration: `${account.type} liability credit (${account.accountNo})`,
          },
        ],
        narration: `Counter Deposit — ${member.name} (${account.accountNo})`,
        preparedBy: collectorLabel,
        makerId: sessionUser.id,
        branch: member.branch || 'Main Branch',
        status: 'posted',
        sourceModule: 'collection',
        sourceRef: String(record._id),
        memberId: member._id,
        paymentMethod,
        paymentReference,
      });

      return NextResponse.json(record, { status: 201 });
    }

    // 2. Savings Withdrawal Collection
    if (type === 'withdrawal') {
      const account = await DepositAccount.findById(accountId);
      if (!account) return NextResponse.json({ error: 'Deposit account not found' }, { status: 404 });

      if (account.balance < collAmount) {
        return NextResponse.json({
          error: `Insufficient account balance. Available: ৳ ${account.balance.toLocaleString()}`,
        }, { status: 400 });
      }

      const member = await Member.findById(account.memberId);
      if (!member) return NextResponse.json({ error: 'Member not found' }, { status: 404 });

      // Update account balance
      account.balance -= collAmount;
      account.transactions = account.transactions || [];
      account.transactions.push({
        date: new Date(),
        type: 'withdrawal',
        amount: -collAmount,
        balance: account.balance,
        collectedBy: collectedBy || 'Cash Officer',
        notes: notes || 'Centralized Counter Withdrawal',
      });
      await account.save();

      // Update member total
      member.totalDeposit = Math.max(0, (member.totalDeposit || 0) - collAmount);
      await member.save();

      const record = await Collection.create({
        date: now,
        memberId: member._id,
        memberName: member.name,
        accountNo: account.accountNo,
        branch: member.branch || 'Main Branch',
        type: 'withdrawal',
        accountId: account._id,
        amount: collAmount,
        paymentMethod,
        paymentReference,
        collectedBy: collectorLabel,
        collectedById: sessionUser.id,
        notes: notes || 'Withdrawal Collection',
      });

      const cashOrBankHead = await resolveCashOrBankHead(paymentMethod);
      const liabilityHead = await resolveDepositLiabilityHead(account.type);
      await postBalancedVoucher({
        type: 'payment',
        date: now,
        entries: [
          {
            accountCode: liabilityHead.code,
            accountName: liabilityHead.name,
            debit: collAmount,
            credit: 0,
            narration: `Counter withdrawal (${account.accountNo})`,
          },
          {
            accountCode: cashOrBankHead.code,
            accountName: cashOrBankHead.name,
            debit: 0,
            credit: collAmount,
            narration: `Cash/Bank payout (${paymentMethod})`,
          },
        ],
        narration: `Counter Withdrawal — ${member.name} (${account.accountNo})`,
        preparedBy: collectorLabel,
        makerId: sessionUser.id,
        branch: member.branch || 'Main Branch',
        status: 'posted',
        sourceModule: 'withdrawal',
        sourceRef: String(record._id),
        memberId: member._id,
        paymentMethod,
        paymentReference,
      });

      return NextResponse.json(record, { status: 201 });
    }

    // 3. Loan Installment Collection
    if (type === 'loan_installment') {
      const loan = await LoanAccount.findById(accountId);
      if (!loan) return NextResponse.json({ error: 'Loan account not found' }, { status: 404 });

      const member = await Member.findById(loan.memberId);
      if (!member) return NextResponse.json({ error: 'Member not found' }, { status: 404 });

      const interestRatio =
        loan.totalAmount > 0 && loan.interestAmount > 0
          ? Math.min(0.95, Math.max(0, loan.interestAmount / loan.totalAmount))
          : 0;
      const interestPart = Math.round(collAmount * interestRatio * 100) / 100;
      const principalPart = Math.round((collAmount - interestPart) * 100) / 100;

      loan.paidAmount = (loan.paidAmount || 0) + collAmount;
      loan.dueAmount = Math.max(0, (loan.dueAmount || 0) - collAmount);
      if (loan.dueAmount <= 0) {
        loan.status = 'closed';
      }
      await loan.save();

      member.totalLoan = Math.max(0, (member.totalLoan || 0) - principalPart);
      await member.save();

      const record = await Collection.create({
        date: now,
        memberId: member._id,
        memberName: member.name,
        accountNo: loan.loanNo,
        branch: member.branch || 'Main Branch',
        type: 'loan_installment',
        accountId: loan._id,
        amount: collAmount,
        principalAmount: principalPart,
        interestAmount: interestPart,
        paymentMethod,
        paymentReference,
        collectedBy: collectorLabel,
        collectedById: sessionUser.id,
        notes: notes || 'Loan Installment Collection',
      });

      const cashOrBankHead = await resolveCashOrBankHead(paymentMethod);
      const loanHead = await resolveLoanReceivableHead(loan.productName);
      const loanEntries: Array<{
        accountCode: string;
        accountName?: string;
        debit: number;
        credit: number;
        narration?: string;
      }> = [
        {
          accountCode: cashOrBankHead.code,
          accountName: cashOrBankHead.name,
          debit: collAmount,
          credit: 0,
          narration: `Loan installment received (${loan.loanNo})`,
        },
      ];
      if (principalPart > 0) {
        loanEntries.push({
          accountCode: loanHead.code,
          accountName: loanHead.name,
          debit: 0,
          credit: principalPart,
          narration: `Principal recovery (${loan.loanNo})`,
        });
      }
      if (interestPart > 0) {
        loanEntries.push({
          accountCode: '4100',
          accountName: 'Loan Interest Income',
          debit: 0,
          credit: interestPart,
          narration: `Loan interest income (${loan.loanNo})`,
        });
      }

      await postBalancedVoucher({
        type: 'receipt',
        date: now,
        entries: loanEntries,
        narration: `Loan Installment ${loan.loanNo} — ${member.name} (Principal ৳${principalPart}, Interest ৳${interestPart})`,
        preparedBy: collectorLabel,
        makerId: sessionUser.id,
        branch: member.branch || 'Main Branch',
        status: 'posted',
        sourceModule: 'collection',
        sourceRef: loan.loanNo,
        memberId: member._id,
        paymentMethod,
        paymentReference,
      });

      return NextResponse.json(record, { status: 201 });
    }

    return NextResponse.json({ error: 'Invalid collection type' }, { status: 400 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to record collection';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
