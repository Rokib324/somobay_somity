'use client';

import React, { useState, useEffect, useCallback, use } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { LoanApplicationFormModal } from '@/components/loans/LoanApplicationFormModal';
import { MemberGuarantorSearch, type GuarantorCandidate } from '@/components/members/MemberGuarantorSearch';
import { extractMemberInfo, resolveLoanSchedule } from '@/lib/loan-calculator';
import { useAuth } from '@/contexts/AuthContext';
import { hasMinRole } from '@/lib/auth-shared';
import type { LoanAccount } from '@/types';
import Link from 'next/link';

export default function LoanDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const resolved = use(params);
  const loanId = resolved?.id;
  const { user } = useAuth();

  const [loan, setLoan] = useState<LoanAccount | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // Change / Assign Guarantor Modal
  const [showGuarantorModal, setShowGuarantorModal] = useState(false);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [nextGuarantor, setNextGuarantor] = useState<GuarantorCandidate | null>(null);
  const [nextRelation, setNextRelation] = useState('');
  const [changeReason, setChangeReason] = useState('');
  const [savingGuarantor, setSavingGuarantor] = useState(false);
  const [guarantorError, setGuarantorError] = useState('');

  const loadLoan = useCallback(async () => {
    if (!loanId) return;
    try {
      const res = await fetch(`/api/loans/${loanId}`, { cache: 'no-store' });
      if (!res.ok) {
        const err = await res.json();
        setErrorMsg(err.error || 'Failed to load loan details');
        setLoan(null);
      } else {
        const data = await res.json();
        setLoan(data);
        setErrorMsg('');
      }
    } catch {
      setErrorMsg('Network error loading loan details.');
    } finally {
      setLoading(false);
    }
  }, [loanId]);

  useEffect(() => {
    loadLoan();
  }, [loadLoan]);

  const canManageGuarantor = user ? hasMinRole(user.role, 'Officer') : false;
  const canTerminateGuarantor = user ? hasMinRole(user.role, 'Secretary') : false;

  const handleUpdateGuarantor = async () => {
    setGuarantorError('');
    if (!nextGuarantor) {
      setGuarantorError('Please search and select a member as guarantor.');
      return;
    }
    if (!nextRelation.trim()) {
      setGuarantorError('Please specify relationship with borrower.');
      return;
    }
    setSavingGuarantor(true);
    try {
      const res = await fetch(`/api/loans/${loanId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_guarantor',
          guarantorMemberId: nextGuarantor._id,
          guarantorRelation: nextRelation.trim(),
          reason: changeReason.trim() || 'Guarantor assigned/updated from loan details',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setGuarantorError(data.error || 'Failed to update guarantor');
        return;
      }
      setLoan(data);
      setShowGuarantorModal(false);
      setNextGuarantor(null);
      setNextRelation('');
      setChangeReason('');
    } finally {
      setSavingGuarantor(false);
    }
  };

  const handleTerminateGuarantor = async () => {
    if (!loan) return;
    const reason = prompt('Enter reason for terminating this guarantor relationship:', 'Security released / guarantor change requested');
    if (reason === null) return;
    setSavingGuarantor(true);
    try {
      const res = await fetch(`/api/loans/${loanId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'terminate_guarantor',
          reason: reason.trim() || 'Guarantor relationship terminated',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'Failed to terminate guarantor');
        return;
      }
      setLoan(data);
    } finally {
      setSavingGuarantor(false);
    }
  };

  // Official Disbursement Report (strictly NO repayment schedule included)
  const handlePrintDisbursementReport = () => {
    if (!loan) return;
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
          <title>Loan Disbursement Report - ${loan.loanNo}</title>
          <style>
            @page { size: A4 portrait; margin: 14mm; }
            body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; font-size: 12px; line-height: 1.5; margin: 0; }
            .header { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 18px; }
            .header h1 { margin: 0; font-size: 18px; color: #1e3a8a; letter-spacing: 0.04em; }
            .header p { margin: 2px 0 0; font-size: 11px; color: #475569; }
            .doc-title { display: inline-block; margin-top: 8px; padding: 4px 12px; background: #1e3a8a; color: #fff; font-weight: 700; font-size: 11px; border-radius: 4px; text-transform: uppercase; letter-spacing: 0.06em; }
            .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 16px; }
            .box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; }
            .box h3 { margin: 0 0 8px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #1e3a8a; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
            .row { display: flex; justify-content: space-between; padding: 3px 0; border-bottom: 1px dashed #f1f5f9; }
            .label { color: #64748b; }
            .val { font-weight: 700; color: #0f172a; }
            .amount-banner { background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 12px 16px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; }
            .amount-banner .big { font-size: 20px; font-weight: 900; color: #1e3a8a; }
            .sig-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; margin-top: 48px; }
            .sig-box { border-top: 1px solid #334155; text-align: center; padding-top: 6px; font-size: 11px; color: #475569; }
            .note { margin-top: 18px; font-size: 10px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 8px; text-align: center; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>SOMITY ONLINE COOPERATIVE SOCIETY</h1>
            <p>${loan.branch || 'Main Branch'} • Cooperative Credit &amp; Micro-Finance Division</p>
            <div class="doc-title">Official Loan Disbursement Report</div>
          </div>

          <div class="amount-banner">
            <div>
              <div style="font-size:10px;text-transform:uppercase;color:#1d4ed8;font-weight:700;">Loan Account No &amp; Sanction Facility</div>
              <div style="font-size:14px;font-weight:800;margin-top:2px;">${loan.loanNo} — ${loan.productName}</div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:10px;text-transform:uppercase;color:#1d4ed8;font-weight:700;">Disbursed Principal</div>
              <div class="big">৳ ${loan.principalAmount.toLocaleString()}</div>
            </div>
          </div>

          <div class="grid">
            <div class="box">
              <h3>Borrower Particulars</h3>
              <div class="row"><span class="label">Member Name</span><span class="val">${borrower.name || loan.memberName}</span></div>
              <div class="row"><span class="label">Member ID</span><span class="val">${borrower.accountNo || 'N/A'}</span></div>
              <div class="row"><span class="label">Mobile</span><span class="val">${borrower.mobile || 'N/A'}</span></div>
              <div class="row"><span class="label">National ID (NID)</span><span class="val">${borrower.nid || 'N/A'}</span></div>
              <div class="row"><span class="label">Branch</span><span class="val">${loan.branch || borrower.branch || 'Main Branch'}</span></div>
            </div>
            <div class="box">
              <h3>Sanction &amp; Disbursement Summary</h3>
              <div class="row"><span class="label">Status</span><span class="val">${String(loan.status).replace('_', ' ').toUpperCase()}</span></div>
              <div class="row"><span class="label">Application Date</span><span class="val">${loan.applicationDate ? new Date(loan.applicationDate).toLocaleDateString() : 'N/A'}</span></div>
              <div class="row"><span class="label">Disbursement Date</span><span class="val">${loan.disbursementDate ? new Date(loan.disbursementDate).toLocaleDateString() : 'Pending Disbursement'}</span></div>
              <div class="row"><span class="label">Interest Rate &amp; Method</span><span class="val">${loan.interestRate}% (${loan.interestType === 'declining' ? 'Reducing' : 'Flat'})</span></div>
              <div class="row"><span class="label">Term &amp; Frequency</span><span class="val">${loan.installments} ${loan.installmentType}</span></div>
              <div class="row"><span class="label">Approved / Disbursed By</span><span class="val">${loan.disbursedBy || loan.approvedBy || 'Pending'}</span></div>
            </div>
          </div>

          <div class="box" style="margin-bottom:14px;">
            <h3>Personal Guarantor Verification</h3>
            ${
              guarantor && guarantor.name
                ? `<div class="grid" style="margin-bottom:0;gap:8px;">
                    <div>
                      <div class="row"><span class="label">Guarantor Name</span><span class="val">${guarantor.name}</span></div>
                      <div class="row"><span class="label">Guarantor Member ID</span><span class="val">${guarantor.accountNo || 'External'}</span></div>
                    </div>
                    <div>
                      <div class="row"><span class="label">Relationship</span><span class="val">${loan.guarantorRelation || 'Member Guarantor'}</span></div>
                      <div class="row"><span class="label">Mobile / NID</span><span class="val">${guarantor.mobile || 'N/A'} / ${guarantor.nid || 'N/A'}</span></div>
                    </div>
                  </div>`
                : `<p style="margin:0;color:#64748b;">No active personal guarantor linked to this disbursement record.</p>`
            }
          </div>

          <div class="box">
            <h3>Loan Purpose &amp; Voucher Remarks</h3>
            <p style="margin:4px 0 0;">${loan.purpose || 'Approved cooperative loan disbursement.'}</p>
          </div>

          <div class="sig-row">
            <div class="sig-box">Borrower Signature &amp; Thumbprint</div>
            <div class="sig-box">Personal Guarantor Acknowledgement</div>
            <div class="sig-box">Disbursing Officer / Authorized Seal</div>
          </div>

          <div class="note">
            Printed on ${new Date().toLocaleString()} • Disbursement Voucher ONLY (Installment schedule is maintained separately under Loan Schedule section).
          </div>

          <script>
            window.onload = function() { window.print(); window.onafterprint = function() { window.close(); }; };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  // Dedicated Repayment Schedule Printout
  const handlePrintRepaymentSchedule = () => {
    if (!loan) return;
    const borrower = extractMemberInfo(loan.memberId, { name: loan.memberName });
    const resolvedSchedule = resolveLoanSchedule(loan);

    const printWindow = window.open('', '_blank', 'width=850,height=720');
    if (!printWindow) {
      alert('Please allow popups to print the Repayment Schedule.');
      return;
    }

    const rowsHtml = resolvedSchedule.schedule
      .map(
        (row) => `
        <tr>
          <td>#${row.installmentNo}</td>
          <td>${row.dueDate.toLocaleDateString()}</td>
          <td class="right">৳ ${row.principal.toLocaleString()}</td>
          <td class="right">৳ ${row.interest.toLocaleString()}</td>
          <td class="right"><strong>৳ ${row.total.toLocaleString()}</strong></td>
          <td class="right">৳ ${row.paidAmount.toLocaleString()}</td>
          <td class="center">${row.status.toUpperCase()}</td>
        </tr>
      `
      )
      .join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Repayment Schedule - ${loan.loanNo}</title>
          <style>
            @page { size: A4 portrait; margin: 12mm; }
            body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; font-size: 11px; margin: 0; }
            .header { border-bottom: 2px solid #1e3a8a; padding-bottom: 8px; margin-bottom: 12px; }
            .header h2 { margin: 0; color: #1e3a8a; font-size: 16px; }
            .meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 10px; margin-bottom: 12px; }
            table { width: 100%; border-collapse: collapse; }
            th { background: #1e3a8a; color: #fff; padding: 6px 8px; text-align: left; font-size: 10px; }
            td { border: 1px solid #cbd5e1; padding: 5px 8px; }
            tr:nth-child(even) td { background: #f8fafc; }
            .right { text-align: right; }
            .center { text-align: center; }
          </style>
        </head>
        <body>
          <div class="header">
            <h2>SOMITY ONLINE — OFFICIAL LOAN REPAYMENT SCHEDULE</h2>
            <p style="margin:2px 0 0;color:#475569;">Loan No: <strong>${loan.loanNo}</strong> • Member: <strong>${borrower.name || loan.memberName}</strong> (${borrower.accountNo || 'N/A'})</p>
          </div>
          <div class="meta">
            <div><strong>Approved Principal:</strong> ৳ ${resolvedSchedule.principalAmount.toLocaleString()}</div>
            <div><strong>Rate / Method:</strong> ${resolvedSchedule.interestRate}% (${resolvedSchedule.interestType === 'declining' ? 'Reducing Balance' : 'Flat'})</div>
            <div><strong>Total Payable:</strong> ৳ ${resolvedSchedule.totalPayable.toLocaleString()}</div>
            <div><strong>Installments:</strong> ${resolvedSchedule.installments} (${resolvedSchedule.installmentType})</div>
            <div><strong>Paid So Far:</strong> ৳ ${(loan.paidAmount || 0).toLocaleString()}</div>
            <div><strong>Outstanding Due:</strong> ৳ ${(loan.dueAmount || 0).toLocaleString()}</div>
          </div>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Due Date</th>
                <th class="right">Principal</th>
                <th class="right">Interest</th>
                <th class="right">Total EMI</th>
                <th class="right">Paid</th>
                <th class="center">Status</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <script>
            window.onload = function() { window.print(); window.onafterprint = function() { window.close(); }; };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  if (loading) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-64">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        </div>
      </AppLayout>
    );
  }

  if (errorMsg || !loan) {
    return (
      <AppLayout>
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <p className="text-rose-600 font-bold text-sm">{errorMsg || 'Loan not found'}</p>
          <Link href="/loans" className="inline-block px-4 py-2 bg-slate-800 text-white rounded-lg text-xs font-bold">
            ← Back to Loans
          </Link>
        </div>
      </AppLayout>
    );
  }

  const borrower = extractMemberInfo(loan.memberId, { name: loan.memberName });
  const guarantor =
    loan.guarantorStatus === 'terminated'
      ? null
      : extractMemberInfo(loan.guarantorMemberId, {
          name: loan.guarantorName,
          accountNo: loan.guarantorAccountNo,
          phone: loan.guarantorPhone,
          nid: loan.guarantorNid,
          photo: loan.guarantorPhoto,
        });
  const hasActiveGuarantor = Boolean(guarantor && (guarantor.name || guarantor.id));
  const resolvedSchedule = resolveLoanSchedule(loan);

  return (
    <AppLayout>
      <PageHeader
        title={`Loan Account: ${loan.loanNo}`}
        subtitle={`${loan.productName} • Borrower: ${borrower.name || loan.memberName}${borrower.accountNo ? ` (${borrower.accountNo})` : ''}`}
        breadcrumbs={[
          { label: 'Loans', href: '/loans' },
          { label: loan.loanNo },
        ]}
        action={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowPdfModal(true)}
              className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-lg shadow-sm flex items-center gap-1.5"
            >
              <i className="fa-solid fa-file-pdf"></i>
              Loan Form (PDF)
            </button>
            <button
              type="button"
              onClick={handlePrintDisbursementReport}
              className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs rounded-lg shadow-sm flex items-center gap-1.5"
            >
              <i className="fa-solid fa-file-invoice"></i>
              Print Disbursement Report
            </button>
            <button
              type="button"
              onClick={handlePrintRepaymentSchedule}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg shadow-sm flex items-center gap-1.5"
            >
              <i className="fa-solid fa-calendar-check"></i>
              Print Repayment Schedule
            </button>
          </div>
        }
      />

      {/* Top Financial KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-white border border-slate-200 rounded-xl p-4 card-shadow">
          <span className="text-[11px] font-bold text-slate-400 uppercase block">Approved Principal</span>
          <span className="text-xl font-black text-slate-900 font-mono">৳ {loan.principalAmount.toLocaleString()}</span>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            {loan.interestRate}% ({loan.interestType === 'declining' ? 'Reducing' : 'Flat'})
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 card-shadow">
          <span className="text-[11px] font-bold text-slate-400 uppercase block">Total Payable</span>
          <span className="text-xl font-black text-blue-700 font-mono">৳ {loan.totalAmount.toLocaleString()}</span>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            Interest: ৳ {loan.interestAmount.toLocaleString()} • {loan.installments} × {loan.installmentType}
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 card-shadow">
          <span className="text-[11px] font-bold text-emerald-600 uppercase block">Collected Amount</span>
          <span className="text-xl font-black text-emerald-700 font-mono">৳ {loan.paidAmount.toLocaleString()}</span>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            Installment: ৳ {(loan.installmentAmount || resolvedSchedule.installmentAmount || 0).toLocaleString()}
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 card-shadow">
          <span className="text-[11px] font-bold text-rose-600 uppercase block">Outstanding Balance</span>
          <span className="text-xl font-black text-rose-700 font-mono">৳ {loan.dueAmount.toLocaleString()}</span>
          <div className="mt-1">
            <Badge variant={loan.status === 'active' || loan.status === 'disbursed' ? 'success' : loan.status === 'closed' ? 'neutral' : 'warning'}>
              {String(loan.status).replace('_', ' ').toUpperCase()}
            </Badge>
          </div>
        </div>
      </div>

      {/* Borrower & Personal Guarantor Particulars */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        {/* Borrower Card */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <i className="fa-solid fa-user text-blue-600"></i>
              Borrower Member Details
            </h3>
            {borrower.id && (
              <Link href={`/members/${borrower.id}`} className="text-xs font-bold text-blue-600 hover:underline">
                Open Member Profile →
              </Link>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <span className="text-slate-400 block text-[10px]">Name</span>
              <span className="font-bold text-slate-900">{borrower.name || loan.memberName}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px]">Member ID</span>
              <span className="font-mono font-bold text-blue-700">{borrower.accountNo || 'N/A'}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px]">Mobile</span>
              <span className="font-semibold text-slate-700">{borrower.mobile || 'N/A'}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px]">Branch</span>
              <span className="font-semibold text-slate-700">{loan.branch}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px]">Application Date</span>
              <span className="font-semibold text-slate-700">{loan.applicationDate ? new Date(loan.applicationDate).toLocaleDateString() : 'N/A'}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px]">Disbursement Date</span>
              <span className="font-semibold text-slate-700">
                {loan.disbursementDate ? new Date(loan.disbursementDate).toLocaleDateString() : 'Not yet disbursed'}
              </span>
            </div>
          </div>
          {loan.purpose && (
            <div className="pt-2 border-t border-slate-100 text-xs">
              <span className="text-slate-400 block text-[10px]">Purpose</span>
              <span className="font-medium text-slate-700">{loan.purpose}</span>
            </div>
          )}
        </div>

        {/* Personal Guarantor Card */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <i className="fa-solid fa-user-shield text-indigo-600"></i>
              Personal Guarantor Particulars
            </h3>
            <div className="flex items-center gap-2">
              {canManageGuarantor && (
                <button
                  type="button"
                  onClick={() => {
                    setGuarantorError('');
                    setNextRelation(loan.guarantorRelation || '');
                    setShowGuarantorModal(true);
                  }}
                  className="text-[11px] font-bold text-indigo-600 hover:underline"
                >
                  {hasActiveGuarantor ? 'Change Guarantor' : '+ Assign Guarantor'}
                </button>
              )}
              {canTerminateGuarantor && hasActiveGuarantor && (
                <button
                  type="button"
                  onClick={handleTerminateGuarantor}
                  disabled={savingGuarantor}
                  className="text-[11px] font-bold text-rose-600 hover:underline"
                >
                  Terminate
                </button>
              )}
            </div>
          </div>

          {hasActiveGuarantor && guarantor ? (
            <div className="space-y-3 text-xs">
              <div className="flex items-center gap-3">
                <div className="w-12 h-14 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0 font-bold text-slate-500">
                  {guarantor.photo ? (
                    <img src={guarantor.photo} alt={guarantor.name} className="w-full h-full object-cover" />
                  ) : (
                    guarantor.name.slice(0, 2).toUpperCase()
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  {guarantor.id ? (
                    <Link href={`/members/${guarantor.id}`} className="font-extrabold text-blue-700 hover:underline text-sm block">
                      {guarantor.name}
                    </Link>
                  ) : (
                    <span className="font-extrabold text-slate-900 text-sm block">{guarantor.name}</span>
                  )}
                  <div className="flex flex-wrap gap-2 mt-0.5 text-[11px] text-slate-600">
                    {guarantor.accountNo && (
                      <span className="font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                        {guarantor.accountNo}
                      </span>
                    )}
                    {loan.guarantorRelation && (
                      <span className="bg-slate-100 px-1.5 py-0.5 rounded font-medium">{loan.guarantorRelation}</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                <div>
                  <span className="text-slate-400 block text-[10px]">Mobile</span>
                  <span className="font-semibold text-slate-800">{guarantor.mobile || 'N/A'}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">NID</span>
                  <span className="font-mono font-semibold text-slate-800">{guarantor.nid || 'N/A'}</span>
                </div>
                {guarantor.occupation && (
                  <div>
                    <span className="text-slate-400 block text-[10px]">Occupation</span>
                    <span className="font-semibold text-slate-800">{guarantor.occupation}</span>
                  </div>
                )}
                {typeof guarantor.totalDeposit === 'number' && (
                  <div>
                    <span className="text-slate-400 block text-[10px]">Guarantor Savings</span>
                    <span className="font-bold text-emerald-700">৳ {guarantor.totalDeposit.toLocaleString()}</span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="py-6 text-center text-xs text-slate-400">
              {loan.guarantorStatus === 'terminated'
                ? 'Previous guarantor relationship has been terminated.'
                : 'No personal guarantor linked to this loan account.'}
            </div>
          )}

          {/* Guarantee Relationship History */}
          {loan.guarantorHistory && loan.guarantorHistory.length > 0 && (
            <div className="pt-2.5 border-t border-slate-100 space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Guarantee History
              </span>
              <div className="space-y-1 max-h-32 overflow-y-auto">
                {loan.guarantorHistory.map((h, idx) => (
                  <div key={idx} className="flex justify-between items-center text-[11px] px-2.5 py-1.5 bg-slate-50 rounded border border-slate-100">
                    <div>
                      <span className="font-bold text-slate-800">{h.guarantorName}</span>
                      {h.guarantorAccountNo && <span className="font-mono text-slate-500 ml-1">({h.guarantorAccountNo})</span>}
                      {h.reason && <span className="text-slate-400 block text-[10px]">{h.reason}</span>}
                    </div>
                    <Badge variant={h.status === 'active' ? 'success' : 'neutral'}>{h.status}</Badge>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Dedicated Repayment Schedule Section */}
      <div className="bg-white rounded-xl border border-slate-200 p-6 card-shadow space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
              <i className="fa-solid fa-table-list text-blue-600"></i>
              Loan Repayment Schedule ({resolvedSchedule.installments} Installments)
            </h3>
            <p className="text-[11px] text-slate-500">
              Generated strictly from {loan.loanNo} approved terms • Member: {borrower.accountNo || borrower.name}
            </p>
          </div>
          <button
            type="button"
            onClick={handlePrintRepaymentSchedule}
            className="px-3.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs rounded-lg border border-blue-200 flex items-center gap-1.5"
          >
            <i className="fa-solid fa-print"></i>
            Print Repayment Schedule
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px]">
                <th className="py-2.5 px-3">#</th>
                <th className="py-2.5 px-3">Due Date</th>
                <th className="py-2.5 px-3 text-right">Principal</th>
                <th className="py-2.5 px-3 text-right">Interest</th>
                <th className="py-2.5 px-3 text-right">Total Installment</th>
                <th className="py-2.5 px-3 text-right">Paid</th>
                <th className="py-2.5 px-3 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {resolvedSchedule.schedule.map((row) => (
                <tr key={row.installmentNo} className="hover:bg-slate-50">
                  <td className="py-2.5 px-3 font-bold text-slate-700">#{row.installmentNo}</td>
                  <td className="py-2.5 px-3 text-slate-600">{row.dueDate.toLocaleDateString()}</td>
                  <td className="py-2.5 px-3 text-right text-slate-700">৳ {row.principal.toLocaleString()}</td>
                  <td className="py-2.5 px-3 text-right text-amber-700">৳ {row.interest.toLocaleString()}</td>
                  <td className="py-2.5 px-3 text-right font-bold text-slate-900">৳ {row.total.toLocaleString()}</td>
                  <td className="py-2.5 px-3 text-right font-semibold text-emerald-700">
                    ৳ {row.paidAmount.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <Badge
                      variant={
                        row.status === 'paid'
                          ? 'success'
                          : row.status === 'overdue'
                          ? 'danger'
                          : row.status === 'partial'
                          ? 'info'
                          : 'neutral'
                      }
                    >
                      {row.status.toUpperCase()}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Change / Assign Guarantor Modal */}
      <Modal
        isOpen={showGuarantorModal}
        onClose={() => setShowGuarantorModal(false)}
        title={`Update Guarantor — ${loan.loanNo}`}
        footer={
          <>
            <button
              type="button"
              onClick={() => setShowGuarantorModal(false)}
              className="px-4 py-2 bg-slate-100 text-slate-600 rounded-lg text-xs"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleUpdateGuarantor}
              disabled={savingGuarantor}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs disabled:opacity-50"
            >
              {savingGuarantor ? 'Saving...' : 'Save Guarantor'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          {guarantorError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 px-3 py-2 rounded-lg text-[11px] font-semibold">
              {guarantorError}
            </div>
          )}
          <MemberGuarantorSearch
            excludeMemberId={borrower.id}
            selectedGuarantor={nextGuarantor}
            onSelect={setNextGuarantor}
            relation={nextRelation}
            onRelationChange={setNextRelation}
            required
          />
          <div>
            <label className="block font-bold text-slate-700 mb-1">Reason for Change / Assignment</label>
            <input
              type="text"
              value={changeReason}
              onChange={(e) => setChangeReason(e.target.value)}
              placeholder="e.g. Member request / security upgrade"
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </div>
        </div>
      </Modal>

      <LoanApplicationFormModal
        isOpen={showPdfModal}
        onClose={() => setShowPdfModal(false)}
        loanId={loan._id || loan.id}
      />
    </AppLayout>
  );
}
