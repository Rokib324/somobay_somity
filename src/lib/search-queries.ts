/**
 * search-queries.ts — All full-text, fuzzy, prefix-autocomplete, and faceted
 * Elasticsearch query builders powering module tables, member pickers, and Global Search.
 */
import type { estypes } from '@elastic/elasticsearch';
import {
  ALL_ES_INDEX_KEYS,
  ES_INDICES,
  ElasticsearchUnavailableError,
  ensureElasticsearchIndices,
  getElasticsearchClient,
  wrapElasticsearchError,
  type EsIndexKey,
} from '@/lib/elasticsearch';
import { NextResponse } from 'next/server';

export function orderDocsByEsIds<T extends { _id: unknown }>(docs: T[], ids: string[]): T[] {
  const rank = new Map(ids.map((id, i) => [id, i]));
  return [...docs].sort((a, b) => (rank.get(String(a._id)) ?? 9999) - (rank.get(String(b._id)) ?? 9999));
}

export function esErrorResponse(err: unknown) {
  if (err instanceof ElasticsearchUnavailableError) {
    return NextResponse.json(
      { error: err.message, code: 'ELASTICSEARCH_UNAVAILABLE', node: err.node },
      { status: 503 }
    );
  }
  const msg = err instanceof Error ? err.message : 'Elasticsearch query failed';
  return NextResponse.json({ error: msg }, { status: 500 });
}

export interface SearchFilterInput {
  queryText?: string;
  exactTerms?: Record<string, string | string[] | undefined>;
  dateField?: string;
  dateFrom?: Date;
  dateTo?: Date;
  from?: number;
  size?: number;
  sortBy?: Array<Record<string, 'asc' | 'desc'>>;
}

export interface SearchIdsResult {
  total: number;
  ids: string[];
  tookMs: number;
  scoresById: Record<string, number>;
}

const INDEX_SEARCH_FIELDS: Record<EsIndexKey, string[]> = {
  members: [
    'accountNo^6',
    'accountNo.keyword^8',
    'name^5',
    'mobile^5',
    'mobile.keyword^7',
    'nid^5',
    'nid.keyword^7',
    'birthId^5',
    'birthId.keyword^7',
    'fatherName^2',
    'motherName',
    'email^2',
    'occupation^2',
    'presentAddress',
  ],
  deposit_accounts: [
    'accountNo^6',
    'accountNo.keyword^8',
    'memberName^4',
    'memberAccountNo^5',
    'memberAccountNo.keyword^7',
    'memberMobile^4',
    'type^3',
  ],
  loan_accounts: [
    'loanNo^6',
    'loanNo.keyword^8',
    'memberName^4',
    'memberAccountNo^5',
    'memberMobile^4',
    'guarantorName^4',
    'guarantorAccountNo^5',
    'guarantorPhone^4',
    'productName^3',
    'purpose^2',
  ],
  vouchers: [
    'voucherNo^6',
    'voucherNo.keyword^8',
    'sourceRef^5',
    'narration^4',
    'preparedBy^3',
    'approvedBy^2',
    'accountCodes^4',
    'accountNames^2',
  ],
  withdrawal_requests: [
    'requestNo^6',
    'requestNo.keyword^8',
    'accountNo^5',
    'memberAccountNo^5',
    'memberName^4',
    'schemeType^3',
    'reason^2',
  ],
  collections: [
    'receiptNo^6',
    'receiptNo.keyword^8',
    'reference^5',
    'accountNo^5',
    'memberAccountNo^5',
    'memberName^4',
    'collectedBy^2',
    'notes^2',
  ],
  advance_collections: [
    'receiptNo^6',
    'receiptNo.keyword^8',
    'memberName^4',
    'memberAccountNo^5',
    'memberMobile^4',
    'accountNos^4',
    'collectorName^2',
  ],
  employees: [
    'empId^6',
    'empId.keyword^8',
    'name^5',
    'designation^3',
    'department^2',
    'phone^4',
    'email^3',
  ],
  approvals: [
    'approvalNo^6',
    'approvalNo.keyword^8',
    'referenceNo^5',
    'title^4',
    'memberName^4',
    'memberAccountNo^4',
    'empName^4',
    'empCode^4',
    'description^2',
  ],
  account_heads: [
    'code^6',
    'code.keyword^8',
    'name^5',
    'group^2',
    'type',
  ],
};

function buildTextMustClause(queryText: string, fields: string[]): estypes.QueryDslQueryContainer {
  const clean = queryText.trim();
  const baseFields = fields.map((f) => f.replace(/\^.*$/, ''));
  const keywordFields = baseFields.filter((f) => f.endsWith('.keyword'));

  return {
    bool: {
      should: [
        // Exact ID/phone keyword boost
        ...(keywordFields.length > 0
          ? [
              {
                multi_match: {
                  query: clean,
                  fields: keywordFields,
                  type: 'best_fields' as const,
                  boost: 8,
                },
              },
            ]
          : []),
        // Edge-ngram autocomplete match for partial IDs/names/phones
        {
          multi_match: {
            query: clean,
            fields,
            type: 'best_fields' as const,
            operator: 'and' as const,
            boost: 3,
          },
        },
        // Fuzzy typo tolerance on natural language names/narrations
        {
          multi_match: {
            query: clean,
            fields: baseFields.filter((f) => !f.endsWith('.keyword')),
            fuzziness: 'AUTO',
            prefix_length: 1,
            boost: 1,
          },
        },
      ],
      minimum_should_match: 1,
    },
  };
}

function buildFilterClauses(
  exactTerms?: Record<string, string | string[] | undefined>,
  dateField?: string,
  dateFrom?: Date,
  dateTo?: Date
): estypes.QueryDslQueryContainer[] {
  const filters: estypes.QueryDslQueryContainer[] = [];

  if (exactTerms) {
    for (const [field, val] of Object.entries(exactTerms)) {
      if (!val) continue;
      if (Array.isArray(val)) {
        if (val.length > 0) filters.push({ terms: { [field]: val } });
      } else {
        filters.push({ term: { [field]: val } });
      }
    }
  }

  if (dateField && (dateFrom || dateTo)) {
    const range: estypes.QueryDslRangeQuery = {};
    if (dateFrom) range.gte = dateFrom.toISOString();
    if (dateTo) range.lte = dateTo.toISOString();
    filters.push({ range: { [dateField]: range } });
  }

  return filters;
}

export async function searchIndexIds(
  indexKey: EsIndexKey,
  input: SearchFilterInput
): Promise<SearchIdsResult> {
  await ensureElasticsearchIndices();
  const client = getElasticsearchClient();

  const must: estypes.QueryDslQueryContainer[] = [];
  if (input.queryText && input.queryText.trim()) {
    must.push(buildTextMustClause(input.queryText, INDEX_SEARCH_FIELDS[indexKey]));
  } else {
    must.push({ match_all: {} });
  }

  const filter = buildFilterClauses(
    input.exactTerms,
    input.dateField,
    input.dateFrom,
    input.dateTo
  );

  try {
    const resp = await client.search({
      index: ES_INDICES[indexKey],
      from: input.from || 0,
      size: input.size || 100,
      _source: false,
      query: {
        bool: {
          must,
          ...(filter.length > 0 ? { filter } : {}),
        },
      },
      sort: input.queryText?.trim()
        ? ['_score', ...(input.sortBy || [])]
        : input.sortBy || [{ createdAt: 'desc' }],
    });

    const totalRaw = resp.hits.total;
    const total = typeof totalRaw === 'number' ? totalRaw : totalRaw?.value || 0;
    const scoresById: Record<string, number> = {};
    const ids: string[] = [];

    for (const hit of resp.hits.hits) {
      if (!hit._id) continue;
      ids.push(hit._id);
      scoresById[hit._id] = hit._score || 0;
    }

    return {
      total,
      ids,
      tookMs: resp.took || 0,
      scoresById,
    };
  } catch (err) {
    throw wrapElasticsearchError(err);
  }
}

export async function searchMembersMultiIndex(params: {
  queryText: string;
  statusFilter?: string;
  excludeId?: string;
  limit?: number;
}): Promise<{ memberIds: string[]; tookMs: number }> {
  await ensureElasticsearchIndices();
  const client = getElasticsearchClient();
  const q = params.queryText.trim();
  if (!q) return { memberIds: [], tookMs: 0 };

  const memberFilter: estypes.QueryDslQueryContainer[] = [];
  if (params.statusFilter && params.statusFilter !== 'all') {
    memberFilter.push({ term: { status: params.statusFilter } });
  }

  try {
    const resp = await client.msearch({
      searches: [
        { index: ES_INDICES.members },
        {
          size: 30,
          _source: false,
          query: {
            bool: {
              must: [buildTextMustClause(q, INDEX_SEARCH_FIELDS.members)],
              ...(memberFilter.length > 0 ? { filter: memberFilter } : {}),
            },
          },
        },
        { index: ES_INDICES.deposit_accounts },
        {
          size: 20,
          _source: ['memberId'],
          query: buildTextMustClause(q, ['accountNo^6', 'accountNo.keyword^8', 'memberName^3']),
        },
        { index: ES_INDICES.loan_accounts },
        {
          size: 20,
          _source: ['memberId'],
          query: buildTextMustClause(q, ['loanNo^6', 'loanNo.keyword^8', 'memberName^3']),
        },
      ],
    });

    const orderedMemberIds: string[] = [];
    const seen = new Set<string>();
    const addId = (id?: string) => {
      if (!id || id === params.excludeId || seen.has(id)) return;
      seen.add(id);
      orderedMemberIds.push(id);
    };

    const responses = resp.responses || [];
    // Direct member matches first (ranked by _score)
    const memberHits = 'hits' in responses[0] ? responses[0].hits.hits : [];
    for (const h of memberHits) addId(h._id);

    // Then DepositAccount (DEP-...) & LoanAccount (LN-...) matches
    for (const idx of [1, 2]) {
      const subResp = responses[idx];
      const subHits = subResp && 'hits' in subResp ? subResp.hits.hits : [];
      for (const h of subHits) {
        const src = h._source as { memberId?: string } | undefined;
        addId(src?.memberId);
      }
    }

    return {
      memberIds: orderedMemberIds.slice(0, params.limit || 25),
      tookMs: resp.took || 0,
    };
  } catch (err) {
    throw wrapElasticsearchError(err);
  }
}

export interface GlobalSearchHit {
  indexKey: EsIndexKey;
  categoryLabel: string;
  id: string;
  code: string;
  title: string;
  subtitle: string;
  status?: string;
  branch?: string;
  amountLabel?: string;
  href: string;
  score: number;
  highlight?: string;
}

const GLOBAL_CATEGORIES: Array<{ key: EsIndexKey; label: string }> = [
  { key: 'members', label: 'Members' },
  { key: 'deposit_accounts', label: 'Savings & Deposits' },
  { key: 'loan_accounts', label: 'Loan Accounts' },
  { key: 'vouchers', label: 'Accounting Vouchers' },
  { key: 'withdrawal_requests', label: 'Withdrawals' },
  { key: 'advance_collections', label: 'Advance Collections' },
  { key: 'employees', label: 'Employees' },
  { key: 'approvals', label: 'Approvals' },
  { key: 'account_heads', label: 'GL Accounts' },
];

export async function globalErpSearch(params: {
  queryText: string;
  allowedKeys?: EsIndexKey[];
  limitPerIndex?: number;
}): Promise<{ results: GlobalSearchHit[]; tookMs: number; byCategory: Record<string, number> }> {
  await ensureElasticsearchIndices();
  const client = getElasticsearchClient();
  const q = params.queryText.trim();
  if (!q) return { results: [], tookMs: 0, byCategory: {} };

  const targetKeys = params.allowedKeys?.length
    ? GLOBAL_CATEGORIES.filter((c) => params.allowedKeys!.includes(c.key))
    : GLOBAL_CATEGORIES;

  const limit = params.limitPerIndex || 5;

  const searches = targetKeys.flatMap((cat) => [
    { index: ES_INDICES[cat.key] },
    {
      size: limit,
      query: buildTextMustClause(q, INDEX_SEARCH_FIELDS[cat.key]),
      highlight: {
        pre_tags: ['<mark class="bg-amber-200/80 text-slate-900 px-0.5 rounded">'],
        post_tags: ['</mark>'],
        fields: { '*': {} },
        number_of_fragments: 1,
        fragment_size: 90,
      },
    },
  ]);

  try {
    const resp = await client.msearch({ searches });
    const results: GlobalSearchHit[] = [];
    const byCategory: Record<string, number> = {};

    resp.responses.forEach((r, idx) => {
      const cat = targetKeys[idx];
      if (!cat || !('hits' in r)) return;

      const totalVal = typeof r.hits.total === 'number' ? r.hits.total : r.hits.total?.value || 0;
      if (totalVal > 0) byCategory[cat.label] = totalVal;

      for (const hit of r.hits.hits) {
        const src = (hit._source || {}) as Record<string, any>;
        const id = hit._id || src.id || '';
        const highlightSnippets = hit.highlight
          ? Object.values(hit.highlight).flat().slice(0, 1).join(' ... ')
          : undefined;

        results.push(
          formatGlobalHit(cat.key, cat.label, id, src, hit._score || 0, highlightSnippets)
        );
      }
    });

    results.sort((a, b) => b.score - a.score);

    return {
      results,
      tookMs: resp.took || 0,
      byCategory,
    };
  } catch (err) {
    throw wrapElasticsearchError(err);
  }
}

function formatGlobalHit(
  key: EsIndexKey,
  categoryLabel: string,
  id: string,
  src: Record<string, any>,
  score: number,
  highlight?: string
): GlobalSearchHit {
  switch (key) {
    case 'members':
      return {
        indexKey: key,
        categoryLabel,
        id,
        code: src.accountNo || 'MEM',
        title: src.name || 'Member',
        subtitle: `Mobile: ${src.mobile || 'N/A'} • NID: ${src.nid || 'N/A'}`,
        status: src.status,
        branch: src.branch,
        amountLabel: `Savings ৳${Number(src.totalDeposit || 0).toLocaleString()}`,
        href: `/members/${id}`,
        score,
        highlight,
      };
    case 'deposit_accounts':
      return {
        indexKey: key,
        categoryLabel,
        id,
        code: src.accountNo || 'DEP',
        title: `${src.memberName || 'Member'} — ${src.type || 'Savings'}`,
        subtitle: `Member ID: ${src.memberAccountNo || 'N/A'} • ${src.installmentFrequency || 'Monthly'}`,
        status: src.status,
        branch: src.branch,
        amountLabel: `৳${Number(src.balance || 0).toLocaleString()}`,
        href: `/savings/deposits/${id}`,
        score,
        highlight,
      };
    case 'loan_accounts':
      return {
        indexKey: key,
        categoryLabel,
        id,
        code: src.loanNo || 'LN',
        title: `${src.memberName || 'Borrower'} — ${src.productName || 'Loan'}`,
        subtitle: `Guarantor: ${src.guarantorName || 'N/A'} • Member ${src.memberAccountNo || ''}`,
        status: src.status,
        branch: src.branch,
        amountLabel: `Due ৳${Number(src.dueAmount || 0).toLocaleString()}`,
        href: `/loans/${id}`,
        score,
        highlight,
      };
    case 'vouchers':
      return {
        indexKey: key,
        categoryLabel,
        id,
        code: src.voucherNo || 'VCH',
        title: src.narration || 'Accounting Voucher',
        subtitle: `${String(src.type || '').toUpperCase()} • Maker: ${src.preparedBy || 'Staff'}`,
        status: src.status,
        branch: src.branch,
        amountLabel: `৳${Number(src.totalDebit || 0).toLocaleString()}`,
        href: `/accounts/payment?search=${encodeURIComponent(src.voucherNo || '')}`,
        score,
        highlight,
      };
    case 'withdrawal_requests':
      return {
        indexKey: key,
        categoryLabel,
        id,
        code: src.requestNo || 'WR',
        title: `${src.memberName || 'Member'} (${src.accountNo || ''})`,
        subtitle: `${src.schemeType || 'Savings'} • ${src.reason || ''}`,
        status: src.status,
        branch: src.branch,
        amountLabel: `৳${Number(src.amount || 0).toLocaleString()}`,
        href: `/savings/withdrawals?search=${encodeURIComponent(src.requestNo || '')}`,
        score,
        highlight,
      };
    case 'advance_collections':
      return {
        indexKey: key,
        categoryLabel,
        id,
        code: src.receiptNo || 'ADV',
        title: `${src.memberName || 'Member'} (${src.memberAccountNo || ''})`,
        subtitle: `Accounts: ${src.accountNos || 'Multi-Account'} • ${src.paymentMethod || 'Cash'}`,
        branch: src.branch,
        amountLabel: `৳${Number(src.totalAmount || 0).toLocaleString()}`,
        href: `/collections/advance`,
        score,
        highlight,
      };
    case 'employees':
      return {
        indexKey: key,
        categoryLabel,
        id,
        code: src.empId || 'EMP',
        title: src.name || 'Employee',
        subtitle: `${src.designation || ''} • ${src.phone || ''}`,
        status: src.status,
        branch: src.branch,
        href: `/hr/employees`,
        score,
        highlight,
      };
    case 'approvals':
      return {
        indexKey: key,
        categoryLabel,
        id,
        code: src.approvalNo || 'APR',
        title: src.title || 'Approval Item',
        subtitle: `${src.type || ''} • Stage: ${src.currentStage || ''}`,
        status: src.status,
        branch: src.branch,
        amountLabel: src.amount ? `৳${Number(src.amount).toLocaleString()}` : undefined,
        href: `/approvals`,
        score,
        highlight,
      };
    case 'account_heads':
      return {
        indexKey: key,
        categoryLabel,
        id,
        code: src.code || 'GL',
        title: src.name || 'Account Head',
        subtitle: `Group: ${src.group || ''} (${src.type || 'detail'})`,
        status: src.status,
        amountLabel: `৳${Number(src.balance || 0).toLocaleString()}`,
        href: `/accounts/general-ledger`,
        score,
        highlight,
      };
    default:
      return {
        indexKey: key,
        categoryLabel,
        id,
        code: String(src.id || id),
        title: String(src.name || src.title || 'Record'),
        subtitle: '',
        href: '/dashboard',
        score,
        highlight,
      };
  }
}

export async function getAllIndexCounts() {
  return ALL_ES_INDEX_KEYS;
}
