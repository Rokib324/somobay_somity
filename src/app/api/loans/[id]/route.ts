import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/db';
import LoanAccount from '@/models/LoanAccount';
import Member from '@/models/Member';
import Collection from '@/models/Collection';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest, hasMinRole } from '@/lib/auth';
import { buildLoanSchedule } from '@/lib/loan-calculator';
import {
  postBalancedVoucher,
  resolveCashOrBankHead,
  resolveLoanReceivableHead,
} from '@/lib/accounting';

type Params = { params: Promise<{ id: string }> };

async function fetchPopulatedLoan(id: string) {
  return LoanAccount.findById(id)
    .populate('memberId', 'accountNo name mobile nid branch photo status address presentAddress occupation')
    .populate(
      'guarantorMemberId',
      'accountNo name mobile nid address presentAddress occupation photo signature branch status totalDeposit'
    )
    .lean();
}

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    await connectDB();
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'Invalid loan ID' }, { status: 400 });
    }
    const loan = await fetchPopulatedLoan(id);
    if (!loan) return NextResponse.json({ error: 'Loan not found' }, { status: 404 });
    return NextResponse.json(loan);
  } catch {
    return NextResponse.json({ error: 'Failed to fetch loan' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest, { params }: Params) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }

    await connectDB();
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'Invalid loan ID' }, { status: 400 });
    }

    const loan = await LoanAccount.findById(id);
    if (!loan) return NextResponse.json({ error: 'Loan not found' }, { status: 404 });

    const body = await req.json();
    const now = new Date();

    // 1. Update / Replace Personal Guarantor (with duplicate protection & history tracking)
    if (body.action === 'update_guarantor') {
      if (!hasMinRole(sessionUser.role, 'Officer')) {
        return NextResponse.json(
          { error: 'Forbidden — Officer role or higher required to update loan guarantor.' },
          { status: 403 }
        );
      }

      const newGuarantorId = String(body.guarantorMemberId || '').trim();
      if (!newGuarantorId || !mongoose.Types.ObjectId.isValid(newGuarantorId)) {
        return NextResponse.json({ error: 'A valid guarantor Member ID is required.' }, { status: 400 });
      }
      if (newGuarantorId === String(loan.memberId)) {
        return NextResponse.json(
          { error: 'Borrower cannot serve as their own loan guarantor.' },
          { status: 400 }
        );
      }
      if (
        loan.guarantorStatus !== 'terminated' &&
        loan.guarantorMemberId &&
        String(loan.guarantorMemberId) === newGuarantorId &&
        String(body.guarantorRelation || loan.guarantorRelation || '') === String(loan.guarantorRelation || '')
      ) {
        return NextResponse.json(
          { error: 'This member is already assigned as the active guarantor on this loan.' },
          { status: 409 }
        );
      }

      const nextGuarantor = await Member.findById(newGuarantorId).lean();
      if (!nextGuarantor) {
        return NextResponse.json({ error: 'Selected guarantor member not found.' }, { status: 404 });
      }
      if (nextGuarantor.status !== 'active') {
        return NextResponse.json(
          { error: `Guarantor ${nextGuarantor.name} is currently "${nextGuarantor.status}". Only active members may be assigned.` },
          { status: 400 }
        );
      }

      const reason = String(body.reason || 'Guarantor updated').trim();
      const relation = String(body.guarantorRelation || loan.guarantorRelation || 'Cooperative Member').trim();

      const history = Array.isArray(loan.guarantorHistory) ? [...loan.guarantorHistory] : [];
      const activeIdx = history.findIndex((h) => h.status === 'active');
      if (activeIdx >= 0) {
        history[activeIdx] = {
          ...history[activeIdx],
          status: 'changed',
          endedAt: now,
          changedBy: sessionUser.name,
          changedById: sessionUser.id,
          reason,
        };
      } else if (loan.guarantorName) {
        history.push({
          guarantorMemberId: loan.guarantorMemberId,
          guarantorAccountNo: loan.guarantorAccountNo,
          guarantorName: loan.guarantorName,
          guarantorRelation: loan.guarantorRelation,
          status: 'changed',
          assignedAt: loan.applicationDate || now,
          endedAt: now,
          changedBy: sessionUser.name,
          changedById: sessionUser.id,
          reason,
        });
      }

      history.push({
        guarantorMemberId: nextGuarantor._id,
        guarantorAccountNo: nextGuarantor.accountNo,
        guarantorName: nextGuarantor.name,
        guarantorRelation: relation,
        status: 'active',
        assignedAt: now,
        changedBy: sessionUser.name,
        changedById: sessionUser.id,
        reason,
      });

      loan.guarantorMemberId = nextGuarantor._id as mongoose.Types.ObjectId;
      loan.guarantorAccountNo = nextGuarantor.accountNo;
      loan.guarantorName = nextGuarantor.name;
      loan.guarantorNid = nextGuarantor.nid;
      loan.guarantorPhone = nextGuarantor.mobile;
      loan.guarantorRelation = relation;
      loan.guarantorPhoto = nextGuarantor.photo || '';
      loan.guarantorSignature = nextGuarantor.signature || '';
      loan.guarantorStatus = 'active';
      loan.guarantorHistory = history;

      await loan.save();

      await AuditLog.create({
        userId: sessionUser.id,
        userEmail: sessionUser.email,
        userRole: sessionUser.role,
        action: 'LOAN_GUARANTOR_UPDATED',
        resource: 'LoanAccount',
        resourceId: String(loan._id),
        outcome: 'success',
        details: `Guarantor for ${loan.loanNo} set to ${nextGuarantor.name} (${nextGuarantor.accountNo}). Reason: ${reason}`,
        branch: loan.branch,
      });

      return NextResponse.json(await fetchPopulatedLoan(id));
    }

    // 2. Terminate Personal Guarantor Relationship (preserving history)
    if (body.action === 'terminate_guarantor') {
      if (!hasMinRole(sessionUser.role, 'Secretary')) {
        return NextResponse.json(
          { error: 'Forbidden — Secretary role or higher required to terminate a loan guarantor.' },
          { status: 403 }
        );
      }

      if (loan.guarantorStatus === 'terminated' || (!loan.guarantorMemberId && !loan.guarantorName)) {
        return NextResponse.json(
          { error: 'No active guarantor exists to terminate on this loan.' },
          { status: 400 }
        );
      }

      const reason = String(body.reason || 'Guarantor relationship terminated').trim();
      const history = Array.isArray(loan.guarantorHistory) ? [...loan.guarantorHistory] : [];
      const activeIdx = history.findIndex((h) => h.status === 'active');

      if (activeIdx >= 0) {
        history[activeIdx] = {
          ...history[activeIdx],
          status: 'terminated',
          endedAt: now,
          changedBy: sessionUser.name,
          changedById: sessionUser.id,
          reason,
        };
      } else if (loan.guarantorName) {
        history.push({
          guarantorMemberId: loan.guarantorMemberId,
          guarantorAccountNo: loan.guarantorAccountNo,
          guarantorName: loan.guarantorName,
          guarantorRelation: loan.guarantorRelation,
          status: 'terminated',
          assignedAt: loan.applicationDate || now,
          endedAt: now,
          changedBy: sessionUser.name,
          changedById: sessionUser.id,
          reason,
        });
      }

      const previousName = loan.guarantorName || loan.guarantorAccountNo || 'Previous Guarantor';
      loan.guarantorMemberId = undefined;
      loan.guarantorStatus = 'terminated';
      loan.guarantorHistory = history;
      await loan.save();

      await AuditLog.create({
        userId: sessionUser.id,
        userEmail: sessionUser.email,
        userRole: sessionUser.role,
        action: 'LOAN_GUARANTOR_TERMINATED',
        resource: 'LoanAccount',
        resourceId: String(loan._id),
        outcome: 'success',
        details: `Guarantor (${previousName}) terminated on loan ${loan.loanNo}. Reason: ${reason}`,
        branch: loan.branch,
      });

      return NextResponse.json(await fetchPopulatedLoan(id));
    }

    // 3. Approval / Rejection
    if (body.status === 'approved' || body.status === 'rejected') {
      if (!hasMinRole(sessionUser.role, 'Secretary')) {
        return NextResponse.json(
          { error: 'Forbidden — Secretary or higher required to approve or reject loans.' },
          { status: 403 }
        );
      }
      if (loan.status !== 'pending_approval') {
        return NextResponse.json(
          { error: `Cannot change status from "${loan.status}" to "${body.status}".` },
          { status: 400 }
        );
      }
      loan.status = body.status;
      loan.approvedBy = sessionUser.name;
      await loan.save();

      await AuditLog.create({
        userId: sessionUser.id,
        userEmail: sessionUser.email,
        userRole: sessionUser.role,
        action: body.status === 'approved' ? 'LOAN_APPROVED' : 'LOAN_REJECTED',
        resource: 'LoanAccount',
        resourceId: String(loan._id),
        outcome: 'success',
        details: `Loan ${loan.loanNo} ${body.status} by ${sessionUser.name}`,
        branch: loan.branch,
      });

      return NextResponse.json(await fetchPopulatedLoan(id));
    }

    // 4. Disbursement
    if ((body.status === 'disbursed' || body.status === 'active') && loan.status === 'approved') {
      if (!hasMinRole(sessionUser.role, 'Vice Chairman')) {
        return NextResponse.json(
          { error: 'Forbidden — Vice Chairman or Chairman role required to disburse loans.' },
          { status: 403 }
        );
      }

      loan.status = body.status;
      loan.disbursementDate = now;
      loan.disbursedBy = sessionUser.name;

      // Re-anchor schedule dates to actual disbursement date if no payments have been collected yet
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
        details: `Loan ${loan.loanNo} disbursed (৳${loan.principalAmount}) by ${sessionUser.name}`,
        branch: loan.branch,
      });

      return NextResponse.json(await fetchPopulatedLoan(id));
    }

    // 5. Early settlement / closing
    if (body.status === 'closed') {
      if (!hasMinRole(sessionUser.role, 'Secretary')) {
        return NextResponse.json(
          { error: 'Forbidden — Secretary or higher required to close loan accounts.' },
          { status: 403 }
        );
      }
      if (loan.status === 'closed') {
        return NextResponse.json({ error: 'Loan is already closed.' }, { status: 400 });
      }
      const priorDue = Math.round((loan.dueAmount || 0) * 100) / 100;
      const rebateAmount = Math.max(0, Math.round((Number(body.rebateAmount) || 0) * 100) / 100);
      const settlementAmount = Math.max(0, Math.round((priorDue - Math.min(priorDue, rebateAmount)) * 100) / 100);
      const totalPayable = loan.totalAmount || loan.principalAmount + loan.interestAmount;
      const prevPaid = Math.max(0, totalPayable - priorDue);
      const principalRatio = totalPayable > 0 ? loan.principalAmount / totalPayable : 1;
      const prevPrincipalPaid = Math.min(loan.principalAmount, Math.round(prevPaid * principalRatio * 100) / 100);
      const unpaidPrincipal = Math.max(0, Math.round((loan.principalAmount - prevPrincipalPaid) * 100) / 100);
      const settledInterest = Math.max(0, Math.round((settlementAmount - unpaidPrincipal) * 100) / 100);
      const effectivePrincipalRecovery = Math.min(settlementAmount, unpaidPrincipal);

      loan.status = 'closed';
      loan.closingDate = now;
      loan.dueAmount = 0;
      loan.paidAmount = Math.round((prevPaid + settlementAmount) * 100) / 100;
      if (Array.isArray(loan.schedule)) {
        loan.schedule = loan.schedule.map((inst) => ({
          ...inst,
          paidAmount: inst.total,
          paidDate: inst.paidDate || now,
          status: 'paid',
        }));
      }

      await loan.save();
      if (effectivePrincipalRecovery > 0) {
        await Member.findByIdAndUpdate(loan.memberId, {
          $inc: { totalLoan: -effectivePrincipalRecovery },
        });
      }

      if (settlementAmount > 0) {
        const payMethod = String(body.paymentMethod || 'Cash');
        await Collection.create({
          date: now,
          memberId: loan.memberId,
          memberName: loan.memberName,
          accountNo: loan.loanNo,
          accountType: loan.productName,
          branch: loan.branch || sessionUser.branch || 'Main Branch',
          type: 'loan_installment',
          accountId: loan._id,
          amount: settlementAmount,
          principalAmount: effectivePrincipalRecovery,
          interestAmount: settledInterest,
          paymentMethod: payMethod,
          collectedBy: sessionUser.name,
          collectedById: sessionUser.id,
          reference: `SETTLE-${loan.loanNo}`,
          notes: rebateAmount > 0
            ? `Final settlement & loan closing (Rebate: ৳${rebateAmount})`
            : 'Final settlement & loan closing',
        });

        const cashOrBankHead = await resolveCashOrBankHead(payMethod);
        const loanHead = await resolveLoanReceivableHead(loan.productName);
        const settleEntries: Array<{
          accountCode: string;
          accountName?: string;
          debit: number;
          credit: number;
          narration?: string;
        }> = [
          {
            accountCode: cashOrBankHead.code,
            accountName: cashOrBankHead.name,
            debit: settlementAmount,
            credit: 0,
            narration: `Final loan settlement received (${loan.loanNo})`,
          },
        ];
        if (effectivePrincipalRecovery > 0) {
          settleEntries.push({
            accountCode: loanHead.code,
            accountName: loanHead.name,
            debit: 0,
            credit: effectivePrincipalRecovery,
            narration: `Principal settled (${loan.loanNo})`,
          });
        }
        if (settledInterest > 0) {
          settleEntries.push({
            accountCode: '4100',
            accountName: 'Loan Interest Income',
            debit: 0,
            credit: settledInterest,
            narration: `Interest collected on settlement (${loan.loanNo})`,
          });
        }
        await postBalancedVoucher({
          type: 'receipt',
          date: now,
          entries: settleEntries,
          narration: `Loan Final Settlement ${loan.loanNo} — ${loan.memberName} (Principal ৳${effectivePrincipalRecovery}, Interest ৳${settledInterest}${rebateAmount > 0 ? `, Rebate ৳${rebateAmount}` : ''})`,
          preparedBy: sessionUser.name,
          makerId: sessionUser.id,
          approvedBy: sessionUser.name,
          approvedById: sessionUser.id,
          branch: loan.branch || sessionUser.branch || 'Main Branch',
          status: 'posted',
          sourceModule: 'loan_settlement',
          sourceRef: loan.loanNo,
          memberId: loan.memberId,
          paymentMethod: payMethod,
        });
      }

      await AuditLog.create({
        userId: sessionUser.id,
        userEmail: sessionUser.email,
        userRole: sessionUser.role,
        action: 'LOAN_CLOSED',
        resource: 'LoanAccount',
        resourceId: String(loan._id),
        outcome: 'success',
        details: `Loan ${loan.loanNo} closed/settled by ${sessionUser.name} (Collected: ৳${settlementAmount}, Principal: ৳${effectivePrincipalRecovery}, Rebate: ৳${rebateAmount})`,
        branch: loan.branch,
      });

      return NextResponse.json(await fetchPopulatedLoan(id));
    }

    // Safe non-financial metadata update (e.g. purpose)
    if (body.purpose !== undefined) {
      if (!hasMinRole(sessionUser.role, 'Officer')) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      loan.purpose = String(body.purpose).trim();
      await loan.save();
      return NextResponse.json(await fetchPopulatedLoan(id));
    }

    return NextResponse.json({ error: 'Unsupported or invalid loan update operation.' }, { status: 400 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to update loan';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
