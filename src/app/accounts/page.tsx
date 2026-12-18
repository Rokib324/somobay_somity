'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { Modal } from '@/components/ui/Modal';

interface AccountHeadRow {
  _id: string;
  code: string;
  name: string;
  group: string;
  type: string;
  balance: number;
  status: string;
}

interface VoucherRow {
  _id: string;
  voucherNo: string;
  date: string;
  type: string;
  narration: string;
  totalDebit: number;
  status: string;
  sourceModule?: string;
  preparedBy: string;
  branch: string;
  isReversal?: boolean;
}

interface PeriodRow {
  _id: string;
  periodKey: string;
  status: 'open' | 'closed' | 'locked';
  netSurplus: number;
  closedBy?: string;
}

interface DashboardKpis {
  totalCashBalance: number;
  totalBankBalance: number;
  monthlyIncome: number;
  monthlyExpenses: number;
  glTotalIncome: number;
  glTotalExpenses: number;
  netSurplusPeriod: number;
  totalMemberSavings: number;
  activeSavingsCount: number;
  totalLoanDisbursement: number;
  periodLoanDisbursement: number;
  periodLoanCollection: number;
  periodLoanPrincipalCollected: number;
  periodLoanInterestCollected: number;
  totalLoanPaidAllTime: number;
  outstandingLoanAmount: number;
  activeLoansCount: number;
  shareCapitalBalance: number;
  pendingVouchersCount: number;
  unusualTransactionsCount: number;
}

export default function AccountsDashboardPage() {
  const now = new Date();
  const defaultFrom = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const defaultTo = now.toISOString().slice(0, 10);

  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);
  const [branch, setBranch] = useState('All');
  const [branches, setBranches] = useState<string[]>(['Head Office (Dhaka)', 'Main Branch']);
  const [kpis, setKpis] = useState<DashboardKpis | null>(null);
  const [accounts, setAccounts] = useState<AccountHeadRow[]>([]);
  const [recentVouchers, setRecentVouchers] = useState<VoucherRow[]>([]);
  const [unusualVouchers, setUnusualVouchers] = useState<VoucherRow[]>([]);
  const [lockedPeriods, setLockedPeriods] = useState<PeriodRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Modal state for creating GL Head
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newGroup, setNewGroup] = useState('Expense');
  const [newType, setNewType] = useState('detail');
  const [newParentCode, setNewParentCode] = useState('');
  const [savingHead, setSavingHead] = useState(false);
  const [modalError, setModalError] = useState('');

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ from, to, branch }).toString();
      const res = await fetch(`/api/accounts/dashboard?${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load financial dashboard');
      setKpis(data.kpis);
      setAccounts(data.accounts || []);
      setRecentVouchers(data.recentVouchers || []);
      setUnusualVouchers(data.unusualVouchers || []);
      setLockedPeriods(data.lockedPeriods || []);
      if (Array.isArray(data.branches) && data.branches.length > 0) {
        setBranches(data.branches);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [from, to, branch]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const handleCreateHead = async () => {
    setModalError('');
    setSavingHead(true);
    try {
      const res = await fetch('/api/accounts/chart-of-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: newCode,
          name: newName,
          group: newGroup,
          type: newType,
          parentCode: newParentCode || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save Account Head');
      setIsModalOpen(false);
      setNewCode('');
      setNewName('');
      setNewParentCode('');
      await fetchDashboard();
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : 'Failed to create Account Head');
    } finally {
      setSavingHead(false);
    }
  };

  const statusBadge = (status: string) => {
    const map: Record<string, string> = {
      posted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      pending_approval: 'bg-amber-50 text-amber-700 border-amber-200',
      reversed: 'bg-rose-50 text-rose-700 border-rose-200',
      rejected: 'bg-slate-100 text-slate-600 border-slate-200',
    };
    return map[status] || 'bg-slate-50 text-slate-600 border-slate-200';
  };

  return (
    <AppLayout>
      <PageHeader
        title="Accounts Management & General Ledger Hub"
        subtitle="Integrated double-entry accounting connected to Savings, Loans, Advance Collection, Withdrawals, and HR Payroll."
        breadcrumbs={[{ label: 'Accounts' }]}
        action={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/accounts/payment"
              className="px-3 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5"
            >
              <i className="fa-solid fa-file-invoice-dollar" /> Voucher & Expense
            </Link>
            <button
              onClick={() => setIsModalOpen(true)}
              className="px-3 py-2 bg-[#0088db] hover:bg-[#0077c2] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5"
            >
              <i className="fa-solid fa-plus" /> New Account Head
            </button>
          </div>
        }
      />

      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-6 card-shadow flex flex-wrap gap-3 items-end justify-between">
        <div className="flex flex-wrap gap-3 items-end">
          <div>
            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">From Date</label>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">To Date</label>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Branch</label>
            <select
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
            >
              <option value="All">All Branches (Consolidated)</option>
              {branches.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
          <button
            onClick={fetchDashboard}
            className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg"
          >
            Apply Period
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {kpis && kpis.pendingVouchersCount > 0 && (
            <Link
              href="/accounts/payment?status=pending_approval"
              className="px-3 py-1.5 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg text-xs font-bold flex items-center gap-1.5"
            >
              <i className="fa-solid fa-clock" /> {kpis.pendingVouchersCount} Voucher(s) Awaiting Approval
            </Link>
          )}
          <Link
            href="/accounts/periods"
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5"
          >
            <i className="fa-solid fa-lock" /> Period Closing & Audit
          </Link>
        </div>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
          {error}
        </div>
      )}

      {/* Primary KPI Grid (§11.1) */}
      {loading || !kpis ? (
        <div className="flex items-center justify-center h-48">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold uppercase text-slate-500">Total Cash Balance</p>
                <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center text-xs">
                  <i className="fa-solid fa-money-bill-wave" />
                </span>
              </div>
              <p className="text-2xl font-black text-slate-900 mt-2">
                ৳ {kpis.totalCashBalance.toLocaleString()}
              </p>
              <Link href="/accounts/cash" className="text-[11px] text-blue-600 font-semibold mt-1 inline-block hover:underline">
                Open Cash Book & Daily Closing →
              </Link>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold uppercase text-slate-500">Total Bank Balance</p>
                <span className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center text-xs">
                  <i className="fa-solid fa-building-columns" />
                </span>
              </div>
              <p className="text-2xl font-black text-slate-900 mt-2">
                ৳ {kpis.totalBankBalance.toLocaleString()}
              </p>
              <Link href="/accounts/bank" className="text-[11px] text-blue-600 font-semibold mt-1 inline-block hover:underline">
                Bank Transfers & Reconciliation →
              </Link>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold uppercase text-slate-500">Period Income</p>
                <span className="w-8 h-8 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center text-xs">
                  <i className="fa-solid fa-arrow-trend-up" />
                </span>
              </div>
              <p className="text-2xl font-black text-emerald-700 mt-2">
                ৳ {kpis.monthlyIncome.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Cumulative GL Income: ৳ {kpis.glTotalIncome.toLocaleString()}
              </p>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold uppercase text-slate-500">Period Expenses</p>
                <span className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center text-xs">
                  <i className="fa-solid fa-arrow-trend-down" />
                </span>
              </div>
              <p className="text-2xl font-black text-rose-600 mt-2">
                ৳ {kpis.monthlyExpenses.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Net Surplus (Period):{' '}
                <span className={kpis.netSurplusPeriod >= 0 ? 'text-emerald-700 font-bold' : 'text-rose-700 font-bold'}>
                  ৳ {kpis.netSurplusPeriod.toLocaleString()}
                </span>
              </p>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
              <p className="text-[11px] font-bold uppercase text-slate-500">Total Member Savings</p>
              <p className="text-xl font-black text-slate-900 mt-1">
                ৳ {kpis.totalMemberSavings.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                {kpis.activeSavingsCount} Active Deposit Accounts • Share Capital: ৳ {kpis.shareCapitalBalance.toLocaleString()}
              </p>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
              <p className="text-[11px] font-bold uppercase text-slate-500">Loan Disbursement</p>
              <p className="text-xl font-black text-indigo-700 mt-1">
                ৳ {kpis.totalLoanDisbursement.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                In Selected Period: ৳ {kpis.periodLoanDisbursement.toLocaleString()}
              </p>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
              <p className="text-[11px] font-bold uppercase text-slate-500">Loan Collection (Period)</p>
              <p className="text-xl font-black text-emerald-700 mt-1">
                ৳ {kpis.periodLoanCollection.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Principal: ৳ {kpis.periodLoanPrincipalCollected.toLocaleString()} | Int: ৳{' '}
                {kpis.periodLoanInterestCollected.toLocaleString()}
              </p>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
              <p className="text-[11px] font-bold uppercase text-slate-500">Outstanding Loan Balance</p>
              <p className="text-xl font-black text-amber-700 mt-1">
                ৳ {kpis.outstandingLoanAmount.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                {kpis.activeLoansCount} Active Loan Portfolio Accounts
              </p>
            </div>
          </div>

          {/* Unusual Transaction Monitoring Alert (§11.10) */}
          {unusualVouchers.length > 0 && (
            <div className="mb-6 bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <i className="fa-solid fa-triangle-exclamation" />
                </span>
                <div>
                  <h4 className="text-xs font-bold text-amber-900">
                    Unusual Transaction & Reversal Monitor ({unusualVouchers.length} Flagged Entries)
                  </h4>
                  <p className="text-[11px] text-amber-700 mt-0.5">
                    Includes high-value vouchers (≥ ৳100,000) or non-destructive counter reversals requiring audit review.
                  </p>
                </div>
              </div>
              <Link
                href="/accounts/periods"
                className="px-3 py-1.5 bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold rounded-lg"
              >
                Inspect Audit Report
              </Link>
            </div>
          )}

          {/* Quick Module Links */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
            {[
              { label: 'Cash Management', sub: 'Opening / Daily Closing', href: '/accounts/cash', icon: 'fa-solid fa-coins', color: 'text-emerald-600' },
              { label: 'Bank Management', sub: 'Deposit / Reconciliation', href: '/accounts/bank', icon: 'fa-solid fa-building-columns', color: 'text-blue-600' },
              { label: 'Vouchers & Expense', sub: 'Maker-Checker & Reversals', href: '/accounts/payment', icon: 'fa-solid fa-receipt', color: 'text-indigo-600' },
              { label: 'General Ledger', sub: 'Live Account Ledgers', href: '/accounts/general-ledger', icon: 'fa-solid fa-book', color: 'text-purple-600' },
              { label: 'Trial Balance & P&L', sub: 'Financial Statements', href: '/accounts/trial-balance', icon: 'fa-solid fa-scale-balanced', color: 'text-teal-600' },
              { label: 'Reports & Period Lock', sub: 'Closing & Audit Logs', href: '/accounts/periods', icon: 'fa-solid fa-shield-halved', color: 'text-amber-600' },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="bg-white rounded-xl border border-slate-200 p-3.5 hover:border-blue-400 hover:shadow-md transition-all"
              >
                <i className={`${item.icon} ${item.color} text-base`} />
                <p className="text-xs font-bold text-slate-800 mt-2">{item.label}</p>
                <p className="text-[10px] text-slate-500 mt-0.5">{item.sub}</p>
              </Link>
            ))}
          </div>

          {/* Two-Column Detail: Recent Vouchers & Period Lock + Core Chart Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
              <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-slate-800 text-sm">Recent Accounting Vouchers</h3>
                  <p className="text-[11px] text-slate-500">Live automated & manual double-entry postings</p>
                </div>
                <Link href="/accounts/payment" className="text-xs font-bold text-blue-600 hover:underline">
                  View All Vouchers →
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100/70 border-b border-slate-200 text-slate-600 uppercase text-[10px] tracking-wider font-bold">
                    <tr>
                      <th className="py-2.5 px-3">Voucher No</th>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Type / Source</th>
                      <th className="py-2.5 px-3">Particulars</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recentVouchers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-slate-400">
                          No vouchers recorded yet for the selected criteria.
                        </td>
                      </tr>
                    ) : (
                      recentVouchers.map((v) => (
                        <tr key={v._id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 font-bold text-blue-700">{v.voucherNo}</td>
                          <td className="py-2.5 px-3 text-slate-500">
                            {new Date(v.date).toLocaleDateString()}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="capitalize font-semibold text-slate-700">{v.type}</span>
                            {v.sourceModule && (
                              <span className="block text-[10px] text-slate-400">{v.sourceModule}</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 max-w-xs truncate" title={v.narration}>
                            {v.narration}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                            ৳ {(v.totalDebit || 0).toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${statusBadge(v.status)}`}>
                              {v.status.replace('_', ' ')}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-6">
              <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
                <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
                  <h3 className="font-bold text-slate-800 text-sm">GL Key Account Balances</h3>
                  <Link href="/accounts/chart-of-accounts" className="text-xs font-bold text-blue-600 hover:underline">
                    Full CoA
                  </Link>
                </div>
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {accounts
                    .filter((a) => a.type === 'detail')
                    .slice(0, 12)
                    .map((acc) => (
                      <div key={acc.code} className="px-4 py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-mono font-bold text-blue-700 mr-1.5">{acc.code}</span>
                          <span className="text-slate-700 font-medium">{acc.name}</span>
                        </div>
                        <span className="font-bold text-slate-900">৳ {(acc.balance || 0).toLocaleString()}</span>
                      </div>
                    ))}
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 card-shadow p-4">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-bold text-slate-800 text-sm">Accounting Period Locks</h3>
                  <Link href="/accounts/periods" className="text-xs font-bold text-blue-600 hover:underline">
                    Manage
                  </Link>
                </div>
                {lockedPeriods.length === 0 ? (
                  <p className="text-xs text-slate-400 py-2">All accounting periods currently open.</p>
                ) : (
                  <div className="space-y-2">
                    {lockedPeriods.slice(0, 5).map((p) => (
                      <div key={p._id} className="flex items-center justify-between text-xs bg-slate-50 px-3 py-2 rounded-lg">
                        <span className="font-bold text-slate-700">{p.periodKey}</span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            p.status === 'locked'
                              ? 'bg-rose-100 text-rose-700'
                              : p.status === 'closed'
                              ? 'bg-amber-100 text-amber-700'
                              : 'bg-emerald-100 text-emerald-700'
                          }`}
                        >
                          {p.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Live New Account Head Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Add New Account Head"
        footer={
          <>
            <button
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 border border-slate-200 text-slate-600 rounded-lg text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              disabled={savingHead}
              onClick={handleCreateHead}
              className="px-4 py-2 bg-[#0088db] hover:bg-[#0077c2] text-white rounded-lg text-xs font-semibold disabled:opacity-50"
            >
              {savingHead ? 'Saving...' : 'Save Account Head'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {modalError && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg font-medium">
              {modalError}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Account Code *</label>
              <input
                type="text"
                placeholder="e.g., 5700"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Parent Code</label>
              <input
                type="text"
                placeholder="e.g., 5000"
                value={newParentCode}
                onChange={(e) => setNewParentCode(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Account Name *</label>
            <input
              type="text"
              placeholder="e.g., Office Maintenance & Repairs"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Group</label>
              <select
                value={newGroup}
                onChange={(e) => setNewGroup(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              >
                <option value="Asset">Asset</option>
                <option value="Liability">Liability</option>
                <option value="Equity">Equity</option>
                <option value="Income">Income</option>
                <option value="Expense">Expense</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Account Type</label>
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              >
                <option value="detail">Detail (Postable Ledger)</option>
                <option value="control">Control (Header Group)</option>
              </select>
            </div>
          </div>
        </div>
      </Modal>
    </AppLayout>
  );
}
