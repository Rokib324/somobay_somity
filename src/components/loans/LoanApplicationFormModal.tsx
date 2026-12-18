'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Modal } from '@/components/ui/Modal';
import {
  buildLoanApplicationFormHtml,
  createBlankLoanFormData,
  numberToEnglishWords,
  type LoanApplicationFormData,
} from '@/lib/loan-form-template';

export interface LoanApplicationFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  loanId?: string;
  memberId?: string;
  initialOverrides?: Partial<LoanApplicationFormData>;
}

export function LoanApplicationFormModal({
  isOpen,
  onClose,
  loanId,
  memberId,
  initialOverrides,
}: LoanApplicationFormModalProps) {
  const [formData, setFormData] = useState<LoanApplicationFormData>(() =>
    createBlankLoanFormData()
  );
  const [tab, setTab] = useState<'page1' | 'page2' | 'preview'>('preview');
  const [loadingData, setLoadingData] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const hydrateFromServer = useCallback(async () => {
    const blank = createBlankLoanFormData();
    if (!loanId && !memberId) {
      if (initialOverrides) {
        setFormData({
          ...blank,
          ...initialOverrides,
          expenses: { ...blank.expenses, ...(initialOverrides.expenses || {}) },
          otherOrgLoan: { ...blank.otherOrgLoan, ...(initialOverrides.otherOrgLoan || {}) },
          officeSection: { ...blank.officeSection, ...(initialOverrides.officeSection || {}) },
        });
      } else {
        setFormData(blank);
      }
      return;
    }

    setLoadingData(true);
    setErrorMsg('');
    try {
      const qs = new URLSearchParams({ preview: '1' });
      if (loanId) qs.set('loanId', loanId);
      if (memberId) qs.set('memberId', memberId);

      const res = await fetch(`/api/loans/application-form/pdf?${qs}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to hydrate loan application form');

      const hydrated: LoanApplicationFormData = json.formData || blank;
      if (initialOverrides) {
        setFormData({
          ...hydrated,
          ...initialOverrides,
          expenses: { ...hydrated.expenses, ...(initialOverrides.expenses || {}) },
          otherOrgLoan: { ...hydrated.otherOrgLoan, ...(initialOverrides.otherOrgLoan || {}) },
          officeSection: { ...hydrated.officeSection, ...(initialOverrides.officeSection || {}) },
          guarantorRows:
            initialOverrides.guarantorRows?.length ? initialOverrides.guarantorRows : hydrated.guarantorRows,
        });
      } else {
        setFormData(hydrated);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load pre-filled form data');
    } finally {
      setLoadingData(false);
    }
  }, [loanId, memberId, initialOverrides]);

  useEffect(() => {
    if (isOpen) {
      setTab(loanId || memberId || initialOverrides ? 'preview' : 'page1');
      hydrateFromServer();
    }
  }, [isOpen, hydrateFromServer, loanId, memberId, initialOverrides]);

  const recalcTotals = (next: LoanApplicationFormData): LoanApplicationFormData => {
    const parseNum = (s: string) => {
      const cleaned = String(s || '').replace(/[^0-9.]/g, '');
      return Number(cleaned) || 0;
    };
    const inc = next.incomeRows.reduce((s, r) => s + parseNum(r.amount), 0);
    const exp =
      parseNum(next.expenses.houseRentOrFood) +
      parseNum(next.expenses.foodOrClothing) +
      parseNum(next.expenses.education) +
      parseNum(next.expenses.transport) +
      parseNum(next.expenses.medical) +
      parseNum(next.expenses.ownLoanInstallment) +
      parseNum(next.expenses.familyOtherLoans) +
      parseNum(next.expenses.utilityBills);

    const net = inc - exp;
    return {
      ...next,
      totalIncome: inc > 0 ? inc.toLocaleString() : next.totalIncome,
      totalExpense: exp > 0 ? exp.toLocaleString() : next.totalExpense,
      netSurplus: inc > 0 || exp > 0 ? net.toLocaleString() : next.netSurplus,
    };
  };

  const openHtmlPrintPreview = (htmlToPrint: string) => {
    const win = window.open('', '_blank', 'width=940,height=1050');
    if (!win) {
      alert('Please allow browser popups to open Print / Save as PDF preview.');
      return;
    }
    win.document.write(htmlToPrint);
    win.document.close();
  };

  const handleDownloadPdf = async () => {
    setErrorMsg('');
    setDownloadingPdf(true);
    try {
      const res = await fetch('/api/loans/application-form/pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loanId, memberId, formData, format: 'pdf' }),
      });

      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/pdf')) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const tag = (formData.serialNo || formData.memberNo || 'Blank').replace(/[^a-zA-Z0-9_-]/g, '-');
        a.href = url;
        a.download = `Loan-Application-Form-${tag}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        return;
      }

      const json = await res.json();
      if (json.fallbackHtml) {
        openHtmlPrintPreview(json.fallbackHtml);
        return;
      }
      if (!res.ok) throw new Error(json.error || 'PDF download failed');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF download failed');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handlePrintWindow = () => {
    openHtmlPrintPreview(buildLoanApplicationFormHtml(formData, { autoPrint: true }));
  };

  const inputCls =
    'w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-400';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Official Cooperative Loan Application Form (ঋণের আবেদন পত্র — PDF)"
      maxWidthClass="max-w-4xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setFormData(createBlankLoanFormData())}
              className="px-3 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 rounded-lg text-xs font-semibold"
            >
              Reset Blank Form
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 border border-slate-200 bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold"
            >
              Close
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handlePrintWindow}
              className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-bold flex items-center gap-1.5"
            >
              <i className="fa-solid fa-print" /> Print / Save PDF
            </button>
            <button
              type="button"
              disabled={downloadingPdf}
              onClick={handleDownloadPdf}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
            >
              <i className="fa-solid fa-file-pdf" />
              {downloadingPdf ? 'Generating PDF...' : 'Download Official PDF'}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Mode Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-100 pb-2.5">
          {[
            { id: 'preview', label: 'A4 PDF Preview (Pages ১ & ২)' },
            { id: 'page1', label: 'Fill Page ১ (Applicant, Income & Expense)' },
            { id: 'page2', label: 'Fill Page ২ (Co-ops, Guarantors & Office)' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as 'preview' | 'page1' | 'page2')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                tab === t.id ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
            {errorMsg}
          </div>
        )}

        {loadingData ? (
          <div className="flex items-center justify-center py-12">
            <div className="w-7 h-7 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <>
            {tab === 'preview' && (
              <div className="space-y-2">
                <p className="text-[11px] text-slate-500">
                  Exact 2-page A4 cooperative layout adapted for Somity Online Co-operative Society Ltd. Edit fields in tabs above or download PDF directly.
                </p>
                <div className="border border-slate-300 rounded-lg overflow-hidden bg-slate-100 h-[56vh]">
                  <iframe
                    title="Loan Application Form PDF Preview"
                    srcDoc={buildLoanApplicationFormHtml(formData)}
                    className="w-full h-full bg-white"
                  />
                </div>
              </div>
            )}

            {tab === 'page1' && (
              <div className="space-y-4 text-xs max-h-[56vh] overflow-y-auto pr-1">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Serial / ক্রমিক নং</label>
                    <input className={inputCls} value={formData.serialNo} onChange={(e) => setFormData({ ...formData, serialNo: e.target.value })} placeholder="e.g. 1355" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Form No / ফর্ম নং</label>
                    <input className={inputCls} value={formData.formNo} onChange={(e) => setFormData({ ...formData, formNo: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Date / তারিখ</label>
                    <input className={inputCls} value={formData.applicationDate} onChange={(e) => setFormData({ ...formData, applicationDate: e.target.value })} placeholder="DD/MM/YYYY" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Receipt No / প্রাপ্তি নং</label>
                    <input className={inputCls} value={formData.receiptNo} onChange={(e) => setFormData({ ...formData, receiptNo: e.target.value })} />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">আবেদনকারীর নাম</label>
                    <input className={inputCls} value={formData.applicantName} onChange={(e) => setFormData({ ...formData, applicantName: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">সদস্য নং</label>
                    <input className={inputCls} value={formData.memberNo} onChange={(e) => setFormData({ ...formData, memberNo: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">সঞ্চয়ী হিঃ নং</label>
                    <input className={inputCls} value={formData.savingsAccountNo} onChange={(e) => setFormData({ ...formData, savingsAccountNo: e.target.value })} />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">পিতার নাম</label>
                    <input className={inputCls} value={formData.fatherName} onChange={(e) => setFormData({ ...formData, fatherName: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">মাতার নাম</label>
                    <input className={inputCls} value={formData.motherName} onChange={(e) => setFormData({ ...formData, motherName: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">স্বামী/স্ত্রীর নাম</label>
                    <input className={inputCls} value={formData.spouseName} onChange={(e) => setFormData({ ...formData, spouseName: e.target.value })} />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">বয়স</label>
                    <input className={inputCls} value={formData.age} onChange={(e) => setFormData({ ...formData, age: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">জন্ম তারিখ</label>
                    <input className={inputCls} value={formData.dateOfBirth} onChange={(e) => setFormData({ ...formData, dateOfBirth: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">জেলা</label>
                    <input className={inputCls} value={formData.district} onChange={(e) => setFormData({ ...formData, district: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">মোবাইল নং</label>
                    <input className={inputCls} value={formData.mobile} onChange={(e) => setFormData({ ...formData, mobile: e.target.value })} />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">গ্রাম / স্থায়ী ঠিকানা</label>
                    <input className={inputCls} value={formData.village} onChange={(e) => setFormData({ ...formData, village: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">পোঃ অঃ</label>
                    <input className={inputCls} value={formData.postOffice} onChange={(e) => setFormData({ ...formData, postOffice: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">থানা</label>
                    <input className={inputCls} value={formData.thana} onChange={(e) => setFormData({ ...formData, thana: e.target.value })} />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">পেশা (Occupation)</label>
                    <input className={inputCls} value={formData.occupation} onChange={(e) => setFormData({ ...formData, occupation: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">কর্মস্থলের নাম ও ঠিকানা</label>
                    <input className={inputCls} value={formData.workplaceNameAddress} onChange={(e) => setFormData({ ...formData, workplaceNameAddress: e.target.value })} />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">নিজস্ব জমি (কাঠা/শতাংশ)</label>
                    <input className={inputCls} value={formData.ownLandAmount} onChange={(e) => setFormData({ ...formData, ownLandAmount: e.target.value })} />
                  </div>
                </div>

                {/* Section 8 Income */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                  <p className="font-bold text-slate-800">৮। আয়ের বিবরণ (মাসিক টাকা)</p>
                  {formData.incomeRows.map((row, idx) => (
                    <div key={idx} className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <input className={inputCls} placeholder="নাম" value={row.name} onChange={(e) => {
                        const rows = [...formData.incomeRows];
                        rows[idx] = { ...rows[idx], name: e.target.value };
                        setFormData(recalcTotals({ ...formData, incomeRows: rows }));
                      }} />
                      <input className={inputCls} placeholder="পেশা" value={row.occupation} onChange={(e) => {
                        const rows = [...formData.incomeRows];
                        rows[idx] = { ...rows[idx], occupation: e.target.value };
                        setFormData(recalcTotals({ ...formData, incomeRows: rows }));
                      }} />
                      <input className={inputCls} placeholder="সম্পর্ক" value={row.relation} onChange={(e) => {
                        const rows = [...formData.incomeRows];
                        rows[idx] = { ...rows[idx], relation: e.target.value };
                        setFormData(recalcTotals({ ...formData, incomeRows: rows }));
                      }} />
                      <input className={inputCls} placeholder="টাকা" value={row.amount} onChange={(e) => {
                        const rows = [...formData.incomeRows];
                        rows[idx] = { ...rows[idx], amount: e.target.value };
                        setFormData(recalcTotals({ ...formData, incomeRows: rows }));
                      }} />
                    </div>
                  ))}
                </div>

                {/* Section 9 Expenses */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                  <p className="font-bold text-slate-800">৯। মাসিক ব্যয় ও শেয়ার</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <input className={inputCls} placeholder="(১) ঘরভাড়া" value={formData.expenses.houseRentOrFood} onChange={(e) => setFormData(recalcTotals({ ...formData, expenses: { ...formData.expenses, houseRentOrFood: e.target.value } }))} />
                    <input className={inputCls} placeholder="(২) খাবার/কাপড়" value={formData.expenses.foodOrClothing} onChange={(e) => setFormData(recalcTotals({ ...formData, expenses: { ...formData.expenses, foodOrClothing: e.target.value } }))} />
                    <input className={inputCls} placeholder="(৩) শিক্ষা" value={formData.expenses.education} onChange={(e) => setFormData(recalcTotals({ ...formData, expenses: { ...formData.expenses, education: e.target.value } }))} />
                    <input className={inputCls} placeholder="(৪) যাতায়াত" value={formData.expenses.transport} onChange={(e) => setFormData(recalcTotals({ ...formData, expenses: { ...formData.expenses, transport: e.target.value } }))} />
                    <input className={inputCls} placeholder="(৫) চিকিৎসা" value={formData.expenses.medical} onChange={(e) => setFormData(recalcTotals({ ...formData, expenses: { ...formData.expenses, medical: e.target.value } }))} />
                    <input className={inputCls} placeholder="(৬) ঋণের কিস্তি" value={formData.expenses.ownLoanInstallment} onChange={(e) => setFormData(recalcTotals({ ...formData, expenses: { ...formData.expenses, ownLoanInstallment: e.target.value } }))} />
                    <input className={inputCls} placeholder="পরিবারের ঋণ" value={formData.expenses.familyOtherLoans} onChange={(e) => setFormData(recalcTotals({ ...formData, expenses: { ...formData.expenses, familyOtherLoans: e.target.value } }))} />
                    <input className={inputCls} placeholder="(৭) বিদ্যুৎ/গ্যাস" value={formData.expenses.utilityBills} onChange={(e) => setFormData(recalcTotals({ ...formData, expenses: { ...formData.expenses, utilityBills: e.target.value } }))} />
                  </div>
                  <div className="flex flex-wrap gap-3 pt-1 items-center">
                    <span className="font-bold text-emerald-700">মোট আয়: {formData.totalIncome || '0'}</span>
                    <span className="font-bold text-rose-700">মোট ব্যয়: {formData.totalExpense || '0'}</span>
                    <span className="font-bold text-blue-700">নিট আয়: {formData.netSurplus || '0'}</span>
                    <label className="flex items-center gap-1 font-semibold">
                      <input type="checkbox" checked={formData.shareFourMonthsAgo} onChange={(e) => setFormData({ ...formData, shareFourMonthsAgo: e.target.checked })} /> ৪ মাস পূর্বের শেয়ার
                    </label>
                    <label className="flex items-center gap-1 font-semibold">
                      <input type="checkbox" checked={formData.shareSixMonthsAgo} onChange={(e) => setFormData({ ...formData, shareSixMonthsAgo: e.target.checked })} /> ৬ মাস পূর্বের শেয়ার
                    </label>
                  </div>
                </div>

                {/* Section 10 - 14 */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">১০। আবেদনকৃত ঋণের পরিমাণ (টাকা)</label>
                    <input
                      className={inputCls}
                      value={formData.requestedAmount}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const num = Number(raw.replace(/[^0-9.]/g, ''));
                        setFormData({
                          ...formData,
                          requestedAmount: raw,
                          requestedAmountWords: num > 0 ? numberToEnglishWords(num) : formData.requestedAmountWords,
                        });
                      }}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">১১। ঋণ গ্রহণের উদ্দেশ্য</label>
                    <input className={inputCls} value={formData.loanPurpose} onChange={(e) => setFormData({ ...formData, loanPurpose: e.target.value })} />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">১২। পরিশোধ কিস্তি সংখ্যা</label>
                    <select
                      className={inputCls}
                      value={formData.preferredInstallments}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          preferredInstallments: e.target.value as LoanApplicationFormData['preferredInstallments'],
                        })
                      }
                    >
                      <option value="">নির্বাচন করুন / Blank</option>
                      <option value="36">৩৬ কিস্তিতে</option>
                      <option value="48">৪৮ কিস্তিতে</option>
                      <option value="60">৬০ কিস্তিতে</option>
                      <option value="custom">অন্যান্য (Custom)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">১৪। ঋণ গ্রহণের মাধ্যম</label>
                    <select
                      className={inputCls}
                      value={formData.disbursementPreference}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          disbursementPreference: e.target.value as LoanApplicationFormData['disbursementPreference'],
                        })
                      }
                    >
                      <option value="">নির্বাচন করুন / Blank</option>
                      <option value="savings_transfer">সঞ্চয়ী হিসাবে স্থানান্তরের মাধ্যমে</option>
                      <option value="bank_check">ব্যাংক চেক / নগদ</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {tab === 'page2' && (
              <div className="space-y-4 text-xs max-h-[56vh] overflow-y-auto pr-1">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                  <p className="font-bold text-slate-800">অন্যান্য সমিতির সদস্য বিবরণ (প্রথম ২ সারি)</p>
                  {[0, 1].map((idx) => (
                    <div key={idx} className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      <input className={inputCls} placeholder="সমিতির নাম ও ঠিকানা" value={formData.otherCoopRows[idx]?.societyNameAddress || ''} onChange={(e) => {
                        const rows = [...formData.otherCoopRows];
                        rows[idx] = { ...rows[idx], societyNameAddress: e.target.value };
                        setFormData({ ...formData, otherCoopRows: rows });
                      }} />
                      <input className={inputCls} placeholder="সদস্য নং" value={formData.otherCoopRows[idx]?.memberNo || ''} onChange={(e) => {
                        const rows = [...formData.otherCoopRows];
                        rows[idx] = { ...rows[idx], memberNo: e.target.value };
                        setFormData({ ...formData, otherCoopRows: rows });
                      }} />
                      <input className={inputCls} placeholder="বকেয়া ঋণ" value={formData.otherCoopRows[idx]?.outstandingLoan || ''} onChange={(e) => {
                        const rows = [...formData.otherCoopRows];
                        rows[idx] = { ...rows[idx], outstandingLoan: e.target.value };
                        setFormData({ ...formData, otherCoopRows: rows });
                      }} />
                      <input className={inputCls} placeholder="মাসিক কিস্তি" value={formData.otherCoopRows[idx]?.monthlyInstallment || ''} onChange={(e) => {
                        const rows = [...formData.otherCoopRows];
                        rows[idx] = { ...rows[idx], monthlyInstallment: e.target.value };
                        setFormData({ ...formData, otherCoopRows: rows });
                      }} />
                      <input className={inputCls} placeholder="সমিতির ফোন" value={formData.otherCoopRows[idx]?.societyPhone || ''} onChange={(e) => {
                        const rows = [...formData.otherCoopRows];
                        rows[idx] = { ...rows[idx], societyPhone: e.target.value };
                        setFormData({ ...formData, otherCoopRows: rows });
                      }} />
                    </div>
                  ))}
                </div>

                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                  <p className="font-bold text-slate-800">জামিনদারদের পূর্ণ বিবরণ (সর্বাধিক ৬ জন)</p>
                  {formData.guarantorRows.slice(0, 3).map((g, idx) => (
                    <div key={idx} className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                      <input className={inputCls} placeholder={`জামিনদার ${idx + 1} নাম`} value={g.name} onChange={(e) => {
                        const rows = [...formData.guarantorRows];
                        rows[idx] = { ...rows[idx], name: e.target.value };
                        setFormData({ ...formData, guarantorRows: rows });
                      }} />
                      <input className={inputCls} placeholder="সদস্য নং" value={g.memberNo} onChange={(e) => {
                        const rows = [...formData.guarantorRows];
                        rows[idx] = { ...rows[idx], memberNo: e.target.value };
                        setFormData({ ...formData, guarantorRows: rows });
                      }} />
                      <input className={inputCls} placeholder="বর্তমান ঠিকানা" value={g.presentAddress} onChange={(e) => {
                        const rows = [...formData.guarantorRows];
                        rows[idx] = { ...rows[idx], presentAddress: e.target.value };
                        setFormData({ ...formData, guarantorRows: rows });
                      }} />
                      <input className={inputCls} placeholder="মোবাইল" value={g.mobile} onChange={(e) => {
                        const rows = [...formData.guarantorRows];
                        rows[idx] = { ...rows[idx], mobile: e.target.value };
                        setFormData({ ...formData, guarantorRows: rows });
                      }} />
                      <input className={inputCls} placeholder="বর্তমান শেয়ার" value={g.currentShare} onChange={(e) => {
                        const rows = [...formData.guarantorRows];
                        rows[idx] = { ...rows[idx], currentShare: e.target.value };
                        setFormData({ ...formData, guarantorRows: rows });
                      }} />
                      <input className={inputCls} placeholder="বকেয়া ঋণ" value={g.outstandingLoan} onChange={(e) => {
                        const rows = [...formData.guarantorRows];
                        rows[idx] = { ...rows[idx], outstandingLoan: e.target.value };
                        setFormData({ ...formData, guarantorRows: rows });
                      }} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
