import mongoose, { Schema, Document, Model } from 'mongoose';
import { attachEsSyncHooks } from '@/lib/es-hooks';

export interface IVoucherEntry {
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  narration?: string;
}

export interface IVoucher extends Document {
  voucherNo: string;
  date: Date;
  periodKey: string; // YYYY-MM
  type: 'payment' | 'receipt' | 'journal' | 'contra';
  entries: IVoucherEntry[];
  totalDebit: number;
  totalCredit: number;
  narration: string;
  preparedBy: string;
  makerId?: string;
  approvedBy?: string;
  approvedById?: string;
  approvedAt?: Date;
  rejectionReason?: string;
  isReversal?: boolean;
  reversedVoucherId?: mongoose.Types.ObjectId;
  reversedVoucherNo?: string;
  reversalVoucherId?: mongoose.Types.ObjectId;
  reversalVoucherNo?: string;
  sourceModule?: string;
  sourceRef?: string;
  memberId?: mongoose.Types.ObjectId;
  paymentMethod?: string;
  paymentReference?: string;
  idempotencyKey?: string;
  branch: string;
  status: 'draft' | 'pending_approval' | 'posted' | 'rejected' | 'reversed' | 'cancelled';
  createdAt: Date;
  updatedAt: Date;
}

const VoucherEntrySchema = new Schema<IVoucherEntry>({
  accountCode: { type: String, required: true },
  accountName: { type: String, required: true },
  debit: { type: Number, default: 0, min: 0 },
  credit: { type: Number, default: 0, min: 0 },
  narration: String,
});

const VoucherSchema = new Schema<IVoucher>(
  {
    voucherNo: { type: String, required: true, unique: true },
    date: { type: Date, default: Date.now },
    periodKey: { type: String, index: true },
    type: {
      type: String,
      enum: ['payment', 'receipt', 'journal', 'contra'],
      required: true,
    },
    entries: [VoucherEntrySchema],
    totalDebit: { type: Number, required: true },
    totalCredit: { type: Number, required: true },
    narration: { type: String, required: true },
    preparedBy: { type: String, required: true },
    makerId: String,
    approvedBy: String,
    approvedById: String,
    approvedAt: Date,
    rejectionReason: String,
    isReversal: { type: Boolean, default: false },
    reversedVoucherId: { type: Schema.Types.ObjectId, ref: 'Voucher' },
    reversedVoucherNo: String,
    reversalVoucherId: { type: Schema.Types.ObjectId, ref: 'Voucher' },
    reversalVoucherNo: String,
    sourceModule: { type: String, default: 'manual' },
    sourceRef: String,
    memberId: { type: Schema.Types.ObjectId, ref: 'Member' },
    paymentMethod: String,
    paymentReference: String,
    idempotencyKey: { type: String, unique: true, sparse: true },
    branch: { type: String, required: true },
    status: {
      type: String,
      enum: ['draft', 'pending_approval', 'posted', 'rejected', 'reversed', 'cancelled'],
      default: 'posted',
    },
  },
  { timestamps: true }
);

VoucherSchema.index({ date: -1, branch: 1, status: 1 });
VoucherSchema.index({ 'entries.accountCode': 1, date: -1 });
attachEsSyncHooks(VoucherSchema, 'vouchers');

delete (mongoose.models as Record<string, unknown>).Voucher;
const Voucher: Model<IVoucher> =
  mongoose.models.Voucher || mongoose.model<IVoucher>('Voucher', VoucherSchema);

export default Voucher;
