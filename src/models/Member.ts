import mongoose, { Schema, Document, Model } from 'mongoose';
import { attachEsSyncHooks } from '@/lib/es-hooks';

export interface INominee {
  name: string;
  relation: string;
  nid?: string;
  phone?: string;
  percentage: number;
  picture?: string;
  photo?: string;
  signature?: string;
  dateOfBirth?: Date | string;
  address?: string;
  occupation?: string;
  fatherOrHusbandName?: string;
}

export interface IGuarantor {
  memberId?: mongoose.Types.ObjectId;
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

export interface IMemberAuditChange {
  field: string;
  label: string;
  oldValue?: string;
  newValue?: string;
}

export interface IMemberAuditEntry {
  editedAt: Date;
  editedBy: string;
  editedByRole?: string;
  editedById?: string;
  summary: string;
  changes: IMemberAuditChange[];
}

export interface IMember extends Document {
  accountNo: string;
  name: string;
  fatherName: string;
  motherName: string;
  spouseName?: string;
  gender?: 'Male' | 'Female' | 'Other' | string;
  maritalStatus?: 'Single' | 'Married' | 'Widowed' | 'Divorced' | string;
  dateOfBirth?: Date;
  mobile: string;
  phone?: string;
  email?: string;
  occupation?: string;
  nid: string;
  birthId?: string;
  category: string;
  branch: string;
  joinDate: Date;
  address: string;
  presentAddress?: string;
  permanentAddress?: string;
  photo?: string;
  signature?: string;
  status: 'active' | 'inactive' | 'pending';
  totalDeposit: number;
  totalLoan: number;
  nominee?: INominee;
  guarantor?: IGuarantor;
  auditHistory?: IMemberAuditEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const NomineeSchema = new Schema<INominee>({
  name: { type: String, required: true },
  relation: { type: String, required: true },
  nid: String,
  phone: String,
  percentage: { type: Number, default: 100 },
  picture: String,
  photo: String,
  signature: String,
  dateOfBirth: Date,
  address: String,
  occupation: String,
  fatherOrHusbandName: String,
});

const GuarantorSchema = new Schema<IGuarantor>({
  memberId: { type: Schema.Types.ObjectId, ref: 'Member' },
  accountNo: String,
  name: { type: String, required: true },
  relation: String,
  nid: String,
  phone: String,
  address: String,
  occupation: String,
  photo: String,
  signature: String,
  status: { type: String, default: 'active' },
});

const MemberAuditChangeSchema = new Schema<IMemberAuditChange>(
  {
    field: { type: String, required: true },
    label: { type: String, required: true },
    oldValue: String,
    newValue: String,
  },
  { _id: false }
);

const MemberAuditEntrySchema = new Schema<IMemberAuditEntry>(
  {
    editedAt: { type: Date, default: Date.now },
    editedBy: { type: String, required: true },
    editedByRole: String,
    editedById: String,
    summary: { type: String, required: true },
    changes: [MemberAuditChangeSchema],
  },
  { _id: false }
);

const MemberSchema = new Schema<IMember>(
  {
    accountNo: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    fatherName: { type: String, required: true, trim: true },
    motherName: { type: String, required: true, trim: true },
    spouseName: { type: String, trim: true },
    gender: { type: String, enum: ['Male', 'Female', 'Other', ''], default: '' },
    maritalStatus: { type: String, enum: ['Single', 'Married', 'Widowed', 'Divorced', ''], default: '' },
    dateOfBirth: Date,
    mobile: { type: String, required: true, trim: true },
    phone: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    occupation: { type: String, trim: true },
    nid: { type: String, required: true, unique: true, trim: true },
    birthId: { type: String, trim: true, sparse: true },
    category: { type: String, required: true },
    branch: { type: String, required: true },
    joinDate: { type: Date, default: Date.now },
    address: { type: String, default: '' },
    presentAddress: { type: String, default: '' },
    permanentAddress: { type: String, default: '' },
    photo: String,
    signature: String,
    status: {
      type: String,
      enum: ['active', 'inactive', 'pending'],
      default: 'pending',
    },
    totalDeposit: { type: Number, default: 0 },
    totalLoan: { type: Number, default: 0 },
    nominee: NomineeSchema,
    guarantor: GuarantorSchema,
    auditHistory: { type: [MemberAuditEntrySchema], default: [] },
  },
  { timestamps: true }
);

MemberSchema.index({ name: 'text', accountNo: 'text', mobile: 'text', nid: 'text', birthId: 'text' });
attachEsSyncHooks(MemberSchema, 'members');

delete (mongoose.models as Record<string, unknown>).Member;
const Member: Model<IMember> =
  mongoose.models.Member || mongoose.model<IMember>('Member', MemberSchema);

export default Member;
