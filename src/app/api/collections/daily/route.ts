import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import Collection from '@/models/Collection';
import LoanAccount from '@/models/LoanAccount';
import DepositAccount from '@/models/DepositAccount';
import Member from '@/models/Member';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest, hasMinRole } from '@/lib/auth';
import {
  postBalancedVoucher,
  resolveCashOrBankHead,
  resolveDepositLiabilityHead,
  resolveLoanReceivableHead,
} from '@/lib/accounting';

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }

    await connectDB();
    const { searchParams } = new URL(req.url);
    const date = searchParams.get('date');
    const branch = searchParams.get('branch') || '';
    const page = parseInt(searchParams.get('page') || '1', 10);
    const limit = parseInt(searchParams.get('limit') || '30', 10);

    const query: Record<string, unknown> = {};
    if (branch) query.branch = branch;
    if (date) {
      const d = new Date(date);
      const next = new Date(d);
      next.setDate(next.getDate() + 1);
      query.date = { $gte: d, $lt: next };
    }

    const total = await Collection.countDocuments(query);
    const collections = await Collection.find(query)
      .sort({ date: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();

    const summary = await Collection.aggregate([
      { $match: query },
      { $group: { _id: '$type', total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]);

    return NextResponse.json({
      collections,
      summary,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) },
    });
  } catch {
    return NextResponse.json({ error: 'Failed to fetch daily collections' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (!hasMinRole(sessionUser.role, 'Field Employee')) {
      return NextResponse.json({ error: 'Forbidden — insufficient permissions.' }, { status: 403 });
    }

    await connectDB();
    const body = await req.json();
    const amount = Math.round((Number(body.amount) || 0) * 100) / 100;
    if (!amount || amount <= 0) {
      return NextResponse.json({ error: 'Positive collection amount is required.' }, { status: 400 });
    }

    const txDate = body.date ? new Date(body.date) : new Date();
    const payMethod = String(body.paymentMethod || 'Cash');
    const collectorLabel = sessionUser.name || body.collectedBy || 'Field Officer';
    const branchLabel = String(body.branch || sessionUser.branch || 'Main Branch');
    const resolvedMemberId =
      body.memberId && typeof body.memberId === 'object' ? body.memberId._id : body.memberId;

    // Loan installment collection
    if (body.type === 'loan_installment' && body.accountId) {
      const loan = await LoanAccount.findById(body.accountId);
      if (!loan) {
        return NextResponse.json({ error: 'Loan account not found' }, { status: 404 });
      }

      const interestRatio =
        loan.totalAmount > 0 && loan.interestAmount > 0
          ? Math.min(0.95, Math.max(0, loan.interestAmount / loan.totalAmount))
          : 0;
      const interestPart = Math.round(amount * interestRatio * 100) / 100;
      const principalPart = Math.round((amount - interestPart) * 100) / 100;

      loan.paidAmount = (loan.paidAmount || 0) + amount;
      loan.dueAmount = Math.max(0, (loan.dueAmount || 0) - amount);
      if (loan.dueAmount === 0) loan.status = 'closed';
      await loan.save();

      await Member.findByIdAndUpdate(loan.memberId, {
        $inc: { totalLoan: -principalPart },
      });

      const collection = await Collection.create({
        ...body,
        memberId: loan.memberId,
        memberName: loan.memberName,
        accountNo: loan.loanNo,
        date: txDate,
        amount,
        principalAmount: principalPart,
        interestAmount: interestPart,
        paymentMethod: payMethod,
        collectedBy: collectorLabel,
        collectedById: sessionUser.id,
        branch: branchLabel,
      });

      const cashOrBankHead = await resolveCashOrBankHead(payMethod);
      const loanHead = await resolveLoanReceivableHead(loan.productName);
      const entries: Array<{
        accountCode: string;
        accountName?: string;
        debit: number;
        credit: number;
        narration?: string;
      }> = [
        {
          accountCode: cashOrBankHead.code,
          accountName: cashOrBankHead.name,
          debit: amount,
          credit: 0,
          narration: `Daily sheet loan collection (${loan.loanNo})`,
        },
      ];
      if (principalPart > 0) {
        entries.push({
          accountCode: loanHead.code,
          accountName: loanHead.name,
          debit: 0,
          credit: principalPart,
          narration: `Loan principal recovery (${loan.loanNo})`,
        });
      }
      if (interestPart > 0) {
        entries.push({
          accountCode: '4100',
          accountName: 'Loan Interest Income',
          debit: 0,
          credit: interestPart,
          narration: `Loan interest income (${loan.loanNo})`,
        });
      }

      await postBalancedVoucher({
        type: 'receipt',
        date: txDate,
        entries,
        narration: `Daily Field Loan Collection — ${loan.memberName} (${loan.loanNo})`,
        preparedBy: collectorLabel,
        makerId: sessionUser.id,
        branch: branchLabel,
        status: 'posted',
        sourceModule: 'daily_collection',
        sourceRef: loan.loanNo,
        memberId: loan.memberId,
        paymentMethod: payMethod,
      });

      return NextResponse.json(collection, { status: 201 });
    }

    // Savings deposit via daily sheet
    if (body.type === 'savings') {
      const account = body.accountId
        ? await DepositAccount.findById(body.accountId)
        : await DepositAccount.findOne({ memberId: body.memberId, status: 'active' });

      if (account) {
        account.balance += amount;
        account.transactions = account.transactions || [];
        account.transactions.push({
          date: txDate,
          type: 'deposit',
          amount,
          balance: account.balance,
          collectedBy: collectorLabel,
          paymentMethod: payMethod,
          notes: body.notes || 'Daily Field Sheet Savings',
        });
        await account.save();

        await Member.findByIdAndUpdate(account.memberId, {
          $inc: { totalDeposit: amount },
        });

        const cashOrBankHead = await resolveCashOrBankHead(payMethod);
        const liabilityHead = await resolveDepositLiabilityHead(account.type);
        await postBalancedVoucher({
          type: 'receipt',
          date: txDate,
          entries: [
            {
              accountCode: cashOrBankHead.code,
              accountName: cashOrBankHead.name,
              debit: amount,
              credit: 0,
              narration: `Daily savings collected (${account.accountNo})`,
            },
            {
              accountCode: liabilityHead.code,
              accountName: liabilityHead.name,
              debit: 0,
              credit: amount,
              narration: `${account.type} liability (${account.accountNo})`,
            },
          ],
          narration: `Daily Field Savings Collection — ${body.memberName || account.memberName} (${account.accountNo})`,
          preparedBy: collectorLabel,
          makerId: sessionUser.id,
          branch: branchLabel,
          status: 'posted',
          sourceModule: 'daily_collection',
          sourceRef: account.accountNo,
          memberId: account.memberId,
          paymentMethod: payMethod,
        });
      }
    }

    const collection = await Collection.create({
      ...body,
      memberId: resolvedMemberId,
      date: txDate,
      amount,
      paymentMethod: payMethod,
      collectedBy: collectorLabel,
      collectedById: sessionUser.id,
      branch: branchLabel,
    });

    await AuditLog.create({
      userId: sessionUser.id,
      userEmail: sessionUser.email,
      userRole: sessionUser.role,
      action: 'DAILY_COLLECTION_RECORDED',
      resource: 'Collection',
      resourceId: String(collection._id),
      outcome: 'success',
      details: `Recorded daily ${body.type || 'collection'} ৳${amount} for ${body.memberName || body.accountNo}`,
      branch: branchLabel,
    });

    return NextResponse.json(collection, { status: 201 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to save collection';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
