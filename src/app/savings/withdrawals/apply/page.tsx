'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/contexts/AuthContext';
import { printWithdrawalSlip, type PrintableWithdrawalSlipData } from '@/lib/withdrawal-slip';
import Link from 'next/link';

interface MemberAccountItem {
  _id: string;
  accountNo: string;
  type: string;
  balance: number;
  amount: number;
  minRequiredBalance?: number;
  withdrawalRules?: string;
  status: 'active' | 'matured' | 'closed';
  branch: string;
}

interface SearchMemberItem {
  _id: string;
  accountNo: string;
  name: string;
  mobile: string;
  nid?: string;
  branch: string;
  photo?: string;
  status: string;
  totalDeposit: number;
  accounts: MemberAccountItem[];
}

interface SubmittedWithdrawalResult extends PrintableWithdrawalSlipData {
  _id: string;
  smsResult?: {
    logged: boolean;
    delivered: boolean;
    providerConfigured: boolean;
    status: string;
    phone: string;
    providerNote?: string;
  };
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
    return `WR-${crypto.randomUUID()}`;
  }
  return `WR-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function ApplyWithdrawalPage() {
  const { user } = useAuth();

  // §9.1 Member Search
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchMemberItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedMember, setSelectedMember] = useState<SearchMemberItem | null>(null);
  const [accounts, setAccounts] = useState<MemberAccountItem[]>([]);
  const [productMinMap, setProductMinMap] = useState<Record<string, { minRequiredBalance: number; withdrawalRules: string }>>({});

  // §9.2 & §9.3 Account Selection & Withdrawal Info
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [pendingHoldOnAccount, setPendingHoldOnAccount] = useState(0);
  const [amountInput, setAmountInput] = useState('');
  const [reason, setReason] = useState('Personal / Family Necessity');
  const [paymentMethod, setPaymentMethod] = useState<string>('Cash');
  const [paymentReference, setPaymentReference] = useState('');

  // §9.5 & §9.6 Submission State
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createIdempotencyKey());
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submittedRequest, setSubmittedRequest] = useState<SubmittedWithdrawalResult | null>(null);

  // Load SavingsProduct rules once so minRequiredBalance & withdrawal rules reflect configured products cleanly
  useEffect(() => {
    fetch('/api/savings/types', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        const map: Record<string, { minRequiredBalance: number; withdrawalRules: string }> = {};
        for (const p of d.products || []) {
          map[String(p.name).toLowerCase()] = {
            minRequiredBalance: Number(p.minRequiredBalance) || 0,
            withdrawalRules: String(p.withdrawalRules || ''),
          };
        }
        setProductMinMap(map);
      })
      .catch(() => {});
  }, []);

  // Debounced Member Search (§9.1)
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

  const handleSelectMember = async (m: SearchMemberItem) => {
    setErrorMsg('');
    setSubmittedRequest(null);
    setSelectedMember(m);
    setSearchQuery(`${m.name} (${m.accountNo})`);
    setSearchResults([]);

    let memberAccs = m.accounts || [];
    try {
      const res = await fetch(`/api/members/${m._id}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.deposits)) memberAccs = data.deposits;
      }
    } catch {
      // use initial list
    }

    setAccounts(memberAccs);
    const firstWithdrawable = memberAccs.find(
      (a) => a.status === 'active' && !a.type.toLowerCase().includes('share capital')
    );
    setSelectedAccountId(firstWithdrawable ? firstWithdrawable._id : memberAccs[0]?._id || '');
    setAmountInput('');
    setIdempotencyKey(createIdempotencyKey());
  };

  // Load any pending holds on the currently selected account
  useEffect(() => {
    if (!selectedAccountId) {
      setPendingHoldOnAccount(0);
      return;
    }
    fetch(`/api/savings/withdrawals?accountId=${selectedAccountId}&status=Pending`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        const total = (d.withdrawals || []).reduce(
          (sum: number, w: { amount?: number }) => sum + (Number(w.amount) || 0),
          0
        );
        setPendingHoldOnAccount(total);
      })
      .catch(() => setPendingHoldOnAccount(0));
  }, [selectedAccountId, submittedRequest]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a._id === selectedAccountId) || null,
    [accounts, selectedAccountId]
  );

  // Rule & Balance Calculations (§9.4)
  const accountRules = useMemo(() => {
    if (!selectedAccount) {
      return {
        minRequired: 0,
        isNonWithdrawable: false,
        ruleText: '',
        maxWithdrawable: 0,
      };
    }
    const prodRule = productMinMap[selectedAccount.type.toLowerCase()];
    const minRequired =
      typeof selectedAccount.minRequiredBalance === 'number' && selectedAccount.minRequiredBalance >= 0
        ? selectedAccount.minRequiredBalance
        : prodRule?.minRequiredBalance ?? 0;

    const ruleText =
      selectedAccount.withdrawalRules ||
      prodRule?.withdrawalRules ||
      'Withdrawable keeping minimum required balance';

    const isNonWithdrawable =
      selectedAccount.status !== 'active' ||
      selectedAccount.type.toLowerCase().includes('share capital') ||
      ruleText.toLowerCase().includes('non-withdrawable');

    const maxWithdrawable = isNonWithdrawable
      ? 0
      : Math.max(0, selectedAccount.balance - minRequired - pendingHoldOnAccount);

    return { minRequired, isNonWithdrawable, ruleText, maxWithdrawable };
  }, [selectedAccount, productMinMap, pendingHoldOnAccount]);

  const numericAmount = useMemo(() => {
    const val = parseFloat(amountInput || '0');
    return Number.isFinite(val) && val > 0 ? val : 0;
  }, [amountInput]);

  const projectedRemainingBalance = useMemo(() => {
    if (!selectedAccount) return 0;
    return selectedAccount.balance - numericAmount;
  }, [selectedAccount, numericAmount]);

  const validationError = useMemo(() => {
    if (!selectedAccount) return '';
    if (accountRules.isNonWithdrawable) {
      return `${selectedAccount.type} (${selectedAccount.accountNo}) cannot be withdrawn (${accountRules.ruleText}).`;
    }
    if (!amountInput) return '';
    if (numericAmount <= 0) return 'Withdrawal amount must be greater than zero.';
    if (numericAmount > selectedAccount.balance) {
      return `Withdrawal amount exceeds current balance (৳ ${selectedAccount.balance.toLocaleString()}).`;
    }
    if (numericAmount > accountRules.maxWithdrawable) {
      return `Exceeds withdrawable limit (৳ ${accountRules.maxWithdrawable.toLocaleString()}) after preserving Minimum Required Balance (৳ ${accountRules.minRequired.toLocaleString()})${
        pendingHoldOnAccount > 0 ? ` & Pending Holds (৳ ${pendingHoldOnAccount.toLocaleString()})` : ''
      }.`;
    }
    return '';
  }, [selectedAccount, accountRules, amountInput, numericAmount, pendingHoldOnAccount]);

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!selectedMember || !selectedAccount) {
      setErrorMsg('Please search for a member and select an eligible savings account.');
      return;
    }
    if (accountRules.isNonWithdrawable) {
      setErrorMsg(validationError);
      return;
    }
    if (numericAmount <= 0) {
      setErrorMsg('Please enter a valid positive withdrawal amount.');
      return;
    }
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }
    if (!reason.trim()) {
      setErrorMsg('Please enter a withdrawal reason.');
      return;
    }
    if (paymentMethod !== 'Cash' && !paymentReference.trim()) {
      setErrorMsg(`Please enter recipient account / reference details for ${paymentMethod}.`);
      return;
    }

    setShowConfirmModal(true);
  };

  const handleConfirmSubmit = async () => {
    if (!selectedAccount) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/savings/withdrawals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: selectedAccount._id,
          amount: numericAmount,
          reason: reason.trim(),
          paymentMethod,
          paymentReference: paymentMethod !== 'Cash' ? paymentReference.trim() : '',
          idempotencyKey,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to submit withdrawal requisition.');
        setShowConfirmModal(false);
        return;
      }

      setShowConfirmModal(false);
      setSubmittedRequest(data);
      setIdempotencyKey(createIdempotencyKey());
    } catch {
      setErrorMsg('Network error while submitting withdrawal requisition.');
      setShowConfirmModal(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelSubmittedRequisition = async () => {
    if (!submittedRequest || submittedRequest.status !== 'Pending') return;
    if (!confirm(`Cancel pending withdrawal requisition ${submittedRequest.requestNo}?`)) return;
    setCancelling(true);
    try {
      const res = await fetch('/api/savings/withdrawals', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: submittedRequest._id,
          action: 'Cancel',
          rejectionReason: 'Cancelled by requester on requisition desk',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to cancel requisition.');
        return;
      }
      setSubmittedRequest((prev) => (prev ? { ...prev, status: 'Cancelled' } : prev));
    } finally {
      setCancelling(false);
    }
  };

  const handleNextNewWithdrawal = () => {
    setSubmittedRequest(null);
    setSelectedMember(null);
    setAccounts([]);
    setSelectedAccountId('');
    setSearchQuery('');
    setAmountInput('');
    setReason('Personal / Family Necessity');
    setPaymentMethod('Cash');
    setPaymentReference('');
    setErrorMsg('');
    setIdempotencyKey(createIdempotencyKey());
  };

  return (
    <AppLayout>
      <PageHeader
        title="Savings Withdrawal Requisition"
        subtitle="Submit validated withdrawal requisitions connected directly to the cooperative approval workflow. Balances update only after approval."
        breadcrumbs={[
          { label: 'Savings', href: '/savings/deposits' },
          { label: 'Withdrawals', href: '/savings/withdrawals' },
          { label: 'New Requisition' },
        ]}
        action={
          <Link
            href="/savings/withdrawals"
            className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs rounded-lg shadow-xs"
          >
            Withdrawal Queue &amp; History
          </Link>
        }
      />

      {errorMsg && (
        <div className="mb-5 p-4 bg-rose-50 border border-rose-300 text-rose-800 rounded-xl text-xs font-bold flex items-center gap-2 max-w-5xl mx-auto">
          <i className="fa-solid fa-circle-exclamation text-rose-600 text-base"></i>
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Post-Submission Requisition Slip & Actions (§9.5 & §9.6) */}
      {submittedRequest && (
        <div className="mb-6 max-w-5xl mx-auto bg-white rounded-xl border-2 border-amber-400 p-6 card-shadow space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-amber-100 pb-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-11 h-11 rounded-full flex items-center justify-center text-lg shrink-0 ${
                  submittedRequest.status === 'Cancelled'
                    ? 'bg-slate-200 text-slate-600'
                    : 'bg-amber-100 text-amber-700'
                }`}
              >
                <i className={`fa-solid ${submittedRequest.status === 'Cancelled' ? 'fa-ban' : 'fa-hourglass-half'}`}></i>
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-black text-rose-700">{submittedRequest.requestNo}</span>
                  <Badge variant={submittedRequest.status === 'Cancelled' ? 'neutral' : 'warning'}>
                    {submittedRequest.status === 'Cancelled' ? 'CANCELLED' : 'PENDING APPROVAL (NOT PAID YET)'}
                  </Badge>
                </div>
                <h2 className="text-base font-extrabold text-slate-900 mt-0.5">
                  Withdrawal Requisition: ৳ {submittedRequest.amount.toLocaleString()} — {submittedRequest.memberName}
                </h2>
                <p className="text-xs text-slate-500">
                  Account: <strong>{submittedRequest.accountNo}</strong> ({submittedRequest.schemeType}) • Method:{' '}
                  <strong>{submittedRequest.paymentMethod}</strong> • Requested by <strong>{submittedRequest.appliedBy}</strong>
                </p>
              </div>
            </div>

            {/* §9.6 Print Withdrawal Slip / Cancel / Next New Withdrawal */}
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                onClick={() => printWithdrawalSlip(submittedRequest)}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-lg shadow-xs flex items-center gap-1.5"
              >
                <i className="fa-solid fa-print"></i>
                Print Withdrawal Slip
              </button>
              {submittedRequest.status === 'Pending' && (
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={handleCancelSubmittedRequisition}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-rose-50 text-rose-700 border border-rose-200 font-bold text-xs rounded-lg disabled:opacity-50"
                >
                  {cancelling ? 'Cancelling...' : 'Cancel Requisition'}
                </button>
              )}
              <button
                type="button"
                onClick={handleNextNewWithdrawal}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg shadow-xs flex items-center gap-1.5"
              >
                <i className="fa-solid fa-plus"></i>
                Next New Withdrawal
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <span className="text-[10px] text-slate-400 uppercase font-bold block">Current Balance (Unchanged Until Approved)</span>
              <span className="text-base font-black text-slate-900 font-mono">
                ৳ {submittedRequest.availableBalance.toLocaleString()}
              </span>
            </div>
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg">
              <span className="text-[10px] text-rose-600 uppercase font-bold block">Requested Withdrawal Amount</span>
              <span className="text-base font-black text-rose-700 font-mono">
                ৳ {submittedRequest.amount.toLocaleString()}
              </span>
            </div>
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
              <span className="text-[10px] text-emerald-700 uppercase font-bold block">Projected Balance After Approval</span>
              <span className="text-base font-black text-emerald-800 font-mono">
                ৳ {(submittedRequest.remainingBalance ?? 0).toLocaleString()}
              </span>
            </div>
          </div>

          {submittedRequest.smsResult && (
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-900 flex items-center justify-between gap-2">
              <span>
                <i className="fa-solid fa-comment-sms mr-1.5"></i>
                <strong>Notification SMS ({submittedRequest.smsResult.status}):</strong> Sent to{' '}
                <span className="font-mono font-bold">{submittedRequest.smsResult.phone}</span>
                {submittedRequest.smsResult.providerNote ? ` — ${submittedRequest.smsResult.providerNote}` : ''}
              </span>
              <Link href="/savings/withdrawals" className="font-bold text-blue-700 hover:underline shrink-0">
                Go to Approval Queue →
              </Link>
            </div>
          )}
        </div>
      )}

      {/* Main Form Workspace */}
      {!submittedRequest && (
        <form onSubmit={handleOpenConfirm} className="grid grid-cols-1 lg:grid-cols-3 gap-6 max-w-5xl mx-auto">
          <div className="lg:col-span-2 space-y-6">
            {/* 1. Member Search (§9.1) */}
            <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h3 className="font-extrabold text-slate-900 text-sm">1. Member Search (Name, Member ID, or Mobile)</h3>
                {selectedMember && (
                  <button
                    type="button"
                    onClick={handleNextNewWithdrawal}
                    className="text-xs font-bold text-rose-600 hover:underline"
                  >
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
                      placeholder="Search by Member Name, Member ID (AC-1001), or Mobile..."
                      className="w-full pl-9 pr-9 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-rose-400"
                    />
                    {searching && (
                      <i className="fa-solid fa-spinner fa-spin absolute right-3 top-1/2 -translate-y-1/2 text-rose-600 text-xs"></i>
                    )}
                  </div>

                  {searchQuery.trim().length > 0 && (
                    <div className="mt-1.5 border border-slate-200 rounded-xl bg-white shadow-lg max-h-64 overflow-y-auto divide-y divide-slate-100">
                      {searchResults.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-400">
                          {searching ? 'Searching active members...' : 'No active member found matching query.'}
                        </div>
                      ) : (
                        searchResults.map((m) => (
                          <button
                            key={m._id}
                            type="button"
                            onClick={() => handleSelectMember(m)}
                            className="w-full p-3 text-left hover:bg-rose-50/60 transition-colors flex items-center justify-between gap-3"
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
                                <p className="text-[11px] text-slate-500">
                                  Mobile: {m.mobile} • {m.branch} • {m.accounts.length} savings book(s)
                                </p>
                              </div>
                            </div>
                            <span className="font-bold text-xs text-emerald-700 shrink-0">
                              ৳ {(m.totalDeposit || 0).toLocaleString()}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-4 bg-blue-50/60 border border-blue-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-xl bg-white border border-blue-200 overflow-hidden flex items-center justify-center font-bold text-blue-700 shrink-0">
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
                  <div className="text-right">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block">Total Passbook Balance</span>
                    <span className="font-black text-base text-emerald-700 font-mono">
                      ৳ {(selectedMember.totalDeposit || 0).toLocaleString()}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* 2. Associated Savings Account Selection (§9.2) */}
            {selectedMember && (
              <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-3 text-xs">
                <h3 className="font-extrabold text-slate-900 text-sm border-b border-slate-100 pb-2">
                  2. Select Account for Withdrawal ({accounts.length})
                </h3>
                {accounts.length === 0 ? (
                  <p className="text-slate-400 py-4 text-center">This member has no associated savings accounts.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {accounts.map((acc) => {
                      const isSelected = acc._id === selectedAccountId;
                      const isShare = acc.type.toLowerCase().includes('share capital');
                      return (
                        <button
                          key={acc._id}
                          type="button"
                          onClick={() => setSelectedAccountId(acc._id)}
                          className={`p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${
                            isSelected
                              ? 'border-rose-500 bg-rose-50/60 ring-1 ring-rose-300'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-extrabold text-slate-900">{acc.type}</span>
                              {isShare && (
                                <span className="text-[9px] px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded font-bold">
                                  Non-Withdrawable
                                </span>
                              )}
                            </div>
                            <span className="font-mono text-[11px] text-blue-600 font-bold block">{acc.accountNo}</span>
                            <Badge variant={acc.status === 'active' ? 'success' : 'neutral'}>{acc.status}</Badge>
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] text-slate-400 block">Balance</span>
                            <span className="font-black text-emerald-700 text-sm font-mono">
                              ৳ {acc.balance.toLocaleString()}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 3. Withdrawal Information (§9.3) */}
            {selectedMember && selectedAccount && (
              <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-4 text-xs">
                <h3 className="font-extrabold text-slate-900 text-sm border-b border-slate-100 pb-2">
                  3. Withdrawal Details &amp; Payment Method
                </h3>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Withdrawal Amount (BDT ৳) *</label>
                  <input
                    type="number"
                    min={1}
                    max={accountRules.maxWithdrawable || undefined}
                    step="any"
                    disabled={accountRules.isNonWithdrawable}
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="Enter withdrawal amount in BDT"
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg text-xl font-black text-rose-600 font-mono focus:ring-2 focus:ring-rose-300 focus:outline-none disabled:opacity-50"
                  />
                  {validationError && (
                    <p className="text-[11px] text-rose-600 font-bold mt-1.5 flex items-center gap-1">
                      <i className="fa-solid fa-triangle-exclamation"></i>
                      {validationError}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1.5">Payout / Payment Method *</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {PAYMENT_METHODS.map((pm) => (
                      <button
                        key={pm}
                        type="button"
                        onClick={() => setPaymentMethod(pm)}
                        className={`px-2.5 py-2 rounded-lg border font-bold text-[11px] transition-all ${
                          paymentMethod === pm
                            ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {pm}
                      </button>
                    ))}
                  </div>
                </div>

                {paymentMethod !== 'Cash' && (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {paymentMethod} Recipient Account / Reference *
                    </label>
                    <input
                      type="text"
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                      placeholder="Enter MFS Wallet No / Bank Account No / Reference"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-rose-300"
                    />
                  </div>
                )}

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Withdrawal Reason *</label>
                  <textarea
                    rows={2}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="e.g. Medical expense, business inventory, family emergency"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-rose-300"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Right Column: §9.4 Automatic Balance Calculation & Submit */}
          <div className="space-y-5">
            <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-4 text-xs">
              <h3 className="font-extrabold text-slate-900 text-sm border-b border-slate-100 pb-2">
                Automatic Balance Summary
              </h3>

              {!selectedAccount ? (
                <p className="text-slate-400 py-8 text-center">
                  Select a member and savings account to view live withdrawable funds and remaining balance.
                </p>
              ) : (
                <div className="space-y-2.5">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex justify-between items-center">
                    <span className="text-slate-500 font-semibold">Current Balance:</span>
                    <span className="font-black text-slate-900 text-sm font-mono">
                      ৳ {selectedAccount.balance.toLocaleString()}
                    </span>
                  </div>
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex justify-between items-center">
                    <span className="text-rose-700 font-semibold">Withdrawal Amount:</span>
                    <span className="font-black text-rose-700 text-sm font-mono">
                      - ৳ {numericAmount.toLocaleString()}
                    </span>
                  </div>
                  <div
                    className={`p-3.5 border rounded-xl flex justify-between items-center ${
                      projectedRemainingBalance < accountRules.minRequired
                        ? 'bg-rose-100 border-rose-300 text-rose-900'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    }`}
                  >
                    <span className="font-extrabold">Remaining Balance:</span>
                    <span className="font-black text-lg font-mono">
                      ৳ {projectedRemainingBalance.toLocaleString()}
                    </span>
                  </div>

                  <div className="pt-2 border-t border-slate-100 space-y-1 text-[11px] text-slate-500">
                    <div className="flex justify-between">
                      <span>Min Required Balance:</span>
                      <strong className="text-slate-800">৳ {accountRules.minRequired.toLocaleString()}</strong>
                    </div>
                    {pendingHoldOnAccount > 0 && (
                      <div className="flex justify-between text-amber-700">
                        <span>Pending Requests Held:</span>
                        <strong>৳ {pendingHoldOnAccount.toLocaleString()}</strong>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span>Max Withdrawable Now:</span>
                      <strong className="text-blue-700">৳ {accountRules.maxWithdrawable.toLocaleString()}</strong>
                    </div>
                    <div className="pt-1 text-[10px] text-slate-400">Rule: {accountRules.ruleText}</div>
                  </div>
                </div>
              )}

              <div className="pt-2 space-y-2">
                <button
                  type="submit"
                  disabled={
                    submitting ||
                    !selectedMember ||
                    !selectedAccount ||
                    accountRules.isNonWithdrawable ||
                    numericAmount <= 0 ||
                    Boolean(validationError)
                  }
                  className="w-full py-3 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-lg shadow-sm disabled:opacity-50"
                >
                  {submitting ? 'Submitting...' : 'Review & Submit Requisition'}
                </button>
                <button
                  type="button"
                  onClick={handleNextNewWithdrawal}
                  className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg"
                >
                  Cancel / Clear Form
                </button>
              </div>
            </div>

            <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 space-y-1">
              <strong className="block">Approval &amp; Audit Control</strong>
              <p>
                Submitting creates a <strong>Pending</strong> requisition in both Savings Withdrawals and Executive Approvals. Funds are deducted only when formally approved.
              </p>
            </div>
          </div>
        </form>
      )}

      {/* Confirmation Dialog */}
      <Modal
        isOpen={showConfirmModal}
        onClose={() => !submitting && setShowConfirmModal(false)}
        title="Confirm Withdrawal Requisition"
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
              onClick={handleConfirmSubmit}
              className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg text-xs disabled:opacity-60"
            >
              {submitting ? 'Submitting...' : 'Confirm Submit Requisition'}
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
              <span className="text-slate-500">Account:</span>
              <strong className="font-mono">
                {selectedAccount?.accountNo} ({selectedAccount?.type})
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Payment Method:</span>
              <strong>
                {paymentMethod} {paymentReference ? `(${paymentReference})` : ''}
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Prepared By:</span>
              <strong>{user?.name || 'Authenticated Staff'}</strong>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center">
            <div className="p-2.5 bg-slate-50 border rounded-lg">
              <span className="text-[10px] text-slate-400 block">Current</span>
              <strong className="font-mono">৳ {(selectedAccount?.balance || 0).toLocaleString()}</strong>
            </div>
            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg">
              <span className="text-[10px] text-rose-600 block">Withdraw</span>
              <strong className="font-mono text-rose-700">৳ {numericAmount.toLocaleString()}</strong>
            </div>
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg">
              <span className="text-[10px] text-emerald-700 block">Remaining</span>
              <strong className="font-mono text-emerald-800">৳ {projectedRemainingBalance.toLocaleString()}</strong>
            </div>
          </div>
        </div>
      </Modal>
    </AppLayout>
  );
}
