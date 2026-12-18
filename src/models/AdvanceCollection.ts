import mongoose, { Schema, Document, Model } from 'mongoose';
import { attachEsSyncHooks } from '@/lib/es-hooks';

export interface IAdvanceCollectionItem {
  category: 'Loan' | 'Savings' | 'DPS';
  accountId: mongoose.Types.ObjectId;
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

export interface IAdvanceCollection extends Document {
  receiptNo: string;
  idempotencyKey?: string;
  memberId: mongoose.Types.ObjectId;
  memberName: string;
  memberAccountNo: string;
  memberMobile?: string;
  branch: string;
  collectionDate: Date;
  collectorName: string;
  collectorId?: string;
  paymentMethod: string;
  paymentReference?: string;
  accountsCount: number;
  totalAmount: number;
  loanTotalAmount: number;
  savingsTotalAmount: number;
  dpsTotalAmount: number;
  items: IAdvanceCollectionItem[];
  notes?: string;
  smsDelivered?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const AdvanceCollectionItemSchema = new Schema<IAdvanceCollectionItem>(
  {
    category: { type: String, enum: ['Loan', 'Savings', 'DPS'], required: true },
    accountId: { type: Schema.Types.ObjectId, required: true },
    accountNo: { type: String, required: true },
    accountTitle: { type: String, required: true },
    installmentFrequency: {
      type: String,
      enum: ['Daily', 'Weekly', 'Monthly', 'One-Time'],
      required: true,
    },
    installmentAmount: { type: Number, required: true },
    paymentAmount: { type: Number, required: true },
    principalPortion: Number,
    interestPortion: Number,
    installmentsCovered: { type: Number, required: true },
    durationLabel: { type: String, required: true },
    advanceStartDate: { type: Date, required: true },
    previousPaidUpDate: Date,
    newPaidUpDate: { type: Date, required: true },
    nextDueDate: { type: Date, required: true },
    previousBalanceOrDue: { type: Number, required: true },
    newBalanceOrDue: { type: Number, required: true },
  },
  { _id: false }
);

const AdvanceCollectionSchema = new Schema<IAdvanceCollection>(
  {
    receiptNo: { type: String, required: true, unique: true },
    idempotencyKey: { type: String, unique: true, sparse: true },
    memberId: { type: Schema.Types.ObjectId, ref: 'Member', required: true },
    memberName: { type: String, required: true },
    memberAccountNo: { type: String, required: true },
    memberMobile: String,
    branch: { type: String, required: true },
    collectionDate: { type: Date, default: Date.now },
    collectorName: { type: String, required: true },
    collectorId: String,
    paymentMethod: { type: String, default: 'Cash' },
    paymentReference: String,
    accountsCount: { type: Number, required: true },
    totalAmount: { type: Number, required: true },
    loanTotalAmount: { type: Number, default: 0 },
    savingsTotalAmount: { type: Number, default: 0 },
    dpsTotalAmount: { type: Number, default: 0 },
    items: [AdvanceCollectionItemSchema],
    notes: String,
    smsDelivered: { type: Boolean, default: false },
  },
  { timestamps: true }
);

AdvanceCollectionSchema.index({ memberId: 1, collectionDate: -1 });
attachEsSyncHooks(AdvanceCollectionSchema, 'advance_collections');

const AdvanceCollection: Model<IAdvanceCollection> =
  mongoose.models.AdvanceCollection ||
  mongoose.model<IAdvanceCollection>('AdvanceCollection', AdvanceCollectionSchema);

export default AdvanceCollection;
