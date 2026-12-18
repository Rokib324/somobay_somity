import { NextRequest, NextResponse } from 'next/server';
import { esErrorResponse, orderDocsByEsIds, searchIndexIds } from '@/lib/search-queries';
import connectDB from '@/lib/db';
import Voucher from '@/models/Voucher';
import AccountHead from '@/models/AccountHead';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest, hasMinRole } from '@/lib/auth';
import {
  approveAndPostPendingVoucher,
  createReversalVoucher,
  ensureDefaultChartOfAccounts,
  postBalancedVoucher,
} from '@/lib/accounting';

const VOUCHER_APPROVER_ROLES = ['Treasurer', 'Vice Chairman', 'Chairman', 'Super Admin'];

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }

    await connectDB();
    await ensureDefaultChartOfAccounts();

    const { searchParams } = new URL(req.url);
    const type = searchParams.get('type') || '';
    const status = searchParams.get('status') || '';
    const branch = searchParams.get('branch') || '';
    const search = (searchParams.get('search') || '').trim();
    const fromParam = searchParams.get('from');
    const toParam = searchParams.get('to');

    let vouchers;
    if (search) {
      try {
        const esRes = await searchIndexIds('vouchers', {
          queryText: search,
          exactTerms: {
            type: type && type !== 'all' ? type : undefined,
            status: status && status !== 'all' ? status : undefined,
            branch: branch && branch !== 'All' ? branch : undefined,
          },
          dateField: 'date',
          dateFrom: fromParam ? new Date(`${fromParam}T00:00:00`) : undefined,
          dateTo: toParam ? new Date(`${toParam}T23:59:59.999`) : undefined,
          size: 150,
        });
        const rawVouchers = esRes.ids.length
          ? await Voucher.find({ _id: { $in: esRes.ids } }).lean()
          : [];
        vouchers = orderDocsByEsIds(rawVouchers, esRes.ids);
      } catch (esErr) {
        return esErrorResponse(esErr);
      }
    } else {
      const query: Record<string, unknown> = {};
      if (type && type !== 'all') query.type = type;
      if (status && status !== 'all') query.status = status;
      if (branch && branch !== 'All') query.branch = branch;
      if (fromParam || toParam) {
        const range: Record<string, Date> = {};
        if (fromParam) range.$gte = new Date(`${fromParam}T00:00:00`);
        if (toParam) range.$lte = new Date(`${toParam}T23:59:59.999`);
        query.date = range;
      }

      vouchers = await Voucher.find(query)
        .sort({ date: -1, createdAt: -1 })
        .limit(150)
        .lean();
    }

    const [pendingCount, accounts] = await Promise.all([
      Voucher.countDocuments({ status: 'pending_approval' }),
      AccountHead.find({ type: 'detail', status: 'active' }).sort({ code: 1 }).lean(),
    ]);

    return NextResponse.json({ vouchers, pendingCount, accounts });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to load vouchers';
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
        { error: 'Forbidden — insufficient role to prepare financial vouchers.' },
        { status: 403 }
      );
    }

    await connectDB();
    await ensureDefaultChartOfAccounts();

    const body = await req.json();
    const {
      type,
      date,
      entries,
      narration,
      branch,
      paymentMethod,
      paymentReference,
      submitMode = 'approval',
    } = body;

    if (!['receipt', 'payment', 'journal', 'contra'].includes(type)) {
      return NextResponse.json({ error: 'Invalid voucher type.' }, { status: 400 });
    }
    if (!narration || !String(narration).trim()) {
      return NextResponse.json({ error: 'Voucher narration / particulars are required.' }, { status: 400 });
    }

    // Maker-Checker rule: only Chairman / Super Admin may direct-post without dual-control; all others enter pending_approval
    const canDirectPost =
      submitMode === 'post_now' && ['Chairman', 'Super Admin'].includes(sessionUser.role);
    const voucherStatus = canDirectPost ? 'posted' : 'pending_approval';

    const voucher = await postBalancedVoucher({
      type,
      date: date || new Date(),
      entries,
      narration: String(narration).trim(),
      preparedBy: sessionUser.name,
      makerId: sessionUser.id,
      approvedBy: canDirectPost ? sessionUser.name : undefined,
      approvedById: canDirectPost ? sessionUser.id : undefined,
      branch: String(branch || sessionUser.branch || 'Head Office (Dhaka)'),
      status: voucherStatus,
      sourceModule: 'manual',
      paymentMethod: paymentMethod || undefined,
      paymentReference: paymentReference || undefined,
    });

    await AuditLog.create({
      userId: sessionUser.id,
      userEmail: sessionUser.email,
      userRole: sessionUser.role,
      action: canDirectPost ? 'VOUCHER_POSTED_DIRECT' : 'VOUCHER_SUBMITTED_FOR_APPROVAL',
      resource: 'Voucher',
      resourceId: String(voucher._id),
      outcome: 'success',
      details: `${voucher.voucherNo} (${type}, ৳${voucher.totalDebit}) created as ${voucherStatus} by ${sessionUser.name}`,
      branch: voucher.branch,
    });

    return NextResponse.json({ success: true, voucher }, { status: 201 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to create voucher';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (!VOUCHER_APPROVER_ROLES.includes(sessionUser.role)) {
      return NextResponse.json(
        { error: 'Forbidden — Treasurer, Vice Chairman, Chairman, or Super Admin required for voucher approval/reversal.' },
        { status: 403 }
      );
    }

    await connectDB();
    const body = await req.json();
    const { voucherId, action, reason } = body;
    if (!voucherId) {
      return NextResponse.json({ error: 'voucherId is required.' }, { status: 400 });
    }

    if (action === 'approve') {
      const voucher = await approveAndPostPendingVoucher({
        voucherId: String(voucherId),
        actorName: sessionUser.name,
        actorId: sessionUser.id,
        actorRole: sessionUser.role,
        actorEmail: sessionUser.email,
      });
      return NextResponse.json({ success: true, voucher });
    }

    if (action === 'reject') {
      if (!reason || !String(reason).trim()) {
        return NextResponse.json({ error: 'Rejection reason is required.' }, { status: 400 });
      }
      const voucher = await Voucher.findById(voucherId);
      if (!voucher) return NextResponse.json({ error: 'Voucher not found.' }, { status: 404 });
      if (voucher.status !== 'pending_approval' && voucher.status !== 'draft') {
        return NextResponse.json(
          { error: `Only pending vouchers can be rejected (current status: ${voucher.status}).` },
          { status: 400 }
        );
      }

      voucher.status = 'rejected';
      voucher.rejectionReason = String(reason).trim();
      voucher.approvedBy = sessionUser.name;
      voucher.approvedById = sessionUser.id;
      voucher.approvedAt = new Date();
      await voucher.save();

      await AuditLog.create({
        userId: sessionUser.id,
        userEmail: sessionUser.email,
        userRole: sessionUser.role,
        action: 'VOUCHER_REJECTED',
        resource: 'Voucher',
        resourceId: String(voucher._id),
        outcome: 'success',
        details: `Rejected voucher ${voucher.voucherNo}. Reason: ${reason}`,
        branch: voucher.branch,
      });

      return NextResponse.json({ success: true, voucher });
    }

    if (action === 'reverse') {
      if (!reason || !String(reason).trim()) {
        return NextResponse.json(
          { error: 'Mandatory audit reason is required to reverse a posted voucher.' },
          { status: 400 }
        );
      }
      const result = await createReversalVoucher({
        voucherId: String(voucherId),
        actorName: sessionUser.name,
        actorId: sessionUser.id,
        actorEmail: sessionUser.email,
        actorRole: sessionUser.role,
        reason: String(reason).trim(),
      });
      return NextResponse.json({ success: true, ...result });
    }

    return NextResponse.json({ error: 'Invalid voucher action.' }, { status: 400 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Voucher action failed';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
