import mongoose, { Schema, Document, Model } from 'mongoose';
import { attachEsSyncHooks } from '@/lib/es-hooks';

export type PaymentMethodType =
  | 'Cash'
  | 'bKash'
  | 'Nagad'
  | 'Rocket'
  | 'Bank Transfer'
  | 'Card/POS'
  | 'Other Digital Payment';

export interface ICollection extends Document {
  date: Date;
  memberId: mongoose.Types.ObjectId;
  memberName: string;
  memberAccountNo?: string;
  accountNo: string; // Saving / Loan account number (or legacy member accountNo)
  accountType?: string;
  branch: string;
  type: 'savings' | 'loan_installment' | 'advance' | 'withdrawal';
  accountId?: mongoose.Types.ObjectId;
  amount: number;
  principalAmount?: number;
  interestAmount?: number;
  batchTotalAmount?: number;
  receiptNo?: string;
  paymentMethod?: PaymentMethodType | string;
  paymentReference?: string;
  idempotencyKey?: string;
  collectedBy: string;
  collectedById?: string;
  notes?: string;
  reference?: string;
  createdAt: Date;
  updatedAt: Date;
}

const CollectionSchema = new Schema<ICollection>(
  {
    date: { type: Date, default: Date.now },
    memberId: { type: Schema.Types.ObjectId, ref: 'Member', required: true },
    memberName: { type: String, required: true },
    memberAccountNo: String,
    accountNo: { type: String, required: true },
    accountType: String,
    branch: { type: String, required: true },
    type: {
      type: String,
      enum: ['savings', 'loan_installment', 'advance', 'withdrawal'],
      required: true,
    },
    accountId: { type: Schema.Types.ObjectId },
    amount: { type: Number, required: true },
    principalAmount: Number,
    interestAmount: Number,
    batchTotalAmount: Number,
    receiptNo: { type: String, index: true },
    paymentMethod: { type: String, default: 'Cash' },
    paymentReference: String,
    idempotencyKey: { type: String },
    collectedBy: { type: String, required: true },
    collectedById: String,
    notes: String,
    reference: String,
  },
  { timestamps: true }
);

CollectionSchema.index({ date: -1 });
CollectionSchema.index({ memberId: 1, date: -1 });
CollectionSchema.index({ memberId: 1, type: 1, createdAt: -1 });
CollectionSchema.index(
  { idempotencyKey: 1, accountId: 1 },
  { unique: true, sparse: true }
);
attachEsSyncHooks(CollectionSchema, 'collections');

const Collection: Model<ICollection> =
  mongoose.models.Collection ||
  mongoose.model<ICollection>('Collection', CollectionSchema);

export default Collection;
