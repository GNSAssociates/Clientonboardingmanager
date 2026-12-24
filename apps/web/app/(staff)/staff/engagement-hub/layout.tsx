import { Suspense } from 'react';
import { ShieldAlert } from 'lucide-react';
import { partnerSession } from '@/lib/firms-overview';
import { HubProvider } from './_lib/data';
import { HubTabs } from './_lib/ui';

export const metadata = { title: 'Engagement Hub · GNS' };

/** Partners and admins only, decided on the server. All hub pages share one copy of the data. */
export default function HubLayout({ children }: { children: React.ReactNode }) {
  if (!partnerSession()) {
    return (
      <div className="max-w-xl mx-auto px-5 py-16 text-center">
        <ShieldAlert size={32} className="mx-auto text-gray-400" />
        <h1 className="text-lg font-bold text-gray-900 mt-3">Partners only</h1>
        <p className="text-sm text-gray-600 mt-1">The Engagement Hub shows every client&apos;s fees, so it is open to partners only.</p>
      </div>
    );
  }
  return (
    <HubProvider>
      <Suspense fallback={null}>
        <HubTabs />
        {children}
      </Suspense>
    </HubProvider>
  );
}
