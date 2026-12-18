'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';

interface CashLedgerRow {
  voucherId: string;
  voucherNo: string;
  date: string;
  type: string;
  narration: string;
  sourceModule?: string;
  debit: number;
  credit: number;
  preparedBy: string;
  branch: string;
}

interface DailyClosingRow {
  _id: string;
  dateKey: string;
  branch: string;
  openingCash: number;
  cashReceived: number;
  cashPayment: number;
  cashTransfersIn: number;
  cashTransfersOut: number;
  expectedClosingCash: number;
  actualPhysicalCash: number;
  variance: number;
  closedBy: string;
  closedAt: string;
  notes?: string;
}

interface BankAccOption {
  _id: string;
  bankName: string;
  accountNumber: string;
  accountCode: string;
  currentBalance: number;
}

export default function CashManagementPage() {
  const [dateKey, setDateKey] = useState(new Date().toISOString().slice(0, 10));
  const [branch, setBranch] = useState('All');
  const [summary, setSummary] = useState({
    openingCash: 0,
    cashReceived: 0,
    cashPaid: 0,
    contraTransferIn: 0,
    contraTransferOut: 0,
    expectedClosing: 0,
    currentCashGL: 0,
    isDayClosed: false,
  });
  const [closingRecord, setClosingRecord] = useState<DailyClosingRow | null>(null);
  const [dayCashLedger, setDayCashLedger] = useState<CashLedgerRow[]>([]);
  const [closingHistory, setClosingHistory] = useState<DailyClosingRow[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Cash Transfer form
  const [direction, setDirection] = useState<'cash_to_bank' | 'bank_to_cash'>('cash_to_bank');
  const [selectedBankId, setSelectedBankId] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferRef, setTransferRef] = useState('');
  const [transferNotes, setTransferNotes] = useState('');
  const [submittingTransfer, setSubmittingTransfer] = useState(false);

  // Daily Closing form
  const [actualCash, setActualCash] = useState('');
  const [closingNotes, setClosingNotes] = useState('');
  const [submittingClose, setSubmittingClose] = useState(false);

  const loadCash = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ date: dateKey, branch }).toString();
      const res = await fetch(`/api/accounts/cash?${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load cash ledger');
      setSummary(data.summary);
      setClosingRecord(data.closingRecord);
      setDayCashLedger(data.dayCashLedger || []);
      setClosingHistory(data.closingHistory || []);
      setBankAccounts(data.bankAccounts || []);
      if (data.bankAccounts?.length > 0 && !selectedBankId) {
        setSelectedBankId(data.bankAccounts[0]._id);
      }
      if (!actualCash && data.summary) {
        setActualCash(String(data.summary.expectedClosing));
      }
    } catch (err: unknown) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Load failed' });
    } finally {
      setLoading(false);
    }
  }, [dateKey, branch, selectedBankId]);

  useEffect(() => {
    loadCash();
  }, [dateKey, branch]);

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setSubmittingTransfer(true);
    try {
      const res = await fetch('/api/accounts/cash', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'transfer',
          direction,
          bankAccountId: selectedBankId,
          amount: Number(transferAmount),
          referenceNo: transferRef,
          notes: transferNotes,
          branch: branch === 'All' ? 'Head Office (Dhaka)' : branch,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Cash transfer failed');
      setMessage({
        type: 'success',
        text: `Contra voucher ${data.voucher?.voucherNo} posted successfully.`,
      });
      setTransferAmount('');
      setTransferRef('');
      setTransferNotes('');
      await loadCash();
    } catch (err: unknown) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Transfer error' });
    } finally {
      setSubmittingTransfer(false);
    }
  };

  const handleCloseDay = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setSubmittingClose(true);
    try {
      const res = await fetch('/api/accounts/cash', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'close_day',
          dateKey,
          branch,
          actualCash: Number(actualCash),
          notes: closingNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Daily closing failed');
      setMessage({
        type: 'success',
        text: `Cash book closed for ${dateKey}. Variance: ৳ ${Number(data.closing?.variance || 0).toLocaleString()}`,
      });
      await loadCash();
    } catch (err: unknown) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Closing failed' });
    } finally {
      setSubmittingClose(false);
    }
  };

  const liveVariance = Number(actualCash || 0) - summary.expectedClosing;

  return (
    <AppLayout>
      <PageHeader
        title="Cash Management & Daily Closing"
        subtitle="Track opening cash, counter cash inflows/outflows, cash-to-bank contra transfers, and daily vault reconciliation."
        breadcrumbs={[{ label: 'Accounts', href: '/accounts' }, { label: 'Cash Management' }]}
        action={
          <div className="flex gap-2 items-center">
            <input
              type="date"
              value={dateKey}
              onChange={(e) => setDateKey(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
            />
            <select
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
            >
              <option value="All">Consolidated (All)</option>
              <option value="Head Office (Dhaka)">Head Office (Dhaka)</option>
              <option value="Main Branch">Main Branch</option>
              <option value="Gazipur Branch">Gazipur Branch</option>
            </select>
            <button
              onClick={() => window.print()}
              className="px-3 py-1.5 bg-slate-800 text-white rounded-lg text-xs font-semibold print:hidden"
            >
              <i className="fa-solid fa-print mr-1" /> Print Cash Sheet
            </button>
          </div>
        }
      />

      {message && (
        <div
          className={`mb-5 p-3 rounded-xl border text-xs font-semibold ${
            message.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Daily Cash Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 mb-6">
        <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
          <p className="text-[10px] font-bold uppercase text-slate-500">Opening Cash</p>
          <p className="text-lg font-black text-slate-800 mt-1">৳ {summary.openingCash.toLocaleString()}</p>
        </div>
        <div className="bg-emerald-50 rounded-xl border border-emerald-200 p-4">
          <p className="text-[10px] font-bold uppercase text-emerald-700">Cash Received (+)</p>
          <p className="text-lg font-black text-emerald-700 mt-1">৳ {summary.cashReceived.toLocaleString()}</p>
        </div>
        <div className="bg-rose-50 rounded-xl border border-rose-200 p-4">
          <p className="text-[10px] font-bold uppercase text-rose-700">Cash Payment (-)</p>
          <p className="text-lg font-black text-rose-700 mt-1">৳ {summary.cashPaid.toLocaleString()}</p>
        </div>
        <div className="bg-blue-50 rounded-xl border border-blue-200 p-4">
          <p className="text-[10px] font-bold uppercase text-blue-700">Bank Transfers (Net)</p>
          <p className="text-lg font-black text-blue-700 mt-1">
            ৳ {(summary.contraTransferIn - summary.contraTransferOut).toLocaleString()}
          </p>
        </div>
        <div className="bg-indigo-50 rounded-xl border border-indigo-200 p-4">
          <p className="text-[10px] font-bold uppercase text-indigo-700">Expected Closing</p>
          <p className="text-lg font-black text-indigo-800 mt-1">৳ {summary.expectedClosing.toLocaleString()}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
          <p className="text-[10px] font-bold uppercase text-slate-500">Live GL Cash (1101)</p>
          <p className="text-lg font-black text-slate-900 mt-1">৳ {summary.currentCashGL.toLocaleString()}</p>
        </div>
      </div>

      {/* Forms: Cash Transfer & Daily Closing */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6 print:hidden">
        <form onSubmit={handleTransfer} className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-800">Cash ↔ Bank Contra Transfer</h3>
              <p className="text-[11px] text-slate-500">Posts balanced Contra Voucher updating GL Cash & Bank instantly.</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Direction</label>
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value as 'cash_to_bank' | 'bank_to_cash')}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              >
                <option value="cash_to_bank">Cash Deposit → Bank Account</option>
                <option value="bank_to_cash">Bank Withdrawal → Cash in Hand</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Bank Account</label>
              <select
                value={selectedBankId}
                onChange={(e) => setSelectedBankId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              >
                {bankAccounts.map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.bankName} ({b.accountNumber}) — ৳{b.currentBalance.toLocaleString()}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Amount (BDT) *</label>
              <input
                type="number"
                required
                min="1"
                step="0.01"
                placeholder="e.g., 50000"
                value={transferAmount}
                onChange={(e) => setTransferAmount(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Cheque / Deposit Slip No</label>
              <input
                type="text"
                placeholder="Optional slip or cheque no"
                value={transferRef}
                onChange={(e) => setTransferRef(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Transfer Remarks</label>
            <input
              type="text"
              placeholder="e.g., End-of-day surplus cash deposit to Dhaka Bank"
              value={transferNotes}
              onChange={(e) => setTransferNotes(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={submittingTransfer}
            className="w-full py-2.5 bg-[#0088db] hover:bg-[#0077c2] text-white text-xs font-bold rounded-lg disabled:opacity-50"
          >
            {submittingTransfer ? 'Posting Contra Voucher...' : 'Execute Cash ↔ Bank Transfer'}
          </button>
        </form>

        <form onSubmit={handleCloseDay} className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-800">Daily Cash Closing ({dateKey})</h3>
              <p className="text-[11px] text-slate-500">Verify physical vault cash against ledger expected balance.</p>
            </div>
            {closingRecord && (
              <span className="px-2.5 py-1 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase">
                Day Closed
              </span>
            )}
          </div>

          {closingRecord ? (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs space-y-1.5">
              <p className="font-bold text-emerald-900">
                Daily Cash Closed by {closingRecord.closedBy} on {new Date(closingRecord.closedAt).toLocaleString()}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2">
                <div>
                  <span className="text-slate-500 block text-[10px]">Expected Closing</span>
                  <span className="font-bold">৳ {closingRecord.expectedClosingCash.toLocaleString()}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">Physical Count</span>
                  <span className="font-bold">৳ {closingRecord.actualPhysicalCash.toLocaleString()}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">Cash Variance</span>
                  <span className={`font-black ${closingRecord.variance === 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    ৳ {closingRecord.variance.toLocaleString()}
                  </span>
                </div>
              </div>
              {closingRecord.notes && <p className="text-[11px] text-slate-600 pt-1">Notes: {closingRecord.notes}</p>}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Physical Vault Count (BDT) *</label>
                  <input
                    type="number"
                    required
                    step="0.01"
                    value={actualCash}
                    onChange={(e) => setActualCash(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-bold"
                  />
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="block text-[10px] font-bold uppercase text-slate-500">Live Cash Variance</span>
                  <span
                    className={`text-sm font-black ${
                      liveVariance === 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {liveVariance >= 0 ? '+' : ''}৳ {liveVariance.toLocaleString()}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Closing & Variance Notes</label>
                <input
                  type="text"
                  placeholder="Denomination count breakdown or variance explanation..."
                  value={closingNotes}
                  onChange={(e) => setClosingNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={submittingClose}
                className="w-full py-2.5 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-lg disabled:opacity-50"
              >
                {submittingClose ? 'Closing Daily Cash Book...' : `Confirm & Close Cash for ${dateKey}`}
              </button>
            </>
          )}
        </form>
      </div>

      {/* Day Cash Ledger Table */}
      <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden mb-6">
        <div className="p-4 border-b border-slate-100 bg-slate-50/50">
          <h3 className="font-bold text-slate-800 text-sm">Cash Transactions for {dateKey}</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100/70 border-b border-slate-200 text-slate-600 uppercase text-[10px] font-bold">
              <tr>
                <th className="py-2.5 px-4">Voucher No</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">Narration</th>
                <th className="py-2.5 px-4">Staff / Branch</th>
                <th className="py-2.5 px-4 text-right text-emerald-700">Cash In (Dr)</th>
                <th className="py-2.5 px-4 text-right text-rose-700">Cash Out (Cr)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">Loading cash transactions...</td>
                </tr>
              ) : dayCashLedger.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No cash counter movements posted on {dateKey}.
                  </td>
                </tr>
              ) : (
                dayCashLedger.map((r) => (
                  <tr key={r.voucherId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-bold text-blue-700">{r.voucherNo}</td>
                    <td className="py-2.5 px-4 capitalize font-semibold">{r.type}</td>
                    <td className="py-2.5 px-4 text-slate-700">{r.narration}</td>
                    <td className="py-2.5 px-4 text-slate-500">
                      {r.preparedBy} ({r.branch})
                    </td>
                    <td className="py-2.5 px-4 text-right font-bold text-emerald-700">
                      {r.debit > 0 ? `৳ ${r.debit.toLocaleString()}` : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-bold text-rose-600">
                      {r.credit > 0 ? `৳ ${r.credit.toLocaleString()}` : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Daily Closing History */}
      <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50/50">
          <h3 className="font-bold text-slate-800 text-sm">Daily Cash Closing History</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100/70 border-b border-slate-200 text-slate-600 uppercase text-[10px] font-bold">
              <tr>
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4">Branch</th>
                <th className="py-2.5 px-4 text-right">Opening</th>
                <th className="py-2.5 px-4 text-right">Received</th>
                <th className="py-2.5 px-4 text-right">Paid</th>
                <th className="py-2.5 px-4 text-right">Expected</th>
                <th className="py-2.5 px-4 text-right">Actual</th>
                <th className="py-2.5 px-4 text-right">Variance</th>
                <th className="py-2.5 px-4">Closed By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {closingHistory.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-6 text-center text-slate-400">No historical cash closings recorded yet.</td>
                </tr>
              ) : (
                closingHistory.map((c) => (
                  <tr key={c._id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-bold">{c.dateKey}</td>
                    <td className="py-2.5 px-4">{c.branch}</td>
                    <td className="py-2.5 px-4 text-right">৳ {c.openingCash.toLocaleString()}</td>
                    <td className="py-2.5 px-4 text-right">৳ {c.cashReceived.toLocaleString()}</td>
                    <td className="py-2.5 px-4 text-right text-rose-600">৳ {c.cashPayment.toLocaleString()}</td>
                    <td className="py-2.5 px-4 text-right font-semibold">৳ {c.expectedClosingCash.toLocaleString()}</td>
                    <td className="py-2.5 px-4 text-right font-bold">৳ {c.actualPhysicalCash.toLocaleString()}</td>
                    <td className={`py-2.5 px-4 text-right font-bold ${c.variance === 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      ৳ {c.variance.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-slate-500">{c.closedBy}</td>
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
