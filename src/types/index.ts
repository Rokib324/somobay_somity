export interface Nominee {
  name: string;
  relation: string;
  nid?: string;
  phone?: string;
  percentage: number;
  picture?: string;
  photo?: string;
  signature?: string;
  dateOfBirth?: string;
  address?: string;
  occupation?: string;
  fatherOrHusbandName?: string;
}

export interface Guarantor {
  memberId?: string;
  accountNo?: string;
  name: string;
  relation?: string;
  nid?: string;
  phone?: string;
  address?: string;
  occupation?: string;
  photo?: string;
  signature?: string;
  status?: string;
}

export interface MemberAuditChange {
  field: string;
  label: string;
  oldValue?: string;
  newValue?: string;
}

export interface MemberAuditEntry {
  editedAt: string;
  editedBy: string;
  editedByRole?: string;
  editedById?: string;
  summary: string;
  changes: MemberAuditChange[];
}

export interface Member {
  id: string;
  _id?: string;
  accountNo: string;
  name: string;
  fatherName: string;
  motherName: string;
  spouseName?: string;
  gender?: 'Male' | 'Female' | 'Other' | string;
  maritalStatus?: 'Single' | 'Married' | 'Widowed' | 'Divorced' | string;
  dateOfBirth?: string;
  mobile: string;
  phone?: string;
  email?: string;
  occupation?: string;
  nid: string;
  birthId?: string;
  category: string;
  branch: string;
  joinDate: string;
  status: 'active' | 'inactive' | 'pending';
  totalDeposit: number;
  totalLoan: number;
  photo?: string;
  photoUrl?: string;
  signature?: string;
  address?: string;
  presentAddress?: string;
  permanentAddress?: string;
  nominee?: Nominee;
  guarantor?: Guarantor;
  auditHistory?: MemberAuditEntry[];
}

export interface SavingsProduct {
  _id?: string;
  id?: string;
  code: string;
  name: string;
  currency: 'BDT';
  interestRate: number;
  interestCalculationMethod:
    | 'Daily Balance'
    | 'Monthly Minimum Balance'
    | 'Average Daily Balance'
    | 'Fixed Maturity';
  interestPostingFrequency:
    | 'Monthly'
    | 'Quarterly'
    | 'Half-Yearly'
    | 'Annually'
    | 'On Maturity';
  interestPostingDate: string;
  minOpeningBalance: number;
  minRequiredBalance: number;
  maxBalance?: number;
  withdrawalRules: string;
  defaultInstallmentFrequency: 'Daily' | 'Weekly' | 'Monthly' | 'One-Time';
  defaultTermMonths?: number;
  maturityLabel: string;
  targetMembers: string;
  allowDuplicatePerMember: boolean;
  requiresShareAccount: boolean;
  description?: string;
  status: 'active' | 'inactive';
}

export interface SavingsNominee {
  name: string;
  relationship: string;
  dateOfBirth?: string;
  mobile?: string;
  nid?: string;
  birthId?: string;
  address?: string;
  photo?: string;
  signature?: string;
}

export interface SavingsScheduleRow {
  installmentNo: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
  paidDate?: string;
  status: 'pending' | 'paid' | 'overdue' | 'partial';
  receiptNo?: string;
}

export interface SavingsTransaction {
  _id?: string;
  date: string;
  type: 'deposit' | 'withdrawal' | 'interest';
  amount: number;
  balance: number;
  reference?: string;
  collectedBy?: string;
  paymentMethod?: string;
  notes?: string;
}

export interface DepositAccount {
  id: string;
  _id?: string;
  accountNo: string;
  memberName: string;
  memberId: string | PopulatedMemberRef;
  productId?: string | SavingsProduct;
  type: string;
  currency?: 'BDT';
  amount: number;
  interestRate: number;
  interestCalculationMethod?: string;
  interestPostingFrequency?: string;
  interestPostingDate?: string;
  minOpeningBalance?: number;
  minRequiredBalance?: number;
  maxBalance?: number;
  withdrawalRules?: string;
  purpose?: string;
  installmentFrequency?: 'Daily' | 'Weekly' | 'Monthly' | 'One-Time';
  termMonths?: number;
  openingDate: string;
  maturityDate?: string;
  paidUpToDate?: string;
  nextDueDate?: string;
  status: 'active' | 'matured' | 'closed';
  balance: number;
  transactions?: SavingsTransaction[];
  nominee?: SavingsNominee;
  schedule?: SavingsScheduleRow[];
  branch?: string;
  category?: string;
  percentage?: number;
  priority?: 'High' | 'Medium' | 'Low' | 'Normal';
  createdBy?: string;
}

export interface GuarantorHistoryEntry {
  guarantorMemberId?: string;
  guarantorAccountNo?: string;
  guarantorName: string;
  guarantorRelation?: string;
  status: 'active' | 'changed' | 'terminated';
  assignedAt: string;
  endedAt?: string;
  changedBy?: string;
  reason?: string;
}

export interface PopulatedMemberRef {
  _id: string;
  accountNo: string;
  name: string;
  mobile?: string;
  nid?: string;
  address?: string;
  occupation?: string;
  photo?: string;
  signature?: string;
  branch?: string;
  status?: string;
  totalDeposit?: number;
}

export interface LoanAccount {
  id: string;
  _id?: string;
  loanNo: string;
  memberName: string;
  memberId: string | PopulatedMemberRef;
  productId?: string;
  productName: string;
  principalAmount: number;
  interestRate?: number;
  interestType?: 'flat' | 'declining';
  interestAmount: number;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  installments: number;
  installmentAmount?: number;
  installmentType: 'Daily' | 'Weekly' | 'Monthly';
  disbursementDate: string;
  applicationDate?: string;
  paidUpToDate?: string;
  nextDueDate?: string;
  approvedBy?: string;
  disbursedBy?: string;
  status: 'active' | 'pending_approval' | 'approved' | 'disbursed' | 'closed' | 'rejected' | 'overdue' | string;
  branch?: string;
  purpose?: string;
  guarantorMemberId?: string | PopulatedMemberRef;
  guarantorAccountNo?: string;
  guarantorName?: string;
  guarantorNid?: string;
  guarantorPhone?: string;
  guarantorRelation?: string;
  guarantorPhoto?: string;
  guarantorSignature?: string;
  guarantorStatus?: 'active' | 'terminated';
  guarantorHistory?: GuarantorHistoryEntry[];
  schedule?: LoanInstallment[];
}

export interface LoanInstallment {
  _id?: string;
  installmentNo?: number;
  dueDate: string;
  principal?: number;
  interest?: number;
  total?: number;
  amount?: number;
  paidAmount?: number;
  paidDate?: string;
  status: 'pending' | 'paid' | 'overdue' | 'partial' | string;
}

export interface AccountHead {
  id: string;
  code: string;
  name: string;
  group: 'Asset' | 'Liability' | 'Equity' | 'Income' | 'Expense';
  type: string;
  parentCode?: string;
  balance: number;
  status: 'active' | 'inactive';
}

export interface Employee {
  id: string;
  empId: string;
  name: string;
  designation: string;
  department: string;
  phone: string;
  email: string;
  joinDate: string;
  salary: number;
  status: 'active' | 'on_leave' | 'terminated';
}

export interface AttendanceRecord {
  id: string;
  empId: string;
  empName: string;
  date: string;
  checkIn: string;
  checkOut: string;
  status: 'Present' | 'Late' | 'Absent' | 'Leave';
  notes?: string;
}

export interface SMSHistory {
  id: string;
  recipient: string;
  phone: string;
  message: string;
  sentAt: string;
  status: 'Delivered' | 'Failed' | 'Pending';
  type: 'Transaction' | 'Notification' | 'Bulk';
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  manager: string;
  phone: string;
  address: string;
  status: 'active' | 'inactive';
  totalMembers: number;
}

export interface UserRole {
  id: string;
  name: string;
  email: string;
  employeeId?: string;
  role: 'Super Admin' | 'Branch Manager' | 'Operations In-Charge' | 'Teller' | 'Back-Office';
  branch: string;
  status: 'Active' | 'Inactive' | 'Locked';
  transactionLimit: number;
  lastLogin: string;
  mustChangePassword: boolean;
}
