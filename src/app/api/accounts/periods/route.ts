import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import AccountingPeriod from '@/models/AccountingPeriod';
import Voucher from '@/models/Voucher';
import AccountHead from '@/models/AccountHead';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest } from '@/lib/auth';
import { ensureDefaultChartOfAccounts, getPeriodKey } from '@/lib/accounting';

const PERIOD_MANAGER_ROLES = ['Treasurer', 'Vice Chairman', 'Chairman', 'Super Admin'];

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }

    await connectDB();
    await ensureDefaultChartOfAccounts();

    const { searchParams } = new URL(req.url);
    const targetPeriodKey = (searchParams.get('periodKey') || getPeriodKey(new Date())).trim();

    const [periods, heads, periodVouchers, pendingCount, unusualVouchers, auditLogs] = await Promise.all([
      AccountingPeriod.find().sort({ periodKey: -1 }).lean(),
      AccountHead.find({ type: 'detail' }).lean(),
      Voucher.find({ periodKey: targetPeriodKey, status: 'posted' }).lean(),
      Voucher.countDocuments({ periodKey: targetPeriodKey, status: 'pending_approval' }),
      Voucher.find({
        $or: [{ totalDebit: { $gte: 100000 } }, { isReversal: true }, { status: 'rejected' }],
      })
        .sort({ date: -1 })
        .limit(25)
        .lean(),
      AuditLog.find().sort({ createdAt: -1 }).limit(50).lean(),
    ]);

    const headMap = new Map(heads.map((h) => [h.code, h]));
    let periodIncome = 0;
    let periodExpense = 0;
    for (const v of periodVouchers) {
      for (const e of v.entries || []) {
        const head = headMap.get(e.accountCode);
        if (head?.group === 'Income') periodIncome += (e.credit || 0) - (e.debit || 0);
        if (head?.group === 'Expense') periodExpense += (e.debit || 0) - (e.credit || 0);
      }
    }

    return NextResponse.json({
      targetPeriodKey,
      periods,
      preview: {
        periodKey: targetPeriodKey,
        postedVoucherCount: periodVouchers.length,
        pendingApprovalCount: pendingCount,
        totalIncome: Math.round(periodIncome * 100) / 100,
        totalExpense: Math.round(periodExpense * 100) / 100,
        netSurplus: Math.round((periodIncome - periodExpense) * 100) / 100,
      },
      unusualVouchers,
      auditLogs,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to load accounting periods';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (!PERIOD_MANAGER_ROLES.includes(sessionUser.role)) {
      return NextResponse.json(
        { error: 'Forbidden — Treasurer, Vice Chairman, Chairman, or Super Admin required.' },
        { status: 403 }
      );
    }

    await connectDB();
    await ensureDefaultChartOfAccounts();

    const body = await req.json();
    const periodKey = String(body.periodKey || '').trim();
    const action = body.action as 'close_period' | 'lock_period' | 'reopen_period';
    const notes = String(body.notes || '').trim();

    if (!/^\d{4}-\d{2}$/.test(periodKey)) {
      return NextResponse.json({ error: 'Valid accounting period YYYY-MM is required.' }, { status: 400 });
    }

    if (action === 'reopen_period') {
      if (!['Chairman', 'Super Admin'].includes(sessionUser.role)) {
        return NextResponse.json(
          { error: 'Forbidden — only Chairman or Super Admin can unlock/reopen a closed accounting period.' },
          { status: 403 }
        );
      }
      if (!notes) {
        return NextResponse.json(
          { error: 'Audit justification reason is required to reopen an accounting period.' },
          { status: 400 }
        );
      }

      const period = await AccountingPeriod.findOneAndUpdate(
        { periodKey },
        { status: 'open', notes: `Reopened by ${sessionUser.name}: ${notes}` },
        { new: true }
      );

      await AuditLog.create({
        userId: sessionUser.id,
        userEmail: sessionUser.email,
        userRole: sessionUser.role,
        action: 'ACCOUNTING_PERIOD_REOPENED',
        resource: 'AccountingPeriod',
        resourceId: periodKey,
        outcome: 'success',
        details: `Reopened accounting period ${periodKey}. Reason: ${notes}`,
        branch: sessionUser.branch,
      });

      return NextResponse.json({ success: true, period });
    }

    if (action === 'close_period' || action === 'lock_period') {
      const pendingVouchers = await Voucher.countDocuments({
        periodKey,
        status: 'pending_approval',
      });
      if (pendingVouchers > 0) {
        return NextResponse.json(
          {
            error: `Cannot close period ${periodKey}: ${pendingVouchers} voucher(s) are still awaiting Maker-Checker approval.`,
          },
          { status: 400 }
        );
      }

      const [heads, periodVouchers] = await Promise.all([
        AccountHead.find({ type: 'detail' }).lean(),
        Voucher.find({ periodKey, status: 'posted' }).lean(),
      ]);

      const headMap = new Map(heads.map((h) => [h.code, h]));
      let totalIncome = 0;
      let totalExpense = 0;
      for (const v of periodVouchers) {
        for (const e of v.entries || []) {
          const head = headMap.get(e.accountCode);
          if (head?.group === 'Income') totalIncome += (e.credit || 0) - (e.debit || 0);
          if (head?.group === 'Expense') totalExpense += (e.debit || 0) - (e.credit || 0);
        }
      }

      totalIncome = Math.round(totalIncome * 100) / 100;
      totalExpense = Math.round(totalExpense * 100) / 100;
      const netSurplus = Math.round((totalIncome - totalExpense) * 100) / 100;

      const newStatus = action === 'lock_period' ? 'locked' : 'closed';
      const period = await AccountingPeriod.findOneAndUpdate(
        { periodKey },
        {
          periodKey,
          status: newStatus,
          totalIncome,
          totalExpense,
          netSurplus,
          closedBy: sessionUser.name,
          closedById: sessionUser.id,
          closedAt: new Date(),
          notes: notes || `Monthly closing executed by ${sessionUser.name}`,
        },
        { upsert: true, new: true }
      );

      await AuditLog.create({
        userId: sessionUser.id,
        userEmail: sessionUser.email,
        userRole: sessionUser.role,
        action: newStatus === 'locked' ? 'ACCOUNTING_PERIOD_LOCKED' : 'ACCOUNTING_PERIOD_CLOSED',
        resource: 'AccountingPeriod',
        resourceId: periodKey,
        outcome: 'success',
        details: `${newStatus.toUpperCase()} accounting period ${periodKey} (Income: ৳${totalIncome}, Expense: ৳${totalExpense}, Net: ৳${netSurplus})`,
        branch: sessionUser.branch,
      });

      return NextResponse.json({ success: true, period });
    }

    return NextResponse.json({ error: 'Invalid accounting period action.' }, { status: 400 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Accounting period update failed';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
