import mongoose, { Schema, Document, Model } from 'mongoose';
import { attachEsSyncHooks } from '@/lib/es-hooks';

export interface IWithdrawalRequest extends Document {
  requestNo: string;
  memberId: mongoose.Types.ObjectId;
  memberName: string;
  memberAccountNo: string;
  accountId: mongoose.Types.ObjectId;
  accountNo: string;
  schemeType: string;
  amount: number;
  availableBalance: number;
  minRequiredBalance: number;
  remainingBalance: number;
  paymentMethod: string;
  paymentReference?: string;
  reason: string;
  appliedBy: string;
  appliedById?: string;
  idempotencyKey?: string;
  date: Date;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';
  approvedBy?: string;
  approvedById?: string;
  approvalDate?: Date;
  rejectionReason?: string;
  cancelledBy?: string;
  cancelledAt?: Date;
  branch: string;
  createdAt: Date;
  updatedAt: Date;
}

const WithdrawalRequestSchema = new Schema<IWithdrawalRequest>(
  {
    requestNo: { type: String, required: true, unique: true },
    memberId: { type: Schema.Types.ObjectId, ref: 'Member', required: true },
    memberName: { type: String, required: true },
    memberAccountNo: { type: String, required: true },
    accountId: { type: Schema.Types.ObjectId, ref: 'DepositAccount', required: true },
    accountNo: { type: String, required: true },
    schemeType: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    availableBalance: { type: Number, required: true },
    minRequiredBalance: { type: Number, default: 0 },
    remainingBalance: { type: Number, default: 0 },
    paymentMethod: { type: String, default: 'Cash' },
    paymentReference: String,
    reason: { type: String, default: 'Personal withdrawal' },
    appliedBy: { type: String, default: 'Teller' },
    appliedById: String,
    idempotencyKey: { type: String, unique: true, sparse: true },
    date: { type: Date, default: Date.now },
    status: {
      type: String,
      enum: ['Pending', 'Approved', 'Rejected', 'Cancelled'],
      default: 'Pending',
    },
    approvedBy: String,
    approvedById: String,
    approvalDate: Date,
    rejectionReason: String,
    cancelledBy: String,
    cancelledAt: Date,
    branch: { type: String, default: 'Main Branch' },
  },
  { timestamps: true }
);

WithdrawalRequestSchema.index({ accountId: 1, status: 1 });
WithdrawalRequestSchema.index({ memberId: 1, createdAt: -1 });
attachEsSyncHooks(WithdrawalRequestSchema, 'withdrawal_requests');

const WithdrawalRequest: Model<IWithdrawalRequest> =
  mongoose.models.WithdrawalRequest ||
  mongoose.model<IWithdrawalRequest>('WithdrawalRequest', WithdrawalRequestSchema);

export default WithdrawalRequest;
