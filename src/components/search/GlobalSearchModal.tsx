'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { EsIndexKey } from '@/lib/elasticsearch';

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

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  initialQuery?: string;
}

const CATEGORY_TABS: Array<{ key: 'all' | EsIndexKey; label: string; icon: string }> = [
  { key: 'all', label: 'All Modules', icon: 'fa-layer-group' },
  { key: 'members', label: 'Members', icon: 'fa-users' },
  { key: 'deposit_accounts', label: 'Savings & Deposits', icon: 'fa-piggy-bank' },
  { key: 'loan_accounts', label: 'Loans', icon: 'fa-hand-holding-dollar' },
  { key: 'vouchers', label: 'Vouchers', icon: 'fa-receipt' },
  { key: 'withdrawal_requests', label: 'Withdrawals', icon: 'fa-money-bill-transfer' },
  { key: 'advance_collections', label: 'Advance', icon: 'fa-forward-fast' },
  { key: 'employees', label: 'Staff / HR', icon: 'fa-id-badge' },
  { key: 'approvals', label: 'Approvals', icon: 'fa-clipboard-check' },
  { key: 'account_heads', label: 'GL Accounts', icon: 'fa-scale-balanced' },
];

const CATEGORY_COLORS: Record<EsIndexKey, string> = {
  members: 'bg-blue-50 text-blue-700 border-blue-200',
  deposit_accounts: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  loan_accounts: 'bg-amber-50 text-amber-700 border-amber-200',
  vouchers: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  withdrawal_requests: 'bg-rose-50 text-rose-700 border-rose-200',
  collections: 'bg-teal-50 text-teal-700 border-teal-200',
  advance_collections: 'bg-purple-50 text-purple-700 border-purple-200',
  employees: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  approvals: 'bg-orange-50 text-orange-700 border-orange-200',
  account_heads: 'bg-slate-100 text-slate-700 border-slate-300',
};

const QUICK_EXAMPLES = [
  { label: 'Member Prefix', q: 'MEM-' },
  { label: 'Savings Acc', q: 'DEP-' },
  { label: 'Loan Acc', q: 'LN-' },
  { label: 'Cash Head', q: 'Cash' },
];

function renderHighlightedSnippet(raw: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /<mark(?:\s+[^>]*)?>([\s\S]*?)<\/mark>/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      parts.push(raw.slice(lastIndex, match.index));
    }
    parts.push(
      <mark key={key++} className="bg-amber-200/90 text-slate-900 px-0.5 rounded font-semibold">
        {match[1]}
      </mark>
    );
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < raw.length) {
    parts.push(raw.slice(lastIndex));
  }
  return parts;
}

export function GlobalSearchModal({ open, onClose, initialQuery = '' }: GlobalSearchModalProps) {
  const router = useRouter();
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const abortRef = useRef<AbortController | null>(null);

  const [query, setQuery] = useState(initialQuery);
  const [selectedType, setSelectedType] = useState<'all' | EsIndexKey>('all');
  const [results, setResults] = useState<GlobalSearchHit[]>([]);
  const [byCategory, setByCategory] = useState<Record<string, number>>({});
  const [tookMs, setTookMs] = useState<number>(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [esUnavailableNode, setEsUnavailableNode] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      if (initialQuery) setQuery(initialQuery);
      setActiveIndex(0);
      const t = setTimeout(() => inputRef.current?.focus(), 20);
      return () => clearTimeout(t);
    }
  }, [open, initialQuery]);

  const executeSearch = useCallback(async (q: string, cat: 'all' | EsIndexKey) => {
    const trimmed = q.trim();
    if (abortRef.current) {
      abortRef.current.abort();
    }

    if (!trimmed) {
      setResults([]);
      setByCategory({});
      setTookMs(0);
      setErrorMsg(null);
      setEsUnavailableNode(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setErrorMsg(null);
    setEsUnavailableNode(null);

    try {
      const params = new URLSearchParams({ q: trimmed, limit: cat === 'all' ? '5' : '15' });
      if (cat !== 'all') params.set('types', cat);

      const res = await fetch(`/api/search?${params.toString()}`, {
        signal: controller.signal,
        cache: 'no-store',
      });
      const data = await res.json();

      if (!res.ok) {
        if (data?.code === 'ELASTICSEARCH_UNAVAILABLE') {
          setEsUnavailableNode(data.node || 'http://localhost:9200');
        }
        setErrorMsg(data.error || 'Elasticsearch search failed');
        setResults([]);
        setByCategory({});
        return;
      }

      setResults(Array.isArray(data.results) ? data.results : []);
      setByCategory(data.byCategory || {});
      setTookMs(Number(data.tookMs) || 0);
      setActiveIndex(0);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setErrorMsg('Failed to reach search endpoint');
      setResults([]);
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      executeSearch(query, selectedType);
    }, 180);
    return () => clearTimeout(timer);
  }, [open, query, selectedType, executeSearch]);

  const navigateTo = useCallback(
    (href: string) => {
      onClose();
      router.push(href);
    },
    [onClose, router]
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown' && results.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) => {
          const next = (prev + 1) % results.length;
          itemRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'ArrowUp' && results.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) => {
          const next = (prev - 1 + results.length) % results.length;
          itemRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'Enter' && results[activeIndex]) {
        e.preventDefault();
        navigateTo(results[activeIndex].href);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, results, activeIndex, onClose, navigateTo]);

  const totalHits = useMemo(
    () => Object.values(byCategory).reduce((s, n) => s + n, 0),
    [byCategory]
  );

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/55 backdrop-blur-[2px] p-3 sm:pt-16 overflow-y-auto print:hidden"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <h2 id={titleId} className="sr-only">
          Global Cooperative ERP Elasticsearch Search
        </h2>

        {/* Search Input Header */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 bg-slate-50/70">
          <i className="fa-solid fa-magnifying-glass text-blue-600 text-sm shrink-0"></i>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search members, NID, phone, savings, loans, vouchers, staff..."
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            autoComplete="off"
          />
          {loading && (
            <span className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin shrink-0" />
          )}
          {query && !loading && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="text-xs text-slate-400 hover:text-slate-700 px-1.5 py-0.5 rounded"
              title="Clear search"
            >
              <i className="fa-solid fa-xmark"></i>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="hidden sm:inline-flex items-center px-2 py-0.5 rounded border border-slate-200 bg-white text-[11px] font-medium text-slate-500 hover:text-slate-700"
          >
            ESC
          </button>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 px-4 py-2 border-b border-slate-100 overflow-x-auto bg-white">
          {CATEGORY_TABS.map((tab) => {
            const active = selectedType === tab.key;
            const count = tab.key === 'all' ? totalHits : byCategory[tab.label];
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setSelectedType(tab.key)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <i className={`fa-solid ${tab.icon} text-[10px]`}></i>
                <span>{tab.label}</span>
                {query.trim() && typeof count === 'number' && count > 0 && (
                  <span
                    className={`px-1 rounded text-[10px] ${
                      active ? 'bg-blue-500 text-white' : 'bg-white text-slate-700'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100">
          {errorMsg ? (
            <div className="p-6 text-center space-y-3">
              <div className="w-11 h-11 rounded-full bg-rose-50 text-rose-600 mx-auto flex items-center justify-center">
                <i className="fa-solid fa-triangle-exclamation text-lg"></i>
              </div>
              <div>
                <p className="text-sm font-bold text-slate-900">
                  {esUnavailableNode ? 'Elasticsearch Cluster Unreachable' : 'Search Error'}
                </p>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">{errorMsg}</p>
                {esUnavailableNode && (
                  <p className="text-[11px] text-slate-400 mt-1 font-mono">
                    Configured node: {esUnavailableNode}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => navigateTo('/settings/search')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors"
              >
                <i className="fa-solid fa-database"></i>
                Open Elasticsearch Admin &amp; Reindex
              </button>
            </div>
          ) : !query.trim() ? (
            <div className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                  <i className="fa-solid fa-bolt text-amber-500"></i>
                  Powered by @elastic/elasticsearch (prefix autocomplete + fuzzy typo matching)
                </span>
                <button
                  type="button"
                  onClick={() => navigateTo('/settings/search')}
                  className="text-blue-600 hover:text-blue-700 font-semibold"
                >
                  Cluster Health &amp; Sync &rarr;
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-slate-400 font-medium">Try quick search:</span>
                {QUICK_EXAMPLES.map((ex) => (
                  <button
                    key={ex.q}
                    type="button"
                    onClick={() => setQuery(ex.q)}
                    className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 text-xs text-slate-700 transition-colors"
                  >
                    <span className="font-semibold">{ex.label}:</span>{' '}
                    <span className="font-mono text-blue-700">{ex.q}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : results.length === 0 && !loading ? (
            <div className="p-8 text-center space-y-2">
              <i className="fa-solid fa-magnifying-glass text-slate-300 text-2xl"></i>
              <p className="text-sm font-semibold text-slate-700">
                No matching records found for &ldquo;{query}&rdquo;
              </p>
              <p className="text-xs text-slate-500">
                If records were recently imported directly into MongoDB, run a reindex from Search Settings.
              </p>
            </div>
          ) : (
            results.map((hit, idx) => {
              const isSelected = idx === activeIndex;
              const badgeCls =
                CATEGORY_COLORS[hit.indexKey] || 'bg-slate-100 text-slate-700 border-slate-200';
              return (
                <button
                  key={`${hit.indexKey}-${hit.id}`}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => navigateTo(hit.href)}
                  className={`w-full text-left px-4 py-3 flex items-start justify-between gap-3 transition-colors ${
                    isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wide ${badgeCls}`}
                      >
                        {hit.categoryLabel}
                      </span>
                      <span className="font-mono text-[11px] font-bold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">
                        {hit.code}
                      </span>
                      <span className="text-sm font-semibold text-slate-900 truncate">
                        {hit.title}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 truncate">{hit.subtitle}</p>
                    {hit.highlight && (
                      <p className="text-[11px] text-slate-600 truncate">
                        Match: {renderHighlightedSnippet(hit.highlight)}
                      </p>
                    )}
                  </div>

                  <div className="text-right shrink-0 space-y-1">
                    {hit.amountLabel && (
                      <p className="text-xs font-bold text-slate-800 whitespace-nowrap">
                        {hit.amountLabel}
                      </p>
                    )}
                    <div className="flex items-center justify-end gap-1.5">
                      {hit.branch && (
                        <span className="text-[10px] text-slate-400 hidden sm:inline">
                          {hit.branch}
                        </span>
                      )}
                      {hit.status && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium capitalize">
                          {hit.status.replace(/_/g, ' ')}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline">
              <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded text-[10px]">&uarr;</kbd>{' '}
              <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded text-[10px]">&darr;</kbd>{' '}
              to navigate
            </span>
            <span className="hidden sm:inline">
              <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded text-[10px]">Enter</kbd>{' '}
              to open
            </span>
            <span>
              Engine: <strong className="text-slate-700">Elasticsearch</strong>
              {query.trim() && !errorMsg ? ` (${tookMs}ms)` : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigateTo('/settings/search')}
            className="text-blue-600 hover:underline font-medium"
          >
            Index Admin
          </button>
        </div>
      </div>
    </div>
  );
}
