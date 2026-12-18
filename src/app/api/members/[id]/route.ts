import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/db';
import Member from '@/models/Member';
import DepositAccount from '@/models/DepositAccount';
import LoanAccount from '@/models/LoanAccount';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest, hasMinRole } from '@/lib/auth';
import {
  normalizeMobile,
  isValidMobile,
  normalizeIdentityId,
  isValidNidOrBirthId,
  isValidEmail,
} from '@/lib/validators';

type Params = { params: Promise<{ id: string }> };

const BLOCKED_EDIT_ROLES = ['Field Employee'];

// GET /api/members/[id]
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    await connectDB();
    const { id } = await params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'Invalid member ID' }, { status: 400 });
    }

    const member = await Member.findById(id).lean();
    if (!member) {
      return NextResponse.json({ error: 'Member not found' }, { status: 404 });
    }

    // Populate profile-level personal guarantor if linked via memberId or accountNo
    let linkedProfileGuarantor = null;
    if (member.guarantor?.memberId) {
      linkedProfileGuarantor = await Member.findById(member.guarantor.memberId)
        .select('accountNo name mobile nid address occupation photo signature branch status')
        .lean();
    } else if (member.guarantor?.accountNo) {
      linkedProfileGuarantor = await Member.findOne({ accountNo: member.guarantor.accountNo })
        .select('accountNo name mobile nid address occupation photo signature branch status')
        .lean();
    }

    // Fetch deposits, borrower's loans (populated with live guarantor member info),
    // guaranteed loans (populated with live borrower member info), and audit logs
    const guarantorMatchConditions: Record<string, unknown>[] = [
      { guarantorMemberId: new mongoose.Types.ObjectId(id) },
      { guarantorAccountNo: member.accountNo },
    ];
    if (member.nid) guarantorMatchConditions.push({ guarantorNid: member.nid });

    const [deposits, loans, rawGuaranteedLoans, historyLoans, auditLogs] = await Promise.all([
      DepositAccount.find({ memberId: id }).lean(),
      LoanAccount.find({ memberId: id })
        .populate('guarantorMemberId', 'accountNo name mobile nid address occupation photo signature branch status totalDeposit')
        .sort({ applicationDate: -1 })
        .lean(),
      LoanAccount.find({
        $or: guarantorMatchConditions,
        guarantorStatus: { $ne: 'terminated' },
      })
        .populate('memberId', 'accountNo name mobile nid branch photo status')
        .sort({ applicationDate: -1 })
        .lean(),
      LoanAccount.find({
        'guarantorHistory.guarantorMemberId': new mongoose.Types.ObjectId(id),
      })
        .populate('memberId', 'accountNo name mobile branch')
        .select('loanNo memberId memberName productName principalAmount dueAmount status branch applicationDate disbursementDate guarantorHistory guarantorMemberId')
        .sort({ updatedAt: -1 })
        .lean(),
      AuditLog.find({ resource: 'Member', resourceId: String(id) })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean(),
    ]);

    // Merge canonical profile guarantor details if linked to an existing Member
    const hydratedMember = linkedProfileGuarantor
      ? {
          ...member,
          guarantor: {
            ...member.guarantor,
            memberId: String(linkedProfileGuarantor._id),
            accountNo: linkedProfileGuarantor.accountNo,
            name: linkedProfileGuarantor.name,
            nid: linkedProfileGuarantor.nid,
            phone: linkedProfileGuarantor.mobile,
            address: linkedProfileGuarantor.address || member.guarantor?.address,
            occupation: linkedProfileGuarantor.occupation || member.guarantor?.occupation,
            photo: linkedProfileGuarantor.photo || member.guarantor?.photo,
            signature: linkedProfileGuarantor.signature || member.guarantor?.signature,
            status: member.guarantor?.status || 'Verified Member Guarantor',
          },
        }
      : member;

    return NextResponse.json({
      member: hydratedMember,
      deposits,
      loans,
      guaranteedLoans: rawGuaranteedLoans,
      guaranteeHistory: historyLoans,
      auditLogs,
    });
  } catch (err) {
    console.error('[GET /api/members/[id]] Error:', err);
    return NextResponse.json({ error: 'Failed to fetch member' }, { status: 500 });
  }
}

// PUT /api/members/[id] — Full KYC & Records Edit with validation, duplicate checks, and audit history
export async function PUT(req: NextRequest, { params }: Params) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (BLOCKED_EDIT_ROLES.includes(sessionUser.role)) {
      return NextResponse.json(
        { error: 'Forbidden — your role does not have permission to edit member KYC records.' },
        { status: 403 }
      );
    }

    await connectDB();
    const { id } = await params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'Invalid member ID' }, { status: 400 });
    }

    const existing = await Member.findById(id);
    if (!existing) {
      return NextResponse.json({ error: 'Member not found' }, { status: 404 });
    }

    const body = await req.json();

    // Whitelist & normalize incoming fields
    const nextName = body.name !== undefined ? String(body.name).trim() : existing.name;
    const nextFatherName = body.fatherName !== undefined ? String(body.fatherName).trim() : existing.fatherName;
    const nextMotherName = body.motherName !== undefined ? String(body.motherName).trim() : existing.motherName;
    const nextSpouseName = body.spouseName !== undefined ? String(body.spouseName).trim() : (existing.spouseName || '');
    const nextGender = body.gender !== undefined ? String(body.gender).trim() : (existing.gender || '');
    const nextMaritalStatus = body.maritalStatus !== undefined ? String(body.maritalStatus).trim() : (existing.maritalStatus || '');
    const nextDateOfBirth = body.dateOfBirth !== undefined
      ? (body.dateOfBirth ? new Date(body.dateOfBirth) : undefined)
      : existing.dateOfBirth;
    const nextMobile = body.mobile !== undefined ? normalizeMobile(String(body.mobile)) : existing.mobile;
    const nextPhone = body.phone !== undefined ? (body.phone ? normalizeMobile(String(body.phone)) : '') : (existing.phone || '');
    const nextEmail = body.email !== undefined ? String(body.email).trim().toLowerCase() : (existing.email || '');
    const nextOccupation = body.occupation !== undefined ? String(body.occupation).trim() : (existing.occupation || '');
    const nextNid = body.nid !== undefined ? normalizeIdentityId(String(body.nid)) : existing.nid;
    const nextBirthId = body.birthId !== undefined
      ? (body.birthId ? normalizeIdentityId(String(body.birthId)) : '')
      : (existing.birthId || '');
    const nextCategory = body.category !== undefined ? String(body.category).trim() : existing.category;
    const nextBranch = body.branch !== undefined ? String(body.branch).trim() : existing.branch;
    const nextPresentAddress = body.presentAddress !== undefined
      ? String(body.presentAddress).trim()
      : body.address !== undefined
      ? String(body.address).trim()
      : (existing.presentAddress || existing.address || '');
    const nextPermanentAddress = body.permanentAddress !== undefined
      ? String(body.permanentAddress).trim()
      : (existing.permanentAddress || '');
    const nextPhoto = body.photo !== undefined ? String(body.photo) : (existing.photo || '');
    const nextSignature = body.signature !== undefined ? String(body.signature) : (existing.signature || '');

    // Validate required fields
    if (!nextName || !nextFatherName || !nextMotherName) {
      return NextResponse.json(
        { error: 'Full Name, Father Name, and Mother Name cannot be empty.' },
        { status: 400 }
      );
    }

    if (!isValidMobile(nextMobile)) {
      return NextResponse.json(
        { error: 'Please provide a valid 11-digit mobile number (e.g. 017XXXXXXXX).' },
        { status: 400 }
      );
    }

    if (nextPhone && !isValidMobile(nextPhone)) {
      return NextResponse.json(
        { error: 'Secondary phone must be a valid 11-digit mobile number.' },
        { status: 400 }
      );
    }

    if (!isValidNidOrBirthId(nextNid)) {
      return NextResponse.json(
        { error: 'NID / Birth ID must be a valid 10, 13, or 17 digit number.' },
        { status: 400 }
      );
    }

    if (nextBirthId && !isValidNidOrBirthId(nextBirthId)) {
      return NextResponse.json(
        { error: 'Birth Registration ID must be 10, 13, or 17 digits.' },
        { status: 400 }
      );
    }

    if (!isValidEmail(nextEmail)) {
      return NextResponse.json({ error: 'Please provide a valid email address.' }, { status: 400 });
    }

    if (nextDateOfBirth && Number.isNaN(nextDateOfBirth.getTime())) {
      return NextResponse.json({ error: 'Invalid Date of Birth format.' }, { status: 400 });
    }

    // Status change authorization (only Branch Manager / Tier >= 4 or Secretary/Chairman can alter status)
    let nextStatus = existing.status;
    if (body.status && body.status !== existing.status) {
      if (!hasMinRole(sessionUser.role, 'Branch Manager')) {
        return NextResponse.json(
          { error: 'Forbidden — only Branch Manager, Secretary, Vice Chairman, or Chairman can change member status.' },
          { status: 403 }
        );
      }
      if (!['active', 'inactive', 'pending'].includes(body.status)) {
        return NextResponse.json({ error: 'Invalid member status value.' }, { status: 400 });
      }
      nextStatus = body.status;
    }

    // Duplicate member checks excluding current member
    const duplicateNid = await Member.findOne({ _id: { $ne: id }, nid: nextNid }).select('accountNo name').lean();
    if (duplicateNid) {
      return NextResponse.json(
        { error: `Duplicate NID detected: "${nextNid}" is already registered to ${duplicateNid.name} (${duplicateNid.accountNo}).` },
        { status: 409 }
      );
    }

    if (nextBirthId) {
      const duplicateBirth = await Member.findOne({ _id: { $ne: id }, birthId: nextBirthId }).select('accountNo name').lean();
      if (duplicateBirth) {
        return NextResponse.json(
          { error: `Duplicate Birth ID detected: "${nextBirthId}" belongs to ${duplicateBirth.name} (${duplicateBirth.accountNo}).` },
          { status: 409 }
        );
      }
    }

    const duplicateMobile = await Member.findOne({ _id: { $ne: id }, mobile: nextMobile }).select('accountNo name').lean();
    if (duplicateMobile) {
      return NextResponse.json(
        { error: `Duplicate Mobile detected: "${nextMobile}" is already registered to ${duplicateMobile.name} (${duplicateMobile.accountNo}).` },
        { status: 409 }
      );
    }

    // Resolve profile-level guarantor relation if linked to an existing member
    let nextGuarantor = existing.guarantor;
    if (body.guarantor !== undefined) {
      const g = body.guarantor;
      if (!g || !g.name?.trim()) {
        nextGuarantor = undefined;
      } else {
        let linkedGuarantorMember = null;
        if (g.memberId && mongoose.Types.ObjectId.isValid(g.memberId)) {
          if (String(g.memberId) === String(id)) {
            return NextResponse.json({ error: 'A member cannot be assigned as their own personal guarantor.' }, { status: 400 });
          }
          linkedGuarantorMember = await Member.findById(g.memberId).lean();
        } else if (g.accountNo?.trim()) {
          linkedGuarantorMember = await Member.findOne({ accountNo: g.accountNo.trim() }).lean();
          if (linkedGuarantorMember && String(linkedGuarantorMember._id) === String(id)) {
            return NextResponse.json({ error: 'A member cannot be assigned as their own personal guarantor.' }, { status: 400 });
          }
        }

        nextGuarantor = linkedGuarantorMember
          ? {
              memberId: linkedGuarantorMember._id as mongoose.Types.ObjectId,
              accountNo: linkedGuarantorMember.accountNo,
              name: linkedGuarantorMember.name,
              relation: g.relation || 'Cooperative Member',
              nid: linkedGuarantorMember.nid,
              phone: linkedGuarantorMember.mobile,
              address: linkedGuarantorMember.presentAddress || linkedGuarantorMember.address,
              occupation: linkedGuarantorMember.occupation || g.occupation || '',
              photo: linkedGuarantorMember.photo || g.photo || '',
              signature: linkedGuarantorMember.signature || g.signature || '',
              status: g.status || 'Verified Member Guarantor',
            }
          : {
              accountNo: g.accountNo?.trim() || '',
              name: g.name.trim(),
              relation: g.relation || '',
              nid: g.nid ? normalizeIdentityId(g.nid) : '',
              phone: g.phone ? normalizeMobile(g.phone) : '',
              address: g.address?.trim() || '',
              occupation: g.occupation?.trim() || '',
              photo: g.photo || '',
              signature: g.signature || '',
              status: g.status || 'Active Guarantor',
            };
      }
    }

    // Track field-level changes for audit history
    const changes: Array<{ field: string; label: string; oldValue?: string; newValue?: string }> = [];
    const compareField = (field: string, label: string, oldVal: unknown, newVal: unknown, isMedia = false) => {
      const o = oldVal ? String(oldVal) : '';
      const n = newVal ? String(newVal) : '';
      if (o !== n) {
        changes.push({
          field,
          label,
          oldValue: isMedia ? (o ? '[Previous Image]' : '[Empty]') : o || '—',
          newValue: isMedia ? (n ? '[Updated Image]' : '[Removed]') : n || '—',
        });
      }
    };

    compareField('name', 'Full Name', existing.name, nextName);
    compareField('fatherName', "Father's Name", existing.fatherName, nextFatherName);
    compareField('motherName', "Mother's Name", existing.motherName, nextMotherName);
    compareField('spouseName', 'Spouse Name', existing.spouseName, nextSpouseName);
    compareField('gender', 'Gender', existing.gender, nextGender);
    compareField('maritalStatus', 'Marital Status', existing.maritalStatus, nextMaritalStatus);
    compareField(
      'dateOfBirth',
      'Date of Birth',
      existing.dateOfBirth ? new Date(existing.dateOfBirth).toISOString().slice(0, 10) : '',
      nextDateOfBirth ? nextDateOfBirth.toISOString().slice(0, 10) : ''
    );
    compareField('mobile', 'Mobile Number', existing.mobile, nextMobile);
    compareField('phone', 'Secondary Phone', existing.phone, nextPhone);
    compareField('email', 'Email Address', existing.email, nextEmail);
    compareField('occupation', 'Occupation', existing.occupation, nextOccupation);
    compareField('nid', 'NID / Birth ID', existing.nid, nextNid);
    compareField('birthId', 'Birth Registration ID', existing.birthId, nextBirthId);
    compareField('category', 'Membership Category', existing.category, nextCategory);
    compareField('branch', 'Branch', existing.branch, nextBranch);
    compareField('presentAddress', 'Present Address', existing.presentAddress || existing.address, nextPresentAddress);
    compareField('permanentAddress', 'Permanent Address', existing.permanentAddress, nextPermanentAddress);
    compareField('status', 'Account Status', existing.status, nextStatus);
    compareField('photo', 'Member Photograph', existing.photo, nextPhoto, true);
    compareField('signature', 'Member Signature', existing.signature, nextSignature, true);
    compareField('nominee.name', 'Nominee Name', existing.nominee?.name, body.nominee?.name ?? existing.nominee?.name);
    compareField('nominee.relation', 'Nominee Relation', existing.nominee?.relation, body.nominee?.relation ?? existing.nominee?.relation);
    compareField('guarantor.name', 'Personal Guarantor', existing.guarantor?.name, nextGuarantor?.name);

    // Apply updates
    existing.name = nextName;
    existing.fatherName = nextFatherName;
    existing.motherName = nextMotherName;
    existing.spouseName = nextSpouseName;
    existing.gender = nextGender;
    existing.maritalStatus = nextMaritalStatus;
    existing.dateOfBirth = nextDateOfBirth;
    existing.mobile = nextMobile;
    existing.phone = nextPhone;
    existing.email = nextEmail;
    existing.occupation = nextOccupation;
    existing.nid = nextNid;
    existing.birthId = nextBirthId || undefined;
    existing.category = nextCategory;
    existing.branch = nextBranch;
    existing.address = nextPresentAddress;
    existing.presentAddress = nextPresentAddress;
    existing.permanentAddress = nextPermanentAddress;
    existing.photo = nextPhoto;
    existing.signature = nextSignature;
    existing.status = nextStatus;

    if (body.nominee !== undefined) {
      if (body.nominee && body.nominee.name?.trim()) {
        existing.nominee = {
          ...body.nominee,
          nid: body.nominee.nid ? normalizeIdentityId(body.nominee.nid) : '',
          phone: body.nominee.phone ? normalizeMobile(body.nominee.phone) : '',
          picture: body.nominee.photo || body.nominee.picture || '',
          photo: body.nominee.photo || body.nominee.picture || '',
        };
      } else {
        existing.nominee = undefined;
      }
    }

    existing.guarantor = nextGuarantor;

    if (changes.length > 0) {
      const summary = `Updated ${changes.map(c => c.label).slice(0, 4).join(', ')}${changes.length > 4 ? ` (+${changes.length - 4} more)` : ''}`;
      existing.auditHistory = existing.auditHistory || [];
      existing.auditHistory.unshift({
        editedAt: new Date(),
        editedBy: sessionUser.name,
        editedByRole: sessionUser.role,
        editedById: sessionUser.id,
        summary,
        changes,
      });
      // Keep last 50 embedded entries on the document
      if (existing.auditHistory.length > 50) {
        existing.auditHistory = existing.auditHistory.slice(0, 50);
      }

      await AuditLog.create({
        userId: sessionUser.id,
        userEmail: sessionUser.email,
        userRole: sessionUser.role,
        action: 'MEMBER_KYC_UPDATED',
        resource: 'Member',
        resourceId: String(id),
        outcome: 'success',
        details: `${summary} | Diffs: ${JSON.stringify(changes)}`,
        branch: existing.branch,
      });
    }

    await existing.save();

    // Synchronize member display snapshot across related records & guaranteed loans
    if (changes.some(c => ['name', 'mobile', 'nid', 'photo', 'signature'].includes(c.field))) {
      await Promise.all([
        DepositAccount.updateMany({ memberId: id }, { $set: { memberName: existing.name } }),
        LoanAccount.updateMany({ memberId: id }, { $set: { memberName: existing.name } }),
        LoanAccount.updateMany(
          { guarantorMemberId: id },
          {
            $set: {
              guarantorAccountNo: existing.accountNo,
              guarantorName: existing.name,
              guarantorNid: existing.nid,
              guarantorPhone: existing.mobile,
              guarantorPhoto: existing.photo,
              guarantorSignature: existing.signature,
            },
          }
        ),
      ]);

      // Sync bulk-updated deposits and loans into Elasticsearch
      try {
        const [{ syncDocumentToEs }, depIds, loanIds] = await Promise.all([
          import('@/lib/search-sync'),
          DepositAccount.find({ memberId: id }, { _id: 1 }).lean(),
          LoanAccount.find({ $or: [{ memberId: id }, { guarantorMemberId: id }] }, { _id: 1 }).lean(),
        ]);
        await Promise.all([
          ...depIds.map((d) => syncDocumentToEs('deposit_accounts', String(d._id))),
          ...loanIds.map((l) => syncDocumentToEs('loan_accounts', String(l._id))),
        ]);
      } catch (esErr) {
        console.warn('[Member PUT ES sync]:', esErr instanceof Error ? esErr.message : esErr);
      }
    }

    return NextResponse.json(existing);
  } catch (error: unknown) {
    console.error('[PUT /api/members/[id]] Error:', error);
    const msg = error instanceof Error ? error.message : 'Failed to update member';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

// DELETE /api/members/[id] — Safe deletion with authorization and active-balance guards
export async function DELETE(req: NextRequest, { params }: Params) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (!hasMinRole(sessionUser.role, 'Secretary')) {
      return NextResponse.json(
        { error: 'Forbidden — only Secretary, Vice Chairman, or Chairman can delete a member record.' },
        { status: 403 }
      );
    }

    await connectDB();
    const { id } = await params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'Invalid member ID' }, { status: 400 });
    }

    const member = await Member.findById(id).lean();
    if (!member) {
      return NextResponse.json({ error: 'Member not found' }, { status: 404 });
    }

    const [activeDeposit, openLoan, activeGuarantee] = await Promise.all([
      DepositAccount.exists({ memberId: id, balance: { $gt: 0 } }),
      LoanAccount.exists({ memberId: id, status: { $in: ['pending_approval', 'approved', 'disbursed', 'active', 'overdue'] } }),
      LoanAccount.exists({ guarantorMemberId: id, guarantorStatus: { $ne: 'terminated' }, status: { $in: ['pending_approval', 'approved', 'disbursed', 'active', 'overdue'] } }),
    ]);

    if (activeDeposit) {
      return NextResponse.json(
        { error: 'Cannot delete member with active savings/deposit balances.' },
        { status: 400 }
      );
    }
    if (openLoan) {
      return NextResponse.json(
        { error: 'Cannot delete member with active or pending loan accounts.' },
        { status: 400 }
      );
    }
    if (activeGuarantee) {
      return NextResponse.json(
        { error: 'Cannot delete member while serving as an active guarantor on another member’s loan.' },
        { status: 400 }
      );
    }

    await Member.findByIdAndDelete(id);

    await AuditLog.create({
      userId: sessionUser.id,
      userEmail: sessionUser.email,
      userRole: sessionUser.role,
      action: 'MEMBER_DELETED',
      resource: 'Member',
      resourceId: String(id),
      outcome: 'success',
      details: `Deleted member ${member.name} (${member.accountNo})`,
      branch: member.branch,
    });

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: 'Failed to delete member' }, { status: 500 });
  }
}
