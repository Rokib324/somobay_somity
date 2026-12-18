import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/db';
import WithdrawalRequest from '@/models/WithdrawalRequest';
import DepositAccount from '@/models/DepositAccount';
import SavingsProduct from '@/models/SavingsProduct';
import Member from '@/models/Member';
import Collection from '@/models/Collection';
import Approval from '@/models/Approval';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest, hasMinRole } from '@/lib/auth';
import { createWithSequentialCode, approvalNoSequence, isDuplicateKeyError } from '@/lib/sequence';
import { sendTransactionSms } from '@/lib/sms';
import { esErrorResponse, orderDocsByEsIds, searchIndexIds } from '@/lib/search-queries';
import {
  postBalancedVoucher,
  resolveCashOrBankHead,
  resolveDepositLiabilityHead,
} from '@/lib/accounting';

const ALLOWED_PAYMENT_METHODS = [
  'Cash',
  'bKash',
  'Nagad',
  'Rocket',
  'Bank Transfer',
  'Card/POS',
  'Other Digital Payment',
];

async function resolveAccountWithdrawalRules(account: {
  type: string;
  productId?: mongoose.Types.ObjectId;
  minRequiredBalance?: number;
  withdrawalRules?: string;
}) {
  let product = null;
  if (account.productId) {
    product = await SavingsProduct.findById(account.productId).lean();
  }
  if (!product) {
    product = await SavingsProduct.findOne({ name: account.type }).lean();
  }

  const minRequiredBalance =
    typeof account.minRequiredBalance === 'number' && account.minRequiredBalance >= 0
      ? account.minRequiredBalance
      : product?.minRequiredBalance ?? 0;

  const isShareCapital =
    account.type.toLowerCase().includes('share capital') ||
    (account.withdrawalRules || product?.withdrawalRules || '')
      .toLowerCase()
      .includes('non-withdrawable');

  const withdrawalRules =
    account.withdrawalRules || product?.withdrawalRules || 'Anytime (keeping minimum required balance)';

  return {
    minRequiredBalance,
    isNonWithdrawable: isShareCapital,
    withdrawalRules,
  };
}

export async function GET(req: NextRequest) {
  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status') || '';
    const search = (searchParams.get('search') || '').trim();
    const memberId = (searchParams.get('memberId') || '').trim();
    const accountId = (searchParams.get('accountId') || '').trim();

    let requests;
    if (search) {
      try {
        const esRes = await searchIndexIds('withdrawal_requests', {
          queryText: search,
          exactTerms: {
            status: status || undefined,
            memberId: memberId && mongoose.Types.ObjectId.isValid(memberId) ? memberId : undefined,
            accountId: accountId && mongoose.Types.ObjectId.isValid(accountId) ? accountId : undefined,
          },
          size: 150,
        });
        const raw = esRes.ids.length
          ? await WithdrawalRequest.find({ _id: { $in: esRes.ids } }).lean()
          : [];
        requests = orderDocsByEsIds(raw, esRes.ids);
      } catch (esErr) {
        return esErrorResponse(esErr);
      }
    } else {
      const query: Record<string, unknown> = {};
      if (status) query.status = status;
      if (memberId && mongoose.Types.ObjectId.isValid(memberId)) {
        query.memberId = memberId;
      }
      if (accountId && mongoose.Types.ObjectId.isValid(accountId)) {
        query.accountId = accountId;
      }

      requests = await WithdrawalRequest.find(query)
        .sort({ createdAt: -1 })
        .limit(150)
        .lean();
    }

    const [pendingCount, approvedCount, rejectedCount, cancelledCount] = await Promise.all([
      WithdrawalRequest.countDocuments({ status: 'Pending' }),
      WithdrawalRequest.countDocuments({ status: 'Approved' }),
      WithdrawalRequest.countDocuments({ status: 'Rejected' }),
      WithdrawalRequest.countDocuments({ status: 'Cancelled' }),
    ]);

    return NextResponse.json({
      withdrawals: requests,
      stats: { pendingCount, approvedCount, rejectedCount, cancelledCount },
    });
  } catch {
    return NextResponse.json({ error: 'Failed to fetch withdrawals' }, { status: 500 });
  }
}

// POST: Submit a new withdrawal requisition (never deducts account balance until approved)
export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (!hasMinRole(sessionUser.role, 'Teller')) {
      return NextResponse.json(
        { error: 'Forbidden — Teller / Officer role or higher required to submit withdrawal requisitions.' },
        { status: 403 }
      );
    }

    await connectDB();
    const body = await req.json();
    const { accountId, amount, reason, paymentMethod = 'Cash', paymentReference = '', idempotencyKey = '' } = body;

    if (!accountId || !mongoose.Types.ObjectId.isValid(String(accountId))) {
      return NextResponse.json({ error: 'A valid Savings Account ID is required.' }, { status: 400 });
    }

    const withdrawAmt = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(withdrawAmt) || withdrawAmt <= 0) {
      return NextResponse.json({ error: 'Withdrawal amount must be greater than zero (BDT).' }, { status: 400 });
    }

    if (!ALLOWED_PAYMENT_METHODS.includes(String(paymentMethod))) {
      return NextResponse.json({ error: `Invalid payment method "${paymentMethod}".` }, { status: 400 });
    }
    if (paymentMethod !== 'Cash' && !String(paymentReference).trim()) {
      return NextResponse.json(
        { error: `Recipient account / reference details are required for ${paymentMethod} withdrawals.` },
        { status: 400 }
      );
    }

    if (idempotencyKey) {
      const existingDup = await WithdrawalRequest.findOne({ idempotencyKey: String(idempotencyKey).trim() }).lean();
      if (existingDup) {
        return NextResponse.json(
          {
            error: `Duplicate submission prevented — Requisition ${existingDup.requestNo} was already submitted.`,
            duplicateRequestNo: existingDup.requestNo,
          },
          { status: 409 }
        );
      }
    }

    const account = await DepositAccount.findById(accountId);
    if (!account) {
      return NextResponse.json({ error: 'Savings account not found.' }, { status: 404 });
    }
    if (account.status !== 'active') {
      return NextResponse.json(
        { error: `Account ${account.accountNo} is "${account.status}". Withdrawals are allowed only on active accounts.` },
        { status: 400 }
      );
    }

    const member = await Member.findById(account.memberId);
    if (!member) {
      return NextResponse.json({ error: 'Account owner member record not found.' }, { status: 404 });
    }

    const rules = await resolveAccountWithdrawalRules(account);
    if (rules.isNonWithdrawable) {
      return NextResponse.json(
        {
          error: `${account.type} (${account.accountNo}) cannot be withdrawn while membership remains active (${rules.withdrawalRules}).`,
        },
        { status: 400 }
      );
    }

    // Reserve any existing Pending requisitions on the same account so concurrent requisitions cannot overdraw
    const pendingAgg = await WithdrawalRequest.aggregate<{ totalPending: number }>([
      { $match: { accountId: account._id, status: 'Pending' } },
      { $group: { _id: null, totalPending: { $sum: '$amount' } } },
    ]);
    const existingPendingTotal = pendingAgg[0]?.totalPending || 0;
    const maxWithdrawableNow = Math.max(0, account.balance - rules.minRequiredBalance - existingPendingTotal);

    if (withdrawAmt > account.balance) {
      return NextResponse.json(
        { error: `Insufficient balance. Current Balance is ৳ ${account.balance.toLocaleString()}.` },
        { status: 400 }
      );
    }
    if (withdrawAmt > maxWithdrawableNow) {
      return NextResponse.json(
        {
          error: `Withdrawal blocked: Minimum Required Balance is ৳ ${rules.minRequiredBalance.toLocaleString()}${
            existingPendingTotal > 0 ? ` (with ৳ ${existingPendingTotal.toLocaleString()} held in pending requisitions)` : ''
          }. Maximum withdrawable now is ৳ ${maxWithdrawableNow.toLocaleString()}.`,
        },
        { status: 400 }
      );
    }

    const remainingBalance = account.balance - withdrawAmt;
    const cleanReason = String(reason || '').trim() || 'Savings withdrawal requisition';
    const now = new Date();

    const request = await createWithSequentialCode(
      { model: WithdrawalRequest, field: 'requestNo', prefix: 'WR-', startAt: 101, pad: 4 },
      (requestNo) =>
        WithdrawalRequest.create({
          requestNo,
          memberId: member._id,
          memberName: member.name,
          memberAccountNo: member.accountNo,
          accountId: account._id,
          accountNo: account.accountNo,
          schemeType: account.type,
          amount: withdrawAmt,
          availableBalance: account.balance,
          minRequiredBalance: rules.minRequiredBalance,
          remainingBalance,
          paymentMethod: String(paymentMethod),
          paymentReference: String(paymentReference).trim() || undefined,
          reason: cleanReason,
          appliedBy: sessionUser.name,
          appliedById: sessionUser.id,
          idempotencyKey: idempotencyKey ? String(idempotencyKey).trim() : undefined,
          branch: account.branch || member.branch || sessionUser.branch || 'Main Branch',
          date: now,
          status: 'Pending',
        })
    );

    const requestNo: string = request.requestNo;

    // Connect seamlessly with existing executive Approval workflow
    try {
      await createWithSequentialCode(approvalNoSequence(Approval), (approvalNo) =>
        Approval.create({
          approvalNo,
          type: 'withdrawal',
          title: `Savings Withdrawal: ৳ ${withdrawAmt.toLocaleString()} (${member.name})`,
          description: `Account: ${account.accountNo} (${account.type}) | Method: ${paymentMethod} | Reason: ${cleanReason}`,
          entityId: request._id,
          entityModel: 'WithdrawalRequest',
          referenceNo: requestNo,
          memberId: member._id,
          memberName: member.name,
          memberAccountNo: member.accountNo,
          amount: withdrawAmt,
          branch: request.branch,
          status: 'pending',
          currentStage: 'secretary',
          steps: [],
          submittedBy: sessionUser.name,
          submittedAt: now,
          metadata: {
            accountNo: account.accountNo,
            schemeType: account.type,
            availableBalance: account.balance,
            minRequiredBalance: rules.minRequiredBalance,
            remainingBalance,
            paymentMethod,
            paymentReference: String(paymentReference).trim() || undefined,
            amount: withdrawAmt,
            reason: cleanReason,
          },
        })
      );
    } catch (appErr) {
      console.error('Failed to create Approval record for withdrawal:', appErr);
    }

    await AuditLog.create({
      userId: sessionUser.id,
      userEmail: sessionUser.email,
      userRole: sessionUser.role,
      action: 'WITHDRAWAL_REQUISITION_CREATED',
      resource: 'WithdrawalRequest',
      resourceId: String(request._id),
      outcome: 'success',
      details: `Submitted withdrawal requisition ${requestNo} for ৳${withdrawAmt} on ${account.accountNo} (${member.name}) via ${paymentMethod}. Pending approval.`,
      branch: request.branch,
    });

    // Notify member of submitted requisition (not yet paid)
    const smsResult = await sendTransactionSms({
      recipient: member.name,
      phone: member.mobile,
      message: `Dear ${member.name}, your withdrawal requisition ${requestNo} for BDT ${withdrawAmt.toLocaleString()} (${account.accountNo}) has been submitted and is pending approval. -Somity Online`,
      type: 'Notification',
      sentBy: sessionUser.name,
      branch: request.branch,
    });

    return NextResponse.json({ ...request.toObject(), smsResult }, { status: 201 });
  } catch (error: unknown) {
    if (isDuplicateKeyError(error, 'idempotencyKey')) {
      return NextResponse.json({ error: 'Duplicate requisition prevented.' }, { status: 409 });
    }
    const msg = error instanceof Error ? error.message : 'Failed to submit withdrawal request';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

// PUT: Approve, Reject, or Cancel a withdrawal requisition
export async function PUT(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }

    await connectDB();
    const body = await req.json();
    const { requestId, action, rejectionReason } = body;

    if (!requestId || !mongoose.Types.ObjectId.isValid(String(requestId)) || !action) {
      return NextResponse.json({ error: 'Valid Request ID and action (Approve/Reject/Cancel) required.' }, { status: 400 });
    }

    const request = await WithdrawalRequest.findById(requestId);
    if (!request) {
      return NextResponse.json({ error: 'Withdrawal request not found.' }, { status: 404 });
    }

    if (request.status !== 'Pending') {
      return NextResponse.json(
        { error: `Cannot perform "${action}" — requisition is already ${request.status}.` },
        { status: 400 }
      );
    }

    // Cancel Pending Requisition (permitted for Teller+ before approval)
    if (action === 'Cancel') {
      if (!hasMinRole(sessionUser.role, 'Teller')) {
        return NextResponse.json({ error: 'Forbidden — unauthorized to cancel requisition.' }, { status: 403 });
      }
      const now = new Date();
      request.status = 'Cancelled';
      request.cancelledBy = sessionUser.name;
      request.cancelledAt = now;
      request.rejectionReason = rejectionReason || 'Cancelled before payout';
      await request.save();

      await Approval.findOneAndUpdate(
        { entityId: request._id, entityModel: 'WithdrawalRequest', status: 'pending' },
        {
          status: 'rejected',
          rejectedBy: sessionUser.name,
          rejectedByRole: sessionUser.role,
          rejectedAt: now,
          rejectionReason: request.rejectionReason,
        }
      );

      await AuditLog.create({
        userId: sessionUser.id,
        userEmail: sessionUser.email,
        userRole: sessionUser.role,
        action: 'WITHDRAWAL_CANCELLED',
        resource: 'WithdrawalRequest',
        resourceId: String(request._id),
        outcome: 'success',
        details: `Cancelled pending withdrawal ${request.requestNo} (${request.memberName})`,
        branch: request.branch,
      });

      return NextResponse.json({ success: true, message: 'Pending withdrawal requisition cancelled.', request });
    }

    // Approve or Reject requires Managerial authority + Separation of Duties
    if (!hasMinRole(sessionUser.role, 'Branch Manager')) {
      return NextResponse.json(
        { error: 'Forbidden — Branch Manager / Treasurer / Secretary or Chairman authority required for approval decisions.' },
        { status: 403 }
      );
    }

    if (action === 'Reject') {
      const now = new Date();
      const reasonText = String(rejectionReason || '').trim() || 'Rejected by management';
      request.status = 'Rejected';
      request.approvedBy = sessionUser.name;
      request.approvedById = sessionUser.id;
      request.rejectionReason = reasonText;
      request.approvalDate = now;
      await request.save();

      await Approval.findOneAndUpdate(
        { entityId: request._id, entityModel: 'WithdrawalRequest', status: 'pending' },
        {
          status: 'rejected',
          rejectedBy: sessionUser.name,
          rejectedByRole: sessionUser.role,
          rejectedAt: now,
          rejectionReason: reasonText,
        }
      );

      await AuditLog.create({
        userId: sessionUser.id,
        userEmail: sessionUser.email,
        userRole: sessionUser.role,
        action: 'WITHDRAWAL_REJECTED',
        resource: 'WithdrawalRequest',
        resourceId: String(request._id),
        outcome: 'success',
        details: `Rejected withdrawal ${request.requestNo} (৳${request.amount}) — Reason: ${reasonText}`,
        branch: request.branch,
      });

      const memberDoc = await Member.findById(request.memberId).lean();
      if (memberDoc?.mobile) {
        await sendTransactionSms({
          recipient: request.memberName,
          phone: memberDoc.mobile,
          message: `Dear ${request.memberName}, your withdrawal requisition ${request.requestNo} (BDT ${request.amount.toLocaleString()}) was declined. Reason: ${reasonText}. -Somity Online`,
          type: 'Notification',
          sentBy: sessionUser.name,
          branch: request.branch,
        });
      }

      return NextResponse.json({ success: true, message: 'Withdrawal rejected.', request });
    }

    if (action === 'Approve') {
      // Separation of Duties check (§14): Maker cannot approve own requisition unless Chairman / Super Admin
      if (
        request.appliedById &&
        String(request.appliedById) === String(sessionUser.id) &&
        !['Chairman', 'Super Admin'].includes(sessionUser.role)
      ) {
        return NextResponse.json(
          { error: 'Separation of Duties Violation: You cannot approve a withdrawal requisition you submitted.' },
          { status: 403 }
        );
      }

      if (sessionUser.transactionLimit && sessionUser.transactionLimit > 0 && request.amount > sessionUser.transactionLimit) {
        return NextResponse.json(
          {
            error: `Withdrawal amount (৳ ${request.amount.toLocaleString()}) exceeds your approval limit (৳ ${sessionUser.transactionLimit.toLocaleString()}).`,
          },
          { status: 403 }
        );
      }

      const now = new Date();

      const executeApprovalTx = async (mongoSession?: mongoose.ClientSession) => {
        const reqDoc = mongoSession
          ? await WithdrawalRequest.findById(request._id).session(mongoSession)
          : await WithdrawalRequest.findById(request._id);
        if (!reqDoc || reqDoc.status !== 'Pending') {
          throw new Error('Withdrawal requisition is no longer pending.');
        }

        const account = mongoSession
          ? await DepositAccount.findById(reqDoc.accountId).session(mongoSession)
          : await DepositAccount.findById(reqDoc.accountId);
        if (!account || account.status !== 'active') {
          throw new Error('Associated savings account is unavailable or inactive.');
        }

        const rules = await resolveAccountWithdrawalRules(account);
        if (rules.isNonWithdrawable) {
          throw new Error(`${account.type} cannot be withdrawn while active.`);
        }
        if (account.balance < reqDoc.amount) {
          throw new Error(
            `Approval failed: Current balance is ৳ ${account.balance.toLocaleString()}, below requested ৳ ${reqDoc.amount.toLocaleString()}.`
          );
        }
        if (account.balance - reqDoc.amount < rules.minRequiredBalance) {
          throw new Error(
            `Approval blocked: Remaining balance (৳ ${(account.balance - reqDoc.amount).toLocaleString()}) would drop below Minimum Required Balance (৳ ${rules.minRequiredBalance.toLocaleString()}).`
          );
        }

        const newBalance = account.balance - reqDoc.amount;
        account.balance = newBalance;
        account.transactions = account.transactions || [];
        account.transactions.push({
          date: now,
          type: 'withdrawal',
          amount: reqDoc.amount,
          balance: newBalance,
          reference: reqDoc.requestNo,
          collectedBy: sessionUser.name,
          paymentMethod: reqDoc.paymentMethod || 'Cash',
          notes: `Approved withdrawal: ${reqDoc.reason}${reqDoc.paymentReference ? ` (Ref: ${reqDoc.paymentReference})` : ''}`,
        });
        await account.save(mongoSession ? { session: mongoSession } : undefined);

        const memberDoc = mongoSession
          ? await Member.findById(reqDoc.memberId).session(mongoSession)
          : await Member.findById(reqDoc.memberId);
        if (memberDoc) {
          memberDoc.totalDeposit = Math.max(0, (memberDoc.totalDeposit || 0) - reqDoc.amount);
          await memberDoc.save(mongoSession ? { session: mongoSession } : undefined);
        }

        await Collection.create(
          [
            {
              date: now,
              memberId: reqDoc.memberId,
              memberName: reqDoc.memberName,
              memberAccountNo: reqDoc.memberAccountNo,
              accountNo: reqDoc.accountNo,
              accountType: reqDoc.schemeType,
              branch: reqDoc.branch,
              type: 'withdrawal',
              accountId: reqDoc.accountId,
              amount: reqDoc.amount,
              receiptNo: reqDoc.requestNo,
              paymentMethod: reqDoc.paymentMethod || 'Cash',
              paymentReference: reqDoc.paymentReference,
              collectedBy: sessionUser.name,
              collectedById: sessionUser.id,
              reference: reqDoc.requestNo,
              notes: reqDoc.reason,
            },
          ],
          mongoSession ? { session: mongoSession } : undefined
        );

        reqDoc.status = 'Approved';
        reqDoc.approvedBy = sessionUser.name;
        reqDoc.approvedById = sessionUser.id;
        reqDoc.approvalDate = now;
        reqDoc.remainingBalance = newBalance;
        await reqDoc.save(mongoSession ? { session: mongoSession } : undefined);

        const cashOrBankHead = await resolveCashOrBankHead(reqDoc.paymentMethod || 'Cash', mongoSession);
        const liabilityHead = await resolveDepositLiabilityHead(reqDoc.schemeType, mongoSession);
        await postBalancedVoucher({
          type: 'payment',
          date: now,
          entries: [
            {
              accountCode: liabilityHead.code,
              accountName: liabilityHead.name,
              debit: reqDoc.amount,
              credit: 0,
              narration: `Savings withdrawal from ${reqDoc.accountNo} (${reqDoc.schemeType})`,
            },
            {
              accountCode: cashOrBankHead.code,
              accountName: cashOrBankHead.name,
              debit: 0,
              credit: reqDoc.amount,
              narration: `Withdrawal payout via ${reqDoc.paymentMethod || 'Cash'} (${reqDoc.requestNo})`,
            },
          ],
          narration: `Withdrawal disbursement ${reqDoc.requestNo} — ${reqDoc.memberName} (${reqDoc.accountNo})`,
          preparedBy: reqDoc.appliedBy || sessionUser.name,
          makerId: reqDoc.appliedById,
          approvedBy: sessionUser.name,
          approvedById: sessionUser.id,
          branch: reqDoc.branch,
          status: 'posted',
          sourceModule: 'withdrawal',
          sourceRef: reqDoc.requestNo,
          memberId: reqDoc.memberId,
          paymentMethod: reqDoc.paymentMethod || 'Cash',
          paymentReference: reqDoc.paymentReference || undefined,
          session: mongoSession,
        });

        await Approval.findOneAndUpdate(
          { entityId: reqDoc._id, entityModel: 'WithdrawalRequest', status: 'pending' },
          {
            status: 'approved',
            currentStage: 'completed',
            finalApprovedBy: sessionUser.name,
            finalApprovedAt: now,
            $push: {
              steps: {
                stage: 'secretary',
                action: 'approved',
                actionBy: sessionUser.name,
                actionByRole: sessionUser.role,
                actionById: sessionUser.id,
                notes: 'Approved via Savings Withdrawal Queue',
                actionAt: now,
              },
            },
          },
          mongoSession ? { session: mongoSession } : undefined
        );

        await AuditLog.create(
          [
            {
              userId: sessionUser.id,
              userEmail: sessionUser.email,
              userRole: sessionUser.role,
              action: 'WITHDRAWAL_APPROVED',
              resource: 'WithdrawalRequest',
              resourceId: String(reqDoc._id),
              outcome: 'success',
              details: `Approved & disbursed withdrawal ${reqDoc.requestNo} (৳${reqDoc.amount}) on ${reqDoc.accountNo}. New balance: ৳${newBalance}`,
              branch: reqDoc.branch,
            },
          ],
          mongoSession ? { session: mongoSession } : undefined
        );

        return { reqDoc, memberPhone: memberDoc?.mobile || '', newBalance };
      };

      let committed!: { reqDoc: typeof WithdrawalRequest.prototype; memberPhone: string; newBalance: number };
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          committed = await executeApprovalTx(session);
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('replica set') || msg.includes('Transaction numbers')) {
          committed = await executeApprovalTx();
        } else {
          throw err;
        }
      } finally {
        await session.endSession();
      }

      const smsResult = await sendTransactionSms({
        recipient: committed.reqDoc.memberName,
        phone: committed.memberPhone,
        message: `Dear ${committed.reqDoc.memberName}, your withdrawal of BDT ${committed.reqDoc.amount.toLocaleString()} (${committed.reqDoc.accountNo}) via ${committed.reqDoc.paymentMethod} is approved & paid. New Balance: BDT ${committed.newBalance.toLocaleString()}. Ref: ${committed.reqDoc.requestNo}. -Somity Online`,
        type: 'Transaction',
        sentBy: sessionUser.name,
        branch: committed.reqDoc.branch,
      });

      return NextResponse.json({
        success: true,
        message: 'Withdrawal approved, balance updated, and SMS confirmation dispatched.',
        request: committed.reqDoc,
        smsResult,
      });
    }

    return NextResponse.json({ error: 'Invalid action specified.' }, { status: 400 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to update withdrawal request';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
