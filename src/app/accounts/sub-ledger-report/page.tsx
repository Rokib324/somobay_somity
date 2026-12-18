'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { downloadCsv } from '@/lib/export-csv';

interface MemberOption {
  _id: string;
  accountNo: string;
  name: string;
  mobile: string;
  branch: string;
}

interface DepositRow {
  _id: string;
  accountNo: string;
  type: string;
  balance: number;
  status: string;
  interestRate: number;
}

interface LoanRow {
  _id: string;
  loanNo: string;
  productName: string;
  principalAmount: number;
  interestAmount: number;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  status: string;
}

interface CollectionRow {
  _id: string;
  date: string;
  type: string;
  accountNo: string;
  amount: number;
  principalAmount?: number;
  interestAmount?: number;
  receiptNo?: string;
  paymentMethod?: string;
  collectedBy: string;
  notes?: string;
}

export default function SubLedgerReportPage() {
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [memberId, setMemberId] = useState('');
  const [member, setMember] = useState<MemberOption | null>(null);
  const [deposits, setDeposits] = useState<DepositRow[]>([]);
  const [loans, setLoans] = useState<LoanRow[]>([]);
  const [collections, setCollections] = useState<CollectionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchMemberLedger = useCallback(async (selectedId = memberId) => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({
        type: 'member-ledger',
        ...(selectedId ? { memberId: selectedId } : {}),
      }).toString();
      const res = await fetch(`/api/accounts/reports?${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load Member Sub-Ledger');
      setMembers(data.members || []);
      setMember(data.member || null);
      if (!selectedId && data.member?._id) {
        setMemberId(data.member._id);
      }
      setDeposits(data.deposits || []);
      setLoans(data.loans || []);
      setCollections(data.collections || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load Member Ledger');
    } finally {
      setLoading(false);
    }
  }, [memberId]);

  useEffect(() => {
    fetchMemberLedger('');
  }, []);

  const totalSavings = deposits.reduce((s, d) => s + (d.balance || 0), 0);
  const totalLoanDue = loans
    .filter((l) => ['active', 'disbursed', 'overdue'].includes(l.status))
    .reduce((s, l) => s + (l.dueAmount || 0), 0);

  const handleExport = () => {
    if (!member) return;
    downloadCsv(
      `member-ledger-${member.accountNo}.csv`,
      ['Date', 'Type', 'Account / Loan No', 'Receipt No', 'Amount', 'Principal', 'Interest', 'Method', 'Staff', 'Notes'],
      collections.map((c) => [
        new Date(c.date).toLocaleDateString(),
        c.type,
        c.accountNo,
        c.receiptNo || '',
        c.amount,
        c.principalAmount || 0,
        c.interestAmount || 0,
        c.paymentMethod || 'Cash',
        c.collectedBy,
        c.notes || '',
      ])
    );
  };

  return (
    <AppLayout>
      <PageHeader
        title="Member Sub-Ledger & Statement Report"
        subtitle="Unified member savings accounts, loan principal/interest tracking, and complete transaction history."
        breadcrumbs={[{ label: 'Accounts', href: '/accounts' }, { label: 'Member Ledger Report' }]}
        action={
          <div className="flex gap-2 print:hidden">
            <button
              onClick={handleExport}
              disabled={!member}
              className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold disabled:opacity-50"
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

      <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow mb-6 flex flex-wrap gap-3 items-center justify-between print:hidden">
        <div className="flex flex-wrap gap-3 items-center flex-1">
          <label className="text-xs font-bold text-slate-700">Select Member:</label>
          <select
            value={memberId}
            onChange={(e) => {
              setMemberId(e.target.value);
              fetchMemberLedger(e.target.value);
            }}
            className="w-full sm:min-w-[260px] flex-1 sm:max-w-md px-3 py-2 border border-slate-200 rounded-lg text-xs"
          >
            {members.map((m) => (
              <option key={m._id} value={m._id}>
                [{m.accountNo}] {m.name} — {m.mobile} ({m.branch})
              </option>
            ))}
          </select>
        </div>
        {member && (
          <div className="flex gap-4 text-xs">
            <span className="font-bold text-emerald-700">Total Savings: ৳ {totalSavings.toLocaleString()}</span>
            <span className="font-bold text-amber-700">Outstanding Loans: ৳ {totalLoanDue.toLocaleString()}</span>
          </div>
        )}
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
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
              <div className="p-4 border-b border-slate-100 bg-slate-50/50">
                <h3 className="font-bold text-slate-800 text-sm">Member Savings & Deposit Accounts ({deposits.length})</h3>
              </div>
              <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100/70 text-[10px] font-bold uppercase text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4">Saving ID</th>
                    <th className="py-2.5 px-4">Product Type</th>
                    <th className="py-2.5 px-4">Rate</th>
                    <th className="py-2.5 px-4 text-right">Balance</th>
                    <th className="py-2.5 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {deposits.length === 0 ? (
                    <tr><td colSpan={5} className="py-6 text-center text-slate-400">No savings accounts held.</td></tr>
                  ) : (
                    deposits.map((d) => (
                      <tr key={d._id}>
                        <td className="py-2.5 px-4 font-bold text-blue-700">{d.accountNo}</td>
                        <td className="py-2.5 px-4">{d.type}</td>
                        <td className="py-2.5 px-4">{d.interestRate}%</td>
                        <td className="py-2.5 px-4 text-right font-bold text-emerald-700">৳ {d.balance.toLocaleString()}</td>
                        <td className="py-2.5 px-4 capitalize">{d.status}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
              <div className="p-4 border-b border-slate-100 bg-slate-50/50">
                <h3 className="font-bold text-slate-800 text-sm">Member Loan Accounts ({loans.length})</h3>
              </div>
              <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100/70 text-[10px] font-bold uppercase text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4">Loan No</th>
                    <th className="py-2.5 px-4 text-right">Principal</th>
                    <th className="py-2.5 px-4 text-right">Interest</th>
                    <th className="py-2.5 px-4 text-right">Paid</th>
                    <th className="py-2.5 px-4 text-right">Due</th>
                    <th className="py-2.5 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loans.length === 0 ? (
                    <tr><td colSpan={6} className="py-6 text-center text-slate-400">No loan accounts held.</td></tr>
                  ) : (
                    loans.map((l) => (
                      <tr key={l._id}>
                        <td className="py-2.5 px-4 font-bold text-indigo-700">{l.loanNo}</td>
                        <td className="py-2.5 px-4 text-right">৳ {l.principalAmount.toLocaleString()}</td>
                        <td className="py-2.5 px-4 text-right">৳ {l.interestAmount.toLocaleString()}</td>
                        <td className="py-2.5 px-4 text-right text-emerald-700 font-semibold">৳ {l.paidAmount.toLocaleString()}</td>
                        <td className="py-2.5 px-4 text-right text-amber-700 font-bold">৳ {l.dueAmount.toLocaleString()}</td>
                        <td className="py-2.5 px-4 capitalize">{l.status}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
            <div className="p-4 border-b border-slate-100 bg-slate-50/50">
              <h3 className="font-bold text-slate-800 text-sm">
                Chronological Member Transaction Ledger ({collections.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100/70 border-b border-slate-200 text-slate-600 uppercase text-[10px] font-bold">
                  <tr>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Receipt / Ref</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Account / Loan</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4 text-right">Principal</th>
                    <th className="py-3 px-4 text-right">Interest</th>
                    <th className="py-3 px-4">Method & Collector</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {collections.length === 0 ? (
                    <tr><td colSpan={8} className="py-8 text-center text-slate-400">No transaction records for this member.</td></tr>
                  ) : (
                    collections.map((c) => (
                      <tr key={c._id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 text-slate-500">{new Date(c.date).toLocaleDateString()}</td>
                        <td className="py-2.5 px-4 font-mono font-bold text-blue-700">{c.receiptNo || '—'}</td>
                        <td className="py-2.5 px-4 capitalize font-semibold">{c.type.replace('_', ' ')}</td>
                        <td className="py-2.5 px-4 font-semibold">{c.accountNo}</td>
                        <td className="py-2.5 px-4 text-right font-black text-slate-900">৳ {c.amount.toLocaleString()}</td>
                        <td className="py-2.5 px-4 text-right text-slate-600">
                          {c.principalAmount ? `৳ ${c.principalAmount.toLocaleString()}` : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right text-emerald-700">
                          {c.interestAmount ? `৳ ${c.interestAmount.toLocaleString()}` : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-slate-500">
                          {c.paymentMethod || 'Cash'} • {c.collectedBy}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
