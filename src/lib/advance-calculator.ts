/**
 * advance-calculator.ts — Independent per-account advance period, paid-up date, next-due date,
 * and Loan principal vs interest split computation.
 * Never assumes uniform frequencies, amounts, or start dates across a member's accounts.
 */
import { resolveLoanSchedule } from '@/lib/loan-calculator';
import { resolveSavingsSchedule } from '@/lib/savings-calculator';
import type { DepositAccount, LoanAccount } from '@/types';

export type AdvanceAccountCategory = 'Loan' | 'Savings' | 'DPS';

export interface AdvanceProjectionResult {
  category: AdvanceAccountCategory;
  accountId: string;
  accountNo: string;
  accountTitle: string;
  installmentFrequency: 'Daily' | 'Weekly' | 'Monthly' | 'One-Time';
  installmentAmount: number;
  paymentAmount: number;
  principalPortion?: number;
  interestPortion?: number;
  installmentsCovered: number;
  durationLabel: string;
  advanceStartDate: Date;
  previousPaidUpDate?: Date;
  newPaidUpDate: Date;
  nextDueDate: Date;
  previousBalanceOrDue: number;
  newBalanceOrDue: number;
}

export function classifyDepositCategory(typeName: string): 'DPS' | 'Savings' {
  const lower = String(typeName || '').toLowerCase();
  if (lower.includes('dps') || lower.includes('sdps') || lower.includes('pension') || lower.includes('fdr') || lower.includes('millionaire')) {
    return 'DPS';
  }
  return 'Savings';
}

export function addPeriodStep(baseDate: Date, periods: number, frequency: string): Date {
  const d = new Date(baseDate);
  if (frequency === 'Daily') {
    d.setDate(d.getDate() + periods);
  } else if (frequency === 'Weekly') {
    d.setDate(d.getDate() + periods * 7);
  } else {
    d.setMonth(d.getMonth() + periods);
  }
  return d;
}

function formatDurationLabel(covered: number, frequency: string): string {
  const rounded = Math.round(covered * 100) / 100;
  if (frequency === 'Daily') return `${rounded} Day${rounded === 1 ? '' : 's'}`;
  if (frequency === 'Weekly') return `${rounded} Week${rounded === 1 ? '' : 's'}`;
  if (frequency === 'One-Time') return `${rounded} Deposit Cycle`;
  return `${rounded} Month${rounded === 1 ? '' : 's'}`;
}

/**
 * Computes independent advance projection for a Savings or DPS DepositAccount.
 */
export function computeDepositAdvanceProjection(
  account: DepositAccount,
  paymentAmount: number
): AdvanceProjectionResult {
  const amt = Math.max(0, Number(paymentAmount) || 0);
  const category = classifyDepositCategory(account.type);
  const frequency = (account.installmentFrequency || (account.type.toLowerCase().includes('daily') ? 'Daily' : 'Monthly')) as
    | 'Daily'
    | 'Weekly'
    | 'Monthly'
    | 'One-Time';
  const unitInstallment = Math.max(1, Number(account.amount) || 1);

  const resolved = resolveSavingsSchedule(account, 'all');
  const paidRows = resolved.rows.filter((r) => r.status === 'paid');
  const unpaidRows = resolved.rows.filter((r) => r.status !== 'paid');

  const previousPaidUpDate = account.paidUpToDate
    ? new Date(account.paidUpToDate)
    : paidRows.length > 0
    ? new Date(paidRows[paidRows.length - 1].dueDate)
    : undefined;

  const advanceStartDate = account.nextDueDate
    ? new Date(account.nextDueDate)
    : unpaidRows.length > 0
    ? new Date(unpaidRows[0].dueDate)
    : previousPaidUpDate
    ? addPeriodStep(previousPaidUpDate, 1, frequency)
    : new Date(account.openingDate || new Date());

  const installmentsCovered = Math.round((amt / unitInstallment) * 100) / 100;
  const fullCyclesCovered = Math.floor(amt / unitInstallment);

  // Determine new paid-up date based on actual schedule progression
  let newPaidUpDate = previousPaidUpDate ? new Date(previousPaidUpDate) : new Date(advanceStartDate);
  let nextDueDate = new Date(advanceStartDate);

  if (amt > 0) {
    let remaining = amt;
    let lastPaidPeriodDate: Date | undefined = previousPaidUpDate ? new Date(previousPaidUpDate) : undefined;
    let firstUnsettledDueDate: Date | undefined = undefined;

    for (const row of unpaidRows) {
      const needed = Math.max(0, (row.amount || unitInstallment) - (row.paidAmount || 0));
      if (remaining >= needed && needed > 0) {
        remaining -= needed;
        lastPaidPeriodDate = new Date(row.dueDate);
      } else {
        if (!firstUnsettledDueDate) {
          firstUnsettledDueDate = new Date(row.dueDate);
        }
        remaining = 0;
        break;
      }
    }

    // If payment covers beyond the materialized schedule horizon, extend cleanly by full frequency cycles
    if (remaining >= unitInstallment && frequency !== 'One-Time') {
      const extraFull = Math.floor(remaining / unitInstallment);
      const baseCursor = lastPaidPeriodDate || advanceStartDate;
      lastPaidPeriodDate = addPeriodStep(baseCursor, extraFull, frequency);
      firstUnsettledDueDate = addPeriodStep(lastPaidPeriodDate, 1, frequency);
    }

    if (lastPaidPeriodDate) {
      newPaidUpDate = lastPaidPeriodDate;
      nextDueDate = firstUnsettledDueDate || addPeriodStep(lastPaidPeriodDate, 1, frequency);
    } else if (fullCyclesCovered === 0) {
      // Partial toward current due installment: paidUpDate stays at previous or start
      newPaidUpDate = previousPaidUpDate ? new Date(previousPaidUpDate) : new Date(advanceStartDate);
      nextDueDate = new Date(advanceStartDate);
    }
  }

  const prevBal = Number(account.balance) || 0;
  return {
    category,
    accountId: String(account._id || account.id),
    accountNo: account.accountNo,
    accountTitle: account.type,
    installmentFrequency: frequency,
    installmentAmount: unitInstallment,
    paymentAmount: amt,
    installmentsCovered,
    durationLabel: formatDurationLabel(installmentsCovered, frequency),
    advanceStartDate,
    previousPaidUpDate,
    newPaidUpDate,
    nextDueDate,
    previousBalanceOrDue: prevBal,
    newBalanceOrDue: prevBal + amt,
  };
}

/**
 * Computes independent advance projection for a LoanAccount while strictly
 * preserving Principal vs Interest separation across covered schedule installments.
 */
export function computeLoanAdvanceProjection(
  loan: LoanAccount,
  paymentAmount: number
): AdvanceProjectionResult {
  const prevDue = Math.max(0, Number(loan.dueAmount) || 0);
  const amt = Math.min(prevDue, Math.max(0, Number(paymentAmount) || 0));
  const frequency = (loan.installmentType || 'Monthly') as 'Daily' | 'Weekly' | 'Monthly';

  const resolved = resolveLoanSchedule(loan);
  const unitInstallment = Math.max(1, Number(loan.installmentAmount) || resolved.installmentAmount || 1);

  const paidRows = resolved.schedule.filter((r) => r.status === 'paid');
  const unpaidRows = resolved.schedule.filter((r) => r.status !== 'paid');

  const previousPaidUpDate = loan.paidUpToDate
    ? new Date(loan.paidUpToDate)
    : paidRows.length > 0
    ? new Date(paidRows[paidRows.length - 1].dueDate)
    : undefined;

  const advanceStartDate = loan.nextDueDate
    ? new Date(loan.nextDueDate)
    : unpaidRows.length > 0
    ? new Date(unpaidRows[0].dueDate)
    : previousPaidUpDate
    ? addPeriodStep(previousPaidUpDate, 1, frequency)
    : new Date(loan.disbursementDate || loan.applicationDate || new Date());

  let principalPortion = 0;
  let interestPortion = 0;
  let toAllocate = amt;
  let lastCoveredDate: Date | undefined = previousPaidUpDate ? new Date(previousPaidUpDate) : undefined;
  let nextPendingDate: Date | undefined = undefined;

  for (const row of unpaidRows) {
    if (toAllocate <= 0) {
      if (!nextPendingDate) nextPendingDate = new Date(row.dueDate);
      continue;
    }

    const rowTotal = Math.max(1, Number(row.total) || unitInstallment);
    const alreadyPaid = Math.max(0, Number(row.paidAmount) || 0);
    const rowRemaining = Math.max(0, rowTotal - alreadyPaid);
    if (rowRemaining <= 0) continue;

    // Exact Principal vs Interest composition of this installment row
    const rowInterestShare = row.interest / rowTotal;
    const remInterestFull = Math.round(rowRemaining * rowInterestShare);
    const remPrincipalFull = rowRemaining - remInterestFull;

    if (toAllocate >= rowRemaining) {
      principalPortion += remPrincipalFull;
      interestPortion += remInterestFull;
      toAllocate -= rowRemaining;
      lastCoveredDate = new Date(row.dueDate);
    } else {
      const partInterest = Math.round(toAllocate * rowInterestShare);
      const partPrincipal = toAllocate - partInterest;
      principalPortion += partPrincipal;
      interestPortion += partInterest;
      toAllocate = 0;
      if (!nextPendingDate) nextPendingDate = new Date(row.dueDate);
    }
  }

  // Edge case: any tiny rounding remainder allocated strictly to principal
  if (toAllocate > 0) {
    principalPortion += toAllocate;
  }

  // Reconcile exact sum
  principalPortion = Math.max(0, amt - interestPortion);

  const installmentsCovered = Math.round((amt / unitInstallment) * 100) / 100;
  const newDue = Math.max(0, prevDue - amt);
  const newPaidUpDate = lastCoveredDate || (previousPaidUpDate ? new Date(previousPaidUpDate) : new Date(advanceStartDate));
  const nextDueDate =
    newDue <= 0
      ? newPaidUpDate
      : nextPendingDate || addPeriodStep(newPaidUpDate, 1, frequency);

  return {
    category: 'Loan',
    accountId: String(loan._id || loan.id),
    accountNo: loan.loanNo,
    accountTitle: loan.productName,
    installmentFrequency: frequency,
    installmentAmount: unitInstallment,
    paymentAmount: amt,
    principalPortion,
    interestPortion,
    installmentsCovered,
    durationLabel: formatDurationLabel(installmentsCovered, frequency),
    advanceStartDate,
    previousPaidUpDate,
    newPaidUpDate,
    nextDueDate,
    previousBalanceOrDue: prevDue,
    newBalanceOrDue: newDue,
  };
}
