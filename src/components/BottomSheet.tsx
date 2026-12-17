import type { ReactNode } from 'react';
import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react';
import { X } from 'lucide-react';

/**
 * A panel that rises from the bottom of the screen, for the controls that sit in a sidebar on a wide screen (catalogue filters).
 * It traps focus, closes on Escape or a tap outside, and keeps its footer (the action) pinned while the body scrolls.
 */
export function BottomSheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <Dialog open={open} onClose={onClose} className="relative z-[90]">
      <DialogBackdrop transition className="fixed inset-0 bg-black/50 transition-opacity duration-200 data-[closed]:opacity-0" />
      <div className="fixed inset-x-0 bottom-0 flex justify-center">
        <DialogPanel transition className="flex max-h-[85vh] w-full max-w-xl flex-col rounded-t-feature border border-b-0 border-line bg-raised shadow-floating transition-transform duration-200 ease-out data-[closed]:translate-y-full">
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <DialogTitle className="text-base font-semibold text-ink">{title}</DialogTitle>
            <button type="button" onClick={onClose} aria-label={`Close ${title.toLowerCase()}`} className="flex h-11 w-11 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-ink">
              <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
          {footer && <div className="border-t border-line px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
        </DialogPanel>
      </div>
    </Dialog>
  );
}
