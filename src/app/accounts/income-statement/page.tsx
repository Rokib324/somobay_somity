'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { downloadCsv } from '@/lib/export-csv';

interface StatementRow {
  code: string;
  name: string;
  periodAmount: number;
  cumulativeBalance: number;
}

export default function IncomeStatementPage() {
  const now = new Date();
  const [from, setFrom] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`);
  const [to, setTo] = useState(now.toISOString().slice(0, 10));
  const [branch, setBranch] = useState('All');

  const [income, setIncome] = useState<StatementRow[]>([]);
  const [expenses, setExpenses] = useState<StatementRow[]>([]);
  const [totalIncome, setTotalIncome] = useState(0);
  const [totalExpenses, setTotalExpenses] = useState(0);
  const [netSurplus, setNetSurplus] = useState(0);
  const [glTotalIncome, setGlTotalIncome] = useState(0);
  const [glTotalExpenses, setGlTotalExpenses] = useState(0);
  const [glNetProfit, setGlNetProfit] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchStatement = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ type: 'income-expense', from, to, branch }).toString();
      const res = await fetch(`/api/accounts/reports?${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load Income & Expense Statement');
      setIncome(data.income || []);
      setExpenses(data.expenses || []);
      setTotalIncome(data.totalIncome || 0);
      setTotalExpenses(data.totalExpenses || 0);
      setNetSurplus(data.netSurplus || 0);
      setGlTotalIncome(data.glTotalIncome || 0);
      setGlTotalExpenses(data.glTotalExpenses || 0);
      setGlNetProfit(data.glNetProfit || 0);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load statement');
    } finally {
      setLoading(false);
    }
  }, [from, to, branch]);

  useEffect(() => {
    fetchStatement();
  }, [fetchStatement]);

  const handleExport = () => {
    downloadCsv(
      `income-expense-${from}-to-${to}.csv`,
      ['Category', 'GL Code', 'Account Head', 'Period Amount', 'Cumulative GL Balance'],
      [
        ...income.map((r) => ['Income', r.code, r.name, r.periodAmount, r.cumulativeBalance]),
        ...expenses.map((r) => ['Expense', r.code, r.name, r.periodAmount, r.cumulativeBalance]),
      ]
    );
  };

  return (
    <AppLayout>
      <PageHeader
        title="Income & Expense Statement"
        subtitle="Live operating revenue and expenses aggregated from posted double-entry vouchers."
        breadcrumbs={[{ label: 'Accounts', href: '/accounts' }, { label: 'Income Statement' }]}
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

      <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow mb-6 flex flex-wrap gap-3 items-end print:hidden">
        <div>
          <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">From</label>
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
          />
        </div>
        <div>
          <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">To</label>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
          />
        </div>
        <div>
          <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Branch</label>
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
          onClick={fetchStatement}
          className="px-4 py-1.5 bg-[#0088db] text-white rounded-lg text-xs font-bold"
        >
          Refresh
        </button>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center h-48">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 card-shadow p-6 max-w-4xl">
          <div className="flex justify-between items-start border-b border-slate-100 pb-4 mb-5">
            <div>
              <h3 className="font-bold text-slate-900 text-base">
                Income & Expense Summary ({from} to {to})
              </h3>
              <p className="text-xs text-slate-500">Branch Scope: {branch}</p>
            </div>
            <div className="text-right">
              <p className="text-[11px] text-slate-500 uppercase font-bold">Cumulative GL Net Surplus</p>
              <p className="text-base font-black text-blue-700">৳ {glNetProfit.toLocaleString()}</p>
            </div>
          </div>

          <div className="space-y-6">
            <div>
              <h4 className="text-xs font-bold text-emerald-700 uppercase tracking-wider mb-3">
                Operating Income Heads
              </h4>
              <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-slate-200 text-slate-500 text-[10px] uppercase">
                  <tr>
                    <th className="py-2 text-left">GL Code</th>
                    <th className="py-2 text-left">Income Category</th>
                    <th className="py-2 text-right">Selected Period (৳)</th>
                    <th className="py-2 text-right">Cumulative GL (৳)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {income.map((r) => (
                    <tr key={r.code}>
                      <td className="py-2.5 font-mono font-bold text-blue-700">{r.code}</td>
                      <td className="py-2.5 font-medium text-slate-700">{r.name}</td>
                      <td className="py-2.5 text-right font-bold text-emerald-700">৳ {r.periodAmount.toLocaleString()}</td>
                      <td className="py-2.5 text-right text-slate-600">৳ {r.cumulativeBalance.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-slate-200 font-bold">
                  <tr>
                    <td colSpan={2} className="py-2.5 text-slate-800">Total Operating Income</td>
                    <td className="py-2.5 text-right text-emerald-700">৳ {totalIncome.toLocaleString()}</td>
                    <td className="py-2.5 text-right text-slate-700">৳ {glTotalIncome.toLocaleString()}</td>
                  </tr>
                </tfoot>
              </table>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold text-rose-700 uppercase tracking-wider mb-3">
                Operating Expense Heads
              </h4>
              <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-slate-200 text-slate-500 text-[10px] uppercase">
                  <tr>
                    <th className="py-2 text-left">GL Code</th>
                    <th className="py-2 text-left">Expense Category</th>
                    <th className="py-2 text-right">Selected Period (৳)</th>
                    <th className="py-2 text-right">Cumulative GL (৳)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expenses.map((r) => (
                    <tr key={r.code}>
                      <td className="py-2.5 font-mono font-bold text-blue-700">{r.code}</td>
                      <td className="py-2.5 font-medium text-slate-700">{r.name}</td>
                      <td className="py-2.5 text-right font-bold text-rose-600">৳ {r.periodAmount.toLocaleString()}</td>
                      <td className="py-2.5 text-right text-slate-600">৳ {r.cumulativeBalance.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-slate-200 font-bold">
                  <tr>
                    <td colSpan={2} className="py-2.5 text-slate-800">Total Operating Expenses</td>
                    <td className="py-2.5 text-right text-rose-700">৳ {totalExpenses.toLocaleString()}</td>
                    <td className="py-2.5 text-right text-slate-700">৳ {glTotalExpenses.toLocaleString()}</td>
                  </tr>
                </tfoot>
              </table>
              </div>
            </div>

            <div className="pt-4 border-t-2 border-slate-200 flex justify-between items-center text-base font-black text-slate-900">
              <span>Net Period Surplus / (Deficit)</span>
              <span className={netSurplus >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                ৳ {netSurplus.toLocaleString()}
              </span>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
