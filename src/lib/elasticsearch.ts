/**
 * elasticsearch.ts — Singleton @elastic/elasticsearch client, index registry,
 * custom cooperative analyzers (edge_ngram prefix autocomplete + asciifolding),
 * mappings, and cluster health checks.
 */
import { Client, type estypes } from '@elastic/elasticsearch';

export type EsIndexKey =
  | 'members'
  | 'deposit_accounts'
  | 'loan_accounts'
  | 'vouchers'
  | 'withdrawal_requests'
  | 'collections'
  | 'advance_collections'
  | 'employees'
  | 'approvals'
  | 'account_heads';

const INDEX_PREFIX = (process.env.ELASTICSEARCH_INDEX_PREFIX || 'somity')
  .toLowerCase()
  .replace(/[^a-z0-9_-]/g, '_');

export const ES_INDICES: Record<EsIndexKey, string> = {
  members: `${INDEX_PREFIX}_members`,
  deposit_accounts: `${INDEX_PREFIX}_deposit_accounts`,
  loan_accounts: `${INDEX_PREFIX}_loan_accounts`,
  vouchers: `${INDEX_PREFIX}_vouchers`,
  withdrawal_requests: `${INDEX_PREFIX}_withdrawal_requests`,
  collections: `${INDEX_PREFIX}_collections`,
  advance_collections: `${INDEX_PREFIX}_advance_collections`,
  employees: `${INDEX_PREFIX}_employees`,
  approvals: `${INDEX_PREFIX}_approvals`,
  account_heads: `${INDEX_PREFIX}_account_heads`,
};

export const ALL_ES_INDEX_KEYS = Object.keys(ES_INDICES) as EsIndexKey[];

declare global {
  var __somityEsClient: Client | undefined;
  var __somityEsIndicesEnsured: boolean | undefined;
}

export class ElasticsearchUnavailableError extends Error {
  public readonly statusCode = 503;
  public readonly node: string;

  constructor(message: string, node: string) {
    super(message);
    this.name = 'ElasticsearchUnavailableError';
    this.node = node;
  }
}

export function getElasticsearchNodeLabel(): string {
  if (process.env.ELASTICSEARCH_CLOUD_ID) return 'Elastic Cloud';
  return process.env.ELASTICSEARCH_URL || process.env.ELASTICSEARCH_NODE || 'http://localhost:9200';
}

export function getElasticsearchClient(): Client {
  if (global.__somityEsClient) return global.__somityEsClient;

  const cloudId = process.env.ELASTICSEARCH_CLOUD_ID?.trim();
  const node = (
    process.env.ELASTICSEARCH_URL ||
    process.env.ELASTICSEARCH_NODE ||
    'http://localhost:9200'
  ).trim();
  const apiKey = process.env.ELASTICSEARCH_API_KEY?.trim();
  const username = process.env.ELASTICSEARCH_USERNAME?.trim();
  const password = process.env.ELASTICSEARCH_PASSWORD?.trim();
  const tlsRejectUnauthorized = process.env.ELASTICSEARCH_TLS_REJECT_UNAUTHORIZED !== 'false';

  const auth = apiKey
    ? { apiKey }
    : username && password
    ? { username, password }
    : undefined;

  const client = cloudId
    ? new Client({
        cloud: { id: cloudId },
        auth,
        requestTimeout: 8000,
        maxRetries: 2,
      })
    : new Client({
        node,
        auth,
        tls: node.startsWith('https://') ? { rejectUnauthorized: tlsRejectUnauthorized } : undefined,
        requestTimeout: 8000,
        maxRetries: 2,
      });

  global.__somityEsClient = client;
  return client;
}

const COMMON_INDEX_SETTINGS: estypes.IndicesIndexSettings = {
  number_of_shards: 1,
  number_of_replicas: 0,
  analysis: {
    tokenizer: {
      erp_edge_ngram: {
        type: 'edge_ngram',
        min_gram: 2,
        max_gram: 20,
        token_chars: ['letter', 'digit', 'punctuation'],
      },
    },
    analyzer: {
      erp_autocomplete_analyzer: {
        type: 'custom',
        tokenizer: 'erp_edge_ngram',
        filter: ['lowercase', 'asciifolding'],
      },
      erp_search_analyzer: {
        type: 'custom',
        tokenizer: 'standard',
        filter: ['lowercase', 'asciifolding'],
      },
    },
  },
};

function textWithPrefixMapping(includeKeyword = true): estypes.MappingProperty {
  return {
    type: 'text',
    analyzer: 'erp_autocomplete_analyzer',
    search_analyzer: 'erp_search_analyzer',
    ...(includeKeyword ? { fields: { keyword: { type: 'keyword', ignore_above: 256 } } } : {}),
  };
}

function idCodeMapping(): estypes.MappingProperty {
  return {
    type: 'text',
    analyzer: 'erp_autocomplete_analyzer',
    search_analyzer: 'erp_search_analyzer',
    fields: {
      keyword: { type: 'keyword', ignore_above: 128 },
    },
  };
}

export const ES_INDEX_MAPPINGS: Record<EsIndexKey, estypes.MappingTypeMapping> = {
  members: {
    properties: {
      id: { type: 'keyword' },
      accountNo: idCodeMapping(),
      name: textWithPrefixMapping(true),
      fatherName: textWithPrefixMapping(false),
      motherName: textWithPrefixMapping(false),
      spouseName: textWithPrefixMapping(false),
      mobile: idCodeMapping(),
      phone: idCodeMapping(),
      nid: idCodeMapping(),
      birthId: idCodeMapping(),
      email: textWithPrefixMapping(true),
      occupation: textWithPrefixMapping(false),
      presentAddress: textWithPrefixMapping(false),
      permanentAddress: textWithPrefixMapping(false),
      category: { type: 'keyword' },
      branch: { type: 'keyword' },
      status: { type: 'keyword' },
      totalDeposit: { type: 'double' },
      totalLoan: { type: 'double' },
      joinDate: { type: 'date' },
      createdAt: { type: 'date' },
    },
  },
  deposit_accounts: {
    properties: {
      id: { type: 'keyword' },
      accountNo: idCodeMapping(),
      memberId: { type: 'keyword' },
      memberName: textWithPrefixMapping(true),
      memberAccountNo: idCodeMapping(),
      memberMobile: idCodeMapping(),
      type: textWithPrefixMapping(true),
      status: { type: 'keyword' },
      branch: { type: 'keyword' },
      balance: { type: 'double' },
      interestRate: { type: 'double' },
      installmentFrequency: { type: 'keyword' },
      openingDate: { type: 'date' },
      createdAt: { type: 'date' },
    },
  },
  loan_accounts: {
    properties: {
      id: { type: 'keyword' },
      loanNo: idCodeMapping(),
      memberId: { type: 'keyword' },
      memberName: textWithPrefixMapping(true),
      memberAccountNo: idCodeMapping(),
      memberMobile: idCodeMapping(),
      guarantorMemberId: { type: 'keyword' },
      guarantorName: textWithPrefixMapping(true),
      guarantorAccountNo: idCodeMapping(),
      guarantorPhone: idCodeMapping(),
      guarantorStatus: { type: 'keyword' },
      productName: textWithPrefixMapping(true),
      purpose: textWithPrefixMapping(false),
      branch: { type: 'keyword' },
      status: { type: 'keyword' },
      principalAmount: { type: 'double' },
      paidAmount: { type: 'double' },
      dueAmount: { type: 'double' },
      applicationDate: { type: 'date' },
      createdAt: { type: 'date' },
    },
  },
  vouchers: {
    properties: {
      id: { type: 'keyword' },
      voucherNo: idCodeMapping(),
      date: { type: 'date' },
      periodKey: { type: 'keyword' },
      type: { type: 'keyword' },
      narration: textWithPrefixMapping(false),
      sourceModule: { type: 'keyword' },
      sourceRef: idCodeMapping(),
      preparedBy: textWithPrefixMapping(true),
      approvedBy: textWithPrefixMapping(true),
      accountCodes: { type: 'keyword' },
      accountNames: textWithPrefixMapping(false),
      branch: { type: 'keyword' },
      status: { type: 'keyword' },
      paymentMethod: { type: 'keyword' },
      totalDebit: { type: 'double' },
      createdAt: { type: 'date' },
    },
  },
  withdrawal_requests: {
    properties: {
      id: { type: 'keyword' },
      requestNo: idCodeMapping(),
      memberId: { type: 'keyword' },
      memberName: textWithPrefixMapping(true),
      memberAccountNo: idCodeMapping(),
      accountId: { type: 'keyword' },
      accountNo: idCodeMapping(),
      schemeType: textWithPrefixMapping(true),
      status: { type: 'keyword' },
      branch: { type: 'keyword' },
      reason: textWithPrefixMapping(false),
      paymentMethod: { type: 'keyword' },
      appliedBy: textWithPrefixMapping(false),
      amount: { type: 'double' },
      requestDate: { type: 'date' },
      createdAt: { type: 'date' },
    },
  },
  collections: {
    properties: {
      id: { type: 'keyword' },
      receiptNo: idCodeMapping(),
      reference: idCodeMapping(),
      memberId: { type: 'keyword' },
      memberName: textWithPrefixMapping(true),
      memberAccountNo: idCodeMapping(),
      accountNo: idCodeMapping(),
      type: { type: 'keyword' },
      branch: { type: 'keyword' },
      paymentMethod: { type: 'keyword' },
      collectedBy: textWithPrefixMapping(false),
      notes: textWithPrefixMapping(false),
      amount: { type: 'double' },
      date: { type: 'date' },
      createdAt: { type: 'date' },
    },
  },
  advance_collections: {
    properties: {
      id: { type: 'keyword' },
      receiptNo: idCodeMapping(),
      memberId: { type: 'keyword' },
      memberName: textWithPrefixMapping(true),
      memberAccountNo: idCodeMapping(),
      memberMobile: idCodeMapping(),
      accountNos: idCodeMapping(),
      collectorName: textWithPrefixMapping(false),
      paymentMethod: { type: 'keyword' },
      branch: { type: 'keyword' },
      totalAmount: { type: 'double' },
      collectionDate: { type: 'date' },
      createdAt: { type: 'date' },
    },
  },
  employees: {
    properties: {
      id: { type: 'keyword' },
      empId: idCodeMapping(),
      name: textWithPrefixMapping(true),
      designation: textWithPrefixMapping(true),
      department: textWithPrefixMapping(true),
      phone: idCodeMapping(),
      email: textWithPrefixMapping(true),
      branch: { type: 'keyword' },
      status: { type: 'keyword' },
      salary: { type: 'double' },
      joinDate: { type: 'date' },
      createdAt: { type: 'date' },
    },
  },
  approvals: {
    properties: {
      id: { type: 'keyword' },
      approvalNo: idCodeMapping(),
      title: textWithPrefixMapping(true),
      description: textWithPrefixMapping(false),
      referenceNo: idCodeMapping(),
      type: { type: 'keyword' },
      currentStage: { type: 'keyword' },
      status: { type: 'keyword' },
      memberName: textWithPrefixMapping(true),
      memberAccountNo: idCodeMapping(),
      empName: textWithPrefixMapping(true),
      empCode: idCodeMapping(),
      requestedBy: textWithPrefixMapping(false),
      branch: { type: 'keyword' },
      amount: { type: 'double' },
      createdAt: { type: 'date' },
    },
  },
  account_heads: {
    properties: {
      id: { type: 'keyword' },
      code: idCodeMapping(),
      name: textWithPrefixMapping(true),
      group: { type: 'keyword' },
      type: { type: 'keyword' },
      status: { type: 'keyword' },
      balance: { type: 'double' },
    },
  },
};

export async function ensureElasticsearchIndices(options: { force?: boolean; recreate?: boolean } = {}) {
  if (global.__somityEsIndicesEnsured && !options.force && !options.recreate) {
    return;
  }

  const client = getElasticsearchClient();

  try {
    for (const key of ALL_ES_INDEX_KEYS) {
      const indexName = ES_INDICES[key];
      const exists = await client.indices.exists({ index: indexName });

      if (exists && options.recreate) {
        await client.indices.delete({ index: indexName });
      }

      if (!exists || options.recreate) {
        await client.indices.create({
          index: indexName,
          settings: COMMON_INDEX_SETTINGS,
          mappings: ES_INDEX_MAPPINGS[key],
        });
      }
    }
    global.__somityEsIndicesEnsured = true;
  } catch (err) {
    throw wrapElasticsearchError(err);
  }
}

export function wrapElasticsearchError(err: unknown): ElasticsearchUnavailableError | Error {
  const node = getElasticsearchNodeLabel();
  const msg = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';

  if (
    name === 'ConnectionError' ||
    msg.includes('ECONNREFUSED') ||
    msg.includes('ENOTFOUND') ||
    msg.includes('ECONNRESET') ||
    msg.includes('EAI_AGAIN') ||
    msg.includes('EHOSTUNREACH') ||
    msg.includes('No living connections') ||
    msg.includes('socket hang up')
  ) {
    return new ElasticsearchUnavailableError(
      `Elasticsearch cluster is not reachable at ${node}. Run "npm run search:start" (or docker compose -f docker-compose.elasticsearch.yml up -d) or configure ELASTICSEARCH_NODE in .env.local.`,
      node
    );
  }
  return err instanceof Error ? err : new Error(msg);
}

export async function checkElasticsearchHealth() {
  const client = getElasticsearchClient();
  const node = getElasticsearchNodeLabel();
  try {
    const [info, health] = await Promise.all([
      client.info(),
      client.cluster.health({}),
    ]);

    const indexCounts: Record<string, { indexName: string; exists: boolean; docCount: number }> = {};
    for (const key of ALL_ES_INDEX_KEYS) {
      const indexName = ES_INDICES[key];
      const exists = await client.indices.exists({ index: indexName });
      let docCount = 0;
      if (exists) {
        const cnt = await client.count({ index: indexName });
        docCount = cnt.count || 0;
      }
      indexCounts[key] = { indexName, exists, docCount };
    }

    return {
      connected: true,
      node,
      clusterName: health.cluster_name,
      status: health.status,
      version: info.version?.number || 'unknown',
      numberOfNodes: health.number_of_nodes,
      indices: indexCounts,
    };
  } catch (err) {
    const wrapped = wrapElasticsearchError(err);
    return {
      connected: false,
      node,
      status: 'unreachable' as const,
      error: wrapped.message,
      indices: {} as Record<string, { indexName: string; exists: boolean; docCount: number }>,
    };
  }
}
