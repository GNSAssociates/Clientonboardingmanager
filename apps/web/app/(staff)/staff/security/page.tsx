'use client';

/**
 * My sign-in security: set up an authenticator app (Microsoft Authenticator,
 * Google Authenticator, 1Password...) for two-factor sign-in.
 */

import { useEffect, useState } from 'react';
import { ShieldCheck, Smartphone, KeyRound, CheckCircle2 } from 'lucide-react';

type Status = { enabled: boolean; since: string | null };

export default function SecurityPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => {
    fetch('/api/auth/totp').then((r) => r.json()).then(setStatus).catch(() => setMsg({ text: 'Could not load your settings.', ok: false }));
  }, []);

  const call = async (action: 'begin' | 'confirm' | 'disable') => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch('/api/auth/totp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, code }) });
      const j = await r.json();
      if (!r.ok) { setMsg({ text: j.message ?? 'Something went wrong.', ok: false }); return; }
      if (action === 'begin') { setSetup(j); setCode(''); }
      if (action === 'confirm') { setSetup(null); setCode(''); setStatus({ enabled: j.enabled, since: j.since }); setMsg({ text: 'Authenticator app is on. Next time you sign in, use the code from your phone.', ok: true }); }
      if (action === 'disable') { setCode(''); setStatus({ enabled: false, since: null }); setMsg({ text: 'Authenticator app turned off. Sign-in codes will come by email.', ok: true }); }
    } catch { setMsg({ text: 'Network error. Please try again.', ok: false }); }
    finally { setBusy(false); }
  };

  const codeInput = (
    <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code"
           placeholder="123456" className="w-32 text-center tracking-[0.3em] font-mono text-lg border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:border-gray-500" />
  );

  return (
    <div className="max-w-2xl mx-auto px-5 py-8 space-y-5">
      <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><ShieldCheck size={22} className="text-[#cc2229]" /> Sign-in security</h1>

      {msg && <p className={`text-sm rounded-lg px-4 py-3 border ${msg.ok ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-800'}`}>{msg.text}</p>}

      <section className="bg-white border border-gray-200 rounded-xl p-5">
        <h2 className="font-bold text-gray-900 flex items-center gap-2"><Smartphone size={17} /> Authenticator app</h2>
        <p className="text-sm text-gray-600 mt-1">
          A 6-digit code from an app on your phone, which changes every 30 seconds. Safer than email codes: someone who gets into your email still cannot sign in.
        </p>

        {!status && <p className="text-sm text-gray-400 mt-4">Loading…</p>}

        {status?.enabled && !setup && (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-green-800 flex items-center gap-1.5 font-semibold"><CheckCircle2 size={16} /> On{status.since && ` since ${new Date(status.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`}</p>
            <div className="border-t border-gray-100 pt-4">
              <p className="text-xs text-gray-500 mb-2">New phone? Turn it off with a current code, then set it up again on the new phone.</p>
              <div className="flex items-center gap-2">
                {codeInput}
                <button onClick={() => call('disable')} disabled={busy || code.length !== 6} className="text-sm px-3 py-2 rounded-lg border border-gray-300 text-gray-700 hover:border-gray-500 disabled:opacity-40">Turn off</button>
              </div>
            </div>
          </div>
        )}

        {status && !status.enabled && !setup && (
          <button onClick={() => call('begin')} disabled={busy} className="mt-4 text-sm font-semibold px-4 py-2 rounded-lg bg-gray-900 text-white hover:bg-gray-800 disabled:opacity-50">
            Set up authenticator app
          </button>
        )}

        {setup && (
          <ol className="mt-4 space-y-4 text-sm text-gray-800 list-decimal pl-5">
            <li>Install <b>Microsoft Authenticator</b> or <b>Google Authenticator</b> on your phone.</li>
            <li>
              In the app, add an account and scan this code:
              <div className="mt-2 w-48 h-48 border border-gray-200 rounded-lg p-2 bg-white [&>svg]:w-full [&>svg]:h-full" dangerouslySetInnerHTML={{ __html: setup.qr }} />
              <p className="text-xs text-gray-500 mt-2 flex items-center gap-1"><KeyRound size={12} /> Can&apos;t scan? Enter this key instead: <span className="font-mono text-gray-800 select-all">{setup.secret}</span></p>
            </li>
            <li>
              Type the 6-digit code the app shows:
              <div className="flex items-center gap-2 mt-2">
                {codeInput}
                <button onClick={() => call('confirm')} disabled={busy || code.length !== 6} className="text-sm font-semibold px-4 py-2 rounded-lg bg-gray-900 text-white hover:bg-gray-800 disabled:opacity-40">Turn on</button>
                <button onClick={() => { setSetup(null); setCode(''); }} className="text-sm text-gray-500 hover:text-gray-800 px-2">Cancel</button>
              </div>
            </li>
          </ol>
        )}
      </section>

      <p className="text-xs text-gray-500">
        Lost your phone? On the sign-in screen choose &ldquo;No phone? Email me a code instead&rdquo;, then turn the app off here and set it up on the new phone.
      </p>
    </div>
  );
}
