'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { ImageUploadBox } from '@/components/common/ImageUploadBox';
import { RelationSelect } from '@/components/common/RelationSelect';
import { useAuth } from '@/contexts/AuthContext';
import { hasMinRole } from '@/lib/auth-shared';
import {
  calculateAgeYears,
  isValidEmail,
  isValidMobile,
  isValidNidOrBirthId,
  normalizeIdentityId,
  normalizeMobile,
} from '@/lib/validators';
import { SAVINGS_SCHEDULE_VIEW_OPTIONS } from '@/lib/savings-calculator';
import type { SavingsProduct } from '@/types';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

interface MemberDepositSummary {
  _id: string;
  accountNo: string;
  type: string;
  balance: number;
  status: string;
  openingDate: string;
}

interface SearchedMember {
  _id: string;
  accountNo: string;
  name: string;
  mobile: string;
  nid: string;
  birthId?: string;
  gender?: string;
  dateOfBirth?: string;
  occupation?: string;
  presentAddress?: string;
  address?: string;
  branch: string;
  category: string;
  status: string;
  photo?: string;
  totalDeposit: number;
  accounts?: MemberDepositSummary[];
}

const inputClass =
  'w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-300';

export default function CreateSavingsAccountPage() {
  const router = useRouter();
  const { user } = useAuth();
  const canOverrideProductRules = user ? hasMinRole(user.role, 'Branch Manager') : false;

  const [mode, setMode] = useState<'existing' | 'new_member'>('existing');
  const [products, setProducts] = useState<SavingsProduct[]>([]);
  const [branches, setBranches] = useState<string[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);

  // Existing Member Search (§6.1)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchedMember[]>([]);
  const [searchingMember, setSearchingMember] = useState(false);
  const [selectedMember, setSelectedMember] = useState<SearchedMember | null>(null);
  const [memberDeposits, setMemberDeposits] = useState<MemberDepositSummary[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);

  // New Member Registration Form (§6.2)
  const [newMemberForm, setNewMemberForm] = useState({
    name: '',
    gender: '',
    fatherName: '',
    motherName: '',
    dateOfBirth: '',
    maritalStatus: '',
    nid: '',
    birthId: '',
    mobile: '',
    email: '',
    occupation: '',
    presentAddress: '',
    permanentAddress: '',
    sameAsPresent: false,
    branch: '',
    photo: '',
  });

  // Account Configuration (§6.3)
  const [accountForm, setAccountForm] = useState({
    productId: '',
    type: '',
    currency: 'BDT' as const,
    interestRate: '0',
    interestCalculationMethod: 'Monthly Minimum Balance',
    interestPostingFrequency: 'Annually',
    interestPostingDate: '',
    minOpeningBalance: '0',
    minRequiredBalance: '0',
    maxBalance: '',
    withdrawalRules: '',
    openingBalance: '',
    amount: '',
    installmentFrequency: 'Monthly' as 'Daily' | 'Weekly' | 'Monthly' | 'One-Time',
    termMonths: '12',
    paymentMethod: 'Cash',
    purpose: '',
    branch: '',
    priority: 'Normal' as 'High' | 'Medium' | 'Low' | 'Normal',
  });

  // Nominee Details (§6.4)
  const [nomineeForm, setNomineeForm] = useState({
    name: '',
    relationship: '',
    dateOfBirth: '',
    mobile: '',
    nid: '',
    birthId: '',
    address: '',
    photo: '',
    signature: '',
  });

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const applyProductToForm = (p: SavingsProduct) => {
    setAccountForm((f) => ({
      ...f,
      productId: String(p._id || ''),
      type: p.name,
      currency: 'BDT',
      interestRate: String(p.interestRate),
      interestCalculationMethod: p.interestCalculationMethod,
      interestPostingFrequency: p.interestPostingFrequency,
      interestPostingDate: p.interestPostingDate || '',
      minOpeningBalance: String(p.minOpeningBalance),
      minRequiredBalance: String(p.minRequiredBalance),
      maxBalance: p.maxBalance ? String(p.maxBalance) : '',
      withdrawalRules: p.withdrawalRules || '',
      openingBalance: String(p.minOpeningBalance),
      amount: String(p.minOpeningBalance),
      installmentFrequency: p.defaultInstallmentFrequency || 'Monthly',
      termMonths: p.defaultTermMonths ? String(p.defaultTermMonths) : p.defaultInstallmentFrequency === 'One-Time' ? '' : '12',
    }));
  };

  useEffect(() => {
    Promise.all([
      fetch('/api/savings/types', { cache: 'no-store' }).then((r) => r.json()),
      fetch('/api/settings/branches').then((r) => r.json()),
    ])
      .then(([prodData, branchData]) => {
        const activeProducts: SavingsProduct[] = (prodData.products || []).filter(
          (p: SavingsProduct) => p.status !== 'inactive'
        );
        const branchNames: string[] = (branchData.branches || []).map((b: { name: string }) => b.name);

        setProducts(activeProducts);
        setBranches(branchNames);

        if (branchNames.length > 0) {
          setNewMemberForm((m) => ({ ...m, branch: m.branch || branchNames[0] }));
          setAccountForm((a) => ({ ...a, branch: a.branch || branchNames[0] }));
        }
        if (activeProducts.length > 0) {
          applyProductToForm(activeProducts[0]);
        }
      })
      .finally(() => setLoadingInit(false));
  }, []);

  // Debounced search for Existing Member (§6.1)
  useEffect(() => {
    if (mode !== 'existing' || selectedMember) {
      setSearchResults([]);
      return;
    }
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setSearchingMember(true);
      try {
        const res = await fetch(`/api/members/search?q=${encodeURIComponent(q)}&status=all`);
        if (res.ok) {
          const data = await res.json();
          setSearchResults(data.members || []);
        }
      } finally {
        setSearchingMember(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [searchQuery, mode, selectedMember]);

  const handleSelectExistingMember = async (member: SearchedMember) => {
    setSelectedMember(member);
    setSearchQuery(`${member.name} (${member.accountNo})`);
    setSearchResults([]);
    setAccountForm((f) => ({ ...f, branch: member.branch || f.branch }));
    setLoadingAccounts(true);
    try {
      const res = await fetch(`/api/members/${member._id}`, { cache: 'no-store' });
      const data = await res.json();
      setMemberDeposits(data.deposits || []);
      if (data.member) {
        setSelectedMember(data.member);
      }
    } finally {
      setLoadingAccounts(false);
    }
  };

  const selectedProduct = useMemo(
    () => products.find((p) => String(p._id) === accountForm.productId) || products.find((p) => p.name === accountForm.type),
    [products, accountForm.productId, accountForm.type]
  );

  // Check duplicate active policy
  const duplicateActiveAccount = useMemo(() => {
    if (mode !== 'existing' || !selectedMember || !selectedProduct || selectedProduct.allowDuplicatePerMember) {
      return null;
    }
    return memberDeposits.find(
      (d) => d.status === 'active' && d.type.toLowerCase() === selectedProduct.name.toLowerCase()
    ) || null;
  }, [mode, selectedMember, selectedProduct, memberDeposits]);

  // Share Capital prerequisite (only if configured on the chosen product)
  const missingSharePrerequisite = useMemo(() => {
    if (!selectedProduct?.requiresShareAccount) return false;
    if (selectedProduct.name.toLowerCase().includes('share capital')) return false;
    if (mode === 'new_member') return true;
    if (!selectedMember) return false;
    return !memberDeposits.some(
      (d) => d.status === 'active' && d.type.toLowerCase().includes('share capital')
    );
  }, [mode, selectedMember, selectedProduct, memberDeposits]);

  // Age check calculation
  const existingMemberAge = useMemo(() => {
    if (!selectedMember?.dateOfBirth) return null;
    return calculateAgeYears(selectedMember.dateOfBirth);
  }, [selectedMember]);

  const newMemberAge = useMemo(() => {
    if (!newMemberForm.dateOfBirth) return null;
    return calculateAgeYears(newMemberForm.dateOfBirth);
  }, [newMemberForm.dateOfBirth]);

  const isUnderAgeBlocked =
    (mode === 'new_member' && newMemberAge !== null && newMemberAge < 18) ||
    (mode === 'existing' && existingMemberAge !== null && existingMemberAge < 18);

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!accountForm.type) {
      setErrorMsg('Please select an Account Type from configured products.');
      return;
    }

    if (mode === 'existing') {
      if (!selectedMember) {
        setErrorMsg('Please search and select an existing active member.');
        return;
      }
      if (selectedMember.status !== 'active') {
        setErrorMsg(`Selected member is "${selectedMember.status}". Only active members may open savings accounts.`);
        return;
      }
      if (existingMemberAge !== null && existingMemberAge < 18) {
        setErrorMsg(`Member ${selectedMember.name} is under 18 years (${existingMemberAge} yrs) and is ineligible.`);
        return;
      }
      if (duplicateActiveAccount) {
        setErrorMsg(
          `Duplicate Account Blocked: ${selectedMember.name} already has an active ${selectedProduct?.name} account (${duplicateActiveAccount.accountNo}).`
        );
        return;
      }
    } else {
      // New Member strict KYC + 18+ validation
      const nm = newMemberForm;
      if (
        !nm.name.trim() ||
        !nm.gender ||
        !nm.fatherName.trim() ||
        !nm.dateOfBirth ||
        (!nm.nid.trim() && !nm.birthId.trim()) ||
        !nm.mobile.trim() ||
        !nm.presentAddress.trim() ||
        !nm.photo
      ) {
        setErrorMsg(
          'Please fill all required (*) New Member fields including Gender, Date of Birth, NID/Birth ID, Mobile, Present Address, and Member Photograph.'
        );
        return;
      }
      if (newMemberAge === null || newMemberAge < 18) {
        setErrorMsg(
          `Age Eligibility Failed: Members below 18 years cannot open a savings account (current age: ${newMemberAge ?? 'unknown'}).`
        );
        return;
      }
      if (!isValidMobile(nm.mobile)) {
        setErrorMsg('Please enter a valid 11-digit Bangladesh mobile number (013–019xxxxxxxx).');
        return;
      }
      if (nm.nid.trim() && !isValidNidOrBirthId(nm.nid)) {
        setErrorMsg('National ID (NID) must be 10, 13, or 17 digits.');
        return;
      }
      if (nm.birthId.trim() && !isValidNidOrBirthId(nm.birthId)) {
        setErrorMsg('Birth Registration ID must be 10, 13, or 17 digits.');
        return;
      }
      if (!isValidEmail(nm.email)) {
        setErrorMsg('Please enter a valid email address.');
        return;
      }
    }

    const minOpening = Number(accountForm.minOpeningBalance) || 0;
    const openingBal = Number(accountForm.openingBalance || 0);
    const installmentAmt = Number(accountForm.amount || openingBal || 0);
    const maxBal = accountForm.maxBalance ? Number(accountForm.maxBalance) : undefined;

    if (!Number.isFinite(openingBal) || openingBal < minOpening) {
      setErrorMsg(
        `Opening Deposit (৳ ${openingBal.toLocaleString()}) must meet or exceed the Minimum Opening Balance (৳ ${minOpening.toLocaleString()}).`
      );
      return;
    }
    if (!Number.isFinite(installmentAmt) || installmentAmt <= 0) {
      setErrorMsg('Regular Deposit / Installment Amount must be greater than zero.');
      return;
    }
    if (maxBal && openingBal > maxBal) {
      setErrorMsg(`Opening Deposit exceeds Maximum Balance limit (৳ ${maxBal.toLocaleString()}).`);
      return;
    }

    if (nomineeForm.name.trim()) {
      if (!nomineeForm.relationship.trim()) {
        setErrorMsg('Please select the Nominee’s relationship to the member.');
        return;
      }
      if (nomineeForm.mobile.trim() && !isValidMobile(nomineeForm.mobile)) {
        setErrorMsg('Nominee mobile number must be a valid 11-digit Bangladesh number.');
        return;
      }
      if (nomineeForm.nid.trim() && !isValidNidOrBirthId(nomineeForm.nid)) {
        setErrorMsg('Nominee NID must be 10, 13, or 17 digits.');
        return;
      }
      if (nomineeForm.birthId.trim() && !isValidNidOrBirthId(nomineeForm.birthId)) {
        setErrorMsg('Nominee Birth ID must be 10, 13, or 17 digits.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        mode: mode === 'existing' ? 'existing_member' : 'new_member',
        memberId: mode === 'existing' ? selectedMember?._id : undefined,
        newMember:
          mode === 'new_member'
            ? {
                name: newMemberForm.name.trim(),
                gender: newMemberForm.gender,
                fatherName: newMemberForm.fatherName.trim(),
                motherName: newMemberForm.motherName.trim(),
                dateOfBirth: newMemberForm.dateOfBirth,
                maritalStatus: newMemberForm.maritalStatus,
                nid: newMemberForm.nid.trim() ? normalizeIdentityId(newMemberForm.nid) : '',
                birthId: newMemberForm.birthId.trim() ? normalizeIdentityId(newMemberForm.birthId) : '',
                mobile: normalizeMobile(newMemberForm.mobile),
                email: newMemberForm.email.trim(),
                occupation: newMemberForm.occupation.trim(),
                presentAddress: newMemberForm.presentAddress.trim(),
                permanentAddress: newMemberForm.sameAsPresent
                  ? newMemberForm.presentAddress.trim()
                  : newMemberForm.permanentAddress.trim(),
                branch: newMemberForm.branch || accountForm.branch || branches[0] || 'Main Branch',
                photo: newMemberForm.photo,
              }
            : undefined,
        productId: accountForm.productId || undefined,
        type: accountForm.type,
        currency: 'BDT',
        openingBalance: openingBal,
        amount: installmentAmt,
        interestRate: Number(accountForm.interestRate) || 0,
        interestCalculationMethod: accountForm.interestCalculationMethod,
        interestPostingFrequency: accountForm.interestPostingFrequency,
        interestPostingDate: accountForm.interestPostingDate,
        minOpeningBalance: minOpening,
        minRequiredBalance: Number(accountForm.minRequiredBalance) || 0,
        maxBalance: maxBal,
        withdrawalRules: accountForm.withdrawalRules,
        installmentFrequency: accountForm.installmentFrequency,
        termMonths: accountForm.termMonths ? Number(accountForm.termMonths) : undefined,
        paymentMethod: accountForm.paymentMethod,
        purpose: accountForm.purpose.trim(),
        branch:
          mode === 'new_member'
            ? newMemberForm.branch || accountForm.branch || branches[0] || 'Main Branch'
            : accountForm.branch || selectedMember?.branch || branches[0] || 'Main Branch',
        priority: accountForm.priority,
        nominee: nomineeForm.name.trim()
          ? {
              name: nomineeForm.name.trim(),
              relationship: nomineeForm.relationship.trim(),
              dateOfBirth: nomineeForm.dateOfBirth || undefined,
              mobile: nomineeForm.mobile ? normalizeMobile(nomineeForm.mobile) : undefined,
              nid: nomineeForm.nid ? normalizeIdentityId(nomineeForm.nid) : undefined,
              birthId: nomineeForm.birthId ? normalizeIdentityId(nomineeForm.birthId) : undefined,
              address: nomineeForm.address.trim() || undefined,
              photo: nomineeForm.photo || undefined,
              signature: nomineeForm.signature || undefined,
            }
          : undefined,
      };

      const res = await fetch('/api/savings/deposits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to save savings account.');
        return;
      }

      alert(
        `Savings Account ${data.savingId || ''} created successfully${
          data.memberCode ? ` (Member ID: ${data.memberCode})` : ''
        }!`
      );
      router.push(`/savings/deposits?created=${encodeURIComponent(data.savingId || '')}`);
    } catch {
      setErrorMsg('Network error while creating savings account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppLayout>
      <PageHeader
        title="Create New Savings Account"
        subtitle="Open a BDT savings account for an existing member or register an eligible (18+) member and open their savings book in one workflow."
        breadcrumbs={[
          { label: 'Savings', href: '/savings/deposits' },
          { label: 'New Account' },
        ]}
        action={
          <div className="flex gap-2">
            <Link
              href="/savings/types"
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg flex items-center gap-1.5"
            >
              <i className="fa-solid fa-sliders"></i>
              Product Config
            </Link>
            <Link
              href="/savings/deposits/schedules"
              className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs rounded-lg border border-indigo-200 flex items-center gap-1.5"
            >
              <i className="fa-solid fa-calendar-days"></i>
              Savings Schedules
            </Link>
          </div>
        }
      />

      {loadingInit ? (
        <div className="flex items-center justify-center h-64">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <form onSubmit={handleSaveAccount} className="max-w-5xl mx-auto space-y-6">
          {errorMsg && (
            <div className="p-4 bg-rose-50 border border-rose-300 text-rose-800 rounded-xl text-xs font-bold flex items-start gap-2.5">
              <i className="fa-solid fa-circle-exclamation text-rose-600 text-base mt-0.5"></i>
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Step 1: Member Mode Selection */}
          <div className="bg-white rounded-xl border border-slate-200 p-6 card-shadow space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-extrabold text-slate-900 text-sm">1. Member Selection or Registration</h3>
                <p className="text-[11px] text-slate-500">
                  Member ID (<span className="font-mono">AC-...</span>) and Saving Account ID (
                  <span className="font-mono">DEP-...</span>) are generated and tracked independently.
                </p>
              </div>
              <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setMode('existing');
                    setErrorMsg('');
                  }}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-bold transition-all ${
                    mode === 'existing' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Select Existing Member
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('new_member');
                    setErrorMsg('');
                  }}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-bold transition-all ${
                    mode === 'new_member' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  + Register New Member
                </button>
              </div>
            </div>

            {mode === 'existing' ? (
              <div className="space-y-4">
                {!selectedMember ? (
                  <div className="relative">
                    <label className="block font-bold text-slate-700 mb-1 text-xs">
                      Search Existing Member by Member ID, Name, Mobile, or NID / Birth ID *
                    </label>
                    <div className="relative">
                      <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Type Member ID (AC-1001), full name, 017..., or NID/Birth ID..."
                        className="w-full pl-9 pr-9 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-400"
                      />
                      {searchingMember && (
                        <i className="fa-solid fa-spinner fa-spin absolute right-3 top-1/2 -translate-y-1/2 text-blue-600 text-xs"></i>
                      )}
                    </div>

                    {searchQuery.trim().length > 0 && (
                      <div className="mt-1.5 border border-slate-200 rounded-xl bg-white shadow-lg max-h-64 overflow-y-auto divide-y divide-slate-100">
                        {searchResults.length === 0 ? (
                          <div className="p-4 text-center text-xs text-slate-500 space-y-2">
                            <p>{searchingMember ? 'Searching member registry...' : 'No matching member found.'}</p>
                            {!searchingMember && (
                              <button
                                type="button"
                                onClick={() => setMode('new_member')}
                                className="px-3 py-1 bg-emerald-600 text-white rounded-md font-bold text-[11px]"
                              >
                                Register New Member Instead
                              </button>
                            )}
                          </div>
                        ) : (
                          searchResults.map((m) => (
                            <button
                              key={m._id}
                              type="button"
                              onClick={() => handleSelectExistingMember(m)}
                              className="w-full p-3 text-left hover:bg-blue-50/70 transition-colors flex items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-9 h-9 rounded-full bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0 font-bold text-slate-500 text-xs">
                                  {m.photo ? (
                                    <img src={m.photo} alt={m.name} className="w-full h-full object-cover" />
                                  ) : (
                                    m.name.slice(0, 2).toUpperCase()
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold text-slate-900 text-xs">{m.name}</span>
                                    <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-100">
                                      {m.accountNo}
                                    </span>
                                    <Badge variant={m.status === 'active' ? 'success' : 'warning'}>{m.status}</Badge>
                                  </div>
                                  <p className="text-[11px] text-slate-500 truncate">
                                    Mobile: {m.mobile} • NID: {m.nid} {m.birthId ? `• Birth ID: ${m.birthId}` : ''} • {m.branch}
                                  </p>
                                </div>
                              </div>
                              <span className="text-xs font-bold text-emerald-700 shrink-0">
                                ৳ {(m.totalDeposit || 0).toLocaleString()}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Retrieved Existing Member Profile */}
                    <div className="p-4 bg-blue-50/60 border border-blue-200 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                      <div className="flex items-center gap-3.5">
                        <div className="w-14 h-14 rounded-xl bg-white border-2 border-blue-300 overflow-hidden flex items-center justify-center shrink-0 font-bold text-blue-700">
                          {selectedMember.photo ? (
                            <img src={selectedMember.photo} alt={selectedMember.name} className="w-full h-full object-cover" />
                          ) : (
                            selectedMember.name.slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <div className="space-y-1 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="font-extrabold text-slate-900 text-sm">{selectedMember.name}</h4>
                            <span className="font-mono text-xs font-bold bg-blue-600 text-white px-2 py-0.5 rounded">
                              {selectedMember.accountNo}
                            </span>
                            <Badge variant={selectedMember.status === 'active' ? 'success' : 'warning'}>
                              {selectedMember.status.toUpperCase()}
                            </Badge>
                          </div>
                          <p className="text-slate-600 text-[11px]">
                            Mobile: <strong>{selectedMember.mobile}</strong> • NID/Birth ID:{' '}
                            <strong className="font-mono">{selectedMember.nid || selectedMember.birthId}</strong> • Branch:{' '}
                            <strong>{selectedMember.branch}</strong>
                          </p>
                          {(selectedMember.presentAddress || selectedMember.address) && (
                            <p className="text-slate-500 text-[11px]">
                              Address: {selectedMember.presentAddress || selectedMember.address}
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMember(null);
                          setSearchQuery('');
                          setMemberDeposits([]);
                        }}
                        className="px-3 py-1.5 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-lg text-xs font-bold shrink-0"
                      >
                        Change Member
                      </button>
                    </div>

                    {existingMemberAge !== null && existingMemberAge < 18 && (
                      <div className="p-3 bg-rose-50 border border-rose-300 rounded-lg text-xs text-rose-800 font-bold">
                        Age Restriction: {selectedMember.name} is {existingMemberAge} years old. Members below 18 are not eligible to open a savings account.
                      </div>
                    )}

                    {/* Member Existing Savings Accounts & Statuses */}
                    <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                          <i className="fa-solid fa-piggy-bank text-emerald-600"></i>
                          Existing Savings &amp; Deposit Accounts ({loadingAccounts ? '...' : memberDeposits.length})
                        </h4>
                        <span className="text-[11px] font-semibold text-slate-500">
                          Duplicate check applies automatically to selected account type
                        </span>
                      </div>
                      {loadingAccounts ? (
                        <p className="text-xs text-slate-400">Checking existing accounts...</p>
                      ) : memberDeposits.length === 0 ? (
                        <p className="text-xs text-slate-500">No existing savings accounts held by this member yet.</p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                          {memberDeposits.map((acc) => (
                            <div
                              key={acc._id}
                              className="p-2.5 bg-white border border-slate-200 rounded-lg text-xs flex flex-wrap items-center justify-between gap-2"
                            >
                              <div>
                                <Link
                                  href={`/savings/deposits/${acc._id}`}
                                  className="font-mono font-bold text-blue-600 hover:underline block"
                                >
                                  {acc.accountNo}
                                </Link>
                                <span className="font-semibold text-slate-800 text-[11px]">{acc.type}</span>
                              </div>
                              <div className="text-right">
                                <span className="font-black text-emerald-700 block">
                                  ৳ {acc.balance.toLocaleString()}
                                </span>
                                <Badge variant={acc.status === 'active' ? 'success' : 'neutral'}>{acc.status}</Badge>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* Register New Member & Open Account Form (§6.2) */
              <div className="space-y-4 text-xs">
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex flex-wrap items-center justify-between gap-2">
                  <span className="text-emerald-900 font-semibold">
                    <i className="fa-solid fa-id-card mr-1.5 text-emerald-600"></i>
                    Auto-generated IDs on Save: <strong>Member ID</strong> (<span className="font-mono">AC-XXXX</span>) &amp; separate <strong>Saving ID</strong> (<span className="font-mono">DEP-XXXX</span>).
                  </span>
                  {newMemberAge !== null && (
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-bold text-[11px] ${
                        newMemberAge >= 18 ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                      }`}
                    >
                      Calculated Age: {newMemberAge} yrs {newMemberAge >= 18 ? '(Eligible 18+)' : '(Ineligible < 18)'}
                    </span>
                  )}
                </div>

                {newMemberAge !== null && newMemberAge < 18 && (
                  <div className="p-3 bg-rose-50 border border-rose-300 rounded-lg text-xs text-rose-800 font-bold">
                    Ineligible Applicant: Members below 18 years are strictly prohibited from opening a savings account under current cooperative policy.
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Member Full Name *</label>
                    <input
                      type="text"
                      placeholder="Full legal name"
                      className={inputClass}
                      value={newMemberForm.name}
                      onChange={(e) => setNewMemberForm((f) => ({ ...f, name: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Gender *</label>
                    <select
                      className={inputClass}
                      value={newMemberForm.gender}
                      onChange={(e) => setNewMemberForm((f) => ({ ...f, gender: e.target.value }))}
                    >
                      <option value="">-- Select Gender --</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Date of Birth * (Min Age 18)</label>
                    <input
                      type="date"
                      className={inputClass}
                      value={newMemberForm.dateOfBirth}
                      onChange={(e) => setNewMemberForm((f) => ({ ...f, dateOfBirth: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Father / Husband Name *</label>
                    <input
                      type="text"
                      placeholder="Father's or Husband's name"
                      className={inputClass}
                      value={newMemberForm.fatherName}
                      onChange={(e) => setNewMemberForm((f) => ({ ...f, fatherName: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Mother Name</label>
                    <input
                      type="text"
                      placeholder="Mother's full name"
                      className={inputClass}
                      value={newMemberForm.motherName}
                      onChange={(e) => setNewMemberForm((f) => ({ ...f, motherName: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Marital Status</label>
                    <select
                      className={inputClass}
                      value={newMemberForm.maritalStatus}
                      onChange={(e) => setNewMemberForm((f) => ({ ...f, maritalStatus: e.target.value }))}
                    >
                      <option value="">-- Select --</option>
                      <option value="Single">Single</option>
                      <option value="Married">Married</option>
                      <option value="Widowed">Widowed</option>
                      <option value="Divorced">Divorced</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">NID / National ID *</label>
                    <input
                      type="text"
                      placeholder="10, 13, or 17 digit NID"
                      className={inputClass}
                      value={newMemberForm.nid}
                      onChange={(e) => setNewMemberForm((f) => ({ ...f, nid: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Birth Registration ID</label>
                    <input
                      type="text"
                      placeholder="17 digit Birth ID (optional if NID entered)"
                      className={inputClass}
                      value={newMemberForm.birthId}
                      onChange={(e) => setNewMemberForm((f) => ({ ...f, birthId: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Mobile Number *</label>
                    <input
                      type="text"
                      placeholder="017xxxxxxxx"
                      className={inputClass}
                      value={newMemberForm.mobile}
                      onChange={(e) => setNewMemberForm((f) => ({ ...f, mobile: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Email Address</label>
                    <input
                      type="email"
                      placeholder="member@example.com"
                      className={inputClass}
                      value={newMemberForm.email}
                      onChange={(e) => setNewMemberForm((f) => ({ ...f, email: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Occupation</label>
                    <input
                      type="text"
                      placeholder="e.g. Trader, Farmer, Salaried"
                      className={inputClass}
                      value={newMemberForm.occupation}
                      onChange={(e) => setNewMemberForm((f) => ({ ...f, occupation: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Branch *</label>
                    <select
                      className={inputClass}
                      value={newMemberForm.branch}
                      onChange={(e) => setNewMemberForm((f) => ({ ...f, branch: e.target.value }))}
                    >
                      {branches.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Present Address *</label>
                    <textarea
                      rows={2}
                      placeholder="Current residential address"
                      className={inputClass}
                      value={newMemberForm.presentAddress}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewMemberForm((f) => ({
                          ...f,
                          presentAddress: val,
                          permanentAddress: f.sameAsPresent ? val : f.permanentAddress,
                        }));
                      }}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-700">Permanent Address</label>
                      <label className="flex items-center gap-1 text-[10px] text-slate-500 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newMemberForm.sameAsPresent}
                          onChange={(e) =>
                            setNewMemberForm((f) => ({
                              ...f,
                              sameAsPresent: e.target.checked,
                              permanentAddress: e.target.checked ? f.presentAddress : f.permanentAddress,
                            }))
                          }
                        />
                        Same as present
                      </label>
                    </div>
                    <textarea
                      rows={2}
                      placeholder="Permanent address"
                      className={inputClass}
                      disabled={newMemberForm.sameAsPresent}
                      value={newMemberForm.permanentAddress}
                      onChange={(e) => setNewMemberForm((f) => ({ ...f, permanentAddress: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="max-w-xs">
                  <ImageUploadBox
                    label="Account Owner Photograph *"
                    value={newMemberForm.photo}
                    onChange={(val) => setNewMemberForm((f) => ({ ...f, photo: val }))}
                    aspectRatio="square"
                    helperText="Photo must belong strictly to the account owner."
                  />
                </div>
              </div>
            )}
          </div>

          {/* Step 2: Account Configuration (§6.3) */}
          <div className="bg-white rounded-xl border border-slate-200 p-6 card-shadow space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-extrabold text-slate-900 text-sm">2. Savings Account Configuration</h3>
                <p className="text-[11px] text-slate-500">
                  Defaults load automatically from admin-configured Savings Products (BDT only).
                </p>
              </div>
              <span className="px-2.5 py-1 bg-blue-50 text-blue-700 font-mono font-bold text-[11px] rounded-md border border-blue-200">
                Currency: BDT (৳) Only
              </span>
            </div>

            {duplicateActiveAccount && (
              <div className="p-3.5 bg-rose-50 border-2 border-rose-300 rounded-xl text-rose-800 font-bold flex items-center gap-2">
                <i className="fa-solid fa-ban text-rose-600 text-base"></i>
                <span>
                  Duplicate Policy Notice: {selectedMember?.name} already holds an active {selectedProduct?.name} account ({duplicateActiveAccount.accountNo}). Select a different account type.
                </span>
              </div>
            )}

            {missingSharePrerequisite && (
              <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 font-semibold flex items-center gap-2">
                <i className="fa-solid fa-triangle-exclamation text-amber-600 text-base"></i>
                <span>
                  Selected product requires an active Share Capital account first. Switch Account Type to Share Capital or choose a general product.
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Account Type *</label>
                <select
                  className={inputClass}
                  value={accountForm.productId}
                  onChange={(e) => {
                    const p = products.find((x) => String(x._id) === e.target.value);
                    if (p) applyProductToForm(p);
                  }}
                >
                  {products.map((p) => (
                    <option key={String(p._id || p.code)} value={String(p._id || '')}>
                      {p.name} ({p.interestRate}% p.a. • Min ৳{p.minOpeningBalance.toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Account Currency</label>
                <input type="text" readOnly value="BDT — Bangladesh Taka" className={`${inputClass} bg-slate-100 text-slate-600`} />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Branch *</label>
                <select
                  className={inputClass}
                  value={mode === 'new_member' ? newMemberForm.branch || accountForm.branch : accountForm.branch}
                  onChange={(e) => setAccountForm((f) => ({ ...f, branch: e.target.value }))}
                  disabled={mode === 'new_member'}
                >
                  {branches.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Interest / Profit Rate (%)</label>
                <input
                  type="number"
                  step="0.1"
                  readOnly={!canOverrideProductRules}
                  className={`${inputClass} ${!canOverrideProductRules ? 'bg-slate-100 text-slate-600' : ''}`}
                  value={accountForm.interestRate}
                  onChange={(e) => setAccountForm((f) => ({ ...f, interestRate: e.target.value }))}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Interest Calculation Method</label>
                <input
                  type="text"
                  readOnly={!canOverrideProductRules}
                  className={`${inputClass} ${!canOverrideProductRules ? 'bg-slate-100 text-slate-600' : ''}`}
                  value={accountForm.interestCalculationMethod}
                  onChange={(e) => setAccountForm((f) => ({ ...f, interestCalculationMethod: e.target.value }))}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Interest Posting Frequency</label>
                <input
                  type="text"
                  readOnly={!canOverrideProductRules}
                  className={`${inputClass} ${!canOverrideProductRules ? 'bg-slate-100 text-slate-600' : ''}`}
                  value={accountForm.interestPostingFrequency}
                  onChange={(e) => setAccountForm((f) => ({ ...f, interestPostingFrequency: e.target.value }))}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Interest Posting Date</label>
                <input
                  type="text"
                  readOnly={!canOverrideProductRules}
                  className={`${inputClass} ${!canOverrideProductRules ? 'bg-slate-100 text-slate-600' : ''}`}
                  value={accountForm.interestPostingDate}
                  onChange={(e) => setAccountForm((f) => ({ ...f, interestPostingDate: e.target.value }))}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Minimum Opening Balance (৳)</label>
                <input
                  type="number"
                  readOnly={!canOverrideProductRules}
                  className={`${inputClass} ${!canOverrideProductRules ? 'bg-slate-100 text-slate-600' : ''}`}
                  value={accountForm.minOpeningBalance}
                  onChange={(e) => setAccountForm((f) => ({ ...f, minOpeningBalance: e.target.value }))}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Minimum Required Balance (৳)</label>
                <input
                  type="number"
                  readOnly={!canOverrideProductRules}
                  className={`${inputClass} ${!canOverrideProductRules ? 'bg-slate-100 text-slate-600' : ''}`}
                  value={accountForm.minRequiredBalance}
                  onChange={(e) => setAccountForm((f) => ({ ...f, minRequiredBalance: e.target.value }))}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Maximum Balance Cap (৳)</label>
                <input
                  type="number"
                  readOnly={!canOverrideProductRules}
                  placeholder="No limit"
                  className={`${inputClass} ${!canOverrideProductRules ? 'bg-slate-100 text-slate-600' : ''}`}
                  value={accountForm.maxBalance}
                  onChange={(e) => setAccountForm((f) => ({ ...f, maxBalance: e.target.value }))}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Opening Deposit Amount (৳) *</label>
                <input
                  type="number"
                  min={Number(accountForm.minOpeningBalance) || 0}
                  className={inputClass}
                  value={accountForm.openingBalance}
                  onChange={(e) => setAccountForm((f) => ({ ...f, openingBalance: e.target.value }))}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Installment / Regular Amount (৳) *</label>
                <input
                  type="number"
                  min={1}
                  className={inputClass}
                  value={accountForm.amount}
                  onChange={(e) => setAccountForm((f) => ({ ...f, amount: e.target.value }))}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Schedule Frequency</label>
                <select
                  className={inputClass}
                  value={accountForm.installmentFrequency}
                  onChange={(e) =>
                    setAccountForm((f) => ({
                      ...f,
                      installmentFrequency: e.target.value as 'Daily' | 'Weekly' | 'Monthly' | 'One-Time',
                    }))
                  }
                >
                  <option value="Monthly">Monthly</option>
                  <option value="Daily">Daily</option>
                  <option value="Weekly">Weekly</option>
                  <option value="One-Time">One-Time</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Initial Schedule Term (Months)</label>
                <select
                  className={inputClass}
                  value={accountForm.termMonths}
                  onChange={(e) => setAccountForm((f) => ({ ...f, termMonths: e.target.value }))}
                >
                  <option value="">Open-Ended / Default</option>
                  {SAVINGS_SCHEDULE_VIEW_OPTIONS.map((n) => (
                    <option key={n} value={String(n)}>
                      {n} Installments / Months
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Opening Payment Mode</label>
                <select
                  className={inputClass}
                  value={accountForm.paymentMethod}
                  onChange={(e) => setAccountForm((f) => ({ ...f, paymentMethod: e.target.value }))}
                >
                  <option value="Cash">Cash</option>
                  <option value="bKash">bKash</option>
                  <option value="Nagad">Nagad</option>
                  <option value="Rocket">Rocket</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Withdrawal Rules</label>
                <input
                  type="text"
                  readOnly={!canOverrideProductRules}
                  className={`${inputClass} ${!canOverrideProductRules ? 'bg-slate-100 text-slate-600' : ''}`}
                  value={accountForm.withdrawalRules}
                  onChange={(e) => setAccountForm((f) => ({ ...f, withdrawalRules: e.target.value }))}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Account Purpose / Description</label>
                <input
                  type="text"
                  placeholder="e.g. Family emergency reserve / Child education"
                  className={inputClass}
                  value={accountForm.purpose}
                  onChange={(e) => setAccountForm((f) => ({ ...f, purpose: e.target.value }))}
                />
              </div>
            </div>
          </div>

          {/* Step 3: Nominee Details (§6.4) */}
          <div className="bg-white rounded-xl border border-slate-200 p-6 card-shadow space-y-4 text-xs">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="font-extrabold text-slate-900 text-sm">3. Account Nominee Particulars</h3>
              <p className="text-[11px] text-slate-500">
                Linked directly to this specific Savings Account record.
              </p>
            </div>

            <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-lg text-[11px] text-blue-900 flex items-start gap-2">
              <i className="fa-solid fa-circle-info text-blue-600 mt-0.5"></i>
              <span>
                <strong>Policy Clarification Note:</strong> Specification §6.4 references nominee signature rules for applicants under 18, while §6.2 prohibits members below 18 years from opening savings accounts. Both strict 18+ eligibility enforcement and full nominee signature/photo capture are active here.
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nominee Full Name</label>
                <input
                  type="text"
                  placeholder="Beneficiary full name"
                  className={inputClass}
                  value={nomineeForm.name}
                  onChange={(e) => setNomineeForm((f) => ({ ...f, name: e.target.value }))}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Relationship</label>
                <RelationSelect
                  className={inputClass}
                  value={nomineeForm.relationship}
                  onChange={(val) => setNomineeForm((f) => ({ ...f, relationship: val }))}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Date of Birth</label>
                <input
                  type="date"
                  className={inputClass}
                  value={nomineeForm.dateOfBirth}
                  onChange={(e) => setNomineeForm((f) => ({ ...f, dateOfBirth: e.target.value }))}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Mobile Number</label>
                <input
                  type="text"
                  placeholder="017xxxxxxxx"
                  className={inputClass}
                  value={nomineeForm.mobile}
                  onChange={(e) => setNomineeForm((f) => ({ ...f, mobile: e.target.value }))}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">NID / National ID</label>
                <input
                  type="text"
                  placeholder="10, 13, or 17 digits"
                  className={inputClass}
                  value={nomineeForm.nid}
                  onChange={(e) => setNomineeForm((f) => ({ ...f, nid: e.target.value }))}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Birth Registration ID</label>
                <input
                  type="text"
                  placeholder="Optional Birth ID"
                  className={inputClass}
                  value={nomineeForm.birthId}
                  onChange={(e) => setNomineeForm((f) => ({ ...f, birthId: e.target.value }))}
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Nominee Address</label>
              <input
                type="text"
                placeholder="Nominee residential address"
                className={inputClass}
                value={nomineeForm.address}
                onChange={(e) => setNomineeForm((f) => ({ ...f, address: e.target.value }))}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <ImageUploadBox
                label="Nominee Photograph"
                value={nomineeForm.photo}
                onChange={(val) => setNomineeForm((f) => ({ ...f, photo: val }))}
                aspectRatio="square"
                helperText="Nominee passport photograph."
              />
              <ImageUploadBox
                label="Nominee Signature"
                value={nomineeForm.signature}
                onChange={(val) => setNomineeForm((f) => ({ ...f, signature: val }))}
                aspectRatio="wide"
                helperText="Specimen signature of nominee."
              />
            </div>
          </div>

          {/* Step 4: Save Account (§6.5) */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 card-shadow flex flex-col sm:flex-row justify-between items-center gap-3">
            <div className="text-xs text-slate-600">
              <span className="font-bold text-slate-800 block">Ready to Activate Savings Account?</span>
              <span className="text-[11px] text-slate-500">
                Saves {mode === 'new_member' ? 'new member + ' : ''}account configuration, nominee, schedule, and opening deposit transaction atomically.
              </span>
            </div>
            <div className="flex gap-3 shrink-0">
              <button
                type="button"
                onClick={() => router.push('/savings/deposits')}
                className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  submitting ||
                  isUnderAgeBlocked ||
                  Boolean(duplicateActiveAccount) ||
                  missingSharePrerequisite
                }
                className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-xs shadow-sm disabled:opacity-50"
              >
                {submitting ? 'Saving Account...' : 'Save Account'}
              </button>
            </div>
          </div>
        </form>
      )}
    </AppLayout>
  );
}
