// Soomy on phones: the same chat in a sheet that rises from the bottom (about 80% of the screen), closed with the button, Escape or a tap outside.
import { useEffect, type ReactNode } from 'react';
import { X, Sparkles } from 'lucide-react';

export function SoomyBottomSheet({ open, onClose, title = 'Ask Soomy', children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-end lg:hidden" data-soomy-panel>
      <button type="button" aria-label="Close Ask Soomy" onClick={onClose} className="absolute inset-0 bg-slate-950/40" />
      <section role="dialog" aria-modal="true" aria-label={title} className="relative flex h-[80dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-floating dark:bg-slate-900">
        <header className="flex items-center gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <Sparkles className="h-4 w-4 text-indigo-600" aria-hidden="true" />
          <h2 className="flex-1 text-sm font-semibold text-slate-900 dark:text-white">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="h-5 w-5" /></button>
        </header>
        <div className="min-h-0 flex-1">{children}</div>
      </section>
    </div>
  );
}
