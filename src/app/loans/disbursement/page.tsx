'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { useAuth } from '@/contexts/AuthContext';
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
  interestRate: number;
  interestType?: 'flat' | 'declining';
  installments: number;
  installmentType: string;
  branch: string;
  purpose?: string;
  applicationDate: string;
  disbursementDate?: string;
  approvedBy?: string;
  disbursedBy?: string;
  status: string;
  guarantorMemberId?: string | PopulatedMemberRef;
  guarantorName?: string;
  guarantorAccountNo?: string;
  guarantorPhone?: string;
  guarantorNid?: string;
  guarantorRelation?: string;
  guarantorStatus?: string;
}

const STATUS_COLORS: Record<string, 'warning' | 'info' | 'success' | 'danger' | 'neutral'> = {
  approved: 'info',
  active: 'success',
  disbursed: 'success',
  pending_approval: 'warning',
  overdue: 'danger',
  closed: 'neutral',
};

export default function LoanDisbursementPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'approved' | 'disbursed_history'>('approved');
  const [loans, setLoans] = useState<LoanAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState<string | null>(null);

  const fetchLoans = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/loans/disbursement?status=${activeTab}`);
      const data = await res.json();
      setLoans(data.loans ?? []);
    } finally {
      setLoading(false);
    }
  }, [activeTab]);

  useEffect(() => {
    fetchLoans();
  }, [fetchLoans]);

  const handleDisburse = async (loanId: string) => {
    if (!confirm('Confirm loan disbursement? This will mark the loan as active and anchor installment start dates.')) {
      return;
    }
    setProcessing(loanId);
    try {
      const res = await fetch('/api/loans/disbursement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loanId }),
      });
      if (!res.ok) {
        const err = await res.json();
        alert(err.error || 'Disbursement failed');
        return;
      }
      alert('Loan disbursed successfully! You can now print the Official Disbursement Report.');
      fetchLoans();
    } finally {
      setProcessing(null);
    }
  };

  // Official Disbursement Report — strictly NO repayment schedule included
  const handlePrintDisbursementReport = (loan: LoanAccount) => {
    const borrower = extractMemberInfo(loan.memberId, { name: loan.memberName });
    const guarantor =
      loan.guarantorStatus === 'terminated'
        ? null
        : extractMemberInfo(loan.guarantorMemberId, {
            name: loan.guarantorName,
            accountNo: loan.guarantorAccountNo,
            phone: loan.guarantorPhone,
            nid: loan.guarantorNid,
          });

    const printWindow = window.open('', '_blank', 'width=850,height=720');
    if (!printWindow) {
      alert('Please allow popups to print the Disbursement Report.');
      return;
    }

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Disbursement Report - ${loan.loanNo}</title>
          <style>
            @page { size: A4 portrait; margin: 14mm; }
            body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; font-size: 12px; line-height: 1.5; margin: 0; }
            .header { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 18px; }
            .header h1 { margin: 0; font-size: 18px; color: #1e3a8a; }
            .header p { margin: 2px 0 0; font-size: 11px; color: #475569; }
            .doc-title { display: inline-block; margin-top: 8px; padding: 4px 12px; background: #1e3a8a; color: #fff; font-weight: 700; font-size: 11px; border-radius: 4px; text-transform: uppercase; letter-spacing: 0.06em; }
            .amount-banner { background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 12px 16px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; }
            .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px; }
            .box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; }
            .box h3 { margin: 0 0 8px; font-size: 11px; text-transform: uppercase; color: #1e3a8a; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
            .row { display: flex; justify-content: space-between; padding: 3px 0; border-bottom: 1px dashed #f1f5f9; }
            .label { color: #64748b; }
            .val { font-weight: 700; color: #0f172a; }
            .sig-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; margin-top: 48px; }
            .sig-box { border-top: 1px solid #334155; text-align: center; padding-top: 6px; font-size: 11px; color: #475569; }
            .note { margin-top: 18px; font-size: 10px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 8px; text-align: center; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>SOMITY ONLINE COOPERATIVE SOCIETY</h1>
            <p>${loan.branch || 'Main Branch'} • Loan Disbursement &amp; Payout Verification</p>
            <div class="doc-title">Official Loan Disbursement Report</div>
          </div>

          <div class="amount-banner">
            <div>
              <div style="font-size:10px;text-transform:uppercase;color:#1d4ed8;font-weight:700;">Loan No &amp; Product</div>
              <div style="font-size:14px;font-weight:800;">${loan.loanNo} — ${loan.productName}</div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:10px;text-transform:uppercase;color:#1d4ed8;font-weight:700;">Sanctioned Principal</div>
              <div style="font-size:20px;font-weight:900;color:#1e3a8a;">৳ ${loan.principalAmount.toLocaleString()}</div>
            </div>
          </div>

          <div class="grid">
            <div class="box">
              <h3>Borrower Particulars</h3>
              <div class="row"><span class="label">Member Name</span><span class="val">${borrower.name || loan.memberName}</span></div>
              <div class="row"><span class="label">Member ID</span><span class="val">${borrower.accountNo || 'N/A'}</span></div>
              <div class="row"><span class="label">Mobile</span><span class="val">${borrower.mobile || 'N/A'}</span></div>
              <div class="row"><span class="label">NID</span><span class="val">${borrower.nid || 'N/A'}</span></div>
              <div class="row"><span class="label">Branch</span><span class="val">${loan.branch || 'Main Branch'}</span></div>
            </div>
            <div class="box">
              <h3>Disbursement Particulars</h3>
              <div class="row"><span class="label">Status</span><span class="val">${String(loan.status).replace('_', ' ').toUpperCase()}</span></div>
              <div class="row"><span class="label">Application Date</span><span class="val">${new Date(loan.applicationDate).toLocaleDateString()}</span></div>
              <div class="row"><span class="label">Disbursement Date</span><span class="val">${loan.disbursementDate ? new Date(loan.disbursementDate).toLocaleDateString() : 'Authorized for Payout'}</span></div>
              <div class="row"><span class="label">Interest Terms</span><span class="val">${loan.interestRate}% (${loan.interestType === 'declining' ? 'Reducing' : 'Flat'})</span></div>
              <div class="row"><span class="label">Approved / Disbursed By</span><span class="val">${loan.disbursedBy || loan.approvedBy || user?.name || 'Authorized Officer'}</span></div>
            </div>
          </div>

          <div class="box">
            <h3>Guarantor &amp; Purpose Summary</h3>
            <div class="row"><span class="label">Guarantor</span><span class="val">${guarantor?.name ? `${guarantor.name} (${guarantor.accountNo || 'External'})` : 'None Recorded'}</span></div>
            <div class="row"><span class="label">Relationship</span><span class="val">${loan.guarantorRelation || 'N/A'}</span></div>
            <div class="row"><span class="label">Purpose</span><span class="val">${loan.purpose || 'Approved cooperative financing'}</span></div>
          </div>

          <div class="sig-row">
            <div class="sig-box">Borrower Signature</div>
            <div class="sig-box">Personal Guarantor</div>
            <div class="sig-box">Disbursing Authority</div>
          </div>

          <div class="note">
            Generated ${new Date().toLocaleString()} • Disbursement confirmation document only. Repayment schedules are available in Loan Details / Schedules.
          </div>

          <script>
            window.onload = function() { window.print(); window.onafterprint = function() { window.close(); }; };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <AppLayout>
      <PageHeader
        title="Loan Disbursement Entry"
        subtitle="Process approved loan payouts and print official Disbursement Reports (without installment schedules)."
        breadcrumbs={[{ label: 'Loans', href: '/loans' }, { label: 'Disbursement' }]}
        action={
          <div className="flex items-center gap-2 text-xs bg-slate-100 px-3 py-1.5 rounded-lg border border-slate-200">
            <i className="fa-solid fa-user-check text-blue-600"></i>
            <span className="text-slate-500">Operator:</span>
            <span className="font-bold text-slate-800">{user?.name || 'Authenticated Staff'}</span>
          </div>
        }
      />

      {/* Mode Tabs */}
      <div className="flex gap-2 mb-5">
        <button
          type="button"
          onClick={() => setActiveTab('approved')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
            activeTab === 'approved'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          Ready to Disburse (Approved)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('disbursed_history')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
            activeTab === 'disbursed_history'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          Disbursed Loans &amp; Reports
        </button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 text-center">
          <p className="text-2xl font-black text-blue-700">{loans.length}</p>
          <p className="text-xs font-semibold text-blue-600 mt-1">
            {activeTab === 'approved' ? 'Ready to Disburse' : 'Disbursed Records'}
          </p>
        </div>
        <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-4 text-center">
          <p className="text-xl font-black text-emerald-700">
            ৳ {loans.reduce((s, l) => s + l.principalAmount, 0).toLocaleString()}
          </p>
          <p className="text-xs font-semibold text-emerald-600 mt-1">Total Principal Amount</p>
        </div>
        <div className="bg-amber-50 border border-amber-100 rounded-xl p-4 text-center">
          <p className="text-2xl font-black text-amber-700">
            {loans.filter((l) => l.guarantorName || l.guarantorMemberId).length}
          </p>
          <p className="text-xs font-semibold text-amber-600 mt-1">Guarantor-Verified Loans</p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-64">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
          {loans.length === 0 ? (
            <div className="py-16 text-center text-slate-400">
              <i className="fa-solid fa-hand-holding-dollar text-3xl text-slate-300 mb-3 block" />
              <p className="font-semibold">
                {activeTab === 'approved'
                  ? 'No approved loans awaiting disbursement'
                  : 'No disbursed loans found yet'}
              </p>
              <p className="text-xs mt-1">
                {activeTab === 'approved' ? 'Approve pending loans in Loan Approvals first.' : ''}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider">
                    <th className="py-3 px-4">Loan No</th>
                    <th className="py-3 px-4">Borrower</th>
                    <th className="py-3 px-4">Product</th>
                    <th className="py-3 px-4">Principal (৳)</th>
                    <th className="py-3 px-4">Rate</th>
                    <th className="py-3 px-4">Installments</th>
                    <th className="py-3 px-4">Branch</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loans.map((loan) => {
                    const borrower = extractMemberInfo(loan.memberId, { name: loan.memberName });
                    return (
                      <tr key={loan._id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3.5 px-4 font-bold text-blue-600 font-mono">
                          <Link href={`/loans/${loan._id}`} className="hover:underline">
                            {loan.loanNo}
                          </Link>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="font-semibold text-slate-900 block">{borrower.name || loan.memberName}</span>
                          {borrower.accountNo && (
                            <span className="text-[10px] text-slate-400 font-mono">{borrower.accountNo}</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600">{loan.productName}</td>
                        <td className="py-3.5 px-4 font-black text-slate-900">
                          ৳ {loan.principalAmount.toLocaleString()}
                        </td>
                        <td className="py-3.5 px-4 text-emerald-700 font-semibold">{loan.interestRate}%</td>
                        <td className="py-3.5 px-4 text-slate-500">
                          {loan.installments} × {loan.installmentType}
                        </td>
                        <td className="py-3.5 px-4 text-slate-500">{loan.branch}</td>
                        <td className="py-3.5 px-4">
                          <Badge variant={STATUS_COLORS[loan.status] ?? 'info'}>
                            {loan.status.replace('_', ' ')}
                          </Badge>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handlePrintDisbursementReport(loan)}
                              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg text-[11px] transition-colors"
                              title="Print Disbursement Report (without repayment schedule)"
                            >
                              <i className="fa-solid fa-print mr-1"></i>
                              Disbursement Report
                            </button>
                            {loan.status === 'approved' && (
                              <button
                                onClick={() => handleDisburse(loan._id)}
                                disabled={processing === loan._id}
                                className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-[11px] disabled:opacity-50 transition-colors shadow-sm"
                              >
                                {processing === loan._id ? 'Processing...' : 'Disburse Now'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </AppLayout>
  );
}
