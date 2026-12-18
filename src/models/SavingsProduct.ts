import mongoose, { Schema, Document, Model } from 'mongoose';

export interface ISavingsProduct extends Document {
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
  createdAt: Date;
  updatedAt: Date;
}

const SavingsProductSchema = new Schema<ISavingsProduct>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, unique: true, trim: true },
    currency: { type: String, enum: ['BDT'], default: 'BDT' },
    interestRate: { type: Number, required: true, min: 0 },
    interestCalculationMethod: {
      type: String,
      enum: ['Daily Balance', 'Monthly Minimum Balance', 'Average Daily Balance', 'Fixed Maturity'],
      default: 'Monthly Minimum Balance',
    },
    interestPostingFrequency: {
      type: String,
      enum: ['Monthly', 'Quarterly', 'Half-Yearly', 'Annually', 'On Maturity'],
      default: 'Annually',
    },
    interestPostingDate: { type: String, default: '30 June' },
    minOpeningBalance: { type: Number, required: true, min: 0, default: 500 },
    minRequiredBalance: { type: Number, required: true, min: 0, default: 500 },
    maxBalance: { type: Number, min: 0 },
    withdrawalRules: { type: String, default: 'Anytime (maintaining minimum required balance)' },
    defaultInstallmentFrequency: {
      type: String,
      enum: ['Daily', 'Weekly', 'Monthly', 'One-Time'],
      default: 'Monthly',
    },
    defaultTermMonths: { type: Number, min: 0 },
    maturityLabel: { type: String, default: 'No Maturity' },
    targetMembers: { type: String, default: 'All Members' },
    allowDuplicatePerMember: { type: Boolean, default: true },
    requiresShareAccount: { type: Boolean, default: false },
    description: { type: String, default: '' },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
  },
  { timestamps: true }
);

const SavingsProduct: Model<ISavingsProduct> =
  mongoose.models.SavingsProduct ||
  mongoose.model<ISavingsProduct>('SavingsProduct', SavingsProductSchema);

export default SavingsProduct;
