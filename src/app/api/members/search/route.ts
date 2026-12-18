import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import Member from '@/models/Member';
import DepositAccount from '@/models/DepositAccount';
import LoanAccount from '@/models/LoanAccount';
import { getSessionUserFromRequest } from '@/lib/auth';
import {
  esErrorResponse,
  orderDocsByEsIds,
  searchMembersMultiIndex,
} from '@/lib/search-queries';

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    await connectDB();
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim();
    const statusFilter = searchParams.get('status') || 'active';
    const excludeId = searchParams.get('excludeId') || '';

    if (!q) {
      return NextResponse.json({ members: [], engine: 'elasticsearch', tookMs: 0 });
    }

    const { memberIds: esMemberIds, tookMs } = await searchMembersMultiIndex({
      queryText: q,
      statusFilter,
      excludeId,
      limit: 15,
    });

    if (esMemberIds.length === 0) {
      return NextResponse.json({ members: [], engine: 'elasticsearch', tookMs });
    }

    const rawMembers = await Member.find({ _id: { $in: esMemberIds } }).lean();
    const members = orderDocsByEsIds(rawMembers, esMemberIds);
    const memberIds = members.map((m) => m._id);

    const [accounts, memberLoans, guaranteedLoans] = await Promise.all([
      DepositAccount.find({
        memberId: { $in: memberIds },
      })
        .sort({ createdAt: 1 })
        .lean(),
      LoanAccount.find({
        memberId: { $in: memberIds },
        status: { $in: ['active', 'disbursed', 'overdue'] },
      })
        .sort({ applicationDate: -1 })
        .lean(),
      LoanAccount.find({
        guarantorMemberId: { $in: memberIds },
        guarantorStatus: { $ne: 'terminated' },
        status: { $in: ['pending_approval', 'approved', 'disbursed', 'active', 'overdue'] },
      })
        .select('guarantorMemberId principalAmount dueAmount loanNo')
        .lean(),
    ]);

    const accountsByMember: Record<string, typeof accounts> = {};
    accounts.forEach((acc) => {
      const mid = acc.memberId.toString();
      if (!accountsByMember[mid]) accountsByMember[mid] = [];
      accountsByMember[mid].push(acc);
    });

    const loansByMember: Record<string, typeof memberLoans> = {};
    memberLoans.forEach((ln) => {
      const mid = ln.memberId.toString();
      if (!loansByMember[mid]) loansByMember[mid] = [];
      loansByMember[mid].push(ln);
    });

    const guaranteedByMember: Record<string, { count: number; totalExposure: number }> = {};
    guaranteedLoans.forEach((l) => {
      if (!l.guarantorMemberId) return;
      const gid = l.guarantorMemberId.toString();
      if (!guaranteedByMember[gid]) guaranteedByMember[gid] = { count: 0, totalExposure: 0 };
      guaranteedByMember[gid].count += 1;
      guaranteedByMember[gid].totalExposure += Number(l.dueAmount || l.principalAmount || 0);
    });

    const enriched = members.map((m) => {
      const mid = m._id.toString();
      return {
        ...m,
        accounts: accountsByMember[mid] || [],
        loans: loansByMember[mid] || [],
        guaranteedLoanCount: guaranteedByMember[mid]?.count || 0,
        guaranteedExposure: guaranteedByMember[mid]?.totalExposure || 0,
      };
    });

    return NextResponse.json({
      members: enriched,
      engine: 'elasticsearch',
      tookMs,
    });
  } catch (err) {
    return esErrorResponse(err);
  }
}
