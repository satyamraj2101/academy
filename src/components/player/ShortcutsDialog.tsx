import { Dialog, DialogPanel, DialogBackdrop, DialogTitle } from '@headlessui/react';
import { X } from 'lucide-react';
import { SHORTCUTS } from '../../lib/playerPrefs';

/** The list of keyboard shortcuts, opened with "?". */
export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} className="relative z-[60]">
      <DialogBackdrop className="fixed inset-0 bg-black/50" />
      <div className="fixed inset-0 flex items-center justify-center p-4">
        <DialogPanel className="w-full max-w-sm rounded-card bg-white p-5 shadow-floating dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <DialogTitle className="text-base font-medium text-slate-900 dark:text-white">Keyboard shortcuts</DialogTitle>
            <button onClick={onClose} aria-label="Close" className="inline-flex h-11 w-11 items-center justify-center rounded-control text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="h-5 w-5" aria-hidden="true" /></button>
          </div>
          <dl className="divide-y divide-slate-200 dark:divide-slate-800">
            {SHORTCUTS.map(s => (
              <div key={s.keys} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                <dt className="text-slate-700 dark:text-slate-300">{s.does}</dt>
                <dd><kbd className="rounded-control border border-slate-300 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200">{s.keys}</kbd></dd>
              </div>
            ))}
          </dl>
        </DialogPanel>
      </div>
    </Dialog>
  );
}
