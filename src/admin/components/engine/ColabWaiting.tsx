import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';

interface Waiting { waiting: number; running: number; oldest: string | null; note: { text: string; stale: boolean } | null }

/**
 * Jobs that wait for the Google Colab notebook (spec C7): how many, and a button that sends the waiting ones back to Modal.
 * Read once when the page opens and again after a move. Never polled, so it costs one database read per visit.
 */
export function ColabWaiting() {
  const [w, setW] = useState<Waiting | null>(null);
  const [moving, setMoving] = useState(false);
  const load = useCallback(() => { void (adminFetch('/academy/ai-jobs/colab') as Promise<Waiting>).then(setW, () => setW(null)); }, []);
  useEffect(load, [load]);
  if (!w?.note) return null;
  const move = async () => {
    if (!window.confirm(`Move the ${w.waiting} waiting job${w.waiting === 1 ? '' : 's'} to Modal? Modal starts on them now and a video counts against the monthly Modal budget.`)) return;
    setMoving(true);
    try {
      const r = await adminFetch('/academy/ai-jobs/colab', { method: 'POST', body: JSON.stringify({ action: 'move-to-modal' }) }) as { moved?: number };
      toast.success(`${r?.moved || 0} job${r?.moved === 1 ? '' : 's'} moved to Modal`);
      load();
    } catch { toast.error('The jobs could not be moved', 'Try again in a minute.'); } finally { setMoving(false); }
  };
  return (
    <div role="status" className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm ${w.note.stale ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
      <span>{w.note.text}</span>
      {w.waiting > 0 && (
        <button type="button" onClick={() => void move()} disabled={moving}
          className="min-h-[36px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 hover:bg-slate-100 disabled:opacity-50">
          {moving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Move them to Modal
        </button>
      )}
    </div>
  );
}
