import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import AccountHead from '@/models/AccountHead';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest, hasMinRole } from '@/lib/auth';
import { ensureDefaultChartOfAccounts } from '@/lib/accounting';
import { esErrorResponse, orderDocsByEsIds, searchIndexIds } from '@/lib/search-queries';

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    await connectDB();
    await ensureDefaultChartOfAccounts();
    const { searchParams } = new URL(req.url);
    const rawGroup = (searchParams.get('group') || '').trim();
    const search = (searchParams.get('search') || '').trim();
    const VALID_GROUPS = ['Asset', 'Liability', 'Equity', 'Income', 'Expense'] as const;
    const validGroup = VALID_GROUPS.includes(rawGroup as (typeof VALID_GROUPS)[number])
      ? (rawGroup as (typeof VALID_GROUPS)[number])
      : undefined;

    if (search) {
      const esRes = await searchIndexIds('account_heads', {
        queryText: search,
        exactTerms: { group: validGroup },
        size: 250,
      });
      const rawAccounts = esRes.ids.length
        ? await AccountHead.find({ _id: { $in: esRes.ids } }).lean()
        : [];
      const accounts = orderDocsByEsIds(rawAccounts, esRes.ids);
      return NextResponse.json({
        accounts,
        searchMeta: { engine: 'elasticsearch', total: esRes.total, tookMs: esRes.tookMs },
      });
    }

    const query = validGroup ? { group: validGroup } : {};
    const accounts = await AccountHead.find(query).sort({ code: 1 }).lean();
    return NextResponse.json({ accounts });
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
    if (!hasMinRole(sessionUser.role, 'Treasurer')) {
      return NextResponse.json(
        { error: 'Forbidden — Treasurer or higher role required to create account heads.' },
        { status: 403 }
      );
    }

    await connectDB();
    await ensureDefaultChartOfAccounts();

    const body = await req.json();
    const code = String(body.code || '').trim();
    const name = String(body.name || '').trim();
    const rawGroup = String(body.group || '').trim();
    const VALID_GROUPS = ['Asset', 'Liability', 'Equity', 'Income', 'Expense'] as const;
    const type = body.type === 'control' ? 'control' : 'detail';
    const parentCode = body.parentCode ? String(body.parentCode).trim() : undefined;

    if (!code || !name || !VALID_GROUPS.includes(rawGroup as (typeof VALID_GROUPS)[number])) {
      return NextResponse.json(
        { error: 'Valid code, account name, and group (Asset/Liability/Equity/Income/Expense) are required.' },
        { status: 400 }
      );
    }
    const group = rawGroup as (typeof VALID_GROUPS)[number];

    const exists = await AccountHead.findOne({ code }).lean();
    if (exists) {
      return NextResponse.json(
        { error: `Account Head with code "${code}" already exists (${exists.name}).` },
        { status: 409 }
      );
    }

    const account = await AccountHead.create({
      code,
      name,
      group,
      type,
      parentCode,
      balance: 0,
      status: 'active',
      isSystem: false,
    });

    await AuditLog.create({
      userId: sessionUser.id,
      userEmail: sessionUser.email,
      userRole: sessionUser.role,
      action: 'COA_ACCOUNT_CREATED',
      resource: 'AccountHead',
      resourceId: String(account._id),
      outcome: 'success',
      details: `Created GL Account Head ${code} — ${name} (${group}, ${type})`,
      branch: sessionUser.branch,
    });

    return NextResponse.json({ account }, { status: 201 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to create account head';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (!hasMinRole(sessionUser.role, 'Treasurer')) {
      return NextResponse.json(
        { error: 'Forbidden — Treasurer or higher role required to modify account heads.' },
        { status: 403 }
      );
    }

    await connectDB();
    const body = await req.json();
    const { id, name, status, parentCode } = body;
    if (!id) {
      return NextResponse.json({ error: 'Account Head id is required.' }, { status: 400 });
    }

    const account = await AccountHead.findById(id);
    if (!account) {
      return NextResponse.json({ error: 'Account Head not found.' }, { status: 404 });
    }

    if (name && String(name).trim()) account.name = String(name).trim();
    if (status === 'active' || status === 'inactive') {
      if (account.isSystem && status === 'inactive') {
        return NextResponse.json(
          { error: 'System control/GL accounts cannot be deactivated.' },
          { status: 400 }
        );
      }
      account.status = status;
    }
    if (parentCode !== undefined) {
      account.parentCode = parentCode ? String(parentCode).trim() : undefined;
    }

    await account.save();

    await AuditLog.create({
      userId: sessionUser.id,
      userEmail: sessionUser.email,
      userRole: sessionUser.role,
      action: 'COA_ACCOUNT_UPDATED',
      resource: 'AccountHead',
      resourceId: String(account._id),
      outcome: 'success',
      details: `Updated GL Account Head ${account.code} — ${account.name} (${account.status})`,
      branch: sessionUser.branch,
    });

    return NextResponse.json({ account });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to update account head';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
