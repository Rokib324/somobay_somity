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

export default function ProfitLossPage() {
  const now = new Date();
  const [from, setFrom] = useState(`${now.getFullYear()}-01-01`);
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

  const fetchPnl = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ type: 'profit-loss', from, to, branch }).toString();
      const res = await fetch(`/api/accounts/reports?${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load Profit & Loss');
      setIncome(data.income || []);
      setExpenses(data.expenses || []);
      setTotalIncome(data.totalIncome || 0);
      setTotalExpenses(data.totalExpenses || 0);
      setNetSurplus(data.netSurplus || 0);
      setGlTotalIncome(data.glTotalIncome || 0);
      setGlTotalExpenses(data.glTotalExpenses || 0);
      setGlNetProfit(data.glNetProfit || 0);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load P&L');
    } finally {
      setLoading(false);
    }
  }, [from, to, branch]);

  useEffect(() => {
    fetchPnl();
  }, [fetchPnl]);

  const handleExport = () => {
    downloadCsv(
      `profit-and-loss-${from}-to-${to}.csv`,
      ['Type', 'GL Code', 'Account Head', 'Period Amount', 'Cumulative GL Balance'],
      [
        ...income.map((r) => ['Revenue', r.code, r.name, r.periodAmount, r.cumulativeBalance]),
        ...expenses.map((r) => ['Expense', r.code, r.name, r.periodAmount, r.cumulativeBalance]),
      ]
    );
  };

  return (
    <AppLayout>
      <PageHeader
        title="Profit & Loss Statement"
        subtitle="Comprehensive financial profitability statement combining real-time period vouchers and GL revenue/expense accounts."
        breadcrumbs={[{ label: 'Accounts', href: '/accounts' }, { label: 'Profit & Loss' }]}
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
              <i className="fa-solid fa-print mr-1" /> Print Statement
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
            <option value="All">Consolidated (All Branches)</option>
            <option value="Head Office (Dhaka)">Head Office (Dhaka)</option>
            <option value="Main Branch">Main Branch</option>
          </select>
        </div>
        <button onClick={fetchPnl} className="px-4 py-1.5 bg-[#0088db] text-white rounded-lg text-xs font-bold">
          Refresh
        </button>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-5">
          <p className="text-xs font-bold text-emerald-700 uppercase">Period Gross Revenue</p>
          <p className="text-2xl font-black text-emerald-700 mt-1">৳ {totalIncome.toLocaleString()}</p>
          <p className="text-[11px] text-emerald-600 mt-1">Cumulative GL Income: ৳ {glTotalIncome.toLocaleString()}</p>
        </div>
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-5">
          <p className="text-xs font-bold text-rose-700 uppercase">Period Operating Expenses</p>
          <p className="text-2xl font-black text-rose-600 mt-1">৳ {totalExpenses.toLocaleString()}</p>
          <p className="text-[11px] text-rose-500 mt-1">Cumulative GL Expenses: ৳ {glTotalExpenses.toLocaleString()}</p>
        </div>
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-5">
          <p className="text-xs font-bold text-blue-700 uppercase">Net Cooperative Surplus</p>
          <p className="text-2xl font-black text-blue-800 mt-1">৳ {netSurplus.toLocaleString()}</p>
          <p className="text-[11px] text-blue-600 mt-1">Cumulative GL Net Profit: ৳ {glNetProfit.toLocaleString()}</p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-48">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
            <div className="p-4 border-b border-slate-100 bg-emerald-50/50">
              <h3 className="font-bold text-emerald-800 text-sm">Revenue & Interest Earnings</h3>
            </div>
            <div className="p-4 space-y-2 text-xs">
              {income.map((item) => (
                <div key={item.code} className="flex justify-between items-center py-2 border-b border-slate-50">
                  <div>
                    <span className="font-mono font-bold text-blue-700 mr-1.5">{item.code}</span>
                    <span className="font-medium text-slate-700">{item.name}</span>
                  </div>
                  <div className="text-right">
                    <span className="font-bold text-emerald-700 block">৳ {item.periodAmount.toLocaleString()}</span>
                    <span className="text-[10px] text-slate-400">GL: ৳ {item.cumulativeBalance.toLocaleString()}</span>
                  </div>
                </div>
              ))}
              <div className="flex justify-between items-center pt-3 font-bold text-sm text-emerald-800">
                <span>Total Revenue ({from} to {to})</span>
                <span>৳ {totalIncome.toLocaleString()}</span>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
            <div className="p-4 border-b border-slate-100 bg-rose-50/50">
              <h3 className="font-bold text-rose-800 text-sm">Operating & Interest Expenses</h3>
            </div>
            <div className="p-4 space-y-2 text-xs">
              {expenses.map((item) => (
                <div key={item.code} className="flex justify-between items-center py-2 border-b border-slate-50">
                  <div>
                    <span className="font-mono font-bold text-blue-700 mr-1.5">{item.code}</span>
                    <span className="font-medium text-slate-700">{item.name}</span>
                  </div>
                  <div className="text-right">
                    <span className="font-bold text-rose-600 block">৳ {item.periodAmount.toLocaleString()}</span>
                    <span className="text-[10px] text-slate-400">GL: ৳ {item.cumulativeBalance.toLocaleString()}</span>
                  </div>
                </div>
              ))}
              <div className="flex justify-between items-center pt-3 font-bold text-sm text-rose-800">
                <span>Total Expenses ({from} to {to})</span>
                <span>৳ {totalExpenses.toLocaleString()}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
