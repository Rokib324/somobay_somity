'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { GlobalSearchModal } from '@/components/search/GlobalSearchModal';
import { useAuth } from '@/contexts/AuthContext';
import { ROLE_ICONS, ROLE_COLORS } from '@/lib/auth-shared';
import type { UserRole } from '@/models/User';

function getInitials(name: string): string {
  return name.split(' ').slice(0, 2).map(n => n[0]).join('').toUpperCase();
}

export const Header = React.memo(function Header({ toggleSidebar }: { toggleSidebar: () => void }) {
  const { user, logout } = useAuth();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const roleIcon = user ? ROLE_ICONS[user.role as UserRole] : 'fa-user';
  const roleColor = user ? ROLE_COLORS[user.role as UserRole] : '';

  const handleLogout = async () => {
    setLoggingOut(true);
    await logout();
  };

  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, []);

  return (
    <>
    <header className="h-16 bg-white border-b border-slate-200 sticky top-0 z-30 px-4 md:px-6 flex items-center justify-between shadow-sm print:hidden">
      <div className="flex items-center gap-2 sm:gap-4">
        <button onClick={toggleSidebar}
          className="p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors md:hidden">
          <i className="fa-solid fa-bars text-lg"></i>
        </button>

        {/* Mobile Global Search Trigger */}
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          aria-label="Open global Elasticsearch search"
          className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors sm:hidden"
        >
          <i className="fa-solid fa-magnifying-glass text-sm"></i>
        </button>

        {/* Global Elasticsearch Search Trigger Bar */}
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="relative hidden sm:flex items-center justify-between w-64 md:w-80 lg:w-96 pl-9 pr-2.5 py-1.5 bg-slate-50 hover:bg-white border border-slate-200 hover:border-blue-300 rounded-lg text-xs text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all text-left"
        >
          <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
          <span className="truncate">Search members, savings, loans, vouchers...</span>
          <kbd className="hidden md:inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-white border border-slate-200 rounded text-[10px] font-semibold text-slate-500 shrink-0">
            Ctrl K
          </kbd>
        </button>
      </div>

      <div className="flex items-center gap-3">
        {/* Branch indicator */}
        {user && (
          <div className="hidden md:flex items-center gap-2 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200/80 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 shadow-sm">
            <i className="fa-solid fa-code-branch text-blue-600"></i>
            <span className="text-[11px] text-slate-500 font-medium">Branch:</span>
            <span className="font-bold text-slate-900">{user.branch || 'Head Office (Dhaka)'}</span>
          </div>
        )}

        {/* Dedicated Message Icon */}
        <Link
          href="/sms/history"
          title="Messages & SMS Communications"
          className="relative p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors"
        >
          <i className="fa-regular fa-envelope text-base"></i>
          <span className="absolute top-1 right-1 w-2 h-2 bg-blue-600 rounded-full ring-2 ring-white"></span>
        </Link>

        {/* Dedicated Notification Bell */}
        <button
          title="System Notifications & Alerts"
          onClick={() => alert('All system alerts are up to date.')}
          className="relative p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors"
        >
          <i className="fa-regular fa-bell text-base"></i>
          <span className="absolute top-1 right-1 w-2 h-2 bg-rose-500 rounded-full ring-2 ring-white"></span>
        </button>

        {/* User Dropdown */}
        <div className="relative pl-3 border-l border-slate-200">
          <button onClick={() => setShowUserMenu(!showUserMenu)}
            className="flex items-center gap-2.5 hover:bg-slate-50 rounded-xl px-2 py-1.5 transition-colors group">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 text-white flex items-center justify-center font-bold text-xs shadow-md flex-shrink-0">
              {user ? getInitials(user.name) : '?'}
            </div>
            <div className="hidden md:block text-left">
              <p className="text-xs font-bold text-slate-800 leading-tight">{user?.name ?? 'Loading...'}</p>
              {user && (
                <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${roleColor}`}>
                  <i className={`fa-solid ${roleIcon} text-[9px]`}></i>
                  {user.role}
                </span>
              )}
            </div>
            <i className={`fa-solid fa-chevron-down text-[10px] text-slate-400 transition-transform ${showUserMenu ? 'rotate-180' : ''} hidden md:block`}></i>
          </button>

          {/* Dropdown Menu */}
          {showUserMenu && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setShowUserMenu(false)}></div>
              <div className="absolute right-0 top-full mt-2 w-64 bg-white rounded-2xl shadow-xl border border-slate-200 z-20 overflow-hidden">
                {/* User info header */}
                <div className="p-4 bg-gradient-to-br from-slate-50 to-blue-50 border-b border-slate-100">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white flex items-center justify-center font-bold text-sm shadow">
                      {user ? getInitials(user.name) : '?'}
                    </div>
                    <div>
                      <p className="text-sm font-bold text-slate-900">{user?.name}</p>
                      <p className="text-xs text-slate-500">{user?.email}</p>
                    </div>
                  </div>
                  {user && (
                    <div className={`mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${roleColor}`}>
                      <i className={`fa-solid ${roleIcon} text-[9px]`}></i>
                      {user.role}
                    </div>
                  )}
                </div>

                {/* Menu items: My Profile, Account Settings, Security Settings, and Logout */}
                <div className="p-2 space-y-0.5">
                  <Link href="/settings" onClick={() => setShowUserMenu(false)}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors">
                    <i className="fa-solid fa-user w-4 text-center text-blue-600"></i>
                    My Profile
                  </Link>
                  <Link href="/settings" onClick={() => setShowUserMenu(false)}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors">
                    <i className="fa-solid fa-sliders w-4 text-center text-slate-500"></i>
                    Account Settings
                  </Link>
                  <Link href="/settings/users" onClick={() => setShowUserMenu(false)}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors">
                    <i className="fa-solid fa-shield-halved w-4 text-center text-emerald-600"></i>
                    Security Settings
                  </Link>
                </div>

                <div className="p-2 border-t border-slate-100">
                  <button onClick={handleLogout} disabled={loggingOut}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors disabled:opacity-60">
                    {loggingOut
                      ? <><span className="w-3 h-3 border-2 border-red-400 border-t-transparent rounded-full animate-spin"></span>Signing out...</>
                      : <><i className="fa-solid fa-right-from-bracket w-4 text-center"></i>Logout</>}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
    <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
});
