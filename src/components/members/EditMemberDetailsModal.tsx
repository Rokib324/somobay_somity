'use client';

import React, { useState, useEffect } from 'react';
import { Modal } from '@/components/ui/Modal';
import { ImageUploadBox } from '@/components/common/ImageUploadBox';
import { RelationSelect } from '@/components/common/RelationSelect';
import { useAuth } from '@/contexts/AuthContext';
import { hasMinRole } from '@/lib/auth-shared';
import {
  isValidMobile,
  isValidNidOrBirthId,
  isValidEmail,
  normalizeMobile,
  normalizeIdentityId,
} from '@/lib/validators';
import type { Member, Nominee, Guarantor } from '@/types';

interface EditMemberDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  member: Member;
  onUpdated: (updated: Member) => void;
  onRefresh?: () => Promise<void> | void;
}

interface SearchMemberHit {
  _id: string;
  accountNo: string;
  name: string;
  mobile: string;
  nid: string;
  address?: string;
  presentAddress?: string;
  occupation?: string;
  photo?: string;
  signature?: string;
  branch?: string;
}

export function EditMemberDetailsModal({
  isOpen,
  onClose,
  member,
  onUpdated,
  onRefresh,
}: EditMemberDetailsModalProps) {
  const { user } = useAuth();
  const canChangeStatus = user ? hasMinRole(user.role, 'Branch Manager') : false;

  const [activeTab, setActiveTab] = useState<'personal' | 'contact' | 'biometrics' | 'nominee' | 'guarantor'>('personal');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [branches, setBranches] = useState<string[]>([]);
  const [categories, setCategories] = useState<string[]>([]);

  // Core Personal & Identification Form state
  const [name, setName] = useState(member.name || '');
  const [fatherName, setFatherName] = useState(member.fatherName || '');
  const [motherName, setMotherName] = useState(member.motherName || '');
  const [spouseName, setSpouseName] = useState(member.spouseName || '');
  const [gender, setGender] = useState(member.gender || '');
  const [maritalStatus, setMaritalStatus] = useState(member.maritalStatus || '');
  const [dateOfBirth, setDateOfBirth] = useState(
    member.dateOfBirth ? String(member.dateOfBirth).slice(0, 10) : ''
  );
  const [occupation, setOccupation] = useState(member.occupation || '');
  const [nid, setNid] = useState(member.nid || '');
  const [birthId, setBirthId] = useState(member.birthId || '');
  const [category, setCategory] = useState(member.category || '');
  const [branch, setBranch] = useState(member.branch || '');
  const [status, setStatus] = useState<Member['status']>(member.status || 'pending');

  // Contact & Address Form state
  const [mobile, setMobile] = useState(member.mobile || '');
  const [phone, setPhone] = useState(member.phone || '');
  const [email, setEmail] = useState(member.email || '');
  const [presentAddress, setPresentAddress] = useState(member.presentAddress || member.address || '');
  const [permanentAddress, setPermanentAddress] = useState(member.permanentAddress || '');

  // Biometrics Form state
  const [photo, setPhoto] = useState(member.photo || '');
  const [signature, setSignature] = useState(member.signature || '');

  // Nominee Form state
  const [nominee, setNominee] = useState<Nominee>({
    name: member.nominee?.name || '',
    relation: member.nominee?.relation || '',
    percentage: member.nominee?.percentage ?? 100,
    nid: member.nominee?.nid || '',
    phone: member.nominee?.phone || '',
    photo: member.nominee?.photo || member.nominee?.picture || '',
    signature: member.nominee?.signature || '',
    dateOfBirth: member.nominee?.dateOfBirth ? String(member.nominee.dateOfBirth).slice(0, 10) : '',
    address: member.nominee?.address || '',
    occupation: member.nominee?.occupation || '',
  });

  // Guarantor Form state + Member Search
  const [guarantor, setGuarantor] = useState<Guarantor>({
    memberId: member.guarantor?.memberId || '',
    accountNo: member.guarantor?.accountNo || '',
    name: member.guarantor?.name || '',
    relation: member.guarantor?.relation || '',
    nid: member.guarantor?.nid || '',
    phone: member.guarantor?.phone || '',
    address: member.guarantor?.address || '',
    occupation: member.guarantor?.occupation || '',
    photo: member.guarantor?.photo || '',
    signature: member.guarantor?.signature || '',
    status: member.guarantor?.status || 'Active Guarantor',
  });
  const [guarantorSearch, setGuarantorSearch] = useState('');
  const [guarantorResults, setGuarantorResults] = useState<SearchMemberHit[]>([]);
  const [searchingGuarantor, setSearchingGuarantor] = useState(false);

  // Sync form state whenever modal opens or member updates
  useEffect(() => {
    if (!isOpen || !member) return;
    setErrorMsg('');
    setName(member.name || '');
    setFatherName(member.fatherName || '');
    setMotherName(member.motherName || '');
    setSpouseName(member.spouseName || '');
    setGender(member.gender || '');
    setMaritalStatus(member.maritalStatus || '');
    setDateOfBirth(member.dateOfBirth ? String(member.dateOfBirth).slice(0, 10) : '');
    setOccupation(member.occupation || '');
    setNid(member.nid || '');
    setBirthId(member.birthId || '');
    setCategory(member.category || '');
    setBranch(member.branch || '');
    setStatus(member.status || 'pending');

    setMobile(member.mobile || '');
    setPhone(member.phone || '');
    setEmail(member.email || '');
    setPresentAddress(member.presentAddress || member.address || '');
    setPermanentAddress(member.permanentAddress || '');

    setPhoto(member.photo || '');
    setSignature(member.signature || '');

    setNominee({
      name: member.nominee?.name || '',
      relation: member.nominee?.relation || '',
      percentage: member.nominee?.percentage ?? 100,
      nid: member.nominee?.nid || '',
      phone: member.nominee?.phone || '',
      photo: member.nominee?.photo || member.nominee?.picture || '',
      signature: member.nominee?.signature || '',
      dateOfBirth: member.nominee?.dateOfBirth ? String(member.nominee.dateOfBirth).slice(0, 10) : '',
      address: member.nominee?.address || '',
      occupation: member.nominee?.occupation || '',
    });

    setGuarantor({
      memberId: member.guarantor?.memberId || '',
      accountNo: member.guarantor?.accountNo || '',
      name: member.guarantor?.name || '',
      relation: member.guarantor?.relation || '',
      nid: member.guarantor?.nid || '',
      phone: member.guarantor?.phone || '',
      address: member.guarantor?.address || '',
      occupation: member.guarantor?.occupation || '',
      photo: member.guarantor?.photo || '',
      signature: member.guarantor?.signature || '',
      status: member.guarantor?.status || 'Active Guarantor',
    });
    setGuarantorSearch('');
    setGuarantorResults([]);
  }, [isOpen, member]);

  // Load branches & categories once
  useEffect(() => {
    if (!isOpen) return;
    fetch('/api/settings/branches')
      .then(r => r.json())
      .then(d => {
        const names = (d.branches ?? []).map((b: { name: string }) => b.name);
        if (names.length) setBranches(names);
      })
      .catch(() => {});

    fetch('/api/members/categories')
      .then(r => r.json())
      .then(d => {
        const names = (d.categories ?? []).map((c: { name: string }) => c.name);
        if (names.length) setCategories(names);
      })
      .catch(() => {});
  }, [isOpen]);

  // Live member search for personal guarantor
  useEffect(() => {
    if (!guarantorSearch.trim()) {
      setGuarantorResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearchingGuarantor(true);
      try {
        const excludeId = member._id || member.id || '';
        const res = await fetch(
          `/api/members/search?q=${encodeURIComponent(guarantorSearch)}&excludeId=${encodeURIComponent(excludeId)}`
        );
        const data = await res.json();
        setGuarantorResults(data.members ?? []);
      } catch {
        setGuarantorResults([]);
      } finally {
        setSearchingGuarantor(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [guarantorSearch, member._id, member.id]);

  const handleSelectGuarantorMember = (m: SearchMemberHit) => {
    setGuarantor({
      memberId: m._id,
      accountNo: m.accountNo,
      name: m.name,
      relation: guarantor.relation || 'Cooperative Member',
      nid: m.nid,
      phone: m.mobile,
      address: m.presentAddress || m.address || '',
      occupation: m.occupation || '',
      photo: m.photo || '',
      signature: m.signature || '',
      status: 'Verified Member Guarantor',
    });
    setGuarantorSearch('');
    setGuarantorResults([]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    // Client-side validation
    if (!name.trim() || !fatherName.trim() || !motherName.trim()) {
      setErrorMsg('Full Name, Father Name, and Mother Name are required.');
      setActiveTab('personal');
      return;
    }
    const normMobile = normalizeMobile(mobile);
    if (!isValidMobile(normMobile)) {
      setErrorMsg('Please enter a valid 11-digit mobile number (e.g. 017XXXXXXXX).');
      setActiveTab('contact');
      return;
    }
    if (phone && !isValidMobile(phone)) {
      setErrorMsg('Secondary contact number must be a valid 11-digit mobile number.');
      setActiveTab('contact');
      return;
    }
    if (!isValidEmail(email)) {
      setErrorMsg('Please enter a valid email address.');
      setActiveTab('contact');
      return;
    }
    const normNid = normalizeIdentityId(nid);
    if (!isValidNidOrBirthId(normNid)) {
      setErrorMsg('NID / Birth ID must be a valid 10, 13, or 17 digit number.');
      setActiveTab('personal');
      return;
    }
    const normBirthId = birthId ? normalizeIdentityId(birthId) : '';
    if (normBirthId && !isValidNidOrBirthId(normBirthId)) {
      setErrorMsg('Birth Registration ID must be 10, 13, or 17 digits.');
      setActiveTab('personal');
      return;
    }
    if (nominee.name?.trim() && !nominee.relation?.trim()) {
      setErrorMsg('Please select the nominee’s relationship with the member.');
      setActiveTab('nominee');
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        fatherName: fatherName.trim(),
        motherName: motherName.trim(),
        spouseName: spouseName.trim(),
        gender,
        maritalStatus,
        dateOfBirth: dateOfBirth || undefined,
        occupation: occupation.trim(),
        nid: normNid,
        birthId: normBirthId,
        category,
        branch,
        mobile: normMobile,
        phone: phone ? normalizeMobile(phone) : '',
        email: email.trim(),
        address: presentAddress.trim(),
        presentAddress: presentAddress.trim(),
        permanentAddress: permanentAddress.trim(),
        photo,
        signature,
        nominee: nominee.name?.trim()
          ? {
              ...nominee,
              picture: nominee.photo || nominee.picture,
            }
          : null,
        guarantor: guarantor.name?.trim() ? guarantor : null,
      };

      if (canChangeStatus) {
        payload.status = status;
      }

      const res = await fetch(`/api/members/${member._id || member.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to update member records');
        return;
      }

      onUpdated({ ...member, ...data });
      if (onRefresh) await onRefresh();
      onClose();
    } catch {
      setErrorMsg('Network error while saving member details. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white font-medium';
  const labelClass = 'block text-[11px] font-bold text-slate-700 mb-1';

  const branchOptions = Array.from(new Set([...(branches || []), branch].filter(Boolean)));
  const categoryOptions = Array.from(
    new Set([
      ...(categories || []),
      'Staff Member', 'Farmer Member', 'Business Member', 'Student Member',
      'Senior Citizen Member', 'Cooperative Member', 'Young Entrepreneur',
      'Association Member', 'Founder Member',
      category,
    ].filter(Boolean))
  );

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Edit KYC & Records: ${member.name} (${member.accountNo})`}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Validation / Server Error Banner */}
        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 font-semibold flex items-start gap-2">
            <i className="fa-solid fa-triangle-exclamation text-rose-600 mt-0.5"></i>
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap border-b border-slate-200 gap-1">
          {[
            { id: 'personal', label: 'Personal & ID', icon: 'fa-id-card' },
            { id: 'contact', label: 'Contact & Address', icon: 'fa-location-dot' },
            { id: 'biometrics', label: 'Photo & Signature', icon: 'fa-camera' },
            { id: 'nominee', label: 'Nominee', icon: 'fa-user-shield' },
            { id: 'guarantor', label: 'Guarantor', icon: 'fa-user-check' },
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`pb-2 px-2.5 text-[11px] font-bold border-b-2 flex items-center gap-1.5 transition-colors ${
                activeTab === tab.id
                  ? 'border-blue-600 text-blue-600'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <i className={`fa-solid ${tab.icon}`}></i>
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab 1: Personal & Identification Details */}
        {activeTab === 'personal' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 py-1">
            <div>
              <label className={labelClass}>Member Full Name *</label>
              <input type="text" required value={name} onChange={e => setName(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Occupation / Profession</label>
              <input type="text" value={occupation} onChange={e => setOccupation(e.target.value)} placeholder="e.g. Business, Farmer, Teacher" className={inputClass} />
            </div>

            <div>
              <label className={labelClass}>Father's Name *</label>
              <input type="text" required value={fatherName} onChange={e => setFatherName(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Mother's Name *</label>
              <input type="text" required value={motherName} onChange={e => setMotherName(e.target.value)} className={inputClass} />
            </div>

            <div>
              <label className={labelClass}>Spouse Name</label>
              <input type="text" value={spouseName} onChange={e => setSpouseName(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Date of Birth</label>
              <input type="date" value={dateOfBirth} onChange={e => setDateOfBirth(e.target.value)} className={inputClass} />
            </div>

            <div>
              <label className={labelClass}>Gender</label>
              <select value={gender} onChange={e => setGender(e.target.value)} className={inputClass}>
                <option value="">-- Select Gender --</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Marital Status</label>
              <select value={maritalStatus} onChange={e => setMaritalStatus(e.target.value)} className={inputClass}>
                <option value="">-- Select Status --</option>
                <option value="Single">Single</option>
                <option value="Married">Married</option>
                <option value="Widowed">Widowed</option>
                <option value="Divorced">Divorced</option>
              </select>
            </div>

            <div>
              <label className={labelClass}>National ID (NID) *</label>
              <input type="text" required value={nid} onChange={e => setNid(e.target.value)} placeholder="10, 13, or 17 digits" className={`${inputClass} font-mono`} />
            </div>
            <div>
              <label className={labelClass}>Birth Registration ID (Optional)</label>
              <input type="text" value={birthId} onChange={e => setBirthId(e.target.value)} placeholder="17 digit Birth ID" className={`${inputClass} font-mono`} />
            </div>

            <div>
              <label className={labelClass}>Membership Category</label>
              <select value={category} onChange={e => setCategory(e.target.value)} className={inputClass}>
                {categoryOptions.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass}>Assigned Branch</label>
              <select value={branch} onChange={e => setBranch(e.target.value)} className={inputClass}>
                {branchOptions.map(b => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>

            {canChangeStatus && (
              <div className="md:col-span-2">
                <label className={labelClass}>Membership Status</label>
                <select value={status} onChange={e => setStatus(e.target.value as Member['status'])} className={inputClass}>
                  <option value="active">Active</option>
                  <option value="pending">Pending Approval</option>
                  <option value="inactive">Inactive / Suspended</option>
                </select>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Contact & Addresses */}
        {activeTab === 'contact' && (
          <div className="space-y-3 py-1">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Primary Mobile Number *</label>
                <input type="text" required value={mobile} onChange={e => setMobile(e.target.value)} placeholder="017XXXXXXXX" className={`${inputClass} font-mono`} />
              </div>
              <div>
                <label className={labelClass}>Secondary Phone (Optional)</label>
                <input type="text" value={phone} onChange={e => setPhone(e.target.value)} placeholder="018XXXXXXXX" className={`${inputClass} font-mono`} />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>Email Address</label>
                <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="member@example.com" className={inputClass} />
              </div>
            </div>

            <div>
              <label className={labelClass}>Present Residential Address</label>
              <textarea rows={2} value={presentAddress} onChange={e => setPresentAddress(e.target.value)} placeholder="House, road, village, upazila, district" className={inputClass} />
            </div>

            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-[11px] font-bold text-slate-700">Permanent Address</label>
                <button
                  type="button"
                  onClick={() => setPermanentAddress(presentAddress)}
                  className="text-[10px] font-bold text-blue-600 hover:underline"
                >
                  Copy Present Address
                </button>
              </div>
              <textarea rows={2} value={permanentAddress} onChange={e => setPermanentAddress(e.target.value)} placeholder="Permanent address" className={inputClass} />
            </div>
          </div>
        )}

        {/* Tab 3: Biometrics (Photo & Signature) */}
        {activeTab === 'biometrics' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-2">
            <ImageUploadBox
              label="Member Profile Photo"
              value={photo}
              onChange={setPhoto}
              aspectRatio="square"
              helperText="Upload a portrait photo file from your device (PNG, JPG, WEBP)."
            />
            <ImageUploadBox
              label="Member Specimen Signature"
              value={signature}
              onChange={setSignature}
              aspectRatio="signature"
              helperText="Upload an official specimen signature file or scan."
            />
          </div>
        )}

        {/* Tab 4: Nominee Particulars */}
        {activeTab === 'nominee' && (
          <div className="space-y-4 py-1">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Nominee Full Name</label>
                <input
                  type="text"
                  value={nominee.name}
                  onChange={e => setNominee({ ...nominee, name: e.target.value })}
                  placeholder="Nominee full legal name"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Relationship with Member {nominee.name ? '*' : ''}</label>
                <RelationSelect
                  required={Boolean(nominee.name?.trim())}
                  value={nominee.relation}
                  onChange={relation => setNominee({ ...nominee, relation })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Share Benefit (%)</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={nominee.percentage}
                  onChange={e => setNominee({ ...nominee, percentage: Number(e.target.value) })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Nominee NID / Birth ID</label>
                <input
                  type="text"
                  value={nominee.nid || ''}
                  onChange={e => setNominee({ ...nominee, nid: e.target.value })}
                  placeholder="10, 13, or 17 digit ID"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Nominee Contact Phone</label>
                <input
                  type="text"
                  value={nominee.phone || ''}
                  onChange={e => setNominee({ ...nominee, phone: e.target.value })}
                  placeholder="017XXXXXXXX"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Date of Birth</label>
                <input
                  type="date"
                  value={nominee.dateOfBirth ? String(nominee.dateOfBirth).slice(0, 10) : ''}
                  onChange={e => setNominee({ ...nominee, dateOfBirth: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Occupation / Profession</label>
                <input
                  type="text"
                  value={nominee.occupation || ''}
                  onChange={e => setNominee({ ...nominee, occupation: e.target.value })}
                  placeholder="e.g. Business / Homemaker / Teacher"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Nominee Address</label>
                <input
                  type="text"
                  value={nominee.address || ''}
                  onChange={e => setNominee({ ...nominee, address: e.target.value })}
                  placeholder="Permanent or present address"
                  className={inputClass}
                />
              </div>
              <ImageUploadBox
                label="Nominee Passport Size Photo"
                value={nominee.photo || nominee.picture}
                onChange={val => setNominee(n => ({ ...n, photo: val, picture: val }))}
                aspectRatio="passport"
                helperText="Upload passport size photograph (35x45mm)."
              />
              <ImageUploadBox
                label="Nominee Specimen Signature"
                value={nominee.signature || ''}
                onChange={val => setNominee(n => ({ ...n, signature: val }))}
                aspectRatio="signature"
                helperText="Upload official signature file of the nominee."
              />
            </div>
          </div>
        )}

        {/* Tab 5: Personal Guarantor Particulars (Search existing member or external) */}
        {activeTab === 'guarantor' && (
          <div className="space-y-4 py-1">
            <div className="p-3 bg-blue-50 border border-blue-100 rounded-lg text-xs text-blue-800 space-y-2">
              <div className="flex items-start gap-2">
                <i className="fa-solid fa-magnifying-glass mt-0.5 text-blue-600"></i>
                <div>
                  <span className="font-bold">Search Existing Member as Personal Guarantor:</span> Find a registered cooperative member by Member ID, Name, or Mobile to auto-link their canonical profile.
                </div>
              </div>
              <div className="relative">
                <input
                  type="text"
                  value={guarantorSearch}
                  onChange={e => setGuarantorSearch(e.target.value)}
                  placeholder="Search by Member ID (AC-1003), Name, or Mobile..."
                  className="w-full px-3 py-2 text-xs border border-blue-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                {searchingGuarantor && (
                  <span className="absolute right-3 top-2 text-[10px] text-blue-600 font-semibold">Searching...</span>
                )}
                {guarantorResults.length > 0 && (
                  <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-xl max-h-48 overflow-y-auto divide-y divide-slate-100">
                    {guarantorResults.map(m => (
                      <button
                        key={m._id}
                        type="button"
                        onClick={() => handleSelectGuarantorMember(m)}
                        className="w-full px-3 py-2 text-left hover:bg-blue-50 flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-bold text-slate-900">{m.name}</span>
                          <span className="ml-2 font-mono text-blue-600 font-semibold">{m.accountNo}</span>
                          <span className="ml-2 text-slate-500">{m.mobile}</span>
                        </div>
                        <span className="text-[10px] text-emerald-700 font-bold">Select</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {guarantor.memberId && (
                <div className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded border border-blue-200 text-[11px]">
                  <span className="font-bold text-emerald-700">
                    <i className="fa-solid fa-link mr-1"></i>
                    Linked to Member {guarantor.accountNo} — {guarantor.name}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setGuarantor({
                        memberId: '',
                        accountNo: '',
                        name: '',
                        relation: '',
                        nid: '',
                        phone: '',
                        address: '',
                        occupation: '',
                        photo: '',
                        signature: '',
                        status: 'Active Guarantor',
                      })
                    }
                    className="text-rose-600 font-bold hover:underline"
                  >
                    Unlink
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Guarantor Account No (If Member)</label>
                <input
                  type="text"
                  value={guarantor.accountNo || ''}
                  onChange={e => setGuarantor({ ...guarantor, accountNo: e.target.value })}
                  readOnly={Boolean(guarantor.memberId)}
                  placeholder="e.g. AC-1003 or leave blank for External"
                  className={`${inputClass} ${guarantor.memberId ? 'bg-slate-50 text-slate-500' : ''}`}
                />
              </div>
              <div>
                <label className={labelClass}>Guarantor Full Name</label>
                <input
                  type="text"
                  value={guarantor.name}
                  onChange={e => setGuarantor({ ...guarantor, name: e.target.value })}
                  readOnly={Boolean(guarantor.memberId)}
                  placeholder="Guarantor legal name"
                  className={`${inputClass} ${guarantor.memberId ? 'bg-slate-50 text-slate-500' : ''}`}
                />
              </div>
              <div>
                <label className={labelClass}>Relationship to Member</label>
                <input
                  type="text"
                  value={guarantor.relation || ''}
                  onChange={e => setGuarantor({ ...guarantor, relation: e.target.value })}
                  placeholder="e.g. Brother / Business Partner / Member"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>National ID (NID)</label>
                <input
                  type="text"
                  value={guarantor.nid || ''}
                  onChange={e => setGuarantor({ ...guarantor, nid: e.target.value })}
                  readOnly={Boolean(guarantor.memberId)}
                  placeholder="NID number"
                  className={`${inputClass} ${guarantor.memberId ? 'bg-slate-50 text-slate-500' : ''}`}
                />
              </div>
              <div>
                <label className={labelClass}>Mobile Phone</label>
                <input
                  type="text"
                  value={guarantor.phone || ''}
                  onChange={e => setGuarantor({ ...guarantor, phone: e.target.value })}
                  readOnly={Boolean(guarantor.memberId)}
                  placeholder="018XXXXXXXX"
                  className={`${inputClass} ${guarantor.memberId ? 'bg-slate-50 text-slate-500' : ''}`}
                />
              </div>
              <div>
                <label className={labelClass}>Occupation / Profession</label>
                <input
                  type="text"
                  value={guarantor.occupation || ''}
                  onChange={e => setGuarantor({ ...guarantor, occupation: e.target.value })}
                  readOnly={Boolean(guarantor.memberId)}
                  placeholder="e.g. Merchant / Government Officer"
                  className={`${inputClass} ${guarantor.memberId ? 'bg-slate-50 text-slate-500' : ''}`}
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>Guarantor Residential Address</label>
                <input
                  type="text"
                  value={guarantor.address || ''}
                  onChange={e => setGuarantor({ ...guarantor, address: e.target.value })}
                  readOnly={Boolean(guarantor.memberId)}
                  placeholder="Street address, city, district"
                  className={`${inputClass} ${guarantor.memberId ? 'bg-slate-50 text-slate-500' : ''}`}
                />
              </div>
              {!guarantor.memberId && (
                <>
                  <ImageUploadBox
                    label="Guarantor Passport Size Photo"
                    value={guarantor.photo || ''}
                    onChange={val => setGuarantor(g => ({ ...g, photo: val }))}
                    aspectRatio="passport"
                    helperText="Upload passport size photograph (35x45mm)."
                  />
                  <ImageUploadBox
                    label="Guarantor Specimen Signature"
                    value={guarantor.signature || ''}
                    onChange={val => setGuarantor(g => ({ ...g, signature: val }))}
                    aspectRatio="signature"
                    helperText="Upload official signature file of the personal guarantor."
                  />
                </>
              )}
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg shadow-sm flex items-center gap-1.5 transition-colors"
          >
            {saving ? (
              <>
                <i className="fa-solid fa-spinner animate-spin"></i>
                Saving Changes...
              </>
            ) : (
              <>
                <i className="fa-solid fa-check"></i>
                Save Member KYC &amp; Records
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}
