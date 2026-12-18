'use client';

import React, { useState, useMemo } from 'react';
import { Badge } from '@/components/ui/Badge';
import {
  SAVINGS_SCHEDULE_VIEW_OPTIONS,
  type SavingsScheduleViewOption,
  resolveSavingsSchedule,
} from '@/lib/savings-calculator';
import { extractMemberInfo } from '@/lib/loan-calculator';
import type { DepositAccount } from '@/types';

interface SavingsScheduleViewerProps {
  account: DepositAccount;
}

export function SavingsScheduleViewer({ account }: SavingsScheduleViewerProps) {
  const defaultOption: SavingsScheduleViewOption =
    account.termMonths &&
    (SAVINGS_SCHEDULE_VIEW_OPTIONS as readonly number[]).includes(account.termMonths)
      ? (account.termMonths as SavingsScheduleViewOption)
      : 12;

  const [viewOption, setViewOption] = useState<SavingsScheduleViewOption>(defaultOption);
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'pending' | 'overdue'>('all');
  const [pageSize, setPageSize] = useState<number>(12);
  const [currentPage, setCurrentPage] = useState<number>(1);

  const borrower = extractMemberInfo(account.memberId, { name: account.memberName });

  const resolved = useMemo(() => {
    return resolveSavingsSchedule(account, viewOption);
  }, [account, viewOption]);

  const filteredRows = useMemo(() => {
    return resolved.rows.filter((r) => {
      if (statusFilter === 'all') return true;
      if (statusFilter === 'pending') return r.status === 'pending' || r.status === 'partial';
      return r.status === statusFilter;
    });
  }, [resolved.rows, statusFilter]);

  const effectivePageSize = pageSize === 0 ? Math.max(1, filteredRows.length) : pageSize;
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / effectivePageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedRows = useMemo(() => {
    if (pageSize === 0) return filteredRows;
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage, pageSize]);

  const handleSelectView = (opt: SavingsScheduleViewOption) => {
    setViewOption(opt);
    setCurrentPage(1);
    if (opt === 'all') {
      setPageSize(0); // show all together cleanly when user selects All
    } else if (pageSize === 0) {
      setPageSize(12);
    }
  };

  const handlePrintSchedule = () => {
    const printWindow = window.open('', '_blank', 'width=860,height=720');
    if (!printWindow) {
      alert('Please allow popups to print savings schedule');
      return;
    }

    const rowsHtml = filteredRows
      .map(
        (r) => `
      <tr>
        <td>#${r.installmentNo}</td>
        <td>${r.dueDate.toLocaleDateString()}</td>
        <td class="right">৳ ${r.amount.toLocaleString()}</td>
        <td class="right">৳ ${r.paidAmount.toLocaleString()}</td>
        <td class="right">৳ ${r.expectedCumulative.toLocaleString()}</td>
        <td class="right">৳ ${r.estimatedProfit.toLocaleString()}</td>
        <td class="center">${r.status.toUpperCase()}</td>
      </tr>
    `
      )
      .join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Member Savings Schedule - ${account.accountNo}</title>
          <style>
            @page { size: A4 portrait; margin: 12mm; }
            body { font-family: system-ui, -apple-system, sans-serif; font-size: 11px; color: #0f172a; margin: 0; }
            .header { border-bottom: 2px solid #047857; padding-bottom: 8px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-end; }
            h2 { margin: 0; color: #047857; font-size: 17px; }
            .meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; margin-bottom: 12px; }
            table { width: 100%; border-collapse: collapse; }
            th { background: #047857; color: #fff; padding: 6px 8px; text-align: left; font-size: 10px; }
            td { border: 1px solid #cbd5e1; padding: 5px 8px; }
            tr:nth-child(even) td { background: #f8fafc; }
            .right { text-align: right; }
            .center { text-align: center; }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h2>SOMITY ONLINE — MEMBER SAVINGS SCHEDULE</h2>
              <div style="color:#475569;font-size:10px;">Account ID: <strong>${account.accountNo}</strong> (${account.type}) • Member: <strong>${borrower.name || account.memberName}</strong> ${borrower.accountNo ? `(${borrower.accountNo})` : ''}</div>
            </div>
            <div style="font-size:10px;color:#475569;">View: ${viewOption === 'all' ? 'All Schedules' : `${viewOption} Installments`} • Printed: ${new Date().toLocaleDateString()}</div>
          </div>
          <div class="meta">
            <div><strong>Current Balance:</strong> ৳ ${account.balance.toLocaleString()}</div>
            <div><strong>Installment Deposit:</strong> ৳ ${account.amount.toLocaleString()} (${account.installmentFrequency || 'Monthly'})</div>
            <div><strong>Profit Rate:</strong> ${account.interestRate}% p.a. (${account.currency || 'BDT'})</div>
          </div>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Scheduled Date</th>
                <th class="right">Deposit Due</th>
                <th class="right">Deposited</th>
                <th class="right">Expected Cumulative</th>
                <th class="right">Est. Profit</th>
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

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-6 card-shadow space-y-5">
      {/* Header + Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
            <i className="fa-solid fa-calendar-check text-emerald-600"></i>
            Member Savings Deposit Schedule — {account.accountNo} ({account.type})
          </h3>
          <p className="text-[11px] text-slate-500">
            Showing {filteredRows.length} unique schedule records ({viewOption === 'all' ? 'All Schedules' : `${viewOption} records window`}) • Zero duplicates.
          </p>
        </div>

        <button
          type="button"
          onClick={handlePrintSchedule}
          disabled={filteredRows.length === 0}
          className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg shadow-xs flex items-center gap-1.5 disabled:opacity-50"
        >
          <i className="fa-solid fa-print"></i>
          Print Savings Schedule
        </button>
      </div>

      {/* Required Schedule Horizon Options: 6, 12, 18, ..., 84 + All */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-700 uppercase tracking-wide">
            Select Number of Schedule Records to View:
          </span>
          <span className="text-[11px] text-slate-500">
            Summary: <strong className="text-emerald-700">{resolved.paidCount} Paid</strong> •{' '}
            <strong className="text-slate-700">{resolved.pendingCount} Upcoming</strong> •{' '}
            <strong className="text-rose-600">{resolved.overdueCount} Overdue</strong>
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {SAVINGS_SCHEDULE_VIEW_OPTIONS.map((count) => (
            <button
              key={count}
              type="button"
              onClick={() => handleSelectView(count)}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all border ${
                viewOption === count
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-400 hover:text-emerald-700'
              }`}
            >
              {count}
            </button>
          ))}
          <button
            type="button"
            onClick={() => handleSelectView('all')}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all border ${
              viewOption === 'all'
                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                : 'bg-white text-blue-700 border-blue-200 hover:bg-blue-50'
            }`}
          >
            Display All ({resolved.totalAvailable})
          </button>
        </div>

        {/* Filter & Page Size Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/80 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-500 font-semibold">Status:</span>
            {(['all', 'paid', 'pending', 'overdue'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setStatusFilter(st);
                  setCurrentPage(1);
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold capitalize ${
                  statusFilter === st
                    ? 'bg-slate-800 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-500 font-semibold">Rows / Page:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="px-2.5 py-1 border border-slate-200 rounded-md bg-white text-xs font-bold"
            >
              <option value={6}>6 / page</option>
              <option value={12}>12 / page</option>
              <option value={24}>24 / page</option>
              <option value={48}>48 / page</option>
              <option value={0}>All together</option>
            </select>
          </div>
        </div>
      </div>

      {/* Deduplicated Schedule Table */}
      <div className="overflow-x-auto border border-slate-200 rounded-lg">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px]">
              <th className="py-2.5 px-3">Installment #</th>
              <th className="py-2.5 px-3">Due Date</th>
              <th className="py-2.5 px-3 text-right">Deposit Amount</th>
              <th className="py-2.5 px-3 text-right">Paid Amount</th>
              <th className="py-2.5 px-3 text-right">Cumulative Target</th>
              <th className="py-2.5 px-3 text-right">Est. Accrued Profit</th>
              <th className="py-2.5 px-3 text-center">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {paginatedRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-400">
                  No schedule installments match the selected filter.
                </td>
              </tr>
            ) : (
              paginatedRows.map((row) => (
                <tr key={row.installmentNo} className="hover:bg-slate-50 transition-colors">
                  <td className="py-2.5 px-3 font-bold text-slate-800 font-mono">#{row.installmentNo}</td>
                  <td className="py-2.5 px-3 text-slate-600">{row.dueDate.toLocaleDateString()}</td>
                  <td className="py-2.5 px-3 text-right font-semibold text-slate-800">
                    ৳ {row.amount.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3 text-right font-bold text-emerald-700">
                    ৳ {row.paidAmount.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600">
                    ৳ {row.expectedCumulative.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3 text-right text-blue-700 font-medium">
                    + ৳ {row.estimatedProfit.toLocaleString()}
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
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Bar (when paged) */}
      {pageSize > 0 && totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
          <span>
            Page <strong>{safePage}</strong> of <strong>{totalPages}</strong> ({filteredRows.length} records)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCurrentPage(1)}
              disabled={safePage === 1}
              className="px-2.5 py-1 border border-slate-200 rounded bg-white disabled:opacity-40 font-bold"
            >
              First
            </button>
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={safePage === 1}
              className="px-2.5 py-1 border border-slate-200 rounded bg-white disabled:opacity-40 font-bold"
            >
              Prev
            </button>
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage === totalPages}
              className="px-2.5 py-1 border border-slate-200 rounded bg-white disabled:opacity-40 font-bold"
            >
              Next
            </button>
            <button
              type="button"
              onClick={() => setCurrentPage(totalPages)}
              disabled={safePage === totalPages}
              className="px-2.5 py-1 border border-slate-200 rounded bg-white disabled:opacity-40 font-bold"
            >
              Last
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
