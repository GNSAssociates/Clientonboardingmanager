'use client';

/**
 * The frame for firms.practiceagents.co.uk: a site of its own for partners,
 * showing only the Firms Overview (not the onboarding staff portal).
 */

import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from "next/navigation";
import { ArrowLeft, Briefcase, Building2, KeyRound, LogOut, ShieldAlert, Users } from 'lucide-react';


export function FirmsShell({ name, partner, children }: { name: string | null | undefined; partner: boolean; children: React.ReactNode }) {
  const path = usePathname();
  const signOut = async () => {
    // End the session here, then on the main site too, and show its sign-in page.
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.href = 'https://practiceagents.co.uk/api/auth/logout';
  };
  const tab = (href: string, label: React.ReactNode, on: boolean) => (
    <Link href={href} className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium ${on ? 'bg-[#1e3a8a] text-white' : 'text-gray-600 hover:bg-gray-100'}`}>{label}</Link>
  );

  return (
    <div className="min-h-screen bg-[#fdfcf9]">
      <header className="print:hidden sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-gray-100">
        <div className="max-w-7xl mx-auto px-5 h-14 flex items-center gap-4">
          {/* Back to the main GNS dashboard (its own site, where they are still signed in) */}
          <a href="https://practiceagents.co.uk/dashboard" title="Back to the GNS dashboard"
             className="flex items-center gap-1 px-2.5 py-1.5 -ml-2 rounded-lg text-sm font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]">
            <ArrowLeft size={15} /><span className="hidden sm:inline">Dashboard</span>
          </a>
          <span className="w-px h-6 bg-gray-200 shrink-0" aria-hidden />
          <Link href="/staff/firms" className="flex items-center gap-2.5 shrink-0">
            <span className="w-7 h-7 relative"><Image src="/logos/gns.png" alt="GNS" fill className="object-contain" /></span>
            <span className="leading-tight">
              <span className="block text-sm font-bold text-gray-900">Firms Overview</span>
              <span className="block text-xs text-gray-400">GNS partners</span>
            </span>
          </Link>
          {partner && (
            <nav className="flex items-center gap-1 overflow-x-auto">
              {tab('/staff/firms', <><Building2 size={14} /> Overview</>, path.startsWith('/staff/firms') && !/^\/staff\/firms\/(owners|staff)/.test(path))}
              {tab('/staff/firms/owners', <><Briefcase size={14} /> Portfolio owners</>, path.startsWith('/staff/firms/owners'))}
              {tab('/staff/firms/staff', <><Users size={14} /> Staff</>, path.startsWith('/staff/firms/staff'))}
            </nav>
          )}
          <div className="ml-auto flex items-center gap-1 shrink-0">
            <span className="hidden md:block text-xs text-gray-500 mr-2">{name}</span>
            {partner && tab('/staff/security', <><KeyRound size={14} /><span className="hidden sm:inline">Security</span></>, path === '/staff/security')}
            <button onClick={signOut} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-gray-600 hover:bg-gray-100"><LogOut size={14} /><span className="hidden sm:inline">Sign out</span></button>
          </div>
        </div>
      </header>
      <main>
        {partner ? children : (
          <div className="max-w-xl mx-auto px-5 py-16 text-center">
            <ShieldAlert size={32} className="mx-auto text-gray-400" />
            <h1 className="text-lg font-bold text-gray-900 mt-3">Partners only</h1>
            <p className="text-sm text-gray-500 mt-1">The Firms Overview shows every client of every firm, so it is open to partners only. Ask a partner if you need access.</p>
          </div>
        )}
      </main>
    </div>
  );
}
