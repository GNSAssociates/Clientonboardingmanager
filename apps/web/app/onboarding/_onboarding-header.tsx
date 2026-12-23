'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, Home } from 'lucide-react';
import { SIGNED_OUT_EVENT } from '@/lib/wizard-draft';

/**
 * Slim Back / Home bar shown above every onboarding wizard step.
 * Back = browser history back (mirrors each step's own in-page Back button).
 * Home = the professional-clearance dashboard, the staff team's usual landing
 * page when they are mid-onboarding a client.
 */
export function OnboardingHeader() {
  const router = useRouter();
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    const on = () => setSignedOut(true);
    window.addEventListener(SIGNED_OUT_EVENT, on);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, on);
  }, []);
  return (
    <div className="relative z-10 max-w-3xl mx-auto px-4 pt-4 flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => router.back()}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-600 bg-white/70 hover:bg-white border border-gray-200 transition-colors"
      >
        <ChevronLeft size={14} /> Back
      </button>
      <button
        type="button"
        onClick={() => router.push('/staff/clearance')}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-600 bg-white/70 hover:bg-white border border-gray-200 transition-colors"
      >
        <Home size={14} /> Home
      </button>
      {signedOut && (
        <p role="alert" className="w-full mt-1 px-4 py-3 rounded-lg text-sm bg-red-50 border border-red-300 text-red-800">
          <strong>You have been signed out, so changes are not being saved.</strong>{' '}
          <a href="/login" target="_blank" rel="noopener" className="underline font-semibold">Sign in on a new tab</a>, then come back here and carry on. What you typed is still on this page.
        </p>
      )}
    </div>
  );
}
