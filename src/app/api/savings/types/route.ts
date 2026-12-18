import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/db';
import SavingsProduct from '@/models/SavingsProduct';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest, hasMinRole } from '@/lib/auth';
import { createWithSequentialCode } from '@/lib/sequence';

const DEFAULT_SAVINGS_PRODUCTS = [
  {
    code: 'SP-SAV',
    name: 'Savings',
    currency: 'BDT' as const,
    interestRate: 6.0,
    interestCalculationMethod: 'Monthly Minimum Balance' as const,
    interestPostingFrequency: 'Annually' as const,
    interestPostingDate: '30 June',
    minOpeningBalance: 500,
    minRequiredBalance: 500,
    withdrawalRules: 'Anytime (while maintaining minimum required balance of ৳500)',
    defaultInstallmentFrequency: 'Monthly' as const,
    maturityLabel: 'No Maturity',
    targetMembers: 'All Members',
    allowDuplicatePerMember: false,
    requiresShareAccount: false,
    description: 'General cooperative savings account with flexible anytime withdrawals.',
    status: 'active' as const,
  },
  {
    code: 'SP-DFS',
    name: 'DFS',
    currency: 'BDT' as const,
    interestRate: 7.5,
    interestCalculationMethod: 'Daily Balance' as const,
    interestPostingFrequency: 'Monthly' as const,
    interestPostingDate: 'Last Day of Month',
    minOpeningBalance: 100,
    minRequiredBalance: 100,
    withdrawalRules: 'Anytime with prior branch notification',
    defaultInstallmentFrequency: 'Daily' as const,
    maturityLabel: 'Flexible Ongoing',
    targetMembers: 'All Members',
    allowDuplicatePerMember: false,
    requiresShareAccount: false,
    description: 'Deposit Fund Scheme supporting frequent doorstep savings deposits.',
    status: 'active' as const,
  },
  {
    code: 'SP-SDPS',
    name: 'SDPS',
    currency: 'BDT' as const,
    interestRate: 9.5,
    interestCalculationMethod: 'Monthly Minimum Balance' as const,
    interestPostingFrequency: 'On Maturity' as const,
    interestPostingDate: 'Maturity Date',
    minOpeningBalance: 500,
    minRequiredBalance: 500,
    withdrawalRules: 'Withdrawable on maturity or early closure with board approval',
    defaultInstallmentFrequency: 'Monthly' as const,
    defaultTermMonths: 60,
    maturityLabel: '12 to 84 Months',
    targetMembers: 'All Members',
    allowDuplicatePerMember: true,
    requiresShareAccount: false,
    description: 'Special Deposit Pension Scheme with fixed monthly deposits and maturity profit.',
    status: 'active' as const,
  },
  {
    code: 'SP-DLY',
    name: 'Daily Savings',
    currency: 'BDT' as const,
    interestRate: 7.5,
    interestCalculationMethod: 'Daily Balance' as const,
    interestPostingFrequency: 'Monthly' as const,
    interestPostingDate: 'Last Day of Month',
    minOpeningBalance: 100,
    minRequiredBalance: 100,
    withdrawalRules: 'Anytime keeping minimum balance',
    defaultInstallmentFrequency: 'Daily' as const,
    maturityLabel: 'Daily Flexible',
    targetMembers: 'Traders & Shopkeepers',
    allowDuplicatePerMember: false,
    requiresShareAccount: false,
    description: 'Doorstep daily collection savings product for regular savers.',
    status: 'active' as const,
  },
  {
    code: 'SP-DPS',
    name: 'Monthly DPS',
    currency: 'BDT' as const,
    interestRate: 9.0,
    interestCalculationMethod: 'Monthly Minimum Balance' as const,
    interestPostingFrequency: 'Annually' as const,
    interestPostingDate: 'Maturity / Anniversary',
    minOpeningBalance: 500,
    minRequiredBalance: 500,
    withdrawalRules: 'Subject to scheme tenure maturity',
    defaultInstallmentFrequency: 'Monthly' as const,
    defaultTermMonths: 36,
    maturityLabel: '12 to 84 Months',
    targetMembers: 'All Members',
    allowDuplicatePerMember: true,
    requiresShareAccount: false,
    description: 'Long-term monthly installment Deposit Pension Scheme.',
    status: 'active' as const,
  },
  {
    code: 'SP-FDR',
    name: 'Fixed Deposit (FDR)',
    currency: 'BDT' as const,
    interestRate: 11.5,
    interestCalculationMethod: 'Fixed Maturity' as const,
    interestPostingFrequency: 'On Maturity' as const,
    interestPostingDate: 'Maturity Date',
    minOpeningBalance: 10000,
    minRequiredBalance: 10000,
    withdrawalRules: 'Premature encashment reduces profit rate per policy',
    defaultInstallmentFrequency: 'One-Time' as const,
    defaultTermMonths: 24,
    maturityLabel: '1 to 5 Years',
    targetMembers: 'Term Investors',
    allowDuplicatePerMember: true,
    requiresShareAccount: false,
    description: 'Lump-sum fixed-term deposit certificate.',
    status: 'active' as const,
  },
  {
    code: 'SP-SHC',
    name: 'Share Capital',
    currency: 'BDT' as const,
    interestRate: 12.0,
    interestCalculationMethod: 'Average Daily Balance' as const,
    interestPostingFrequency: 'Annually' as const,
    interestPostingDate: 'AGM Dividend Declaration',
    minOpeningBalance: 1000,
    minRequiredBalance: 1000,
    withdrawalRules: 'Non-withdrawable while cooperative membership remains active',
    defaultInstallmentFrequency: 'One-Time' as const,
    maturityLabel: 'Permanent Equity',
    targetMembers: 'All Members',
    allowDuplicatePerMember: false,
    requiresShareAccount: false,
    description: 'Cooperative society member ownership share equity account.',
    status: 'active' as const,
  },
];

async function ensureDefaultProducts() {
  const count = await SavingsProduct.countDocuments();
  if (count === 0) {
    await SavingsProduct.insertMany(DEFAULT_SAVINGS_PRODUCTS);
  }
}

export async function GET() {
  try {
    await connectDB();
    await ensureDefaultProducts();
    const products = await SavingsProduct.find().sort({ code: 1, name: 1 }).lean();
    return NextResponse.json({ products });
  } catch (err) {
    console.error('[GET /api/savings/types] Error:', err);
    return NextResponse.json({ error: 'Failed to load savings products' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!hasMinRole(sessionUser.role, 'Branch Manager')) {
      return NextResponse.json(
        { error: 'Forbidden — Manager / Treasurer / Secretary role or higher required to configure savings products.' },
        { status: 403 }
      );
    }

    await connectDB();
    const body = await req.json();

    const name = String(body.name || '').trim();
    if (!name) {
      return NextResponse.json({ error: 'Product / Account Type name is required.' }, { status: 400 });
    }
    if (body.currency && body.currency !== 'BDT') {
      return NextResponse.json({ error: 'Only Bangladesh Taka (BDT) currency is supported.' }, { status: 400 });
    }

    const interestRate = Number(body.interestRate);
    const minOpeningBalance = Number(body.minOpeningBalance ?? 0);
    const minRequiredBalance = Number(body.minRequiredBalance ?? minOpeningBalance);
    const maxBalance = body.maxBalance !== undefined && body.maxBalance !== '' ? Number(body.maxBalance) : undefined;

    if (!Number.isFinite(interestRate) || interestRate < 0) {
      return NextResponse.json({ error: 'Interest rate must be a non-negative number.' }, { status: 400 });
    }
    if (!Number.isFinite(minOpeningBalance) || minOpeningBalance < 0 || !Number.isFinite(minRequiredBalance) || minRequiredBalance < 0) {
      return NextResponse.json({ error: 'Minimum balances must be valid non-negative amounts.' }, { status: 400 });
    }
    if (maxBalance !== undefined && (!Number.isFinite(maxBalance) || maxBalance < minOpeningBalance)) {
      return NextResponse.json({ error: 'Maximum balance must be >= Minimum opening balance.' }, { status: 400 });
    }

    const payload = {
      name,
      currency: 'BDT' as const,
      interestRate,
      interestCalculationMethod: body.interestCalculationMethod || 'Monthly Minimum Balance',
      interestPostingFrequency: body.interestPostingFrequency || 'Annually',
      interestPostingDate: String(body.interestPostingDate || '30 June').trim(),
      minOpeningBalance,
      minRequiredBalance,
      maxBalance,
      withdrawalRules: String(body.withdrawalRules || 'Anytime keeping minimum balance').trim(),
      defaultInstallmentFrequency: body.defaultInstallmentFrequency || 'Monthly',
      defaultTermMonths: body.defaultTermMonths ? Number(body.defaultTermMonths) : undefined,
      maturityLabel: String(body.maturityLabel || 'No Maturity').trim(),
      targetMembers: String(body.targetMembers || 'All Members').trim(),
      allowDuplicatePerMember: body.allowDuplicatePerMember !== false,
      requiresShareAccount: Boolean(body.requiresShareAccount),
      description: String(body.description || '').trim(),
      status: body.status === 'inactive' ? ('inactive' as const) : ('active' as const),
    };

    const existing = await SavingsProduct.findOne({ name: { $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } });
    if (existing) {
      return NextResponse.json({ error: `A savings product named "${name}" already exists.` }, { status: 409 });
    }

    const product = body.code
      ? await SavingsProduct.create({ ...payload, code: String(body.code).toUpperCase().trim() })
      : await createWithSequentialCode(
          { model: SavingsProduct, field: 'code', prefix: 'SP-', startAt: 101, pad: 3 },
          (code) => SavingsProduct.create({ ...payload, code })
        );

    await AuditLog.create({
      userId: sessionUser.id,
      userEmail: sessionUser.email,
      userRole: sessionUser.role,
      action: 'SAVINGS_PRODUCT_CREATED',
      resource: 'SavingsProduct',
      resourceId: String(product._id),
      outcome: 'success',
      details: `Configured savings product "${product.name}" (${product.code}) — ${product.interestRate}% BDT`,
      branch: sessionUser.branch,
    });

    return NextResponse.json({ product }, { status: 201 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to create savings product';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!hasMinRole(sessionUser.role, 'Branch Manager')) {
      return NextResponse.json(
        { error: 'Forbidden — Manager role or higher required to update savings product rules.' },
        { status: 403 }
      );
    }

    await connectDB();
    const body = await req.json();
    const id = String(body._id || body.id || '');
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'Valid product ID is required.' }, { status: 400 });
    }

    const product = await SavingsProduct.findById(id);
    if (!product) {
      return NextResponse.json({ error: 'Savings product not found.' }, { status: 404 });
    }

    if (body.currency && body.currency !== 'BDT') {
      return NextResponse.json({ error: 'Only Bangladesh Taka (BDT) currency is supported.' }, { status: 400 });
    }

    if (body.name !== undefined) product.name = String(body.name).trim();
    if (body.interestRate !== undefined) {
      const rate = Number(body.interestRate);
      if (!Number.isFinite(rate) || rate < 0) {
        return NextResponse.json({ error: 'Interest rate must be >= 0.' }, { status: 400 });
      }
      product.interestRate = rate;
    }
    if (body.interestCalculationMethod) product.interestCalculationMethod = body.interestCalculationMethod;
    if (body.interestPostingFrequency) product.interestPostingFrequency = body.interestPostingFrequency;
    if (body.interestPostingDate !== undefined) product.interestPostingDate = String(body.interestPostingDate).trim();
    if (body.minOpeningBalance !== undefined) product.minOpeningBalance = Math.max(0, Number(body.minOpeningBalance) || 0);
    if (body.minRequiredBalance !== undefined) product.minRequiredBalance = Math.max(0, Number(body.minRequiredBalance) || 0);
    if (body.maxBalance !== undefined) {
      product.maxBalance = body.maxBalance === '' || body.maxBalance === null ? undefined : Number(body.maxBalance);
    }
    if (body.withdrawalRules !== undefined) product.withdrawalRules = String(body.withdrawalRules).trim();
    if (body.defaultInstallmentFrequency) product.defaultInstallmentFrequency = body.defaultInstallmentFrequency;
    if (body.defaultTermMonths !== undefined) {
      product.defaultTermMonths = body.defaultTermMonths === '' || body.defaultTermMonths === null ? undefined : Number(body.defaultTermMonths);
    }
    if (body.maturityLabel !== undefined) product.maturityLabel = String(body.maturityLabel).trim();
    if (body.targetMembers !== undefined) product.targetMembers = String(body.targetMembers).trim();
    if (body.allowDuplicatePerMember !== undefined) product.allowDuplicatePerMember = Boolean(body.allowDuplicatePerMember);
    if (body.requiresShareAccount !== undefined) product.requiresShareAccount = Boolean(body.requiresShareAccount);
    if (body.description !== undefined) product.description = String(body.description).trim();
    if (body.status === 'active' || body.status === 'inactive') product.status = body.status;

    await product.save();

    await AuditLog.create({
      userId: sessionUser.id,
      userEmail: sessionUser.email,
      userRole: sessionUser.role,
      action: 'SAVINGS_PRODUCT_UPDATED',
      resource: 'SavingsProduct',
      resourceId: String(product._id),
      outcome: 'success',
      details: `Updated savings product "${product.name}" (${product.code})`,
      branch: sessionUser.branch,
    });

    return NextResponse.json({ product });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to update savings product';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
