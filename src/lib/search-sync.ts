/**
 * search-sync.ts — Document transformers, bulk reindexing (MongoDB -> Elasticsearch),
 * and non-blocking Mongoose post-hook real-time index synchronization.
 */
import mongoose from 'mongoose';
import {
  ALL_ES_INDEX_KEYS,
  ES_INDICES,
  ensureElasticsearchIndices,
  getElasticsearchClient,
  type EsIndexKey,
} from '@/lib/elasticsearch';
import Member from '@/models/Member';
import DepositAccount from '@/models/DepositAccount';
import LoanAccount from '@/models/LoanAccount';
import Voucher from '@/models/Voucher';
import WithdrawalRequest from '@/models/WithdrawalRequest';
import Collection from '@/models/Collection';
import AdvanceCollection from '@/models/AdvanceCollection';
import Employee from '@/models/Employee';
import Approval from '@/models/Approval';
import AccountHead from '@/models/AccountHead';

function strId(v: unknown): string {
  if (!v) return '';
  if (typeof v === 'object' && v !== null && '_id' in v) {
    return String((v as { _id: unknown })._id);
  }
  return String(v);
}

function isoDate(d: unknown): string | undefined {
  if (!d) return undefined;
  const parsed = new Date(d as string | Date);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

export function mapMemberToEs(doc: Record<string, any>) {
  return {
    id: strId(doc._id),
    accountNo: doc.accountNo || '',
    name: doc.name || '',
    fatherName: doc.fatherName || '',
    motherName: doc.motherName || '',
    spouseName: doc.spouseName || '',
    mobile: doc.mobile || '',
    phone: doc.phone || '',
    nid: doc.nid || '',
    birthId: doc.birthId || '',
    email: doc.email || '',
    occupation: doc.occupation || '',
    presentAddress: doc.presentAddress || doc.address || '',
    permanentAddress: doc.permanentAddress || '',
    category: doc.category || '',
    branch: doc.branch || '',
    status: doc.status || 'active',
    totalDeposit: Number(doc.totalDeposit) || 0,
    totalLoan: Number(doc.totalLoan) || 0,
    joinDate: isoDate(doc.joinDate),
    createdAt: isoDate(doc.createdAt),
  };
}

export function mapDepositToEs(doc: Record<string, any>, memberLookup?: { accountNo?: string; mobile?: string }) {
  const populated = typeof doc.memberId === 'object' && doc.memberId !== null ? doc.memberId : null;
  return {
    id: strId(doc._id),
    accountNo: doc.accountNo || '',
    memberId: strId(doc.memberId),
    memberName: doc.memberName || populated?.name || '',
    memberAccountNo: populated?.accountNo || memberLookup?.accountNo || '',
    memberMobile: populated?.mobile || memberLookup?.mobile || '',
    type: doc.type || '',
    status: doc.status || 'active',
    branch: doc.branch || '',
    balance: Number(doc.balance) || 0,
    interestRate: Number(doc.interestRate) || 0,
    installmentFrequency: doc.installmentFrequency || 'Monthly',
    openingDate: isoDate(doc.openingDate),
    createdAt: isoDate(doc.createdAt),
  };
}

export function mapLoanToEs(doc: Record<string, any>, memberLookup?: { accountNo?: string; mobile?: string }) {
  const popMember = typeof doc.memberId === 'object' && doc.memberId !== null ? doc.memberId : null;
  const popGuarantor =
    typeof doc.guarantorMemberId === 'object' && doc.guarantorMemberId !== null
      ? doc.guarantorMemberId
      : null;

  return {
    id: strId(doc._id),
    loanNo: doc.loanNo || '',
    memberId: strId(doc.memberId),
    memberName: doc.memberName || popMember?.name || '',
    memberAccountNo: popMember?.accountNo || memberLookup?.accountNo || '',
    memberMobile: popMember?.mobile || memberLookup?.mobile || '',
    guarantorMemberId: strId(doc.guarantorMemberId),
    guarantorName: doc.guarantorName || popGuarantor?.name || '',
    guarantorAccountNo: doc.guarantorAccountNo || popGuarantor?.accountNo || '',
    guarantorPhone: doc.guarantorPhone || popGuarantor?.mobile || '',
    guarantorStatus: doc.guarantorStatus || 'active',
    productName: doc.productName || '',
    purpose: doc.purpose || '',
    branch: doc.branch || '',
    status: doc.status || 'pending_approval',
    principalAmount: Number(doc.principalAmount) || 0,
    paidAmount: Number(doc.paidAmount) || 0,
    dueAmount: Number(doc.dueAmount) || 0,
    applicationDate: isoDate(doc.applicationDate),
    createdAt: isoDate(doc.createdAt),
  };
}

export function mapVoucherToEs(doc: Record<string, any>) {
  const entries = Array.isArray(doc.entries) ? doc.entries : [];
  return {
    id: strId(doc._id),
    voucherNo: doc.voucherNo || '',
    date: isoDate(doc.date),
    periodKey: doc.periodKey || '',
    type: doc.type || 'payment',
    narration: doc.narration || '',
    sourceModule: doc.sourceModule || '',
    sourceRef: doc.sourceRef || '',
    preparedBy: doc.preparedBy || '',
    approvedBy: doc.approvedBy || '',
    accountCodes: entries.map((e: { accountCode?: string }) => e.accountCode).filter(Boolean),
    accountNames: entries.map((e: { accountName?: string }) => e.accountName).filter(Boolean).join(' '),
    branch: doc.branch || '',
    status: doc.status || 'posted',
    paymentMethod: doc.paymentMethod || '',
    totalDebit: Number(doc.totalDebit) || 0,
    createdAt: isoDate(doc.createdAt),
  };
}

export function mapWithdrawalToEs(doc: Record<string, any>) {
  return {
    id: strId(doc._id),
    requestNo: doc.requestNo || '',
    memberId: strId(doc.memberId),
    memberName: doc.memberName || '',
    memberAccountNo: doc.memberAccountNo || '',
    accountId: strId(doc.accountId),
    accountNo: doc.accountNo || '',
    schemeType: doc.schemeType || '',
    status: doc.status || 'Pending',
    branch: doc.branch || '',
    reason: doc.reason || '',
    paymentMethod: doc.paymentMethod || 'Cash',
    appliedBy: doc.appliedBy || '',
    amount: Number(doc.amount) || 0,
    requestDate: isoDate(doc.requestDate),
    createdAt: isoDate(doc.createdAt),
  };
}

export function mapCollectionToEs(doc: Record<string, any>) {
  return {
    id: strId(doc._id),
    receiptNo: doc.receiptNo || '',
    reference: doc.reference || '',
    memberId: strId(doc.memberId),
    memberName: doc.memberName || '',
    memberAccountNo: doc.memberAccountNo || '',
    accountNo: doc.accountNo || '',
    type: doc.type || 'savings',
    branch: doc.branch || '',
    paymentMethod: doc.paymentMethod || 'Cash',
    collectedBy: doc.collectedBy || '',
    notes: doc.notes || '',
    amount: Number(doc.amount) || 0,
    date: isoDate(doc.date),
    createdAt: isoDate(doc.createdAt),
  };
}

export function mapAdvanceToEs(doc: Record<string, any>) {
  const items = Array.isArray(doc.items) ? doc.items : [];
  return {
    id: strId(doc._id),
    receiptNo: doc.receiptNo || '',
    memberId: strId(doc.memberId),
    memberName: doc.memberName || '',
    memberAccountNo: doc.memberAccountNo || '',
    memberMobile: doc.memberMobile || '',
    accountNos: items.map((i: { accountNo?: string }) => i.accountNo).filter(Boolean).join(' '),
    collectorName: doc.collectorName || '',
    paymentMethod: doc.paymentMethod || 'Cash',
    branch: doc.branch || '',
    totalAmount: Number(doc.totalAmount) || 0,
    collectionDate: isoDate(doc.collectionDate),
    createdAt: isoDate(doc.createdAt),
  };
}

export function mapEmployeeToEs(doc: Record<string, any>) {
  return {
    id: strId(doc._id),
    empId: doc.empId || '',
    name: doc.name || '',
    designation: doc.designation || '',
    department: doc.department || '',
    phone: doc.phone || '',
    email: doc.email || '',
    branch: doc.branch || '',
    status: doc.status || 'active',
    salary: Number(doc.salary) || 0,
    joinDate: isoDate(doc.joinDate),
    createdAt: isoDate(doc.createdAt),
  };
}

export function mapApprovalToEs(doc: Record<string, any>) {
  return {
    id: strId(doc._id),
    approvalNo: doc.approvalNo || '',
    title: doc.title || '',
    description: doc.description || '',
    referenceNo: doc.referenceNo || '',
    type: doc.type || '',
    currentStage: doc.currentStage || '',
    status: doc.status || 'pending',
    memberName: doc.memberName || '',
    memberAccountNo: doc.memberAccountNo || '',
    empName: doc.empName || '',
    empCode: doc.empCode || '',
    requestedBy: doc.requestedBy || '',
    branch: doc.branch || '',
    amount: Number(doc.amount) || 0,
    createdAt: isoDate(doc.createdAt),
  };
}

export function mapAccountHeadToEs(doc: Record<string, any>) {
  return {
    id: strId(doc._id),
    code: doc.code || '',
    name: doc.name || '',
    group: doc.group || '',
    type: doc.type || 'detail',
    status: doc.status || 'active',
    balance: Number(doc.balance) || 0,
  };
}

async function resolveEsDocument(indexKey: EsIndexKey, doc: Record<string, any>) {
  if (indexKey === 'members') return mapMemberToEs(doc);
  if (indexKey === 'deposit_accounts') {
    let lookup: { accountNo?: string; mobile?: string } | undefined;
    if (doc.memberId && typeof doc.memberId !== 'object') {
      const m = await Member.findById(doc.memberId, { accountNo: 1, mobile: 1 }).lean();
      if (m) lookup = { accountNo: m.accountNo, mobile: m.mobile };
    }
    return mapDepositToEs(doc, lookup);
  }
  if (indexKey === 'loan_accounts') {
    let lookup: { accountNo?: string; mobile?: string } | undefined;
    if (doc.memberId && typeof doc.memberId !== 'object') {
      const m = await Member.findById(doc.memberId, { accountNo: 1, mobile: 1 }).lean();
      if (m) lookup = { accountNo: m.accountNo, mobile: m.mobile };
    }
    return mapLoanToEs(doc, lookup);
  }
  if (indexKey === 'vouchers') return mapVoucherToEs(doc);
  if (indexKey === 'withdrawal_requests') return mapWithdrawalToEs(doc);
  if (indexKey === 'collections') return mapCollectionToEs(doc);
  if (indexKey === 'advance_collections') return mapAdvanceToEs(doc);
  if (indexKey === 'employees') return mapEmployeeToEs(doc);
  if (indexKey === 'approvals') return mapApprovalToEs(doc);
  if (indexKey === 'account_heads') return mapAccountHeadToEs(doc);
  return { id: strId(doc._id) };
}

export async function syncDocumentToEs(indexKey: EsIndexKey, docOrId: Record<string, any> | string) {
  try {
    await ensureElasticsearchIndices();
    const client = getElasticsearchClient();
    const doc =
      typeof docOrId === 'string'
        ? await fetchModelDocById(indexKey, docOrId)
        : docOrId;
    if (!doc || !doc._id) return;

    const id = String(doc._id);
    const body = await resolveEsDocument(indexKey, doc);
    await client.index({
      index: ES_INDICES[indexKey],
      id,
      document: body,
      refresh: 'wait_for',
    });
  } catch (err) {
    // Non-blocking during operational writes so MongoDB commits never abort on transient ES outage
    console.warn(`[ES sync] skipped (${indexKey}):`, err instanceof Error ? err.message : err);
  }
}

export async function deleteDocumentFromEs(indexKey: EsIndexKey, id: string) {
  if (!id) return;
  try {
    await ensureElasticsearchIndices();
    const client = getElasticsearchClient();
    await client.delete(
      { index: ES_INDICES[indexKey], id: String(id), refresh: 'wait_for' },
      { ignore: [404] }
    );
  } catch (err) {
    console.warn(`[ES delete] skipped (${indexKey}/${id}):`, err instanceof Error ? err.message : err);
  }
}

async function fetchModelDocById(indexKey: EsIndexKey, id: string): Promise<Record<string, any> | null> {
  if (!mongoose.Types.ObjectId.isValid(id)) return null;
  switch (indexKey) {
    case 'members':
      return Member.findById(id).lean();
    case 'deposit_accounts':
      return DepositAccount.findById(id).lean();
    case 'loan_accounts':
      return LoanAccount.findById(id).lean();
    case 'vouchers':
      return Voucher.findById(id).lean();
    case 'withdrawal_requests':
      return WithdrawalRequest.findById(id).lean();
    case 'collections':
      return Collection.findById(id).lean();
    case 'advance_collections':
      return AdvanceCollection.findById(id).lean();
    case 'employees':
      return Employee.findById(id).lean();
    case 'approvals':
      return Approval.findById(id).lean();
    case 'account_heads':
      return AccountHead.findById(id).lean();
  }
}

async function fetchAllDocsForIndex(indexKey: EsIndexKey) {
  const memberDocs =
    indexKey === 'deposit_accounts' || indexKey === 'loan_accounts'
      ? await Member.find({}, { accountNo: 1, mobile: 1, name: 1 }).lean()
      : [];
  const memberMap = new Map(
    memberDocs.map((m) => [String(m._id), { accountNo: m.accountNo, mobile: m.mobile }])
  );

  let rawDocs: Record<string, any>[] = [];
  switch (indexKey) {
    case 'members':
      rawDocs = await Member.find().lean();
      return rawDocs.map(mapMemberToEs);
    case 'deposit_accounts':
      rawDocs = await DepositAccount.find().lean();
      return rawDocs.map((d) => mapDepositToEs(d, memberMap.get(strId(d.memberId))));
    case 'loan_accounts':
      rawDocs = await LoanAccount.find().lean();
      return rawDocs.map((l) => mapLoanToEs(l, memberMap.get(strId(l.memberId))));
    case 'vouchers':
      rawDocs = await Voucher.find().lean();
      return rawDocs.map(mapVoucherToEs);
    case 'withdrawal_requests':
      rawDocs = await WithdrawalRequest.find().lean();
      return rawDocs.map(mapWithdrawalToEs);
    case 'collections':
      rawDocs = await Collection.find().lean();
      return rawDocs.map(mapCollectionToEs);
    case 'advance_collections':
      rawDocs = await AdvanceCollection.find().lean();
      return rawDocs.map(mapAdvanceToEs);
    case 'employees':
      rawDocs = await Employee.find().lean();
      return rawDocs.map(mapEmployeeToEs);
    case 'approvals':
      rawDocs = await Approval.find().lean();
      return rawDocs.map(mapApprovalToEs);
    case 'account_heads':
      rawDocs = await AccountHead.find().lean();
      return rawDocs.map(mapAccountHeadToEs);
  }
}

export async function reindexAllToElasticsearch(options: {
  onlyKey?: EsIndexKey;
  recreate?: boolean;
} = {}) {
  await ensureElasticsearchIndices({ force: true, recreate: Boolean(options.recreate && !options.onlyKey) });
  const client = getElasticsearchClient();
  const keys = options.onlyKey ? [options.onlyKey] : ALL_ES_INDEX_KEYS;

  const results: Record<string, { indexed: number; errors: number }> = {};

  for (const key of keys) {
    const indexName = ES_INDICES[key];
    if (options.recreate && options.onlyKey) {
      await ensureElasticsearchIndices({ force: true, recreate: false });
      const exists = await client.indices.exists({ index: indexName });
      if (exists) {
        await client.deleteByQuery({ index: indexName, query: { match_all: {} }, refresh: true });
      }
    }

    const docs = await fetchAllDocsForIndex(key);
    let indexed = 0;
    let errors = 0;

    // Batch 500 documents per _bulk request
    for (let i = 0; i < docs.length; i += 500) {
      const slice = docs.slice(i, i + 500);
      const operations = slice.flatMap((doc) => [
        { index: { _index: indexName, _id: doc.id } },
        doc,
      ]);
      const resp = await client.bulk({ refresh: true, operations });
      if (resp.errors) {
        for (const item of resp.items) {
          if (item.index?.error) errors++;
          else indexed++;
        }
      } else {
        indexed += slice.length;
      }
    }

    results[key] = { indexed, errors };
  }

  return results;
}
