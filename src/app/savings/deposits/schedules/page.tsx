'use client';

import React, { useState, useEffect } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { SavingsScheduleViewer } from '@/components/savings/SavingsScheduleViewer';
import { extractMemberInfo } from '@/lib/loan-calculator';
import type { DepositAccount } from '@/types';
import Link from 'next/link';

export default function MemberSavingsSchedulesPage() {
  const [accounts, setAccounts] = useState<DepositAccount[]>([]);
  const [searchText, setSearchText] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);

  const [hasLoaded, setHasLoaded] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ limit: '100' });
      if (searchText.trim()) params.set('search', searchText.trim());
      setLoading(true);
      fetch(`/api/savings/deposits?${params.toString()}`, { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => {
          const list: DepositAccount[] = d.deposits || [];
          setAccounts(list);
          setSelectedId((prev) =>
            list.some((a) => String(a._id || a.id) === prev)
              ? prev
              : list[0]
              ? String(list[0]._id || list[0].id)
              : ''
          );
        })
        .catch(() => {})
        .finally(() => {
          setLoading(false);
          setHasLoaded(true);
        });
    }, 220);
    return () => clearTimeout(timer);
  }, [searchText]);

  const selectedAccount =
    accounts.find((a) => String(a._id || a.id) === selectedId) || accounts[0] || null;

  return (
    <AppLayout>
      <PageHeader
        title="Member Savings Schedules"
        subtitle="Inspect duplicate-free savings installment schedules with 6 to 84 interval views or view all records together."
        breadcrumbs={[
          { label: 'Savings', href: '/savings/deposits' },
          { label: 'Savings Schedules' },
        ]}
        action={
          <div className="flex gap-2">
            <Link
              href="/savings/deposits"
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg"
            >
              Deposit Accounts
            </Link>
            <Link
              href="/savings/create"
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg shadow-xs"
            >
              + New Savings Account
            </Link>
          </div>
        }
      />

      {!hasLoaded && loading ? (
        <div className="flex items-center justify-center h-64">
          <div className="w-8 h-8 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Account Filter & Selector */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 card-shadow grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                Search by Member Name, Member ID, Saving ID, or Type (Elasticsearch)
              </label>
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search DEP-..., AC-..., member name, Savings / DFS / SDPS..."
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-400"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                Select Member Savings Account ({accounts.length})
              </label>
              <select
                value={selectedAccount ? String(selectedAccount._id || selectedAccount.id) : ''}
                onChange={(e) => setSelectedId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-400"
              >
                {accounts.map((acc) => {
                  const idVal = String(acc._id || acc.id);
                  const m = extractMemberInfo(acc.memberId, { name: acc.memberName });
                  return (
                    <option key={idVal} value={idVal}>
                      {acc.accountNo} — {m.name || acc.memberName} ({m.accountNo || acc.type}) • ৳{' '}
                      {acc.balance.toLocaleString()}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {!selectedAccount && !loading && (
            <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-slate-400 text-xs">
              No matching savings accounts found. Try clearing or adjusting your search query.
            </div>
          )}

          {selectedAccount && (
            <>
              {/* Account Snapshot Strip */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="flex flex-wrap gap-6">
                  <div>
                    <span className="text-slate-400 block text-[10px]">Account Holder</span>
                    <span className="font-bold text-slate-900">
                      {extractMemberInfo(selectedAccount.memberId, { name: selectedAccount.memberName }).name}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Saving ID / Type</span>
                    <span className="font-mono font-bold text-blue-700">{selectedAccount.accountNo}</span>{' '}
                    <span className="text-slate-600 font-semibold">({selectedAccount.type})</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Current Balance</span>
                    <span className="font-black text-emerald-700 font-mono">
                      ৳ {selectedAccount.balance.toLocaleString()}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Installment / Profit</span>
                    <span className="font-bold text-slate-800">
                      ৳ {selectedAccount.amount.toLocaleString()} ({selectedAccount.installmentFrequency || 'Monthly'}) •{' '}
                      {selectedAccount.interestRate}%
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Badge variant={selectedAccount.status === 'active' ? 'success' : 'neutral'}>
                    {selectedAccount.status.toUpperCase()}
                  </Badge>
                  <Link
                    href={`/savings/deposits/${selectedAccount._id || selectedAccount.id}`}
                    className="font-bold text-blue-600 hover:underline"
                  >
                    Account Details →
                  </Link>
                </div>
              </div>

              <SavingsScheduleViewer account={selectedAccount} />
            </>
          )}
        </div>
      )}
    </AppLayout>
  );
}
