'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { Modal } from '@/components/ui/Modal';

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function openVoucherPrintWindow(v: VoucherRecord) {
  const win = window.open('', '_blank', 'width=860,height=740');
  if (!win) {
    alert('Please allow popups to print the official voucher.');
    return;
  }
  const rowsHtml = v.entries
    .map(
      (e) => `
      <tr>
        <td style="padding:7px;border:1px solid #e2e8f0;font-family:monospace;font-weight:700;">${escapeHtml(e.accountCode)}</td>
        <td style="padding:7px;border:1px solid #e2e8f0;">
          <div>${escapeHtml(e.accountName || '')}</div>
          ${e.narration ? `<div style="font-size:10px;color:#64748b;">${escapeHtml(e.narration)}</div>` : ''}
        </td>
        <td style="padding:7px;border:1px solid #e2e8f0;text-align:right;font-weight:700;">${e.debit > 0 ? e.debit.toLocaleString() : '—'}</td>
        <td style="padding:7px;border:1px solid #e2e8f0;text-align:right;font-weight:700;">${e.credit > 0 ? e.credit.toLocaleString() : '—'}</td>
      </tr>`
    )
    .join('');

  win.document.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>Voucher ${escapeHtml(v.voucherNo)}</title>
        <style>
          @page { size: A4 portrait; margin: 14mm; }
          body { font-family: 'Inter', -apple-system, sans-serif; color: #0f172a; margin: 0; padding: 20px; font-size: 12px; }
        </style>
      </head>
      <body>
        <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:12px;margin-bottom:14px;">
          <div>
            <h2 style="margin:0;font-size:18px;font-weight:800;text-transform:uppercase;">Somity Cooperative Society ERP</h2>
            <div style="font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;margin-top:4px;">
              Official ${escapeHtml(v.type)} Voucher &bull; Branch: ${escapeHtml(v.branch)}
            </div>
          </div>
          <div style="text-align:right;">
            <div style="font-family:monospace;font-weight:800;font-size:15px;color:#1d4ed8;">${escapeHtml(v.voucherNo)}</div>
            <div style="font-size:11px;color:#64748b;margin-top:3px;">Date: ${new Date(v.date).toLocaleDateString()} &bull; Status: ${escapeHtml(v.status.toUpperCase())}</div>
          </div>
        </div>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;padding:10px;border-radius:6px;margin-bottom:14px;">
          <strong>Particulars / Narration:</strong> ${escapeHtml(v.narration)}
        </div>
        <table style="width:100%;border-collapse:collapse;margin-bottom:24px;">
          <thead>
            <tr style="background:#f1f5f9;">
              <th style="padding:8px;border:1px solid #cbd5e1;text-align:left;">GL Code</th>
              <th style="padding:8px;border:1px solid #cbd5e1;text-align:left;">Account Head</th>
              <th style="padding:8px;border:1px solid #cbd5e1;text-align:right;">Debit (৳)</th>
              <th style="padding:8px;border:1px solid #cbd5e1;text-align:right;">Credit (৳)</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr style="background:#f8fafc;font-weight:800;">
              <td colspan="2" style="padding:8px;border:1px solid #cbd5e1;text-align:right;">Total Balanced Voucher</td>
              <td style="padding:8px;border:1px solid #cbd5e1;text-align:right;">৳ ${v.totalDebit.toLocaleString()}</td>
              <td style="padding:8px;border:1px solid #cbd5e1;text-align:right;">৳ ${v.totalCredit.toLocaleString()}</td>
            </tr>
          </tfoot>
        </table>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:28px;margin-top:48px;text-align:center;">
          <div style="border-top:1px solid #64748b;padding-top:6px;">
            <strong>${escapeHtml(v.preparedBy)}</strong><div style="font-size:10px;color:#64748b;">Prepared By (Maker)</div>
          </div>
          <div style="border-top:1px solid #64748b;padding-top:6px;">
            <strong>${escapeHtml(v.approvedBy || 'Pending Approval')}</strong><div style="font-size:10px;color:#64748b;">Approved By (Checker)</div>
          </div>
          <div style="border-top:1px solid #64748b;padding-top:6px;">
            <strong>Receiver / Payee</strong><div style="font-size:10px;color:#64748b;">Signature</div>
          </div>
        </div>
        <script>window.onload = function() { setTimeout(function() { window.focus(); window.print(); }, 150); };</script>
      </body>
    </html>
  `);
  win.document.close();
}

interface AccountOption {
  code: string;
  name: string;
  group: string;
}

interface VoucherLine {
  accountCode: string;
  accountName?: string;
  debit: number;
  credit: number;
  narration?: string;
}

interface VoucherRecord {
  _id: string;
  voucherNo: string;
  date: string;
  periodKey: string;
  type: 'receipt' | 'payment' | 'journal' | 'contra';
  entries: VoucherLine[];
  totalDebit: number;
  totalCredit: number;
  narration: string;
  preparedBy: string;
  approvedBy?: string;
  status: string;
  rejectionReason?: string;
  isReversal?: boolean;
  reversedVoucherNo?: string;
  reversalVoucherNo?: string;
  sourceModule?: string;
  sourceRef?: string;
  branch: string;
  paymentMethod?: string;
}

const EXPENSE_TEMPLATES = [
  { label: 'Office Rent', drCode: '5200', crCode: '1101', narration: 'Monthly cooperative office rent payment' },
  { label: 'Employee Salary', drCode: '5100', crCode: '1102', narration: 'Staff salary & allowance disbursement' },
  { label: 'Electricity Bills', drCode: '5500', crCode: '1101', narration: 'Monthly electricity & utility bill' },
  { label: 'Transportation', drCode: '5600', crCode: '1101', narration: 'Field officer conveyance & transportation' },
  { label: 'Office Admin', drCode: '5400', crCode: '1101', narration: 'Stationery & office administration expense' },
];

const INCOME_TEMPLATES = [
  { label: 'Approved Fees', drCode: '1101', crCode: '4200', narration: 'Loan processing & passbook fee income' },
  { label: 'Other Income', drCode: '1101', crCode: '4300', narration: 'Membership admission & miscellaneous income' },
  { label: 'Interest Income', drCode: '1101', crCode: '4100', narration: 'Manual interest adjustment receipt' },
];

export default function VoucherManagementPage() {
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRecord[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Builder state
  const [vType, setVType] = useState<'receipt' | 'payment' | 'journal' | 'contra'>('payment');
  const [vDate, setVDate] = useState(new Date().toISOString().slice(0, 10));
  const [vBranch, setVBranch] = useState('Head Office (Dhaka)');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payRef, setPayRef] = useState('');
  const [narration, setNarration] = useState('');
  const [submitMode, setSubmitMode] = useState<'approval' | 'post_now'>('approval');
  const [lines, setLines] = useState<VoucherLine[]>([
    { accountCode: '5400', debit: 0, credit: 0, narration: '' },
    { accountCode: '1101', debit: 0, credit: 0, narration: '' },
  ]);
  const [saving, setSaving] = useState(false);

  // Filters
  const [filterType, setFilterType] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [search, setSearch] = useState('');

  // Print modal
  const [previewVoucher, setPreviewVoucher] = useState<VoucherRecord | null>(null);

  const loadVouchers = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        type: filterType,
        status: filterStatus,
        search,
      }).toString();
      const res = await fetch(`/api/accounts/vouchers?${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load vouchers');
      setVouchers(data.vouchers || []);
      setPendingCount(data.pendingCount || 0);
      setAccounts(data.accounts || []);
    } catch (err: unknown) {
      setMsg({ type: 'error', text: err instanceof Error ? err.message : 'Load error' });
    } finally {
      setLoading(false);
    }
  }, [filterType, filterStatus, search]);

  useEffect(() => {
    loadVouchers();
  }, [loadVouchers]);

  const totalDebit = Math.round(lines.reduce((s, l) => s + (Number(l.debit) || 0), 0) * 100) / 100;
  const totalCredit = Math.round(lines.reduce((s, l) => s + (Number(l.credit) || 0), 0) * 100) / 100;
  const isBalanced = totalDebit > 0 && Math.abs(totalDebit - totalCredit) < 0.01;

  const updateLine = (index: number, patch: Partial<VoucherLine>) => {
    setLines((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  };

  const applyTemplate = (
    type: 'payment' | 'receipt',
    tpl: { drCode: string; crCode: string; narration: string }
  ) => {
    setVType(type);
    setNarration(tpl.narration);
    setLines([
      { accountCode: tpl.drCode, debit: 0, credit: 0, narration: tpl.narration },
      { accountCode: tpl.crCode, debit: 0, credit: 0, narration: tpl.narration },
    ]);
  };

  const handleSubmitVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!isBalanced) {
      setMsg({ type: 'error', text: 'Voucher is unbalanced. Total Debit must equal Total Credit and exceed ৳0.' });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/accounts/vouchers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: vType,
          date: vDate,
          branch: vBranch,
          paymentMethod: payMethod,
          paymentReference: payRef,
          narration,
          entries: lines,
          submitMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Voucher submission failed');
      setMsg({
        type: 'success',
        text: `Voucher ${data.voucher?.voucherNo} saved (${data.voucher?.status?.replace('_', ' ')}).`,
      });
      setNarration('');
      setPayRef('');
      setLines([
        { accountCode: '5400', debit: 0, credit: 0, narration: '' },
        { accountCode: '1101', debit: 0, credit: 0, narration: '' },
      ]);
      await loadVouchers();
    } catch (err: unknown) {
      setMsg({ type: 'error', text: err instanceof Error ? err.message : 'Submission error' });
    } finally {
      setSaving(false);
    }
  };

  const handleVoucherAction = async (voucher: VoucherRecord, action: 'approve' | 'reject' | 'reverse') => {
    let reason = '';
    if (action === 'reject' || action === 'reverse') {
      const input = window.prompt(
        action === 'reverse'
          ? `Enter mandatory audit reason to REVERSE posted voucher ${voucher.voucherNo} (this will create an offsetting counter-voucher without deleting history):`
          : `Enter rejection reason for ${voucher.voucherNo}:`
      );
      if (!input || !input.trim()) return;
      reason = input.trim();
    }

    setMsg(null);
    try {
      const res = await fetch('/api/accounts/vouchers', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voucherId: voucher._id, action, reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Voucher ${action} failed`);
      setMsg({
        type: 'success',
        text:
          action === 'reverse'
            ? `Reversed ${voucher.voucherNo} via counter-voucher ${data.reversal?.voucherNo}.`
            : `Voucher ${voucher.voucherNo} ${action}d successfully.`,
      });
      await loadVouchers();
    } catch (err: unknown) {
      setMsg({ type: 'error', text: err instanceof Error ? err.message : 'Action failed' });
    }
  };

  return (
    <AppLayout>
      <PageHeader
        title="Voucher Management & Income/Expense Entry"
        subtitle="Create Receipt, Payment, Journal, and Contra vouchers with Maker-Checker approval and non-destructive reversals."
        breadcrumbs={[{ label: 'Accounts', href: '/accounts' }, { label: 'Vouchers & Expenses' }]}
        action={
          pendingCount > 0 ? (
            <button
              onClick={() => setFilterStatus('pending_approval')}
              className="px-3 py-2 bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-xs font-bold"
            >
              {pendingCount} Pending Checker Approval
            </button>
          ) : undefined
        }
      />

      {msg && (
        <div
          className={`mb-5 p-3 rounded-xl border text-xs font-semibold ${
            msg.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* Quick Income & Expense Category Presets (§11.6) */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-6 card-shadow print:hidden">
        <p className="text-[11px] font-bold uppercase text-slate-500 mb-2">
          Quick Income & Expense Category Presets (Auto-Fills Double Entry)
        </p>
        <div className="flex flex-wrap gap-2">
          {EXPENSE_TEMPLATES.map((tpl) => (
            <button
              key={tpl.label}
              type="button"
              onClick={() => applyTemplate('payment', tpl)}
              className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold"
            >
              - Expense: {tpl.label}
            </button>
          ))}
          {INCOME_TEMPLATES.map((tpl) => (
            <button
              key={tpl.label}
              type="button"
              onClick={() => applyTemplate('receipt', tpl)}
              className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold"
            >
              + Income: {tpl.label}
            </button>
          ))}
        </div>
      </div>

      {/* Double-Entry Voucher Form */}
      <form onSubmit={handleSubmitVoucher} className="bg-white rounded-xl border border-slate-200 p-6 card-shadow mb-6 space-y-5 print:hidden">
        <div className="flex flex-wrap gap-2 border-b border-slate-100 pb-4">
          {(['payment', 'receipt', 'journal', 'contra'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setVType(t)}
              className={`px-4 py-2 rounded-lg text-xs font-bold capitalize transition-colors ${
                vType === t ? 'bg-[#0088db] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {t} Voucher
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Voucher Date *</label>
            <input
              type="date"
              required
              value={vDate}
              onChange={(e) => setVDate(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Branch / Cost Center</label>
            <select
              value={vBranch}
              onChange={(e) => setVBranch(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            >
              <option value="Head Office (Dhaka)">Head Office (Dhaka)</option>
              <option value="Main Branch">Main Branch</option>
              <option value="Gazipur Branch">Gazipur Branch</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Payment Channel</label>
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            >
              <option value="Cash">Cash</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="bKash">bKash</option>
              <option value="Nagad">Nagad</option>
              <option value="Non-Cash Journal">Non-Cash Journal</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Reference / Cheque No</label>
            <input
              type="text"
              placeholder="Optional reference"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </div>
        </div>

        {/* Double-Entry Lines Table */}
        <div className="border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] font-bold">
              <tr>
                <th className="py-2.5 px-3">GL Account Head *</th>
                <th className="py-2.5 px-3">Line Particular / Memo</th>
                <th className="py-2.5 px-3 w-36 text-right">Debit (৳)</th>
                <th className="py-2.5 px-3 w-36 text-right">Credit (৳)</th>
                <th className="py-2.5 px-3 w-12"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lines.map((row, idx) => (
                <tr key={idx}>
                  <td className="p-2">
                    <select
                      value={row.accountCode}
                      onChange={(e) => updateLine(idx, { accountCode: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded text-xs"
                    >
                      {accounts.map((acc) => (
                        <option key={acc.code} value={acc.code}>
                          [{acc.code}] {acc.name} ({acc.group})
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="p-2">
                    <input
                      type="text"
                      placeholder="Optional line note"
                      value={row.narration || ''}
                      onChange={(e) => updateLine(idx, { narration: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded text-xs"
                    />
                  </td>
                  <td className="p-2">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.debit || ''}
                      onChange={(e) =>
                        updateLine(idx, {
                          debit: Number(e.target.value) || 0,
                          credit: Number(e.target.value) > 0 ? 0 : row.credit,
                        })
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded text-xs text-right font-bold"
                    />
                  </td>
                  <td className="p-2">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.credit || ''}
                      onChange={(e) =>
                        updateLine(idx, {
                          credit: Number(e.target.value) || 0,
                          debit: Number(e.target.value) > 0 ? 0 : row.debit,
                        })
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded text-xs text-right font-bold"
                    />
                  </td>
                  <td className="p-2 text-center">
                    {lines.length > 2 && (
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-rose-500 hover:text-rose-700"
                      >
                        <i className="fa-solid fa-trash" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-50 border-t border-slate-200 font-bold">
              <tr>
                <td colSpan={2} className="p-3">
                  <button
                    type="button"
                    onClick={() =>
                      setLines((prev) => [...prev, { accountCode: accounts[0]?.code || '1101', debit: 0, credit: 0 }])
                    }
                    className="text-blue-600 hover:underline text-xs font-bold"
                  >
                    + Add Journal Line
                  </button>
                </td>
                <td className="p-3 text-right">Total Dr: ৳ {totalDebit.toLocaleString()}</td>
                <td className="p-3 text-right">Total Cr: ৳ {totalCredit.toLocaleString()}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-end">
          <div className="lg:col-span-2">
            <label className="block text-xs font-bold text-slate-700 mb-1">Voucher Narration / Particulars *</label>
            <input
              type="text"
              required
              placeholder="Describe the financial transaction clearly for audit trail..."
              value={narration}
              onChange={(e) => setNarration(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Maker-Checker Submission</label>
            <select
              value={submitMode}
              onChange={(e) => setSubmitMode(e.target.value as 'approval' | 'post_now')}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            >
              <option value="approval">Submit for Maker-Checker Approval</option>
              <option value="post_now">Direct Post (Chairman / Super Admin Only)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <span className={`text-xs font-bold ${isBalanced ? 'text-emerald-700' : 'text-amber-700'}`}>
            {isBalanced
              ? 'Balanced Double-Entry Ready (Dr = Cr)'
              : `Unbalanced difference: ৳ ${Math.abs(totalDebit - totalCredit).toLocaleString()}`}
          </span>
          <button
            type="submit"
            disabled={saving || !isBalanced}
            className="px-6 py-2.5 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-lg disabled:opacity-50"
          >
            {saving ? 'Submitting Voucher...' : `Create ${vType.toUpperCase()} Voucher`}
          </button>
        </div>
      </form>

      {/* Voucher Register & Maker-Checker Approval Queue */}
      <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden print:hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex flex-wrap gap-3 items-center justify-between">
          <div>
            <h3 className="font-bold text-slate-800 text-sm">Voucher Register & Approval Queue</h3>
            <p className="text-[11px] text-slate-500">
              Maker-Checker enforces dual authorization; posted vouchers are immutable and require reversal entries.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              placeholder="Search voucher no / narration..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
            />
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
            >
              <option value="all">All Types</option>
              <option value="receipt">Receipt</option>
              <option value="payment">Payment</option>
              <option value="journal">Journal</option>
              <option value="contra">Contra</option>
            </select>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
            >
              <option value="all">All Statuses</option>
              <option value="pending_approval">Pending Approval</option>
              <option value="posted">Posted</option>
              <option value="reversed">Reversed</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100/70 border-b border-slate-200 text-slate-600 uppercase text-[10px] font-bold">
              <tr>
                <th className="py-2.5 px-3">Voucher No</th>
                <th className="py-2.5 px-3">Date / Period</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">Particulars</th>
                <th className="py-2.5 px-3">Maker / Checker</th>
                <th className="py-2.5 px-3 text-right">Amount</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">Loading voucher register...</td>
                </tr>
              ) : vouchers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">No vouchers matched your filters.</td>
                </tr>
              ) : (
                vouchers.map((v) => (
                  <tr key={v._id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-bold text-blue-700">{v.voucherNo}</td>
                    <td className="py-2.5 px-3 text-slate-500">
                      {new Date(v.date).toLocaleDateString()}
                      <span className="block text-[10px] text-slate-400">{v.periodKey}</span>
                    </td>
                    <td className="py-2.5 px-3 capitalize font-semibold">{v.type}</td>
                    <td className="py-2.5 px-3 max-w-xs">
                      <p className="text-slate-800 font-medium truncate" title={v.narration}>
                        {v.narration}
                      </p>
                      <span className="text-[10px] text-slate-400">
                        {v.entries.map((e) => `${e.accountCode}(${e.debit > 0 ? `Dr ${e.debit}` : `Cr ${e.credit}`})`).join(' | ')}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[11px]">
                      <span className="block font-semibold text-slate-700">Maker: {v.preparedBy}</span>
                      <span className="text-slate-400">{v.approvedBy ? `Checker: ${v.approvedBy}` : 'Pending Checker'}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                      ৳ {(v.totalDebit || 0).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          v.status === 'posted'
                            ? 'bg-emerald-50 text-emerald-700'
                            : v.status === 'pending_approval'
                            ? 'bg-amber-50 text-amber-700'
                            : v.status === 'reversed'
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {v.status.replace('_', ' ')}
                      </span>
                      {v.reversalVoucherNo && (
                        <span className="block text-[10px] text-rose-600 mt-0.5">
                          Rev: {v.reversalVoucherNo}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right space-x-1 whitespace-nowrap">
                      <button
                        onClick={() => setPreviewVoucher(v)}
                        className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold"
                      >
                        Print
                      </button>
                      {v.status === 'pending_approval' && (
                        <>
                          <button
                            onClick={() => handleVoucherAction(v, 'approve')}
                            className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => handleVoucherAction(v, 'reject')}
                            className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold"
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {v.status === 'posted' && !v.isReversal && (
                        <button
                          onClick={() => handleVoucherAction(v, 'reverse')}
                          className="px-2 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold"
                        >
                          Reverse
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Official Printable Voucher Preview Modal */}
      <Modal
        isOpen={Boolean(previewVoucher)}
        onClose={() => setPreviewVoucher(null)}
        title={`Official Accounting Voucher — ${previewVoucher?.voucherNo || ''}`}
        footer={
          <div className="flex gap-2 print:hidden">
            <button
              onClick={() => setPreviewVoucher(null)}
              className="px-4 py-2 border border-slate-200 text-slate-600 rounded-lg text-xs font-semibold"
            >
              Close
            </button>
            <button
              onClick={() => previewVoucher && openVoucherPrintWindow(previewVoucher)}
              className="px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-bold"
            >
              <i className="fa-solid fa-print mr-1" /> Print Voucher
            </button>
          </div>
        }
      >
        {previewVoucher && (
          <div className="space-y-4 text-xs">
            <div className="border-b border-slate-200 pb-3 flex justify-between items-start">
              <div>
                <h2 className="text-base font-black text-slate-900 uppercase">Somity Cooperative Society ERP</h2>
                <p className="text-slate-500 uppercase font-bold text-[11px]">
                  {previewVoucher.type} Voucher • Branch: {previewVoucher.branch}
                </p>
              </div>
              <div className="text-right">
                <p className="font-mono font-black text-sm text-blue-700">{previewVoucher.voucherNo}</p>
                <p className="text-slate-500">Date: {new Date(previewVoucher.date).toLocaleDateString()}</p>
              </div>
            </div>

            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
              <span className="font-bold text-slate-600">Narration: </span>
              <span className="text-slate-900">{previewVoucher.narration}</span>
            </div>

            <div className="overflow-x-auto">
            <table className="w-full border border-slate-200 text-left">
              <thead className="bg-slate-100 border-b border-slate-200 font-bold">
                <tr>
                  <th className="p-2">GL Code</th>
                  <th className="p-2">Account Head</th>
                  <th className="p-2 text-right">Debit (৳)</th>
                  <th className="p-2 text-right">Credit (৳)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewVoucher.entries.map((e, i) => (
                  <tr key={i}>
                    <td className="p-2 font-mono font-bold">{e.accountCode}</td>
                    <td className="p-2">
                      {e.accountName}
                      {e.narration && <span className="block text-[10px] text-slate-500">{e.narration}</span>}
                    </td>
                    <td className="p-2 text-right font-bold">{e.debit > 0 ? e.debit.toLocaleString() : '—'}</td>
                    <td className="p-2 text-right font-bold">{e.credit > 0 ? e.credit.toLocaleString() : '—'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50 border-t-2 border-slate-300 font-black">
                <tr>
                  <td colSpan={2} className="p-2 text-right">Total Balanced Voucher</td>
                  <td className="p-2 text-right">৳ {previewVoucher.totalDebit.toLocaleString()}</td>
                  <td className="p-2 text-right">৳ {previewVoucher.totalCredit.toLocaleString()}</td>
                </tr>
              </tfoot>
            </table>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-6 sm:pt-8 text-center">
              <div className="border-t border-slate-400 pt-1">
                <p className="font-bold">{previewVoucher.preparedBy}</p>
                <p className="text-[10px] text-slate-500">Prepared By (Maker)</p>
              </div>
              <div className="border-t border-slate-400 pt-1">
                <p className="font-bold">{previewVoucher.approvedBy || 'Pending'}</p>
                <p className="text-[10px] text-slate-500">Approved By (Checker)</p>
              </div>
              <div className="border-t border-slate-400 pt-1">
                <p className="font-bold">Receiver / Payee</p>
                <p className="text-[10px] text-slate-500">Signature</p>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </AppLayout>
  );
}
