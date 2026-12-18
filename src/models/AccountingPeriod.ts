import mongoose, { Schema, Document, Model } from 'mongoose';

export interface IAccountingPeriod extends Document {
  periodKey: string; // YYYY-MM
  month: number;
  year: number;
  status: 'open' | 'closed' | 'locked';
  totalIncomeSnapshot?: number;
  totalExpenseSnapshot?: number;
  netSurplusSnapshot?: number;
  closedBy?: string;
  closedById?: string;
  closedAt?: Date;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const AccountingPeriodSchema = new Schema<IAccountingPeriod>(
  {
    periodKey: { type: String, required: true, unique: true },
    month: { type: Number, required: true, min: 1, max: 12 },
    year: { type: Number, required: true },
    status: { type: String, enum: ['open', 'closed', 'locked'], default: 'open' },
    totalIncomeSnapshot: Number,
    totalExpenseSnapshot: Number,
    netSurplusSnapshot: Number,
    closedBy: String,
    closedById: String,
    closedAt: Date,
    notes: String,
  },
  { timestamps: true }
);

const AccountingPeriod: Model<IAccountingPeriod> =
  mongoose.models.AccountingPeriod ||
  mongoose.model<IAccountingPeriod>('AccountingPeriod', AccountingPeriodSchema);

export default AccountingPeriod;
