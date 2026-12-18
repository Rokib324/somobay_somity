'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/contexts/AuthContext';
import {
  computeDepositAdvanceProjection,
  computeLoanAdvanceProjection,
  type AdvanceAccountCategory,
  type AdvanceProjectionResult,
} from '@/lib/advance-calculator';
import { printAdvanceCollectionSlip, type AdvanceReceiptData } from '@/lib/advance-slip';
import type { DepositAccount, LoanAccount } from '@/types';
import Link from 'next/link';

interface MemberHit {
  _id: string;
  accountNo: string;
  name: string;
  mobile: string;
  branch: string;
  photo?: string;
  totalDeposit: number;
  totalLoan: number;
  accounts?: DepositAccount[];
  loans?: LoanAccount[];
}

interface SelectableAdvanceAccount {
  key: string; // `${category}:${accountId}`
  category: AdvanceAccountCategory;
  accountId: string;
  accountNo: string;
  title: string;
  frequency: string;
  installmentAmount: number;
  balanceOrDue: number;
  rawLoan?: LoanAccount;
  rawDeposit?: DepositAccount;
}

const PAYMENT_METHODS = [
  'Cash',
  'bKash',
  'Nagad',
  'Rocket',
  'Bank Transfer',
  'Card/POS',
  'Other Digital Payment',
] as const;

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ADV-${crypto.randomUUID()}`;
  }
  return `ADV-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function AdvanceCollectionPage() {
  const { user } = useAuth();

  const [clockTick, setClockTick] = useState<Date>(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setClockTick(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  // §10.1 Member Search
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<MemberHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedMember, setSelectedMember] = useState<MemberHit | null>(null);

  // Loaded Member Accounts
  const [loans, setLoans] = useState<LoanAccount[]>([]);
  const [savingsAccounts, setSavingsAccounts] = useState<DepositAccount[]>([]);
  const [dpsAccounts, setDpsAccounts] = useState<DepositAccount[]>([]);
  const [loadingMemberData, setLoadingMemberData] = useState(false);

  // §10.7 & §10.8 Last Advance Collection & Account-Wise History
  const [lastAdvance, setLastAdvance] = useState<AdvanceReceiptData | null>(null);
  const [memberHistory, setMemberHistory] = useState<AdvanceReceiptData[]>([]);
  const [globalHistory, setGlobalHistory] = useState<AdvanceReceiptData[]>([]);

  // §10.2 & §10.3 Selected Accounts & Amounts
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [amountMap, setAmountMap] = useState<Record<string, string>>({});
  const [paymentMethod, setPaymentMethod] = useState<string>('Cash');
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('');

  // §10.9 Confirmation & Receipt
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createIdempotencyKey());
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmedReceipt, setConfirmedReceipt] = useState<
    (AdvanceReceiptData & { smsResult?: { delivered: boolean; status: string; phone: string; providerNote?: string } }) | null
  >(null);

  const loadGlobalHistory = useCallback(async () => {
    try {
      const res = await fetch('/api/collections/advance?limit=15', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setGlobalHistory(data.advances || []);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadGlobalHistory();
  }, [loadGlobalHistory]);

  // Debounced search
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q || selectedMember) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/members/search?q=${encodeURIComponent(q)}&status=active`);
        if (res.ok) {
          const data = await res.json();
          setSearchResults(data.members || []);
        }
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery, selectedMember]);

  const loadMemberAdvanceContext = useCallback(async (memberId: string, preserveSelections = false) => {
    setLoadingMemberData(true);
    try {
      const res = await fetch(`/api/collections/advance?memberId=${memberId}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) return;

      const lnList: LoanAccount[] = data.loans || [];
      const savList: DepositAccount[] = data.savingsAccounts || [];
      const dpsList: DepositAccount[] = data.dpsAccounts || [];

      setLoans(lnList);
      setSavingsAccounts(savList);
      setDpsAccounts(dpsList);
      setLastAdvance(data.lastAdvanceCollection || null);
      setMemberHistory(data.advanceHistory || []);

      if (data.member) {
        setSelectedMember((prev) =>
          prev
            ? {
                ...prev,
                totalDeposit: data.member.totalDeposit,
                totalLoan: data.member.totalLoan,
              }
            : prev
        );
      }

      if (!preserveSelections) {
        const nextAmounts: Record<string, string> = {};
        const nextSelected = new Set<string>();
        lnList.forEach((l) => {
          const idVal = String(l._id || l.id);
          const key = `Loan:${idVal}`;
          nextAmounts[key] = String(l.installmentAmount || '');
          if (nextSelected.size === 0) nextSelected.add(key);
        });
        savList.forEach((s) => {
          const idVal = String(s._id || s.id);
          const key = `Savings:${idVal}`;
          nextAmounts[key] = String(s.amount || '');
        });
        dpsList.forEach((d) => {
          const idVal = String(d._id || d.id);
          const key = `DPS:${idVal}`;
          nextAmounts[key] = String(d.amount || '');
        });
        setAmountMap(nextAmounts);
        setSelectedKeys(nextSelected);
      }
    } finally {
      setLoadingMemberData(false);
    }
  }, []);

  const handleSelectMember = (m: MemberHit) => {
    setErrorMsg('');
    setConfirmedReceipt(null);
    setSelectedMember(m);
    setSearchQuery(`${m.name} (${m.accountNo})`);
    setSearchResults([]);
    setIdempotencyKey(createIdempotencyKey());
    loadMemberAdvanceContext(m._id);
  };

  // Unified selectable account entries across Loan, Savings, DPS
  const allAccounts: SelectableAdvanceAccount[] = useMemo(() => {
    const list: SelectableAdvanceAccount[] = [];
    loans.forEach((l) => {
      const aid = String(l._id || l.id);
      list.push({
        key: `Loan:${aid}`,
        category: 'Loan',
        accountId: aid,
        accountNo: l.loanNo,
        title: l.productName,
        frequency: l.installmentType || 'Monthly',
        installmentAmount: Number(l.installmentAmount) || 0,
        balanceOrDue: Number(l.dueAmount) || 0,
        rawLoan: l,
      });
    });
    savingsAccounts.forEach((s) => {
      const aid = String(s._id || s.id);
      list.push({
        key: `Savings:${aid}`,
        category: 'Savings',
        accountId: aid,
        accountNo: s.accountNo,
        title: s.type,
        frequency: s.installmentFrequency || 'Monthly',
        installmentAmount: Number(s.amount) || 0,
        balanceOrDue: Number(s.balance) || 0,
        rawDeposit: s,
      });
    });
    dpsAccounts.forEach((d) => {
      const aid = String(d._id || d.id);
      list.push({
        key: `DPS:${aid}`,
        category: 'DPS',
        accountId: aid,
        accountNo: d.accountNo,
        title: d.type,
        frequency: d.installmentFrequency || 'Monthly',
        installmentAmount: Number(d.amount) || 0,
        balanceOrDue: Number(d.balance) || 0,
        rawDeposit: d,
      });
    });
    return list;
  }, [loans, savingsAccounts, dpsAccounts]);

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // §10.4 Independent Advance Projections per Selected Account
  const projections: Array<{ entry: SelectableAdvanceAccount; projection: AdvanceProjectionResult }> = useMemo(() => {
    return allAccounts
      .filter((entry) => selectedKeys.has(entry.key))
      .map((entry) => {
        const rawAmt = parseFloat(amountMap[entry.key] || '0');
        const amt = Number.isFinite(rawAmt) && rawAmt > 0 ? rawAmt : 0;
        const projection =
          entry.category === 'Loan' && entry.rawLoan
            ? computeLoanAdvanceProjection(entry.rawLoan, amt)
            : computeDepositAdvanceProjection(entry.rawDeposit!, amt);
        return { entry, projection };
      });
  }, [allAccounts, selectedKeys, amountMap]);

  const totalCollection = useMemo(() => {
    return projections.reduce((s, p) => s + p.projection.paymentAmount, 0);
  }, [projections]);

  const loanExceededItem = useMemo(() => {
    return projections.find((p) => {
      if (p.entry.category !== 'Loan') return false;
      const entered = parseFloat(amountMap[p.entry.key] || '0') || 0;
      return entered > p.entry.balanceOrDue;
    });
  }, [projections, amountMap]);

  const handleOpenConfirm = () => {
    setErrorMsg('');
    if (!selectedMember) {
      setErrorMsg('Please search and select a member first.');
      return;
    }
    if (projections.length === 0) {
      setErrorMsg('Select at least one Loan, Savings, or DPS account.');
      return;
    }
    const zeroItem = projections.find((p) => (parseFloat(amountMap[p.entry.key] || '0') || 0) <= 0);
    if (zeroItem) {
      setErrorMsg(`Enter a positive advance amount for ${zeroItem.entry.title} (${zeroItem.entry.accountNo}).`);
      return;
    }
    if (loanExceededItem) {
      setErrorMsg(
        `Advance amount for Loan ${loanExceededItem.entry.accountNo} exceeds total remaining due (৳ ${loanExceededItem.entry.balanceOrDue.toLocaleString()}).`
      );
      return;
    }
    if (paymentMethod !== 'Cash' && !paymentReference.trim()) {
      setErrorMsg(`Please enter a Transaction / Reference ID for ${paymentMethod}.`);
      return;
    }
    setShowConfirmModal(true);
  };

  const handleConfirmAndSave = async () => {
    if (!selectedMember) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/collections/advance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberId: selectedMember._id,
          items: projections.map(({ entry }) => ({
            category: entry.category,
            accountId: entry.accountId,
            paymentAmount: parseFloat(amountMap[entry.key] || '0'),
          })),
          paymentMethod,
          paymentReference: paymentMethod !== 'Cash' ? paymentReference.trim() : '',
          notes: notes.trim(),
          idempotencyKey,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to save advance collection.');
        setShowConfirmModal(false);
        return;
      }

      setShowConfirmModal(false);
      setConfirmedReceipt({ ...data.receipt, smsResult: data.smsResult });
      setIdempotencyKey(createIdempotencyKey());
      loadMemberAdvanceContext(selectedMember._id, false);
      loadGlobalHistory();
    } catch {
      setErrorMsg('Network error while posting advance collection.');
      setShowConfirmModal(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setConfirmedReceipt(null);
    setSelectedMember(null);
    setLoans([]);
    setSavingsAccounts([]);
    setDpsAccounts([]);
    setSelectedKeys(new Set());
    setAmountMap({});
    setLastAdvance(null);
    setMemberHistory([]);
    setSearchQuery('');
    setPaymentMethod('Cash');
    setPaymentReference('');
    setNotes('');
    setErrorMsg('');
    setIdempotencyKey(createIdempotencyKey());
  };

  const renderCategorySection = (category: AdvanceAccountCategory, list: SelectableAdvanceAccount[], badgeVariant: 'warning' | 'success' | 'purple') => {
    if (list.length === 0) return null;
    return (
      <div className="space-y-2.5">
        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-2">
          <Badge variant={badgeVariant}>{category}</Badge>
          <span>{category === 'Loan' ? 'Active Loan Accounts' : category === 'DPS' ? 'DPS / SDPS Accounts' : 'Savings / DFS Accounts'} ({list.length})</span>
        </h4>

        {list.map((entry) => {
          const checked = selectedKeys.has(entry.key);
          const projWrap = projections.find((p) => p.entry.key === entry.key);
          const proj = projWrap?.projection;
          const enteredRaw = amountMap[entry.key] ?? '';

          return (
            <div
              key={entry.key}
              className={`p-4 rounded-xl border transition-all ${
                checked ? 'bg-blue-50/40 border-blue-400 shadow-xs' : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <label className="flex items-start gap-3 cursor-pointer flex-1">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleKey(entry.key)}
                    className="mt-1 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <div className="text-xs space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-extrabold text-slate-900 text-sm">{entry.title}</span>
                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200">
                        {entry.accountNo}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700">
                        {entry.frequency} Cycle
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-4 gap-y-0.5">
                      <span>
                        Installment: <strong>৳ {entry.installmentAmount.toLocaleString()}</strong>
                      </span>
                      <span>
                        {entry.category === 'Loan' ? 'Remaining Due:' : 'Current Balance:'}{' '}
                        <strong className={entry.category === 'Loan' ? 'text-rose-600' : 'text-emerald-700'}>
                          ৳ {entry.balanceOrDue.toLocaleString()}
                        </strong>
                      </span>
                    </div>
                  </div>
                </label>

                {checked && (
                  <div className="sm:w-64 shrink-0 space-y-1.5">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-bold text-slate-600">Advance Payment (৳) *</span>
                      <div className="flex gap-1">
                        {[1, 3, 6].map((mult) =>
                          entry.installmentAmount > 0 ? (
                            <button
                              key={mult}
                              type="button"
                              onClick={() => {
                                const val =
                                  entry.category === 'Loan'
                                    ? Math.min(entry.balanceOrDue, entry.installmentAmount * mult)
                                    : entry.installmentAmount * mult;
                                setAmountMap((prev) => ({ ...prev, [entry.key]: String(val) }));
                              }}
                              className="px-1.5 py-0.5 bg-blue-100 hover:bg-blue-200 text-blue-800 font-bold rounded"
                            >
                              {mult}×
                            </button>
                          ) : null
                        )}
                      </div>
                    </div>
                    <input
                      type="number"
                      min={1}
                      max={entry.category === 'Loan' ? entry.balanceOrDue : undefined}
                      step="any"
                      value={enteredRaw}
                      onChange={(e) => setAmountMap((prev) => ({ ...prev, [entry.key]: e.target.value }))}
                      placeholder="Enter BDT amount"
                      className="w-full px-3 py-2 bg-white border border-blue-300 rounded-lg text-sm font-black text-blue-800 font-mono focus:outline-none focus:ring-2 focus:ring-blue-400"
                    />
                  </div>
                )}
              </div>

              {/* §10.4 Independent Advance Calculation Output per Account */}
              {checked && proj && (
                <div className="mt-3 pt-3 border-t border-blue-200/70 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px]">
                  <div className="bg-white px-2.5 py-1.5 rounded-lg border border-blue-100">
                    <span className="text-[10px] text-slate-400 block">Installments Covered</span>
                    <strong className="text-blue-700">{proj.durationLabel}</strong>
                  </div>
                  <div className="bg-white px-2.5 py-1.5 rounded-lg border border-blue-100">
                    <span className="text-[10px] text-slate-400 block">Advance Start Date</span>
                    <strong className="text-slate-800">{proj.advanceStartDate.toLocaleDateString()}</strong>
                  </div>
                  <div className="bg-white px-2.5 py-1.5 rounded-lg border border-emerald-200">
                    <span className="text-[10px] text-emerald-600 block">Paid Up To</span>
                    <strong className="text-emerald-800">{proj.newPaidUpDate.toLocaleDateString()}</strong>
                  </div>
                  <div className="bg-white px-2.5 py-1.5 rounded-lg border border-blue-100">
                    <span className="text-[10px] text-slate-400 block">Next Due Date</span>
                    <strong className="text-slate-900">{proj.nextDueDate.toLocaleDateString()}</strong>
                  </div>

                  {entry.category === 'Loan' && (
                    <div className="col-span-2 sm:col-span-4 bg-amber-50/80 border border-amber-200 px-3 py-1.5 rounded-lg flex flex-wrap justify-between items-center gap-2">
                      <span className="font-bold text-amber-900">
                        Principal vs Interest Split:
                      </span>
                      <div className="flex gap-4 font-mono">
                        <span>
                          Principal: <strong className="text-slate-900">৳ {(proj.principalPortion || 0).toLocaleString()}</strong>
                        </span>
                        <span>
                          Interest: <strong className="text-amber-700">৳ {(proj.interestPortion || 0).toLocaleString()}</strong>
                        </span>
                        <span>
                          Remaining Loan Due: <strong className="text-rose-700">৳ {proj.newBalanceOrDue.toLocaleString()}</strong>
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <AppLayout>
      <PageHeader
        title="Multi-Account Advance Collection"
        subtitle="Receive advance payments across Loan, Savings, and DPS accounts with independent paid-up date calculation and principal/interest accounting."
        breadcrumbs={[
          { label: 'Collections', href: '/collections' },
          { label: 'Advance Collections' },
        ]}
        action={
          <Link
            href="/collections"
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg"
          >
            Centralized Collections
          </Link>
        }
      />

      {errorMsg && (
        <div className="mb-5 p-4 bg-rose-50 border border-rose-300 text-rose-800 rounded-xl text-xs font-bold flex items-center gap-2 max-w-6xl mx-auto">
          <i className="fa-solid fa-circle-exclamation text-rose-600 text-base"></i>
          <span>{errorMsg}</span>
        </div>
      )}

      {/* §10.6 & §10.9 Post-Save Confirmed Advance Slip Card */}
      {confirmedReceipt && (
        <div className="mb-6 max-w-6xl mx-auto bg-white rounded-xl border-2 border-blue-500 p-6 card-shadow space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-blue-100 pb-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-full bg-blue-600 text-white flex items-center justify-center text-xl shrink-0">
                <i className="fa-solid fa-check-double"></i>
              </div>
              <div>
                <span className="text-[11px] font-bold uppercase text-blue-600 block">
                  Advance Collection Saved &amp; Schedules Updated
                </span>
                <h2 className="text-lg font-black text-slate-900">
                  Receipt #{confirmedReceipt.receiptNo} — Total Collected: ৳ {confirmedReceipt.totalAmount.toLocaleString()}
                </h2>
                <p className="text-xs text-slate-500">
                  {confirmedReceipt.memberName} ({confirmedReceipt.memberAccountNo}) • Collector:{' '}
                  <strong>{confirmedReceipt.collectorName}</strong> •{' '}
                  {new Date(confirmedReceipt.collectionDate).toLocaleString()}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                onClick={() => printAdvanceCollectionSlip(confirmedReceipt)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg shadow-sm flex items-center gap-1.5"
              >
                <i className="fa-solid fa-print"></i>
                Print Advance Slip
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg shadow-sm flex items-center gap-1.5"
              >
                <i className="fa-solid fa-plus"></i>
                New Advance Collection
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] text-slate-600 uppercase font-bold">
                  <th className="py-2 px-3">Account</th>
                  <th className="py-2 px-3">Coverage Period</th>
                  <th className="py-2 px-3">Paid Up To → Next Due</th>
                  <th className="py-2 px-3 text-right">Principal / Interest</th>
                  <th className="py-2 px-3 text-right">Paid (৳)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {confirmedReceipt.items.map((item, idx) => (
                  <tr key={idx}>
                    <td className="py-2 px-3">
                      <span className="font-bold text-slate-900">{item.category}</span> — {item.accountTitle}
                      <span className="font-mono text-[10px] text-slate-400 block">{item.accountNo}</span>
                    </td>
                    <td className="py-2 px-3 font-semibold text-blue-700">{item.durationLabel}</td>
                    <td className="py-2 px-3">
                      <strong className="text-emerald-700">{new Date(item.newPaidUpDate).toLocaleDateString()}</strong>{' '}
                      <span className="text-slate-400">→</span>{' '}
                      <span className="text-slate-700">{new Date(item.nextDueDate).toLocaleDateString()}</span>
                    </td>
                    <td className="py-2 px-3 text-right text-[11px] font-mono">
                      {item.category === 'Loan'
                        ? `P: ৳${(item.principalPortion || 0).toLocaleString()} / I: ৳${(item.interestPortion || 0).toLocaleString()}`
                        : `New Bal: ৳${item.newBalanceOrDue.toLocaleString()}`}
                    </td>
                    <td className="py-2 px-3 text-right font-black text-blue-700 font-mono">
                      ৳ {item.paymentAmount.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {confirmedReceipt.smsResult && (
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-900">
              <i className="fa-solid fa-comment-sms mr-1.5"></i>
              <strong>SMS Notification ({confirmedReceipt.smsResult.status}):</strong> Sent to{' '}
              <span className="font-mono font-bold">{confirmedReceipt.smsResult.phone}</span>
              {confirmedReceipt.smsResult.providerNote ? ` — ${confirmedReceipt.smsResult.providerNote}` : ''}
            </div>
          )}
        </div>
      )}

      {/* Main Two-Column Advance Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 max-w-6xl mx-auto">
        <div className="lg:col-span-2 space-y-6">
          {/* 1. Member Search (§10.1) */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className="font-extrabold text-slate-900 text-sm">
                1. Member Search (Member ID, Savings Account ID, Name, or Mobile)
              </h3>
              {selectedMember && (
                <button type="button" onClick={handleReset} className="text-xs font-bold text-rose-600 hover:underline">
                  Change Member
                </button>
              )}
            </div>

            {!selectedMember ? (
              <div className="relative">
                <div className="relative">
                  <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search Member ID (AC-...), Saving Account ID (DEP-...), Loan No (LN-...), Name, or Mobile..."
                    className="w-full pl-9 pr-9 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-400"
                  />
                  {searching && (
                    <i className="fa-solid fa-spinner fa-spin absolute right-3 top-1/2 -translate-y-1/2 text-blue-600 text-xs"></i>
                  )}
                </div>

                {searchQuery.trim().length > 0 && (
                  <div className="mt-1.5 border border-slate-200 rounded-xl bg-white shadow-lg max-h-64 overflow-y-auto divide-y divide-slate-100">
                    {searchResults.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-400">
                        {searching ? 'Searching active members...' : 'No active member matched your search.'}
                      </div>
                    ) : (
                      searchResults.map((m) => (
                        <button
                          key={m._id}
                          type="button"
                          onClick={() => handleSelectMember(m)}
                          className="w-full p-3 text-left hover:bg-blue-50/70 transition-colors flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-full bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0 text-xs font-bold text-slate-600">
                              {m.photo ? (
                                <img src={m.photo} alt={m.name} className="w-full h-full object-cover" />
                              ) : (
                                m.name.slice(0, 2).toUpperCase()
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-xs text-slate-900">{m.name}</span>
                                <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-100">
                                  {m.accountNo}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 truncate">
                                Mobile: {m.mobile} • {m.branch} • {(m.loans?.length || 0)} loan(s), {(m.accounts?.length || 0)} deposit account(s)
                              </p>
                            </div>
                          </div>
                          <span className="text-xs font-bold text-blue-700 shrink-0">Select →</span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="p-4 bg-blue-50/50 border border-blue-200 rounded-xl flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-white border border-blue-300 overflow-hidden flex items-center justify-center font-bold text-blue-700 shrink-0">
                    {selectedMember.photo ? (
                      <img src={selectedMember.photo} alt={selectedMember.name} className="w-full h-full object-cover" />
                    ) : (
                      selectedMember.name.slice(0, 2).toUpperCase()
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-extrabold text-sm text-slate-900">{selectedMember.name}</h4>
                      <span className="font-mono text-[11px] font-bold bg-blue-600 text-white px-2 py-0.5 rounded">
                        {selectedMember.accountNo}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600">
                      Mobile: <strong>{selectedMember.mobile}</strong> • Branch: <strong>{selectedMember.branch}</strong>
                    </p>
                  </div>
                </div>
                <div className="flex gap-5 text-right">
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Total Savings</span>
                    <span className="font-black text-emerald-700 font-mono">
                      ৳ {(selectedMember.totalDeposit || 0).toLocaleString()}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Loan Outstanding</span>
                    <span className="font-black text-rose-600 font-mono">
                      ৳ {(selectedMember.totalLoan || 0).toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 2. Select Collection Accounts & Amounts (§10.2 & §10.3 & §10.4) */}
          {selectedMember && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div>
                  <h3 className="font-extrabold text-slate-900 text-sm">
                    2. Select Accounts for Advance Collection (Loan / Savings / DPS)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Each account calculates paid-up dates and installment durations independently based on its own schedule and frequency.
                  </p>
                </div>
              </div>

              {loadingMemberData ? (
                <div className="py-10 text-center text-xs text-slate-400">Loading member accounts...</div>
              ) : allAccounts.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  This member has no active Loan, Savings, or DPS accounts available for advance collection.
                </div>
              ) : (
                <div className="space-y-6">
                  {renderCategorySection(
                    'Loan',
                    allAccounts.filter((a) => a.category === 'Loan'),
                    'warning'
                  )}
                  {renderCategorySection(
                    'Savings',
                    allAccounts.filter((a) => a.category === 'Savings'),
                    'success'
                  )}
                  {renderCategorySection(
                    'DPS',
                    allAccounts.filter((a) => a.category === 'DPS'),
                    'purple'
                  )}
                </div>
              )}
            </div>
          )}

          {/* 3. Payment Method */}
          {selectedMember && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-4 text-xs">
              <h3 className="font-extrabold text-slate-900 text-sm border-b border-slate-100 pb-2.5">
                3. Payment Method &amp; Reference
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {PAYMENT_METHODS.map((pm) => (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => setPaymentMethod(pm)}
                    className={`px-2.5 py-2 rounded-lg border font-bold text-[11px] transition-all ${
                      paymentMethod === pm
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {pm}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {paymentMethod !== 'Cash' && (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {paymentMethod} Reference / TrxID *
                    </label>
                    <input
                      type="text"
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                      placeholder="Enter MFS TrxID / Bank Slip No"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-semibold"
                    />
                  </div>
                )}
                <div className={paymentMethod === 'Cash' ? 'sm:col-span-2' : ''}>
                  <label className="block font-bold text-slate-700 mb-1">Advance Collection Remarks</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional notes"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 4. Last Advance Collection Details (§10.7) */}
          {selectedMember && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-4 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
                  <i className="fa-solid fa-clock-rotate-left text-blue-600"></i>
                  Last Advance Collection Details
                </h3>
                {lastAdvance && (
                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700">
                    {lastAdvance.receiptNo}
                  </span>
                )}
              </div>

              {!lastAdvance ? (
                <p className="text-slate-400 py-3">No previous multi-account advance collection recorded for this member.</p>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 bg-slate-50 p-3 rounded-lg border border-slate-200">
                    <div>
                      <span className="text-[10px] text-slate-400 block">Date &amp; Time</span>
                      <strong className="text-slate-800">{new Date(lastAdvance.collectionDate).toLocaleString()}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Accounts Paid</span>
                      <strong className="text-slate-800">{lastAdvance.accountsCount}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Loan Total</span>
                      <strong className="text-amber-700 font-mono">৳ {lastAdvance.loanTotalAmount.toLocaleString()}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Savings Total</span>
                      <strong className="text-emerald-700 font-mono">৳ {lastAdvance.savingsTotalAmount.toLocaleString()}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">DPS Total</span>
                      <strong className="text-indigo-700 font-mono">৳ {lastAdvance.dpsTotalAmount.toLocaleString()}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Grand Total</span>
                      <strong className="text-blue-700 font-mono font-black">৳ {lastAdvance.totalAmount.toLocaleString()}</strong>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {lastAdvance.items.map((it, i) => (
                      <div key={i} className="px-3 py-2 bg-white border border-slate-200 rounded-lg flex flex-wrap justify-between items-center gap-2 text-[11px]">
                        <div>
                          <span className="font-bold text-slate-900">{it.category}: {it.accountTitle}</span>{' '}
                          <span className="font-mono text-slate-500">({it.accountNo})</span>
                        </div>
                        <div className="text-slate-600">
                          Start: <strong>{new Date(it.advanceStartDate).toLocaleDateString()}</strong> → Paid Up To:{' '}
                          <strong className="text-emerald-700">{new Date(it.newPaidUpDate).toLocaleDateString()}</strong>
                        </div>
                        <span className="font-bold font-mono text-blue-700">৳ {it.paymentAmount.toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 5. Account-wise Advance Collection History (§10.8) */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-3 text-xs">
            <h3 className="font-extrabold text-slate-900 text-sm border-b border-slate-100 pb-2">
              {selectedMember
                ? `Account-Wise Advance Collection History — ${selectedMember.name} (${memberHistory.length})`
                : `Recent Multi-Account Advance Collections (${globalHistory.length})`}
            </h3>

            {(selectedMember ? memberHistory : globalHistory).length === 0 ? (
              <p className="text-slate-400 py-4 text-center">No advance collection history recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] text-slate-600 uppercase font-bold">
                      <th className="py-2 px-3">Receipt No</th>
                      <th className="py-2 px-3">Date &amp; Time</th>
                      <th className="py-2 px-3">Member &amp; Accounts Covered</th>
                      <th className="py-2 px-3 text-right">Total</th>
                      <th className="py-2 px-3 text-center">Slip</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(selectedMember ? memberHistory : globalHistory).map((rec) => (
                      <tr key={rec.receiptNo} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono font-bold text-blue-600">{rec.receiptNo}</td>
                        <td className="py-2.5 px-3 text-slate-500">
                          {new Date(rec.collectionDate).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="font-bold text-slate-900 block">
                            {rec.memberName} ({rec.memberAccountNo})
                          </span>
                          <div className="text-[10px] text-slate-500 space-y-0.5 mt-0.5">
                            {rec.items.map((it, idx) => (
                              <div key={idx}>
                                <strong>{it.category}</strong> {it.accountNo}: ৳{it.paymentAmount.toLocaleString()} (Paid up to{' '}
                                {new Date(it.newPaidUpDate).toLocaleDateString()} • Next: {new Date(it.nextDueDate).toLocaleDateString()})
                              </div>
                            ))}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-black text-blue-700 font-mono">
                          ৳ {rec.totalAmount.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <button
                            type="button"
                            onClick={() => printAdvanceCollectionSlip(rec)}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-blue-50 text-blue-700 font-bold text-[11px] rounded"
                          >
                            <i className="fa-solid fa-print mr-1"></i>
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

        {/* Right Sidebar: §10.5 Collection Summary */}
        <div className="space-y-5">
          <div className="bg-gradient-to-br from-slate-900 to-blue-950 text-white rounded-xl p-5 card-shadow space-y-3 text-xs">
            <h3 className="font-black text-xs uppercase tracking-wider text-blue-200 border-b border-slate-700 pb-2">
              Collection Metadata
            </h3>
            <div className="space-y-2">
              <div className="flex justify-between py-1 border-b border-slate-800">
                <span className="text-slate-400">Collection Date:</span>
                <span className="font-mono font-bold">{clockTick.toLocaleDateString()}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-800">
                <span className="text-slate-400">Collection Time:</span>
                <span className="font-mono font-bold">
                  {clockTick.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-800">
                <span className="text-slate-400">Collector Name:</span>
                <span className="font-bold text-emerald-300">{user?.name || 'Authenticated Staff'}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-400">Receipt No:</span>
                <span className="font-mono font-bold text-amber-300">Auto ADV-...</span>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="font-extrabold text-slate-900 text-sm">Advance Collection Summary</h3>
              <span className="px-2 py-0.5 bg-blue-50 text-blue-700 rounded-full font-bold text-[10px]">
                {projections.length} Account{projections.length === 1 ? '' : 's'}
              </span>
            </div>

            {projections.length === 0 ? (
              <p className="text-slate-400 text-center py-6">
                Select a member and check Loan, Savings, or DPS accounts to preview paid-up dates and totals.
              </p>
            ) : (
              <div className="space-y-2.5">
                {projections.map(({ entry, projection }) => (
                  <div key={entry.key} className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                    <div className="flex justify-between items-center">
                      <span className="font-bold text-slate-900">
                        {entry.category}: {entry.accountNo}
                      </span>
                      <span className="font-black text-blue-700 font-mono">
                        ৳ {projection.paymentAmount.toLocaleString()}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 flex justify-between">
                      <span>{projection.durationLabel}</span>
                      <span className="text-emerald-700 font-semibold">
                        Paid up to {projection.newPaidUpDate.toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                ))}

                <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl flex justify-between items-center">
                  <span className="font-extrabold text-blue-950">Total Collection</span>
                  <span className="text-xl font-black text-blue-700 font-mono">
                    ৳ {totalCollection.toLocaleString()}
                  </span>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleOpenConfirm}
              disabled={submitting || !selectedMember || projections.length === 0 || totalCollection <= 0 || Boolean(loanExceededItem)}
              className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg shadow-sm disabled:opacity-50"
            >
              Review &amp; Save Advance Collection
            </button>
          </div>
        </div>
      </div>

      {/* Confirmation Dialog */}
      <Modal
        isOpen={showConfirmModal}
        onClose={() => !submitting && setShowConfirmModal(false)}
        title="Confirm Multi-Account Advance Collection"
        footer={
          <>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setShowConfirmModal(false)}
              className="px-4 py-2 bg-slate-100 text-slate-600 rounded-lg text-xs font-semibold"
            >
              Back
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleConfirmAndSave}
              className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-xs disabled:opacity-60"
            >
              {submitting ? 'Processing...' : 'Save & Generate Slip'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-500">Member:</span>
              <strong>
                {selectedMember?.name} ({selectedMember?.accountNo})
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Collector:</span>
              <strong>{user?.name || 'Authenticated Staff'}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Payment Method:</span>
              <strong>
                {paymentMethod} {paymentReference ? `(${paymentReference})` : ''}
              </strong>
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] text-slate-500 uppercase font-bold">
                  <th className="py-2 px-3">Account</th>
                  <th className="py-2 px-3">Paid Up To</th>
                  <th className="py-2 px-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {projections.map(({ entry, projection }) => (
                  <tr key={entry.key}>
                    <td className="py-2 px-3">
                      <span className="font-bold text-slate-800 block">
                        {entry.category} — {entry.accountNo}
                      </span>
                      <span className="text-[10px] text-slate-400">{projection.durationLabel}</span>
                    </td>
                    <td className="py-2 px-3 font-semibold text-emerald-700">
                      {projection.newPaidUpDate.toLocaleDateString()}
                    </td>
                    <td className="py-2 px-3 text-right font-bold text-blue-700 font-mono">
                      ৳ {projection.paymentAmount.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg flex justify-between items-center">
            <span className="font-extrabold text-blue-950">Total Advance Collection</span>
            <span className="text-lg font-black text-blue-700 font-mono">
              ৳ {totalCollection.toLocaleString()}
            </span>
          </div>
        </div>
      </Modal>
    </AppLayout>
  );
}
