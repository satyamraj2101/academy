import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * A row that scrolls sideways and shows, with a soft fade, which side still has more in it. The fades only appear while there is
 * something to scroll to, and never block a tap. Used for the category chips of the catalogue.
 */
export function ScrollChips({ children, label, className = '' }: { children: ReactNode; label: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdge({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    measure();
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [measure, children]);

  return (
    <div className={`relative min-w-0 ${className}`}>
      <div ref={ref} onScroll={measure} role="group" aria-label={label} className="hide-scrollbar flex gap-2 overflow-x-auto">
        {children}
      </div>
      <span aria-hidden="true" data-testid="fade-left" className={`pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-bg to-transparent transition-opacity ${edge.left ? 'opacity-100' : 'opacity-0'}`} />
      <span aria-hidden="true" data-testid="fade-right" className={`pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-bg to-transparent transition-opacity ${edge.right ? 'opacity-100' : 'opacity-0'}`} />
    </div>
  );
}
