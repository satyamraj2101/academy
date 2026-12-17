import { useEffect, useState } from 'react';

/** True at the width where the lesson player has a right-hand slot (Tailwind lg, 1024px). Below it Soomy is a bottom sheet. */
export function useIsDesktop(): boolean {
  const q = '(min-width: 1024px)';
  const [on, setOn] = useState(() => typeof window === 'undefined' || !window.matchMedia ? true : window.matchMedia(q).matches);
  useEffect(() => {
    if (!window.matchMedia) return;
    const m = window.matchMedia(q), f = () => setOn(m.matches);
    f(); m.addEventListener?.('change', f); return () => m.removeEventListener?.('change', f);
  }, []);
  return on;
}

/** The / key opens Soomy, unless the student is typing, or a modifier is held. */
export function useSlashOpensSoomy(open: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable)) return;
      e.preventDefault(); open();
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [open]);
}
