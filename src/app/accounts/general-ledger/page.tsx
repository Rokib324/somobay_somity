'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { downloadCsv } from '@/lib/export-csv';

interface LedgerRow {
  date: string;
  voucherId: string;
  voucherNo: string;
  type: string;
  status: string;
  accountCode: string;
  accountName: string;
  narration: string;
  sourceModule?: string;
  sourceRef?: string;
  paymentMethod?: string;
  branch: string;
  preparedBy: string;
  debit: number;
  credit: number;
  runningBalance: number;
}

interface AccountOption {
  code: string;
  name: string;
  group: string;
}

export default function GeneralLedgerPage() {
  const now = new Date();
  const [from, setFrom] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`);
  const [to, setTo] = useState(now.toISOString().slice(0, 10));
  const [branch, setBranch] = useState('All');
  const [accountCode, setAccountCode] = useState('ALL');

  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [openingBalance, setOpeningBalance] = useState(0);
  const [closingBalance, setClosingBalance] = useState(0);
  const [totalDebit, setTotalDebit] = useState(0);
  const [totalCredit, setTotalCredit] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchLedger = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({
        type: 'general-ledger',
        from,
        to,
        branch,
        accountCode,
      }).toString();
      const res = await fetch(`/api/accounts/reports?${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load General Ledger');
      setAccounts(data.accounts || []);
      setRows(data.rows || []);
      setOpeningBalance(data.openingBalance || 0);
      setClosingBalance(data.closingBalance || 0);
      setTotalDebit(data.totalDebit || 0);
      setTotalCredit(data.totalCredit || 0);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load General Ledger');
    } finally {
      setLoading(false);
    }
  }, [from, to, branch, accountCode]);

  useEffect(() => {
    fetchLedger();
  }, [fetchLedger]);

  const handleExport = () => {
    downloadCsv(
      `general-ledger-${accountCode}-${from}-to-${to}.csv`,
      ['Date', 'Voucher No', 'Type', 'GL Code', 'Account Head', 'Particulars', 'Branch', 'Debit', 'Credit', 'Running Balance'],
      rows.map((r) => [
        new Date(r.date).toLocaleDateString(),
        r.voucherNo,
        r.type,
        r.accountCode,
        r.accountName,
        r.narration,
        r.branch,
        r.debit,
        r.credit,
        r.runningBalance,
      ])
    );
  };

  return (
    <AppLayout>
      <PageHeader
        title="General Ledger"
        subtitle="Chronological double-entry audit trail across all posted Chart of Accounts heads."
        breadcrumbs={[{ label: 'Accounts', href: '/accounts' }, { label: 'General Ledger' }]}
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
              <i className="fa-solid fa-print mr-1" /> Print Ledger
            </button>
          </div>
        }
      />

      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow mb-6 flex flex-wrap gap-3 items-end print:hidden">
        <div className="w-full sm:min-w-[230px] sm:flex-1">
          <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">GL Account Head</label>
          <select
            value={accountCode}
            onChange={(e) => setAccountCode(e.target.value)}
            className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
          >
            <option value="ALL">All Accounts (Consolidated GL Entries)</option>
            {accounts.map((a) => (
              <option key={a.code} value={a.code}>
                [{a.code}] {a.name} ({a.group})
              </option>
            ))}
          </select>
        </div>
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
            <option value="Gazipur Branch">Gazipur Branch</option>
          </select>
        </div>
        <button
          onClick={fetchLedger}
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

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
          <p className="text-[11px] font-bold uppercase text-slate-500">Opening Balance</p>
          <p className="text-lg font-black text-slate-800 mt-1">৳ {openingBalance.toLocaleString()}</p>
        </div>
        <div className="bg-emerald-50 rounded-xl border border-emerald-200 p-4">
          <p className="text-[11px] font-bold uppercase text-emerald-700">Total Period Debits</p>
          <p className="text-lg font-black text-emerald-800 mt-1">৳ {totalDebit.toLocaleString()}</p>
        </div>
        <div className="bg-rose-50 rounded-xl border border-rose-200 p-4">
          <p className="text-[11px] font-bold uppercase text-rose-700">Total Period Credits</p>
          <p className="text-lg font-black text-rose-800 mt-1">৳ {totalCredit.toLocaleString()}</p>
        </div>
        <div className="bg-blue-50 rounded-xl border border-blue-200 p-4">
          <p className="text-[11px] font-bold uppercase text-blue-700">Closing Balance</p>
          <p className="text-lg font-black text-blue-900 mt-1">৳ {closingBalance.toLocaleString()}</p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex justify-between items-center">
          <h3 className="font-bold text-slate-800 text-sm">
            Ledger Entries ({rows.length}) — {from} to {to}
          </h3>
          <span className="text-xs font-semibold text-slate-500">Branch: {branch}</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100/70 border-b border-slate-200 text-slate-600 uppercase text-[10px] tracking-wider font-bold">
              <tr>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Voucher No</th>
                <th className="py-3 px-4">GL Account</th>
                <th className="py-3 px-4">Particulars / Narration</th>
                <th className="py-3 px-4">Prepared By</th>
                <th className="py-3 px-4 text-right text-emerald-700">Debit (৳)</th>
                <th className="py-3 px-4 text-right text-rose-700">Credit (৳)</th>
                <th className="py-3 px-4 text-right text-blue-800">Running Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    Loading live General Ledger transactions...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    No posted General Ledger entries found for this period and filter.
                  </td>
                </tr>
              ) : (
                rows.map((r, i) => (
                  <tr key={`${r.voucherId}-${i}`} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-slate-500">{new Date(r.date).toLocaleDateString()}</td>
                    <td className="py-2.5 px-4 font-bold text-blue-700">{r.voucherNo}</td>
                    <td className="py-2.5 px-4">
                      <span className="font-mono font-bold text-slate-700">{r.accountCode}</span>{' '}
                      <span className="text-slate-600">{r.accountName}</span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{r.narration}</td>
                    <td className="py-2.5 px-4 text-slate-500">{r.preparedBy}</td>
                    <td className="py-2.5 px-4 text-right font-bold text-emerald-700">
                      {r.debit > 0 ? `৳ ${r.debit.toLocaleString()}` : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-bold text-rose-600">
                      {r.credit > 0 ? `৳ ${r.credit.toLocaleString()}` : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-black text-slate-900">
                      ৳ {r.runningBalance.toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppLayout>
  );
}
