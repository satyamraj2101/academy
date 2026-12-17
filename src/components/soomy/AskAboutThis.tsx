// "Ask about this": a small button that appears beside text the student selects in the lesson. Selections inside Soomy's own panel, inputs and the video stage are ignored.
import { useEffect, useState } from 'react';
import { Lightbulb } from 'lucide-react';

export const MIN_SELECTION = 8, MAX_SELECTION = 600;
/** The selected lesson text worth asking about, or null. Pure, so it is easy to test. */
export function usableSelection(text: string, anchor: Element | null): string | null {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length < MIN_SELECTION) return null;
  if (anchor?.closest?.('[data-soomy-panel], input, textarea, [data-video-stage], nav, button')) return null;
  return t.slice(0, MAX_SELECTION);
}

export function AskAboutThis({ onAsk, enabled = true }: { onAsk: (selection: string) => void; enabled?: boolean }) {
  const [sel, setSel] = useState<{ text: string; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!enabled) { setSel(null); return; }
    const read = () => {
      const s = window.getSelection?.();
      if (!s || s.isCollapsed || !s.rangeCount) return setSel(null);
      const node = s.anchorNode?.nodeType === 1 ? (s.anchorNode as Element) : s.anchorNode?.parentElement || null;
      const text = usableSelection(s.toString(), node);
      if (!text) return setSel(null);
      const r = s.getRangeAt(0).getBoundingClientRect();
      setSel({ text, x: Math.min(Math.max(r.left + r.width / 2, 80), window.innerWidth - 80), y: Math.max(r.top - 8, 48) });
    };
    const later = () => setTimeout(read, 0);
    document.addEventListener('mouseup', later); document.addEventListener('keyup', later); document.addEventListener('touchend', later);
    return () => { document.removeEventListener('mouseup', later); document.removeEventListener('keyup', later); document.removeEventListener('touchend', later); };
  }, [enabled]);
  if (!sel) return null;
  return (
    <button type="button" data-soomy-panel onMouseDown={e => e.preventDefault()} onClick={() => { onAsk(sel.text); setSel(null); window.getSelection?.()?.removeAllRanges(); }}
      style={{ position: 'fixed', left: sel.x, top: sel.y, transform: 'translate(-50%, -100%)' }}
      className="z-[70] inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white shadow-floating hover:bg-indigo-700">
      <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />Ask about this
    </button>
  );
}
