import mongoose, { Schema, Document, Model } from 'mongoose';
import { attachEsSyncHooks } from '@/lib/es-hooks';

export interface ITransaction {
  date: Date;
  type: 'deposit' | 'withdrawal' | 'interest';
  amount: number;
  balance: number;
  reference?: string;
  collectedBy?: string;
  paymentMethod?: string;
  notes?: string;
}

export interface ISavingsNominee {
  name: string;
  relationship: string;
  dateOfBirth?: Date;
  mobile?: string;
  nid?: string;
  birthId?: string;
  address?: string;
  photo?: string;
  signature?: string;
}

export interface ISavingsScheduleRow {
  installmentNo: number;
  dueDate: Date;
  amount: number;
  paidAmount: number;
  paidDate?: Date;
  status: 'pending' | 'paid' | 'overdue' | 'partial';
  receiptNo?: string;
}

export interface IDepositAccount extends Document {
  accountNo: string;
  memberId: mongoose.Types.ObjectId;
  memberName: string;
  productId?: mongoose.Types.ObjectId;
  type: string;
  currency: 'BDT';
  amount: number; // per installment or regular deposit amount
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
  openingDate: Date;
  maturityDate?: Date;
  paidUpToDate?: Date;
  nextDueDate?: Date;
  status: 'active' | 'matured' | 'closed';
  balance: number;
  transactions: ITransaction[];
  nominee?: ISavingsNominee;
  schedule?: ISavingsScheduleRow[];
  branch: string;
  category?: string;
  percentage?: number;
  priority?: 'High' | 'Medium' | 'Low' | 'Normal';
  createdBy?: string;
  createdById?: string;
  createdAt: Date;
  updatedAt: Date;
}

const TransactionSchema = new Schema<ITransaction>({
  date: { type: Date, default: Date.now },
  type: { type: String, enum: ['deposit', 'withdrawal', 'interest'], required: true },
  amount: { type: Number, required: true },
  balance: { type: Number, required: true },
  reference: String,
  collectedBy: String,
  paymentMethod: String,
  notes: String,
});

const SavingsNomineeSchema = new Schema<ISavingsNominee>(
  {
    name: { type: String, required: true },
    relationship: { type: String, required: true },
    dateOfBirth: Date,
    mobile: String,
    nid: String,
    birthId: String,
    address: String,
    photo: String,
    signature: String,
  },
  { _id: false }
);

const SavingsScheduleRowSchema = new Schema<ISavingsScheduleRow>(
  {
    installmentNo: { type: Number, required: true },
    dueDate: { type: Date, required: true },
    amount: { type: Number, required: true },
    paidAmount: { type: Number, default: 0 },
    paidDate: Date,
    status: {
      type: String,
      enum: ['pending', 'paid', 'overdue', 'partial'],
      default: 'pending',
    },
    receiptNo: String,
  },
  { _id: false }
);

const DepositAccountSchema = new Schema<IDepositAccount>(
  {
    accountNo: { type: String, required: true, unique: true },
    memberId: { type: Schema.Types.ObjectId, ref: 'Member', required: true },
    memberName: { type: String, required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'SavingsProduct' },
    type: { type: String, required: true },
    currency: { type: String, enum: ['BDT'], default: 'BDT' },
    amount: { type: Number, required: true, min: 0 },
    interestRate: { type: Number, required: true, default: 0, min: 0 },
    interestCalculationMethod: { type: String, default: 'Monthly Minimum Balance' },
    interestPostingFrequency: { type: String, default: 'Annually' },
    interestPostingDate: String,
    minOpeningBalance: { type: Number, default: 0 },
    minRequiredBalance: { type: Number, default: 0 },
    maxBalance: Number,
    withdrawalRules: String,
    purpose: String,
    installmentFrequency: {
      type: String,
      enum: ['Daily', 'Weekly', 'Monthly', 'One-Time'],
      default: 'Monthly',
    },
    termMonths: Number,
    openingDate: { type: Date, default: Date.now },
    maturityDate: Date,
    paidUpToDate: Date,
    nextDueDate: Date,
    status: { type: String, enum: ['active', 'matured', 'closed'], default: 'active' },
    balance: { type: Number, default: 0 },
    transactions: [TransactionSchema],
    nominee: SavingsNomineeSchema,
    schedule: [SavingsScheduleRowSchema],
    branch: { type: String, required: true },
    category: { type: String, default: 'General' },
    percentage: { type: Number, default: 0 },
    priority: { type: String, enum: ['High', 'Medium', 'Low', 'Normal'], default: 'Normal' },
    createdBy: String,
    createdById: String,
  },
  { timestamps: true }
);

DepositAccountSchema.index({ memberId: 1, type: 1, status: 1 });
attachEsSyncHooks(DepositAccountSchema, 'deposit_accounts');

const DepositAccount: Model<IDepositAccount> =
  mongoose.models.DepositAccount ||
  mongoose.model<IDepositAccount>('DepositAccount', DepositAccountSchema);

export default DepositAccount;
