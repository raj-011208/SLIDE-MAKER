import React, { useState, useRef, useEffect } from 'react';
import { LogIn, LogOut, Moon, Plus, Shield, Sun, User as UserIcon } from 'lucide-react';
import type { User } from 'firebase/auth';
import { PWAInstallButton } from './PWAInstallButton';

export type AppView = 'dashboard' | 'setup' | 'editor' | 'admin';

interface HeaderProps {
  activeView: AppView;
  hasActiveDeck: boolean;
  user: User | null;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onNavigate: (view: AppView) => void;
  onCreateNew: () => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeView,
  hasActiveDeck,
  user,
  theme,
  onToggleTheme,
  onNavigate,
  onCreateNew,
  onOpenAuth,
  onSignOut,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Teacher';

  return (
    <header className="sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 h-16 flex items-center justify-between gap-8">
      {/* Zone 1: Brand Wordmark */}
      <button
        type="button"
        onClick={() => onNavigate('dashboard')}
        className="flex items-center gap-2.5 text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 dark:focus-visible:ring-indigo-500 rounded-md"
      >
        <img
          src="/assets/aistudio/image_0089bc45.png"
          alt="SLIDE MAKER logo"
          className="w-8 h-8 rounded-lg object-cover shrink-0"
        />
        <span className="flex flex-col items-start leading-none">
          <span className="font-display text-lg font-extrabold tracking-tight">SLIDE MAKER</span>
          <span className="text-[10px] font-bold tracking-widest text-indigo-700 dark:text-indigo-400 mt-0.5">
            BY RAJ
          </span>
        </span>
      </button>

      {/* Zone 2: Clean Single-Line Navigation Links */}
      <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
            activeView === 'dashboard'
              ? 'border-indigo-700 dark:border-indigo-400 text-slate-900 dark:text-slate-100'
              : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          My Slides
        </button>
        <button
          type="button"
          onClick={onCreateNew}
          className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
            activeView === 'setup'
              ? 'border-indigo-700 dark:border-indigo-400 text-slate-900 dark:text-slate-100'
              : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          New Deck
        </button>
        {hasActiveDeck && (
          <button
            type="button"
            onClick={() => onNavigate('editor')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
              activeView === 'editor'
                ? 'border-indigo-700 dark:border-indigo-400 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Slide Editor
          </button>
        )}
        <button
          type="button"
          onClick={() => onNavigate('admin')}
          className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
            activeView === 'admin'
              ? 'border-indigo-700 dark:border-indigo-400 text-slate-900 dark:text-slate-100'
              : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          Admin Panel
        </button>
      </nav>

      {/* Zone 3: Primary CTA + Theme Switch + Profile Menu */}
      <div className="flex items-center gap-2.5 shrink-0">
        {activeView !== 'setup' && (
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Create New Deck</span>
            <span className="sm:hidden">New</span>
          </button>
        )}

        {/* In-App PWA Install */}
        <PWAInstallButton />

        {/* Light / Dark Theme Switch */}
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/80 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="hidden sm:inline">Light</span>
            </>
          ) : (
            <>
              <Moon className="w-4 h-4 text-indigo-700 shrink-0" />
              <span className="hidden sm:inline">Dark</span>
            </>
          )}
        </button>

        {user ? (
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="flex items-center gap-2.5 pl-2 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-expanded={menuOpen}
            >
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover"
                />
              ) : (
                <span className="w-7 h-7 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 flex items-center justify-center">
                  <UserIcon className="w-4 h-4" />
                </span>
              )}
              <span className="max-w-[140px] truncate hidden sm:inline">{displayName}</span>
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-3 z-50">
                <div className="pb-2.5 mb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {displayName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{user.email}</p>
                  {!user.emailVerified && (
                    <p className="mt-1 text-xs text-amber-700 dark:text-amber-400 font-medium">
                      Email pending verification
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate('admin');
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                >
                  <Shield className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  <span>Admin Panel</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onSignOut();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="md:hidden inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Shield className="w-4 h-4" />
              <span>Admin</span>
            </button>
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex items-center gap-2 px-3.5 py-2 border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>Sign In</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
