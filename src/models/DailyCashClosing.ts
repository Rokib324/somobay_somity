import mongoose, { Schema, Document, Model } from 'mongoose';

export interface IDailyCashClosing extends Document {
  dateKey: string; // YYYY-MM-DD
  branch: string;
  openingCash: number;
  cashReceived: number;
  cashPayment: number;
  cashTransfersIn: number;
  cashTransfersOut: number;
  expectedClosingCash: number;
  actualPhysicalCash: number;
  variance: number;
  notes?: string;
  closedBy: string;
  closedById?: string;
  closedAt: Date;
  status: 'closed';
}

const DailyCashClosingSchema = new Schema<IDailyCashClosing>(
  {
    dateKey: { type: String, required: true },
    branch: { type: String, required: true },
    openingCash: { type: Number, required: true },
    cashReceived: { type: Number, required: true },
    cashPayment: { type: Number, required: true },
    cashTransfersIn: { type: Number, default: 0 },
    cashTransfersOut: { type: Number, default: 0 },
    expectedClosingCash: { type: Number, required: true },
    actualPhysicalCash: { type: Number, required: true },
    variance: { type: Number, default: 0 },
    notes: String,
    closedBy: { type: String, required: true },
    closedById: String,
    closedAt: { type: Date, default: Date.now },
    status: { type: String, enum: ['closed'], default: 'closed' },
  },
  { timestamps: true }
);

DailyCashClosingSchema.index({ dateKey: 1, branch: 1 }, { unique: true });

const DailyCashClosing: Model<IDailyCashClosing> =
  mongoose.models.DailyCashClosing ||
  mongoose.model<IDailyCashClosing>('DailyCashClosing', DailyCashClosingSchema);

export default DailyCashClosing;
