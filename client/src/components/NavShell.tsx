import React from 'react';
import { Briefcase, FileText, History, KeyRound, Settings, User } from 'lucide-react';
import type { NavTabId } from '../types';

interface NavShellProps {
  activeTab: NavTabId;
  onSelectTab: (tab: NavTabId) => void;
  readyKeysCount: number;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavTabId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}> = [
  { id: 'studio', label: 'Resume Studio', shortLabel: 'Studio', icon: FileText },
  { id: 'history', label: 'History', shortLabel: 'History', icon: History },
  { id: 'profile', label: 'My Profile', shortLabel: 'Profile', icon: User },
  { id: 'applications', label: 'Applications', shortLabel: 'Applied', icon: Briefcase },
  { id: 'keys', label: 'API Keys', shortLabel: 'Keys', icon: KeyRound },
  { id: 'settings', label: 'Settings', shortLabel: 'Setup', icon: Settings },
];

export function NavShell({ activeTab, onSelectTab, readyKeysCount, children }: NavShellProps) {
  return (
    <div className="min-h-dvh flex flex-col md:flex-row bg-slate-50 text-slate-900">
      {/* Top compact header on mobile */}
      <header className="md:hidden sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200 px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <span className="text-sm font-bold tracking-tight text-slate-900 block truncate">
            Resume Copilot
          </span>
          <span className="text-xs text-slate-500 block truncate">Personal Workspace</span>
        </div>
        <button
          type="button"
          onClick={() => onSelectTab('keys')}
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700"
        >
          <span
            className={`size-2 rounded-full ${readyKeysCount > 0 ? 'bg-emerald-600' : 'bg-amber-500'}`}
            aria-hidden="true"
          />
          <span>
            {readyKeysCount} {readyKeysCount === 1 ? 'Key' : 'Keys'} Ready
          </span>
        </button>
      </header>

      {/* Single semantic <nav> landmark adapting between mobile bottom bar and desktop sidebar */}
      <nav
        aria-label="Primary"
        className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 mobile-bottom-nav md:static md:w-64 md:shrink-0 md:border-t-0 md:border-r md:flex md:flex-col md:justify-between md:p-4 md:min-h-dvh"
      >
        <div className="md:space-y-6">
          <div className="hidden md:block px-2 pt-1">
            <p className="text-base font-bold tracking-tight text-slate-900">Resume Copilot</p>
            <p className="text-xs text-slate-500 mt-0.5">Personal AI Builder &amp; Apply</p>
          </div>

          <ul className="grid grid-cols-6 md:flex md:flex-col gap-0.5 md:gap-1 m-0 p-1 md:p-0 list-none">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isCurrent = activeTab === item.id;
              return (
                <li key={item.id} className="min-w-0">
                  <button
                    type="button"
                    aria-current={isCurrent ? 'page' : undefined}
                    onClick={() => onSelectTab(item.id)}
                    className={`w-full flex flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-3 rounded-xl px-1 py-2 md:px-3 md:py-2.5 text-[10px] sm:text-xs md:text-sm font-medium transition-colors ${
                      isCurrent
                        ? 'bg-blue-50 text-blue-800 border-b-2 md:border-b-0 md:border-l-4 border-blue-700 font-semibold'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 border-b-2 md:border-b-0 md:border-l-4 border-transparent'
                    }`}
                  >
                    <Icon className="size-4 md:size-5 shrink-0" aria-hidden={true} />
                    <span className="md:hidden truncate max-w-full">{item.shortLabel}</span>
                    <span className="hidden md:inline">{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="hidden md:block rounded-xl bg-slate-100 border border-slate-200 p-3 text-xs text-slate-700">
          <div className="flex items-center justify-between font-semibold">
            <span>AI Key Pool</span>
            <span className={readyKeysCount > 0 ? 'text-emerald-700' : 'text-amber-700'}>
              {readyKeysCount} active
            </span>
          </div>
          <p className="mt-1 text-slate-500">
            Local data stays on this PC inside <code>./data/</code>.
          </p>
        </div>
      </nav>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 pb-24 md:pb-8">
        <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8">{children}</div>
      </main>
    </div>
  );
}
