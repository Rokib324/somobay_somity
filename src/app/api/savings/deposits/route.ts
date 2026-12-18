import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/db';
import DepositAccount, { type IDepositAccount } from '@/models/DepositAccount';
import SavingsProduct from '@/models/SavingsProduct';
import Member, { type IMember } from '@/models/Member';
import Collection from '@/models/Collection';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest, hasMinRole } from '@/lib/auth';
import { createWithSequentialCode } from '@/lib/sequence';
import { buildInitialSavingsSchedule } from '@/lib/savings-calculator';
import {
  postBalancedVoucher,
  resolveCashOrBankHead,
  resolveDepositLiabilityHead,
} from '@/lib/accounting';
import {
  normalizeMobile,
  isValidMobile,
  normalizeIdentityId,
  isValidNidOrBirthId,
  calculateAgeYears,
  isValidEmail,
} from '@/lib/validators';
import {
  esErrorResponse,
  orderDocsByEsIds,
  searchIndexIds,
} from '@/lib/search-queries';

export async function GET(req: NextRequest) {
  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    const search = (searchParams.get('search') || '').trim();
    const type = searchParams.get('type') || '';
    const status = searchParams.get('status') || '';
    const memberId = searchParams.get('memberId') || '';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.max(1, Math.min(200, parseInt(searchParams.get('limit') || '20', 10) || 20));

    const totalBalancePromise = DepositAccount.aggregate([
      { $match: { status: 'active' } },
      { $group: { _id: null, total: { $sum: '$balance' } } },
    ]);

    if (search) {
      const esRes = await searchIndexIds('deposit_accounts', {
        queryText: search,
        exactTerms: {
          type: type || undefined,
          status: status || undefined,
          memberId: memberId && mongoose.Types.ObjectId.isValid(memberId) ? memberId : undefined,
        },
        from: (page - 1) * limit,
        size: limit,
      });

      const [rawDeposits, totalBalance] = await Promise.all([
        esRes.ids.length
          ? DepositAccount.find({ _id: { $in: esRes.ids } })
              .populate('memberId', 'accountNo name mobile nid birthId photo branch status dateOfBirth')
              .populate('productId', 'code name interestRate minOpeningBalance minRequiredBalance withdrawalRules allowDuplicatePerMember')
              .lean()
          : Promise.resolve([]),
        totalBalancePromise,
      ]);

      return NextResponse.json({
        deposits: orderDocsByEsIds(rawDeposits, esRes.ids),
        totalBalance: totalBalance[0]?.total ?? 0,
        pagination: { total: esRes.total, page, limit, pages: Math.ceil(esRes.total / limit) },
        searchMeta: { engine: 'elasticsearch', tookMs: esRes.tookMs },
      });
    }

    const query: Record<string, unknown> = {};
    if (type) query.type = type;
    if (status) query.status = status;
    if (memberId && mongoose.Types.ObjectId.isValid(memberId)) {
      query.memberId = memberId;
    }

    const [total, deposits, totalBalance] = await Promise.all([
      DepositAccount.countDocuments(query),
      DepositAccount.find(query)
        .populate('memberId', 'accountNo name mobile nid birthId photo branch status dateOfBirth')
        .populate('productId', 'code name interestRate minOpeningBalance minRequiredBalance withdrawalRules allowDuplicatePerMember')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      totalBalancePromise,
    ]);

    return NextResponse.json({
      deposits,
      totalBalance: totalBalance[0]?.total ?? 0,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    return esErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (!hasMinRole(sessionUser.role, 'Teller')) {
      return NextResponse.json(
        { error: 'Forbidden — Teller / Officer role or higher required to open savings accounts.' },
        { status: 403 }
      );
    }

    await connectDB();
    const body = await req.json();

    // Currency guard: Bangladesh Taka (BDT) only
    if (body.currency && body.currency !== 'BDT') {
      return NextResponse.json(
        { error: 'Only Bangladesh Taka (BDT) is supported for savings accounts.' },
        { status: 400 }
      );
    }

    // Resolve configured SavingsProduct (either via productId or type name)
    let product = null;
    if (body.productId && mongoose.Types.ObjectId.isValid(String(body.productId))) {
      product = await SavingsProduct.findById(body.productId).lean();
    } else if (body.type) {
      product = await SavingsProduct.findOne({ name: String(body.type).trim() }).lean();
    }

    const accountType = product?.name || String(body.type || '').trim();
    if (!accountType) {
      return NextResponse.json({ error: 'Account Type is required.' }, { status: 400 });
    }
    if (product && product.status !== 'active') {
      return NextResponse.json(
        { error: `Savings product "${product.name}" is inactive.` },
        { status: 400 }
      );
    }

    const openingDeposit = Number(body.openingBalance ?? body.amount ?? 0);
    const installmentAmount = Number(body.amount ?? openingDeposit ?? 0);
    const interestRate = Number(body.interestRate ?? product?.interestRate ?? 0);
    const minOpeningBalance = Number(body.minOpeningBalance ?? product?.minOpeningBalance ?? 0);
    const minRequiredBalance = Number(body.minRequiredBalance ?? product?.minRequiredBalance ?? 0);
    const maxBalance =
      body.maxBalance !== undefined && body.maxBalance !== '' && body.maxBalance !== null
        ? Number(body.maxBalance)
        : product?.maxBalance;

    if (!Number.isFinite(openingDeposit) || openingDeposit < 0 || !Number.isFinite(installmentAmount) || installmentAmount <= 0) {
      return NextResponse.json(
        { error: 'Opening deposit and installment amount must be valid positive BDT amounts.' },
        { status: 400 }
      );
    }
    if (openingDeposit < minOpeningBalance) {
      return NextResponse.json(
        {
          error: `Opening balance (৳ ${openingDeposit.toLocaleString()}) cannot be below Minimum Opening Balance (৳ ${minOpeningBalance.toLocaleString()}) for ${accountType}.`,
        },
        { status: 400 }
      );
    }
    if (maxBalance !== undefined && maxBalance > 0 && openingDeposit > maxBalance) {
      return NextResponse.json(
        { error: `Opening deposit exceeds the maximum configured limit (৳ ${maxBalance.toLocaleString()}).` },
        { status: 400 }
      );
    }
    if (!Number.isFinite(interestRate) || interestRate < 0) {
      return NextResponse.json({ error: 'Interest rate must be zero or positive.' }, { status: 400 });
    }

    const isNewMemberMode = body.mode === 'new_member' || Boolean(body.newMember && !body.memberId);

    // Prepare or validate member BEFORE opening account
    let targetMemberId = body.memberId ? String(body.memberId) : '';
    let resolvedMemberName = '';
    let resolvedBranch = String(body.branch || sessionUser.branch || 'Main Branch').trim();

    // Pre-validate New Member payload if creating member + savings together
    let sanitizedNewMember: Record<string, unknown> | null = null;
    if (isNewMemberMode) {
      const nm = body.newMember || {};
      const name = String(nm.name || '').trim();
      const gender = String(nm.gender || '').trim();
      const fatherName = String(nm.fatherName || nm.fatherOrHusbandName || '').trim();
      const motherName = String(nm.motherName || '').trim();
      const dateOfBirthRaw = nm.dateOfBirth;
      const mobile = normalizeMobile(String(nm.mobile || ''));
      const rawNid = nm.nid ? normalizeIdentityId(String(nm.nid)) : '';
      const rawBirthId = nm.birthId ? normalizeIdentityId(String(nm.birthId)) : '';
      const email = String(nm.email || '').trim().toLowerCase();
      const occupation = String(nm.occupation || '').trim();
      const maritalStatus = String(nm.maritalStatus || '').trim();
      const presentAddress = String(nm.presentAddress || nm.address || '').trim();
      const permanentAddress = String(nm.permanentAddress || '').trim();
      const photo = String(nm.photo || '').trim();
      const memberBranch = String(nm.branch || resolvedBranch).trim();

      if (!name || !gender || !fatherName || !dateOfBirthRaw || (!rawNid && !rawBirthId) || !mobile || !presentAddress || !photo) {
        return NextResponse.json(
          {
            error:
              'New member registration requires Name, Gender, Father/Husband Name, Date of Birth, NID/Birth ID, Mobile Number, Present Address, and Member Photograph (*).',
          },
          { status: 400 }
        );
      }

      const age = calculateAgeYears(dateOfBirthRaw);
      if (age === null) {
        return NextResponse.json({ error: 'Invalid Date of Birth provided.' }, { status: 400 });
      }
      if (age < 18) {
        return NextResponse.json(
          { error: `Age Eligibility Failed: Member must be at least 18 years old to open a savings account (calculated age: ${age} years).` },
          { status: 400 }
        );
      }
      if (!isValidMobile(mobile)) {
        return NextResponse.json(
          { error: 'Please enter a valid 11-digit Bangladesh mobile number (013–019xxxxxxxx).' },
          { status: 400 }
        );
      }
      if (rawNid && !isValidNidOrBirthId(rawNid)) {
        return NextResponse.json({ error: 'NID must be 10, 13, or 17 digits.' }, { status: 400 });
      }
      if (rawBirthId && !isValidNidOrBirthId(rawBirthId)) {
        return NextResponse.json({ error: 'Birth Registration ID must be 10, 13, or 17 digits.' }, { status: 400 });
      }
      if (!isValidEmail(email)) {
        return NextResponse.json({ error: 'Invalid email address format.' }, { status: 400 });
      }

      // Prevent duplicate member records
      const dupOr: Record<string, unknown>[] = [{ mobile }];
      const effectiveNid = rawNid || rawBirthId;
      dupOr.push({ nid: effectiveNid });
      if (rawBirthId) dupOr.push({ birthId: rawBirthId });

      const duplicate = await Member.findOne({ $or: dupOr }).lean();
      if (duplicate) {
        return NextResponse.json(
          {
            error: `Duplicate Member Detected: Member "${duplicate.name}" (${duplicate.accountNo}) already exists with matching Mobile or NID/Birth ID. Please switch to "Select Existing Member".`,
          },
          { status: 409 }
        );
      }

      resolvedMemberName = name;
      resolvedBranch = memberBranch;
      sanitizedNewMember = {
        name,
        gender,
        fatherName,
        motherName: motherName || 'N/A',
        dateOfBirth: new Date(dateOfBirthRaw),
        maritalStatus: maritalStatus || undefined,
        mobile,
        nid: effectiveNid,
        birthId: rawBirthId || undefined,
        email: email || undefined,
        occupation: occupation || undefined,
        address: presentAddress,
        presentAddress,
        permanentAddress: permanentAddress || undefined,
        photo,
        category: String(nm.category || 'Cooperative Member'),
        branch: memberBranch,
        status: 'active',
        joinDate: new Date(),
        totalDeposit: openingDeposit,
        totalLoan: 0,
      };
    } else {
      if (!targetMemberId || !mongoose.Types.ObjectId.isValid(targetMemberId)) {
        return NextResponse.json({ error: 'Please select a valid existing member.' }, { status: 400 });
      }
      const existingMember = await Member.findById(targetMemberId).lean();
      if (!existingMember) {
        return NextResponse.json({ error: 'Selected member not found.' }, { status: 404 });
      }
      if (existingMember.status !== 'active') {
        return NextResponse.json(
          { error: `Member ${existingMember.name} is "${existingMember.status}". Only active members can open new savings accounts.` },
          { status: 400 }
        );
      }
      if (existingMember.dateOfBirth) {
        const age = calculateAgeYears(existingMember.dateOfBirth);
        if (age !== null && age < 18) {
          return NextResponse.json(
            { error: `Age Eligibility Failed: ${existingMember.name} is under 18 years (${age} yrs) and cannot open a savings account.` },
            { status: 400 }
          );
        }
      }

      // Check existing accounts & enforce duplicate policy + Share prerequisite if enabled on product
      const existingAccounts = await DepositAccount.find({
        memberId: targetMemberId,
        status: 'active',
      }).lean();

      if (product && !product.allowDuplicatePerMember) {
        const dupAcc = existingAccounts.find(
          (a) => a.type.toLowerCase() === accountType.toLowerCase()
        );
        if (dupAcc) {
          return NextResponse.json(
            {
              error: `Duplicate Account Policy: ${existingMember.name} already holds an active ${accountType} account (${dupAcc.accountNo}).`,
            },
            { status: 409 }
          );
        }
      }

      if (product?.requiresShareAccount && !accountType.toLowerCase().includes('share capital')) {
        const hasShare = existingAccounts.some((a) => a.type.toLowerCase().includes('share capital'));
        if (!hasShare) {
          return NextResponse.json(
            {
              error:
                'Share Account Required: Cooperative product policy requires an active Share Capital account before opening this savings scheme.',
              requiresShareAccount: true,
            },
            { status: 400 }
          );
        }
      }

      resolvedMemberName = existingMember.name;
      resolvedBranch = String(body.branch || existingMember.branch || sessionUser.branch || 'Main Branch');
    }

    // Validate optional / structured nominee particulars
    let normalizedNominee = undefined;
    if (body.nominee && body.nominee.name && String(body.nominee.name).trim()) {
      const nom = body.nominee;
      const nomName = String(nom.name).trim();
      const nomRel = String(nom.relationship || nom.relation || '').trim();
      const nomMobile = nom.mobile ? normalizeMobile(String(nom.mobile)) : '';
      const nomNid = nom.nid ? normalizeIdentityId(String(nom.nid)) : '';
      const nomBirthId = nom.birthId ? normalizeIdentityId(String(nom.birthId)) : '';

      if (!nomRel) {
        return NextResponse.json({ error: 'Nominee relationship is required when nominee is entered.' }, { status: 400 });
      }
      if (nomMobile && !isValidMobile(nomMobile)) {
        return NextResponse.json({ error: 'Nominee mobile number must be a valid 11-digit BD number.' }, { status: 400 });
      }
      if (nomNid && !isValidNidOrBirthId(nomNid)) {
        return NextResponse.json({ error: 'Nominee NID must be 10, 13, or 17 digits.' }, { status: 400 });
      }
      if (nomBirthId && !isValidNidOrBirthId(nomBirthId)) {
        return NextResponse.json({ error: 'Nominee Birth ID must be 10, 13, or 17 digits.' }, { status: 400 });
      }

      normalizedNominee = {
        name: nomName,
        relationship: nomRel,
        dateOfBirth: nom.dateOfBirth ? new Date(nom.dateOfBirth) : undefined,
        mobile: nomMobile || undefined,
        nid: nomNid || undefined,
        birthId: nomBirthId || undefined,
        address: String(nom.address || '').trim() || undefined,
        photo: String(nom.photo || '').trim() || undefined,
        signature: String(nom.signature || '').trim() || undefined,
      };
    }

    const openingDate = new Date();
    const freq = (body.installmentFrequency || product?.defaultInstallmentFrequency || 'Monthly') as
      | 'Daily'
      | 'Weekly'
      | 'Monthly'
      | 'One-Time';
    const termMonths = body.termMonths
      ? Number(body.termMonths)
      : product?.defaultTermMonths || (freq === 'Monthly' ? 12 : undefined);

    let maturityDate: Date | undefined = undefined;
    if (termMonths && termMonths > 0) {
      maturityDate = new Date(openingDate);
      maturityDate.setMonth(maturityDate.getMonth() + termMonths);
    }

    const receiptRef = `OPN-${Date.now().toString().slice(-6)}`;
    const initialSchedule = buildInitialSavingsSchedule({
      openingDate,
      installmentAmount,
      count: termMonths || 12,
      frequency: freq,
      openingDeposit,
      openingReceiptNo: receiptRef,
    });

    const initialTransactions =
      openingDeposit > 0
        ? [
            {
              date: openingDate,
              type: 'deposit' as const,
              amount: openingDeposit,
              balance: openingDeposit,
              reference: receiptRef,
              collectedBy: sessionUser.name,
              paymentMethod: String(body.paymentMethod || 'Cash'),
              notes: 'Initial opening deposit upon account activation',
            },
          ]
        : [];

    // Execute atomic creation sequence (with standalone MongoDB fallback if replica set unavailable)
    const executePersistence = async (mongoSession?: mongoose.ClientSession) => {
      let memberDoc;
      if (isNewMemberMode && sanitizedNewMember) {
        memberDoc = await createWithSequentialCode(
          { model: Member, field: 'accountNo', prefix: 'AC-', startAt: 1001, pad: 4 },
          async (memberAccountNo) => {
            const created = await Member.create(
              [
                {
                  ...sanitizedNewMember,
                  accountNo: memberAccountNo,
                  auditHistory: [
                    {
                      editedAt: openingDate,
                      editedBy: sessionUser.name,
                      editedByRole: sessionUser.role,
                      editedById: sessionUser.id,
                      summary: `Registered during ${accountType} Savings Account opening`,
                      changes: [
                        { field: 'accountNo', label: 'Member ID', oldValue: '', newValue: memberAccountNo },
                      ],
                    },
                  ],
                },
              ],
              mongoSession ? { session: mongoSession } : undefined
            );
            return created[0];
          }
        );
        targetMemberId = String(memberDoc._id);
      } else {
        memberDoc = await Member.findByIdAndUpdate(
          targetMemberId,
          { $inc: { totalDeposit: openingDeposit } },
          { new: true, ...(mongoSession ? { session: mongoSession } : {}) }
        );
      }

      const depositDoc = await createWithSequentialCode(
        { model: DepositAccount, field: 'accountNo', prefix: 'DEP-', startAt: 101, pad: 4 },
        async (savingAccountNo) => {
          const created = await DepositAccount.create(
            [
              {
                accountNo: savingAccountNo,
                memberId: targetMemberId,
                memberName: resolvedMemberName,
                productId: product?._id,
                type: accountType,
                currency: 'BDT',
                amount: installmentAmount,
                interestRate,
                interestCalculationMethod:
                  body.interestCalculationMethod || product?.interestCalculationMethod || 'Monthly Minimum Balance',
                interestPostingFrequency:
                  body.interestPostingFrequency || product?.interestPostingFrequency || 'Annually',
                interestPostingDate:
                  body.interestPostingDate || product?.interestPostingDate || '30 June',
                minOpeningBalance,
                minRequiredBalance,
                maxBalance,
                withdrawalRules: body.withdrawalRules || product?.withdrawalRules || 'Per society policy',
                purpose: String(body.purpose || '').trim() || undefined,
                installmentFrequency: freq,
                termMonths,
                openingDate,
                maturityDate,
                status: 'active',
                balance: openingDeposit,
                transactions: initialTransactions,
                nominee: normalizedNominee,
                schedule: initialSchedule,
                branch: resolvedBranch,
                category: String(body.category || accountType),
                percentage: Number(body.percentage) || 0,
                priority: body.priority || 'Normal',
                createdBy: sessionUser.name,
                createdById: sessionUser.id,
              },
            ],
            mongoSession ? { session: mongoSession } : undefined
          );
          return created[0];
        }
      );

      if (openingDeposit > 0) {
        const openingPayMethod = String(body.paymentMethod || 'Cash');
        await Collection.create(
          [
            {
              date: openingDate,
              memberId: targetMemberId,
              memberName: resolvedMemberName,
              accountNo: memberDoc?.accountNo || depositDoc.accountNo,
              branch: resolvedBranch,
              type: 'savings',
              accountId: depositDoc._id,
              amount: openingDeposit,
              collectedBy: sessionUser.name,
              paymentMethod: openingPayMethod,
              reference: receiptRef,
              notes: `Opening deposit for ${depositDoc.accountNo} (${accountType})`,
            },
          ],
          mongoSession ? { session: mongoSession } : undefined
        );

        const cashOrBankHead = await resolveCashOrBankHead(openingPayMethod, mongoSession);
        const liabilityHead = await resolveDepositLiabilityHead(accountType, mongoSession);
        await postBalancedVoucher({
          type: 'receipt',
          date: openingDate,
          entries: [
            {
              accountCode: cashOrBankHead.code,
              accountName: cashOrBankHead.name,
              debit: openingDeposit,
              credit: 0,
              narration: `Opening deposit received (${openingPayMethod}) for ${depositDoc.accountNo}`,
            },
            {
              accountCode: liabilityHead.code,
              accountName: liabilityHead.name,
              debit: 0,
              credit: openingDeposit,
              narration: `${accountType} deposit liability (${depositDoc.accountNo})`,
            },
          ],
          narration: `Savings opening deposit: ${depositDoc.accountNo} (${accountType}) — ${resolvedMemberName}`,
          preparedBy: sessionUser.name,
          makerId: sessionUser.id,
          branch: resolvedBranch,
          status: 'posted',
          sourceModule: 'savings',
          sourceRef: receiptRef,
          memberId: targetMemberId,
          paymentMethod: openingPayMethod,
          session: mongoSession,
        });
      }

      await AuditLog.create(
        [
          {
            userId: sessionUser.id,
            userEmail: sessionUser.email,
            userRole: sessionUser.role,
            action: 'SAVINGS_ACCOUNT_CREATED',
            resource: 'DepositAccount',
            resourceId: String(depositDoc._id),
            outcome: 'success',
            details: `Opened ${accountType} account ${depositDoc.accountNo} for ${resolvedMemberName} (${memberDoc?.accountNo}) with opening balance ৳${openingDeposit}`,
            branch: resolvedBranch,
          },
        ],
        mongoSession ? { session: mongoSession } : undefined
      );

      return { depositDoc, memberDoc };
    };

    let result!: { depositDoc: IDepositAccount; memberDoc: IMember | null };
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        result = await executePersistence(session);
      });
    } catch (txErr) {
      const msg = txErr instanceof Error ? txErr.message : '';
      if (msg.includes('replica set') || msg.includes('Transaction numbers')) {
        result = await executePersistence();
      } else {
        throw txErr;
      }
    } finally {
      await session.endSession();
    }

    return NextResponse.json(
      {
        account: result.depositDoc,
        member: result.memberDoc,
        savingId: result.depositDoc?.accountNo,
        memberCode: result.memberDoc?.accountNo,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to create deposit account';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
