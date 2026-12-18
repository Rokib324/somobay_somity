'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { useAuth } from '@/contexts/AuthContext';
import { hasMinRole } from '@/lib/auth-shared';
import type { SavingsProduct } from '@/types';
import Link from 'next/link';

const inputClass =
  'w-full px-3 py-2 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-300';

const EMPTY_FORM = {
  _id: '',
  code: '',
  name: '',
  currency: 'BDT' as const,
  interestRate: '6.0',
  interestCalculationMethod: 'Monthly Minimum Balance' as SavingsProduct['interestCalculationMethod'],
  interestPostingFrequency: 'Annually' as SavingsProduct['interestPostingFrequency'],
  interestPostingDate: '30 June',
  minOpeningBalance: '500',
  minRequiredBalance: '500',
  maxBalance: '',
  withdrawalRules: 'Anytime (maintaining minimum required balance)',
  defaultInstallmentFrequency: 'Monthly' as SavingsProduct['defaultInstallmentFrequency'],
  defaultTermMonths: '',
  maturityLabel: 'No Maturity',
  targetMembers: 'All Members',
  allowDuplicatePerMember: true,
  requiresShareAccount: false,
  description: '',
  status: 'active' as 'active' | 'inactive',
};

export default function SavingsTypesPage() {
  const { user } = useAuth();
  const canConfigure = user ? hasMinRole(user.role, 'Branch Manager') : false;

  const [products, setProducts] = useState<SavingsProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/savings/types', { cache: 'no-store' });
      const data = await res.json();
      setProducts(data.products ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const openCreateModal = () => {
    setErrorMsg('');
    setForm(EMPTY_FORM);
    setIsModalOpen(true);
  };

  const openEditModal = (p: SavingsProduct) => {
    setErrorMsg('');
    setForm({
      _id: String(p._id || p.id || ''),
      code: p.code,
      name: p.name,
      currency: 'BDT',
      interestRate: String(p.interestRate),
      interestCalculationMethod: p.interestCalculationMethod,
      interestPostingFrequency: p.interestPostingFrequency,
      interestPostingDate: p.interestPostingDate || '30 June',
      minOpeningBalance: String(p.minOpeningBalance),
      minRequiredBalance: String(p.minRequiredBalance),
      maxBalance: p.maxBalance !== undefined && p.maxBalance !== null ? String(p.maxBalance) : '',
      withdrawalRules: p.withdrawalRules || '',
      defaultInstallmentFrequency: p.defaultInstallmentFrequency || 'Monthly',
      defaultTermMonths: p.defaultTermMonths ? String(p.defaultTermMonths) : '',
      maturityLabel: p.maturityLabel || 'No Maturity',
      targetMembers: p.targetMembers || 'All Members',
      allowDuplicatePerMember: p.allowDuplicatePerMember !== false,
      requiresShareAccount: Boolean(p.requiresShareAccount),
      description: p.description || '',
      status: p.status || 'active',
    });
    setIsModalOpen(true);
  };

  const handleSave = async () => {
    setErrorMsg('');
    if (!form.name.trim()) {
      setErrorMsg('Account / Product Name is required.');
      return;
    }

    setSaving(true);
    try {
      const isEdit = Boolean(form._id);
      const res = await fetch('/api/savings/types', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(isEdit ? { _id: form._id } : {}),
          code: form.code.trim() || undefined,
          name: form.name.trim(),
          currency: 'BDT',
          interestRate: Number(form.interestRate) || 0,
          interestCalculationMethod: form.interestCalculationMethod,
          interestPostingFrequency: form.interestPostingFrequency,
          interestPostingDate: form.interestPostingDate.trim(),
          minOpeningBalance: Number(form.minOpeningBalance) || 0,
          minRequiredBalance: Number(form.minRequiredBalance) || 0,
          maxBalance: form.maxBalance ? Number(form.maxBalance) : null,
          withdrawalRules: form.withdrawalRules.trim(),
          defaultInstallmentFrequency: form.defaultInstallmentFrequency,
          defaultTermMonths: form.defaultTermMonths ? Number(form.defaultTermMonths) : null,
          maturityLabel: form.maturityLabel.trim(),
          targetMembers: form.targetMembers.trim(),
          allowDuplicatePerMember: form.allowDuplicatePerMember,
          requiresShareAccount: form.requiresShareAccount,
          description: form.description.trim(),
          status: form.status,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to save savings product configuration.');
        return;
      }
      setIsModalOpen(false);
      await loadProducts();
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppLayout>
      <PageHeader
        title="Savings Products & Account Type Configuration"
        subtitle="Configure BDT profit rates, calculation methods, posting schedules, minimum balances, and duplicate policies (Savings, DFS, SDPS, FDR, Share Capital)."
        breadcrumbs={[{ label: 'Savings', href: '/savings/deposits' }, { label: 'Types / Plans' }]}
        action={
          <div className="flex flex-wrap gap-2">
            {canConfigure && (
              <button
                type="button"
                onClick={openCreateModal}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg shadow-sm transition-colors flex items-center gap-1.5"
              >
                <i className="fa-solid fa-sliders"></i>
                Configure New Product
              </button>
            )}
            <Link
              href="/savings/create"
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg shadow-sm transition-colors flex items-center gap-1.5"
            >
              <i className="fa-solid fa-plus"></i>
              Open New Account
            </Link>
          </div>
        }
      />

      {loading ? (
        <div className="flex items-center justify-center h-64">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {products.map((p) => (
            <div
              key={String(p._id || p.code)}
              className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-3 flex flex-col justify-between hover:border-blue-400 transition-all"
            >
              <div className="space-y-2">
                <div className="flex justify-between items-center gap-2">
                  <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-100">
                    {p.code}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700">
                      {p.interestRate}% p.a. ({p.currency})
                    </span>
                    <Badge variant={p.status === 'active' ? 'success' : 'neutral'}>{p.status}</Badge>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-extrabold text-slate-900 text-base">{p.name}</h3>
                  {!p.allowDuplicatePerMember && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                      1 / Member
                    </span>
                  )}
                </div>

                {p.description && <p className="text-[11px] text-slate-500 leading-relaxed">{p.description}</p>}
              </div>

              <div className="space-y-1.5 text-[11px] text-slate-600 pt-3 border-t border-slate-100 bg-slate-50 p-3 rounded-lg">
                <div className="flex justify-between">
                  <span className="text-slate-400">Min Opening / Required:</span>
                  <span className="font-bold text-slate-800">
                    ৳ {p.minOpeningBalance.toLocaleString()} / ৳ {p.minRequiredBalance.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Interest Method:</span>
                  <span className="font-semibold text-slate-800">{p.interestCalculationMethod}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Posting Frequency:</span>
                  <span className="font-semibold text-slate-800">
                    {p.interestPostingFrequency} ({p.interestPostingDate})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Maturity / Cycle:</span>
                  <span className="font-semibold text-slate-800">
                    {p.maturityLabel} • {p.defaultInstallmentFrequency}
                  </span>
                </div>
                <div className="pt-1 border-t border-slate-200/70">
                  <span className="text-slate-400 block text-[10px]">Withdrawal Rule:</span>
                  <span className="font-medium text-slate-700">{p.withdrawalRules}</span>
                </div>
              </div>

              {canConfigure && (
                <button
                  type="button"
                  onClick={() => openEditModal(p)}
                  className="w-full py-1.5 bg-slate-100 hover:bg-blue-50 text-blue-700 font-bold text-xs rounded-lg transition-colors border border-slate-200"
                >
                  <i className="fa-solid fa-pen-to-square mr-1.5"></i>
                  Edit Configuration Rules
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={form._id ? `Edit Savings Product: ${form.name}` : 'Configure New Savings Product'}
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 bg-slate-100 text-slate-600 rounded-lg text-xs"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-xs disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Configuration'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs max-h-[70vh] overflow-y-auto pr-1">
          {errorMsg && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 px-3 py-2 rounded-lg text-[11px] font-semibold">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Account Type Name *</label>
              <input
                type="text"
                className={inputClass}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Savings, DFS, SDPS"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Currency (Locked)</label>
              <input type="text" readOnly className={`${inputClass} bg-slate-100 text-slate-500`} value="BDT (Bangladesh Taka)" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Interest / Profit (%)</label>
              <input
                type="number"
                step="0.1"
                className={inputClass}
                value={form.interestRate}
                onChange={(e) => setForm((f) => ({ ...f, interestRate: e.target.value }))}
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Min Opening (৳)</label>
              <input
                type="number"
                className={inputClass}
                value={form.minOpeningBalance}
                onChange={(e) => setForm((f) => ({ ...f, minOpeningBalance: e.target.value }))}
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Min Required (৳)</label>
              <input
                type="number"
                className={inputClass}
                value={form.minRequiredBalance}
                onChange={(e) => setForm((f) => ({ ...f, minRequiredBalance: e.target.value }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Interest Calculation Method</label>
              <select
                className={inputClass}
                value={form.interestCalculationMethod}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    interestCalculationMethod: e.target.value as SavingsProduct['interestCalculationMethod'],
                  }))
                }
              >
                <option value="Daily Balance">Daily Balance</option>
                <option value="Monthly Minimum Balance">Monthly Minimum Balance</option>
                <option value="Average Daily Balance">Average Daily Balance</option>
                <option value="Fixed Maturity">Fixed Maturity</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Interest Posting Frequency</label>
              <select
                className={inputClass}
                value={form.interestPostingFrequency}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    interestPostingFrequency: e.target.value as SavingsProduct['interestPostingFrequency'],
                  }))
                }
              >
                <option value="Monthly">Monthly</option>
                <option value="Quarterly">Quarterly</option>
                <option value="Half-Yearly">Half-Yearly</option>
                <option value="Annually">Annually</option>
                <option value="On Maturity">On Maturity</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Posting Date</label>
              <input
                type="text"
                className={inputClass}
                value={form.interestPostingDate}
                onChange={(e) => setForm((f) => ({ ...f, interestPostingDate: e.target.value }))}
                placeholder="e.g. 30 June"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Max Balance Cap (৳)</label>
              <input
                type="number"
                className={inputClass}
                value={form.maxBalance}
                onChange={(e) => setForm((f) => ({ ...f, maxBalance: e.target.value }))}
                placeholder="Optional"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Default Cycle</label>
              <select
                className={inputClass}
                value={form.defaultInstallmentFrequency}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    defaultInstallmentFrequency: e.target.value as SavingsProduct['defaultInstallmentFrequency'],
                  }))
                }
              >
                <option value="Monthly">Monthly</option>
                <option value="Daily">Daily</option>
                <option value="Weekly">Weekly</option>
                <option value="One-Time">One-Time</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Default Term (Months)</label>
              <input
                type="number"
                className={inputClass}
                value={form.defaultTermMonths}
                onChange={(e) => setForm((f) => ({ ...f, defaultTermMonths: e.target.value }))}
                placeholder="e.g. 60 or blank"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Maturity Policy Label</label>
              <input
                type="text"
                className={inputClass}
                value={form.maturityLabel}
                onChange={(e) => setForm((f) => ({ ...f, maturityLabel: e.target.value }))}
                placeholder="e.g. No Maturity"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Withdrawal Rules</label>
            <input
              type="text"
              className={inputClass}
              value={form.withdrawalRules}
              onChange={(e) => setForm((f) => ({ ...f, withdrawalRules: e.target.value }))}
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Description</label>
            <textarea
              rows={2}
              className={inputClass}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            />
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.allowDuplicatePerMember}
                onChange={(e) => setForm((f) => ({ ...f, allowDuplicatePerMember: e.target.checked }))}
              />
              Allow multiple accounts per member
            </label>
            <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.requiresShareAccount}
                onChange={(e) => setForm((f) => ({ ...f, requiresShareAccount: e.target.checked }))}
              />
              Require Share Capital prerequisite
            </label>
          </div>
        </div>
      </Modal>
    </AppLayout>
  );
}
