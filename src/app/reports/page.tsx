'use client';

import React from 'react';
import Link from 'next/link';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';

const REPORTS = [
  { title: 'General Ledger Report', desc: 'Chronological double-entry audit trail across all GL heads', href: '/accounts/general-ledger', icon: 'fa-solid fa-book', color: 'text-blue-600 bg-blue-50' },
  { title: 'Cash Book & Daily Closing', desc: 'Opening cash, inflows, outflows, contra transfers & vault closing', href: '/accounts/cash', icon: 'fa-solid fa-money-bill-wave', color: 'text-emerald-600 bg-emerald-50' },
  { title: 'Bank Book & Reconciliation', desc: 'Bank statements, bank transfers & statement reconciliation', href: '/accounts/bank', icon: 'fa-solid fa-building-columns', color: 'text-indigo-600 bg-indigo-50' },
  { title: 'Trial Balance', desc: 'Summary debit and credit closing balances across all ledgers', href: '/accounts/trial-balance', icon: 'fa-solid fa-scale-balanced', color: 'text-teal-600 bg-teal-50' },
  { title: 'Balance Sheet & Loan Portfolio', desc: 'Assets vs Liabilities + Equity, Loan Principal & Interest Due, Branch P&L', href: '/accounts/periods', icon: 'fa-solid fa-landmark', color: 'text-purple-600 bg-purple-50' },
  { title: 'Income & Expense Statement', desc: 'Operating revenue and expenses categorized by accounting period', href: '/accounts/income-statement', icon: 'fa-solid fa-file-invoice-dollar', color: 'text-amber-600 bg-amber-50' },
  { title: 'Profit & Loss Statement', desc: 'Cumulative profit, surplus & operating expenditure summary', href: '/accounts/profit-loss', icon: 'fa-solid fa-chart-line', color: 'text-rose-600 bg-rose-50' },
  { title: 'Member Ledger Report', desc: 'Member-wise savings, loans, and complete transaction statement', href: '/accounts/sub-ledger-report', icon: 'fa-solid fa-id-card', color: 'text-cyan-600 bg-cyan-50' },
  { title: 'Loan Overdue Recovery List', desc: 'Actionable installments due recovery tracker', href: '/collections/due', icon: 'fa-solid fa-triangle-exclamation', color: 'text-amber-600 bg-amber-50' },
  { title: 'Payroll & Salary Sheet', desc: 'Monthly salary disbursement breakdown & GL payroll posting', href: '/hr/payroll', icon: 'fa-solid fa-money-check-dollar', color: 'text-emerald-600 bg-emerald-50' },
  { title: 'Monthly Attendance Summary', desc: 'Employee attendance rates and absence logs', href: '/hr/attendance/monthly', icon: 'fa-solid fa-user-check', color: 'text-indigo-600 bg-indigo-50' },
];

export default function ReportsPage() {
  return (
    <AppLayout>
      <PageHeader
        title="Financial & Management Reports"
        subtitle="Audit-ready double-entry statements, cash/bank books, member ledgers, and operational summaries."
        breadcrumbs={[{ label: 'Reports' }]}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {REPORTS.map((r) => (
          <Link
            key={r.title}
            href={r.href}
            className="bg-white rounded-xl border border-slate-200 p-5 card-shadow hover:border-blue-400 hover:shadow-lg transition-all flex items-start gap-4"
          >
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0 ${r.color}`}>
              <i className={r.icon} />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">{r.title}</h3>
              <p className="text-xs text-slate-500 mt-1">{r.desc}</p>
            </div>
          </Link>
        ))}
      </div>
    </AppLayout>
  );
}
