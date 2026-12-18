'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { MemberGuarantorSearch, type GuarantorCandidate } from '@/components/members/MemberGuarantorSearch';
import { LoanApplicationFormModal } from '@/components/loans/LoanApplicationFormModal';
import { buildLoanSchedule } from '@/lib/loan-calculator';
import { numberToEnglishWords, type LoanApplicationFormData } from '@/lib/loan-form-template';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

interface MemberItem {
  _id: string;
  name: string;
  accountNo: string;
  mobile: string;
  nid?: string;
  branch: string;
  category: string;
  status: string;
  totalDeposit: number;
}

interface LoanProductItem {
  _id: string;
  name: string;
  code: string;
  interestRate: number;
  interestType: 'flat' | 'declining';
  minAmount: number;
  maxAmount: number;
  minTermMonths: number;
  maxTermMonths: number;
  installmentType: 'Daily' | 'Weekly' | 'Monthly';
  status: 'active' | 'inactive';
}

const inputClass =
  'w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-300';

export default function ApplyLoanPage() {
  const router = useRouter();
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [products, setProducts] = useState<LoanProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [showPdfModal, setShowPdfModal] = useState(false);

  const [selectedGuarantor, setSelectedGuarantor] = useState<GuarantorCandidate | null>(null);
  const [guarantorRelation, setGuarantorRelation] = useState('');

  const [form, setForm] = useState({
    memberId: '',
    memberName: '',
    productId: '',
    productName: '',
    principalAmount: '',
    interestRate: '12',
    interestType: 'flat' as 'flat' | 'declining',
    installments: '12',
    installmentType: 'Monthly' as 'Daily' | 'Weekly' | 'Monthly',
    branch: 'Main Branch',
    purpose: '',
  });

  useEffect(() => {
    Promise.all([
      fetch('/api/members?limit=200&status=active').then((r) => r.json()),
      fetch('/api/loans/products').then((r) => r.json()),
    ])
      .then(([memData, prodData]) => {
        const activeMembers: MemberItem[] = memData.members || [];
        const activeProducts: LoanProductItem[] = (prodData.products || []).filter(
          (p: LoanProductItem) => p.status === 'active'
        );

        setMembers(activeMembers);
        setProducts(activeProducts);

        setForm((f) => ({
          ...f,
          memberId: activeMembers[0]?._id || '',
          memberName: activeMembers[0]?.name || '',
          branch: activeMembers[0]?.branch || f.branch,
          productId: activeProducts[0]?._id || '',
          productName: activeProducts[0]?.name || '',
          principalAmount: activeProducts[0] ? String(activeProducts[0].minAmount) : '',
          interestRate: activeProducts[0] ? String(activeProducts[0].interestRate) : '12',
          interestType: activeProducts[0]?.interestType || 'flat',
          installments: activeProducts[0] ? String(activeProducts[0].minTermMonths) : '12',
          installmentType: activeProducts[0]?.installmentType || 'Monthly',
        }));
      })
      .finally(() => setLoading(false));
  }, []);

  const selectedMember = members.find((m) => m._id === form.memberId);
  const selectedProduct = products.find((p) => p._id === form.productId);

  const handleProductChange = (productId: string) => {
    const p = products.find((x) => x._id === productId);
    if (!p) return;
    setForm((f) => ({
      ...f,
      productId: p._id,
      productName: p.name,
      interestRate: String(p.interestRate),
      interestType: p.interestType || 'flat',
      installmentType: p.installmentType || 'Monthly',
      installments: String(
        Math.min(Math.max(Number(f.installments) || p.minTermMonths, p.minTermMonths), p.maxTermMonths)
      ),
      principalAmount:
        f.principalAmount && Number(f.principalAmount) >= p.minAmount && Number(f.principalAmount) <= p.maxAmount
          ? f.principalAmount
          : String(p.minAmount),
    }));
  };

  // Accurate schedule simulation strictly from entered/configured parameters (zero hardcoded figures)
  const simulation = useMemo(() => {
    return buildLoanSchedule({
      principalAmount: parseFloat(form.principalAmount) || 0,
      interestRate: parseFloat(form.interestRate) || 0,
      interestType: form.interestType,
      installments: parseInt(form.installments, 10) || 0,
      installmentType: form.installmentType,
      startDate: new Date(),
    });
  }, [form.principalAmount, form.interestRate, form.interestType, form.installments, form.installmentType]);

  const pdfInitialOverrides = useMemo<Partial<LoanApplicationFormData>>(() => {
    const principal = simulation.principalAmount || 0;
    const instCount = simulation.installments || 0;
    return {
      requestedAmount: principal > 0 ? principal.toLocaleString() : '',
      requestedAmountWords: principal > 0 ? numberToEnglishWords(principal) : '',
      loanPurpose: form.purpose || form.productName || '',
      preferredInstallments:
        instCount === 36 ? '36' : instCount === 48 ? '48' : instCount === 60 ? '60' : instCount > 0 ? 'custom' : '',
      customInstallmentsNote:
        instCount > 0 && ![36, 48, 60].includes(instCount)
          ? `${instCount} টি (${simulation.installmentType})`
          : '',
      guarantorRows: selectedGuarantor
        ? [
            {
              sl: '১',
              name: selectedGuarantor.name,
              memberNo: selectedGuarantor.accountNo,
              presentAddress: selectedGuarantor.presentAddress || selectedGuarantor.branch || '',
              mobile: selectedGuarantor.mobile,
              currentShare: (selectedGuarantor.totalDeposit || 0).toLocaleString(),
              outstandingLoan: '',
            },
            { sl: '২', name: '', memberNo: '', presentAddress: '', mobile: '', currentShare: '', outstandingLoan: '' },
            { sl: '৩', name: '', memberNo: '', presentAddress: '', mobile: '', currentShare: '', outstandingLoan: '' },
            { sl: '৪', name: '', memberNo: '', presentAddress: '', mobile: '', currentShare: '', outstandingLoan: '' },
            { sl: '৫', name: '', memberNo: '', presentAddress: '', mobile: '', currentShare: '', outstandingLoan: '' },
            { sl: '৬', name: '', memberNo: '', presentAddress: '', mobile: '', currentShare: '', outstandingLoan: '' },
          ]
        : undefined,
    };
  }, [simulation, form.purpose, form.productName, selectedGuarantor]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!form.memberId) {
      setErrorMsg('Please select an active borrowing member.');
      return;
    }
    if (!form.productId) {
      setErrorMsg('Please select a loan product scheme.');
      return;
    }
    if (simulation.principalAmount <= 0 || simulation.installments <= 0) {
      setErrorMsg('Please enter valid principal amount and installment count.');
      return;
    }
    if (selectedProduct) {
      if (
        simulation.principalAmount < selectedProduct.minAmount ||
        simulation.principalAmount > selectedProduct.maxAmount
      ) {
        setErrorMsg(
          `Principal must be between ৳ ${selectedProduct.minAmount.toLocaleString()} and ৳ ${selectedProduct.maxAmount.toLocaleString()} for ${selectedProduct.name}.`
        );
        return;
      }
      if (
        simulation.installments < selectedProduct.minTermMonths ||
        simulation.installments > selectedProduct.maxTermMonths
      ) {
        setErrorMsg(
          `Installments must be between ${selectedProduct.minTermMonths} and ${selectedProduct.maxTermMonths} for ${selectedProduct.name}.`
        );
        return;
      }
    }
    if (!selectedGuarantor) {
      setErrorMsg('Please search and link an existing active member as Personal Guarantor.');
      return;
    }
    if (selectedGuarantor._id === form.memberId) {
      setErrorMsg('A member cannot act as guarantor for their own loan.');
      return;
    }
    if (!guarantorRelation.trim()) {
      setErrorMsg('Please select the guarantor’s relationship with the borrower.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/loans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberId: form.memberId,
          memberName: selectedMember?.name || form.memberName,
          productId: form.productId,
          productName: form.productName,
          principalAmount: simulation.principalAmount,
          interestRate: simulation.interestRate,
          interestType: simulation.interestType,
          installments: simulation.installments,
          installmentType: simulation.installmentType,
          branch: selectedMember?.branch || form.branch,
          purpose: form.purpose.trim(),
          guarantorMemberId: selectedGuarantor._id,
          guarantorRelation: guarantorRelation.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to submit loan application.');
        return;
      }

      alert(`Loan application ${data.loanNo || ''} submitted and placed in Loan Approvals queue.`);
      router.push(data._id ? `/loans/${data._id}` : '/loans/approvals');
    } catch {
      setErrorMsg('Network error while submitting loan application.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppLayout>
      <PageHeader
        title="Loan Application Submission"
        subtitle="Originate new member credit application with configured product rules, linked personal guarantor, and live schedule preview."
        breadcrumbs={[
          { label: 'Loans', href: '/loans' },
          { label: 'Apply' },
        ]}
        action={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowPdfModal(true)}
              className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-lg shadow-sm transition-colors flex items-center gap-1.5"
            >
              <i className="fa-solid fa-file-pdf"></i>
              Loan Form (PDF)
            </button>
            <Link
              href="/loans/products"
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg transition-colors flex items-center gap-1.5"
            >
              <i className="fa-solid fa-sliders"></i>
              Products
            </Link>
            <Link
              href="/loans/approvals"
              className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-lg shadow-sm transition-colors flex items-center gap-1.5"
            >
              <i className="fa-solid fa-list-check"></i>
              Approval Queue
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 max-w-6xl mx-auto">
        {/* Application Form */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-6 card-shadow space-y-5">
          {loading ? (
            <div className="flex items-center justify-center h-48">
              <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              {errorMsg && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 px-3.5 py-2.5 rounded-lg text-xs font-semibold flex items-center gap-2">
                  <i className="fa-solid fa-circle-exclamation shrink-0"></i>
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Member Selection */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Select Borrower Member *</label>
                <select
                  className={inputClass}
                  value={form.memberId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const m = members.find((x) => x._id === nextId);
                    setForm((f) => ({
                      ...f,
                      memberId: nextId,
                      memberName: m?.name || '',
                      branch: m?.branch || f.branch,
                    }));
                    if (selectedGuarantor && selectedGuarantor._id === nextId) {
                      setSelectedGuarantor(null);
                    }
                  }}
                >
                  {members.length === 0 ? (
                    <option value="">No active members found</option>
                  ) : (
                    members.map((m) => (
                      <option key={m._id} value={m._id}>
                        {m.name} ({m.accountNo}) — {m.branch} [Savings: ৳ {(m.totalDeposit || 0).toLocaleString()}]
                      </option>
                    ))
                  )}
                </select>
              </div>

              {/* Member Quick Info Banner */}
              {selectedMember && (
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div>
                    <span className="text-[10px] text-blue-600 block">Member ID:</span>
                    <span className="font-mono font-bold text-slate-900">{selectedMember.accountNo}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-blue-600 block">Category:</span>
                    <span className="font-bold text-slate-800">{selectedMember.category}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-blue-600 block">Mobile:</span>
                    <span className="font-bold text-slate-800">{selectedMember.mobile}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-blue-600 block">Passbook Savings:</span>
                    <span className="font-black text-emerald-700 font-mono">
                      ৳ {(selectedMember.totalDeposit || 0).toLocaleString()}
                    </span>
                  </div>
                </div>
              )}

              {/* Loan Scheme & Amount */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Loan Product / Scheme *</label>
                  <select
                    className={inputClass}
                    value={form.productId}
                    onChange={(e) => handleProductChange(e.target.value)}
                  >
                    {products.length === 0 ? (
                      <option value="">No active loan products configured</option>
                    ) : (
                      products.map((p) => (
                        <option key={p._id} value={p._id}>
                          {p.name} ({p.interestRate}% p.a. • {p.interestType === 'declining' ? 'Reducing' : 'Flat'})
                        </option>
                      ))
                    )}
                  </select>
                  {selectedProduct && (
                    <span className="text-[10px] text-slate-400 mt-1 block">
                      Allowed: ৳{selectedProduct.minAmount.toLocaleString()}–৳{selectedProduct.maxAmount.toLocaleString()} • {selectedProduct.minTermMonths}–{selectedProduct.maxTermMonths} installments
                    </span>
                  )}
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Requested Principal (৳) *</label>
                  <input
                    type="number"
                    min={selectedProduct?.minAmount || 1}
                    max={selectedProduct?.maxAmount}
                    step="any"
                    className={inputClass}
                    placeholder="Enter loan principal amount"
                    value={form.principalAmount}
                    onChange={(e) => setForm((f) => ({ ...f, principalAmount: e.target.value }))}
                  />
                </div>
              </div>

              {/* Interest, Term, Frequency */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Interest Rate (% p.a.)</label>
                  <input
                    type="number"
                    step="0.1"
                    readOnly={Boolean(selectedProduct)}
                    className={`${inputClass} ${selectedProduct ? 'bg-slate-100 text-slate-600 cursor-not-allowed' : ''}`}
                    value={form.interestRate}
                    onChange={(e) => setForm((f) => ({ ...f, interestRate: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Interest Method</label>
                  <input
                    type="text"
                    readOnly
                    className={`${inputClass} bg-slate-100 text-slate-600 cursor-not-allowed`}
                    value={form.interestType === 'declining' ? 'Reducing Balance' : 'Flat Rate'}
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Installment Count *</label>
                  <input
                    type="number"
                    min={selectedProduct?.minTermMonths || 1}
                    max={selectedProduct?.maxTermMonths || 120}
                    className={inputClass}
                    value={form.installments}
                    onChange={(e) => setForm((f) => ({ ...f, installments: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Frequency</label>
                  <select
                    className={inputClass}
                    value={form.installmentType}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        installmentType: e.target.value as 'Daily' | 'Weekly' | 'Monthly',
                      }))
                    }
                  >
                    <option value="Monthly">Monthly</option>
                    <option value="Weekly">Weekly</option>
                    <option value="Daily">Daily</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Purpose of Loan</label>
                <input
                  type="text"
                  placeholder="e.g. Agriculture equipment, shop expansion, working capital"
                  className={inputClass}
                  value={form.purpose}
                  onChange={(e) => setForm((f) => ({ ...f, purpose: e.target.value }))}
                />
              </div>

              {/* Linked Personal Guarantor Particulars */}
              <div className="pt-3 border-t border-slate-100">
                <MemberGuarantorSearch
                  excludeMemberId={form.memberId}
                  selectedGuarantor={selectedGuarantor}
                  onSelect={setSelectedGuarantor}
                  relation={guarantorRelation}
                  onRelationChange={setGuarantorRelation}
                  required
                />
              </div>

              <div className="pt-4 border-t border-slate-100 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => router.push('/loans')}
                  className="px-5 py-2.5 bg-slate-100 text-slate-700 font-bold rounded-lg text-xs hover:bg-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || simulation.principalAmount <= 0 || !selectedGuarantor}
                  className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-xs shadow-sm transition-colors disabled:opacity-50"
                >
                  {submitting ? 'Submitting Application...' : 'Submit Loan Application'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Live Schedule Simulation Sidebar */}
        <div className="space-y-4">
          <div className="bg-gradient-to-br from-slate-900 to-blue-950 text-white p-6 rounded-xl card-shadow space-y-4">
            <h3 className="font-black text-sm uppercase tracking-wider text-blue-200 border-b border-slate-700 pb-2 flex items-center gap-2">
              <i className="fa-solid fa-calculator text-amber-400"></i>
              Repayment Schedule Preview
            </h3>

            <div className="space-y-3 text-xs">
              <div className="flex justify-between items-center py-1 border-b border-slate-800">
                <span className="text-slate-400">Principal Amount:</span>
                <span className="font-bold text-white font-mono">৳ {simulation.principalAmount.toLocaleString()}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-800">
                <span className="text-slate-400">Interest ({simulation.interestType === 'declining' ? 'Reducing' : 'Flat'} {simulation.interestRate}%):</span>
                <span className="font-bold text-amber-400 font-mono">+ ৳ {simulation.totalInterest.toLocaleString()}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-800">
                <span className="text-slate-400">Total Repayable:</span>
                <span className="font-black text-emerald-400 text-sm font-mono">৳ {simulation.totalPayable.toLocaleString()}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-800">
                <span className="text-slate-400">Tenure / Frequency:</span>
                <span className="font-bold text-white">
                  {simulation.installments} {simulation.installmentType}
                </span>
              </div>
            </div>

            <div className="bg-blue-900/60 p-4 rounded-xl border border-blue-700 text-center space-y-1">
              <span className="text-[10px] font-bold text-blue-200 uppercase block">Installment Amount Due</span>
              <div className="text-2xl font-black text-white font-mono">
                ৳ {simulation.installmentAmount.toLocaleString()}
              </div>
              <span className="text-[10px] text-blue-300">per {simulation.installmentType.toLowerCase()} cycle</span>
            </div>

            {simulation.schedule.length > 0 && (
              <div className="pt-2 border-t border-slate-800">
                <p className="text-[10px] uppercase tracking-wider font-bold text-blue-200 mb-2">
                  Estimated Schedule Breakdown ({simulation.schedule.length} installments)
                </p>
                <div className="max-h-48 overflow-y-auto rounded-lg bg-slate-950/50 border border-slate-800 text-[11px]">
                  <table className="w-full text-left">
                    <thead className="bg-slate-900 text-slate-400 sticky top-0">
                      <tr>
                        <th className="py-1.5 px-2">#</th>
                        <th className="py-1.5 px-2">Due Date</th>
                        <th className="py-1.5 px-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {simulation.schedule.map((row) => (
                        <tr key={row.installmentNo}>
                          <td className="py-1 px-2 text-slate-400">{row.installmentNo}</td>
                          <td className="py-1 px-2 text-slate-200">{row.dueDate.toLocaleDateString()}</td>
                          <td className="py-1 px-2 text-right font-mono text-emerald-300">
                            ৳ {row.total.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow text-xs space-y-2 text-slate-600">
            <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
              <i className="fa-solid fa-circle-info text-blue-600"></i>
              Guarantor &amp; Approval Policy
            </h4>
            <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-500">
              <li>A verified active member must be linked as Personal Guarantor (synced on both profiles).</li>
              <li>Calculations and schedule rows are validated server-side against configured Loan Product terms.</li>
              <li>Submitted applications enter <strong>Loan Approvals</strong> and require authorization prior to disbursement.</li>
            </ul>
          </div>
        </div>
      </div>
      <LoanApplicationFormModal
        isOpen={showPdfModal}
        onClose={() => setShowPdfModal(false)}
        memberId={form.memberId || undefined}
        initialOverrides={pdfInitialOverrides}
      />
    </AppLayout>
  );
}
