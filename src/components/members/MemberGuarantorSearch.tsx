'use client';

import React, { useState, useEffect, useRef } from 'react';
import { RelationSelect } from '@/components/common/RelationSelect';

export interface GuarantorCandidate {
  _id: string;
  accountNo: string;
  name: string;
  mobile: string;
  nid: string;
  birthId?: string;
  address?: string;
  presentAddress?: string;
  occupation?: string;
  branch?: string;
  photo?: string;
  signature?: string;
  status?: string;
  totalDeposit?: number;
  guaranteedLoanCount?: number;
  guaranteedExposure?: number;
}

interface MemberGuarantorSearchProps {
  excludeMemberId?: string;
  selectedGuarantor: GuarantorCandidate | null;
  onSelect: (member: GuarantorCandidate | null) => void;
  relation: string;
  onRelationChange: (relation: string) => void;
  required?: boolean;
  label?: string;
}

export function MemberGuarantorSearch({
  excludeMemberId,
  selectedGuarantor,
  onSelect,
  relation,
  onRelationChange,
  required = true,
  label = 'Personal Guarantor Particulars',
}: MemberGuarantorSearchProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GuarantorCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || selectedGuarantor) {
      setResults([]);
      setSearching(false);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const params = new URLSearchParams({
          q: trimmed,
          status: 'active',
        });
        if (excludeMemberId) {
          params.set('excludeId', excludeMemberId);
        }
        const res = await fetch(`/api/members/search?${params.toString()}`);
        if (res.ok) {
          const data = await res.json();
          setResults(data.members || []);
          setShowDropdown(true);
        }
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [query, excludeMemberId, selectedGuarantor]);

  const handleChoose = (candidate: GuarantorCandidate) => {
    if (excludeMemberId && candidate._id === excludeMemberId) return;
    onSelect(candidate);
    setQuery('');
    setResults([]);
    setShowDropdown(false);
  };

  return (
    <div ref={containerRef} className="space-y-3">
      <div className="flex items-center justify-between">
        <label className="block text-xs font-bold text-slate-700">
          {label} {required && <span className="text-rose-500">*</span>}
        </label>
        <span className="text-[10px] text-slate-400">Linked from Member Registry (Single Source of Truth)</span>
      </div>

      {!selectedGuarantor ? (
        <div className="relative">
          <div className="relative">
            <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
            <input
              type="text"
              value={query}
              onFocus={() => {
                if (results.length > 0) setShowDropdown(true);
              }}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search existing active member by Member ID (AC-...), Name, or Mobile..."
              className="w-full pl-9 pr-9 py-2.5 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-400 bg-white"
            />
            {searching && (
              <i className="fa-solid fa-spinner fa-spin absolute right-3 top-1/2 -translate-y-1/2 text-blue-500 text-xs"></i>
            )}
          </div>

          {showDropdown && query.trim().length > 0 && (
            <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-64 overflow-y-auto divide-y divide-slate-100">
              {results.length === 0 ? (
                <div className="p-3 text-center text-xs text-slate-400">
                  {searching ? 'Searching members...' : 'No eligible active members found matching that query.'}
                </div>
              ) : (
                results.map((m) => (
                  <button
                    key={m._id}
                    type="button"
                    onClick={() => handleChoose(m)}
                    className="w-full text-left p-2.5 hover:bg-blue-50/70 transition-colors flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0 text-[11px] font-bold text-slate-500">
                        {m.photo ? (
                          <img src={m.photo} alt={m.name} className="w-full h-full object-cover" />
                        ) : (
                          m.name.slice(0, 2).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-xs text-slate-900 truncate">{m.name}</span>
                          <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-100">
                            {m.accountNo}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-2">
                          <span><i className="fa-solid fa-phone text-[9px] mr-1"></i>{m.mobile}</span>
                          <span>NID: {m.nid}</span>
                          {m.branch && <span>• {m.branch}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0 text-[10px]">
                      <div className="font-bold text-emerald-700">
                        Savings: ৳ {(m.totalDeposit || 0).toLocaleString()}
                      </div>
                      <div className={(m.guaranteedLoanCount || 0) > 0 ? 'text-amber-600 font-semibold' : 'text-slate-400'}>
                        {(m.guaranteedLoanCount || 0)} active guarantee{(m.guaranteedLoanCount || 0) === 1 ? '' : 's'}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}

          {excludeMemberId && (
            <p className="text-[10px] text-slate-400 mt-1">
              Note: The borrowing applicant cannot be selected as their own guarantor.
            </p>
          )}
        </div>
      ) : (
        <div className="p-3.5 bg-indigo-50/50 border border-indigo-200 rounded-xl space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-14 rounded-lg bg-white border border-indigo-200 overflow-hidden flex items-center justify-center shrink-0 text-xs font-bold text-indigo-700">
                {selectedGuarantor.photo ? (
                  <img src={selectedGuarantor.photo} alt={selectedGuarantor.name} className="w-full h-full object-cover" />
                ) : (
                  selectedGuarantor.name.slice(0, 2).toUpperCase()
                )}
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-extrabold text-sm text-slate-900">{selectedGuarantor.name}</span>
                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 bg-indigo-100 text-indigo-800 rounded">
                    {selectedGuarantor.accountNo}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-3 gap-y-0.5">
                  <span>Mobile: <strong>{selectedGuarantor.mobile}</strong></span>
                  <span>NID: <strong className="font-mono">{selectedGuarantor.nid}</strong></span>
                  {selectedGuarantor.occupation && <span>Occupation: {selectedGuarantor.occupation}</span>}
                </div>
                {(selectedGuarantor.presentAddress || selectedGuarantor.address) && (
                  <p className="text-[11px] text-slate-500 truncate">
                    Address: {selectedGuarantor.presentAddress || selectedGuarantor.address}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onSelect(null)}
              className="px-2.5 py-1 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-lg text-[11px] font-bold shrink-0"
            >
              Change
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2.5 border-t border-indigo-200/70 text-xs">
            <div className="bg-white/80 rounded-lg px-2.5 py-1.5 border border-indigo-100">
              <span className="text-[10px] text-slate-400 block">Savings Standing</span>
              <span className="font-bold text-emerald-700">৳ {(selectedGuarantor.totalDeposit || 0).toLocaleString()}</span>
            </div>
            <div className="bg-white/80 rounded-lg px-2.5 py-1.5 border border-indigo-100">
              <span className="text-[10px] text-slate-400 block">Active Guarantees</span>
              <span className="font-bold text-slate-800">
                {selectedGuarantor.guaranteedLoanCount || 0} loans (৳ {(selectedGuarantor.guaranteedExposure || 0).toLocaleString()} due)
              </span>
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                Relationship with Borrower *
              </label>
              <RelationSelect
                value={relation}
                onChange={onRelationChange}
                className="w-full px-2.5 py-1.5 border border-indigo-200 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
