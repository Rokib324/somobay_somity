/**
 * savings-calculator.ts — Authoritative, deduplicated savings schedule computation & reconciliation.
 */
import type { DepositAccount, SavingsScheduleRow } from '@/types';

export const SAVINGS_SCHEDULE_VIEW_OPTIONS = [
  6, 12, 18, 24, 30, 36, 42, 48, 54, 60, 66, 72, 78, 84,
] as const;

export type SavingsScheduleViewOption = (typeof SAVINGS_SCHEDULE_VIEW_OPTIONS)[number] | 'all';

export interface ComputedSavingsScheduleRow {
  installmentNo: number;
  dueDate: Date;
  amount: number;
  paidAmount: number;
  paidDate?: Date;
  expectedCumulative: number;
  estimatedProfit: number;
  status: 'paid' | 'pending' | 'overdue' | 'partial';
  receiptNo?: string;
}

function advanceDate(baseDate: Date, zeroBasedStep: number, frequency: string): Date {
  const d = new Date(baseDate);
  if (frequency === 'Daily') {
    d.setDate(d.getDate() + zeroBasedStep);
  } else if (frequency === 'Weekly') {
    d.setDate(d.getDate() + zeroBasedStep * 7);
  } else {
    d.setMonth(d.getMonth() + zeroBasedStep);
  }
  return d;
}

function periodsPerYear(frequency: string): number {
  if (frequency === 'Daily') return 365;
  if (frequency === 'Weekly') return 52;
  return 12;
}

/**
 * Generates an initial deduplicated installment schedule for a savings / DPS / DFS / SDPS account.
 */
export function buildInitialSavingsSchedule(params: {
  openingDate: Date | string;
  installmentAmount: number;
  count: number;
  frequency?: 'Daily' | 'Weekly' | 'Monthly' | 'One-Time' | string;
  openingDeposit?: number;
  openingReceiptNo?: string;
}): Array<{
  installmentNo: number;
  dueDate: Date;
  amount: number;
  paidAmount: number;
  paidDate?: Date;
  status: 'pending' | 'paid' | 'overdue' | 'partial';
  receiptNo?: string;
}> {
  const start = new Date(params.openingDate);
  const count = Math.max(1, Math.min(240, Math.floor(params.count || 12)));
  const instAmount = Math.max(0, Math.round(Number(params.installmentAmount) || 0));
  const freq = params.frequency || 'Monthly';

  if (freq === 'One-Time') {
    const openingPaid = Math.min(instAmount, Math.max(0, Number(params.openingDeposit) || 0));
    return [
      {
        installmentNo: 1,
        dueDate: start,
        amount: instAmount,
        paidAmount: openingPaid,
        paidDate: openingPaid > 0 ? start : undefined,
        status: openingPaid >= instAmount && instAmount > 0 ? 'paid' : openingPaid > 0 ? 'partial' : 'pending',
        receiptNo: openingPaid > 0 ? params.openingReceiptNo : undefined,
      },
    ];
  }

  let remainingOpening = Math.max(0, Number(params.openingDeposit) || 0);
  const rows: Array<{
    installmentNo: number;
    dueDate: Date;
    amount: number;
    paidAmount: number;
    paidDate?: Date;
    status: 'pending' | 'paid' | 'overdue' | 'partial';
    receiptNo?: string;
  }> = [];

  for (let i = 1; i <= count; i++) {
    const dueDate = advanceDate(start, i - 1, freq);
    let paidAmount = 0;
    let status: 'pending' | 'paid' | 'overdue' | 'partial' = 'pending';
    let paidDate: Date | undefined;
    let receiptNo: string | undefined;

    if (instAmount > 0 && remainingOpening >= instAmount) {
      paidAmount = instAmount;
      status = 'paid';
      paidDate = start;
      receiptNo = params.openingReceiptNo;
      remainingOpening -= instAmount;
    } else if (remainingOpening > 0) {
      paidAmount = remainingOpening;
      status = 'partial';
      paidDate = start;
      receiptNo = params.openingReceiptNo;
      remainingOpening = 0;
    }

    rows.push({
      installmentNo: i,
      dueDate,
      amount: instAmount,
      paidAmount,
      paidDate,
      status,
      receiptNo,
    });
  }

  return rows;
}

/**
 * Resolves a duplicate-free schedule list for display and supports viewing windows
 * of 6..84 installments or 'all' schedules together.
 */
export function resolveSavingsSchedule(
  account: DepositAccount | null | undefined,
  viewCount: SavingsScheduleViewOption = 12
): {
  rows: ComputedSavingsScheduleRow[];
  totalAvailable: number;
  paidCount: number;
  overdueCount: number;
  pendingCount: number;
} {
  if (!account) {
    return { rows: [], totalAvailable: 0, paidCount: 0, overdueCount: 0, pendingCount: 0 };
  }

  const today = new Date();
  const freq = account.installmentFrequency || (account.type.toLowerCase().includes('daily') ? 'Daily' : 'Monthly');
  const rate = Math.max(0, Number(account.interestRate) || 0) / 100;
  const instAmount = Math.max(0, Number(account.amount) || Number(account.minOpeningBalance) || 0);
  const openingDate = account.openingDate ? new Date(account.openingDate) : new Date();
  const ppy = periodsPerYear(freq);

  // Use a Map keyed by installmentNo so duplicate schedule entries can never exist
  const rowMap = new Map<number, ComputedSavingsScheduleRow>();

  const persisted: SavingsScheduleRow[] = Array.isArray(account.schedule) ? account.schedule : [];
  if (persisted.length > 0) {
    for (const item of persisted) {
      const no = Number(item.installmentNo);
      if (!Number.isFinite(no) || no <= 0 || rowMap.has(no)) continue;
      const dueDate = new Date(item.dueDate);
      const amt = Number(item.amount) || instAmount;
      const paidAmt = Math.max(0, Number(item.paidAmount) || 0);

      let status: 'paid' | 'pending' | 'overdue' | 'partial' =
        item.status === 'paid' || item.status === 'partial' || item.status === 'overdue'
          ? item.status
          : 'pending';

      if (paidAmt >= amt && amt > 0) {
        status = 'paid';
      } else if (paidAmt > 0) {
        status = 'partial';
      } else if (account.status === 'active' && today.getTime() > dueDate.getTime()) {
        status = 'overdue';
      }

      rowMap.set(no, {
        installmentNo: no,
        dueDate,
        amount: amt,
        paidAmount: paidAmt,
        paidDate: item.paidDate ? new Date(item.paidDate) : undefined,
        expectedCumulative: amt * no,
        estimatedProfit: Math.round((amt * no * rate * no) / (2 * ppy)),
        status,
        receiptNo: item.receiptNo,
      });
    }
  }

  // Target horizon: termMonths if defined, or max requested view window (up to 84 for open-ended schedules)
  const baseHorizon = account.termMonths && account.termMonths > 0 ? account.termMonths : 84;
  const targetCount =
    viewCount === 'all'
      ? Math.max(rowMap.size, baseHorizon)
      : Math.max(rowMap.size, Math.min(viewCount, account.termMonths && account.termMonths > 0 ? account.termMonths : viewCount));

  // Only reconcile deposit transactions forward when no explicit schedule rows existed yet
  const shouldDerivePaidFromBalance = persisted.length === 0;
  let remainingBalanceForLegacy = shouldDerivePaidFromBalance ? Math.max(0, Number(account.balance) || 0) : 0;

  if (freq !== 'One-Time') {
    for (let i = 1; i <= targetCount; i++) {
      if (rowMap.has(i)) {
        // Re-sync cumulative & profit columns
        continue;
      }
      const dueDate = advanceDate(openingDate, i - 1, freq);
      let paidAmount = 0;
      let status: 'paid' | 'pending' | 'overdue' | 'partial' = 'pending';

      if (shouldDerivePaidFromBalance && instAmount > 0) {
        if (remainingBalanceForLegacy >= instAmount) {
          paidAmount = instAmount;
          status = 'paid';
          remainingBalanceForLegacy -= instAmount;
        } else if (remainingBalanceForLegacy > 0) {
          paidAmount = remainingBalanceForLegacy;
          status = 'partial';
          remainingBalanceForLegacy = 0;
        } else if (account.status === 'active' && today.getTime() > dueDate.getTime()) {
          status = 'overdue';
        }
      } else if (account.status === 'active' && today.getTime() > dueDate.getTime()) {
        status = 'overdue';
      }

      rowMap.set(i, {
        installmentNo: i,
        dueDate,
        amount: instAmount,
        paidAmount,
        expectedCumulative: instAmount * i,
        estimatedProfit: Math.round((instAmount * i * rate * i) / (2 * ppy)),
        status,
      });
    }
  } else if (rowMap.size === 0) {
    const dueDate = openingDate;
    const paidAmount = Math.min(instAmount, Math.max(0, Number(account.balance) || 0));
    rowMap.set(1, {
      installmentNo: 1,
      dueDate,
      amount: instAmount,
      paidAmount,
      expectedCumulative: instAmount,
      estimatedProfit: Math.round(instAmount * rate),
      status: paidAmount >= instAmount && instAmount > 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'pending',
    });
  }

  const allSorted = Array.from(rowMap.values()).sort((a, b) => a.installmentNo - b.installmentNo);
  const totalAvailable = allSorted.length;
  const visibleRows = viewCount === 'all' ? allSorted : allSorted.slice(0, viewCount);

  // Recompute cumulative running expectations strictly across sorted list
  let runningExpected = 0;
  for (const r of visibleRows) {
    runningExpected += r.amount;
    r.expectedCumulative = runningExpected;
  }

  const paidCount = visibleRows.filter((r) => r.status === 'paid').length;
  const overdueCount = visibleRows.filter((r) => r.status === 'overdue').length;
  const pendingCount = visibleRows.filter((r) => r.status === 'pending' || r.status === 'partial').length;

  return {
    rows: visibleRows,
    totalAvailable,
    paidCount,
    overdueCount,
    pendingCount,
  };
}
