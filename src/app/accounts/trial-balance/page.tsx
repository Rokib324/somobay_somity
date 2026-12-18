'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { downloadCsv } from '@/lib/export-csv';

interface TrialRow {
  code: string;
  name: string;
  group: string;
  periodDebit: number;
  periodCredit: number;
  debit: number;
  credit: number;
}

export default function TrialBalancePage() {
  const now = new Date();
  const [from, setFrom] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`);
  const [to, setTo] = useState(now.toISOString().slice(0, 10));
  const [branch, setBranch] = useState('All');

  const [rows, setRows] = useState<TrialRow[]>([]);
  const [totalDebit, setTotalDebit] = useState(0);
  const [totalCredit, setTotalCredit] = useState(0);
  const [totalPeriodDebit, setTotalPeriodDebit] = useState(0);
  const [totalPeriodCredit, setTotalPeriodCredit] = useState(0);
  const [difference, setDifference] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchTrialBalance = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ type: 'trial-balance', from, to, branch }).toString();
      const res = await fetch(`/api/accounts/reports?${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load Trial Balance');
      setRows(data.rows || []);
      setTotalDebit(data.totalDebit || 0);
      setTotalCredit(data.totalCredit || 0);
      setTotalPeriodDebit(data.totalPeriodDebit || 0);
      setTotalPeriodCredit(data.totalPeriodCredit || 0);
      setDifference(data.difference || 0);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load Trial Balance');
    } finally {
      setLoading(false);
    }
  }, [from, to, branch]);

  useEffect(() => {
    fetchTrialBalance();
  }, [fetchTrialBalance]);

  const handleExport = () => {
    downloadCsv(
      `trial-balance-${to}.csv`,
      ['GL Code', 'Account Name', 'Group', 'Period Debit', 'Period Credit', 'Ending Debit', 'Ending Credit'],
      rows.map((r) => [r.code, r.name, r.group, r.periodDebit, r.periodCredit, r.debit, r.credit])
    );
  };

  return (
    <AppLayout>
      <PageHeader
        title="Trial Balance"
        subtitle="Live double-entry summary proving aggregate debit and credit ledger equality across all GL heads."
        breadcrumbs={[{ label: 'Accounts', href: '/accounts' }, { label: 'Trial Balance' }]}
        action={
          <div className="flex gap-2 print:hidden">
            <button
              onClick={handleExport}
              className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold"
            >
              <i className="fa-solid fa-file-csv mr-1" /> Export CSV
            </button>
            <button
              onClick={() => window.print()}
              className="px-3 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-semibold"
            >
              <i className="fa-solid fa-print mr-1" /> Print
            </button>
          </div>
        }
      />

      <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow mb-6 flex flex-wrap gap-3 items-end justify-between print:hidden">
        <div className="flex flex-wrap gap-3 items-end">
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Period From</label>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">As of Date</label>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Branch Movement Filter</label>
            <select
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
            >
              <option value="All">All Branches</option>
              <option value="Head Office (Dhaka)">Head Office (Dhaka)</option>
              <option value="Main Branch">Main Branch</option>
            </select>
          </div>
          <button
            onClick={fetchTrialBalance}
            className="px-4 py-1.5 bg-[#0088db] text-white rounded-lg text-xs font-bold"
          >
            Refresh
          </button>
        </div>

        <span
          className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
            Math.abs(difference) < 0.01
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-amber-50 text-amber-800 border-amber-200'
          }`}
        >
          {Math.abs(difference) < 0.01
            ? 'Trial Balance Balanced (Dr = Cr)'
            : `Legacy Seed Offset: ৳ ${Math.abs(difference).toLocaleString()} (Period Movement Diff: ৳ ${Math.abs(totalPeriodDebit - totalPeriodCredit).toLocaleString()})`}
        </span>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
          {error}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex justify-between items-center">
          <h3 className="font-bold text-slate-800 text-sm">
            Trial Balance Statement — Period Movement ({from} to {to}) & Closing GL Balances
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100/70 border-b border-slate-200 text-slate-600 uppercase text-[10px] tracking-wider font-bold">
              <tr>
                <th className="py-3 px-4">GL Code</th>
                <th className="py-3 px-4">Account Head</th>
                <th className="py-3 px-4">Group</th>
                <th className="py-3 px-4 text-right">Period Debit</th>
                <th className="py-3 px-4 text-right">Period Credit</th>
                <th className="py-3 px-4 text-right text-emerald-700">Closing Debit (৳)</th>
                <th className="py-3 px-4 text-right text-rose-700">Closing Credit (৳)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Computing Trial Balance from General Ledger...
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.code} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-blue-700">{r.code}</td>
                    <td className="py-3 px-4 font-semibold text-slate-800">{r.name}</td>
                    <td className="py-3 px-4 text-slate-500">{r.group}</td>
                    <td className="py-3 px-4 text-right text-slate-600">
                      {r.periodDebit > 0 ? `৳ ${r.periodDebit.toLocaleString()}` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-600">
                      {r.periodCredit > 0 ? `৳ ${r.periodCredit.toLocaleString()}` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-emerald-700">
                      {r.debit > 0 ? `৳ ${r.debit.toLocaleString()}` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-rose-700">
                      {r.credit > 0 ? `৳ ${r.credit.toLocaleString()}` : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot className="bg-slate-50 border-t-2 border-slate-200 font-black">
              <tr>
                <td colSpan={3} className="py-3 px-4 text-slate-900">
                  Total Trial Balance
                </td>
                <td className="py-3 px-4 text-right text-slate-700">৳ {totalPeriodDebit.toLocaleString()}</td>
                <td className="py-3 px-4 text-right text-slate-700">৳ {totalPeriodCredit.toLocaleString()}</td>
                <td className="py-3 px-4 text-right text-emerald-700">৳ {totalDebit.toLocaleString()}</td>
                <td className="py-3 px-4 text-right text-rose-700">৳ {totalCredit.toLocaleString()}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </AppLayout>
  );
}
