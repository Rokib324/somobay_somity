'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';

interface AccountHeadRow {
  _id: string;
  code: string;
  name: string;
  group: 'Asset' | 'Liability' | 'Equity' | 'Income' | 'Expense';
  type: string;
  balance: number;
}

const GROUP_DEFS: Array<{
  code: string;
  group: 'Asset' | 'Liability' | 'Equity' | 'Income' | 'Expense';
  name: string;
  statementType: string;
}> = [
  { code: '1000', group: 'Asset', name: 'Assets', statementType: 'Balance Sheet' },
  { code: '2000', group: 'Liability', name: 'Liabilities', statementType: 'Balance Sheet' },
  { code: '3000', group: 'Equity', name: 'Equity / Capital', statementType: 'Balance Sheet' },
  { code: '4000', group: 'Income', name: 'Revenue / Income', statementType: 'Profit & Loss' },
  { code: '5000', group: 'Expense', name: 'Operating Expenses', statementType: 'Profit & Loss' },
];

export default function AccountGroupPage() {
  const [accounts, setAccounts] = useState<AccountHeadRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/accounts/chart-of-accounts')
      .then((res) => res.json())
      .then((data) => setAccounts(data.accounts || []))
      .catch(() => setAccounts([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AppLayout>
      <PageHeader
        title="Account Groups Structure"
        subtitle="Live GL group balances and active ledger head counts from the Chart of Accounts."
        breadcrumbs={[{ label: 'Accounts', href: '/accounts' }, { label: 'Account Group' }]}
      />

      {loading ? (
        <div className="flex items-center justify-center h-48">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {GROUP_DEFS.map((grp) => {
            const detailHeads = accounts.filter((a) => a.group === grp.group && a.type === 'detail');
            const totalBalance = Math.round(detailHeads.reduce((s, a) => s + (a.balance || 0), 0) * 100) / 100;
            return (
              <Link
                key={grp.code}
                href={`/accounts/description`}
                className="bg-white rounded-xl border border-slate-200 p-5 card-shadow hover:border-blue-400 transition-all space-y-4"
              >
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-[10px] font-bold text-blue-600 uppercase tracking-widest bg-blue-50 px-2 py-0.5 rounded">
                      Group {grp.code}
                    </span>
                    <h3 className="text-lg font-bold text-slate-800 mt-1">{grp.name}</h3>
                  </div>
                  <span className="text-xs text-slate-400 font-medium">{grp.statementType}</span>
                </div>
                <div className="pt-3 border-t border-slate-100 flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-medium">{detailHeads.length} Active Ledger Heads</span>
                  <span className="font-extrabold text-slate-900 text-sm">৳ {totalBalance.toLocaleString()}</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </AppLayout>
  );
}
