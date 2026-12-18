import { NextRequest, NextResponse } from 'next/server';
import { getSessionUserFromRequest, hasMinRole } from '@/lib/auth';
import { ALL_ES_INDEX_KEYS, type EsIndexKey } from '@/lib/elasticsearch';
import { esErrorResponse, globalErpSearch } from '@/lib/search-queries';

const ACCOUNTS_ALLOWED_ROLES = [
  'Chairman',
  'Vice Chairman',
  'Secretary',
  'Treasurer',
  'Operations In-Charge',
  'Branch Manager',
  'Super Admin',
  'Back-Office',
];

const APPROVALS_ALLOWED_ROLES = [
  'Secretary',
  'Vice Chairman',
  'Chairman',
  'Super Admin',
  'Loan Committee Head',
  'Director Head',
  'Re-committee Head',
  'Supervisor Committee Head',
  'Employer Head',
  'Supervisor',
  'HR Director',
  'HR',
  'Director',
];

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim();
    const typesParam = (searchParams.get('types') || '').trim();
    const limitPerIndex = Math.min(20, Math.max(1, parseInt(searchParams.get('limit') || '5', 10) || 5));

    if (!q) {
      return NextResponse.json({
        results: [],
        byCategory: {},
        tookMs: 0,
        engine: 'elasticsearch',
      });
    }

    let allowedKeys: EsIndexKey[] = ALL_ES_INDEX_KEYS.filter((k) => {
      if ((k === 'vouchers' || k === 'account_heads') && !ACCOUNTS_ALLOWED_ROLES.includes(sessionUser.role)) {
        return false;
      }
      if (k === 'approvals' && !APPROVALS_ALLOWED_ROLES.includes(sessionUser.role)) {
        return false;
      }
      if (k === 'employees' && !hasMinRole(sessionUser.role, 'Officer')) {
        return false;
      }
      return true;
    });

    if (typesParam) {
      const requested = new Set(typesParam.split(',').map((t) => t.trim() as EsIndexKey));
      allowedKeys = allowedKeys.filter((k) => requested.has(k));
    }

    const searchRes = await globalErpSearch({
      queryText: q,
      allowedKeys,
      limitPerIndex,
    });

    return NextResponse.json({
      ...searchRes,
      query: q,
      engine: 'elasticsearch',
    });
  } catch (err) {
    return esErrorResponse(err);
  }
}
