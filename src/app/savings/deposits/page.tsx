'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { DataTable } from '@/components/ui/DataTable';
import { Badge } from '@/components/ui/Badge';
import { extractMemberInfo } from '@/lib/loan-calculator';
import type { PopulatedMemberRef } from '@/types';
import Link from 'next/link';

interface DepositAccount {
  _id: string;
  accountNo: string;
  memberId?: string | PopulatedMemberRef;
  memberName: string;
  type: string;
  amount: number;
  interestRate: number;
  balance: number;
  status: 'active' | 'matured' | 'closed';
  openingDate: string;
  branch: string;
}

export default function DepositsPage() {
  const [deposits, setDeposits] = useState<DepositAccount[]>([]);
  const [totalBalance, setTotalBalance] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [createdBanner, setCreatedBanner] = useState('');

  const fetchDeposits = useCallback(
    async (q = search) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ search: q, limit: '50' });
        const res = await fetch(`/api/savings/deposits?${params}`, { cache: 'no-store' });
        const data = await res.json();
        setDeposits(data.deposits ?? []);
        setTotalBalance(data.totalBalance ?? 0);
      } finally {
        setLoading(false);
      }
    },
    [search]
  );

  useEffect(() => {
    fetchDeposits('');
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const createdCode = sp.get('created');
      if (createdCode) {
        setCreatedBanner(createdCode);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const typeColors: Record<string, string> = {
    'Savings': 'success',
    'DFS': 'info',
    'SDPS': 'purple',
    'Daily Savings': 'info',
    'Monthly DPS': 'success',
    'Fixed Deposit (FDR)': 'warning',
    'Share Capital': 'purple',
  };

  return (
    <AppLayout>
      <PageHeader
        title="Savings Deposit Accounts"
        subtitle="Manage all member savings accounts (Savings, DFS, SDPS, Daily, DPS, FDR, Share Capital)."
        breadcrumbs={[{ label: 'Savings', href: '/savings/deposits' }, { label: 'Deposits' }]}
        action={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/savings/deposits/schedules"
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5"
            >
              <i className="fa-solid fa-calendar-days text-emerald-600"></i>
              Savings Schedules
            </Link>
            <Link
              href="/savings/create"
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-sm transition-colors flex items-center gap-1.5"
            >
              <i className="fa-solid fa-plus"></i>
              Open New Account
            </Link>
          </div>
        }
      />

      {createdBanner && (
        <div className="mb-5 p-4 bg-emerald-50 border border-emerald-300 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-900">
          <div className="flex items-center gap-2.5 font-bold">
            <i className="fa-solid fa-circle-check text-emerald-600 text-base"></i>
            <span>
              Savings Account <span className="font-mono underline">{createdBanner}</span> created and activated successfully!
            </span>
          </div>
          <button
            type="button"
            onClick={() => setCreatedBanner('')}
            className="text-emerald-700 hover:text-emerald-950 font-bold"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Summary Banner */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-4">
          <p className="text-xs text-emerald-600 font-semibold">Total Active Balance</p>
          <p className="text-xl font-black text-emerald-700 mt-1">৳ {totalBalance.toLocaleString()}</p>
        </div>
        <div className="bg-blue-50 border border-blue-100 rounded-xl p-4">
          <p className="text-xs text-blue-600 font-semibold">Displayed Accounts</p>
          <p className="text-xl font-black text-blue-700 mt-1">{deposits.length}</p>
        </div>
        <div className="bg-amber-50 border border-amber-100 rounded-xl p-4">
          <p className="text-xs text-amber-600 font-semibold">Active Accounts</p>
          <p className="text-xl font-black text-amber-700 mt-1">
            {deposits.filter((d) => d.status === 'active').length}
          </p>
        </div>
      </div>

      <DataTable
        searchPlaceholder="Search by Saving ID, Member Name, or Scheme Type..."
        onSearch={(q) => {
          setSearch(q);
          fetchDeposits(q);
        }}
        isLoading={loading}
        columns={[
          {
            header: 'Saving ID',
            accessor: (item: DepositAccount) => (
              <Link href={`/savings/deposits/${item._id}`} className="font-mono font-bold text-blue-600 hover:underline">
                {item.accountNo}
              </Link>
            ),
          },
          {
            header: 'Account Holder',
            accessor: (item: DepositAccount) => {
              const m = extractMemberInfo(item.memberId, { name: item.memberName });
              return (
                <div>
                  {m.id ? (
                    <Link href={`/members/${m.id}`} className="font-semibold text-slate-900 hover:text-blue-600 block">
                      {m.name || item.memberName}
                    </Link>
                  ) : (
                    <span className="font-semibold text-slate-900 block">{item.memberName}</span>
                  )}
                  {m.accountNo && <span className="text-[10px] font-mono text-slate-400">Member ID: {m.accountNo}</span>}
                </div>
              );
            },
          },
          {
            header: 'Type',
            accessor: (item: DepositAccount) => (
              <Badge variant={(typeColors[item.type] || 'info') as 'info' | 'success' | 'warning' | 'danger' | 'purple'}>
                {item.type}
              </Badge>
            ),
          },
          {
            header: 'Installment',
            accessor: (item: DepositAccount) => `৳ ${item.amount.toLocaleString()}`,
            className: 'font-medium',
          },
          {
            header: 'Profit Rate',
            accessor: (item: DepositAccount) => `${item.interestRate}%`,
            className: 'text-emerald-600 font-semibold',
          },
          {
            header: 'Balance (BDT)',
            accessor: (item: DepositAccount) => `৳ ${item.balance.toLocaleString()}`,
            className: 'font-bold text-emerald-700',
          },
          { header: 'Branch', accessor: 'branch', className: 'text-slate-500' },
          {
            header: 'Status',
            accessor: (item: DepositAccount) => (
              <Badge variant={item.status === 'active' ? 'success' : 'warning'}>{item.status}</Badge>
            ),
          },
        ]}
        data={deposits}
        actions={(item: DepositAccount) => (
          <Link
            href={`/savings/deposits/${item._id}`}
            className="px-3 py-1 bg-slate-100 hover:bg-emerald-50 text-emerald-700 font-bold text-xs rounded-lg transition-colors inline-block whitespace-nowrap"
          >
            View &amp; Schedule
          </Link>
        )}
      />
    </AppLayout>
  );
}
