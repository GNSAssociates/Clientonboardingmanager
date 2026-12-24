import { Suspense } from 'react';
import { ShieldAlert } from 'lucide-react';
import { partnerSession } from '@/lib/firms-overview';
import { HubShell } from '../../_hub-shell';
import { HubProvider } from './_lib/data';

export const metadata = { title: 'Engagement Hub · GNS' };

/** Partners and admins only, decided on the server. All hub pages share one copy of the data. */
export default function HubLayout({ children }: { children: React.ReactNode }) {
  const s = partnerSession();
  if (!s) {
    return (
      <div className="min-h-screen bg-[#f4f6f1] grid place-items-center p-6 text-center">
        <div>
          <ShieldAlert size={32} className="mx-auto text-[#5b6b63]" aria-hidden />
          <h1 className="text-lg font-bold text-[#14211e] mt-3">Partners only</h1>
          <p className="text-sm text-[#4a5a53] mt-1 max-w-md">The Engagement Hub shows every client&apos;s fees, so it is open to partners only.</p>
          <a href="/dashboard" className="mt-4 inline-flex items-center h-11 px-4 rounded-xl bg-[#0f5c4d] text-white text-sm font-semibold">Back to the dashboard</a>
        </div>
      </div>
    );
  }
  return (
    <HubProvider>
      <Suspense fallback={null}><HubShell name={s.displayName}>{children}</HubShell></Suspense>
    </HubProvider>
  );
}
