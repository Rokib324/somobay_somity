import mongoose, { Schema, Document, Model } from 'mongoose';

export interface IBankAccount extends Document {
  accountCode: string; // GL code e.g. 1102
  bankName: string;
  branchName: string;
  accountName: string;
  accountNumber: string;
  routingNo?: string;
  branch: string; // cooperative branch
  openingBalance: number;
  currentBalance: number;
  statementBalance: number;
  lastReconciledAt?: Date;
  status: 'active' | 'inactive';
  createdAt: Date;
  updatedAt: Date;
}

export interface IBankTransaction extends Document {
  bankAccountId: mongoose.Types.ObjectId;
  bankAccountNumber: string;
  date: Date;
  type: 'deposit' | 'withdrawal' | 'transfer_in' | 'transfer_out';
  amount: number;
  balanceAfter: number;
  counterAccountCode?: string;
  voucherNo?: string;
  referenceNo?: string;
  statementRef?: string;
  reconciled: boolean;
  reconciledAt?: Date;
  reconciledBy?: string;
  description: string;
  branch: string;
  createdBy: string;
  createdAt: Date;
}

const BankAccountSchema = new Schema<IBankAccount>(
  {
    accountCode: { type: String, required: true },
    bankName: { type: String, required: true },
    branchName: { type: String, required: true },
    accountName: { type: String, required: true },
    accountNumber: { type: String, required: true, unique: true },
    routingNo: String,
    branch: { type: String, default: 'Head Office (Dhaka)' },
    openingBalance: { type: Number, default: 0 },
    currentBalance: { type: Number, default: 0 },
    statementBalance: { type: Number, default: 0 },
    lastReconciledAt: Date,
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
  },
  { timestamps: true }
);

const BankTransactionSchema = new Schema<IBankTransaction>(
  {
    bankAccountId: { type: Schema.Types.ObjectId, ref: 'BankAccount', required: true },
    bankAccountNumber: { type: String, required: true },
    date: { type: Date, default: Date.now },
    type: {
      type: String,
      enum: ['deposit', 'withdrawal', 'transfer_in', 'transfer_out'],
      required: true,
    },
    amount: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    counterAccountCode: String,
    voucherNo: String,
    referenceNo: String,
    statementRef: String,
    reconciled: { type: Boolean, default: false },
    reconciledAt: Date,
    reconciledBy: String,
    description: { type: String, required: true },
    branch: { type: String, default: 'Head Office (Dhaka)' },
    createdBy: { type: String, required: true },
  },
  { timestamps: true }
);

BankTransactionSchema.index({ bankAccountId: 1, date: -1 });

export const BankAccount: Model<IBankAccount> =
  mongoose.models.BankAccount ||
  mongoose.model<IBankAccount>('BankAccount', BankAccountSchema);

export const BankTransaction: Model<IBankTransaction> =
  mongoose.models.BankTransaction ||
  mongoose.model<IBankTransaction>('BankTransaction', BankTransactionSchema);
