import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/db';
import LoanAccount, { ILoanAccount } from '@/models/LoanAccount';
import Member from '@/models/Member';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest, hasMinRole } from '@/lib/auth';
import { buildLoanSchedule } from '@/lib/loan-calculator';
import {
  postBalancedVoucher,
  resolveLoanReceivableHead,
} from '@/lib/accounting';

// GET loans ready for disbursement or already disbursed
export async function GET(req: NextRequest) {
  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    const statusParam = searchParams.get('status') || 'approved';

    const query: Record<string, unknown> =
      statusParam === 'disbursed_history'
        ? { status: { $in: ['active', 'disbursed', 'closed', 'overdue'] } }
        : statusParam === 'all'
        ? {}
        : { status: statusParam as ILoanAccount['status'] };

    const loans = await LoanAccount.find(query)
      .populate('memberId', 'accountNo name mobile nid branch photo')
      .populate('guarantorMemberId', 'accountNo name mobile nid branch')
      .sort({ disbursementDate: -1, applicationDate: -1 })
      .lean();

    return NextResponse.json({ loans });
  } catch {
    return NextResponse.json({ error: 'Failed to fetch disbursements' }, { status: 500 });
  }
}

// POST — disburse an approved loan
export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (!hasMinRole(sessionUser.role, 'Vice Chairman')) {
      return NextResponse.json(
        { error: 'Forbidden — only Vice Chairman or Chairman can disburse loans.' },
        { status: 403 }
      );
    }

    await connectDB();
    const { loanId } = await req.json();
    if (!loanId || !mongoose.Types.ObjectId.isValid(String(loanId))) {
      return NextResponse.json({ error: 'Valid loanId is required.' }, { status: 400 });
    }

    const loan = await LoanAccount.findById(loanId);
    if (!loan) return NextResponse.json({ error: 'Loan not found' }, { status: 404 });
    if (loan.status !== 'approved') {
      return NextResponse.json(
        { error: `Only approved loans can be disbursed. Current status is "${loan.status}".` },
        { status: 400 }
      );
    }

    const now = new Date();
    loan.status = 'active';
    loan.disbursementDate = now;
    loan.disbursedBy = sessionUser.name;

    // Anchor unpaid repayment schedule to actual disbursement date
    if ((loan.paidAmount || 0) === 0 && loan.principalAmount > 0 && loan.installments > 0) {
      const rebuilt = buildLoanSchedule({
        principalAmount: loan.principalAmount,
        interestRate: loan.interestRate,
        interestType: loan.interestType === 'declining' ? 'declining' : 'flat',
        installments: loan.installments,
        installmentType: loan.installmentType,
        startDate: now,
      });
      loan.interestAmount = rebuilt.totalInterest;
      loan.totalAmount = rebuilt.totalPayable;
      loan.dueAmount = rebuilt.totalPayable;
      loan.installmentAmount = rebuilt.installmentAmount;
      loan.schedule = rebuilt.schedule.map((row) => ({
        installmentNo: row.installmentNo,
        dueDate: row.dueDate,
        principal: row.principal,
        interest: row.interest,
        total: row.total,
        paidAmount: 0,
        status: 'pending',
      }));
    }

    await loan.save();

    await Member.findByIdAndUpdate(loan.memberId, {
      $inc: { totalLoan: loan.principalAmount },
    });

    const loanAssetHead = await resolveLoanReceivableHead(loan.productName);
    await postBalancedVoucher({
      type: 'payment',
      date: now,
      entries: [
        {
          accountCode: loanAssetHead.code,
          accountName: loanAssetHead.name,
          debit: loan.principalAmount,
          credit: 0,
          narration: `Loan principal disbursed (${loan.loanNo} — ${loan.memberName})`,
        },
        {
          accountCode: '1101',
          accountName: 'Cash in Hand',
          debit: 0,
          credit: loan.principalAmount,
          narration: `Loan cash disbursement (${loan.loanNo})`,
        },
      ],
      narration: `Loan Disbursement ${loan.loanNo} (${loan.productName}) — ${loan.memberName}`,
      preparedBy: loan.approvedBy || sessionUser.name,
      approvedBy: sessionUser.name,
      approvedById: sessionUser.id,
      branch: loan.branch || sessionUser.branch || 'Main Branch',
      status: 'posted',
      sourceModule: 'loan_disbursement',
      sourceRef: loan.loanNo,
      memberId: loan.memberId,
      paymentMethod: 'Cash',
    });

    await AuditLog.create({
      userId: sessionUser.id,
      userEmail: sessionUser.email,
      userRole: sessionUser.role,
      action: 'LOAN_DISBURSED',
      resource: 'LoanAccount',
      resourceId: String(loan._id),
      outcome: 'success',
      details: `Disbursed ${loan.loanNo} (৳${loan.principalAmount}) to ${loan.memberName} by ${sessionUser.name}`,
      branch: loan.branch,
    });

    const populated = await LoanAccount.findById(loan._id)
      .populate('memberId', 'accountNo name mobile nid branch photo')
      .populate('guarantorMemberId', 'accountNo name mobile nid branch')
      .lean();

    return NextResponse.json({ success: true, loan: populated || loan });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to disburse loan';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
