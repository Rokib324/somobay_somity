'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { downloadCsv } from '@/lib/export-csv';

type ActiveTab = 'reports' | 'closing' | 'audit';
type ReportType = 'balance-sheet' | 'loan-outstanding' | 'cash-book' | 'bank-book' | 'branch-summary';

interface AccountRow {
  code: string;
  name: string;
  group: string;
  balance: number;
}

interface PeriodRecord {
  _id: string;
  periodKey: string;
  status: 'open' | 'closed' | 'locked';
  totalIncome: number;
  totalExpense: number;
  netSurplus: number;
  closedBy?: string;
  closedAt?: string;
  notes?: string;
}

export default function FinancialReportsAndPeriodsPage() {
  const now = new Date();
  const [activeTab, setActiveTab] = useState<ActiveTab>('reports');
  const [reportType, setReportType] = useState<ReportType>('balance-sheet');
  const [from, setFrom] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`);
  const [to, setTo] = useState(now.toISOString().slice(0, 10));
  const [branch, setBranch] = useState('All');

  // Report payload
  const [reportData, setReportData] = useState<Record<string, any> | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);

  // Period closing & Audit payload
  const [targetPeriodKey, setTargetPeriodKey] = useState(now.toISOString().slice(0, 7));
  const [periodsData, setPeriodsData] = useState<{
    periods: PeriodRecord[];
    preview: {
      periodKey: string;
      postedVoucherCount: number;
      pendingApprovalCount: number;
      totalIncome: number;
      totalExpense: number;
      netSurplus: number;
    };
    unusualVouchers: any[];
    auditLogs: any[];
  } | null>(null);
  const [closingNotes, setClosingNotes] = useState('');
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadReport = useCallback(async () => {
    setLoadingReport(true);
    try {
      const qs = new URLSearchParams({ type: reportType, from, to, branch }).toString();
      const res = await fetch(`/api/accounts/reports?${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Report fetch failed');
      setReportData(data);
    } catch (err: unknown) {
      setMsg({ type: 'error', text: err instanceof Error ? err.message : 'Report load error' });
    } finally {
      setLoadingReport(false);
    }
  }, [reportType, from, to, branch]);

  const loadPeriodsAndAudit = useCallback(async () => {
    try {
      const res = await fetch(`/api/accounts/periods?periodKey=${targetPeriodKey}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load period controls');
      setPeriodsData(data);
    } catch (err: unknown) {
      setMsg({ type: 'error', text: err instanceof Error ? err.message : 'Load failed' });
    }
  }, [targetPeriodKey]);

  useEffect(() => {
    if (activeTab === 'reports') loadReport();
    else loadPeriodsAndAudit();
  }, [activeTab, loadReport, loadPeriodsAndAudit]);

  const handlePeriodAction = async (periodKey: string, action: 'close_period' | 'lock_period' | 'reopen_period') => {
    let notes = closingNotes;
    if (action === 'reopen_period') {
      const reason = window.prompt(`Enter mandatory audit justification to REOPEN accounting period ${periodKey}:`);
      if (!reason || !reason.trim()) return;
      notes = reason.trim();
    }
    setMsg(null);
    try {
      const res = await fetch('/api/accounts/periods', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ periodKey, action, notes }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Period action failed');
      setMsg({
        type: 'success',
        text: `Accounting period ${periodKey} updated to ${data.period?.status?.toUpperCase()}.`,
      });
      setClosingNotes('');
      await loadPeriodsAndAudit();
    } catch (err: unknown) {
      setMsg({ type: 'error', text: err instanceof Error ? err.message : 'Action failed' });
    }
  };

  const handleExportActiveReport = () => {
    if (!reportData) return;
    if (reportType === 'balance-sheet') {
      downloadCsv(
        `balance-sheet-${to}.csv`,
        ['Section', 'GL Code', 'Account Name', 'Balance'],
        [
          ...(reportData.assets || []).map((a: AccountRow) => ['Asset', a.code, a.name, a.balance]),
          ...(reportData.liabilities || []).map((a: AccountRow) => ['Liability', a.code, a.name, a.balance]),
          ...(reportData.equity || []).map((a: AccountRow) => ['Equity', a.code, a.name, a.balance]),
          ['Equity', 'NET', 'Current Net Surplus', reportData.currentNetSurplus || 0],
        ]
      );
    } else if (reportType === 'loan-outstanding') {
      downloadCsv(
        `loan-outstanding-${to}.csv`,
        ['Loan No', 'Member', 'Product', 'Principal', 'Interest', 'Total Payable', 'Paid', 'Principal Recovered', 'Interest Recovered', 'Outstanding Principal', 'Total Due', 'Status'],
        (reportData.loans || []).map((l: any) => [
          l.loanNo,
          l.memberName,
          l.productName,
          l.principalAmount,
          l.interestAmount,
          l.totalPayable,
          l.paidAmount,
          l.principalRecovered,
          l.interestRecovered,
          l.outstandingPrincipal,
          l.dueAmount,
          l.status,
        ])
      );
    } else if (reportType === 'cash-book' || reportType === 'bank-book') {
      downloadCsv(
        `${reportType}-${from}-to-${to}.csv`,
        ['Date', 'Voucher No', 'Account', 'Narration', 'Debit', 'Credit', 'Balance'],
        (reportData.rows || []).map((r: any) => [
          new Date(r.date).toLocaleDateString(),
          r.voucherNo,
          `${r.accountCode} ${r.accountName}`,
          r.narration,
          r.debit,
          r.credit,
          r.runningBalance,
        ])
      );
    } else if (reportType === 'branch-summary') {
      downloadCsv(
        `branch-financial-report-${from}-to-${to}.csv`,
        ['Branch', 'Members', 'Savings Accounts', 'Total Savings', 'Loan Disbursed', 'Loan Collected', 'Outstanding Loans', 'Period Income', 'Period Expense', 'Net Surplus'],
        (reportData.rows || []).map((r: any) => [
          r.branch,
          r.membersCount,
          r.savingsAccountsCount,
          r.totalSavings,
          r.totalLoanDisbursed,
          r.totalLoanCollected,
          r.outstandingLoans,
          r.periodIncome,
          r.periodExpense,
          r.netSurplus,
        ])
      );
    }
  };

  return (
    <AppLayout>
      <PageHeader
        title="Financial Statements, Period Closing & Audit Center"
        subtitle="Balance Sheet, Cash & Bank Books, Loan Principal/Interest Portfolio, Branch Reports, and Monthly Period Locking."
        breadcrumbs={[{ label: 'Accounts', href: '/accounts' }, { label: 'Reports & Period Lock' }]}
        action={
          <div className="flex gap-2 print:hidden">
            {activeTab === 'reports' && (
              <button
                onClick={handleExportActiveReport}
                className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold"
              >
                <i className="fa-solid fa-file-csv mr-1" /> Export CSV
              </button>
            )}
            <button
              onClick={() => window.print()}
              className="px-3 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-semibold"
            >
              <i className="fa-solid fa-print mr-1" /> Print
            </button>
          </div>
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

      {/* Primary Section Tabs */}
      <div className="flex flex-wrap gap-2 mb-6 print:hidden">
        {[
          { id: 'reports', label: 'Financial Statements (Balance Sheet, Books, Loans, Branch)' },
          { id: 'closing', label: 'Monthly Account Closing & Period Lock' },
          { id: 'audit', label: 'Audit Trail & Unusual Transaction Monitor' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as ActiveTab)}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
              activeTab === tab.id ? 'bg-[#0088db] text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: FINANCIAL REPORTS */}
      {activeTab === 'reports' && (
        <>
          <div className="bg-white rounded-xl border border-slate-200 p-4 card-shadow mb-6 flex flex-wrap gap-3 items-end justify-between print:hidden">
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'balance-sheet', label: 'Balance Sheet' },
                { id: 'loan-outstanding', label: 'Loan Outstanding (Principal/Int)' },
                { id: 'cash-book', label: 'Cash Book' },
                { id: 'bank-book', label: 'Bank Book' },
                { id: 'branch-summary', label: 'Branch Financial Report' },
              ].map((r) => (
                <button
                  key={r.id}
                  onClick={() => setReportType(r.id as ReportType)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                    reportType === r.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
              />
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
              />
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
              >
                <option value="All">All Branches</option>
                <option value="Head Office (Dhaka)">Head Office (Dhaka)</option>
                <option value="Main Branch">Main Branch</option>
              </select>
            </div>
          </div>

          {loadingReport || !reportData ? (
            <div className="flex items-center justify-center h-48">
              <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            <>
              {/* Balance Sheet View */}
              {reportType === 'balance-sheet' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
                    <div className="p-4 border-b border-slate-100 bg-blue-50/60">
                      <h3 className="font-bold text-blue-900 text-sm">Assets (As of {reportData.asOf})</h3>
                    </div>
                    <div className="p-4 divide-y divide-slate-100 text-xs">
                      {(reportData.assets || []).map((a: AccountRow) => (
                        <div key={a.code} className="py-2.5 flex justify-between">
                          <span><span className="font-mono font-bold text-blue-700 mr-1.5">{a.code}</span>{a.name}</span>
                          <span className="font-bold text-slate-900">৳ {(a.balance || 0).toLocaleString()}</span>
                        </div>
                      ))}
                      <div className="pt-3 flex justify-between font-black text-sm text-blue-900">
                        <span>Total Assets</span>
                        <span>৳ {(reportData.totalAssets || 0).toLocaleString()}</span>
                      </div>
                    </div>
                  </div>

                  <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
                    <div className="p-4 border-b border-slate-100 bg-indigo-50/60">
                      <h3 className="font-bold text-indigo-900 text-sm">Liabilities & Cooperative Equity</h3>
                    </div>
                    <div className="p-4 divide-y divide-slate-100 text-xs">
                      {(reportData.liabilities || []).map((a: AccountRow) => (
                        <div key={a.code} className="py-2.5 flex justify-between">
                          <span><span className="font-mono font-bold text-indigo-700 mr-1.5">{a.code}</span>{a.name} (Liability)</span>
                          <span className="font-bold text-slate-900">৳ {(a.balance || 0).toLocaleString()}</span>
                        </div>
                      ))}
                      {(reportData.equity || []).map((a: AccountRow) => (
                        <div key={a.code} className="py-2.5 flex justify-between">
                          <span><span className="font-mono font-bold text-emerald-700 mr-1.5">{a.code}</span>{a.name} (Equity)</span>
                          <span className="font-bold text-slate-900">৳ {(a.balance || 0).toLocaleString()}</span>
                        </div>
                      ))}
                      <div className="py-2.5 flex justify-between text-emerald-700 font-semibold">
                        <span>Current Accumulated Surplus (Income - Expense)</span>
                        <span>৳ {(reportData.currentNetSurplus || 0).toLocaleString()}</span>
                      </div>
                      <div className="pt-3 flex justify-between font-black text-sm text-indigo-900">
                        <span>Total Liabilities & Equity</span>
                        <span>৳ {(reportData.totalLiabilitiesAndEquity || 0).toLocaleString()}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Loan Outstanding View */}
              {reportType === 'loan-outstanding' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                    <div className="bg-white rounded-xl border border-slate-200 p-3.5">
                      <p className="text-[10px] font-bold text-slate-500 uppercase">Disbursed Principal</p>
                      <p className="text-base font-black mt-1">৳ {(reportData.summary?.totalDisbursedPrincipal || 0).toLocaleString()}</p>
                    </div>
                    <div className="bg-emerald-50 rounded-xl border border-emerald-200 p-3.5">
                      <p className="text-[10px] font-bold text-emerald-700 uppercase">Principal Recovered</p>
                      <p className="text-base font-black text-emerald-800 mt-1">৳ {(reportData.summary?.totalPrincipalRecovered || 0).toLocaleString()}</p>
                    </div>
                    <div className="bg-teal-50 rounded-xl border border-teal-200 p-3.5">
                      <p className="text-[10px] font-bold text-teal-700 uppercase">Interest Collected</p>
                      <p className="text-base font-black text-teal-800 mt-1">৳ {(reportData.summary?.totalInterestRecovered || 0).toLocaleString()}</p>
                    </div>
                    <div className="bg-amber-50 rounded-xl border border-amber-200 p-3.5">
                      <p className="text-[10px] font-bold text-amber-700 uppercase">Outstanding Principal</p>
                      <p className="text-base font-black text-amber-900 mt-1">৳ {(reportData.summary?.totalOutstandingPrincipal || 0).toLocaleString()}</p>
                    </div>
                    <div className="bg-blue-50 rounded-xl border border-blue-200 p-3.5">
                      <p className="text-[10px] font-bold text-blue-700 uppercase">Total Receivable Due</p>
                      <p className="text-base font-black text-blue-900 mt-1">৳ {(reportData.summary?.totalDueAmount || 0).toLocaleString()}</p>
                    </div>
                  </div>

                  <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100/70 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-600">
                        <tr>
                          <th className="py-2.5 px-3">Loan No</th>
                          <th className="py-2.5 px-3">Member & Product</th>
                          <th className="py-2.5 px-3 text-right">Principal</th>
                          <th className="py-2.5 px-3 text-right">Interest</th>
                          <th className="py-2.5 px-3 text-right">Principal Rec.</th>
                          <th className="py-2.5 px-3 text-right">Interest Rec.</th>
                          <th className="py-2.5 px-3 text-right">Outst. Principal</th>
                          <th className="py-2.5 px-3 text-right">Total Due</th>
                          <th className="py-2.5 px-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(reportData.loans || []).map((l: any) => (
                          <tr key={l._id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-3 font-bold text-blue-700">{l.loanNo}</td>
                            <td className="py-2.5 px-3">
                              <span className="font-semibold block">{l.memberName}</span>
                              <span className="text-[10px] text-slate-400">{l.productName} ({l.interestType})</span>
                            </td>
                            <td className="py-2.5 px-3 text-right">৳ {l.principalAmount.toLocaleString()}</td>
                            <td className="py-2.5 px-3 text-right">৳ {l.interestAmount.toLocaleString()}</td>
                            <td className="py-2.5 px-3 text-right text-emerald-700">৳ {l.principalRecovered.toLocaleString()}</td>
                            <td className="py-2.5 px-3 text-right text-teal-700">৳ {l.interestRecovered.toLocaleString()}</td>
                            <td className="py-2.5 px-3 text-right font-bold text-amber-700">৳ {l.outstandingPrincipal.toLocaleString()}</td>
                            <td className="py-2.5 px-3 text-right font-black text-slate-900">৳ {l.dueAmount.toLocaleString()}</td>
                            <td className="py-2.5 px-3 capitalize">{l.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Cash Book / Bank Book View */}
              {(reportType === 'cash-book' || reportType === 'bank-book') && (
                <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-x-auto">
                  <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex justify-between text-xs font-bold">
                    <span>Opening Balance: ৳ {(reportData.openingBalance || 0).toLocaleString()}</span>
                    <span>Closing Balance: ৳ {(reportData.closingBalance || 0).toLocaleString()}</span>
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100/70 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-600">
                      <tr>
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Voucher</th>
                        <th className="py-2.5 px-3">Account</th>
                        <th className="py-2.5 px-3">Narration</th>
                        <th className="py-2.5 px-3 text-right text-emerald-700">Receipts (Dr)</th>
                        <th className="py-2.5 px-3 text-right text-rose-700">Payments (Cr)</th>
                        <th className="py-2.5 px-3 text-right">Running Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(reportData.rows || []).length === 0 ? (
                        <tr><td colSpan={7} className="py-8 text-center text-slate-400">No entries recorded in selected period.</td></tr>
                      ) : (
                        (reportData.rows || []).map((r: any, idx: number) => (
                          <tr key={`${r.voucherId}-${idx}`} className="hover:bg-slate-50">
                            <td className="py-2.5 px-3 text-slate-500">{new Date(r.date).toLocaleDateString()}</td>
                            <td className="py-2.5 px-3 font-bold text-blue-700">{r.voucherNo}</td>
                            <td className="py-2.5 px-3">{r.accountCode} {r.accountName}</td>
                            <td className="py-2.5 px-3">{r.narration}</td>
                            <td className="py-2.5 px-3 text-right font-bold text-emerald-700">{r.debit > 0 ? `৳ ${r.debit.toLocaleString()}` : '—'}</td>
                            <td className="py-2.5 px-3 text-right font-bold text-rose-600">{r.credit > 0 ? `৳ ${r.credit.toLocaleString()}` : '—'}</td>
                            <td className="py-2.5 px-3 text-right font-black">৳ {r.runningBalance.toLocaleString()}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Branch Summary View */}
              {reportType === 'branch-summary' && (
                <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100/70 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-600">
                      <tr>
                        <th className="py-3 px-4">Branch</th>
                        <th className="py-3 px-4 text-right">Members</th>
                        <th className="py-3 px-4 text-right">Savings Bal</th>
                        <th className="py-3 px-4 text-right">Loan Disbursed</th>
                        <th className="py-3 px-4 text-right">Loan Collected</th>
                        <th className="py-3 px-4 text-right">Outstanding Loans</th>
                        <th className="py-3 px-4 text-right">Period Income</th>
                        <th className="py-3 px-4 text-right">Period Expense</th>
                        <th className="py-3 px-4 text-right">Net Surplus</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(reportData.rows || []).map((r: any) => (
                        <tr key={r.branch} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-bold text-slate-900">{r.branch}</td>
                          <td className="py-3 px-4 text-right">{r.membersCount}</td>
                          <td className="py-3 px-4 text-right font-bold text-emerald-700">৳ {r.totalSavings.toLocaleString()}</td>
                          <td className="py-3 px-4 text-right">৳ {r.totalLoanDisbursed.toLocaleString()}</td>
                          <td className="py-3 px-4 text-right">৳ {r.totalLoanCollected.toLocaleString()}</td>
                          <td className="py-3 px-4 text-right text-amber-700 font-bold">৳ {r.outstandingLoans.toLocaleString()}</td>
                          <td className="py-3 px-4 text-right text-emerald-700">৳ {r.periodIncome.toLocaleString()}</td>
                          <td className="py-3 px-4 text-right text-rose-600">৳ {r.periodExpense.toLocaleString()}</td>
                          <td className={`py-3 px-4 text-right font-black ${r.netSurplus >= 0 ? 'text-blue-700' : 'text-rose-700'}`}>
                            ৳ {r.netSurplus.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* TAB 2: MONTHLY ACCOUNT CLOSING & PERIOD LOCK */}
      {activeTab === 'closing' && periodsData && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 p-6 card-shadow">
            <div className="flex flex-wrap gap-4 items-end justify-between border-b border-slate-100 pb-4 mb-5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Close / Lock Monthly Accounting Period</h3>
                <p className="text-xs text-slate-500">
                  Closing or locking a period blocks any backdated vouchers, deposits, or collections into that month.
                </p>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Select Month (YYYY-MM)</label>
                <input
                  type="month"
                  value={targetPeriodKey}
                  onChange={(e) => setTargetPeriodKey(e.target.value)}
                  className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-bold"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
              <div className="bg-slate-50 rounded-lg p-3 border border-slate-200">
                <p className="text-[10px] font-bold uppercase text-slate-500">Posted Vouchers</p>
                <p className="text-lg font-black">{periodsData.preview.postedVoucherCount}</p>
              </div>
              <div className={`rounded-lg p-3 border ${periodsData.preview.pendingApprovalCount > 0 ? 'bg-rose-50 border-rose-200' : 'bg-emerald-50 border-emerald-200'}`}>
                <p className="text-[10px] font-bold uppercase text-slate-600">Pending Approvals</p>
                <p className="text-lg font-black">{periodsData.preview.pendingApprovalCount}</p>
              </div>
              <div className="bg-emerald-50 rounded-lg p-3 border border-emerald-200">
                <p className="text-[10px] font-bold uppercase text-emerald-700">Period Income</p>
                <p className="text-lg font-black text-emerald-800">৳ {periodsData.preview.totalIncome.toLocaleString()}</p>
              </div>
              <div className="bg-rose-50 rounded-lg p-3 border border-rose-200">
                <p className="text-[10px] font-bold uppercase text-rose-700">Period Expense</p>
                <p className="text-lg font-black text-rose-800">৳ {periodsData.preview.totalExpense.toLocaleString()}</p>
              </div>
              <div className="bg-blue-50 rounded-lg p-3 border border-blue-200">
                <p className="text-[10px] font-bold uppercase text-blue-700">Net Surplus</p>
                <p className="text-lg font-black text-blue-900">৳ {periodsData.preview.netSurplus.toLocaleString()}</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 items-center">
              <input
                type="text"
                placeholder="Closing notes or reconciliation confirmation..."
                value={closingNotes}
                onChange={(e) => setClosingNotes(e.target.value)}
                className="w-full sm:flex-1 sm:min-w-[240px] px-3 py-2 border border-slate-200 rounded-lg text-xs"
              />
              <button
                onClick={() => handlePeriodAction(targetPeriodKey, 'close_period')}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold"
              >
                Close Period ({targetPeriodKey})
              </button>
              <button
                onClick={() => handlePeriodAction(targetPeriodKey, 'lock_period')}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold"
              >
                Hard Lock Period
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100/70 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-600">
                <tr>
                  <th className="py-3 px-4">Period</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Income</th>
                  <th className="py-3 px-4 text-right">Expense</th>
                  <th className="py-3 px-4 text-right">Net Surplus</th>
                  <th className="py-3 px-4">Closed By</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {periodsData.periods.length === 0 ? (
                  <tr><td colSpan={7} className="py-6 text-center text-slate-400">No periods closed yet.</td></tr>
                ) : (
                  periodsData.periods.map((p) => (
                    <tr key={p._id}>
                      <td className="py-3 px-4 font-bold">{p.periodKey}</td>
                      <td className="py-3 px-4">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          p.status === 'locked' ? 'bg-rose-100 text-rose-700' : p.status === 'closed' ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'
                        }`}>
                          {p.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">৳ {p.totalIncome.toLocaleString()}</td>
                      <td className="py-3 px-4 text-right">৳ {p.totalExpense.toLocaleString()}</td>
                      <td className="py-3 px-4 text-right font-bold">৳ {p.netSurplus.toLocaleString()}</td>
                      <td className="py-3 px-4 text-slate-500">{p.closedBy || '—'}</td>
                      <td className="py-3 px-4 text-right">
                        {p.status !== 'open' && (
                          <button
                            onClick={() => handlePeriodAction(p.periodKey, 'reopen_period')}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 rounded text-[11px] font-bold text-slate-700"
                          >
                            Unlock (Chairman Only)
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: AUDIT TRAIL & UNUSUAL TRANSACTIONS */}
      {activeTab === 'audit' && periodsData && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
            <div className="p-4 border-b border-slate-100 bg-amber-50/70">
              <h3 className="font-bold text-amber-900 text-sm">
                Unusual Transactions, High-Value Postings (≥ ৳100,000) & Reversals ({periodsData.unusualVouchers.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100/70 text-[10px] font-bold uppercase text-slate-600">
                  <tr>
                    <th className="py-2.5 px-3">Voucher No</th>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Reason / Flag</th>
                    <th className="py-2.5 px-3">Narration</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                    <th className="py-2.5 px-3">Prepared / Approved By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {periodsData.unusualVouchers.length === 0 ? (
                    <tr><td colSpan={6} className="py-6 text-center text-slate-400">No unusual or reversed transactions flagged.</td></tr>
                  ) : (
                    periodsData.unusualVouchers.map((v: any) => (
                      <tr key={v._id}>
                        <td className="py-2.5 px-3 font-bold text-blue-700">{v.voucherNo}</td>
                        <td className="py-2.5 px-3 text-slate-500">{new Date(v.date).toLocaleDateString()}</td>
                        <td className="py-2.5 px-3">
                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                            {v.isReversal ? 'Reversal Voucher' : v.status === 'rejected' ? 'Rejected' : 'High Value ≥ ৳100k'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">{v.narration}</td>
                        <td className="py-2.5 px-3 text-right font-black">৳ {(v.totalDebit || 0).toLocaleString()}</td>
                        <td className="py-2.5 px-3 text-slate-500">{v.preparedBy} / {v.approvedBy || 'Pending'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 card-shadow overflow-hidden">
            <div className="p-4 border-b border-slate-100 bg-slate-50/50">
              <h3 className="font-bold text-slate-800 text-sm">Immutable System & Financial Audit Log</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100/70 text-[10px] font-bold uppercase text-slate-600">
                  <tr>
                    <th className="py-2.5 px-3">Timestamp</th>
                    <th className="py-2.5 px-3">Action</th>
                    <th className="py-2.5 px-3">Role</th>
                    <th className="py-2.5 px-3">Details</th>
                    <th className="py-2.5 px-3">Branch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {periodsData.auditLogs.map((log: any) => (
                    <tr key={log._id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 text-slate-500">{new Date(log.createdAt).toLocaleString()}</td>
                      <td className="py-2.5 px-3 font-mono font-bold text-indigo-700">{log.action}</td>
                      <td className="py-2.5 px-3">{log.userRole || 'Staff'}</td>
                      <td className="py-2.5 px-3 text-slate-700">{log.details}</td>
                      <td className="py-2.5 px-3 text-slate-500">{log.branch || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
