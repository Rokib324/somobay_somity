'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { DataTable } from '@/components/ui/DataTable';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { LoanApplicationFormModal } from '@/components/loans/LoanApplicationFormModal';
import { MemberGuarantorSearch, type GuarantorCandidate } from '@/components/members/MemberGuarantorSearch';
import { extractMemberInfo } from '@/lib/loan-calculator';
import type { PopulatedMemberRef } from '@/types';
import Link from 'next/link';

interface LoanAccount {
  _id: string;
  loanNo: string;
  memberId?: string | PopulatedMemberRef;
  memberName: string;
  productName: string;
  principalAmount: number;
  paidAmount: number;
  dueAmount: number;
  installments: number;
  installmentType: string;
  status: string;
  applicationDate: string;
  branch: string;
  guarantorMemberId?: string | PopulatedMemberRef;
  guarantorName?: string;
  guarantorAccountNo?: string;
  guarantorStatus?: string;
}

const inputClass =
  'w-full px-3 py-2 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-300';

const STATUS_VARIANTS: Record<string, string> = {
  active: 'success',
  pending_approval: 'warning',
  approved: 'info',
  disbursed: 'success',
  closed: 'default',
  overdue: 'danger',
  rejected: 'danger',
};

export default function LoansOverviewPage() {
  const [loans, setLoans] = useState<LoanAccount[]>([]);
  const [totalOutstanding, setTotalOutstanding] = useState(0);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [pdfLoanId, setPdfLoanId] = useState<string | undefined>(undefined);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');
  const [members, setMembers] = useState<Array<{ _id: string; name: string; accountNo: string; branch?: string }>>([]);
  const [products, setProducts] = useState<
    Array<{
      _id: string;
      name: string;
      interestRate: number;
      interestType?: 'flat' | 'declining';
      installmentType: string;
      minAmount?: number;
      maxAmount?: number;
      minTermMonths?: number;
      maxTermMonths?: number;
      status?: string;
    }>
  >([]);
  const [branches, setBranches] = useState<string[]>([]);

  const [selectedGuarantor, setSelectedGuarantor] = useState<GuarantorCandidate | null>(null);
  const [guarantorRelation, setGuarantorRelation] = useState('');

  const [form, setForm] = useState({
    memberId: '',
    memberName: '',
    productId: '',
    productName: '',
    principalAmount: '',
    installments: '12',
    interestRate: '12',
    interestType: 'flat',
    installmentType: 'Monthly',
    branch: '',
    purpose: '',
  });

  const fetchLoans = useCallback(async (q = '') => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ search: q, limit: '30' });
      const res = await fetch(`/api/loans?${params}`);
      const data = await res.json();
      setLoans(data.loans ?? []);
      setTotalOutstanding(data.totalOutstanding ?? 0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLoans();
    fetch('/api/members?limit=200&status=active')
      .then((r) => r.json())
      .then((d) => setMembers(d.members ?? []));
    fetch('/api/loans/products')
      .then((r) => r.json())
      .then((d) => setProducts((d.products ?? []).filter((p: { status?: string }) => p.status !== 'inactive')));
    fetch('/api/settings/branches')
      .then((r) => r.json())
      .then((d) => {
        const names = (d.branches ?? []).map((b: { name: string }) => b.name);
        setBranches(names);
        if (names.length) setForm((f) => ({ ...f, branch: names[0] }));
      });
  }, [fetchLoans]);

  const handleProductChange = (productId: string) => {
    const p = products.find((x) => x._id === productId);
    setForm((f) => ({
      ...f,
      productId,
      productName: p?.name ?? '',
      interestRate: String(p?.interestRate ?? '12'),
      interestType: p?.interestType ?? 'flat',
      installmentType: p?.installmentType ?? 'Monthly',
      installments: p?.minTermMonths ? String(p.minTermMonths) : f.installments,
      principalAmount: p?.minAmount && !f.principalAmount ? String(p.minAmount) : f.principalAmount,
    }));
  };

  const handleSave = async () => {
    setModalError('');
    if (!form.memberId || !form.productId || !form.principalAmount) {
      setModalError('Borrower Member, Loan Product, and Principal Amount are required.');
      return;
    }
    if (!selectedGuarantor) {
      setModalError('Please search and link an active Personal Guarantor.');
      return;
    }
    if (selectedGuarantor._id === form.memberId) {
      setModalError('A borrower cannot act as their own guarantor.');
      return;
    }
    if (!guarantorRelation.trim()) {
      setModalError('Please select the guarantor relationship.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/loans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberId: form.memberId,
          memberName: form.memberName,
          productId: form.productId,
          productName: form.productName,
          principalAmount: Number(form.principalAmount),
          installments: Number(form.installments),
          interestRate: Number(form.interestRate),
          interestType: form.interestType,
          installmentType: form.installmentType,
          branch: form.branch,
          purpose: form.purpose,
          guarantorMemberId: selectedGuarantor._id,
          guarantorRelation: guarantorRelation.trim(),
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        setModalError(err.error || 'Failed to apply for loan');
        return;
      }
      setIsModalOpen(false);
      setSelectedGuarantor(null);
      setGuarantorRelation('');
      fetchLoans();
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppLayout>
      <PageHeader
        title="Loan Management & Portfolio"
        subtitle="Manage loan applications, personal guarantors, approvals, disbursements, schedules, and active balances."
        breadcrumbs={[{ label: 'Loans' }]}
        action={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/loans/apply"
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors flex items-center gap-1.5"
            >
              <i className="fa-solid fa-file-signature"></i>Full Application Form
            </Link>
            <button
              onClick={() => {
                setModalError('');
                setIsModalOpen(true);
              }}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors"
            >
              <i className="fa-solid fa-plus mr-1.5"></i>Quick Loan Modal
            </button>
            <Link
              href="/loans/disbursement"
              className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors flex items-center gap-1.5"
            >
              Disburse Loan
            </Link>
            <button
              type="button"
              onClick={() => {
                setPdfLoanId(undefined);
                setShowPdfModal(true);
              }}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors flex items-center gap-1.5"
            >
              <i className="fa-solid fa-file-pdf"></i>Loan Form (PDF)
            </button>
          </div>
        }
      />

      {/* Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="bg-amber-50 border border-amber-100 rounded-xl p-4">
          <p className="text-xs text-amber-600 font-semibold">Total Outstanding</p>
          <p className="text-xl font-black text-amber-700 mt-1">৳ {totalOutstanding.toLocaleString()}</p>
        </div>
        <div className="bg-blue-50 border border-blue-100 rounded-xl p-4">
          <p className="text-xs text-blue-600 font-semibold">Total Loans</p>
          <p className="text-xl font-black text-blue-700 mt-1">{loans.length}</p>
        </div>
        <div className="bg-rose-50 border border-rose-100 rounded-xl p-4">
          <p className="text-xs text-rose-600 font-semibold">Overdue</p>
          <p className="text-xl font-black text-rose-700 mt-1">
            {loans.filter((l) => l.status === 'overdue').length}
          </p>
        </div>
      </div>

      <DataTable
        searchPlaceholder="Search Loan No, Member Name, Guarantor, or Account No..."
        onSearch={fetchLoans}
        isLoading={loading}
        columns={[
          {
            header: 'Loan No',
            accessor: (item: LoanAccount) => (
              <Link href={`/loans/${item._id}`} className="font-bold text-blue-600 hover:underline font-mono">
                {item.loanNo}
              </Link>
            ),
          },
          {
            header: 'Borrower Member',
            accessor: (item: LoanAccount) => {
              const b = extractMemberInfo(item.memberId, { name: item.memberName });
              return (
                <div>
                  <span className="font-semibold text-slate-900 block">{b.name || item.memberName}</span>
                  {b.accountNo && <span className="text-[10px] font-mono text-slate-400">{b.accountNo}</span>}
                </div>
              );
            },
          },
          {
            header: 'Guarantor',
            accessor: (item: LoanAccount) => {
              if (item.guarantorStatus === 'terminated') {
                return <span className="text-[11px] text-amber-600 font-medium">Terminated</span>;
              }
              const g = extractMemberInfo(item.guarantorMemberId, {
                name: item.guarantorName,
                accountNo: item.guarantorAccountNo,
              });
              return g.name ? (
                <div>
                  <span className="font-medium text-slate-800 block">{g.name}</span>
                  {g.accountNo && <span className="text-[10px] font-mono text-indigo-600">{g.accountNo}</span>}
                </div>
              ) : (
                <span className="text-slate-400 text-[11px]">Unlinked</span>
              );
            },
          },
          { header: 'Loan Product', accessor: 'productName', className: 'text-slate-600' },
          {
            header: 'Principal (৳)',
            accessor: (item: LoanAccount) => `৳ ${item.principalAmount.toLocaleString()}`,
            className: 'font-bold text-slate-800',
          },
          {
            header: 'Paid Amount',
            accessor: (item: LoanAccount) => `৳ ${item.paidAmount.toLocaleString()}`,
            className: 'font-semibold text-emerald-600',
          },
          {
            header: 'Outstanding Due',
            accessor: (item: LoanAccount) => `৳ ${item.dueAmount.toLocaleString()}`,
            className: 'font-bold text-rose-600',
          },
          {
            header: 'Status',
            accessor: (item: LoanAccount) => (
              <Badge variant={(STATUS_VARIANTS[item.status] || 'info') as 'success' | 'warning' | 'info' | 'danger'}>
                {item.status.replace('_', ' ')}
              </Badge>
            ),
          },
        ]}
        data={loans}
        actions={(loan: LoanAccount) => (
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => {
                setPdfLoanId(loan._id);
                setShowPdfModal(true);
              }}
              title="Download 2-Page Loan Application PDF"
              className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs rounded-lg transition-colors"
            >
              PDF
            </button>
            <Link
              href={`/loans/${loan._id}`}
              className="px-3 py-1 bg-slate-100 hover:bg-blue-50 text-blue-600 font-bold text-xs rounded-lg transition-colors"
            >
              View
            </Link>
          </div>
        )}
      />

      {/* New Loan Application Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="New Loan Application"
        footer={
          <>
            <button onClick={() => setIsModalOpen(false)} className="px-4 py-2 bg-slate-100 text-slate-600 rounded-lg text-xs">
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg text-xs disabled:opacity-60 font-semibold"
            >
              {saving ? 'Submitting...' : 'Submit Application'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs max-h-[72vh] overflow-y-auto pr-1">
          {modalError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 px-3 py-2 rounded-lg text-[11px] font-semibold">
              {modalError}
            </div>
          )}
          <div>
            <label className="block font-bold text-slate-700 mb-1">Borrower Member *</label>
            <select
              className={inputClass}
              value={form.memberId}
              onChange={(e) => {
                const nextId = e.target.value;
                const m = members.find((x) => x._id === nextId);
                setForm((f) => ({
                  ...f,
                  memberId: nextId,
                  memberName: m?.name ?? '',
                  branch: m?.branch || f.branch,
                }));
                if (selectedGuarantor && selectedGuarantor._id === nextId) {
                  setSelectedGuarantor(null);
                }
              }}
            >
              <option value="">-- Select Active Member --</option>
              {members.map((m) => (
                <option key={m._id} value={m._id}>
                  {m.name} ({m.accountNo})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Loan Product *</label>
              <select className={inputClass} value={form.productId} onChange={(e) => handleProductChange(e.target.value)}>
                <option value="">-- Select Product --</option>
                {products.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name} ({p.interestRate}%)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Branch</label>
              <select className={inputClass} value={form.branch} onChange={(e) => setForm((f) => ({ ...f, branch: e.target.value }))}>
                {branches.map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Principal Amount (৳) *</label>
              <input
                type="number"
                className={inputClass}
                value={form.principalAmount}
                onChange={(e) => setForm((f) => ({ ...f, principalAmount: e.target.value }))}
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">No. of Installments</label>
              <input
                type="number"
                className={inputClass}
                value={form.installments}
                onChange={(e) => setForm((f) => ({ ...f, installments: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Loan Purpose</label>
            <input
              type="text"
              className={inputClass}
              value={form.purpose}
              onChange={(e) => setForm((f) => ({ ...f, purpose: e.target.value }))}
              placeholder="e.g. Home renovation, Business expansion"
            />
          </div>
          <div className="pt-2 border-t border-slate-100">
            <MemberGuarantorSearch
              excludeMemberId={form.memberId}
              selectedGuarantor={selectedGuarantor}
              onSelect={setSelectedGuarantor}
              relation={guarantorRelation}
              onRelationChange={setGuarantorRelation}
              required
            />
          </div>
        </div>
      </Modal>

      <LoanApplicationFormModal
        isOpen={showPdfModal}
        onClose={() => setShowPdfModal(false)}
        loanId={pdfLoanId}
      />
    </AppLayout>
  );
}
