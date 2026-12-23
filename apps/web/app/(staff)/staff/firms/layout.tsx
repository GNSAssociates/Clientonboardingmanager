import { Suspense } from 'react';
import { FirmsDataProvider } from './_lib/data';

/** Every Firms Overview page shares one copy of the data, so moving between them is instant. */
export default function FirmsLayout({ children }: { children: React.ReactNode }) {
  return (
    <FirmsDataProvider>
      <Suspense fallback={null}>{children}</Suspense>
    </FirmsDataProvider>
  );
}
