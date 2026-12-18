import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/db';
import LoanAccount from '@/models/LoanAccount';
import LoanProduct from '@/models/LoanProduct';
import Member from '@/models/Member';
import Approval from '@/models/Approval';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest, hasMinRole } from '@/lib/auth';
import { buildLoanSchedule } from '@/lib/loan-calculator';
import { createWithSequentialCode, approvalNoSequence } from '@/lib/sequence';
import {
  esErrorResponse,
  orderDocsByEsIds,
  searchIndexIds,
} from '@/lib/search-queries';

export async function GET(req: NextRequest) {
  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    const search = (searchParams.get('search') || '').trim();
    const status = searchParams.get('status') || '';
    const branch = searchParams.get('branch') || '';
    const memberId = searchParams.get('memberId') || '';
    const guarantorMemberId = searchParams.get('guarantorMemberId') || '';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.max(1, Math.min(200, parseInt(searchParams.get('limit') || '20', 10) || 20));

    const outstandingPromise = LoanAccount.aggregate([
      { $match: { status: { $in: ['active', 'disbursed', 'overdue'] } } },
      { $group: { _id: null, total: { $sum: '$dueAmount' } } },
    ]);

    if (search) {
      const esRes = await searchIndexIds('loan_accounts', {
        queryText: search,
        exactTerms: {
          status: status || undefined,
          branch: branch || undefined,
          memberId: memberId && mongoose.Types.ObjectId.isValid(memberId) ? memberId : undefined,
          guarantorMemberId:
            guarantorMemberId && mongoose.Types.ObjectId.isValid(guarantorMemberId)
              ? guarantorMemberId
              : undefined,
        },
        from: (page - 1) * limit,
        size: limit,
      });

      const [rawLoans, outstanding] = await Promise.all([
        esRes.ids.length
          ? LoanAccount.find({
              _id: { $in: esRes.ids },
              ...(guarantorMemberId ? { guarantorStatus: { $ne: 'terminated' } } : {}),
            })
              .populate('memberId', 'accountNo name mobile nid branch photo status')
              .populate(
                'guarantorMemberId',
                'accountNo name mobile nid address presentAddress occupation photo signature branch status totalDeposit'
              )
              .lean()
          : Promise.resolve([]),
        outstandingPromise,
      ]);

      return NextResponse.json({
        loans: orderDocsByEsIds(rawLoans, esRes.ids),
        totalOutstanding: outstanding[0]?.total ?? 0,
        pagination: {
          total: esRes.total,
          page,
          limit,
          pages: Math.ceil(esRes.total / limit),
        },
        searchMeta: { engine: 'elasticsearch', tookMs: esRes.tookMs },
      });
    }

    const query: Record<string, unknown> = {};
    if (status) query.status = status;
    if (branch) query.branch = branch;
    if (memberId && mongoose.Types.ObjectId.isValid(memberId)) {
      query.memberId = memberId;
    }
    if (guarantorMemberId && mongoose.Types.ObjectId.isValid(guarantorMemberId)) {
      query.guarantorMemberId = guarantorMemberId;
      query.guarantorStatus = { $ne: 'terminated' };
    }

    const [total, loans, outstanding] = await Promise.all([
      LoanAccount.countDocuments(query),
      LoanAccount.find(query)
        .populate('memberId', 'accountNo name mobile nid branch photo status')
        .populate(
          'guarantorMemberId',
          'accountNo name mobile nid address presentAddress occupation photo signature branch status totalDeposit'
        )
        .sort({ applicationDate: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      outstandingPromise,
    ]);

    return NextResponse.json({
      loans,
      totalOutstanding: outstanding[0]?.total ?? 0,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    return esErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (!hasMinRole(sessionUser.role, 'Officer')) {
      return NextResponse.json(
        { error: 'Forbidden — only Officer or higher roles can submit loan applications.' },
        { status: 403 }
      );
    }

    await connectDB();
    const body = await req.json();

    // 1. Validate borrower member
    if (!body.memberId || !mongoose.Types.ObjectId.isValid(String(body.memberId))) {
      return NextResponse.json({ error: 'A valid borrowing Member ID is required.' }, { status: 400 });
    }
    const borrower = await Member.findById(body.memberId).lean();
    if (!borrower) {
      return NextResponse.json({ error: 'Borrowing member not found.' }, { status: 404 });
    }
    if (borrower.status !== 'active') {
      return NextResponse.json(
        { error: `Member ${borrower.name} is currently "${borrower.status}". Only active members may apply for a loan.` },
        { status: 400 }
      );
    }

    // 2. Validate & resolve Loan Product (server-side financial configuration)
    let product = null;
    if (body.productId && mongoose.Types.ObjectId.isValid(String(body.productId))) {
      product = await LoanProduct.findById(body.productId).lean();
    } else if (body.productName) {
      product = await LoanProduct.findOne({ name: String(body.productName).trim() }).lean();
    }

    const principal = Number(body.principalAmount);
    const installments = Math.floor(Number(body.installments));
    if (!Number.isFinite(principal) || principal <= 0) {
      return NextResponse.json({ error: 'Loan principal amount must be greater than zero.' }, { status: 400 });
    }
    if (!Number.isFinite(installments) || installments <= 0) {
      return NextResponse.json({ error: 'Number of installments must be greater than zero.' }, { status: 400 });
    }

    if (product) {
      if (product.status !== 'active') {
        return NextResponse.json({ error: `Loan product "${product.name}" is inactive.` }, { status: 400 });
      }
      if (principal < product.minAmount || principal > product.maxAmount) {
        return NextResponse.json(
          {
            error: `Principal must be between ৳ ${product.minAmount.toLocaleString()} and ৳ ${product.maxAmount.toLocaleString()} for ${product.name}.`,
          },
          { status: 400 }
        );
      }
      if (installments < product.minTermMonths || installments > product.maxTermMonths) {
        return NextResponse.json(
          {
            error: `Term for ${product.name} must be between ${product.minTermMonths} and ${product.maxTermMonths} installments.`,
          },
          { status: 400 }
        );
      }
    }

    const interestRate = product ? Number(product.interestRate) : Number(body.interestRate);
    if (!Number.isFinite(interestRate) || interestRate < 0) {
      return NextResponse.json({ error: 'A valid non-negative interest rate is required.' }, { status: 400 });
    }

    const interestType: 'flat' | 'declining' = product
      ? product.interestType
      : body.interestType === 'declining'
      ? 'declining'
      : 'flat';

    const requestedType = String(body.installmentType || product?.installmentType || 'Monthly');
    const installmentType: 'Daily' | 'Weekly' | 'Monthly' =
      requestedType === 'Daily' || requestedType === 'Weekly' ? requestedType : 'Monthly';

    // 3. Validate Personal Guarantor Particulars (linked member — Single Source of Truth)
    const rawGuarantorId =
      body.guarantorMemberId || body.guarantor?.memberId || '';
    if (!rawGuarantorId || !mongoose.Types.ObjectId.isValid(String(rawGuarantorId))) {
      return NextResponse.json(
        { error: 'Please select an existing active member as Personal Guarantor.' },
        { status: 400 }
      );
    }
    if (String(rawGuarantorId) === String(borrower._id)) {
      return NextResponse.json(
        { error: 'A member cannot act as guarantor for their own loan application.' },
        { status: 400 }
      );
    }

    const guarantorMember = await Member.findById(rawGuarantorId).lean();
    if (!guarantorMember) {
      return NextResponse.json({ error: 'Selected guarantor member not found.' }, { status: 404 });
    }
    if (guarantorMember.status !== 'active') {
      return NextResponse.json(
        { error: `Guarantor ${guarantorMember.name} is currently "${guarantorMember.status}" and cannot guarantee a new loan.` },
        { status: 400 }
      );
    }

    const guarantorRelation = String(
      body.guarantorRelation || body.guarantor?.relation || 'Cooperative Member'
    ).trim();

    // 4. Compute authoritative repayment schedule on the backend
    const applicationDate = new Date();
    const computed = buildLoanSchedule({
      principalAmount: principal,
      interestRate,
      interestType,
      installments,
      installmentType,
      startDate: applicationDate,
    });

    const year = applicationDate.getFullYear();
    const initialHistoryEntry = {
      guarantorMemberId: guarantorMember._id,
      guarantorAccountNo: guarantorMember.accountNo,
      guarantorName: guarantorMember.name,
      guarantorRelation,
      status: 'active' as const,
      assignedAt: applicationDate,
      changedBy: sessionUser.name,
      changedById: sessionUser.id,
      reason: 'Initial loan application guarantee',
    };

    const loan = await createWithSequentialCode(
      { model: LoanAccount, field: 'loanNo', prefix: `LN-${year}-`, startAt: 1, pad: 3 },
      (code) =>
        LoanAccount.create({
          loanNo: code,
          memberId: borrower._id,
          memberName: borrower.name,
          productId: product?._id || body.productId || undefined,
          productName: product?.name || String(body.productName || 'General Loan'),
          principalAmount: computed.principalAmount,
          interestRate: computed.interestRate,
          interestType: computed.interestType,
          interestAmount: computed.totalInterest,
          totalAmount: computed.totalPayable,
          paidAmount: 0,
          dueAmount: computed.totalPayable,
          installments: computed.installments,
          installmentAmount: computed.installmentAmount,
          installmentType: computed.installmentType,
          applicationDate,
          status: 'pending_approval',
          branch: String(body.branch || borrower.branch || sessionUser.branch || 'Main Branch'),
          purpose: String(body.purpose || '').trim(),
          guarantorMemberId: guarantorMember._id,
          guarantorAccountNo: guarantorMember.accountNo,
          guarantorName: guarantorMember.name,
          guarantorNid: guarantorMember.nid,
          guarantorPhone: guarantorMember.mobile,
          guarantorRelation,
          guarantorPhoto: guarantorMember.photo || '',
          guarantorSignature: guarantorMember.signature || '',
          guarantorStatus: 'active',
          guarantorHistory: [initialHistoryEntry],
          schedule: computed.schedule.map((row) => ({
            installmentNo: row.installmentNo,
            dueDate: row.dueDate,
            principal: row.principal,
            interest: row.interest,
            total: row.total,
            paidAmount: 0,
            status: 'pending',
          })),
        })
    );

    const loanNo: string = loan.loanNo;

    // 5. Create Approval record for executive workflow
    try {
      await createWithSequentialCode(approvalNoSequence(Approval), (approvalNo) =>
        Approval.create({
          approvalNo,
          type: 'loan',
          title: `Loan Application: ৳ ${computed.principalAmount.toLocaleString()} (${borrower.name})`,
          description: `Product: ${loan.productName} | ${loan.installments} ${loan.installmentType} installments | Guarantor: ${guarantorMember.name} (${guarantorMember.accountNo}) | Purpose: ${loan.purpose || 'General Loan'}`,
          entityId: loan._id,
          entityModel: 'LoanAccount',
          referenceNo: loanNo,
          memberId: borrower._id,
          memberName: borrower.name,
          amount: computed.principalAmount,
          branch: loan.branch,
          status: 'pending',
          currentStage: 'secretary',
          steps: [],
          submittedBy: sessionUser.name,
          submittedAt: applicationDate,
          metadata: {
            productName: loan.productName,
            principalAmount: loan.principalAmount,
            totalAmount: loan.totalAmount,
            installments: loan.installments,
            installmentAmount: loan.installmentAmount,
            interestRate: loan.interestRate,
            interestType: loan.interestType,
            guarantorAccountNo: guarantorMember.accountNo,
            guarantorName: guarantorMember.name,
          },
        })
      );
    } catch (appErr) {
      console.error('Failed to create Approval record for loan:', appErr);
    }

    await AuditLog.create({
      userId: sessionUser.id,
      userEmail: sessionUser.email,
      userRole: sessionUser.role,
      action: 'LOAN_APPLIED',
      resource: 'LoanAccount',
      resourceId: String(loan._id),
      outcome: 'success',
      details: `Loan ${loanNo} applied by ${borrower.name} (${borrower.accountNo}) for ৳${computed.principalAmount} with guarantor ${guarantorMember.name} (${guarantorMember.accountNo})`,
      branch: loan.branch,
    });

    const populated = await LoanAccount.findById(loan._id)
      .populate('memberId', 'accountNo name mobile nid branch photo status')
      .populate(
        'guarantorMemberId',
        'accountNo name mobile nid address presentAddress occupation photo signature branch status totalDeposit'
      )
      .lean();

    return NextResponse.json(populated || loan, { status: 201 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to create loan';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
