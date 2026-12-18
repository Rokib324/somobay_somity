import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import Member from '@/models/Member';
import Approval from '@/models/Approval';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest } from '@/lib/auth';
import { nextSequentialCode, isDuplicateKeyError } from '@/lib/sequence';
import {
  normalizeMobile,
  isValidMobile,
  normalizeIdentityId,
  isValidNidOrBirthId,
  isValidEmail,
} from '@/lib/validators';
import {
  esErrorResponse,
  orderDocsByEsIds,
  searchIndexIds,
} from '@/lib/search-queries';

const EDIT_BLOCKED_ROLES = ['Field Employee'];

// GET /api/members?search=...&category=...&branch=...&status=...&page=1&limit=20
export async function GET(req: NextRequest) {
  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    const search = (searchParams.get('search') || '').trim();
    const category = searchParams.get('category') || '';
    const branch = searchParams.get('branch') || '';
    const status = searchParams.get('status') || '';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(500, Math.max(1, parseInt(searchParams.get('limit') || '20', 10)));

    if (search) {
      const esRes = await searchIndexIds('members', {
        queryText: search,
        exactTerms: {
          category: category || undefined,
          branch: branch || undefined,
          status: status || undefined,
        },
        from: (page - 1) * limit,
        size: limit,
      });

      const rawMembers = esRes.ids.length
        ? await Member.find({ _id: { $in: esRes.ids } }).lean()
        : [];
      const members = orderDocsByEsIds(rawMembers, esRes.ids);

      return NextResponse.json({
        members,
        pagination: {
          total: esRes.total,
          page,
          limit,
          pages: Math.ceil(esRes.total / limit),
        },
        searchMeta: { engine: 'elasticsearch', tookMs: esRes.tookMs },
      });
    }

    const query: Record<string, unknown> = {};
    if (category) query.category = category;
    if (branch) query.branch = branch;
    if (status) query.status = status;

    const total = await Member.countDocuments(query);
    const members = await Member.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();

    return NextResponse.json({
      members,
      pagination: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    return esErrorResponse(err);
  }
}

// POST /api/members — Register new member
export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (EDIT_BLOCKED_ROLES.includes(sessionUser.role)) {
      return NextResponse.json(
        { error: 'Forbidden — your role is not authorized to register new members.' },
        { status: 403 }
      );
    }

    await connectDB();
    const body = await req.json();

    const normalizedMobile = normalizeMobile(body.mobile || '');
    const normalizedNid = normalizeIdentityId(body.nid || '');
    const normalizedBirthId = body.birthId ? normalizeIdentityId(body.birthId) : '';

    if (!body.name?.trim() || !body.fatherName?.trim() || !body.motherName?.trim()) {
      return NextResponse.json(
        { error: 'Member Name, Father Name, and Mother Name are required.' },
        { status: 400 }
      );
    }
    if (!isValidMobile(normalizedMobile)) {
      return NextResponse.json(
        { error: 'Please enter a valid 11-digit Bangladesh mobile number (e.g. 017XXXXXXXX).' },
        { status: 400 }
      );
    }
    if (!isValidNidOrBirthId(normalizedNid)) {
      return NextResponse.json(
        { error: 'Please enter a valid 10, 13, or 17 digit NID / Birth Registration ID.' },
        { status: 400 }
      );
    }
    if (normalizedBirthId && !isValidNidOrBirthId(normalizedBirthId)) {
      return NextResponse.json(
        { error: 'Birth Registration ID must be 10, 13, or 17 digits.' },
        { status: 400 }
      );
    }
    if (body.email && !isValidEmail(body.email)) {
      return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 });
    }

    // Duplicate prevention: NID, Birth ID, and Mobile
    if (await Member.exists({ nid: normalizedNid })) {
      return NextResponse.json(
        { error: `A member with NID / Birth ID "${normalizedNid}" is already registered.` },
        { status: 409 }
      );
    }
    if (normalizedBirthId && (await Member.exists({ birthId: normalizedBirthId }))) {
      return NextResponse.json(
        { error: `A member with Birth ID "${normalizedBirthId}" is already registered.` },
        { status: 409 }
      );
    }
    if (await Member.exists({ mobile: normalizedMobile })) {
      return NextResponse.json(
        { error: `A member with mobile number "${normalizedMobile}" is already registered.` },
        { status: 409 }
      );
    }

    const presentAddress = (body.presentAddress || body.address || '').trim();
    const permanentAddress = (body.permanentAddress || '').trim();

    let member;
    for (let attempt = 0; attempt < 5; attempt++) {
      const accountNo = await nextSequentialCode(Member, 'accountNo', 'AC-', 1001);
      try {
        // New members enter with status 'pending' awaiting executive approval
        member = await Member.create({
          name: body.name.trim(),
          fatherName: body.fatherName.trim(),
          motherName: body.motherName.trim(),
          spouseName: body.spouseName?.trim() || '',
          gender: body.gender || '',
          maritalStatus: body.maritalStatus || '',
          dateOfBirth: body.dateOfBirth ? new Date(body.dateOfBirth) : undefined,
          mobile: normalizedMobile,
          phone: body.phone ? normalizeMobile(body.phone) : '',
          email: body.email?.trim() || '',
          occupation: body.occupation?.trim() || '',
          nid: normalizedNid,
          birthId: normalizedBirthId || undefined,
          category: body.category || 'Cooperative Member',
          branch: body.branch || sessionUser.branch || 'Main Branch',
          address: presentAddress,
          presentAddress,
          permanentAddress,
          photo: body.photo || '',
          signature: body.signature || '',
          nominee: body.nominee,
          guarantor: body.guarantor,
          accountNo,
          status: 'pending',
          auditHistory: [
            {
              editedAt: new Date(),
              editedBy: sessionUser.name,
              editedByRole: sessionUser.role,
              editedById: sessionUser.id,
              summary: 'Member profile registered',
              changes: [],
            },
          ],
        });
        break;
      } catch (err) {
        if (isDuplicateKeyError(err, 'accountNo') && attempt < 4) continue;
        throw err;
      }
    }
    if (!member) throw new Error('Could not allocate a unique account number. Please try again.');

    await AuditLog.create({
      userId: sessionUser.id,
      userEmail: sessionUser.email,
      userRole: sessionUser.role,
      action: 'MEMBER_CREATED',
      resource: 'Member',
      resourceId: String(member._id),
      outcome: 'success',
      details: `Registered member ${member.name} (${member.accountNo})`,
      branch: member.branch,
    });

    // Create Approval record for Secretary review
    try {
      const approvalNo = await nextSequentialCode(
        Approval,
        'approvalNo',
        `APP-${new Date().getFullYear()}-`,
        1001
      );
      await Approval.create({
        approvalNo,
        type: 'member',
        title: `New Member Registration: ${member.name}`,
        description: `Category: ${member.category} | Branch: ${member.branch || 'Main Branch'}`,
        entityId: member._id,
        entityModel: 'Member',
        referenceNo: member.accountNo,
        memberId: member._id,
        memberName: member.name,
        memberAccountNo: member.accountNo,
        branch: member.branch || 'Main Branch',
        status: 'pending',
        currentStage: 'secretary',
        steps: [],
        submittedBy: sessionUser.name || body.appliedBy || 'Registration Desk',
        submittedAt: new Date(),
        metadata: {
          mobile: member.mobile,
          nid: member.nid,
          fatherName: member.fatherName,
          motherName: member.motherName,
          category: member.category,
          address: member.address,
        },
      });
    } catch (appErr) {
      console.error('Failed to create Approval record for new member:', appErr);
    }

    return NextResponse.json(member, { status: 201 });
  } catch (error: unknown) {
    if (isDuplicateKeyError(error, 'nid')) {
      return NextResponse.json({ error: 'A member with this NID is already registered.' }, { status: 409 });
    }
    const msg = error instanceof Error ? error.message : 'Failed to create member';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
