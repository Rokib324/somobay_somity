import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import AccountHead from '@/models/AccountHead';
import Voucher from '@/models/Voucher';
import DepositAccount from '@/models/DepositAccount';
import LoanAccount from '@/models/LoanAccount';
import Collection from '@/models/Collection';
import { BankAccount } from '@/models/BankAccount';
import AccountingPeriod from '@/models/AccountingPeriod';
import Member from '@/models/Member';
import Branch from '@/models/Branch';
import { getSessionUserFromRequest } from '@/lib/auth';
import { ensureDefaultChartOfAccounts } from '@/lib/accounting';

const UNUSUAL_AMOUNT_THRESHOLD = 100000;

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }

    await connectDB();
    await ensureDefaultChartOfAccounts();

    const { searchParams } = new URL(req.url);
    const branch = (searchParams.get('branch') || 'All').trim();
    const now = new Date();
    const defaultFrom = new Date(now.getFullYear(), now.getMonth(), 1);
    const fromParam = searchParams.get('from');
    const toParam = searchParams.get('to');

    const fromDate = fromParam ? new Date(`${fromParam}T00:00:00`) : defaultFrom;
    const toDate = toParam ? new Date(`${toParam}T23:59:59.999`) : new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

    const accounts = await AccountHead.find().sort({ code: 1 }).lean();
    const headByCode = new Map(accounts.map((a) => [a.code, a]));

    const bankDocs = await BankAccount.find({ status: 'active' }).lean();
    const totalCashBalance = accounts
      .filter((a) => a.type === 'detail' && (a.code === '1101' || a.systemTag === 'CASH_ON_HAND'))
      .reduce((s, a) => s + (a.balance || 0), 0);

    const glBankSum = accounts
      .filter((a) => a.type === 'detail' && a.parentCode === '1100' && a.code !== '1101' && a.systemTag !== 'CASH_ON_HAND')
      .reduce((s, a) => s + (a.balance || 0), 0);

    const bankSubLedgerSum = bankDocs.reduce((s, b) => s + (b.currentBalance || 0), 0);
    const totalBankBalance = bankDocs.length > 0 && glBankSum === 0 ? bankSubLedgerSum : glBankSum;

    const shareCapitalBalance = accounts
      .filter((a) => a.code === '3100')
      .reduce((s, a) => s + (a.balance || 0), 0);

    const voucherFilter: Record<string, unknown> = {
      status: 'posted',
      date: { $gte: fromDate, $lte: toDate },
    };
    if (branch && branch !== 'All') {
      voucherFilter.branch = branch;
    }

    const periodVouchers = await Voucher.find(voucherFilter).sort({ date: -1 }).lean();

    let periodIncome = 0;
    let periodExpenses = 0;
    for (const v of periodVouchers) {
      for (const entry of v.entries || []) {
        const head = headByCode.get(entry.accountCode);
        if (head?.group === 'Income') {
          periodIncome += (entry.credit || 0) - (entry.debit || 0);
        } else if (head?.group === 'Expense') {
          periodExpenses += (entry.debit || 0) - (entry.credit || 0);
        }
      }
    }

    const glTotalIncome = accounts
      .filter((a) => a.group === 'Income' && a.type === 'detail')
      .reduce((s, a) => s + (a.balance || 0), 0);
    const glTotalExpenses = accounts
      .filter((a) => a.group === 'Expense' && a.type === 'detail')
      .reduce((s, a) => s + (a.balance || 0), 0);

    const branchMatch = branch && branch !== 'All' ? { branch } : {};

    const depositAgg = await DepositAccount.aggregate([
      { $match: { status: 'active', ...branchMatch } },
      { $group: { _id: null, total: { $sum: '$balance' }, count: { $sum: 1 } } },
    ]);
    const totalMemberSavings = depositAgg[0]?.total || 0;
    const activeSavingsCount = depositAgg[0]?.count || 0;

    const loanAgg = await LoanAccount.aggregate([
      {
        $match: {
          status: { $in: ['active', 'disbursed', 'overdue', 'closed'] },
          ...branchMatch,
        },
      },
      {
        $group: {
          _id: null,
          totalDisbursed: { $sum: '$principalAmount' },
          totalPaid: { $sum: '$paidAmount' },
          outstandingTotal: {
            $sum: {
              $cond: [{ $in: ['$status', ['active', 'disbursed', 'overdue']] }, '$dueAmount', 0],
            },
          },
          activeCount: {
            $sum: {
              $cond: [{ $in: ['$status', ['active', 'disbursed', 'overdue']] }, 1, 0],
            },
          },
        },
      },
    ]);

    const periodDisbAgg = await LoanAccount.aggregate([
      {
        $match: {
          status: { $in: ['active', 'disbursed', 'overdue', 'closed'] },
          disbursementDate: { $gte: fromDate, $lte: toDate },
          ...branchMatch,
        },
      },
      { $group: { _id: null, total: { $sum: '$principalAmount' }, count: { $sum: 1 } } },
    ]);

    const loanCollectionAgg = await Collection.aggregate([
      {
        $match: {
          type: 'loan_installment',
          date: { $gte: fromDate, $lte: toDate },
          ...branchMatch,
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: '$amount' },
          principal: { $sum: { $ifNull: ['$principalAmount', 0] } },
          interest: { $sum: { $ifNull: ['$interestAmount', 0] } },
          count: { $sum: 1 },
        },
      },
    ]);

    const pendingVouchersCount = await Voucher.countDocuments({
      status: 'pending_approval',
      ...branchMatch,
    });

    const unusualVouchers = await Voucher.find({
      status: { $in: ['posted', 'pending_approval', 'reversed'] },
      $or: [{ totalDebit: { $gte: UNUSUAL_AMOUNT_THRESHOLD } }, { isReversal: true }],
      ...branchMatch,
    })
      .sort({ date: -1 })
      .limit(10)
      .lean();

    const recentVouchers = await Voucher.find(branchMatch).sort({ date: -1, createdAt: -1 }).limit(10).lean();
    const lockedPeriods = await AccountingPeriod.find().sort({ periodKey: -1 }).limit(12).lean();

    const [branchDocs, memberBranches] = await Promise.all([
      Branch.find({}, { name: 1 }).lean(),
      Member.distinct('branch'),
    ]);
    const branchSet = new Set<string>(['Head Office (Dhaka)', 'Main Branch']);
    for (const b of branchDocs) if (b.name) branchSet.add(b.name);
    for (const b of memberBranches) if (b) branchSet.add(b);

    return NextResponse.json({
      filters: {
        from: fromDate.toISOString().slice(0, 10),
        to: toDate.toISOString().slice(0, 10),
        branch,
      },
      branches: Array.from(branchSet),
      kpis: {
        totalCashBalance: Math.round(totalCashBalance * 100) / 100,
        totalBankBalance: Math.round(totalBankBalance * 100) / 100,
        monthlyIncome: Math.round(periodIncome * 100) / 100,
        monthlyExpenses: Math.round(periodExpenses * 100) / 100,
        glTotalIncome: Math.round(glTotalIncome * 100) / 100,
        glTotalExpenses: Math.round(glTotalExpenses * 100) / 100,
        netSurplusPeriod: Math.round((periodIncome - periodExpenses) * 100) / 100,
        totalMemberSavings: Math.round(totalMemberSavings * 100) / 100,
        activeSavingsCount,
        totalLoanDisbursement: Math.round((loanAgg[0]?.totalDisbursed || 0) * 100) / 100,
        periodLoanDisbursement: Math.round((periodDisbAgg[0]?.total || 0) * 100) / 100,
        periodLoanCollection: Math.round((loanCollectionAgg[0]?.total || 0) * 100) / 100,
        periodLoanPrincipalCollected: Math.round((loanCollectionAgg[0]?.principal || 0) * 100) / 100,
        periodLoanInterestCollected: Math.round((loanCollectionAgg[0]?.interest || 0) * 100) / 100,
        totalLoanPaidAllTime: Math.round((loanAgg[0]?.totalPaid || 0) * 100) / 100,
        outstandingLoanAmount: Math.round((loanAgg[0]?.outstandingTotal || 0) * 100) / 100,
        activeLoansCount: loanAgg[0]?.activeCount || 0,
        shareCapitalBalance: Math.round(shareCapitalBalance * 100) / 100,
        pendingVouchersCount,
        unusualTransactionsCount: unusualVouchers.length,
      },
      accounts,
      recentVouchers,
      unusualVouchers,
      lockedPeriods,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to load account dashboard';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
