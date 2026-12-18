'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { useAuth } from '@/contexts/AuthContext';
import { hasMinRole } from '@/lib/auth-shared';
import { printWithdrawalSlip, type PrintableWithdrawalSlipData } from '@/lib/withdrawal-slip';
import Link from 'next/link';

interface WithdrawalRecord extends PrintableWithdrawalSlipData {
  _id: string;
  appliedById?: string;
}

export default function WithdrawalListPage() {
  const { user } = useAuth();
  const canApproveReject = user ? hasMinRole(user.role, 'Branch Manager') : false;

  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'pending' | 'history'>('pending');
  const [searchText, setSearchText] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [stats, setStats] = useState({ pendingCount: 0, approvedCount: 0, rejectedCount: 0, cancelledCount: 0 });

  const fetchWithdrawals = useCallback(async (q = searchText) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('search', q.trim());
      const res = await fetch(`/api/savings/withdrawals?${params.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      setWithdrawals(data.withdrawals || []);
      if (data.stats) setStats(data.stats);
    } finally {
      setLoading(false);
    }
  }, [searchText]);

  useEffect(() => {
    fetchWithdrawals('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDecision = async (w: WithdrawalRecord, action: 'Approve' | 'Reject' | 'Cancel') => {
    let rejectionReason = '';
    if (action === 'Reject') {
      const promptRes = window.prompt('Please enter reason for rejecting this withdrawal:');
      if (promptRes === null) return;
      rejectionReason = promptRes || 'Rejected by management';
    } else if (action === 'Cancel') {
      const confirmCancel = window.confirm(`Cancel pending withdrawal requisition ${w.requestNo}? No funds were deducted.`);
      if (!confirmCancel) return;
      rejectionReason = 'Cancelled prior to approval';
    } else {
      const confirmApprove = window.confirm(
        `Approve & disburse ${w.requestNo} (৳ ${w.amount.toLocaleString()} for ${w.memberName})? Balance will be updated atomically.`
      );
      if (!confirmApprove) return;
    }

    setProcessingId(w._id);
    try {
      const res = await fetch('/api/savings/withdrawals', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: w._id,
          action,
          rejectionReason,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        alert(data.error || `Failed to ${action.toLowerCase()} withdrawal`);
        return;
      }

      alert(data.message || `Withdrawal ${action.toLowerCase()}d successfully!`);
      fetchWithdrawals(searchText);
    } catch {
      alert('Network error while processing request');
    } finally {
      setProcessingId(null);
    }
  };

  const pendingList = withdrawals.filter((w) => w.status === 'Pending');
  const historyList = withdrawals.filter((w) => w.status !== 'Pending');

  return (
    <AppLayout>
      <PageHeader
        title="Savings Withdrawal Requisitions & History"
        subtitle="Manage withdrawal approvals, cancel pending requisitions, verify remaining balances, and print official withdrawal slips."
        breadcrumbs={[{ label: 'Savings', href: '/savings/deposits' }, { label: 'Withdrawals' }]}
        action={
          <Link
            href="/savings/withdrawals/apply"
            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg shadow-sm transition-colors flex items-center gap-1.5"
          >
            <i className="fa-solid fa-plus-circle"></i>
            New Withdrawal Requisition
          </Link>
        }
      />

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex justify-between items-center">
          <div>
            <span className="text-[11px] font-bold uppercase text-amber-700 block">Pending Approval</span>
            <span className="text-xl font-black text-amber-900">{stats.pendingCount}</span>
          </div>
          <i className="fa-solid fa-hourglass-half text-amber-500 text-lg"></i>
        </div>

        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex justify-between items-center">
          <div>
            <span className="text-[11px] font-bold uppercase text-emerald-700 block">Approved &amp; Paid</span>
            <span className="text-xl font-black text-emerald-900">{stats.approvedCount}</span>
          </div>
          <i className="fa-solid fa-check-double text-emerald-500 text-lg"></i>
        </div>

        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex justify-between items-center">
          <div>
            <span className="text-[11px] font-bold uppercase text-rose-700 block">Rejected</span>
            <span className="text-xl font-black text-rose-900">{stats.rejectedCount}</span>
          </div>
          <i className="fa-solid fa-ban text-rose-500 text-lg"></i>
        </div>

        <div className="p-4 bg-slate-100 border border-slate-200 rounded-xl flex justify-between items-center">
          <div>
            <span className="text-[11px] font-bold uppercase text-slate-600 block">Cancelled</span>
            <span className="text-xl font-black text-slate-800">{stats.cancelledCount}</span>
          </div>
          <i className="fa-solid fa-circle-xmark text-slate-400 text-lg"></i>
        </div>
      </div>

      {/* Tabs + Search */}
      <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-3 gap-3">
          <div className="flex gap-5">
            <button
              type="button"
              onClick={() => setActiveTab('pending')}
              className={`py-2 text-xs font-extrabold flex items-center gap-2 border-b-2 transition-all ${
                activeTab === 'pending' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <i className="fa-solid fa-clipboard-check"></i>
              Pending Requisitions ({pendingList.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`py-2 text-xs font-extrabold flex items-center gap-2 border-b-2 transition-all ${
                activeTab === 'history' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <i className="fa-solid fa-clock-rotate-left"></i>
              Withdrawal History ({historyList.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') fetchWithdrawals(searchText);
              }}
              placeholder="Search WR-..., member, account..."
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs bg-white w-56"
            />
            <button
              type="button"
              onClick={() => fetchWithdrawals(searchText)}
              className="px-3 py-1.5 bg-slate-800 text-white rounded-lg text-xs font-bold"
            >
              Search
            </button>
          </div>
        </div>

        <div className="p-6">
          {loading ? (
            <div className="flex items-center justify-center h-48">
              <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : activeTab === 'pending' ? (
            pendingList.length === 0 ? (
              <div className="text-center py-12 text-slate-400 text-xs">
                <i className="fa-solid fa-circle-check text-3xl mb-2 text-emerald-400 block"></i>
                All clear! No pending withdrawal requisitions awaiting approval.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px]">
                      <th className="py-3 px-3">Req No</th>
                      <th className="py-3 px-3">Member &amp; ID</th>
                      <th className="py-3 px-3">Account &amp; Method</th>
                      <th className="py-3 px-3 text-right">Balance / Rem.</th>
                      <th className="py-3 px-3 text-right">Withdrawal</th>
                      <th className="py-3 px-3">Reason / Requester</th>
                      <th className="py-3 px-3 text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pendingList.map((w) => {
                      const isSelfSubmitted =
                        Boolean(w.appliedById) &&
                        Boolean(user?.id) &&
                        String(w.appliedById) === String(user?.id) &&
                        !['Chairman', 'Super Admin'].includes(user?.role || '');
                      return (
                        <tr key={w._id} className="hover:bg-slate-50 transition-colors">
                          <td className="py-3 px-3 font-mono font-bold text-blue-600">{w.requestNo}</td>
                          <td className="py-3 px-3">
                            <span className="font-bold text-slate-900 block">{w.memberName}</span>
                            <span className="text-[10px] text-slate-500 font-mono">{w.memberAccountNo}</span>
                          </td>
                          <td className="py-3 px-3">
                            <span className="font-semibold text-slate-800 block">
                              {w.accountNo} ({w.schemeType})
                            </span>
                            <span className="text-[10px] text-indigo-600 font-semibold">
                              {w.paymentMethod || 'Cash'}
                              {w.paymentReference ? ` • ${w.paymentReference}` : ''}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono">
                            <span className="font-bold text-slate-700 block">
                              ৳ {w.availableBalance.toLocaleString()}
                            </span>
                            <span className="text-[10px] text-emerald-700">
                              Rem: ৳ {(w.remainingBalance ?? Math.max(0, w.availableBalance - w.amount)).toLocaleString()}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-black text-rose-600 text-sm">
                            ৳ {w.amount.toLocaleString()}
                          </td>
                          <td className="py-3 px-3 text-slate-600 max-w-xs">
                            <span className="block truncate">{w.reason}</span>
                            <span className="text-[10px] text-slate-400">
                              By: {w.appliedBy} ({new Date(w.date).toLocaleDateString()})
                            </span>
                          </td>
                          <td className="py-3 px-3 text-center">
                            <div className="flex flex-wrap justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => printWithdrawalSlip(w)}
                                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] rounded-md"
                                title="Print Pending Withdrawal Slip"
                              >
                                <i className="fa-solid fa-print mr-1"></i>
                                Slip
                              </button>
                              {canApproveReject && !isSelfSubmitted && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleDecision(w, 'Approve')}
                                    disabled={processingId === w._id}
                                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] rounded-md shadow-xs disabled:opacity-50"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDecision(w, 'Reject')}
                                    disabled={processingId === w._id}
                                    className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-[11px] rounded-md disabled:opacity-50"
                                  >
                                    Reject
                                  </button>
                                </>
                              )}
                              {isSelfSubmitted && (
                                <span className="text-[10px] px-2 py-1 bg-amber-50 text-amber-800 border border-amber-200 rounded font-semibold">
                                  Needs Peer Approval
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDecision(w, 'Cancel')}
                                disabled={processingId === w._id}
                                className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 font-bold text-[11px] rounded-md disabled:opacity-50"
                              >
                                Cancel
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : historyList.length === 0 ? (
            <div className="text-center py-12 text-slate-400 text-xs">
              No processed withdrawal history found.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px]">
                    <th className="py-3 px-3">Req No</th>
                    <th className="py-3 px-3">Date</th>
                    <th className="py-3 px-3">Member</th>
                    <th className="py-3 px-3">Account &amp; Method</th>
                    <th className="py-3 px-3 text-right">Amount</th>
                    <th className="py-3 px-3">Processed By</th>
                    <th className="py-3 px-3 text-center">Status</th>
                    <th className="py-3 px-3 text-center">Slip</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {historyList.map((w) => (
                    <tr key={w._id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-3 font-mono font-bold text-slate-700">{w.requestNo}</td>
                      <td className="py-3 px-3 text-slate-500">{new Date(w.date).toLocaleDateString()}</td>
                      <td className="py-3 px-3">
                        <span className="font-semibold text-slate-900 block">{w.memberName}</span>
                        <span className="text-[10px] font-mono text-slate-400">{w.memberAccountNo}</span>
                      </td>
                      <td className="py-3 px-3">
                        <span className="text-slate-800 font-medium block">
                          {w.accountNo} ({w.schemeType})
                        </span>
                        <span className="text-[10px] text-slate-400">{w.paymentMethod || 'Cash'}</span>
                      </td>
                      <td className="py-3 px-3 text-right font-black text-rose-600 font-mono">
                        ৳ {w.amount.toLocaleString()}
                      </td>
                      <td className="py-3 px-3 text-slate-600">
                        {w.status === 'Cancelled' ? w.cancelledBy || w.appliedBy : w.approvedBy || 'Authorized Manager'}
                        {w.rejectionReason && (
                          <span className="text-[10px] text-rose-600 block italic">({w.rejectionReason})</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <Badge
                          variant={
                            w.status === 'Approved' ? 'success' : w.status === 'Cancelled' ? 'neutral' : 'danger'
                          }
                        >
                          {w.status}
                        </Badge>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => printWithdrawalSlip(w)}
                          className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] rounded-md inline-flex items-center gap-1"
                          title="Print Official Withdrawal Slip"
                        >
                          <i className="fa-solid fa-print text-[10px]"></i>
                          Slip
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  );
}
