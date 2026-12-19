import { useCallback, useEffect, useState } from 'react';
import { academyAPI } from '../academy/api';

/** The privacy line shown wherever a student sets their certificate name or anyone checks a certificate. */
export const CERTIFICATE_PRIVACY_LINE = 'Anyone you share a certificate code with can see the name, course and issue date on it.';

export interface CertificateNameState {
  /** False until the saved name has loaded. */
  ready: boolean;
  name: string;
  setName: (name: string) => void;
  /** The name is already on an issued certificate, so only support can change it. */
  locked: boolean;
  error: string;
  /** Saves (confirms) the name. Returns false and sets error when it could not be saved. */
  confirm: () => Promise<boolean>;
}

/**
 * Loads and confirms the name a student wants printed on their certificates. Pass enabled=false for a course without a
 * certificate, so nothing is asked.
 */
export function useCertificateName(enabled: boolean): CertificateNameState {
  const [ready, setReady] = useState(false);
  const [name, setName] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    academyAPI.certificates.getName()
      .then((res: any) => {
        if (!alive) return;
        setName(res?.suggestedName || '');
        setSaved(res?.certificateName || null);
        setLocked(!!res?.locked);
      })
      .catch(() => { /* the field starts empty; the server still checks at enrolment */ })
      .finally(() => alive && setReady(true));
    return () => { alive = false; };
  }, [enabled]);

  const confirm = useCallback(async () => {
    if (!enabled || locked) return true;
    const trimmed = name.replace(/\s+/g, ' ').trim();
    if (saved && saved === trimmed) return true;
    setError('');
    try {
      const res: any = await academyAPI.certificates.confirmName(trimmed);
      setSaved(res?.certificateName || trimmed);
      return true;
    } catch (err: any) {
      setError(err?.message || 'Could not save your name. Please try again.');
      return false;
    }
  }, [enabled, locked, name, saved]);

  return { ready: enabled ? ready : true, name, setName, locked, error, confirm };
}

/** The field itself: the name as it will be printed, with what it is for and who can see it. */
export function CertificateNameField({ state }: { state: CertificateNameState }) {
  return (
    <div className="mb-4">
      <label htmlFor="certificate-name" className="block text-sm font-medium text-slate-900 dark:text-white mb-1.5">
        Name on your certificate
      </label>
      <input
        id="certificate-name"
        type="text"
        autoComplete="name"
        maxLength={100}
        value={state.name}
        disabled={state.locked || !state.ready}
        onChange={(e) => state.setName(e.target.value)}
        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-control px-4 py-2.5 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 disabled:opacity-70"
        aria-describedby="certificate-name-help"
        aria-invalid={state.error ? true : undefined}
      />
      <p id="certificate-name-help" className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
        {state.locked
          ? 'This name is on a certificate you already have. Contact support to correct it.'
          : 'Check the spelling. This exact name is printed on every certificate you earn, and you can’t change it once one is issued.'}
        {' '}{CERTIFICATE_PRIVACY_LINE}
      </p>
      {state.error && <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400 mt-1.5">{state.error}</p>}
    </div>
  );
}
