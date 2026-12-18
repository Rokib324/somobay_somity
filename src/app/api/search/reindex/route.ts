import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import AuditLog from '@/models/AuditLog';
import Member from '@/models/Member';
import DepositAccount from '@/models/DepositAccount';
import LoanAccount from '@/models/LoanAccount';
import Voucher from '@/models/Voucher';
import WithdrawalRequest from '@/models/WithdrawalRequest';
import Collection from '@/models/Collection';
import AdvanceCollection from '@/models/AdvanceCollection';
import Employee from '@/models/Employee';
import Approval from '@/models/Approval';
import AccountHead from '@/models/AccountHead';
import { getSessionUserFromRequest } from '@/lib/auth';
import { checkElasticsearchHealth, ALL_ES_INDEX_KEYS, type EsIndexKey } from '@/lib/elasticsearch';
import { reindexAllToElasticsearch } from '@/lib/search-sync';
import { esErrorResponse } from '@/lib/search-queries';

const ADMIN_REINDEX_ROLES = ['Chairman', 'Super Admin', 'Vice Chairman', 'Treasurer', 'Secretary'];

async function getMongoCounts(): Promise<Record<EsIndexKey, number>> {
  const [
    members,
    deposit_accounts,
    loan_accounts,
    vouchers,
    withdrawal_requests,
    collections,
    advance_collections,
    employees,
    approvals,
    account_heads,
  ] = await Promise.all([
    Member.countDocuments(),
    DepositAccount.countDocuments(),
    LoanAccount.countDocuments(),
    Voucher.countDocuments(),
    WithdrawalRequest.countDocuments(),
    Collection.countDocuments(),
    AdvanceCollection.countDocuments(),
    Employee.countDocuments(),
    Approval.countDocuments(),
    AccountHead.countDocuments(),
  ]);

  return {
    members,
    deposit_accounts,
    loan_accounts,
    vouchers,
    withdrawal_requests,
    collections,
    advance_collections,
    employees,
    approvals,
    account_heads,
  };
}

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }

    await connectDB();
    const [health, mongoCounts] = await Promise.all([
      checkElasticsearchHealth(),
      getMongoCounts(),
    ]);

    return NextResponse.json({
      health,
      mongoCounts,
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
    if (!ADMIN_REINDEX_ROLES.includes(sessionUser.role)) {
      return NextResponse.json(
        { error: 'Forbidden — Chairman, Vice Chairman, Secretary, or Treasurer required to manage Elasticsearch indices.' },
        { status: 403 }
      );
    }

    await connectDB();
    const body = await req.json().catch(() => ({}));
    const onlyKeyRaw = body.onlyKey ? String(body.onlyKey) : undefined;
    const onlyKey =
      onlyKeyRaw && ALL_ES_INDEX_KEYS.includes(onlyKeyRaw as EsIndexKey)
        ? (onlyKeyRaw as EsIndexKey)
        : undefined;
    const recreate = Boolean(body.recreate);

    const results = await reindexAllToElasticsearch({ onlyKey, recreate });
    const [health, mongoCounts] = await Promise.all([
      checkElasticsearchHealth(),
      getMongoCounts(),
    ]);

    await AuditLog.create({
      userId: sessionUser.id,
      userEmail: sessionUser.email,
      userRole: sessionUser.role,
      action: 'ELASTICSEARCH_REINDEX',
      resource: 'Elasticsearch',
      resourceId: onlyKey || 'ALL',
      outcome: 'success',
      details: `Executed Elasticsearch reindex (${onlyKey || 'ALL indices'}, recreate=${recreate})`,
      branch: sessionUser.branch,
    });

    return NextResponse.json({
      success: true,
      results,
      health,
      mongoCounts,
    });
  } catch (err) {
    return esErrorResponse(err);
  }
}
