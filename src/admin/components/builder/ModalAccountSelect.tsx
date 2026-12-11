import { useEffect, useState } from 'react';
import { Server } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { MODAL_ACCOUNT_EVENT, getModalAccount, setModalAccount, type ModalAccountOption } from '../../modalAccount';

let cache: Promise<ModalAccountOption[]> | null = null;
/** Asks the site again next time (used by tests, and after an empty or failed answer). */
export const forgetModalAccounts = () => { cache = null; };
const loadAccounts = () => (cache ||= Promise.resolve(adminFetch('/academy/ai-engine?modalAccounts=1') as Promise<{ accounts?: ModalAccountOption[] }>)
  .then(r => { const a = r?.accounts || []; if (!a.length) cache = null; return a; }).catch(() => { cache = null; return []; }));

export function useModalAccounts() {
  const [accounts, setAccounts] = useState<ModalAccountOption[]>([]);
  const [chosen, setChosen] = useState(getModalAccount());
  useEffect(() => {
    let live = true;
    void loadAccounts().then(a => { if (!live) return; setAccounts(a); if (getModalAccount() && !a.some(x => x.id === getModalAccount())) setModalAccount(''); });
    const sync = () => setChosen(getModalAccount());
    window.addEventListener(MODAL_ACCOUNT_EVENT, sync);
    return () => { live = false; window.removeEventListener(MODAL_ACCOUNT_EVENT, sync); };
  }, []);
  return { accounts, chosen, choose: setModalAccount };
}

/** The dropdown. Shows nothing until the site knows at least one Modal account. */
export function ModalAccountSelect({ className = '' }: { className?: string }) {
  const { accounts, chosen, choose } = useModalAccounts();
  if (!accounts.length) return null;
  return (
    <label className={`inline-flex items-center gap-2 text-sm text-slate-700 ${className}`}>
      <Server className="w-4 h-4 text-slate-500" aria-hidden="true" />
      <span className="whitespace-nowrap">Run on</span>
      <select value={chosen} onChange={e => choose(e.target.value)} aria-label="Modal account to run on"
        className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 text-sm">
        <option value="">Any account</option>
        {accounts.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
      </select>
    </label>
  );
}
