'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/contexts/AuthContext';
import { generateQrCodeDataUrl } from '@/lib/qrcode';
import type { PaymentMethodType } from '@/models/Collection';
import Link from 'next/link';

interface MemberAccountItem {
  _id: string;
  accountNo: string;
  type: string;
  amount: number;
  balance: number;
  status: 'active' | 'matured' | 'closed';
  installmentFrequency?: string;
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

interface LastCollectionSummary {
  receiptNo: string;
  date: string;
  paymentMethod: string;
  paymentReference?: string;
  collectedBy: string;
  totalAmount: number;
  items: Array<{
    accountId: string;
    accountNo: string;
    accountType: string;
    amount: number;
  }>;
}

interface ConfirmedReceipt {
  receiptNo: string;
  collectedAt: string;
  collectorName: string;
  paymentMethod: string;
  paymentReference?: string;
  notes?: string;
  totalAmount: number;
  member: {
    _id: string;
    accountNo: string;
    name: string;
    mobile: string;
    branch: string;
    newTotalDeposit: number;
  };
  items: Array<{
    accountId: string;
    accountNo: string;
    accountType: string;
    previousBalance: number;
    collectedAmount: number;
    newBalance: number;
  }>;
  smsResult?: {
    logged: boolean;
    delivered: boolean;
    providerConfigured: boolean;
    status: string;
    message: string;
    phone: string;
    providerNote?: string;
  };
}

const PAYMENT_METHODS: Array<{ value: PaymentMethodType; label: string; icon: string }> = [
  { value: 'Cash', label: 'Cash', icon: 'fa-money-bill-wave' },
  { value: 'bKash', label: 'bKash', icon: 'fa-mobile-screen' },
  { value: 'Nagad', label: 'Nagad', icon: 'fa-mobile-screen-button' },
  { value: 'Rocket', label: 'Rocket', icon: 'fa-rocket' },
  { value: 'Bank Transfer', label: 'Bank Transfer', icon: 'fa-building-columns' },
  { value: 'Card/POS', label: 'Card/POS', icon: 'fa-credit-card' },
  { value: 'Other Digital Payment', label: 'Other Digital', icon: 'fa-wallet' },
];

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `SC-${crypto.randomUUID()}`;
  }
  return `SC-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function SavingsCollectionPage() {
  const { user } = useAuth();

  // Live clock display for auto collection info
  const [clockTick, setClockTick] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setClockTick(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  // Member Search (§8.1)
  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState<SearchMemberItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedMember, setSelectedMember] = useState<SearchMemberItem | null>(null);

  // Member Accounts & Multi-Select Amounts (§8.2)
  const [accounts, setAccounts] = useState<MemberAccountItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [amountMap, setAmountMap] = useState<Record<string, string>>({});

  // Last Collection Details (§8.3)
  const [lastCollection, setLastCollection] = useState<LastCollectionSummary | null>(null);
  const [loadingLast, setLoadingLast] = useState(false);

  // Payment Method (§8.5)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType>('Cash');
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('');

  // Submission & Receipt State (§8.6)
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createIdempotencyKey());
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmedReceipt, setConfirmedReceipt] = useState<ConfirmedReceipt | null>(null);

  // Debounced member/account search
  useEffect(() => {
    const q = searchText.trim();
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
  }, [searchText, selectedMember]);

  const loadMemberLastCollection = useCallback(async (memberId: string) => {
    setLoadingLast(true);
    try {
      const res = await fetch(`/api/savings/collections?memberId=${memberId}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setLastCollection(data.lastCollection || null);
      } else {
        setLastCollection(null);
      }
    } catch {
      setLastCollection(null);
    } finally {
      setLoadingLast(false);
    }
  }, []);

  const handleSelectMember = async (m: SearchMemberItem) => {
    setErrorMsg('');
    setConfirmedReceipt(null);
    setSelectedMember(m);
    setSearchText(`${m.name} (${m.accountNo})`);
    setSearchResults([]);

    // Retrieve member's up-to-date deposit accounts
    let memberAccounts = m.accounts || [];
    try {
      const res = await fetch(`/api/members/${m._id}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.deposits)) {
          memberAccounts = data.deposits;
        }
      }
    } catch {
      // fallback to search accounts
    }

    setAccounts(memberAccounts);

    const activeAccs = memberAccounts.filter((a) => a.status === 'active');
    const initialSelected = new Set<string>();
    const initialAmounts: Record<string, string> = {};
    activeAccs.forEach((acc) => {
      initialAmounts[acc._id] = acc.amount > 0 ? String(acc.amount) : '';
    });
    if (activeAccs.length > 0) {
      initialSelected.add(activeAccs[0]._id);
    }
    setSelectedIds(initialSelected);
    setAmountMap(initialAmounts);
    setIdempotencyKey(createIdempotencyKey());
    loadMemberLastCollection(m._id);
  };

  const toggleAccount = (accountId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(accountId)) {
        next.delete(accountId);
      } else {
        next.add(accountId);
      }
      return next;
    });
  };

  const activeAccounts = useMemo(() => accounts.filter((a) => a.status === 'active'), [accounts]);

  const selectedItems = useMemo(() => {
    return activeAccounts
      .filter((a) => selectedIds.has(a._id))
      .map((acc) => {
        const parsed = parseFloat(amountMap[acc._id] || '0');
        return {
          account: acc,
          amount: Number.isFinite(parsed) && parsed > 0 ? parsed : 0,
        };
      });
  }, [activeAccounts, selectedIds, amountMap]);

  const totalCollectionAmount = useMemo(() => {
    return selectedItems.reduce((sum, item) => sum + item.amount, 0);
  }, [selectedItems]);

  const selectAllActive = () => {
    setSelectedIds(new Set(activeAccounts.map((a) => a._id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleOpenConfirm = () => {
    setErrorMsg('');
    if (!selectedMember) {
      setErrorMsg('Please search and select a member first.');
      return;
    }
    if (selectedItems.length === 0) {
      setErrorMsg('Please select at least one active savings account.');
      return;
    }
    const invalidItem = selectedItems.find((i) => i.amount <= 0);
    if (invalidItem) {
      setErrorMsg(`Enter a positive collection amount (৳) for ${invalidItem.account.type} (${invalidItem.account.accountNo}).`);
      return;
    }
    if (paymentMethod !== 'Cash' && !paymentReference.trim()) {
      setErrorMsg(`Please enter a Transaction / Reference ID for ${paymentMethod} payment.`);
      return;
    }
    setShowConfirmModal(true);
  };

  const handleConfirmAndSave = async () => {
    if (!selectedMember) return;
    setSubmitting(true);
    setErrorMsg('');

    try {
      const res = await fetch('/api/savings/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberId: selectedMember._id,
          items: selectedItems.map((i) => ({
            accountId: i.account._id,
            amount: i.amount,
          })),
          paymentMethod,
          paymentReference: paymentMethod !== 'Cash' ? paymentReference.trim() : '',
          notes: notes.trim(),
          idempotencyKey,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to save savings collection.');
        setShowConfirmModal(false);
        return;
      }

      setShowConfirmModal(false);
      setConfirmedReceipt(data);
      // Generate fresh idempotencyKey for any subsequent collection
      setIdempotencyKey(createIdempotencyKey());
      // Refresh member accounts and last collection in background
      loadMemberLastCollection(selectedMember._id);
      const memRes = await fetch(`/api/members/${selectedMember._id}`, { cache: 'no-store' });
      if (memRes.ok) {
        const memData = await memRes.json();
        if (memData.member) setSelectedMember((prev) => (prev ? { ...prev, totalDeposit: memData.member.totalDeposit } : prev));
        if (Array.isArray(memData.deposits)) setAccounts(memData.deposits);
      }
    } catch {
      setErrorMsg('Network error while posting collection.');
      setShowConfirmModal(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetNewCollection = () => {
    setConfirmedReceipt(null);
    setSelectedMember(null);
    setAccounts([]);
    setSelectedIds(new Set());
    setAmountMap({});
    setLastCollection(null);
    setSearchText('');
    setPaymentMethod('Cash');
    setPaymentReference('');
    setNotes('');
    setErrorMsg('');
    setIdempotencyKey(createIdempotencyKey());
  };

  const handlePrintSlip = (receipt: ConfirmedReceipt) => {
    const printWindow = window.open('', '_blank', 'width=800,height=720');
    if (!printWindow) {
      alert('Please allow popups to print the collection slip.');
      return;
    }

    const dt = new Date(receipt.collectedAt);
    const qrUrl = generateQrCodeDataUrl(
      `SOMITY|RCP:${receipt.receiptNo}|MEM:${receipt.member.accountNo}|AMT:${receipt.totalAmount}|DT:${dt.toISOString()}`,
      { sizePx: 92, quietZone: 2 }
    );

    const rowsHtml = receipt.items
      .map(
        (item) => `
      <tr>
        <td style="font-family:monospace;font-weight:700;">${item.accountNo}</td>
        <td>${item.accountType}</td>
        <td class="right">৳ ${item.previousBalance.toLocaleString()}</td>
        <td class="right"><strong>৳ ${item.collectedAmount.toLocaleString()}</strong></td>
        <td class="right">৳ ${item.newBalance.toLocaleString()}</td>
      </tr>
    `
      )
      .join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Collection Slip - ${receipt.receiptNo}</title>
          <style>
            @page { size: A4 portrait; margin: 14mm; }
            body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; font-size: 11px; margin: 0; }
            .slip { border: 1.5px solid #047857; border-radius: 10px; padding: 18px; max-width: 680px; margin: 0 auto; }
            .top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #047857; padding-bottom: 10px; margin-bottom: 14px; }
            h1 { margin: 0; font-size: 18px; color: #047857; }
            .receipt-badge { background: #ecfdf5; border: 1px solid #6ee7b7; padding: 6px 12px; border-radius: 6px; text-align: right; }
            .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px; }
            .box { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; }
            .row { display: flex; justify-content: space-between; padding: 2px 0; }
            .lbl { color: #64748b; }
            .val { font-weight: 700; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
            th { background: #047857; color: #fff; padding: 7px 8px; text-align: left; font-size: 10px; }
            td { border: 1px solid #cbd5e1; padding: 6px 8px; }
            .right { text-align: right; }
            .total-bar { background: #ecfdf5; border: 1px solid #34d399; border-radius: 8px; padding: 10px 14px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
            .footer { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 22px; }
            .sig-line { border-top: 1px solid #475569; width: 145px; text-align: center; padding-top: 4px; font-size: 10px; color: #475569; }
          </style>
        </head>
        <body>
          <div class="slip">
            <div class="top">
              <div>
                <h1>SOMITY ONLINE COOPERATIVE SOCIETY</h1>
                <div style="color:#475569;font-size:10px;">${receipt.member.branch} • Official Savings Collection Receipt</div>
              </div>
              <div class="receipt-badge">
                <div style="font-size:9px;color:#065f46;font-weight:700;">RECEIPT NO</div>
                <div style="font-family:monospace;font-size:13px;font-weight:900;color:#064e3b;">${receipt.receiptNo}</div>
              </div>
            </div>

            <div class="grid">
              <div class="box">
                <div class="row"><span class="lbl">Member Name:</span><span class="val">${receipt.member.name}</span></div>
                <div class="row"><span class="lbl">Member ID:</span><span class="val" style="font-family:monospace;">${receipt.member.accountNo}</span></div>
                <div class="row"><span class="lbl">Mobile:</span><span class="val">${receipt.member.mobile}</span></div>
              </div>
              <div class="box">
                <div class="row"><span class="lbl">Collection Date &amp; Time:</span><span class="val">${dt.toLocaleDateString()} ${dt.toLocaleTimeString()}</span></div>
                <div class="row"><span class="lbl">Collector Name:</span><span class="val">${receipt.collectorName}</span></div>
                <div class="row"><span class="lbl">Payment Method:</span><span class="val">${receipt.paymentMethod}${receipt.paymentReference ? ` (${receipt.paymentReference})` : ''}</span></div>
              </div>
            </div>

            <table>
              <thead>
                <tr>
                  <th>Saving Account No</th>
                  <th>Account Type</th>
                  <th class="right">Previous Balance</th>
                  <th class="right">Collected Amount</th>
                  <th class="right">New Balance</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>

            <div class="total-bar">
              <div>
                <div style="font-size:10px;color:#065f46;font-weight:700;">TOTAL AMOUNT COLLECTED (${receipt.items.length} ACCOUNT${receipt.items.length === 1 ? '' : 'S'})</div>
                <div style="font-size:10px;color:#047857;">Updated Member Passbook Total: ৳ ${receipt.member.newTotalDeposit.toLocaleString()}</div>
              </div>
              <div style="font-size:20px;font-weight:900;color:#064e3b;font-family:monospace;">৳ ${receipt.totalAmount.toLocaleString()}</div>
            </div>

            ${receipt.notes ? `<p style="font-size:10px;color:#475569;margin:0 0 10px;"><strong>Remarks:</strong> ${receipt.notes}</p>` : ''}

            <div class="footer">
              <div class="sig-line">Member Signature</div>
              <div class="sig-line">Authorized Collector (${receipt.collectorName})</div>
              <div style="text-align:center;">
                <img src="${qrUrl}" alt="Receipt QR" style="width:72px;height:72px;border:1px solid #cbd5e1;padding:2px;border-radius:4px;" />
              </div>
            </div>
          </div>

          <script>
            (function() {
              function go() { setTimeout(function() { window.focus(); window.print(); }, 150); }
              window.onafterprint = function() { window.close(); };
              var imgs = Array.prototype.slice.call(document.images || []);
              if (!imgs.length) return go();
              var n = 0;
              imgs.forEach(function(img) {
                if (img.complete) { n++; if (n >= imgs.length) go(); }
                else { img.onload = img.onerror = function() { n++; if (n >= imgs.length) go(); }; }
              });
            })();
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <AppLayout>
      <PageHeader
        title="Unified Savings / Deposit Collection"
        subtitle="Collect multi-account savings deposits atomically with automatic server receipts, previous collection history, and SMS notifications."
        breadcrumbs={[
          { label: 'Savings', href: '/savings/deposits' },
          { label: 'Collection Desk' },
        ]}
        action={
          <div className="flex gap-2">
            <Link
              href="/savings/deposits"
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg"
            >
              Deposit Accounts
            </Link>
            <Link
              href="/savings/deposits/schedules"
              className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs rounded-lg border border-emerald-200"
            >
              Savings Schedules
            </Link>
          </div>
        }
      />

      {errorMsg && (
        <div className="mb-5 p-4 bg-rose-50 border border-rose-300 text-rose-800 rounded-xl text-xs font-bold flex items-center gap-2.5 max-w-6xl mx-auto">
          <i className="fa-solid fa-circle-exclamation text-rose-600 text-base"></i>
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Confirmed Receipt View (§8.6) */}
      {confirmedReceipt && (
        <div className="mb-6 max-w-6xl mx-auto bg-white rounded-xl border-2 border-emerald-400 p-6 card-shadow space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-emerald-100 pb-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-full bg-emerald-600 text-white flex items-center justify-center text-xl shrink-0">
                <i className="fa-solid fa-check"></i>
              </div>
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 block">
                  Multi-Account Collection Posted Successfully
                </span>
                <h2 className="text-lg font-black text-slate-900">
                  Receipt #{confirmedReceipt.receiptNo} — Total Collected: ৳ {confirmedReceipt.totalAmount.toLocaleString()}
                </h2>
                <p className="text-xs text-slate-500">
                  {confirmedReceipt.member.name} ({confirmedReceipt.member.accountNo}) • Collected by{' '}
                  <strong>{confirmedReceipt.collectorName}</strong> on{' '}
                  {new Date(confirmedReceipt.collectedAt).toLocaleString()} via{' '}
                  <strong>{confirmedReceipt.paymentMethod}</strong>
                  {confirmedReceipt.paymentReference ? ` (Ref: ${confirmedReceipt.paymentReference})` : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handlePrintSlip(confirmedReceipt)}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg shadow-sm flex items-center gap-1.5"
              >
                <i className="fa-solid fa-print"></i>
                Print Collection Slip
              </button>
              <button
                type="button"
                onClick={handleResetNewCollection}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg shadow-sm flex items-center gap-1.5"
              >
                <i className="fa-solid fa-plus"></i>
                New Collection
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px]">
                  <th className="py-2 px-3">Account Number</th>
                  <th className="py-2 px-3">Account Type</th>
                  <th className="py-2 px-3 text-right">Previous Balance</th>
                  <th className="py-2 px-3 text-right">Collected Amount</th>
                  <th className="py-2 px-3 text-right">Updated Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {confirmedReceipt.items.map((item) => (
                  <tr key={item.accountId}>
                    <td className="py-2 px-3 font-mono font-bold text-blue-600">{item.accountNo}</td>
                    <td className="py-2 px-3 font-semibold text-slate-800">{item.accountType}</td>
                    <td className="py-2 px-3 text-right text-slate-500">৳ {item.previousBalance.toLocaleString()}</td>
                    <td className="py-2 px-3 text-right font-bold text-emerald-700">
                      + ৳ {item.collectedAmount.toLocaleString()}
                    </td>
                    <td className="py-2 px-3 text-right font-black text-slate-900">
                      ৳ {item.newBalance.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {confirmedReceipt.smsResult && (
            <div
              className={`p-3 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                confirmedReceipt.smsResult.delivered
                  ? 'bg-blue-50 border-blue-200 text-blue-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div>
                <i className="fa-solid fa-comment-sms mr-1.5"></i>
                <strong>SMS Confirmation ({confirmedReceipt.smsResult.status}):</strong> Sent to{' '}
                <span className="font-mono font-bold">{confirmedReceipt.smsResult.phone || 'N/A'}</span>
                {confirmedReceipt.smsResult.providerNote && (
                  <span className="block text-[11px] text-slate-600 mt-0.5">
                    {confirmedReceipt.smsResult.providerNote}
                  </span>
                )}
              </div>
              <Badge variant={confirmedReceipt.smsResult.providerConfigured ? 'success' : 'info'}>
                {confirmedReceipt.smsResult.providerConfigured ? 'Live SMS Gateway' : 'Logged in SMS History'}
              </Badge>
            </div>
          )}
        </div>
      )}

      {/* Main Two-Column Collection Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 max-w-6xl mx-auto">
        {/* Left 2 Columns: Search, Accounts Multi-Selection, Payment Method, Last Collection */}
        <div className="lg:col-span-2 space-y-6">
          {/* 1. Member Search (§8.1) */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className="font-extrabold text-slate-900 text-sm">
                1. Member Search (Member ID, Saving Account No, Name, or Mobile)
              </h3>
              {selectedMember && (
                <button
                  type="button"
                  onClick={handleResetNewCollection}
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
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="Search Member ID (AC-1001), Saving Account No (DEP-101), Holder Name, or Mobile..."
                    className="w-full pl-9 pr-9 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-400"
                  />
                  {searching && (
                    <i className="fa-solid fa-spinner fa-spin absolute right-3 top-1/2 -translate-y-1/2 text-emerald-600 text-xs"></i>
                  )}
                </div>

                {searchText.trim().length > 0 && (
                  <div className="mt-1.5 border border-slate-200 rounded-xl bg-white shadow-lg max-h-64 overflow-y-auto divide-y divide-slate-100">
                    {searchResults.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-400">
                        {searching ? 'Searching members and accounts...' : 'No active member matched your search.'}
                      </div>
                    ) : (
                      searchResults.map((m) => (
                        <button
                          key={m._id}
                          type="button"
                          onClick={() => handleSelectMember(m)}
                          className="w-full p-3 text-left hover:bg-emerald-50/70 transition-colors flex items-center justify-between gap-3"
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
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-xs text-slate-900">{m.name}</span>
                                <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-100">
                                  {m.accountNo}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 truncate">
                                Mobile: {m.mobile} • {m.branch} •{' '}
                                {m.accounts.filter((a) => a.status === 'active').length} active savings book(s)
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
              <div className="p-4 bg-emerald-50/50 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-white border border-emerald-300 overflow-hidden flex items-center justify-center font-bold text-emerald-700 shrink-0">
                    {selectedMember.photo ? (
                      <img src={selectedMember.photo} alt={selectedMember.name} className="w-full h-full object-cover" />
                    ) : (
                      selectedMember.name.slice(0, 2).toUpperCase()
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-extrabold text-sm text-slate-900">{selectedMember.name}</h4>
                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-blue-600 text-white">
                        {selectedMember.accountNo}
                      </span>
                    </div>
                    <p className="text-slate-600 text-[11px]">
                      Mobile: <strong>{selectedMember.mobile}</strong> • Branch: <strong>{selectedMember.branch}</strong>
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-500 uppercase font-bold block">Total Member Savings</span>
                  <span className="text-lg font-black text-emerald-700 font-mono">
                    ৳ {(selectedMember.totalDeposit || 0).toLocaleString()}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* 2. Multi-Account Selection & Collection Amounts (§8.2) */}
          {selectedMember && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div>
                  <h3 className="font-extrabold text-slate-900 text-sm">
                    2. Multi-Account Selection &amp; Collection Amounts
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Select one or multiple active savings accounts for {selectedMember.name} and enter collection amounts.
                  </p>
                </div>
                {activeAccounts.length > 0 && (
                  <div className="flex gap-2 text-xs">
                    <button
                      type="button"
                      onClick={selectAllActive}
                      className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold rounded border border-emerald-200"
                    >
                      Select All ({activeAccounts.length})
                    </button>
                    <button
                      type="button"
                      onClick={clearSelection}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold rounded"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>

              {accounts.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  No savings or deposit accounts exist for this member.{' '}
                  <Link href="/savings/create" className="text-blue-600 font-bold hover:underline">
                    Open New Savings Account →
                  </Link>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {accounts.map((acc) => {
                    const isActive = acc.status === 'active';
                    const checked = selectedIds.has(acc._id);
                    const enteredVal = amountMap[acc._id] ?? '';

                    return (
                      <div
                        key={acc._id}
                        className={`p-3.5 rounded-xl border transition-all ${
                          !isActive
                            ? 'bg-slate-50 border-slate-200 opacity-60'
                            : checked
                            ? 'bg-emerald-50/50 border-emerald-400 shadow-xs'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <label className="flex items-start gap-3 cursor-pointer flex-1">
                            <input
                              type="checkbox"
                              disabled={!isActive}
                              checked={checked}
                              onChange={() => toggleAccount(acc._id)}
                              className="mt-1 w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            <div className="text-xs space-y-0.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-extrabold text-slate-900 text-sm">{acc.type}</span>
                                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-100">
                                  {acc.accountNo}
                                </span>
                                <Badge variant={isActive ? 'success' : 'neutral'}>{acc.status}</Badge>
                              </div>
                              <div className="text-[11px] text-slate-500 flex flex-wrap gap-3">
                                <span>
                                  Current Balance: <strong className="text-emerald-700">৳ {acc.balance.toLocaleString()}</strong>
                                </span>
                                <span>
                                  Regular Installment: <strong>৳ {acc.amount.toLocaleString()}</strong>
                                </span>
                              </div>
                            </div>
                          </label>

                          {checked && isActive && (
                            <div className="sm:w-52 shrink-0 space-y-1">
                              <div className="flex items-center justify-between text-[10px]">
                                <span className="font-bold text-slate-600">Collection Amount (৳) *</span>
                                {acc.amount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setAmountMap((prev) => ({ ...prev, [acc._id]: String(acc.amount) }))
                                    }
                                    className="text-blue-600 font-bold hover:underline"
                                  >
                                    Default (৳{acc.amount})
                                  </button>
                                )}
                              </div>
                              <input
                                type="number"
                                min={1}
                                step="any"
                                value={enteredVal}
                                onChange={(e) =>
                                  setAmountMap((prev) => ({ ...prev, [acc._id]: e.target.value }))
                                }
                                placeholder="Enter BDT"
                                className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-lg text-sm font-black text-emerald-800 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-400"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 3. Payment Method (§8.5) */}
          {selectedMember && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-4 text-xs">
              <h3 className="font-extrabold text-slate-900 text-sm border-b border-slate-100 pb-2.5">
                3. Payment Method &amp; Transaction Reference
              </h3>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {PAYMENT_METHODS.map((pm) => (
                  <button
                    key={pm.value}
                    type="button"
                    onClick={() => setPaymentMethod(pm.value)}
                    className={`px-3 py-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                      paymentMethod === pm.value
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <i className={`fa-solid ${pm.icon}`}></i>
                    <span>{pm.label}</span>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                {paymentMethod !== 'Cash' && (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {paymentMethod} Transaction / Reference ID *
                    </label>
                    <input
                      type="text"
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                      placeholder="Enter MFS TrxID / Bank Ref / POS Slip No"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold font-mono focus:outline-none focus:ring-2 focus:ring-emerald-400"
                    />
                  </div>
                )}
                <div className={paymentMethod === 'Cash' ? 'sm:col-span-2' : ''}>
                  <label className="block font-bold text-slate-700 mb-1">Collection Notes (Optional)</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional collector remarks"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-emerald-400"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 4. Last Collection Details (§8.3) */}
          {selectedMember && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
                  <i className="fa-solid fa-clock-rotate-left text-blue-600"></i>
                  Last Collection Details
                </h3>
                {lastCollection && (
                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                    {lastCollection.receiptNo}
                  </span>
                )}
              </div>

              {loadingLast ? (
                <p className="text-slate-400 py-3">Loading previous collection history...</p>
              ) : !lastCollection ? (
                <p className="text-slate-400 py-3">No previous savings collection recorded for this member.</p>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
                    <div>
                      <span className="text-[10px] text-slate-400 block">Previous Date</span>
                      <span className="font-bold text-slate-800">
                        {new Date(lastCollection.date).toLocaleDateString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Previous Receipt</span>
                      <span className="font-mono font-bold text-blue-700">{lastCollection.receiptNo}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Payment Method</span>
                      <span className="font-bold text-slate-800">{lastCollection.paymentMethod}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Previous Total</span>
                      <span className="font-black text-emerald-700 font-mono">
                        ৳ {lastCollection.totalAmount.toLocaleString()}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {lastCollection.items.map((item, idx) => (
                      <div
                        key={idx}
                        className="px-3 py-2 bg-white border border-slate-200 rounded-lg flex justify-between items-center"
                      >
                        <div>
                          <span className="font-bold text-slate-800 block">{item.accountType}</span>
                          <span className="font-mono text-[10px] text-slate-400">{item.accountNo}</span>
                        </div>
                        <span className="font-bold text-emerald-700 font-mono">
                          ৳ {item.amount.toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Column: Automatic Collection Info (§8.4) & Live Collection Summary (§8.2 / §8.6) */}
        <div className="space-y-5">
          {/* Automatic Collection Info (read-only server-driven) */}
          <div className="bg-slate-900 text-white rounded-xl p-5 card-shadow space-y-3 text-xs">
            <h3 className="font-black text-xs uppercase tracking-wider text-emerald-300 border-b border-slate-700 pb-2 flex items-center gap-2">
              <i className="fa-solid fa-shield-halved"></i>
              Automatic Collection Info
            </h3>
            <div className="space-y-2">
              <div className="flex justify-between items-center py-1 border-b border-slate-800">
                <span className="text-slate-400">Collection Date:</span>
                <span className="font-bold font-mono">{clockTick.toLocaleDateString()}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-800">
                <span className="text-slate-400">Collection Time:</span>
                <span className="font-bold font-mono">
                  {clockTick.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} (Server-verified)
                </span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-800">
                <span className="text-slate-400">Receipt Number:</span>
                <span className="font-mono font-bold text-amber-300">Auto-Generated</span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-slate-400">Collector Name:</span>
                <span className="font-bold text-emerald-300">{user?.name || 'Authenticated Officer'}</span>
              </div>
            </div>
          </div>

          {/* Live Multi-Account Collection Summary Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-4 text-xs">
            <div className="border-b border-slate-100 pb-2.5 flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 text-sm">Collection Summary</h3>
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold text-[10px]">
                {selectedItems.length} Account{selectedItems.length === 1 ? '' : 's'}
              </span>
            </div>

            {selectedItems.length === 0 ? (
              <p className="text-slate-400 text-center py-6">
                Select a member and check one or more accounts to preview the collection total.
              </p>
            ) : (
              <div className="space-y-2.5">
                {selectedItems.map(({ account, amount }) => (
                  <div
                    key={account._id}
                    className="flex justify-between items-center py-1.5 border-b border-slate-100"
                  >
                    <div>
                      <span className="font-bold text-slate-800 block">{account.type}</span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {account.accountNo} • Bal: ৳ {account.balance.toLocaleString()}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="font-black text-emerald-700 font-mono">
                        ৳ {amount.toLocaleString()}
                      </span>
                      <span className="text-[10px] text-slate-400 block">
                        New: ৳ {(account.balance + amount).toLocaleString()}
                      </span>
                    </div>
                  </div>
                ))}

                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex justify-between items-center mt-2">
                  <span className="font-extrabold text-emerald-900">Total Collection</span>
                  <span className="text-xl font-black text-emerald-700 font-mono">
                    ৳ {totalCollectionAmount.toLocaleString()}
                  </span>
                </div>

                <div className="text-[11px] text-slate-500 flex justify-between pt-1">
                  <span>Payment Method:</span>
                  <strong className="text-slate-800">{paymentMethod}</strong>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleOpenConfirm}
              disabled={submitting || !selectedMember || selectedItems.length === 0 || totalCollectionAmount <= 0}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg shadow-sm transition-colors disabled:opacity-50"
            >
              Review &amp; Confirm Collection
            </button>
          </div>
        </div>
      </div>

      {/* Final Confirmation Modal (§8.6) */}
      <Modal
        isOpen={showConfirmModal}
        onClose={() => !submitting && setShowConfirmModal(false)}
        title="Confirm Multi-Account Savings Collection"
        footer={
          <>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setShowConfirmModal(false)}
              className="px-4 py-2 bg-slate-100 text-slate-600 rounded-lg text-xs font-semibold"
            >
              Back to Edit
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleConfirmAndSave}
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs shadow-sm disabled:opacity-60"
            >
              {submitting ? 'Processing Transaction...' : 'Confirm & Save Collection'}
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-500">Member:</span>
              <strong className="text-slate-900">
                {selectedMember?.name} ({selectedMember?.accountNo})
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Collector:</span>
              <strong className="text-slate-900">{user?.name || 'Authenticated Staff'}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Payment Method:</span>
              <strong className="text-slate-900">
                {paymentMethod} {paymentReference ? `(Ref: ${paymentReference})` : ''}
              </strong>
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] text-slate-500 uppercase font-bold">
                  <th className="py-2 px-3">Account</th>
                  <th className="py-2 px-3 text-right">Amount (৳)</th>
                  <th className="py-2 px-3 text-right">New Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selectedItems.map(({ account, amount }) => (
                  <tr key={account._id}>
                    <td className="py-2 px-3">
                      <span className="font-bold text-slate-800 block">{account.type}</span>
                      <span className="font-mono text-[10px] text-slate-400">{account.accountNo}</span>
                    </td>
                    <td className="py-2 px-3 text-right font-bold text-emerald-700 font-mono">
                      ৳ {amount.toLocaleString()}
                    </td>
                    <td className="py-2 px-3 text-right font-bold text-slate-800 font-mono">
                      ৳ {(account.balance + amount).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex justify-between items-center">
            <span className="font-extrabold text-emerald-900">Total Collection Amount</span>
            <span className="text-lg font-black text-emerald-700 font-mono">
              ৳ {totalCollectionAmount.toLocaleString()}
            </span>
          </div>

          <p className="text-[11px] text-slate-500">
            Confirming will atomically update all selected account balances, generate a unique official receipt number, reconcile savings schedules, and dispatch an SMS confirmation to{' '}
            <strong className="font-mono">{selectedMember?.mobile}</strong>.
          </p>
        </div>
      </Modal>
    </AppLayout>
  );
}
