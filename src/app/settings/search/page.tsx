'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { useAuth } from '@/contexts/AuthContext';
import type { EsIndexKey } from '@/lib/elasticsearch';

interface IndexHealthInfo {
  indexName: string;
  exists: boolean;
  docCount: number;
}

interface HealthResponse {
  connected: boolean;
  node: string;
  clusterName?: string;
  status: string;
  version?: string;
  numberOfNodes?: number;
  error?: string;
  indices: Record<string, IndexHealthInfo>;
}

interface LiveSearchHit {
  indexKey: EsIndexKey;
  categoryLabel: string;
  id: string;
  code: string;
  title: string;
  subtitle: string;
  status?: string;
  amountLabel?: string;
  href: string;
  score: number;
}

const INDEX_LABELS: Record<EsIndexKey, { label: string; module: string; icon: string }> = {
  members: { label: 'Members', module: 'Member KYC & Guarantors', icon: 'fa-users' },
  deposit_accounts: { label: 'Deposit Accounts', module: 'Savings / DFS / SDPS', icon: 'fa-piggy-bank' },
  loan_accounts: { label: 'Loan Accounts', module: 'Loans & Guarantors', icon: 'fa-hand-holding-dollar' },
  vouchers: { label: 'Accounting Vouchers', module: 'Double-Entry GL Vouchers', icon: 'fa-receipt' },
  withdrawal_requests: { label: 'Withdrawals', module: 'Savings Withdrawal Requisitions', icon: 'fa-money-bill-transfer' },
  collections: { label: 'Collections Ledger', module: 'Daily & Counter Collections', icon: 'fa-cash-register' },
  advance_collections: { label: 'Advance Collections', module: 'Multi-Account Advance Receipts', icon: 'fa-forward-fast' },
  employees: { label: 'Employees', module: 'HR & Attendance Directory', icon: 'fa-id-badge' },
  approvals: { label: 'Approval Queue', module: 'Maker-Checker Workflow', icon: 'fa-clipboard-check' },
  account_heads: { label: 'Chart of Accounts', module: 'General Ledger Heads', icon: 'fa-scale-balanced' },
};

const ALL_KEYS = Object.keys(INDEX_LABELS) as EsIndexKey[];
const ADMIN_ROLES = ['Chairman', 'Super Admin', 'Vice Chairman', 'Treasurer', 'Secretary'];

export default function SearchAdminPage() {
  const { user } = useAuth();
  const canManage = user ? ADMIN_ROLES.includes(user.role) : false;

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [mongoCounts, setMongoCounts] = useState<Partial<Record<EsIndexKey, number>>>({});
  const [loading, setLoading] = useState(true);
  const [reindexingKey, setReindexingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Live query tester state
  const [testQuery, setTestQuery] = useState('');
  const [testType, setTestType] = useState<'all' | EsIndexKey>('all');
  const [testLoading, setTestLoading] = useState(false);
  const [testTookMs, setTestTookMs] = useState<number>(0);
  const [testHits, setTestHits] = useState<LiveSearchHit[]>([]);
  const [testError, setTestError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/search/reindex', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', message: data.error || 'Failed to inspect Elasticsearch status' });
        return;
      }
      setHealth(data.health || null);
      setMongoCounts(data.mongoCounts || {});
    } catch {
      setFeedback({ type: 'error', message: 'Network error while checking Elasticsearch status.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleReindex = async (onlyKey?: EsIndexKey, recreate = false) => {
    if (!canManage) return;
    if (recreate) {
      const confirmed = window.confirm(
        onlyKey
          ? `Recreate and reindex "${INDEX_LABELS[onlyKey].label}" from MongoDB?`
          : 'Delete & recreate ALL Elasticsearch index mappings and reindex every record from MongoDB?'
      );
      if (!confirmed) return;
    }

    const opKey = onlyKey || (recreate ? '__recreate__' : '__all__');
    setReindexingKey(opKey);
    setFeedback(null);

    try {
      const res = await fetch('/api/search/reindex', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(onlyKey ? { onlyKey } : {}),
          recreate,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', message: data.error || 'Reindex failed' });
        return;
      }

      if (data.health) setHealth(data.health);
      if (data.mongoCounts) setMongoCounts(data.mongoCounts);

      const summaryObj = (data.results || {}) as Record<string, { indexed: number; errors: number }>;
      const totalIndexed = Object.values(summaryObj).reduce((s, r) => s + (r.indexed || 0), 0);
      const totalErrors = Object.values(summaryObj).reduce((s, r) => s + (r.errors || 0), 0);

      setFeedback({
        type: totalErrors > 0 ? 'error' : 'success',
        message: `Elasticsearch reindex complete: ${totalIndexed.toLocaleString()} documents indexed across ${
          Object.keys(summaryObj).length
        } index(es)${totalErrors > 0 ? ` (${totalErrors} error(s))` : ''}.`,
      });
    } catch {
      setFeedback({ type: 'error', message: 'Failed to communicate with Elasticsearch reindex endpoint.' });
    } finally {
      setReindexingKey(null);
    }
  };

  const handleTestQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = testQuery.trim();
    if (!q) return;
    setTestLoading(true);
    setTestError(null);
    try {
      const params = new URLSearchParams({ q, limit: '10' });
      if (testType !== 'all') params.set('types', testType);
      const res = await fetch(`/api/search?${params.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setTestError(data.error || 'Elasticsearch query error');
        setTestHits([]);
        return;
      }
      setTestHits(Array.isArray(data.results) ? data.results : []);
      setTestTookMs(Number(data.tookMs) || 0);
    } catch {
      setTestError('Network error calling /api/search');
      setTestHits([]);
    } finally {
      setTestLoading(false);
    }
  };

  const totalMongoDocs = ALL_KEYS.reduce((s, k) => s + (mongoCounts[k] || 0), 0);
  const totalEsDocs = ALL_KEYS.reduce((s, k) => s + (health?.indices?.[k]?.docCount || 0), 0);

  return (
    <AppLayout>
      <PageHeader
        title="Elasticsearch Engine & Index Admin"
        subtitle="Real-time @elastic/elasticsearch cluster monitoring, analyzer status, and MongoDB synchronization console."
        breadcrumbs={[{ label: 'Settings', href: '/settings' }, { label: 'Elasticsearch Admin' }]}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadStatus}
              disabled={loading || Boolean(reindexingKey)}
              className="px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5"
            >
              <i className={`fa-solid fa-rotate ${loading ? 'animate-spin' : ''}`}></i>
              Refresh
            </button>
            {canManage && (
              <>
                <button
                  type="button"
                  onClick={() => handleReindex(undefined, false)}
                  disabled={Boolean(reindexingKey) || !health?.connected}
                  className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-xs transition-colors flex items-center gap-1.5"
                >
                  <i className="fa-solid fa-arrows-rotate"></i>
                  {reindexingKey === '__all__' ? 'Reindexing All...' : 'Reindex All'}
                </button>
                <button
                  type="button"
                  onClick={() => handleReindex(undefined, true)}
                  disabled={Boolean(reindexingKey) || !health?.connected}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-xs transition-colors flex items-center gap-1.5"
                >
                  <i className="fa-solid fa-wrench"></i>
                  {reindexingKey === '__recreate__' ? 'Recreating...' : 'Recreate Mappings & Reindex'}
                </button>
              </>
            )}
          </div>
        }
      />

      {feedback && (
        <div
          className={`mb-5 p-4 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{feedback.message}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-current opacity-70 hover:opacity-100">
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>
      )}

      {/* Cluster KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
          <span className="text-[11px] font-bold uppercase text-slate-400 block">Cluster Status</span>
          <div className="mt-1.5 flex items-center justify-between">
            <span className="text-lg font-black text-slate-900 capitalize">
              {loading ? 'Checking...' : health?.status || 'Unreachable'}
            </span>
            <Badge
              variant={
                health?.status === 'green'
                  ? 'success'
                  : health?.status === 'yellow'
                  ? 'warning'
                  : 'danger'
              }
            >
              {health?.connected ? 'Connected' : 'Offline'}
            </Badge>
          </div>
          <p className="text-[11px] text-slate-500 mt-1 font-mono truncate">
            {health?.node || 'http://localhost:9200'}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
          <span className="text-[11px] font-bold uppercase text-slate-400 block">Cluster &amp; Version</span>
          <div className="mt-1.5 text-lg font-black text-slate-900 truncate">
            {health?.connected ? `ES v${health.version}` : 'Not Connected'}
          </div>
          <p className="text-[11px] text-slate-500 mt-1 truncate">
            {health?.clusterName ? `${health.clusterName} (${health.numberOfNodes || 1} node)` : 'Awaiting cluster'}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
          <span className="text-[11px] font-bold uppercase text-slate-400 block">MongoDB Records</span>
          <div className="mt-1.5 text-lg font-black text-slate-900">
            {totalMongoDocs.toLocaleString()}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">Across {ALL_KEYS.length} searchable collections</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
          <span className="text-[11px] font-bold uppercase text-slate-400 block">Elasticsearch Indexed</span>
          <div className="mt-1.5 flex items-center justify-between">
            <span className="text-lg font-black text-blue-700">{totalEsDocs.toLocaleString()}</span>
            {health?.connected && (
              <Badge variant={totalEsDocs === totalMongoDocs ? 'success' : 'warning'}>
                {totalEsDocs === totalMongoDocs ? 'In Sync' : `${Math.abs(totalMongoDocs - totalEsDocs)} Delta`}
              </Badge>
            )}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">Auto-synced via Mongoose post hooks</p>
        </div>
      </div>

      {/* Offline setup guide */}
      {!loading && health && !health.connected && (
        <div className="mb-6 bg-amber-50 border border-amber-200 rounded-xl p-5 space-y-3">
          <div className="flex items-start gap-3">
            <i className="fa-solid fa-server text-amber-600 text-lg mt-0.5"></i>
            <div className="space-y-1.5 text-xs text-amber-950">
              <h3 className="font-bold text-sm">Elasticsearch Node Is Not Reachable</h3>
              <p className="text-amber-900">
                {health.error || 'Could not establish connection to Elasticsearch.'} Start the local
                Elasticsearch service or point{' '}
                <code className="px-1 py-0.5 bg-amber-100 rounded font-mono">ELASTICSEARCH_NODE</code> in{' '}
                <code className="px-1 py-0.5 bg-amber-100 rounded font-mono">.env.local</code> to your cluster, then
                click <strong>Reindex All</strong>.
              </p>
              <div className="bg-slate-900 text-slate-100 font-mono text-[11px] rounded-lg p-3 overflow-x-auto space-y-1">
                <div>npm run search:start</div>
                <div className="text-slate-400"># or if using Docker: docker compose -f docker-compose.elasticsearch.yml up -d</div>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Sync Table across all 10 indices */}
        <div className="xl:col-span-2 bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Index Synchronization Matrix (10 ERP Domains)</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Custom <code className="font-mono text-[11px]">erp_autocomplete_analyzer</code> (edge_ngram + asciifolding) &amp; fuzzy query support
              </p>
            </div>
            {!canManage && <Badge variant="neutral">Read-Only View</Badge>}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                  <th className="py-3 px-4">ERP Module / Index</th>
                  <th className="py-3 px-4 text-right">MongoDB</th>
                  <th className="py-3 px-4 text-right">Elasticsearch</th>
                  <th className="py-3 px-4">Sync State</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {ALL_KEYS.map((key) => {
                  const meta = INDEX_LABELS[key];
                  const esInfo = health?.indices?.[key];
                  const mongoCount = mongoCounts[key] ?? 0;
                  const esCount = esInfo?.docCount ?? 0;
                  const inSync = Boolean(health?.connected && esInfo?.exists && mongoCount === esCount);

                  return (
                    <tr key={key} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <span className="w-7 h-7 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                            <i className={`fa-solid ${meta.icon} text-xs`}></i>
                          </span>
                          <div>
                            <p className="font-bold text-slate-900">{meta.label}</p>
                            <p className="text-[11px] text-slate-400 font-mono">
                              {esInfo?.indexName || `somity_${key}`}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-700">
                        {mongoCount.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-blue-700">
                        {health?.connected ? esCount.toLocaleString() : '—'}
                      </td>
                      <td className="py-3 px-4">
                        {!health?.connected ? (
                          <Badge variant="danger">Offline</Badge>
                        ) : !esInfo?.exists ? (
                          <Badge variant="warning">Missing Index</Badge>
                        ) : inSync ? (
                          <Badge variant="success">Synced</Badge>
                        ) : (
                          <Badge variant="warning">Delta {mongoCount - esCount}</Badge>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {canManage ? (
                          <button
                            type="button"
                            onClick={() => handleReindex(key, false)}
                            disabled={Boolean(reindexingKey) || !health?.connected}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-blue-600 hover:text-white disabled:opacity-40 text-slate-700 rounded-md font-semibold text-[11px] transition-colors"
                          >
                            {reindexingKey === key ? 'Syncing...' : 'Reindex'}
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Interactive Query Tester */}
        <div className="bg-white rounded-xl border border-slate-200 card-shadow flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="font-bold text-slate-900 text-sm">Live Elasticsearch Query Tester</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Execute multi-index queries via <code className="font-mono text-[11px]">GET /api/search</code>
            </p>
          </div>

          <form onSubmit={handleTestQuery} className="p-4 space-y-3 border-b border-slate-100">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Query Text</label>
              <input
                type="text"
                value={testQuery}
                onChange={(e) => setTestQuery(e.target.value)}
                placeholder="Member name, ID, phone, LN-, VCH-..."
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex gap-2">
              <select
                value={testType}
                onChange={(e) => setTestType(e.target.value as 'all' | EsIndexKey)}
                className="flex-1 px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
              >
                <option value="all">All Indices</option>
                {ALL_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {INDEX_LABELS[k].label}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={testLoading || !testQuery.trim()}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-colors"
              >
                {testLoading ? 'Running...' : 'Run Query'}
              </button>
            </div>
          </form>

          <div className="p-4 flex-1 max-h-[440px] overflow-y-auto space-y-2.5">
            {testError ? (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700">
                {testError}
              </div>
            ) : testHits.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-8">
                Enter a prefix, full ID, mobile number, or fuzzy name to test live ES relevance scoring.
              </p>
            ) : (
              <>
                <div className="flex items-center justify-between text-[11px] text-slate-500 pb-1">
                  <span>{testHits.length} top matches returned</span>
                  <span className="font-mono font-semibold text-emerald-700">{testTookMs} ms</span>
                </div>
                {testHits.map((h) => (
                  <Link
                    key={`${h.indexKey}-${h.id}`}
                    href={h.href}
                    className="block p-3 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 transition-colors space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase text-blue-700">
                        {h.categoryLabel} • {h.code}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        score {h.score.toFixed(2)}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-900 truncate">{h.title}</p>
                    <p className="text-[11px] text-slate-500 truncate">{h.subtitle}</p>
                  </Link>
                ))}
              </>
            )}
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
