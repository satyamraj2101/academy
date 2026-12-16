import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';

export interface OtherEditor { email: string; name: string; seenAt: string }
export const PRESENCE_EVERY_MS = 30_000;

/** R9: says when someone else has this lesson open in the editor, so two people do not edit it at the same time without knowing. */
export function EditingPresence({ lessonId }: { lessonId: string }) {
  const [others, setOthers] = useState<OtherEditor[]>([]);
  useEffect(() => {
    let live = true;
    const ping = () => adminFetch('/academy/lesson-presence', { method: 'POST', body: JSON.stringify({ lessonId }) })
      .then((r: any) => { if (live) setOthers(Array.isArray(r?.others) ? r.others : []); })
      .catch(() => { /* the warning is a help, never a blocker */ });
    void ping();
    const t = setInterval(ping, PRESENCE_EVERY_MS);
    return () => {
      live = false; clearInterval(t);
      void adminFetch(`/academy/lesson-presence?lessonId=${encodeURIComponent(lessonId)}`, { method: 'DELETE' }).catch(() => {});
    };
  }, [lessonId]);
  if (!others.length) return null;
  const names = others.map(o => o.name).join(' and ');
  return (
    <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <Users className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
      <span>{names} {others.length === 1 ? 'has' : 'have'} this lesson open too. If you both save, the second save is stopped and asks before it replaces the first.</span>
    </div>
  );
}
