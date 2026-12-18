'use client';

import React, { useState, useMemo, useRef } from 'react';
import { LoanAccount } from '@/types';
import { resolveLoanSchedule } from '@/lib/loan-calculator';

interface MemberFinancialDisciplineSectionProps {
  loans: LoanAccount[];
  memberName: string;
  memberAccountNo: string;
  memberBranch: string;
}

export type DisciplineRating = 'WAY_EARLY' | 'EARLY' | 'ON_TIME' | 'LATE' | 'OVERDUE' | 'UPCOMING';

export interface EnrichedRepaymentRecord {
  id: string;
  installmentNo: number;
  loanNo: string;
  productName: string;
  dueDate: Date;
  paidDate?: Date;
  expectedAmount: number;
  paidAmount: number;
  rating: DisciplineRating;
  daysDiff: number; // positive = days before due, negative = days late
  scoreImpact: number;
  status: 'paid' | 'pending' | 'overdue' | 'partial';
}

export interface AmortizationRow {
  month: number;
  principal: number;
  interest: number;
  balance: number;
  dueDate: Date;
  isPaid: boolean;
  isOverdue: boolean;
  status: 'paid' | 'pending' | 'overdue';
}

export interface AmortizationSummary {
  loanAmount: number;
  interestRate: number;
  tenureMonths: number;
  monthlyEmi: number;
  totalInterest: number;
  totalPayable: number;
  schedule: AmortizationRow[];
}

export function calculateAmortization(loan: LoanAccount | undefined): AmortizationSummary {
  if (!loan || !loan.principalAmount || !loan.installments) {
    return {
      loanAmount: 0,
      interestRate: 0,
      tenureMonths: 0,
      monthlyEmi: 0,
      totalInterest: 0,
      totalPayable: 0,
      schedule: [],
    };
  }

  const resolved = resolveLoanSchedule(loan);
  const schedule: AmortizationRow[] = resolved.schedule.map((row) => ({
    month: row.installmentNo,
    principal: row.principal,
    interest: row.interest,
    balance: row.balance,
    dueDate: row.dueDate,
    isPaid: row.status === 'paid',
    isOverdue: row.status === 'overdue',
    status: row.status === 'paid' ? 'paid' : row.status === 'overdue' ? 'overdue' : 'pending',
  }));

  return {
    loanAmount: resolved.principalAmount,
    interestRate: resolved.interestRate,
    tenureMonths: resolved.installments,
    monthlyEmi: resolved.installmentAmount,
    totalInterest: resolved.totalInterest,
    totalPayable: resolved.totalPayable,
    schedule,
  };
}

export function MemberFinancialDisciplineSection({
  loans,
  memberName,
  memberAccountNo,
  memberBranch,
}: MemberFinancialDisciplineSectionProps) {
  const [selectedLoanId, setSelectedLoanId] = useState<string>(loans[0]?.loanNo || 'all');
  const [selectedFilter, setSelectedFilter] = useState<string>('all');
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [showStatus, setShowStatus] = useState<boolean>(true);
  const printRef = useRef<HTMLDivElement>(null);

  const handleFilterChange = (filter: string) => {
    setSelectedFilter(filter);
    setCurrentPage(1);
  };

  const handleLoanChange = (loanId: string) => {
    setSelectedLoanId(loanId);
    setCurrentPage(1);
  };

  const handlePageSizeChange = (size: number) => {
    setPageSize(size);
    setCurrentPage(1);
  };

  // Extract genuine repayment history records strictly from actual loan schedules and payment dates
  const allRecords: EnrichedRepaymentRecord[] = useMemo(() => {
    const records: EnrichedRepaymentRecord[] = [];
    const today = new Date();

    loans.forEach((loan) => {
      const resolved = resolveLoanSchedule(loan);
      resolved.schedule.forEach((row) => {
        const dueDate = new Date(row.dueDate);
        const isPaid = row.status === 'paid';
        const paidDate = row.paidDate ? new Date(row.paidDate) : undefined;
        let daysDiff = 0;
        let rating: DisciplineRating = 'UPCOMING';
        let scoreImpact = 0;

        if (isPaid) {
          if (paidDate) {
            daysDiff = Math.round((dueDate.getTime() - paidDate.getTime()) / (24 * 60 * 60 * 1000));
            if (daysDiff > 5) {
              rating = 'WAY_EARLY';
              scoreImpact = 20;
            } else if (daysDiff >= 1) {
              rating = 'EARLY';
              scoreImpact = 15;
            } else if (daysDiff === 0) {
              rating = 'ON_TIME';
              scoreImpact = 8;
            } else {
              rating = 'LATE';
              scoreImpact = -18;
            }
          } else {
            daysDiff = 0;
            rating = 'ON_TIME';
            scoreImpact = 8;
          }
        } else if (row.status === 'overdue' || (['active', 'disbursed', 'overdue'].includes(loan.status) && today.getTime() > dueDate.getTime())) {
          rating = 'OVERDUE';
          daysDiff = -Math.floor((today.getTime() - dueDate.getTime()) / (24 * 60 * 60 * 1000));
          scoreImpact = -30;
        } else {
          rating = 'UPCOMING';
          daysDiff = Math.floor((dueDate.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
          scoreImpact = 0;
        }

        records.push({
          id: `${loan.loanNo}-inst-${row.installmentNo}`,
          installmentNo: row.installmentNo,
          loanNo: loan.loanNo,
          productName: loan.productName || 'Cooperative Loan',
          dueDate,
          paidDate,
          expectedAmount: row.total,
          paidAmount: row.paidAmount,
          rating,
          daysDiff,
          scoreImpact,
          status: row.status,
        });
      });
    });

    return records;
  }, [loans]);

  // Aggregate Discipline Score and Metrics
  const metrics = useMemo(() => {
    if (allRecords.length === 0) {
      return {
        score: 750,
        tier: 'New Member / Prime Applicant',
        tierGrade: 'A',
        totalPaid: 0,
        wayEarly: 0,
        early: 0,
        onTime: 0,
        late: 0,
        overdue: 0,
        upcoming: 0,
        punctualityPercent: 100,
        recommendation: 'No repayment installments recorded yet; loan eligibility follows cooperative KYC and savings policy.',
        riskLevel: 'Normal Risk',
      };
    }

    const paidRecords = allRecords.filter(r => r.status === 'paid');
    const wayEarly = paidRecords.filter(r => r.rating === 'WAY_EARLY').length;
    const early = paidRecords.filter(r => r.rating === 'EARLY').length;
    const onTime = paidRecords.filter(r => r.rating === 'ON_TIME').length;
    const late = paidRecords.filter(r => r.rating === 'LATE').length;
    const overdue = allRecords.filter(r => r.rating === 'OVERDUE').length;
    const upcoming = allRecords.filter(r => r.rating === 'UPCOMING').length;

    const goodCount = wayEarly + early + onTime;
    const totalConsidered = paidRecords.length + overdue;
    const punctualityPercent =
      totalConsidered > 0 ? Math.round((goodCount / totalConsidered) * 100) : 100;

    // Base score 700 + earned bonuses - penalties
    let computedScore = 700;
    computedScore += wayEarly * 20 + early * 15 + onTime * 8;
    computedScore -= late * 18 + overdue * 35;
    computedScore = Math.max(320, Math.min(960, computedScore));

    let tier = 'Grade A+ • Prime Standing';
    let tierGrade = 'A+';
    let recommendation =
      'Strong Financial Discipline: Timely repayment history verified from cooperative ledger records.';
    let riskLevel = 'Very Low Risk (High Trust)';

    if (computedScore < 600 || overdue > 0) {
      tier = 'Grade D • Caution / Elevated Risk';
      tierGrade = 'D';
      recommendation =
        'Financial Discipline Alert: Late or overdue installments detected. Additional guarantor review recommended.';
      riskLevel = 'Elevated Risk';
    } else if (computedScore < 720 || late > 2) {
      tier = 'Grade B • Standard Standing';
      tierGrade = 'B';
      recommendation =
        'Standard Standing: Eligible for standard cooperative credit subject to branch approval.';
      riskLevel = 'Moderate Risk';
    } else if (computedScore < 840) {
      tier = 'Grade A • Good Discipline';
      tierGrade = 'A';
      recommendation =
        'Consistent Repayment Compliance: Eligible for standard cooperative loan processing.';
      riskLevel = 'Low Risk';
    }

    return {
      score: computedScore,
      tier,
      tierGrade,
      totalPaid: paidRecords.length,
      wayEarly,
      early,
      onTime,
      late,
      overdue,
      upcoming,
      punctualityPercent,
      recommendation,
      riskLevel,
    };
  }, [allRecords]);

  // Filtered records for table display
  const filteredRecords = useMemo(() => {
    return allRecords.filter(record => {
      if (selectedLoanId !== 'all' && record.loanNo !== selectedLoanId) return false;
      if (selectedFilter === 'early' && record.rating !== 'WAY_EARLY' && record.rating !== 'EARLY')
        return false;
      if (selectedFilter === 'ontime' && record.rating !== 'ON_TIME') return false;
      if (selectedFilter === 'late' && record.rating !== 'LATE' && record.rating !== 'OVERDUE')
        return false;
      if (selectedFilter === 'upcoming' && record.rating !== 'UPCOMING') return false;
      return true;
    });
  }, [allRecords, selectedLoanId, selectedFilter]);

  const currentLoan = useMemo(() => {
    if (loans.length === 0) return undefined;
    if (selectedLoanId !== 'all') {
      return loans.find(l => l.loanNo === selectedLoanId) || loans[0];
    }
    return loans[0];
  }, [loans, selectedLoanId]);

  const amortization = useMemo(() => {
    return calculateAmortization(currentLoan);
  }, [currentLoan]);

  // Pagination calculation based on amortization schedule
  const totalPages = Math.max(1, Math.ceil(amortization.schedule.length / pageSize));
  const validCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (validCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, amortization.schedule.length);

  const paginatedSchedule = useMemo(() => {
    return amortization.schedule.slice(startIndex, endIndex);
  }, [amortization.schedule, startIndex, endIndex]);

  const getPageNumbers = () => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages: (number | string)[] = [];
    if (validCurrentPage <= 4) {
      pages.push(1, 2, 3, 4, 5, '...', totalPages);
    } else if (validCurrentPage >= totalPages - 3) {
      pages.push(1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages);
    } else {
      pages.push(1, '...', validCurrentPage - 1, validCurrentPage, validCurrentPage + 1, '...', totalPages);
    }
    return pages;
  };

  // Print Financial Discipline & Credit Standing Certificate ONLY (never prints repayment schedule)
  const handlePrintDiscipline = () => {
    const printWindow = window.open('', '_blank', 'width=850,height=680');
    if (!printWindow) {
      alert('Please allow popups to print');
      return;
    }

    const generatedDate = new Date().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

    const loanRows = loans
      .map(
        (l) => `
      <tr>
        <td>${l.loanNo}</td>
        <td>${l.productName}</td>
        <td style="text-align:right;">৳ ${l.principalAmount.toLocaleString()}</td>
        <td style="text-align:right;">৳ ${l.paidAmount.toLocaleString()}</td>
        <td style="text-align:right;">৳ ${l.dueAmount.toLocaleString()}</td>
        <td style="text-align:center;">${String(l.status).replace('_', ' ').toUpperCase()}</td>
      </tr>
    `
      )
      .join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Financial Discipline Report - ${memberName} (${memberAccountNo})</title>
          <style>
            @page { size: A4 portrait; margin: 14mm; }
            body { font-family: system-ui, -apple-system, sans-serif; font-size: 11px; color: #0f172a; margin: 0; }
            .header { border-bottom: 2px solid #0f766e; padding-bottom: 10px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-end; }
            h1 { margin: 0; font-size: 18px; color: #0f766e; }
            .meta { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 14px; margin-bottom: 16px; }
            .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
            .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px; text-align: center; }
            .kpi .val { font-size: 18px; font-weight: 800; color: #0f172a; }
            .kpi .lbl { font-size: 10px; color: #64748b; text-transform: uppercase; }
            table { width: 100%; border-collapse: collapse; margin-top: 8px; }
            th { background: #0f766e; color: #fff; padding: 7px 8px; text-align: left; font-size: 10px; }
            td { border: 1px solid #cbd5e1; padding: 6px 8px; }
            .note { margin-top: 18px; padding: 10px; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 6px; }
            .sig { margin-top: 40px; display: flex; justify-content: space-between; }
            .sig div { border-top: 1px solid #64748b; width: 160px; text-align: center; padding-top: 4px; font-size: 10px; }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h1>SOMITY ONLINE COOPERATIVE SOCIETY</h1>
              <div style="color:#475569;font-size:10px;">Official Member Credit Discipline &amp; Standing Report</div>
            </div>
            <div style="text-align:right;font-size:10px;color:#475569;">Generated: ${generatedDate}</div>
          </div>

          <div class="meta">
            <strong>Member:</strong> ${memberName} &nbsp;|&nbsp;
            <strong>Member ID:</strong> ${memberAccountNo} &nbsp;|&nbsp;
            <strong>Branch:</strong> ${memberBranch} &nbsp;|&nbsp;
            <strong>Standing:</strong> ${metrics.tier}
          </div>

          <div class="kpis">
            <div class="kpi"><div class="lbl">Discipline Score</div><div class="val">${metrics.score}</div></div>
            <div class="kpi"><div class="lbl">Punctuality</div><div class="val">${metrics.punctualityPercent}%</div></div>
            <div class="kpi"><div class="lbl">Paid Installments</div><div class="val">${metrics.totalPaid}</div></div>
            <div class="kpi"><div class="lbl">Overdue / Risk</div><div class="val">${metrics.overdue} (${metrics.riskLevel})</div></div>
          </div>

          <h3 style="margin:0 0 6px;font-size:12px;">Member Loan Portfolio Summary (${loans.length} Accounts)</h3>
          ${
            loans.length > 0
              ? `<table>
                  <thead>
                    <tr><th>Loan No</th><th>Product</th><th style="text-align:right;">Principal</th><th style="text-align:right;">Paid</th><th style="text-align:right;">Due</th><th style="text-align:center;">Status</th></tr>
                  </thead>
                  <tbody>${loanRows}</tbody>
                </table>`
              : '<p style="color:#64748b;">This member has no loan accounts on record.</p>'
          }

          <div class="note"><strong>Officer Assessment:</strong> ${metrics.recommendation}</div>

          <div class="sig">
            <div>Credit Analyst</div>
            <div>Branch Manager</div>
            <div>Verified Copy</div>
          </div>

          <script>
            window.onload = function() { window.print(); window.onafterprint = function() { window.close(); }; };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  // Explicit Print Repayment Schedule (only for an actual loan account)
  const handlePrintRepaymentSchedule = () => {
    if (!currentLoan || amortization.schedule.length === 0) return;
    const printWindow = window.open('', '_blank', 'width=900,height=750');
    if (!printWindow) {
      alert('Please allow popups to print');
      return;
    }

    const generatedDate = new Date().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Repayment Schedule - ${currentLoan.loanNo} (${memberAccountNo})</title>
          <style>
            @page { size: portrait; margin: 12mm; }
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; font-size: 11px; color: #0f172a; padding: 15px; margin: 0; }
            .header-flex { display: flex; justify-content: space-between; align-items: flex-end; padding-bottom: 6px; }
            .bank-title { font-size: 20px; font-weight: 900; color: #0066b2; text-transform: uppercase; margin: 0; }
            .sched-title { font-size: 14px; font-weight: 800; color: #0f172a; margin: 0; text-align: right; }
            .prod-title { font-size: 11px; font-weight: 700; color: #0066b2; text-align: right; }
            .gen-date { font-size: 10px; color: #64748b; text-align: right; }
            .blue-line { border-bottom: 2px solid #0066b2; margin: 8px 0 16px 0; }
            .meta-bar { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; margin-bottom: 16px; font-size: 10px; color: #334155; }
            .section-title { font-size: 13px; font-weight: 800; color: #0f172a; margin: 14px 0 8px 0; }
            .summary-table { width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1; margin-bottom: 16px; font-size: 11px; }
            .summary-table td { border-bottom: 1px solid #cbd5e1; padding: 6px 12px; }
            .summary-label { width: 50%; color: #334155; font-weight: 500; }
            .summary-val { width: 50%; color: #0f172a; font-weight: 700; }
            .amort-table { width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1; font-size: 10px; }
            .amort-table th { background: #0066b2; color: #ffffff; padding: 6px 10px; font-weight: 700; }
            .amort-table td { border-bottom: 1px solid #cbd5e1; padding: 5px 10px; }
            .amort-table tr:nth-child(even) td { background: #f8fafc; }
            .text-left { text-align: left; }
            .text-right { text-align: right; }
            .sig-area { margin-top: 35px; display: flex; justify-content: space-between; font-size: 10px; color: #475569; }
            .sig-line { border-top: 1px solid #94a3b8; width: 140px; text-align: center; padding-top: 4px; }
          </style>
        </head>
        <body>
          <div class="header-flex">
            <div>
              <h1 class="bank-title">Somity Online</h1>
              <div style="font-size: 10px; color: #64748b; margin-top: 2px;">Co-operative Society · Member Credit Facility</div>
            </div>
            <div>
              <div class="sched-title">Official Loan Repayment Schedule</div>
              <div class="prod-title">${currentLoan.productName}</div>
              <div class="gen-date">Generated: ${generatedDate}</div>
            </div>
          </div>
          <div class="blue-line"></div>

          <div class="meta-bar">
            <strong>Member Name:</strong> ${memberName} &nbsp;|&nbsp;
            <strong>Member ID:</strong> ${memberAccountNo} &nbsp;|&nbsp;
            <strong>Branch:</strong> ${memberBranch} &nbsp;|&nbsp;
            <strong>Loan No:</strong> ${currentLoan.loanNo}
          </div>

          <div class="section-title">Approved Loan Summary</div>
          <table class="summary-table">
            <tbody>
              <tr><td class="summary-label">Approved Principal</td><td class="summary-val">BDT ${amortization.loanAmount.toLocaleString('en-IN')}</td></tr>
              <tr><td class="summary-label">Interest Rate</td><td class="summary-val">${amortization.interestRate.toFixed(2)}% yearly (${currentLoan.interestType === 'declining' ? 'Reducing' : 'Flat'})</td></tr>
              <tr><td class="summary-label">Installments</td><td class="summary-val">${amortization.tenureMonths} ${currentLoan.installmentType || 'Monthly'}</td></tr>
              <tr><td class="summary-label">Installment Amount</td><td class="summary-val">BDT ${amortization.monthlyEmi.toLocaleString('en-IN')}</td></tr>
              <tr><td class="summary-label">Total Interest</td><td class="summary-val">BDT ${amortization.totalInterest.toLocaleString('en-IN')}</td></tr>
              <tr><td class="summary-label" style="border-bottom:none;">Total Payable</td><td class="summary-val" style="border-bottom:none;">BDT ${amortization.totalPayable.toLocaleString('en-IN')}</td></tr>
            </tbody>
          </table>

          <div class="section-title">Installment Schedule</div>
          <table class="amort-table">
            <thead>
              <tr>
                <th class="text-left" style="width: 12%;">#</th>
                <th class="text-left" style="width: 22%;">Due Date</th>
                <th class="text-right" style="width: 22%;">Principal (BDT)</th>
                <th class="text-right" style="width: 22%;">Interest (BDT)</th>
                <th class="text-right" style="width: 22%;">Balance (BDT)</th>
              </tr>
            </thead>
            <tbody>
              ${amortization.schedule.map(row => `
                <tr>
                  <td class="text-left font-medium">${row.month}</td>
                  <td class="text-left">${row.dueDate.toLocaleDateString()}</td>
                  <td class="text-right">${row.principal.toLocaleString('en-IN')}</td>
                  <td class="text-right">${row.interest.toLocaleString('en-IN')}</td>
                  <td class="text-right font-bold">${row.balance.toLocaleString('en-IN')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>

          <div class="sig-area">
            <div class="sig-line">Prepared By (Officer)</div>
            <div class="sig-line">Credit Approver</div>
            <div class="sig-line">Member Acceptance</div>
          </div>

          <script>
            window.onload = function() { window.print(); window.onafterprint = function() { window.close(); }; }
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div ref={printRef} className="bg-white rounded-xl border border-slate-200 p-6 card-shadow space-y-6">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-100 pb-3">
        <div>
          <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
            <i className="fa-solid fa-chart-line text-emerald-600"></i>
            Member Financial Discipline & Repayment History
          </h3>
          <p className="text-[11px] text-slate-500">
            Monthly installment compliance records showcasing borrower punctuality (Way Early, Early & Good, On Due Date, or Late).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrintDiscipline}
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg transition-colors flex items-center gap-1.5"
            title="Print Official Financial Discipline Certificate"
          >
            <i className="fa-solid fa-print"></i>
            Print Discipline Report
          </button>
        </div>
      </div>

      {/* Financial Discipline Scoreboard Banner */}
      <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white rounded-xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex items-center gap-4">
            {/* Score Ring / Badge */}
            <div className="w-16 h-16 rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 flex flex-col items-center justify-center text-center shadow-inner flex-shrink-0">
              <span className="text-[9px] uppercase tracking-wider text-slate-300 font-bold">Credit Index</span>
              <span className="text-xl font-black text-emerald-400 leading-none mt-0.5">{metrics.score}</span>
              <span className="text-[9px] font-mono text-slate-300">/ 1000</span>
            </div>

            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold text-emerald-400 uppercase tracking-wide">
                  {metrics.tier}
                </span>
                <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-300 text-[10px] font-bold rounded-full border border-emerald-500/30">
                  {metrics.riskLevel}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed max-w-xl">
                {metrics.recommendation}
              </p>
            </div>
          </div>

          <div className="text-left md:text-right border-t md:border-t-0 pt-2 md:pt-0 border-white/10 w-full md:w-auto">
            <span className="text-[10px] text-slate-400 block uppercase font-bold">Punctuality Ratio</span>
            <span className="text-2xl font-black text-white">{metrics.punctualityPercent}%</span>
            <span className="text-[10px] text-slate-400 block font-medium">On-Time / Advance Compliance</span>
          </div>
        </div>

        {/* Punctuality Count Badges */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-3 border-t border-white/10 text-center">
          <div className="bg-purple-900/40 border border-purple-500/30 rounded-lg p-2">
            <span className="text-lg font-black text-purple-300 block">{metrics.wayEarly}</span>
            <span className="text-[10px] font-bold text-purple-200 flex items-center justify-center gap-1">
              <i className="fa-solid fa-crown text-[9px]"></i>
              Way Early (Great)
            </span>
          </div>

          <div className="bg-emerald-900/40 border border-emerald-500/30 rounded-lg p-2">
            <span className="text-lg font-black text-emerald-300 block">{metrics.early}</span>
            <span className="text-[10px] font-bold text-emerald-200 flex items-center justify-center gap-1">
              <i className="fa-solid fa-circle-check text-[9px]"></i>
              Early & Good
            </span>
          </div>

          <div className="bg-blue-900/40 border border-blue-500/30 rounded-lg p-2">
            <span className="text-lg font-black text-blue-300 block">{metrics.onTime}</span>
            <span className="text-[10px] font-bold text-blue-200 flex items-center justify-center gap-1">
              <i className="fa-solid fa-calendar-check text-[9px]"></i>
              OK (On Due Date)
            </span>
          </div>

          <div className="bg-amber-900/40 border border-amber-500/30 rounded-lg p-2">
            <span className="text-lg font-black text-amber-300 block">{metrics.late}</span>
            <span className="text-[10px] font-bold text-amber-200 flex items-center justify-center gap-1">
              <i className="fa-solid fa-clock-rotate-left text-[9px]"></i>
              Late Repaid
            </span>
          </div>

          <div className="bg-slate-800/60 border border-slate-700 rounded-lg p-2">
            <span className="text-lg font-black text-slate-300 block">{metrics.upcoming}</span>
            <span className="text-[10px] font-bold text-slate-300 flex items-center justify-center gap-1">
              <i className="fa-solid fa-hourglass-half text-[9px]"></i>
              Upcoming Due
            </span>
          </div>
        </div>
      </div>

      {/* Repayment Schedule Document (Design matching Bank Repayment Schedule) */}
      {!currentLoan ? (
        <div className="text-center py-10 text-slate-400 text-xs bg-slate-50 border border-slate-200 rounded-xl">
          <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-2 text-xl">
            <i className="fa-solid fa-handshake"></i>
          </div>
          <h4 className="font-bold text-slate-700 mb-0.5">No Loan Borrowing History</h4>
          <p className="text-[11px] text-slate-400 max-w-sm mx-auto">
            This member currently has no loan accounts on record.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 card-shadow space-y-6">
          {/* Document Header Area */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-3 pb-1">
            <div>
              <h2 className="text-2xl font-black text-[#0066b2] tracking-tight">
                Somobay Somity
              </h2>
              <span className="text-[11px] text-slate-500 font-semibold block">
                Co-operative Society · Member Credit Facility
              </span>
            </div>
            <div className="text-left sm:text-right flex flex-col sm:items-end gap-1">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 tracking-tight leading-none">
                  Repayment Schedule — {currentLoan.loanNo}
                </h3>
                <span className="text-xs font-bold text-[#0066b2] block mt-1">
                  {currentLoan.productName} • Member {memberAccountNo}
                </span>
                <span className="text-[11px] text-slate-500 font-medium block">
                  Generated: {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                </span>
              </div>
              <button
                type="button"
                onClick={handlePrintRepaymentSchedule}
                className="px-3 py-1 bg-[#0066b2] hover:bg-blue-800 text-white text-[11px] font-bold rounded-md flex items-center gap-1.5"
              >
                <i className="fa-solid fa-calendar-check"></i>
                Print Repayment Schedule
              </button>
            </div>
          </div>

          {/* Accent Blue Divider Line (matching the image) */}
          <div className="border-b-2 border-[#0066b2] w-full"></div>

          {/* Active Loan Switcher (if member holds multiple loans) */}
          {loans.length > 1 && (
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs gap-2">
              <div className="flex items-center gap-2">
                <i className="fa-solid fa-layer-group text-[#0066b2]"></i>
                <span className="font-semibold text-slate-700">Member has {loans.length} loans on record. Select loan:</span>
              </div>
              <select
                value={selectedLoanId}
                onChange={e => {
                  setSelectedLoanId(e.target.value);
                  setCurrentPage(1);
                }}
                className="px-3 py-1.5 border border-slate-300 rounded-lg bg-white font-bold text-slate-800 text-xs focus:ring-1 focus:ring-blue-500"
              >
                {loans.map(l => (
                  <option key={l._id || l.id} value={l.loanNo}>
                    {l.loanNo} — {l.productName} (BDT {l.principalAmount.toLocaleString('en-IN')})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* 1. Loan Summary Table (Exactly as in the image) */}
          <div>
            <h4 className="text-base font-bold text-slate-900 mb-3 tracking-tight">
              Loan Summary
            </h4>
            <div className="border border-slate-200 rounded-none overflow-hidden">
              <table className="w-full text-xs border-collapse">
                <tbody>
                  <tr className="border-b border-slate-200 bg-white hover:bg-slate-50/50 transition-colors">
                    <td className="py-2.5 px-4 text-slate-800 font-medium w-1/2">Loan Amount</td>
                    <td className="py-2.5 px-4 text-slate-900 font-bold w-1/2">
                      BDT {amortization.loanAmount.toLocaleString('en-IN')}
                    </td>
                  </tr>
                  <tr className="border-b border-slate-200 bg-white hover:bg-slate-50/50 transition-colors">
                    <td className="py-2.5 px-4 text-slate-800 font-medium">Interest Rate</td>
                    <td className="py-2.5 px-4 text-slate-900 font-bold">
                      {amortization.interestRate.toFixed(2)}% yearly
                    </td>
                  </tr>
                  <tr className="border-b border-slate-200 bg-white hover:bg-slate-50/50 transition-colors">
                    <td className="py-2.5 px-4 text-slate-800 font-medium">Tenure</td>
                    <td className="py-2.5 px-4 text-slate-900 font-bold">
                      {amortization.tenureMonths} months
                    </td>
                  </tr>
                  <tr className="border-b border-slate-200 bg-white hover:bg-slate-50/50 transition-colors">
                    <td className="py-2.5 px-4 text-slate-800 font-medium">Monthly EMI</td>
                    <td className="py-2.5 px-4 text-slate-900 font-bold">
                      BDT {amortization.monthlyEmi.toLocaleString('en-IN')}
                    </td>
                  </tr>
                  <tr className="border-b border-slate-200 bg-white hover:bg-slate-50/50 transition-colors">
                    <td className="py-2.5 px-4 text-slate-800 font-medium">Total Interest</td>
                    <td className="py-2.5 px-4 text-slate-900 font-bold">
                      BDT {amortization.totalInterest.toLocaleString('en-IN')}
                    </td>
                  </tr>
                  <tr className="bg-white hover:bg-slate-50/50 transition-colors">
                    <td className="py-2.5 px-4 text-slate-800 font-medium">Total Payable</td>
                    <td className="py-2.5 px-4 text-slate-900 font-bold">
                      BDT {amortization.totalPayable.toLocaleString('en-IN')}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* 2. Monthly Amortization Schedule Table (Exactly as in the image) */}
          <div className="pt-2">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-3">
              <h4 className="text-base font-bold text-slate-900 tracking-tight">
                Monthly Amortization Schedule
              </h4>
              <div className="flex items-center gap-3 text-xs">
                {/* Status Toggle */}
                <label className="flex items-center gap-1.5 text-slate-600 cursor-pointer select-none font-medium">
                  <input
                    type="checkbox"
                    checked={showStatus}
                    onChange={e => setShowStatus(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 w-3.5 h-3.5"
                  />
                  <span>Show Payment Status</span>
                </label>

                {/* Page Size Segmented Button */}
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400 font-medium">View:</span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100/70 p-0.5 shadow-xs">
                    {[5, 10, 20].map(size => (
                      <button
                        key={size}
                        type="button"
                        onClick={() => handlePageSizeChange(size)}
                        className={`px-2.5 py-0.5 text-xs font-bold rounded-md transition-all ${
                          pageSize === size
                            ? 'bg-[#0066b2] text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                        }`}
                        title={`View ${size} installments per page`}
                      >
                        {size}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Amortization Table */}
            <div className="border border-slate-200 rounded-none overflow-x-auto shadow-xs">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-[#0066b2] text-white font-bold">
                    <th className="py-2.5 px-4 text-left font-bold border-r border-blue-400/30 tracking-tight" style={{ width: '15%' }}>
                      Month
                    </th>
                    <th className="py-2.5 px-4 text-right font-bold border-r border-blue-400/30 tracking-tight" style={{ width: '28%' }}>
                      Principal (BDT)
                    </th>
                    <th className="py-2.5 px-4 text-right font-bold border-r border-blue-400/30 tracking-tight" style={{ width: '28%' }}>
                      Interest (BDT)
                    </th>
                    <th className="py-2.5 px-4 text-right font-bold tracking-tight" style={{ width: '29%' }}>
                      Balance (BDT)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedSchedule.map(row => (
                    <tr
                      key={`month-${row.month}`}
                      className="odd:bg-white even:bg-[#f8fafc] border-b border-slate-200 hover:bg-blue-50/30 transition-colors"
                    >
                      <td className="py-2 px-4 text-slate-800 font-medium border-r border-slate-100">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold">{row.month}</span>
                          {showStatus && row.isPaid && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <i className="fa-solid fa-check text-[8px]"></i>
                              Paid
                            </span>
                          )}
                          {showStatus && row.isOverdue && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              <i className="fa-solid fa-exclamation text-[8px]"></i>
                              Overdue
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-4 text-right text-slate-800 font-medium border-r border-slate-100">
                        {row.principal.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-4 text-right text-slate-800 font-medium border-r border-slate-100">
                        {row.interest.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-4 text-right font-bold text-slate-900">
                        {row.balance.toLocaleString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Document Footer with Pagination Controls */}
            <div className="mt-3 py-2 px-1 flex flex-col sm:flex-row justify-between items-center gap-3 text-xs text-slate-500 font-medium">
              <span className="text-slate-400 text-[11px]">
                Generated by Somobay Somity ERP · somity.online
              </span>

              {/* Page Navigation */}
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500 text-xs mr-1 font-semibold">
                  Page {validCurrentPage} of {totalPages}
                </span>

                <button
                  type="button"
                  onClick={() => setCurrentPage(1)}
                  disabled={validCurrentPage === 1}
                  className="w-7 h-7 flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-white disabled:cursor-not-allowed transition-colors shadow-xs"
                  title="First Page"
                >
                  <i className="fa-solid fa-angles-left text-[10px]"></i>
                </button>

                <button
                  type="button"
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={validCurrentPage === 1}
                  className="w-7 h-7 flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-white disabled:cursor-not-allowed transition-colors shadow-xs"
                  title="Previous Page"
                >
                  <i className="fa-solid fa-chevron-left text-[10px]"></i>
                </button>

                <div className="flex items-center gap-1 mx-0.5">
                  {getPageNumbers().map((pageNum, idx) =>
                    pageNum === '...' ? (
                      <span key={`dots-${idx}`} className="w-7 h-7 flex items-center justify-center text-slate-400 font-bold select-none text-xs">
                        …
                      </span>
                    ) : (
                      <button
                        key={`page-${pageNum}`}
                        type="button"
                        onClick={() => setCurrentPage(Number(pageNum))}
                        className={`w-7 h-7 flex items-center justify-center rounded-lg text-xs font-bold transition-all ${
                          validCurrentPage === pageNum
                            ? 'bg-[#0066b2] text-white shadow-xs'
                            : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 shadow-xs'
                        }`}
                      >
                        {pageNum}
                      </button>
                    )
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={validCurrentPage === totalPages}
                  className="w-7 h-7 flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-white disabled:cursor-not-allowed transition-colors shadow-xs"
                  title="Next Page"
                >
                  <i className="fa-solid fa-chevron-right text-[10px]"></i>
                </button>

                <button
                  type="button"
                  onClick={() => setCurrentPage(totalPages)}
                  disabled={validCurrentPage === totalPages}
                  className="w-7 h-7 flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-white disabled:cursor-not-allowed transition-colors shadow-xs"
                  title="Last Page"
                >
                  <i className="fa-solid fa-angles-right text-[10px]"></i>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Credit Standing Footer Note */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <i className="fa-solid fa-shield-halved text-blue-600"></i>
          <span>
            <strong>Cooperative Credit Policy:</strong> Consistent <em>Way Early</em> and <em>Early & Good</em> repayments directly increase member maximum loan eligibility and expedite future credit sanctions.
          </span>
        </div>
        <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">Policy Reg: SOM-CR-2024/SEC-8</span>
      </div>
    </div>
  );
}
