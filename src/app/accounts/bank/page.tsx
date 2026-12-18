'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { Modal } from '@/components/ui/Modal';

interface BankAccRow {
  _id: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  branchName?: string;
  routingNo?: string;
  accountCode: string;
  currentBalance: number;
  lastReconciledAt?: string;
  statementBalance?: number;
  status: string;
}

interface BankTxRow {
  _id: string;
  bankAccountId: { _id: string; bankName: string; accountNumber: string; accountCode: string } | string;
  date: string;
  type: 'deposit' | 'withdrawal' | 'transfer_in' | 'transfer_out';
  amount: number;
  balanceAfter: number;
  referenceNo?: string;
  counterAccountCode?: string;
  voucherNo?: string;
  description?: string;
  reconciled: boolean;
  reconciledAt?: string;
  statementRef?: string;
  createdBy: string;
}

export default function BankManagementPage() {
  const [accounts, setAccounts] = useState<BankAccRow[]>([]);
  const [transactions, setTransactions] = useState<BankTxRow[]>([]);
  const [summary, setSummary] = useState({ totalBankBalance: 0, activeAccountsCount: 0, unreconciledCount: 0 });
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filters
  const [filterBankId, setFilterBankId] = useState('all');
  const [reconciledFilter, setReconciledFilter] = useState('all');

  // Operations Form
  const [opTab, setOpTab] = useState<'deposit' | 'withdrawal' | 'transfer'>('deposit');
  const [selectedBankId, setSelectedBankId] = useState('');
  const [toBankId, setToBankId] = useState('');
  const [opAmount, setOpAmount] = useState('');
  const [opRef, setOpRef] = useState('');
  const [opNarration, setOpNarration] = useState('');
  const [submittingOp, setSubmittingOp] = useState(false);

  // Reconciliation state
  const [selectedTxIds, setSelectedTxIds] = useState<string[]>([]);
  const [statementBalance, setStatementBalance] = useState('');
  const [statementRef, setStatementRef] = useState('');
  const [submittingRec, setSubmittingRec] = useState(false);

  // Add Bank Account modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [newBankName, setNewBankName] = useState('');
  const [newAccountName, setNewAccountName] = useState('');
  const [newAccountNo, setNewAccountNo] = useState('');
  const [newBranchName, setNewBranchName] = useState('');
  const [newRouting, setNewRouting] = useState('');
  const [newOpeningBal, setNewOpeningBal] = useState('0');
  const [savingAccount, setSavingAccount] = useState(false);

  const loadBankData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        bankAccountId: filterBankId,
        reconciled: reconciledFilter,
      }).toString();
      const res = await fetch(`/api/accounts/bank?${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load bank data');
      setAccounts(data.accounts || []);
      setTransactions(data.transactions || []);
      setSummary(data.summary || { totalBankBalance: 0, activeAccountsCount: 0, unreconciledCount: 0 });
      if (data.accounts?.length > 0) {
        setSelectedBankId((prev) => prev || data.accounts[0]._id);
        setToBankId((prev) => prev || (data.accounts[1]?._id || data.accounts[0]._id));
      }
    } catch (err: unknown) {
      setMsg({ type: 'error', text: err instanceof Error ? err.message : 'Load error' });
    } finally {
      setLoading(false);
    }
  }, [filterBankId, reconciledFilter]);

  useEffect(() => {
    loadBankData();
  }, [loadBankData]);

  const handleBankOperation = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setSubmittingOp(true);
    try {
      const payload =
        opTab === 'transfer'
          ? {
              action: 'transfer',
              fromBankId: selectedBankId,
              toBankId,
              amount: Number(opAmount),
              referenceNo: opRef,
              narration: opNarration,
            }
          : {
              action: opTab,
              bankAccountId: selectedBankId,
              amount: Number(opAmount),
              referenceNo: opRef,
              narration: opNarration,
            };

      const res = await fetch('/api/accounts/bank', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Bank transaction failed');
      setMsg({
        type: 'success',
        text: `Bank ${opTab} recorded via double-entry voucher ${data.voucher?.voucherNo}.`,
      });
      setOpAmount('');
      setOpRef('');
      setOpNarration('');
      await loadBankData();
    } catch (err: unknown) {
      setMsg({ type: 'error', text: err instanceof Error ? err.message : 'Transaction failed' });
    } finally {
      setSubmittingOp(false);
    }
  };

  const handleCreateAccount = async () => {
    setMsg(null);
    setSavingAccount(true);
    try {
      const res = await fetch('/api/accounts/bank', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_account',
          bankName: newBankName,
          accountName: newAccountName,
          accountNumber: newAccountNo,
          branchName: newBranchName,
          routingNumber: newRouting,
          openingBalance: Number(newOpeningBal) || 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add bank account');
      setShowAddModal(false);
      setNewBankName('');
      setNewAccountName('');
      setNewAccountNo('');
      setNewBranchName('');
      setNewRouting('');
      setNewOpeningBal('0');
      setMsg({ type: 'success', text: `Added Bank Account ${data.account?.bankName} (${data.account?.accountNumber}) mapped to GL ${data.account?.accountCode}.` });
      await loadBankData();
    } catch (err: unknown) {
      setMsg({ type: 'error', text: err instanceof Error ? err.message : 'Account creation failed' });
    } finally {
      setSavingAccount(false);
    }
  };

  const handleReconcile = async () => {
    if (selectedTxIds.length === 0) return;
    const targetBank = filterBankId !== 'all' ? filterBankId : accounts[0]?._id;
    if (!targetBank) return;
    setMsg(null);
    setSubmittingRec(true);
    try {
      const res = await fetch('/api/accounts/bank', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bankAccountId: targetBank,
          transactionIds: selectedTxIds,
          statementBalance: statementBalance ? Number(statementBalance) : undefined,
          statementRef,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Reconciliation failed');
      setSelectedTxIds([]);
      setStatementRef('');
      setMsg({ type: 'success', text: `Reconciled ${data.reconciledCount} bank statement item(s).` });
      await loadBankData();
    } catch (err: unknown) {
      setMsg({ type: 'error', text: err instanceof Error ? err.message : 'Reconciliation failed' });
    } finally {
      setSubmittingRec(false);
    }
  };

  const toggleSelectTx = (id: string) => {
    setSelectedTxIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <AppLayout>
      <PageHeader
        title="Bank Management & Statement Reconciliation"
        subtitle="Manage cooperative bank accounts, deposits, withdrawals, bank-to-bank transfers, and statement reconciliation."
        breadcrumbs={[{ label: 'Accounts', href: '/accounts' }, { label: 'Bank Management' }]}
        action={
          <button
            onClick={() => setShowAddModal(true)}
            className="px-4 py-2 bg-[#0088db] hover:bg-[#0077c2] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5"
          >
            <i className="fa-solid fa-plus" /> Add Bank Account
          </button>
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

      {/* Bank Summary Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
          <p className="text-[11px] font-bold uppercase text-slate-500">Total Bank Balance</p>
          <p className="text-2xl font-black text-blue-700 mt-1">৳ {summary.totalBankBalance.toLocaleString()}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow">
          <p className="text-[11px] font-bold uppercase text-slate-500">Active Bank Accounts</p>
          <p className="text-2xl font-black text-slate-900 mt-1">{summary.activeAccountsCount}</p>
        </div>
        <div className="bg-amber-50 rounded-xl border border-amber-200 p-4">
          <p className="text-[11px] font-bold uppercase text-amber-700">Unreconciled Entries</p>
          <p className="text-2xl font-black text-amber-800 mt-1">{summary.unreconciledCount}</p>
        </div>
      </div>

      {/* Bank Account Cards + Operation Form */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        <div className="space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Connected Cooperative Bank Accounts</h3>
          {accounts.map((acc) => (
            <div
              key={acc._id}
              className="bg-white rounded-xl border border-slate-200 p-4 card-shadow"
            >
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700">
                    GL {acc.accountCode}
                  </span>
                  <h4 className="font-bold text-slate-900 text-sm mt-1.5">{acc.bankName}</h4>
                  <p className="text-xs text-slate-500">{acc.accountName}</p>
                  <p className="text-[11px] font-mono text-slate-600 mt-0.5">A/C: {acc.accountNumber}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-slate-400">Book Balance</p>
                  <p className="text-base font-black text-blue-700">৳ {acc.currentBalance.toLocaleString()}</p>
                </div>
              </div>
              {acc.lastReconciledAt && (
                <p className="text-[10px] text-emerald-700 font-semibold mt-2 border-t border-slate-100 pt-2">
                  Last Reconciled: {new Date(acc.lastReconciledAt).toLocaleDateString()}
                  {typeof acc.statementBalance === 'number'
                    ? ` (Stmt: ৳${acc.statementBalance.toLocaleString()})`
                    : ''}
                </p>
              )}
            </div>
          ))}
        </div>

        {/* Transaction Entry Panel */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 card-shadow">
          <div className="flex gap-2 border-b border-slate-100 pb-3 mb-4">
            {[
              { id: 'deposit', label: 'Bank Deposit (Cash → Bank)' },
              { id: 'withdrawal', label: 'Bank Withdrawal (Bank → Cash)' },
              { id: 'transfer', label: 'Bank-to-Bank Transfer' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setOpTab(t.id as 'deposit' | 'withdrawal' | 'transfer')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  opTab === t.id ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleBankOperation} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {opTab === 'transfer' ? 'From Bank Account' : 'Select Bank Account'}
                </label>
                <select
                  value={selectedBankId}
                  onChange={(e) => setSelectedBankId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
                >
                  {accounts.map((a) => (
                    <option key={a._id} value={a._id}>
                      {a.bankName} — {a.accountNumber} (৳{a.currentBalance.toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>

              {opTab === 'transfer' ? (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Destination Bank Account</label>
                  <select
                    value={toBankId}
                    onChange={(e) => setToBankId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
                  >
                    {accounts.map((a) => (
                      <option key={a._id} value={a._id}>
                        {a.bankName} — {a.accountNumber} (৳{a.currentBalance.toLocaleString()})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Cheque / Deposit Reference No</label>
                  <input
                    type="text"
                    placeholder="e.g., CHQ-89412 or NPSB Ref"
                    value={opRef}
                    onChange={(e) => setOpRef(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Amount (BDT) *</label>
                <input
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  placeholder="Enter amount"
                  value={opAmount}
                  onChange={(e) => setOpAmount(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-bold"
                />
              </div>
              {opTab === 'transfer' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">BEFTN / RTGS Reference</label>
                  <input
                    type="text"
                    placeholder="Transfer reference"
                    value={opRef}
                    onChange={(e) => setOpRef(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Narration / Purpose</label>
              <input
                type="text"
                placeholder="Enter transaction details..."
                value={opNarration}
                onChange={(e) => setOpNarration(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={submittingOp}
              className="px-5 py-2.5 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-lg disabled:opacity-50"
            >
              {submittingOp ? 'Posting Bank Transaction...' : 'Confirm & Post Contra Voucher'}
            </button>
          </form>
        </div>
      </div>

      {/* Bank Statement & Reconciliation Table */}
      <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex flex-wrap gap-3 items-center justify-between">
          <div>
            <h3 className="font-bold text-slate-800 text-sm">Bank Statement & Reconciliation</h3>
            <p className="text-[11px] text-slate-500">Match bank sub-ledger entries against physical bank statements.</p>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <select
              value={filterBankId}
              onChange={(e) => setFilterBankId(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
            >
              <option value="all">All Bank Accounts</option>
              {accounts.map((a) => (
                <option key={a._id} value={a._id}>
                  {a.bankName} ({a.accountNumber})
                </option>
              ))}
            </select>
            <select
              value={reconciledFilter}
              onChange={(e) => setReconciledFilter(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
            >
              <option value="all">All Statuses</option>
              <option value="false">Unreconciled Only</option>
              <option value="true">Reconciled Only</option>
            </select>
          </div>
        </div>

        {selectedTxIds.length > 0 && (
          <div className="p-3 bg-blue-50 border-b border-blue-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-blue-900">
              {selectedTxIds.length} transaction(s) selected for reconciliation
            </span>
            <div className="flex flex-wrap gap-2 items-center">
              <input
                type="number"
                placeholder="Actual Bank Statement Balance"
                value={statementBalance}
                onChange={(e) => setStatementBalance(e.target.value)}
                className="px-2.5 py-1 border border-blue-200 rounded text-xs bg-white"
              />
              <input
                type="text"
                placeholder="Statement Period / Ref"
                value={statementRef}
                onChange={(e) => setStatementRef(e.target.value)}
                className="px-2.5 py-1 border border-blue-200 rounded text-xs bg-white"
              />
              <button
                disabled={submittingRec}
                onClick={handleReconcile}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded text-xs disabled:opacity-50"
              >
                {submittingRec ? 'Reconciling...' : 'Mark Reconciled'}
              </button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100/70 border-b border-slate-200 text-slate-600 uppercase text-[10px] font-bold">
              <tr>
                <th className="py-2.5 px-3 w-8">Match</th>
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">Bank Account</th>
                <th className="py-2.5 px-3">Voucher / Ref</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">Narration</th>
                <th className="py-2.5 px-3 text-right">Amount</th>
                <th className="py-2.5 px-3 text-right">Book Balance</th>
                <th className="py-2.5 px-3">Reconciliation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">Loading bank statement entries...</td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">No bank statement entries recorded yet.</td>
                </tr>
              ) : (
                transactions.map((tx) => {
                  const bankInfo = typeof tx.bankAccountId === 'object' ? tx.bankAccountId : null;
                  const isInflow = tx.type === 'deposit' || tx.type === 'transfer_in';
                  return (
                    <tr key={tx._id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3">
                        {!tx.reconciled && (
                          <input
                            type="checkbox"
                            checked={selectedTxIds.includes(tx._id)}
                            onChange={() => toggleSelectTx(tx._id)}
                          />
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500">{new Date(tx.date).toLocaleDateString()}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-800">
                        {bankInfo ? `${bankInfo.bankName} (${bankInfo.accountNumber})` : 'Bank Account'}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-blue-700">{tx.voucherNo || tx.referenceNo || '—'}</td>
                      <td className="py-2.5 px-3 capitalize font-semibold">{tx.type.replace('_', ' ')}</td>
                      <td className="py-2.5 px-3 text-slate-600">{tx.description || '—'}</td>
                      <td className={`py-2.5 px-3 text-right font-bold ${isInflow ? 'text-emerald-700' : 'text-rose-600'}`}>
                        {isInflow ? '+' : '-'}৳ {tx.amount.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-slate-900">৳ {tx.balanceAfter.toLocaleString()}</td>
                      <td className="py-2.5 px-3">
                        {tx.reconciled ? (
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                            Reconciled {tx.statementRef ? `(${tx.statementRef})` : ''}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
                            Pending
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Bank Account Modal */}
      <Modal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Register Cooperative Bank Account"
        footer={
          <>
            <button
              onClick={() => setShowAddModal(false)}
              className="px-4 py-2 border border-slate-200 text-slate-600 rounded-lg text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              disabled={savingAccount}
              onClick={handleCreateAccount}
              className="px-4 py-2 bg-[#0088db] hover:bg-[#0077c2] text-white rounded-lg text-xs font-semibold disabled:opacity-50"
            >
              {savingAccount ? 'Creating...' : 'Create Bank Account & GL Head'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Bank Name *</label>
            <input
              type="text"
              placeholder="e.g., Islami Bank Bangladesh PLC"
              value={newBankName}
              onChange={(e) => setNewBankName(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Account Title *</label>
            <input
              type="text"
              placeholder="e.g., Somity Cooperative Operations Account"
              value={newAccountName}
              onChange={(e) => setNewAccountName(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Account Number *</label>
              <input
                type="text"
                placeholder="e.g., 2050-100239481"
                value={newAccountNo}
                onChange={(e) => setNewAccountNo(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Opening Balance (BDT)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={newOpeningBal}
                onChange={(e) => setNewOpeningBal(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Bank Branch</label>
              <input
                type="text"
                placeholder="Motijheel Branch"
                value={newBranchName}
                onChange={(e) => setNewBranchName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Routing Number</label>
              <input
                type="text"
                placeholder="125274351"
                value={newRouting}
                onChange={(e) => setNewRouting(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
              />
            </div>
          </div>
        </div>
      </Modal>
    </AppLayout>
  );
}
