import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Dialog, DialogBackdrop, DialogPanel } from '@headlessui/react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, X } from 'lucide-react';
import { academyAPI } from './api';
import { useAcademy } from './context';
import { openClerk, rememberReferral } from './clerk';
import { toast } from 'sonner';

export type AuthMode = 'signin' | 'signup' | 'forgot' | 'reset' | '2fa';

interface OpenOptions {
  /** Where to go after signing in. Default: the dashboard. */
  redirect?: string;
  /** Password reset token from the emailed link. */
  token?: string;
  /** Called when the person closes the dialog without signing in. */
  onDismiss?: () => void;
}

interface AuthDialogApi {
  openAuth: (mode: AuthMode, options?: OpenOptions) => void;
  closeAuth: () => void;
}

const AuthDialogContext = createContext<AuthDialogApi | null>(null);

export function useAuthDialog(): AuthDialogApi {
  const ctx = useContext(AuthDialogContext);
  if (!ctx) throw new Error('useAuthDialog must be used within an AuthDialogProvider');
  return ctx;
}

const FIELD = 'min-h-[48px] w-full rounded-control border border-slate-300 bg-white px-4 text-base text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#0a255c] focus:ring-2 focus:ring-sky-400/40 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-sky-400';
const LABEL = 'mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300';
const PRIMARY = 'flex min-h-[48px] w-full items-center justify-center gap-2 rounded-control bg-primary text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:opacity-60';
const LINK = 'font-medium text-link hover:underline';

const strongEnough = (p: string) => p.length >= 8 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /[0-9]/.test(p);

function PasswordField({ id, label, value, onChange, disabled, autoComplete, hint }: {
  id: string; label: string; value: string; onChange: (v: string) => void; disabled?: boolean; autoComplete: string; hint?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      <div className="relative">
        <input
          id={id} type={show ? 'text' : 'password'} required disabled={disabled} value={value} autoComplete={autoComplete}
          onChange={e => onChange(e.target.value)} className={`${FIELD} pr-12`}
        />
        <button
          type="button" onClick={() => setShow(s => !s)} aria-label={show ? 'Hide password' : 'Show password'}
          className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center text-slate-500 transition-colors hover:text-slate-900 dark:hover:text-white"
        >
          {show ? <EyeOff className="h-5 w-5" strokeWidth={1.5} /> : <Eye className="h-5 w-5" strokeWidth={1.5} />}
        </button>
      </div>
      {hint && <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  );
}

function AuthForm({ mode, options, setMode, close }: {
  mode: AuthMode; options: OpenOptions; setMode: (m: AuthMode) => void; close: () => void;
}) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { refreshUser } = useAcademy();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode] = useState(searchParams.get('ref') || '');
  const [tempToken, setTempToken] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  const go = async () => {
    await refreshUser();
    close();
    navigate(options.redirect || '/dashboard', { replace: true });
  };

  const run = (fn: () => Promise<void>) => async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try { await fn(); } catch (err: any) { setError(err?.message || 'Something went wrong. Try again.'); } finally { setLoading(false); }
  };

  const signIn = run(async () => {
    const res: any = await academyAPI.auth.login({ email, password });
    if (res?.requires2FA) { setTempToken(res.tempToken); setMode('2fa'); return; }
    await go();
  });
  const verify = run(async () => {
    if (!code.trim()) throw new Error('Enter the 6-digit code from your authenticator app');
    await academyAPI.auth.verify2FA(tempToken!, code.trim());
    await go();
  });
  const signUp = run(async () => {
    if (!strongEnough(password)) throw new Error('Use at least 8 characters with an upper case letter, a lower case letter and a number');
    await academyAPI.auth.register({ fullName: `${firstName.trim()} ${lastName.trim()}`.trim(), email, password, referralCode });
    await go();
  });
  const forgot = run(async () => {
    const res = await fetch('/api/academy/auth/forgot-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
    if (!res.ok) throw new Error('We could not send the email. Try again in a moment.');
    setNotice('If that email has an account, a reset link is on its way. It works for one hour.');
  });
  const reset = run(async () => {
    if (!strongEnough(password)) throw new Error('Use at least 8 characters with an upper case letter, a lower case letter and a number');
    const res = await fetch('/api/academy/auth/reset-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: options.token, password }) });
    if (!res.ok) {
      const data: any = await res.json().catch(() => ({}));
      throw new Error(data?.error || 'This reset link is invalid or has expired');
    }
    setPassword('');
    setNotice('Password updated. You can sign in now.');
    setMode('signin');
  });

  const titles: Record<AuthMode, [string, string]> = {
    signin: ['Welcome back', 'Sign in to pick up where you left off.'],
    signup: ['Create your free account', 'Joining is free. Browse the catalog and enroll in a course when you are ready.'],
    forgot: ['Reset your password', 'We will email you a link to choose a new one.'],
    reset: ['Choose a new password', 'Use the one you will remember.'],
    '2fa': ['Two-factor code', 'Enter the code from your authenticator app.'],
  };
  const [title, subtitle] = titles[mode];

  return (
    <>
      <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">{title}</h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{subtitle}</p>

      <div aria-live="polite">
        {error && (
          <p role="alert" className="mt-5 flex items-start gap-2 rounded-control border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" /> {error}
          </p>
        )}
        {notice && (
          <p className="mt-5 flex items-start gap-2 rounded-control border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" /> {notice}
          </p>
        )}
      </div>

      {mode === 'signin' && (
        <form onSubmit={signIn} className="mt-6 space-y-4">
          <div>
            <label htmlFor="auth-email" className={LABEL}>Email</label>
            <input id="auth-email" type="email" required autoFocus autoComplete="email" disabled={loading} value={email} onChange={e => setEmail(e.target.value)} className={FIELD} placeholder="jane@company.com" />
          </div>
          <div>
            <PasswordField id="auth-password" label="Password" value={password} onChange={setPassword} disabled={loading} autoComplete="current-password" />
            <button type="button" onClick={() => { setError(''); setNotice(''); setMode('forgot'); }} className={`mt-2 text-sm ${LINK}`}>Forgot password</button>
          </div>
          <button disabled={loading} className={PRIMARY}>{loading ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Signing in" /> : 'Sign in'}</button>
        </form>
      )}

      {mode === '2fa' && (
        <form onSubmit={verify} className="mt-6 space-y-4">
          <div>
            <label htmlFor="auth-code" className={LABEL}>Verification code</label>
            <input id="auth-code" inputMode="numeric" autoComplete="one-time-code" autoFocus required maxLength={6} disabled={loading} value={code} onChange={e => setCode(e.target.value)} className={`${FIELD} text-center font-mono text-xl tracking-[0.4em]`} placeholder="000000" />
          </div>
          <button disabled={loading} className={PRIMARY}>{loading ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Checking code" /> : 'Verify and sign in'}</button>
          <button type="button" onClick={() => { setTempToken(null); setCode(''); setError(''); setMode('signin'); }} className={`block w-full text-center text-sm ${LINK}`}>Back to sign in</button>
        </form>
      )}

      {mode === 'signup' && (
        <form onSubmit={signUp} className="mt-6 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="auth-first" className={LABEL}>First name</label>
              <input id="auth-first" required autoFocus autoComplete="given-name" disabled={loading} value={firstName} onChange={e => setFirstName(e.target.value)} className={FIELD} />
            </div>
            <div>
              <label htmlFor="auth-last" className={LABEL}>Last name</label>
              <input id="auth-last" required autoComplete="family-name" disabled={loading} value={lastName} onChange={e => setLastName(e.target.value)} className={FIELD} />
            </div>
          </div>
          <div>
            <label htmlFor="auth-email" className={LABEL}>Email</label>
            <input id="auth-email" type="email" required autoComplete="email" disabled={loading} value={email} onChange={e => setEmail(e.target.value)} className={FIELD} placeholder="jane@company.com" />
          </div>
          <PasswordField id="auth-password" label="Password" value={password} onChange={setPassword} disabled={loading} autoComplete="new-password" hint="At least 8 characters, with upper and lower case and a number" />
          {referralCode && <p className="text-xs text-slate-500 dark:text-slate-400">Invited with code <span className="font-mono text-slate-700 dark:text-slate-300">{referralCode}</span></p>}
          <button disabled={loading} className={PRIMARY}>{loading ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Creating account" /> : 'Create account'}</button>
        </form>
      )}

      {mode === 'forgot' && (
        <form onSubmit={forgot} className="mt-6 space-y-4">
          <div>
            <label htmlFor="auth-email" className={LABEL}>Email</label>
            <input id="auth-email" type="email" required autoFocus autoComplete="email" disabled={loading} value={email} onChange={e => setEmail(e.target.value)} className={FIELD} placeholder="jane@company.com" />
          </div>
          <button disabled={loading} className={PRIMARY}>{loading ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Sending" /> : 'Send reset link'}</button>
        </form>
      )}

      {mode === 'reset' && (
        <form onSubmit={reset} className="mt-6 space-y-4">
          <PasswordField id="auth-password" label="New password" value={password} onChange={setPassword} disabled={loading} autoComplete="new-password" hint="At least 8 characters, with upper and lower case and a number" />
          <button disabled={loading} className={PRIMARY}>{loading ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Saving" /> : 'Save password'}</button>
        </form>
      )}

      <p className="mt-6 border-t border-slate-200 pt-5 text-center text-sm text-slate-600 dark:border-slate-800 dark:text-slate-400">
        {mode === 'signup' ? (
          <>Already have an account? <button type="button" onClick={() => { setError(''); setNotice(''); setMode('signin'); }} className={LINK}>Sign in</button></>
        ) : mode === 'signin' ? (
          <>New here? <button type="button" onClick={() => { setError(''); setNotice(''); setMode('signup'); }} className={LINK}>Create an account</button></>
        ) : (
          <button type="button" onClick={() => { setError(''); setNotice(''); setMode('signin'); }} className={LINK}>Back to sign in</button>
        )}
      </p>
    </>
  );
}

/** Sign in, sign up and password reset in one dialog that opens over whatever page the person is on. */
export function AuthDialogProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ mode: AuthMode; options: OpenOptions; path: string } | null>(null);
  const location = useLocation();

  const { authProvider, clerk } = useAcademy();
  // A request made before the page knows which sign-in this site uses waits here, then opens the right one.
  const pending = useRef<{ mode: AuthMode; options: OpenOptions } | null>(null);

  const show = useCallback((mode: AuthMode, options: OpenOptions) => {
    if (authProvider === 'clerk') {
      // Students sign in with Clerk: its own window does sign up, sign in, password reset and two-step codes.
      rememberReferral(new URLSearchParams(window.location.search).get('ref'));
      if (clerk) openClerk(clerk, mode === 'signup' ? 'signup' : 'signin', options.redirect);
      else toast.error('Sign-in could not load. Check your connection and try again.');
      return;
    }
    setState({ mode, options, path: window.location.pathname });
  }, [authProvider, clerk]);

  const closeAuth = useCallback(() => setState(null), []);
  const openAuth = useCallback((mode: AuthMode, options: OpenOptions = {}) => {
    if (authProvider === 'loading') { pending.current = { mode, options }; return; }
    show(mode, options);
  }, [authProvider, show]);
  const api = useMemo(() => ({ openAuth, closeAuth }), [openAuth, closeAuth]);

  useEffect(() => {
    if (authProvider === 'loading' || !pending.current) return;
    const p = pending.current;
    pending.current = null;
    show(p.mode, p.options);
  }, [authProvider, show]);

  // The dialog belongs to the page it was opened on: if the page changes underneath it, it closes.
  useEffect(() => { if (state && location.pathname !== state.path) setState(null); }, [location.pathname]);

  const dismiss = () => {
    const cb = state?.options.onDismiss;
    setState(null);
    cb?.();
  };

  return (
    <AuthDialogContext.Provider value={api}>
      {children}
      <Dialog open={!!state} onClose={dismiss} className="relative z-[80]">
        <DialogBackdrop className="fixed inset-0 bg-slate-900/60 transition-opacity data-[closed]:opacity-0" />
        <div className="fixed inset-0 flex items-end justify-center overflow-y-auto p-0 sm:items-center sm:p-6">
          <DialogPanel className="relative w-full max-w-[440px] rounded-t-feature bg-white p-6 shadow-floating dark:bg-slate-900 sm:rounded-feature sm:p-8">
            <button type="button" onClick={dismiss} aria-label="Close" className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-control text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white">
              <X className="h-5 w-5" strokeWidth={1.5} />
            </button>
            {state && (
              <AuthForm
                key={state.mode === 'signup' ? 'signup' : state.mode === 'signin' || state.mode === '2fa' ? 'signin' : state.mode}
                mode={state.mode}
                options={state.options}
                setMode={(m) => setState(s => (s ? { ...s, mode: m } : s))}
                close={() => setState(null)}
              />
            )}
          </DialogPanel>
        </div>
      </Dialog>
    </AuthDialogContext.Provider>
  );
}

/** The /login, /signup and /reset-password addresses still work: they show `children` behind the dialog. */
export function AuthRoute({ mode, children }: { mode: AuthMode; children: React.ReactNode }) {
  const { openAuth, closeAuth } = useAuthDialog();
  const { user, loading } = useAcademy();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const from = (location.state as any)?.from?.pathname as string | undefined;
  const token = searchParams.get('token') || undefined;

  useEffect(() => {
    if (loading) return;
    if (user) { navigate(from || '/dashboard', { replace: true }); return; }
    openAuth(mode, { redirect: from, token, onDismiss: () => navigate('/', { replace: true }) });
    return () => closeAuth();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, user, loading]);

  return <>{children}</>;
}
