'use client';

/** The frame for engagementhub.practiceagents.co.uk: only the Engagement Hub, for partners. */

import Link from 'next/link';
import Image from 'next/image';
import { ArrowLeft, LogOut } from 'lucide-react';

export function HubShell({ name, children }: { name: string | null | undefined; children: React.ReactNode }) {
  const signOut = async () => {
    // End the session here, then on the main site too, and show its sign-in page.
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.href = 'https://practiceagents.co.uk/api/auth/logout';
  };
  const link = 'flex items-center gap-1 px-2.5 h-10 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-100 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a]';
  return (
    <div className="min-h-screen bg-[#fdfcf9]">
      <header className="print:hidden sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-gray-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-5 h-14 flex items-center gap-3">
          <a href="https://practiceagents.co.uk/dashboard" title="Back to the GNS dashboard" className={`${link} -ml-2`}><ArrowLeft size={15} aria-hidden /><span className="sr-only sm:not-sr-only">Dashboard</span></a>
          <span className="w-px h-6 bg-gray-200 shrink-0" aria-hidden />
          <Link href="/staff/engagement-hub" className="flex items-center gap-2.5 min-w-0">
            <span className="w-7 h-7 relative shrink-0"><Image src="/logos/gns.png" alt="GNS" fill className="object-contain" /></span>
            <span className="leading-tight truncate"><span className="block text-sm font-bold text-gray-900">Engagement Hub</span><span className="block text-xs text-gray-500">GNS partners</span></span>
          </Link>
          <span className="ml-auto hidden md:block text-xs text-gray-600">{name}</span>
          <button onClick={signOut} className={`${link} ml-auto md:ml-0`}><LogOut size={14} aria-hidden /><span className="sr-only sm:not-sr-only">Sign out</span></button>
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}
