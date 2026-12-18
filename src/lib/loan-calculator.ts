/**
 * loan-calculator.ts — Single source of truth for loan amortization, installment schedules,
 * and populated member/guarantor helpers. Zero hardcoded fallback financial figures.
 */
import type { LoanAccount, LoanInstallment, PopulatedMemberRef } from '@/types';

export interface ComputedScheduleRow {
  installmentNo: number;
  dueDate: Date;
  principal: number;
  interest: number;
  total: number;
  balance: number;
  paidAmount: number;
  paidDate?: Date;
  status: 'paid' | 'pending' | 'overdue' | 'partial';
}

export interface ComputedLoanScheduleResult {
  principalAmount: number;
  interestRate: number;
  interestType: 'flat' | 'declining';
  installments: number;
  installmentType: 'Daily' | 'Weekly' | 'Monthly';
  installmentAmount: number;
  totalInterest: number;
  totalPayable: number;
  schedule: ComputedScheduleRow[];
}

function getPeriodsPerYear(installmentType: 'Daily' | 'Weekly' | 'Monthly'): number {
  if (installmentType === 'Daily') return 365;
  if (installmentType === 'Weekly') return 52;
  return 12;
}

function addInstallmentOffset(baseDate: Date, index: number, installmentType: 'Daily' | 'Weekly' | 'Monthly'): Date {
  const d = new Date(baseDate);
  if (installmentType === 'Monthly') {
    d.setMonth(d.getMonth() + index);
  } else if (installmentType === 'Weekly') {
    d.setDate(d.getDate() + index * 7);
  } else {
    d.setDate(d.getDate() + index);
  }
  return d;
}

/**
 * Generates an accurate loan schedule purely from actual loan parameters.
 * Returns zeroed schedule if principalAmount <= 0 or installments <= 0.
 */
export function buildLoanSchedule(params: {
  principalAmount: number;
  interestRate: number;
  interestType?: 'flat' | 'declining';
  installments: number;
  installmentType?: 'Daily' | 'Weekly' | 'Monthly';
  startDate?: Date | string;
}): ComputedLoanScheduleResult {
  const P = Math.max(0, Number(params.principalAmount) || 0);
  const annualRate = Math.max(0, Number(params.interestRate) || 0);
  const n = Math.max(0, Math.floor(Number(params.installments) || 0));
  const interestType: 'flat' | 'declining' = params.interestType === 'declining' ? 'declining' : 'flat';
  const installmentType: 'Daily' | 'Weekly' | 'Monthly' =
    params.installmentType === 'Daily' || params.installmentType === 'Weekly'
      ? params.installmentType
      : 'Monthly';

  if (P <= 0 || n <= 0) {
    return {
      principalAmount: 0,
      interestRate: annualRate,
      interestType,
      installments: 0,
      installmentType,
      installmentAmount: 0,
      totalInterest: 0,
      totalPayable: 0,
      schedule: [],
    };
  }

  const baseDate = params.startDate ? new Date(params.startDate) : new Date();
  const periodsPerYear = getPeriodsPerYear(installmentType);
  const schedule: ComputedScheduleRow[] = [];

  if (interestType === 'declining') {
    const r = annualRate / 100 / periodsPerYear;
    const exactEmi = r > 0 ? (P * (r * Math.pow(1 + r, n))) / (Math.pow(1 + r, n) - 1) : P / n;
    let remainingBalance = P;
    let totalInterest = 0;

    for (let i = 1; i <= n; i++) {
      const interestForPeriod = remainingBalance * r;
      const isLast = i === n;
      const principalForPeriod = isLast ? remainingBalance : Math.min(remainingBalance, exactEmi - interestForPeriod);
      const roundedInterest = Math.round(interestForPeriod);
      const roundedPrincipal = Math.round(principalForPeriod);
      const rowTotal = roundedPrincipal + roundedInterest;
      remainingBalance = Math.max(0, remainingBalance - principalForPeriod);
      totalInterest += roundedInterest;

      schedule.push({
        installmentNo: i,
        dueDate: addInstallmentOffset(baseDate, i, installmentType),
        principal: roundedPrincipal,
        interest: roundedInterest,
        total: rowTotal,
        balance: isLast ? 0 : Math.round(remainingBalance),
        paidAmount: 0,
        status: 'pending',
      });
    }

    const totalPayable = P + totalInterest;
    const installmentAmount = Math.round(exactEmi);
    return {
      principalAmount: P,
      interestRate: annualRate,
      interestType,
      installments: n,
      installmentType,
      installmentAmount,
      totalInterest,
      totalPayable,
      schedule,
    };
  }

  // Flat rate: Total Interest = P * (annualRate / 100) * (n / periodsPerYear)
  const totalInterest = Math.round(P * (annualRate / 100) * (n / periodsPerYear));
  const totalPayable = P + totalInterest;
  const basePrincipal = Math.floor(P / n);
  const baseInterest = Math.floor(totalInterest / n);
  let remainingBalance = P;

  for (let i = 1; i <= n; i++) {
    const isLast = i === n;
    const pPart = isLast ? P - basePrincipal * (n - 1) : basePrincipal;
    const iPart = isLast ? totalInterest - baseInterest * (n - 1) : baseInterest;
    remainingBalance = Math.max(0, remainingBalance - pPart);

    schedule.push({
      installmentNo: i,
      dueDate: addInstallmentOffset(baseDate, i, installmentType),
      principal: pPart,
      interest: iPart,
      total: pPart + iPart,
      balance: isLast ? 0 : remainingBalance,
      paidAmount: 0,
      status: 'pending',
    });
  }

  return {
    principalAmount: P,
    interestRate: annualRate,
    interestType,
    installments: n,
    installmentType,
    installmentAmount: Math.ceil(totalPayable / n),
    totalInterest,
    totalPayable,
    schedule,
  };
}

/**
 * Resolves the schedule for an existing LoanAccount strictly from its persisted
 * `schedule` or actual loan attributes without inventing dummy numbers or fake payments.
 */
export function resolveLoanSchedule(loan: LoanAccount | undefined): ComputedLoanScheduleResult {
  if (!loan || !loan.principalAmount || loan.principalAmount <= 0) {
    return {
      principalAmount: 0,
      interestRate: 0,
      interestType: 'flat',
      installments: 0,
      installmentType: 'Monthly',
      installmentAmount: 0,
      totalInterest: 0,
      totalPayable: 0,
      schedule: [],
    };
  }

  const today = new Date();
  const installmentType: 'Daily' | 'Weekly' | 'Monthly' =
    loan.installmentType === 'Daily' || loan.installmentType === 'Weekly' ? loan.installmentType : 'Monthly';
  const interestType: 'flat' | 'declining' = loan.interestType === 'declining' ? 'declining' : 'flat';

  // Derive rate if missing on legacy docs
  let rate = typeof loan.interestRate === 'number' ? loan.interestRate : 0;
  if (rate <= 0 && loan.interestAmount > 0 && loan.principalAmount > 0 && loan.installments > 0) {
    const periodsPerYear = getPeriodsPerYear(installmentType);
    rate = Math.round((loan.interestAmount / loan.principalAmount) * (periodsPerYear / loan.installments) * 100 * 100) / 100;
  }

  if (loan.schedule && loan.schedule.length > 0) {
    let remainingPrincipal = loan.principalAmount;
    const totalPrincipal = loan.principalAmount;
    let computedTotalInterest = 0;

    const schedule: ComputedScheduleRow[] = loan.schedule.map((inst: LoanInstallment, idx: number) => {
      const dueDate = new Date(inst.dueDate);
      const pPart = Number(inst.principal ?? 0);
      const iPart = Number(inst.interest ?? 0);
      const tPart = Number(inst.total ?? inst.amount ?? pPart + iPart);
      const paidAmt = Number(inst.paidAmount ?? (inst.status === 'paid' ? tPart : 0));
      remainingPrincipal = Math.max(0, remainingPrincipal - pPart);
      computedTotalInterest += iPart;

      let status: 'paid' | 'pending' | 'overdue' | 'partial' = 'pending';
      const rawStatus = String(inst.status || '').toLowerCase();
      if (rawStatus === 'paid' || loan.status === 'closed') {
        status = 'paid';
      } else if (rawStatus === 'partial') {
        status = 'partial';
      } else if (rawStatus === 'overdue' || today.getTime() > dueDate.getTime()) {
        status = 'overdue';
      }

      return {
        installmentNo: inst.installmentNo ?? idx + 1,
        dueDate,
        principal: pPart,
        interest: iPart,
        total: tPart,
        balance: idx === loan.schedule!.length - 1 ? 0 : Math.round(remainingPrincipal),
        paidAmount: paidAmt,
        paidDate: inst.paidDate ? new Date(inst.paidDate) : undefined,
        status,
      };
    });

    const totalInterest = loan.interestAmount > 0 ? loan.interestAmount : computedTotalInterest;
    const totalPayable = loan.totalAmount > 0 ? loan.totalAmount : totalPrincipal + totalInterest;

    return {
      principalAmount: totalPrincipal,
      interestRate: rate,
      interestType,
      installments: loan.installments || schedule.length,
      installmentType,
      installmentAmount: loan.installmentAmount || (schedule[0]?.total ?? 0),
      totalInterest,
      totalPayable,
      schedule,
    };
  }

  // Fallback when persisted schedule[] is empty (e.g. seeded legacy loans):
  // Compute schedule strictly from the loan's actual principal, rate, terms, and paidAmount
  const computed = buildLoanSchedule({
    principalAmount: loan.principalAmount,
    interestRate: rate,
    interestType,
    installments: loan.installments || 1,
    installmentType,
    startDate: loan.disbursementDate || loan.applicationDate || new Date(),
  });

  // Apply actual paidAmount sequentially without fabricating random dates
  let remainingPaid = Math.max(0, Number(loan.paidAmount || 0));
  const schedule = computed.schedule.map((row) => {
    let status: 'paid' | 'pending' | 'overdue' | 'partial' = 'pending';
    let paidAmount = 0;

    if (loan.status === 'closed' || remainingPaid >= row.total) {
      status = 'paid';
      paidAmount = row.total;
      remainingPaid = Math.max(0, remainingPaid - row.total);
    } else if (remainingPaid > 0) {
      status = 'partial';
      paidAmount = remainingPaid;
      remainingPaid = 0;
    } else if (
      ['active', 'disbursed', 'overdue'].includes(loan.status) &&
      today.getTime() > row.dueDate.getTime()
    ) {
      status = 'overdue';
    }

    return {
      ...row,
      paidAmount,
      status,
    };
  });

  return {
    ...computed,
    totalInterest: loan.interestAmount > 0 ? loan.interestAmount : computed.totalInterest,
    totalPayable: loan.totalAmount > 0 ? loan.totalAmount : computed.totalPayable,
    installmentAmount: loan.installmentAmount || computed.installmentAmount,
    schedule,
  };
}

/** Extract canonical populated member details whether field is populated object or string ID. */
export function extractMemberInfo(
  memberRef?: string | PopulatedMemberRef | null,
  fallback?: { name?: string; accountNo?: string; phone?: string; nid?: string; photo?: string }
): {
  id: string;
  accountNo: string;
  name: string;
  mobile: string;
  nid: string;
  photo?: string;
  signature?: string;
  address?: string;
  occupation?: string;
  branch?: string;
  totalDeposit?: number;
} {
  if (memberRef && typeof memberRef === 'object' && '_id' in memberRef) {
    return {
      id: String(memberRef._id),
      accountNo: memberRef.accountNo || fallback?.accountNo || '',
      name: memberRef.name || fallback?.name || '',
      mobile: memberRef.mobile || fallback?.phone || '',
      nid: memberRef.nid || fallback?.nid || '',
      photo: memberRef.photo || fallback?.photo,
      signature: memberRef.signature,
      address: memberRef.address,
      occupation: memberRef.occupation,
      branch: memberRef.branch,
      totalDeposit: memberRef.totalDeposit,
    };
  }
  return {
    id: memberRef ? String(memberRef) : '',
    accountNo: fallback?.accountNo || '',
    name: fallback?.name || '',
    mobile: fallback?.phone || '',
    nid: fallback?.nid || '',
    photo: fallback?.photo,
  };
}
