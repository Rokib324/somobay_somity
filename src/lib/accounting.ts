/**
 * accounting.ts — Double-Entry Cooperative Accounting Engine.
 * Enforces balanced debits & credits, accounting period locks, Maker-Checker
 * posting, non-destructive reversals, and module-to-GL integration.
 */
import mongoose from 'mongoose';
import AccountHead from '@/models/AccountHead';
import Voucher, { type IVoucherEntry } from '@/models/Voucher';
import AccountingPeriod from '@/models/AccountingPeriod';
import AuditLog from '@/models/AuditLog';
import { nextSequentialCode } from '@/lib/sequence';

export const CORE_GL_SEEDS = [
  { code: '1000', name: 'Assets', group: 'Asset' as const, type: 'control' as const, balance: 0, isSystem: true },
  { code: '1100', name: 'Cash & Bank', group: 'Asset' as const, type: 'control' as const, parentCode: '1000', balance: 0, isSystem: true },
  { code: '1101', name: 'Cash in Hand', group: 'Asset' as const, type: 'detail' as const, parentCode: '1100', balance: 0, isSystem: true, systemTag: 'CASH_ON_HAND' },
  { code: '1102', name: 'Bank Account - Dhaka Bank', group: 'Asset' as const, type: 'detail' as const, parentCode: '1100', balance: 0, isSystem: true, systemTag: 'BANK_MAIN' },
  { code: '1200', name: 'Loans Receivable', group: 'Asset' as const, type: 'control' as const, parentCode: '1000', balance: 0, isSystem: true },
  { code: '1201', name: 'General Loans Outstanding', group: 'Asset' as const, type: 'detail' as const, parentCode: '1200', balance: 0, isSystem: true, systemTag: 'LOAN_RECEIVABLE' },
  { code: '1202', name: 'Micro Business Loans Outstanding', group: 'Asset' as const, type: 'detail' as const, parentCode: '1200', balance: 0, isSystem: true },
  { code: '2000', name: 'Liabilities', group: 'Liability' as const, type: 'control' as const, balance: 0, isSystem: true },
  { code: '2100', name: 'Members Deposits', group: 'Liability' as const, type: 'control' as const, parentCode: '2000', balance: 0, isSystem: true },
  { code: '2101', name: 'Daily & General Savings Deposits', group: 'Liability' as const, type: 'detail' as const, parentCode: '2100', balance: 0, isSystem: true, systemTag: 'SAVINGS_LIABILITY' },
  { code: '2102', name: 'Monthly DPS & SDPS Deposits', group: 'Liability' as const, type: 'detail' as const, parentCode: '2100', balance: 0, isSystem: true, systemTag: 'DPS_LIABILITY' },
  { code: '2103', name: 'Fixed Deposit (FDR)', group: 'Liability' as const, type: 'detail' as const, parentCode: '2100', balance: 0, isSystem: true },
  { code: '3000', name: 'Equity', group: 'Equity' as const, type: 'control' as const, balance: 0, isSystem: true },
  { code: '3100', name: 'Share Capital', group: 'Equity' as const, type: 'detail' as const, parentCode: '3000', balance: 0, isSystem: true, systemTag: 'SHARE_CAPITAL' },
  { code: '3200', name: 'Retained Earnings', group: 'Equity' as const, type: 'detail' as const, parentCode: '3000', balance: 0, isSystem: true },
  { code: '4000', name: 'Income', group: 'Income' as const, type: 'control' as const, balance: 0, isSystem: true },
  { code: '4100', name: 'Loan Interest Income', group: 'Income' as const, type: 'detail' as const, parentCode: '4000', balance: 0, isSystem: true, systemTag: 'INTEREST_INCOME' },
  { code: '4200', name: 'Approved Fees & Processing Income', group: 'Income' as const, type: 'detail' as const, parentCode: '4000', balance: 0, isSystem: true, systemTag: 'FEE_INCOME' },
  { code: '4300', name: 'Membership & Other Income', group: 'Income' as const, type: 'detail' as const, parentCode: '4000', balance: 0, isSystem: true },
  { code: '5000', name: 'Expenses', group: 'Expense' as const, type: 'control' as const, balance: 0, isSystem: true },
  { code: '5100', name: 'Employee Salary & Allowances', group: 'Expense' as const, type: 'detail' as const, parentCode: '5000', balance: 0, isSystem: true, systemTag: 'SALARY_EXPENSE' },
  { code: '5200', name: 'Office Rent & Utilities', group: 'Expense' as const, type: 'detail' as const, parentCode: '5000', balance: 0, isSystem: true, systemTag: 'RENT_EXPENSE' },
  { code: '5300', name: 'Interest Expense on Deposits', group: 'Expense' as const, type: 'detail' as const, parentCode: '5000', balance: 0, isSystem: true },
  { code: '5400', name: 'Office & Administrative Expenses', group: 'Expense' as const, type: 'detail' as const, parentCode: '5000', balance: 0, isSystem: true },
  { code: '5500', name: 'Electricity & Utility Bills', group: 'Expense' as const, type: 'detail' as const, parentCode: '5000', balance: 0, isSystem: true },
  { code: '5600', name: 'Transportation & Conveyance', group: 'Expense' as const, type: 'detail' as const, parentCode: '5000', balance: 0, isSystem: true },
];

export function getPeriodKey(date: Date | string = new Date()): string {
  const d = new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function isDebitNormal(group: string): boolean {
  return group === 'Asset' || group === 'Expense';
}

export function computeBalanceDelta(group: string, debit: number, credit: number): number {
  return isDebitNormal(group) ? debit - credit : credit - debit;
}

export async function ensureDefaultChartOfAccounts(session?: mongoose.ClientSession) {
  const existing = await AccountHead.find({}, { code: 1 }, session ? { session } : undefined).lean();
  const existingCodes = new Set(existing.map((a) => a.code));
  const missing = CORE_GL_SEEDS.filter((c) => !existingCodes.has(c.code));
  if (missing.length > 0) {
    if (session) {
      await AccountHead.insertMany(missing, { session });
    } else {
      await AccountHead.insertMany(missing);
    }
  }
}

export async function assertPeriodOpen(date: Date, session?: mongoose.ClientSession) {
  const periodKey = getPeriodKey(date);
  const period = await AccountingPeriod.findOne(
    { periodKey },
    undefined,
    session ? { session } : undefined
  ).lean();
  if (period && (period.status === 'closed' || period.status === 'locked')) {
    throw new Error(
      `Accounting period ${periodKey} is ${period.status.toUpperCase()} (closed by ${period.closedBy || 'Management'}). Financial postings into locked periods are prohibited.`
    );
  }
  return periodKey;
}

export function voucherPrefixForType(type: 'payment' | 'receipt' | 'journal' | 'contra', year: number): string {
  const tag = type === 'receipt' ? 'RV' : type === 'payment' ? 'PV' : type === 'contra' ? 'CV' : 'JV';
  return `${tag}-${year}-`;
}

export async function resolveCashOrBankHead(
  paymentMethod?: string,
  session?: mongoose.ClientSession
): Promise<{ code: string; name: string }> {
  await ensureDefaultChartOfAccounts(session);
  const method = String(paymentMethod || 'Cash').toLowerCase();
  if (method.includes('bank') || method.includes('card') || method.includes('bkash') || method.includes('nagad') || method.includes('rocket') || method.includes('digital')) {
    const bankHead = await AccountHead.findOne({ code: '1102' }, undefined, session ? { session } : undefined).lean();
    if (bankHead) return { code: bankHead.code, name: bankHead.name };
  }
  const cashHead = await AccountHead.findOne({ code: '1101' }, undefined, session ? { session } : undefined).lean();
  return cashHead ? { code: cashHead.code, name: cashHead.name } : { code: '1101', name: 'Cash in Hand' };
}

export async function resolveDepositLiabilityHead(
  schemeType?: string,
  session?: mongoose.ClientSession
): Promise<{ code: string; name: string }> {
  await ensureDefaultChartOfAccounts(session);
  const t = String(schemeType || '').toLowerCase();
  let code = '2101';
  if (t.includes('share')) code = '3100';
  else if (t.includes('fdr') || t.includes('fixed')) code = '2103';
  else if (t.includes('dps') || t.includes('sdps') || t.includes('pension') || t.includes('millionaire')) code = '2102';

  const head = await AccountHead.findOne({ code }, undefined, session ? { session } : undefined).lean();
  return head ? { code: head.code, name: head.name } : { code, name: schemeType || 'Members Deposits' };
}

export async function resolveLoanReceivableHead(
  productName?: string,
  session?: mongoose.ClientSession
): Promise<{ code: string; name: string }> {
  await ensureDefaultChartOfAccounts(session);
  const p = String(productName || '').toLowerCase();
  const code = p.includes('business') || p.includes('sme') ? '1202' : '1201';
  const head = await AccountHead.findOne({ code }, undefined, session ? { session } : undefined).lean();
  return head ? { code: head.code, name: head.name } : { code, name: 'Loans Receivable' };
}

export async function applyVoucherToAccountHeads(
  entries: IVoucherEntry[],
  session?: mongoose.ClientSession
) {
  for (const entry of entries) {
    const head = session
      ? await AccountHead.findOne({ code: entry.accountCode }).session(session)
      : await AccountHead.findOne({ code: entry.accountCode });

    if (!head) {
      throw new Error(`Account head ${entry.accountCode} (${entry.accountName}) not found in Chart of Accounts.`);
    }

    const delta = computeBalanceDelta(head.group, entry.debit || 0, entry.credit || 0);
    if (delta !== 0) {
      head.balance = Math.round(((head.balance || 0) + delta) * 100) / 100;
      await head.save(session ? { session } : undefined);
    }
  }
}

export async function postBalancedVoucher(params: {
  type: 'payment' | 'receipt' | 'journal' | 'contra';
  date?: Date | string;
  entries: Array<{
    accountCode: string;
    accountName?: string;
    debit: number;
    credit: number;
    narration?: string;
  }>;
  narration: string;
  preparedBy: string;
  makerId?: string;
  approvedBy?: string;
  approvedById?: string;
  branch: string;
  status?: 'posted' | 'pending_approval' | 'draft';
  sourceModule?: string;
  sourceRef?: string;
  memberId?: string | mongoose.Types.ObjectId;
  paymentMethod?: string;
  paymentReference?: string;
  idempotencyKey?: string;
  isReversal?: boolean;
  reversedVoucherId?: mongoose.Types.ObjectId;
  reversedVoucherNo?: string;
  session?: mongoose.ClientSession;
}) {
  const {
    type,
    narration,
    preparedBy,
    makerId,
    approvedBy,
    approvedById,
    branch,
    status = 'posted',
    sourceModule = 'manual',
    sourceRef,
    memberId,
    paymentMethod,
    paymentReference,
    idempotencyKey,
    isReversal = false,
    reversedVoucherId,
    reversedVoucherNo,
    session,
  } = params;

  await ensureDefaultChartOfAccounts(session);

  const txDate = params.date ? new Date(params.date) : new Date();
  if (Number.isNaN(txDate.getTime())) {
    throw new Error('Invalid voucher transaction date.');
  }

  const periodKey = await assertPeriodOpen(txDate, session);

  if (!Array.isArray(params.entries) || params.entries.length < 2) {
    throw new Error('Double-entry vouchers require at least two line entries (debit and credit).');
  }

  const normalizedEntries: IVoucherEntry[] = [];
  let totalDebit = 0;
  let totalCredit = 0;

  for (const raw of params.entries) {
    const code = String(raw.accountCode || '').trim();
    const debit = Math.round((Number(raw.debit) || 0) * 100) / 100;
    const credit = Math.round((Number(raw.credit) || 0) * 100) / 100;
    if (!code) throw new Error('Each journal line must specify an Account Head code.');
    if (debit < 0 || credit < 0 || (debit === 0 && credit === 0) || (debit > 0 && credit > 0)) {
      throw new Error(`Invalid debit/credit line on account ${code}: enter either a positive Debit OR a positive Credit.`);
    }

    const head = await AccountHead.findOne({ code }, undefined, session ? { session } : undefined).lean();
    if (!head) {
      throw new Error(`Chart of Accounts code "${code}" does not exist.`);
    }

    totalDebit += debit;
    totalCredit += credit;
    normalizedEntries.push({
      accountCode: head.code,
      accountName: raw.accountName || head.name,
      debit,
      credit,
      narration: raw.narration,
    });
  }

  totalDebit = Math.round(totalDebit * 100) / 100;
  totalCredit = Math.round(totalCredit * 100) / 100;

  if (totalDebit <= 0 || Math.abs(totalDebit - totalCredit) >= 0.01) {
    throw new Error(
      `Unbalanced double-entry voucher: Total Debit (৳${totalDebit}) must equal Total Credit (৳${totalCredit}).`
    );
  }

  const prefix = voucherPrefixForType(type, txDate.getFullYear());
  const voucherNo = await nextSequentialCode(Voucher, 'voucherNo', prefix, 1001, 4);

  const [createdVoucher] = await Voucher.create(
    [
      {
        voucherNo,
        date: txDate,
        periodKey,
        type,
        entries: normalizedEntries,
        totalDebit,
        totalCredit,
        narration: narration.trim(),
        preparedBy,
        makerId,
        approvedBy: status === 'posted' ? approvedBy || preparedBy : undefined,
        approvedById: status === 'posted' ? approvedById || makerId : undefined,
        approvedAt: status === 'posted' ? new Date() : undefined,
        sourceModule,
        sourceRef,
        memberId: memberId ? new mongoose.Types.ObjectId(String(memberId)) : undefined,
        paymentMethod,
        paymentReference,
        idempotencyKey: idempotencyKey || undefined,
        isReversal,
        reversedVoucherId,
        reversedVoucherNo,
        branch: branch || 'Head Office (Dhaka)',
        status,
      },
    ],
    session ? { session } : undefined
  );

  if (status === 'posted') {
    await applyVoucherToAccountHeads(normalizedEntries, session);
  }

  return createdVoucher;
}

export async function createReversalVoucher(params: {
  voucherId: string;
  actorName: string;
  actorId: string;
  actorEmail?: string;
  actorRole?: string;
  reason: string;
  session?: mongoose.ClientSession;
}) {
  const { voucherId, actorName, actorId, actorEmail, actorRole, reason, session } = params;
  const original = session
    ? await Voucher.findById(voucherId).session(session)
    : await Voucher.findById(voucherId);

  if (!original) {
    throw new Error('Original voucher not found.');
  }
  if (original.status !== 'posted') {
    throw new Error(`Only posted vouchers can be reversed (current status: ${original.status}).`);
  }
  if (original.isReversal) {
    throw new Error('A reversal voucher cannot itself be reversed.');
  }

  const now = new Date();
  await assertPeriodOpen(now, session);

  const reversedEntries = original.entries.map((e) => ({
    accountCode: e.accountCode,
    accountName: e.accountName,
    debit: e.credit,
    credit: e.debit,
    narration: `Reversal of ${original.voucherNo}: ${e.narration || original.narration}`,
  }));

  const reversal = await postBalancedVoucher({
    type: 'journal',
    date: now,
    entries: reversedEntries,
    narration: `REVERSAL of ${original.voucherNo} — ${reason}`,
    preparedBy: actorName,
    makerId: actorId,
    approvedBy: actorName,
    approvedById: actorId,
    branch: original.branch,
    status: 'posted',
    sourceModule: 'reversal',
    sourceRef: original.voucherNo,
    isReversal: true,
    reversedVoucherId: original._id as mongoose.Types.ObjectId,
    reversedVoucherNo: original.voucherNo,
    session,
  });

  original.status = 'reversed';
  original.reversalVoucherId = reversal._id as mongoose.Types.ObjectId;
  original.reversalVoucherNo = reversal.voucherNo;
  await original.save(session ? { session } : undefined);

  await AuditLog.create(
    [
      {
        userId: actorId,
        userEmail: actorEmail,
        userRole: actorRole,
        action: 'VOUCHER_REVERSED',
        resource: 'Voucher',
        resourceId: String(original._id),
        outcome: 'success',
        details: `Reversed voucher ${original.voucherNo} via counter-voucher ${reversal.voucherNo}. Reason: ${reason}`,
        branch: original.branch,
      },
    ],
    session ? { session } : undefined
  );

  return { original, reversal };
}

export async function approveAndPostPendingVoucher(params: {
  voucherId: string;
  actorName: string;
  actorId: string;
  actorRole: string;
  actorEmail?: string;
  session?: mongoose.ClientSession;
}) {
  const { voucherId, actorName, actorId, actorRole, actorEmail, session } = params;
  const voucher = session
    ? await Voucher.findById(voucherId).session(session)
    : await Voucher.findById(voucherId);

  if (!voucher) {
    throw new Error('Voucher not found.');
  }
  if (voucher.status === 'posted') {
    return voucher;
  }
  if (voucher.status !== 'pending_approval' && voucher.status !== 'draft') {
    throw new Error(`Voucher ${voucher.voucherNo} cannot be approved from status "${voucher.status}".`);
  }

  // Maker-Checker separation of duties
  if (
    voucher.makerId &&
    actorId &&
    voucher.makerId === actorId &&
    !['Chairman', 'Super Admin'].includes(actorRole)
  ) {
    throw new Error(
      'Maker-Checker Violation: The staff member who prepared a voucher cannot approve it. Another Treasurer/Vice Chairman/Chairman must approve.'
    );
  }

  await ensureDefaultChartOfAccounts(session);
  await assertPeriodOpen(voucher.date, session);

  voucher.status = 'posted';
  voucher.approvedBy = actorName;
  voucher.approvedById = actorId;
  voucher.approvedAt = new Date();
  await voucher.save(session ? { session } : undefined);

  await applyVoucherToAccountHeads(voucher.entries, session);

  await AuditLog.create(
    [
      {
        userId: actorId,
        userEmail: actorEmail,
        userRole: actorRole,
        action: 'VOUCHER_APPROVED_POSTED',
        resource: 'Voucher',
        resourceId: String(voucher._id),
        outcome: 'success',
        details: `Approved & posted voucher ${voucher.voucherNo} (৳${voucher.totalDebit}) prepared by ${voucher.preparedBy}`,
        branch: voucher.branch,
      },
    ],
    session ? { session } : undefined
  );

  return voucher;
}
