import { useEffect, useState } from 'react';
import { Server } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { COLAB_CHOICE, MODAL_ACCOUNT_EVENT, getModalAccount, setModalAccount, type ModalAccountOption } from '../../modalAccount';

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
    void loadAccounts().then(a => { if (!live) return; setAccounts(a); const c = getModalAccount(); if (c && c !== COLAB_CHOICE && !a.some(x => x.id === c)) setModalAccount(''); });
    const sync = () => setChosen(getModalAccount());
    window.addEventListener(MODAL_ACCOUNT_EVENT, sync);
    return () => { live = false; window.removeEventListener(MODAL_ACCOUNT_EVENT, sync); };
  }, []);
  return { accounts, chosen, choose: setModalAccount };
}

/**
 * The dropdown. Shows nothing until the site knows at least one Modal account. `colab` offers "Google Colab" too: set it on screens whose jobs
 * Colab can do (scripts, reviews, videos). On other screens a Colab choice is shown as "Any account", because that is where those jobs go.
 */
export function ModalAccountSelect({ className = '', colab = false }: { className?: string; colab?: boolean }) {
  const { accounts, chosen, choose } = useModalAccounts();
  if (!accounts.length) return null;
  const onColab = chosen === COLAB_CHOICE;
  return (
    <span className={`inline-flex flex-col gap-1 ${className}`}>
      <label className="inline-flex items-center gap-2 text-sm text-slate-700">
        <Server className="w-4 h-4 text-slate-500" aria-hidden="true" />
        <span className="whitespace-nowrap">Run on</span>
        <select value={onColab && !colab ? '' : chosen} onChange={e => choose(e.target.value)} aria-label="Modal account to run on"
          className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 text-sm">
          <option value="">Any account</option>
          {accounts.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
          {colab && <option value={COLAB_CHOICE}>Google Colab (you start it)</option>}
        </select>
      </label>
      {onColab && colab && <span className="text-xs text-slate-500">Scripts, reviews and videos wait until you open the Colab notebook. Anything else goes to Modal.</span>}
      {onColab && !colab && <span className="text-xs text-slate-500">Colab only makes scripts and videos, so this goes to a Modal account.</span>}
    </span>
  );
}
