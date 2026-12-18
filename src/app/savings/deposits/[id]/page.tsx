'use client';

import React, { useState, useEffect, use } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { SavingsScheduleViewer } from '@/components/savings/SavingsScheduleViewer';
import { extractMemberInfo } from '@/lib/loan-calculator';
import type { DepositAccount } from '@/types';
import Link from 'next/link';

export default function SavingsAccountDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const resolved = use(params);
  const accountId = resolved?.id;

  const [account, setAccount] = useState<DepositAccount | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!accountId) return;
    fetch(`/api/savings/deposits/${accountId}`, { cache: 'no-store' })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          setErrorMsg(data.error || 'Failed to load savings account.');
          setAccount(null);
        } else {
          setAccount(data.account || null);
        }
      })
      .catch(() => setErrorMsg('Network error loading savings account.'))
      .finally(() => setLoading(false));
  }, [accountId]);

  if (loading) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-64">
          <div className="w-8 h-8 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin" />
        </div>
      </AppLayout>
    );
  }

  if (errorMsg || !account) {
    return (
      <AppLayout>
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <p className="text-rose-600 font-bold text-sm">{errorMsg || 'Savings account not found'}</p>
          <Link href="/savings/deposits" className="inline-block px-4 py-2 bg-slate-800 text-white rounded-lg text-xs font-bold">
            ← Back to Deposit Accounts
          </Link>
        </div>
      </AppLayout>
    );
  }

  const holder = extractMemberInfo(account.memberId, { name: account.memberName });

  return (
    <AppLayout>
      <PageHeader
        title={`Savings Account: ${account.accountNo}`}
        subtitle={`${account.type} (${account.currency || 'BDT'}) • Member: ${holder.name || account.memberName}${holder.accountNo ? ` (${holder.accountNo})` : ''}`}
        breadcrumbs={[
          { label: 'Savings', href: '/savings/deposits' },
          { label: 'Deposit Accounts', href: '/savings/deposits' },
          { label: account.accountNo },
        ]}
        action={
          <div className="flex gap-2">
            {holder.id && (
              <Link
                href={`/members/${holder.id}`}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg"
              >
                Member Profile
              </Link>
            )}
            <Link
              href="/savings/collections"
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg"
            >
              Collect Deposit
            </Link>
          </div>
        }
      />

      <div className="space-y-6">
        {/* Account Overview & Nominee Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-6 card-shadow space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-extrabold text-slate-900 text-sm">Account Terms &amp; Configuration</h3>
              <Badge variant={account.status === 'active' ? 'success' : 'neutral'}>
                {account.status.toUpperCase()}
              </Badge>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <span className="text-slate-400 block text-[10px]">Current Balance</span>
                <span className="font-black text-emerald-700 text-lg font-mono">
                  ৳ {account.balance.toLocaleString()}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">Installment / Deposit</span>
                <span className="font-bold text-slate-900 text-base font-mono">
                  ৳ {account.amount.toLocaleString()}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">Interest / Profit Rate</span>
                <span className="font-bold text-blue-700 text-base">{account.interestRate}% p.a.</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">Calculation Method</span>
                <span className="font-semibold text-slate-800">{account.interestCalculationMethod || 'Standard'}</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">Posting Frequency / Date</span>
                <span className="font-semibold text-slate-800">
                  {account.interestPostingFrequency || 'Annually'}
                  {account.interestPostingDate ? ` (${account.interestPostingDate})` : ''}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">Min Opening / Required</span>
                <span className="font-semibold text-slate-800">
                  ৳ {(account.minOpeningBalance ?? 0).toLocaleString()} / ৳ {(account.minRequiredBalance ?? 0).toLocaleString()}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">Opening Date</span>
                <span className="font-semibold text-slate-800">{new Date(account.openingDate).toLocaleDateString()}</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">Cycle / Term</span>
                <span className="font-semibold text-slate-800">
                  {account.installmentFrequency || 'Monthly'}
                  {account.termMonths ? ` • ${account.termMonths} mos` : ''}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">Branch</span>
                <span className="font-semibold text-slate-800">{account.branch || 'Main Branch'}</span>
              </div>
            </div>

            {account.withdrawalRules && (
              <div className="pt-3 border-t border-slate-100 text-xs">
                <span className="text-slate-400 font-semibold block text-[10px]">Withdrawal Rules</span>
                <span className="text-slate-700 font-medium">{account.withdrawalRules}</span>
              </div>
            )}
            {account.purpose && (
              <div className="text-xs">
                <span className="text-slate-400 font-semibold block text-[10px]">Account Purpose</span>
                <span className="text-slate-700">{account.purpose}</span>
              </div>
            )}
          </div>

          {/* Account Nominee Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-6 card-shadow space-y-3">
            <h3 className="font-extrabold text-slate-900 text-sm border-b border-slate-100 pb-3">
              Linked Account Nominee
            </h3>
            {account.nominee ? (
              <div className="space-y-3 text-xs">
                <div className="flex items-center gap-3">
                  <div className="w-14 h-16 rounded-lg border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center shrink-0 text-slate-400 font-bold">
                    {account.nominee.photo ? (
                      <img src={account.nominee.photo} alt={account.nominee.name} className="w-full h-full object-cover" />
                    ) : (
                      account.nominee.name.slice(0, 2).toUpperCase()
                    )}
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-900 text-sm">{account.nominee.name}</h4>
                    <span className="inline-block px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-bold text-[10px] mt-0.5">
                      {account.nominee.relationship}
                    </span>
                  </div>
                </div>
                <div className="space-y-1 pt-2 border-t border-slate-100">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Mobile:</span>
                    <span className="font-semibold text-slate-800">{account.nominee.mobile || 'N/A'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">NID / Birth ID:</span>
                    <span className="font-mono font-semibold text-slate-800">
                      {account.nominee.nid || account.nominee.birthId || 'N/A'}
                    </span>
                  </div>
                  {account.nominee.address && (
                    <div className="pt-1">
                      <span className="text-slate-400 block">Address:</span>
                      <span className="text-slate-700">{account.nominee.address}</span>
                    </div>
                  )}
                </div>
                {account.nominee.signature && (
                  <div className="pt-2 border-t border-slate-100">
                    <span className="text-[10px] text-slate-400 block mb-1">Nominee Signature</span>
                    <div className="h-12 border border-slate-200 rounded bg-slate-50 flex items-center justify-center p-1">
                      <img src={account.nominee.signature} alt="Nominee Signature" className="max-h-10 object-contain" />
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-400 py-8 text-center">No separate nominee linked to this account.</p>
            )}
          </div>
        </div>

        {/* Interactive Member Savings Schedule Viewer */}
        <SavingsScheduleViewer account={account} />

        {/* Recent Account Transactions Ledger */}
        <div className="bg-white rounded-xl border border-slate-200 p-6 card-shadow space-y-3">
          <h3 className="font-extrabold text-slate-900 text-sm border-b border-slate-100 pb-2">
            Account Transaction History ({account.transactions?.length || 0})
          </h3>
          {!account.transactions || account.transactions.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">No transactions posted on this account yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px]">
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Type</th>
                    <th className="py-2 px-3">Reference</th>
                    <th className="py-2 px-3">Method / Collector</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                    <th className="py-2 px-3 text-right">Running Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {account.transactions.map((tx, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="py-2 px-3 text-slate-600">{new Date(tx.date).toLocaleDateString()}</td>
                      <td className="py-2 px-3">
                        <Badge variant={tx.type === 'withdrawal' ? 'warning' : 'success'}>
                          {tx.type.toUpperCase()}
                        </Badge>
                      </td>
                      <td className="py-2 px-3 font-mono text-slate-700">{tx.reference || 'N/A'}</td>
                      <td className="py-2 px-3 text-slate-600">
                        {[tx.paymentMethod, tx.collectedBy].filter(Boolean).join(' • ') || 'System'}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-slate-900">
                        ৳ {tx.amount.toLocaleString()}
                      </td>
                      <td className="py-2 px-3 text-right font-black text-emerald-700">
                        ৳ {tx.balance.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  );
}
