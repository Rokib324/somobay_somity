import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import AccountHead from '@/models/AccountHead';
import Voucher from '@/models/Voucher';
import Member from '@/models/Member';
import DepositAccount from '@/models/DepositAccount';
import LoanAccount from '@/models/LoanAccount';
import Collection from '@/models/Collection';
import WithdrawalRequest from '@/models/WithdrawalRequest';
import AdvanceCollection from '@/models/AdvanceCollection';
import DailyCashClosing from '@/models/DailyCashClosing';
import { BankAccount, BankTransaction } from '@/models/BankAccount';
import AuditLog from '@/models/AuditLog';
import Branch from '@/models/Branch';
import { getSessionUserFromRequest } from '@/lib/auth';
import { ensureDefaultChartOfAccounts, isDebitNormal } from '@/lib/accounting';

function parseDateRange(fromParam: string | null, toParam: string | null) {
  const now = new Date();
  const fromDate = fromParam
    ? new Date(`${fromParam}T00:00:00`)
    : new Date(now.getFullYear(), now.getMonth(), 1);
  const toDate = toParam
    ? new Date(`${toParam}T23:59:59.999`)
    : new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  return { fromDate, toDate };
}

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }

    await connectDB();
    await ensureDefaultChartOfAccounts();

    const { searchParams } = new URL(req.url);
    const type = searchParams.get('type') || 'trial-balance';
    const branch = (searchParams.get('branch') || 'All').trim();
    const accountCode = (searchParams.get('accountCode') || '').trim();
    const memberId = (searchParams.get('memberId') || '').trim();
    const fromParam = searchParams.get('from');
    const toParam = searchParams.get('to');
    const { fromDate, toDate } = parseDateRange(fromParam, toParam);

    const accounts = await AccountHead.find().sort({ code: 1 }).lean();
    const detailAccounts = accounts.filter((a) => a.type === 'detail');
    const headByCode = new Map(accounts.map((a) => [a.code, a]));

    const branchMatch = branch && branch !== 'All' ? { branch } : {};

    // 1. General Ledger / Cash Book / Bank Book
    if (type === 'general-ledger' || type === 'cash-book' || type === 'bank-book') {
      const targetCodes =
        type === 'cash-book'
          ? ['1101']
          : type === 'bank-book'
          ? accounts.filter((a) => a.parentCode === '1100' && a.code !== '1101').map((a) => a.code)
          : accountCode && accountCode !== 'ALL'
          ? [accountCode]
          : [];

      const voucherQuery: Record<string, unknown> = {
        status: { $in: ['posted', 'reversed'] },
        date: { $gte: fromDate, $lte: toDate },
        ...branchMatch,
      };
      if (targetCodes.length > 0) {
        voucherQuery['entries.accountCode'] = { $in: targetCodes };
      }

      const vouchers = await Voucher.find(voucherQuery).sort({ date: 1, createdAt: 1 }).lean();

      // Calculate exact opening balance using current GL balance minus movements from fromDate forward
      let currentCombinedGL = 0;
      const relevantHeads = targetCodes.length > 0
        ? detailAccounts.filter((a) => targetCodes.includes(a.code))
        : detailAccounts;
      for (const h of relevantHeads) currentCombinedGL += h.balance || 0;

      const forwardQuery: Record<string, unknown> = {
        status: 'posted',
        date: { $gte: fromDate },
        ...branchMatch,
      };
      if (targetCodes.length > 0) {
        forwardQuery['entries.accountCode'] = { $in: targetCodes };
      }
      const forwardVouchers = await Voucher.find(forwardQuery).lean();
      let forwardDelta = 0;
      for (const v of forwardVouchers) {
        for (const e of v.entries || []) {
          if (targetCodes.length > 0 && !targetCodes.includes(e.accountCode)) continue;
          const head = headByCode.get(e.accountCode);
          const sign = head && !isDebitNormal(head.group) ? -1 : 1;
          forwardDelta += sign * ((e.debit || 0) - (e.credit || 0));
        }
      }

      const singleHead = targetCodes.length === 1 ? headByCode.get(targetCodes[0]) : null;
      const openingBalance = Math.round((currentCombinedGL - forwardDelta) * 100) / 100;
      let runningBalance = openingBalance;

      const rows: Array<{
        date: Date;
        voucherId: string;
        voucherNo: string;
        type: string;
        status: string;
        accountCode: string;
        accountName: string;
        narration: string;
        sourceModule?: string;
        sourceRef?: string;
        paymentMethod?: string;
        branch: string;
        preparedBy: string;
        debit: number;
        credit: number;
        runningBalance: number;
      }> = [];

      let totalDebit = 0;
      let totalCredit = 0;

      for (const v of vouchers) {
        for (const e of v.entries || []) {
          if (targetCodes.length > 0 && !targetCodes.includes(e.accountCode)) continue;
          const head = headByCode.get(e.accountCode);
          const debitNormal = singleHead ? isDebitNormal(singleHead.group) : head ? isDebitNormal(head.group) : true;
          const delta = debitNormal ? (e.debit || 0) - (e.credit || 0) : (e.credit || 0) - (e.debit || 0);
          runningBalance = Math.round((runningBalance + delta) * 100) / 100;
          totalDebit += e.debit || 0;
          totalCredit += e.credit || 0;

          rows.push({
            date: v.date,
            voucherId: String(v._id),
            voucherNo: v.voucherNo,
            type: v.type,
            status: v.status,
            accountCode: e.accountCode,
            accountName: e.accountName,
            narration: e.narration || v.narration,
            sourceModule: v.sourceModule,
            sourceRef: v.sourceRef,
            paymentMethod: v.paymentMethod,
            branch: v.branch,
            preparedBy: v.preparedBy,
            debit: e.debit || 0,
            credit: e.credit || 0,
            runningBalance,
          });
        }
      }

      const extra: Record<string, unknown> = {};
      if (type === 'cash-book') {
        extra.closings = await DailyCashClosing.find(branchMatch).sort({ dateKey: -1 }).limit(15).lean();
      } else if (type === 'bank-book') {
        extra.bankAccounts = await BankAccount.find().lean();
        extra.bankTransactions = await BankTransaction.find({
          date: { $gte: fromDate, $lte: toDate },
        })
          .sort({ date: -1 })
          .limit(100)
          .lean();
      }

      return NextResponse.json({
        type,
        from: fromDate.toISOString().slice(0, 10),
        to: toDate.toISOString().slice(0, 10),
        branch,
        accountCode: accountCode || (targetCodes.join(',') || 'ALL'),
        openingBalance,
        closingBalance: runningBalance,
        totalDebit: Math.round(totalDebit * 100) / 100,
        totalCredit: Math.round(totalCredit * 100) / 100,
        accounts: detailAccounts,
        rows,
        ...extra,
      });
    }

    // 2. Member Sub-Ledger Report (§11.4 & §11.9)
    if (type === 'member-ledger') {
      const members = await Member.find(branchMatch, { accountNo: 1, name: 1, mobile: 1, branch: 1 })
        .sort({ accountNo: 1 })
        .limit(500)
        .lean();

      const selectedId = memberId || (members[0]?._id ? String(members[0]._id) : '');
      if (!selectedId) {
        return NextResponse.json({ type, members: [], member: null, transactions: [] });
      }

      const [member, deposits, loans, collections, advances, withdrawals] = await Promise.all([
        Member.findById(selectedId).lean(),
        DepositAccount.find({ memberId: selectedId }).lean(),
        LoanAccount.find({ memberId: selectedId }).lean(),
        Collection.find({ memberId: selectedId }).sort({ date: -1 }).limit(200).lean(),
        AdvanceCollection.find({ memberId: selectedId }).sort({ collectionDate: -1 }).limit(50).lean(),
        WithdrawalRequest.find({ memberId: selectedId }).sort({ requestDate: -1 }).limit(50).lean(),
      ]);

      return NextResponse.json({
        type,
        members,
        member,
        deposits,
        loans,
        collections,
        advances,
        withdrawals,
      });
    }

    // 3. Loan Outstanding & Principal/Interest Report (§11.5 & §11.9)
    if (type === 'loan-outstanding') {
      const loans = await LoanAccount.find({
        status: { $in: ['active', 'disbursed', 'overdue', 'approved', 'closed'] },
        ...branchMatch,
      })
        .populate('memberId', 'accountNo name mobile branch')
        .sort({ applicationDate: -1 })
        .lean();

      const rows = loans.map((l) => {
        const principal = l.principalAmount || 0;
        const totalInterest = l.interestAmount || 0;
        const totalPayable = l.totalAmount || principal + totalInterest;
        const paid = l.paidAmount || 0;
        const due = l.dueAmount ?? Math.max(0, totalPayable - paid);

        const principalRatio = totalPayable > 0 ? principal / totalPayable : 1;
        const principalRecovered = Math.round(paid * principalRatio * 100) / 100;
        const interestRecovered = Math.round((paid - principalRecovered) * 100) / 100;
        const outstandingPrincipal = Math.max(0, Math.round((principal - principalRecovered) * 100) / 100);
        const outstandingInterest = Math.max(0, Math.round((totalInterest - interestRecovered) * 100) / 100);

        return {
          _id: l._id,
          loanNo: l.loanNo,
          memberName: l.memberName,
          memberAccountNo: (l.memberId as { accountNo?: string } | null)?.accountNo || '',
          productName: l.productName,
          interestType: l.interestType,
          interestRate: l.interestRate,
          branch: l.branch,
          status: l.status,
          disbursementDate: l.disbursementDate,
          principalAmount: principal,
          interestAmount: totalInterest,
          totalPayable,
          paidAmount: paid,
          principalRecovered,
          interestRecovered,
          dueAmount: due,
          outstandingPrincipal,
          outstandingInterest,
        };
      });

      const activeRows = rows.filter((r) => ['active', 'disbursed', 'overdue'].includes(r.status));
      const summary = {
        totalLoans: rows.length,
        activeLoans: activeRows.length,
        overdueLoans: rows.filter((r) => r.status === 'overdue').length,
        totalDisbursedPrincipal: Math.round(rows.reduce((s, r) => s + r.principalAmount, 0) * 100) / 100,
        totalPaid: Math.round(rows.reduce((s, r) => s + r.paidAmount, 0) * 100) / 100,
        totalPrincipalRecovered: Math.round(rows.reduce((s, r) => s + r.principalRecovered, 0) * 100) / 100,
        totalInterestRecovered: Math.round(rows.reduce((s, r) => s + r.interestRecovered, 0) * 100) / 100,
        totalOutstandingPrincipal: Math.round(activeRows.reduce((s, r) => s + r.outstandingPrincipal, 0) * 100) / 100,
        totalOutstandingInterest: Math.round(activeRows.reduce((s, r) => s + r.outstandingInterest, 0) * 100) / 100,
        totalDueAmount: Math.round(activeRows.reduce((s, r) => s + r.dueAmount, 0) * 100) / 100,
      };

      return NextResponse.json({ type, branch, loans: rows, summary });
    }

    // 4. Income & Expense / Profit & Loss (§11.6 & §11.9)
    if (type === 'income-expense' || type === 'profit-loss') {
      const periodVouchers = await Voucher.find({
        status: 'posted',
        date: { $gte: fromDate, $lte: toDate },
        ...branchMatch,
      }).lean();

      const periodMap = new Map<string, number>();
      for (const v of periodVouchers) {
        for (const e of v.entries || []) {
          const head = headByCode.get(e.accountCode);
          if (!head) continue;
          if (head.group === 'Income') {
            periodMap.set(head.code, (periodMap.get(head.code) || 0) + (e.credit || 0) - (e.debit || 0));
          } else if (head.group === 'Expense') {
            periodMap.set(head.code, (periodMap.get(head.code) || 0) + (e.debit || 0) - (e.credit || 0));
          }
        }
      }

      const income = detailAccounts
        .filter((a) => a.group === 'Income')
        .map((a) => ({
          code: a.code,
          name: a.name,
          periodAmount: Math.round((periodMap.get(a.code) || 0) * 100) / 100,
          cumulativeBalance: Math.round((a.balance || 0) * 100) / 100,
        }));

      const expenses = detailAccounts
        .filter((a) => a.group === 'Expense')
        .map((a) => ({
          code: a.code,
          name: a.name,
          periodAmount: Math.round((periodMap.get(a.code) || 0) * 100) / 100,
          cumulativeBalance: Math.round((a.balance || 0) * 100) / 100,
        }));

      const periodIncomeTotal = Math.round(income.reduce((s, r) => s + r.periodAmount, 0) * 100) / 100;
      const periodExpenseTotal = Math.round(expenses.reduce((s, r) => s + r.periodAmount, 0) * 100) / 100;
      const glIncomeTotal = Math.round(income.reduce((s, r) => s + r.cumulativeBalance, 0) * 100) / 100;
      const glExpenseTotal = Math.round(expenses.reduce((s, r) => s + r.cumulativeBalance, 0) * 100) / 100;

      return NextResponse.json({
        type,
        from: fromDate.toISOString().slice(0, 10),
        to: toDate.toISOString().slice(0, 10),
        branch,
        income,
        expenses,
        totalIncome: periodIncomeTotal,
        totalExpenses: periodExpenseTotal,
        netSurplus: Math.round((periodIncomeTotal - periodExpenseTotal) * 100) / 100,
        glTotalIncome: glIncomeTotal,
        glTotalExpenses: glExpenseTotal,
        glNetProfit: Math.round((glIncomeTotal - glExpenseTotal) * 100) / 100,
      });
    }

    // 5. Trial Balance (§11.8 & §11.9)
    if (type === 'trial-balance') {
      const periodVouchers = await Voucher.find({
        status: 'posted',
        date: { $gte: fromDate, $lte: toDate },
        ...branchMatch,
      }).lean();

      const moveByCode = new Map<string, { periodDebit: number; periodCredit: number }>();
      for (const v of periodVouchers) {
        for (const e of v.entries || []) {
          const cur = moveByCode.get(e.accountCode) || { periodDebit: 0, periodCredit: 0 };
          cur.periodDebit += e.debit || 0;
          cur.periodCredit += e.credit || 0;
          moveByCode.set(e.accountCode, cur);
        }
      }

      const rows = detailAccounts.map((a) => {
        const bal = Math.round((a.balance || 0) * 100) / 100;
        const debitNormal = isDebitNormal(a.group);
        const debitBalance = debitNormal ? (bal >= 0 ? bal : 0) : bal < 0 ? Math.abs(bal) : 0;
        const creditBalance = !debitNormal ? (bal >= 0 ? bal : 0) : bal < 0 ? Math.abs(bal) : 0;
        const mv = moveByCode.get(a.code) || { periodDebit: 0, periodCredit: 0 };
        return {
          code: a.code,
          name: a.name,
          group: a.group,
          periodDebit: Math.round(mv.periodDebit * 100) / 100,
          periodCredit: Math.round(mv.periodCredit * 100) / 100,
          debit: debitBalance,
          credit: creditBalance,
        };
      });

      const totalDebit = Math.round(rows.reduce((s, r) => s + r.debit, 0) * 100) / 100;
      const totalCredit = Math.round(rows.reduce((s, r) => s + r.credit, 0) * 100) / 100;
      const totalPeriodDebit = Math.round(rows.reduce((s, r) => s + r.periodDebit, 0) * 100) / 100;
      const totalPeriodCredit = Math.round(rows.reduce((s, r) => s + r.periodCredit, 0) * 100) / 100;

      return NextResponse.json({
        type,
        from: fromDate.toISOString().slice(0, 10),
        to: toDate.toISOString().slice(0, 10),
        branch,
        rows,
        totalDebit,
        totalCredit,
        difference: Math.round((totalDebit - totalCredit) * 100) / 100,
        totalPeriodDebit,
        totalPeriodCredit,
      });
    }

    // 6. Balance Sheet (§11.9)
    if (type === 'balance-sheet') {
      const assets = detailAccounts.filter((a) => a.group === 'Asset');
      const liabilities = detailAccounts.filter((a) => a.group === 'Liability');
      const equity = detailAccounts.filter((a) => a.group === 'Equity');
      const totalIncome = detailAccounts
        .filter((a) => a.group === 'Income')
        .reduce((s, a) => s + (a.balance || 0), 0);
      const totalExpense = detailAccounts
        .filter((a) => a.group === 'Expense')
        .reduce((s, a) => s + (a.balance || 0), 0);
      const currentNetSurplus = Math.round((totalIncome - totalExpense) * 100) / 100;

      const totalAssets = Math.round(assets.reduce((s, a) => s + (a.balance || 0), 0) * 100) / 100;
      const totalLiabilities = Math.round(liabilities.reduce((s, a) => s + (a.balance || 0), 0) * 100) / 100;
      const totalEquityBase = Math.round(equity.reduce((s, a) => s + (a.balance || 0), 0) * 100) / 100;
      const totalLiabilitiesAndEquity = Math.round((totalLiabilities + totalEquityBase + currentNetSurplus) * 100) / 100;

      return NextResponse.json({
        type,
        asOf: toDate.toISOString().slice(0, 10),
        assets,
        liabilities,
        equity,
        currentNetSurplus,
        totalAssets,
        totalLiabilities,
        totalEquity: Math.round((totalEquityBase + currentNetSurplus) * 100) / 100,
        totalLiabilitiesAndEquity,
        variance: Math.round((totalAssets - totalLiabilitiesAndEquity) * 100) / 100,
      });
    }

    // 7. Branch-wise Financial Report (§11.9)
    if (type === 'branch-summary') {
      const [branchDocs, memberAgg, depositAgg, loanAgg, voucherList] = await Promise.all([
        Branch.find().lean(),
        Member.aggregate([
          { $group: { _id: '$branch', count: { $sum: 1 } } },
        ]),
        DepositAccount.aggregate([
          { $match: { status: 'active' } },
          { $group: { _id: '$branch', totalSavings: { $sum: '$balance' }, accountCount: { $sum: 1 } } },
        ]),
        LoanAccount.aggregate([
          { $match: { status: { $in: ['active', 'disbursed', 'overdue', 'closed'] } } },
          {
            $group: {
              _id: '$branch',
              totalDisbursed: { $sum: '$principalAmount' },
              totalCollected: { $sum: '$paidAmount' },
              outstanding: {
                $sum: {
                  $cond: [{ $in: ['$status', ['active', 'disbursed', 'overdue']] }, '$dueAmount', 0],
                },
              },
            },
          },
        ]),
        Voucher.find({
          status: 'posted',
          date: { $gte: fromDate, $lte: toDate },
        }).lean(),
      ]);

      const branchSet = new Set<string>();
      for (const b of branchDocs) if (b.name) branchSet.add(b.name);
      for (const m of memberAgg) if (m._id) branchSet.add(m._id);
      for (const d of depositAgg) if (d._id) branchSet.add(d._id);
      for (const l of loanAgg) if (l._id) branchSet.add(l._id);
      for (const v of voucherList) if (v.branch) branchSet.add(v.branch);

      const mMap = new Map(memberAgg.map((x) => [x._id, x.count]));
      const dMap = new Map(depositAgg.map((x) => [x._id, x]));
      const lMap = new Map(loanAgg.map((x) => [x._id, x]));

      const vMetrics = new Map<string, { income: number; expense: number; receipts: number; payments: number }>();
      for (const v of voucherList) {
        const cur = vMetrics.get(v.branch) || { income: 0, expense: 0, receipts: 0, payments: 0 };
        if (v.type === 'receipt') cur.receipts += v.totalDebit || 0;
        if (v.type === 'payment') cur.payments += v.totalDebit || 0;
        for (const e of v.entries || []) {
          const head = headByCode.get(e.accountCode);
          if (head?.group === 'Income') cur.income += (e.credit || 0) - (e.debit || 0);
          if (head?.group === 'Expense') cur.expense += (e.debit || 0) - (e.credit || 0);
        }
        vMetrics.set(v.branch, cur);
      }

      const rows = Array.from(branchSet).map((br) => {
        const d = dMap.get(br);
        const l = lMap.get(br);
        const vm = vMetrics.get(br) || { income: 0, expense: 0, receipts: 0, payments: 0 };
        return {
          branch: br,
          membersCount: mMap.get(br) || 0,
          savingsAccountsCount: d?.accountCount || 0,
          totalSavings: Math.round((d?.totalSavings || 0) * 100) / 100,
          totalLoanDisbursed: Math.round((l?.totalDisbursed || 0) * 100) / 100,
          totalLoanCollected: Math.round((l?.totalCollected || 0) * 100) / 100,
          outstandingLoans: Math.round((l?.outstanding || 0) * 100) / 100,
          periodReceipts: Math.round(vm.receipts * 100) / 100,
          periodPayments: Math.round(vm.payments * 100) / 100,
          periodIncome: Math.round(vm.income * 100) / 100,
          periodExpense: Math.round(vm.expense * 100) / 100,
          netSurplus: Math.round((vm.income - vm.expense) * 100) / 100,
        };
      });

      return NextResponse.json({
        type,
        from: fromDate.toISOString().slice(0, 10),
        to: toDate.toISOString().slice(0, 10),
        rows,
      });
    }

    // 8. Audit Trail & Unusual Transaction Report (§11.9 & §11.10)
    if (type === 'audit-trail') {
      const [logs, unusualVouchers] = await Promise.all([
        AuditLog.find({
          createdAt: { $gte: fromDate, $lte: toDate },
          ...branchMatch,
        })
          .sort({ createdAt: -1 })
          .limit(200)
          .lean(),
        Voucher.find({
          date: { $gte: fromDate, $lte: toDate },
          $or: [{ totalDebit: { $gte: 100000 } }, { isReversal: true }, { status: 'rejected' }],
          ...branchMatch,
        })
          .sort({ date: -1 })
          .lean(),
      ]);
      return NextResponse.json({
        type,
        from: fromDate.toISOString().slice(0, 10),
        to: toDate.toISOString().slice(0, 10),
        logs,
        unusualVouchers,
      });
    }

    return NextResponse.json({ error: `Unsupported report type: ${type}` }, { status: 400 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to generate financial report';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
