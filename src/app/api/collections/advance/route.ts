import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/db';
import AdvanceCollection from '@/models/AdvanceCollection';
import Collection from '@/models/Collection';
import DepositAccount from '@/models/DepositAccount';
import LoanAccount from '@/models/LoanAccount';
import Member from '@/models/Member';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest, hasMinRole } from '@/lib/auth';
import { nextSequentialCode, isDuplicateKeyError } from '@/lib/sequence';
import {
  classifyDepositCategory,
  computeDepositAdvanceProjection,
  computeLoanAdvanceProjection,
  addPeriodStep,
  type AdvanceProjectionResult,
} from '@/lib/advance-calculator';
import { resolveLoanSchedule } from '@/lib/loan-calculator';
import { resolveSavingsSchedule } from '@/lib/savings-calculator';
import { sendTransactionSms } from '@/lib/sms';
import { esErrorResponse, orderDocsByEsIds, searchIndexIds } from '@/lib/search-queries';
import {
  postBalancedVoucher,
  resolveCashOrBankHead,
  resolveDepositLiabilityHead,
  resolveLoanReceivableHead,
} from '@/lib/accounting';
import type { DepositAccount as DepositAccountType, LoanAccount as LoanAccountType } from '@/types';

const ALLOWED_PAYMENT_METHODS = [
  'Cash',
  'bKash',
  'Nagad',
  'Rocket',
  'Bank Transfer',
  'Card/POS',
  'Other Digital Payment',
];

function formatDateYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

export async function GET(req: NextRequest) {
  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    const memberId = (searchParams.get('memberId') || '').trim();
    const branch = searchParams.get('branch') || '';
    const search = (searchParams.get('search') || '').trim();
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(searchParams.get('limit') || '25', 10) || 25));

    if (memberId) {
      if (!mongoose.Types.ObjectId.isValid(memberId)) {
        return NextResponse.json({ error: 'Invalid member ID' }, { status: 400 });
      }

      const [member, loans, deposits, advanceHistory] = await Promise.all([
        Member.findById(memberId).lean(),
        LoanAccount.find({
          memberId,
          status: { $in: ['active', 'disbursed', 'overdue'] },
          dueAmount: { $gt: 0 },
        })
          .sort({ applicationDate: -1 })
          .lean(),
        DepositAccount.find({
          memberId,
          status: 'active',
        })
          .sort({ createdAt: 1 })
          .lean(),
        AdvanceCollection.find({ memberId })
          .sort({ collectionDate: -1, createdAt: -1 })
          .limit(30)
          .lean(),
      ]);

      if (!member) {
        return NextResponse.json({ error: 'Member not found' }, { status: 404 });
      }

      const savingsAccounts = deposits.filter((d) => classifyDepositCategory(d.type) === 'Savings');
      const dpsAccounts = deposits.filter((d) => classifyDepositCategory(d.type) === 'DPS');
      const lastAdvanceCollection = advanceHistory.length > 0 ? advanceHistory[0] : null;

      return NextResponse.json({
        member,
        loans,
        savingsAccounts,
        dpsAccounts,
        lastAdvanceCollection,
        advanceHistory,
      });
    }

    const query: Record<string, unknown> = {};
    if (branch) query.branch = branch;

    let total = 0;
    let advances;

    if (search) {
      let pageIds: string[] = [];
      try {
        const esRes = await searchIndexIds('advance_collections', {
          queryText: search,
          exactTerms: {
            branch: branch || undefined,
          },
          size: 500,
        });
        const matchedObjectIds = esRes.ids
          .filter((id) => mongoose.Types.ObjectId.isValid(id))
          .map((id) => new mongoose.Types.ObjectId(id));
        query._id = { $in: matchedObjectIds };
        total = esRes.total;
        pageIds = esRes.ids.slice((page - 1) * limit, page * limit);
      } catch (esErr) {
        return esErrorResponse(esErr);
      }

      const rawAdvances =
        pageIds.length > 0
          ? await AdvanceCollection.find({ _id: { $in: pageIds } }).lean()
          : await AdvanceCollection.find({ _id: { $in: [] } }).lean();
      advances = orderDocsByEsIds(rawAdvances, pageIds);
    } else {
      total = await AdvanceCollection.countDocuments(query);
      advances = await AdvanceCollection.find(query)
        .sort({ collectionDate: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean();
    }

    const totalAgg = await AdvanceCollection.aggregate([
      { $match: query },
      { $group: { _id: null, total: { $sum: '$totalAmount' } } },
    ]);

    return NextResponse.json({
      advances,
      totalAmount: totalAgg[0]?.total ?? 0,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) },
    });
  } catch {
    return NextResponse.json({ error: 'Failed to fetch advance collections' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (!hasMinRole(sessionUser.role, 'Field Employee')) {
      return NextResponse.json(
        { error: 'Forbidden — authenticated staff role required to post advance collections.' },
        { status: 403 }
      );
    }

    await connectDB();
    const body = await req.json();

    const memberId = String(body.memberId || '').trim();
    if (!memberId || !mongoose.Types.ObjectId.isValid(memberId)) {
      return NextResponse.json({ error: 'A valid Member ID is required.' }, { status: 400 });
    }

    const rawItems: Array<{ category: string; accountId: string; paymentAmount: number }> = Array.isArray(body.items)
      ? body.items
      : [];
    if (rawItems.length === 0) {
      return NextResponse.json(
        { error: 'Select at least one Loan, Savings, or DPS account and enter a payment amount.' },
        { status: 400 }
      );
    }

    const seenKeys = new Set<string>();
    const items: Array<{ category: 'Loan' | 'Savings' | 'DPS'; accountId: string; paymentAmount: number }> = [];
    for (const raw of rawItems) {
      const cat = raw.category === 'Loan' ? 'Loan' : raw.category === 'DPS' ? 'DPS' : 'Savings';
      const aid = String(raw.accountId || '').trim();
      const amt = Math.round(Number(raw.paymentAmount) * 100) / 100;

      if (!aid || !mongoose.Types.ObjectId.isValid(aid)) {
        return NextResponse.json({ error: 'Invalid account ID in advance selection.' }, { status: 400 });
      }
      const dedupKey = `${cat}:${aid}`;
      if (seenKeys.has(dedupKey)) {
        return NextResponse.json({ error: 'Duplicate account selected in advance collection batch.' }, { status: 400 });
      }
      if (!Number.isFinite(amt) || amt <= 0) {
        return NextResponse.json({ error: 'All entered advance amounts must be greater than zero.' }, { status: 400 });
      }
      seenKeys.add(dedupKey);
      items.push({ category: cat, accountId: aid, paymentAmount: amt });
    }

    const paymentMethod = String(body.paymentMethod || 'Cash').trim();
    if (!ALLOWED_PAYMENT_METHODS.includes(paymentMethod)) {
      return NextResponse.json({ error: `Unsupported payment method "${paymentMethod}".` }, { status: 400 });
    }
    const paymentReference = String(body.paymentReference || '').trim();
    if (paymentMethod !== 'Cash' && !paymentReference) {
      return NextResponse.json(
        { error: `Transaction/Reference ID is required for ${paymentMethod} payments.` },
        { status: 400 }
      );
    }

    const totalAmount = items.reduce((s, x) => s + x.paymentAmount, 0);
    if (sessionUser.transactionLimit && sessionUser.transactionLimit > 0 && totalAmount > sessionUser.transactionLimit) {
      return NextResponse.json(
        {
          error: `Total collection (৳ ${totalAmount.toLocaleString()}) exceeds your transaction limit (৳ ${sessionUser.transactionLimit.toLocaleString()}).`,
        },
        { status: 403 }
      );
    }

    const idempotencyKey = body.idempotencyKey ? String(body.idempotencyKey).trim() : '';
    if (idempotencyKey) {
      const existing = await AdvanceCollection.findOne({ idempotencyKey }).lean();
      if (existing) {
        return NextResponse.json(
          {
            error: `Duplicate advance submission prevented — already saved under Receipt ${existing.receiptNo}.`,
            duplicateReceiptNo: existing.receiptNo,
          },
          { status: 409 }
        );
      }
    }

    const member = await Member.findById(memberId).lean();
    if (!member) {
      return NextResponse.json({ error: 'Member not found.' }, { status: 404 });
    }
    if (member.status !== 'active') {
      return NextResponse.json(
        { error: `Member ${member.name} is "${member.status}". Only active members may post collections.` },
        { status: 400 }
      );
    }

    const now = new Date();
    const receiptPrefix = `ADV-${formatDateYmd(now)}-`;
    const notes = String(body.notes || '').trim();

    const executeAdvanceTransaction = async (mongoSession?: mongoose.ClientSession) => {
      const receiptNo = await nextSequentialCode(AdvanceCollection, 'receiptNo', receiptPrefix, 1001, 4);
      const processedProjections: AdvanceProjectionResult[] = [];
      let totalLoanPrincipalReduction = 0;
      let totalDepositIncrement = 0;
      let loanTotalAmount = 0;
      let savingsTotalAmount = 0;
      let dpsTotalAmount = 0;

      for (const item of items) {
        if (item.category === 'Loan') {
          const loan = mongoSession
            ? await LoanAccount.findById(item.accountId).session(mongoSession)
            : await LoanAccount.findById(item.accountId);

          if (!loan) {
            throw new Error(`Loan account (${item.accountId}) not found.`);
          }
          if (String(loan.memberId) !== String(member._id)) {
            throw new Error(`Loan ${loan.loanNo} does not belong to ${member.name}.`);
          }
          if (!['active', 'disbursed', 'overdue'].includes(loan.status) || (loan.dueAmount || 0) <= 0) {
            throw new Error(`Loan ${loan.loanNo} is not eligible for installment collection.`);
          }
          if (item.paymentAmount > loan.dueAmount) {
            throw new Error(
              `Advance payment (৳ ${item.paymentAmount.toLocaleString()}) exceeds remaining loan due (৳ ${loan.dueAmount.toLocaleString()}) on ${loan.loanNo}.`
            );
          }

          const projection = computeLoanAdvanceProjection(
            loan.toObject() as unknown as LoanAccountType,
            item.paymentAmount
          );

          // Ensure materialized schedule exists cleanly before updating installments
          const resolvedLoan = resolveLoanSchedule(loan.toObject() as unknown as LoanAccountType);
          const scheduleRows =
            Array.isArray(loan.schedule) && loan.schedule.length > 0
              ? loan.schedule.map((r, i) => ({
                  installmentNo: r.installmentNo ?? i + 1,
                  dueDate: new Date(r.dueDate),
                  principal: Number(r.principal) || 0,
                  interest: Number(r.interest) || 0,
                  total: Number(r.total) || 0,
                  paidAmount: Number(r.paidAmount) || 0,
                  paidDate: r.paidDate ? new Date(r.paidDate) : undefined,
                  status: (r.status || 'pending') as 'pending' | 'paid' | 'overdue' | 'partial',
                }))
              : resolvedLoan.schedule.map((r) => ({
                  installmentNo: r.installmentNo,
                  dueDate: new Date(r.dueDate),
                  principal: r.principal,
                  interest: r.interest,
                  total: r.total,
                  paidAmount: r.paidAmount,
                  paidDate: r.paidDate ? new Date(r.paidDate) : undefined,
                  status: r.status,
                }));

          let toApply = item.paymentAmount;
          for (const row of scheduleRows) {
            if (toApply <= 0) break;
            if (row.status === 'paid') continue;
            const remaining = Math.max(0, row.total - row.paidAmount);
            if (remaining <= 0) continue;

            if (toApply >= remaining) {
              row.paidAmount = row.total;
              row.paidDate = now;
              row.status = 'paid';
              toApply -= remaining;
            } else {
              row.paidAmount += toApply;
              row.paidDate = now;
              row.status = 'partial';
              toApply = 0;
            }
          }

          loan.schedule = scheduleRows;
          loan.paidAmount = (loan.paidAmount || 0) + item.paymentAmount;
          loan.dueAmount = Math.max(0, (loan.dueAmount || 0) - item.paymentAmount);
          loan.paidUpToDate = projection.newPaidUpDate;
          loan.nextDueDate = projection.nextDueDate;
          if (loan.dueAmount <= 0) {
            loan.status = 'closed';
            loan.closingDate = now;
          }

          await loan.save(mongoSession ? { session: mongoSession } : undefined);

          totalLoanPrincipalReduction += projection.principalPortion || 0;
          loanTotalAmount += item.paymentAmount;
          processedProjections.push(projection);

          await Collection.create(
            [
              {
                date: now,
                memberId: member._id,
                memberName: member.name,
                memberAccountNo: member.accountNo,
                accountNo: loan.loanNo,
                accountType: 'Loan',
                branch: loan.branch || member.branch || sessionUser.branch,
                type: 'advance',
                accountId: loan._id,
                amount: item.paymentAmount,
                batchTotalAmount: totalAmount,
                receiptNo,
                paymentMethod,
                paymentReference: paymentReference || undefined,
                collectedBy: sessionUser.name,
                collectedById: sessionUser.id,
                reference: receiptNo,
                notes:
                  notes ||
                  `Advance Loan Payment (Principal: ৳${(projection.principalPortion || 0).toLocaleString()}, Interest: ৳${(projection.interestPortion || 0).toLocaleString()}, Paid up to: ${projection.newPaidUpDate.toLocaleDateString()})`,
              },
            ],
            mongoSession ? { session: mongoSession } : undefined
          );
        } else {
          // Savings or DPS DepositAccount
          const deposit = mongoSession
            ? await DepositAccount.findById(item.accountId).session(mongoSession)
            : await DepositAccount.findById(item.accountId);

          if (!deposit) {
            throw new Error(`Deposit account (${item.accountId}) not found.`);
          }
          if (String(deposit.memberId) !== String(member._id)) {
            throw new Error(`Account ${deposit.accountNo} does not belong to ${member.name}.`);
          }
          if (deposit.status !== 'active') {
            throw new Error(`Account ${deposit.accountNo} is "${deposit.status}" and cannot accept advance payments.`);
          }
          if (deposit.maxBalance && deposit.maxBalance > 0 && deposit.balance + item.paymentAmount > deposit.maxBalance) {
            throw new Error(
              `Advance deposit exceeds maximum allowed balance (৳ ${deposit.maxBalance.toLocaleString()}) on ${deposit.accountNo}.`
            );
          }

          const projection = computeDepositAdvanceProjection(
            deposit.toObject() as unknown as DepositAccountType,
            item.paymentAmount
          );

          // Ensure deduplicated materialized schedule rows cover all paid advance installments
          const neededWindow = Math.max(
            deposit.termMonths || 12,
            Math.ceil((projection.installmentsCovered || 1) + (deposit.schedule?.filter((s) => s.status === 'paid').length || 0) + 6)
          );
          const resolvedSav = resolveSavingsSchedule(
            deposit.toObject() as unknown as DepositAccountType,
            Math.min(240, neededWindow) as unknown as 84
          );

          const rowMap = new Map<
            number,
            {
              installmentNo: number;
              dueDate: Date;
              amount: number;
              paidAmount: number;
              paidDate?: Date;
              status: 'pending' | 'paid' | 'overdue' | 'partial';
              receiptNo?: string;
            }
          >();
          for (const r of resolvedSav.rows) {
            rowMap.set(r.installmentNo, {
              installmentNo: r.installmentNo,
              dueDate: new Date(r.dueDate),
              amount: r.amount,
              paidAmount: r.paidAmount,
              paidDate: r.paidDate ? new Date(r.paidDate) : undefined,
              status: r.status,
              receiptNo: r.receiptNo,
            });
          }

          // Extend extra rows dynamically if advance exceeds current row count
          const freq = projection.installmentFrequency;
          const sortedList = Array.from(rowMap.values()).sort((a, b) => a.installmentNo - b.installmentNo);
          let toApply = item.paymentAmount;
          let idx = 0;

          while (toApply > 0 && idx < 240) {
            if (idx >= sortedList.length) {
              const prevRow = sortedList[sortedList.length - 1];
              const nextNo = (prevRow?.installmentNo || 0) + 1;
              const nextDate = prevRow
                ? addPeriodStep(prevRow.dueDate, 1, freq)
                : new Date(deposit.openingDate);
              sortedList.push({
                installmentNo: nextNo,
                dueDate: nextDate,
                amount: projection.installmentAmount,
                paidAmount: 0,
                status: 'pending',
              });
            }
            const row = sortedList[idx];
            idx++;
            if (row.status === 'paid') continue;
            const remaining = Math.max(0, row.amount - row.paidAmount);
            if (remaining <= 0) continue;

            if (toApply >= remaining) {
              row.paidAmount = row.amount;
              row.status = 'paid';
              row.paidDate = now;
              row.receiptNo = receiptNo;
              toApply -= remaining;
            } else {
              row.paidAmount += toApply;
              row.status = 'partial';
              row.paidDate = now;
              row.receiptNo = receiptNo;
              toApply = 0;
            }
          }

          const newBalance = (Number(deposit.balance) || 0) + item.paymentAmount;
          deposit.balance = newBalance;
          deposit.paidUpToDate = projection.newPaidUpDate;
          deposit.nextDueDate = projection.nextDueDate;
          deposit.schedule = sortedList;
          deposit.transactions = deposit.transactions || [];
          deposit.transactions.push({
            date: now,
            type: 'deposit',
            amount: item.paymentAmount,
            balance: newBalance,
            reference: receiptNo,
            collectedBy: sessionUser.name,
            paymentMethod,
            notes:
              notes ||
              `Advance ${projection.category} collection (${projection.durationLabel}, paid up to ${projection.newPaidUpDate.toLocaleDateString()})`,
          });

          await deposit.save(mongoSession ? { session: mongoSession } : undefined);

          totalDepositIncrement += item.paymentAmount;
          if (projection.category === 'DPS') dpsTotalAmount += item.paymentAmount;
          else savingsTotalAmount += item.paymentAmount;
          processedProjections.push(projection);

          await Collection.create(
            [
              {
                date: now,
                memberId: member._id,
                memberName: member.name,
                memberAccountNo: member.accountNo,
                accountNo: deposit.accountNo,
                accountType: deposit.type,
                branch: deposit.branch || member.branch || sessionUser.branch,
                type: 'advance',
                accountId: deposit._id,
                amount: item.paymentAmount,
                batchTotalAmount: totalAmount,
                receiptNo,
                paymentMethod,
                paymentReference: paymentReference || undefined,
                collectedBy: sessionUser.name,
                collectedById: sessionUser.id,
                reference: receiptNo,
                notes:
                  notes ||
                  `Advance ${projection.category} (${projection.durationLabel}, paid up to ${projection.newPaidUpDate.toLocaleDateString()})`,
              },
            ],
            mongoSession ? { session: mongoSession } : undefined
          );
        }
      }

      if (totalLoanPrincipalReduction > 0 || totalDepositIncrement > 0) {
        const memDoc = mongoSession
          ? await Member.findById(member._id).session(mongoSession)
          : await Member.findById(member._id);
        if (memDoc) {
          memDoc.totalDeposit = (memDoc.totalDeposit || 0) + totalDepositIncrement;
          memDoc.totalLoan = Math.max(0, (memDoc.totalLoan || 0) - totalLoanPrincipalReduction);
          await memDoc.save(mongoSession ? { session: mongoSession } : undefined);
        }
      }

      const [advanceDoc] = await AdvanceCollection.create(
        [
          {
            receiptNo,
            idempotencyKey: idempotencyKey || undefined,
            memberId: member._id,
            memberName: member.name,
            memberAccountNo: member.accountNo,
            memberMobile: member.mobile,
            branch: member.branch || sessionUser.branch || 'Main Branch',
            collectionDate: now,
            collectorName: sessionUser.name,
            collectorId: sessionUser.id,
            paymentMethod,
            paymentReference: paymentReference || undefined,
            accountsCount: processedProjections.length,
            totalAmount,
            loanTotalAmount,
            savingsTotalAmount,
            dpsTotalAmount,
            items: processedProjections.map((p) => ({
              ...p,
              accountId: new mongoose.Types.ObjectId(p.accountId),
            })),
            notes,
          },
        ],
        mongoSession ? { session: mongoSession } : undefined
      );

      const cashOrBankHead = await resolveCashOrBankHead(paymentMethod, mongoSession);
      const glEntries: Array<{
        accountCode: string;
        accountName?: string;
        debit: number;
        credit: number;
        narration?: string;
      }> = [
        {
          accountCode: cashOrBankHead.code,
          accountName: cashOrBankHead.name,
          debit: totalAmount,
          credit: 0,
          narration: `Multi-account advance collection (${paymentMethod}) — ${receiptNo}`,
        },
      ];

      for (const proj of processedProjections) {
        if (proj.category === 'Loan') {
          const loanPrincipal = Math.round((proj.principalPortion || 0) * 100) / 100;
          const loanInterest = Math.round((proj.interestPortion || 0) * 100) / 100;
          const remainder = Math.round((proj.paymentAmount - loanPrincipal - loanInterest) * 100) / 100;
          const effectivePrincipal = loanPrincipal + (remainder > 0 ? remainder : 0);

          if (effectivePrincipal > 0) {
            const loanHead = await resolveLoanReceivableHead(proj.accountTitle, mongoSession);
            glEntries.push({
              accountCode: loanHead.code,
              accountName: loanHead.name,
              debit: 0,
              credit: effectivePrincipal,
              narration: `Loan principal recovery (${proj.accountNo})`,
            });
          }
          if (loanInterest > 0) {
            glEntries.push({
              accountCode: '4100',
              accountName: 'Loan Interest Income',
              debit: 0,
              credit: loanInterest,
              narration: `Loan interest income (${proj.accountNo})`,
            });
          }
        } else {
          const depHead = await resolveDepositLiabilityHead(proj.accountTitle, mongoSession);
          glEntries.push({
            accountCode: depHead.code,
            accountName: depHead.name,
            debit: 0,
            credit: proj.paymentAmount,
            narration: `Advance ${proj.category} deposit (${proj.accountNo})`,
          });
        }
      }

      await postBalancedVoucher({
        type: 'receipt',
        date: now,
        entries: glEntries,
        narration: `Advance Collection ${receiptNo} — ${member.name} (Loan: ৳${loanTotalAmount}, Savings: ৳${savingsTotalAmount}, DPS: ৳${dpsTotalAmount})`,
        preparedBy: sessionUser.name,
        makerId: sessionUser.id,
        branch: member.branch || sessionUser.branch || 'Main Branch',
        status: 'posted',
        sourceModule: 'advance_collection',
        sourceRef: receiptNo,
        memberId: member._id,
        paymentMethod,
        paymentReference: paymentReference || undefined,
        idempotencyKey: idempotencyKey ? `${idempotencyKey}:voucher` : undefined,
        session: mongoSession,
      });

      await AuditLog.create(
        [
          {
            userId: sessionUser.id,
            userEmail: sessionUser.email,
            userRole: sessionUser.role,
            action: 'ADVANCE_COLLECTION_POSTED',
            resource: 'AdvanceCollection',
            resourceId: String(advanceDoc._id),
            outcome: 'success',
            details: `Advance receipt ${receiptNo}: collected ৳${totalAmount} across ${processedProjections.length} account(s) (Loan: ৳${loanTotalAmount}, Savings: ৳${savingsTotalAmount}, DPS: ৳${dpsTotalAmount}) for ${member.name}`,
            branch: member.branch,
          },
        ],
        mongoSession ? { session: mongoSession } : undefined
      );

      return advanceDoc;
    };

    let receiptDoc!: typeof AdvanceCollection.prototype;
    for (let attempt = 1; attempt <= 3; attempt++) {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          receiptDoc = await executeAdvanceTransaction(session);
        });
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('replica set') || msg.includes('Transaction numbers')) {
          receiptDoc = await executeAdvanceTransaction();
          break;
        }
        if (isDuplicateKeyError(err, 'receiptNo') && attempt < 3) {
          continue;
        }
        if (isDuplicateKeyError(err, 'idempotencyKey')) {
          return NextResponse.json(
            { error: 'Duplicate advance submission prevented.' },
            { status: 409 }
          );
        }
        throw err;
      } finally {
        await session.endSession();
      }
    }

    const summaryParts = receiptDoc.items.map(
      (i: { category: string; accountNo: string; paymentAmount: number; newPaidUpDate: Date }) =>
        `${i.category}(${i.accountNo}): BDT ${i.paymentAmount.toLocaleString()} till ${new Date(i.newPaidUpDate).toLocaleDateString()}`
    );
    const smsResult = await sendTransactionSms({
      recipient: member.name,
      phone: member.mobile,
      message: `Dear ${member.name}, Advance Payment of BDT ${totalAmount.toLocaleString()} received [${summaryParts.join('; ')}]. Receipt: ${receiptDoc.receiptNo}. -Somity Online`,
      type: 'Transaction',
      sentBy: sessionUser.name,
      branch: member.branch,
    });

    if (smsResult.delivered) {
      await AdvanceCollection.findByIdAndUpdate(receiptDoc._id, { smsDelivered: true });
    }

    return NextResponse.json(
      {
        success: true,
        receipt: receiptDoc,
        smsResult,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to process advance collection';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
