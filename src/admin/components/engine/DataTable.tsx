import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown, Search } from 'lucide-react';
import { INPUT } from '../discovery/ui';

export interface Column<T> {
  id: string;
  header: string;
  render: (row: T) => React.ReactNode;
  /** A value to sort by. A column without one is not sortable. */
  sort?: (row: T) => string | number | null | undefined;
  align?: 'left' | 'right';
  /** Width classes, for example "w-56". */
  className?: string;
}

interface Props<T> {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** The text a row is searched by. Without it there is no filter box. */
  filterText?: (row: T) => string;
  empty?: string;
  rowClass?: (row: T) => string;
  /** More under a row, in its own line (a form, for example). */
  below?: (row: T) => React.ReactNode;
  initialSort?: { id: string; dir: 'asc' | 'desc' };
  /** The table scrolls inside this height, so its header stays in view. */
  maxHeight?: string;
}

const cmp = (a: unknown, b: unknown) => {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
};

/**
 * A table that shows every row at once: a header that stays in view while the rows scroll, columns that sort when they can, and a text filter.
 * Nothing is hidden behind a toggle; a row may carry a form under it, which is the only expansion.
 */
export function DataTable<T>({ caption, columns, rows, rowKey, filterText, empty = 'Nothing to show.', rowClass, below, initialSort, maxHeight = 'max-h-[70vh]' }: Props<T>) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ id: string; dir: 'asc' | 'desc' } | null>(initialSort || null);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let list = needle && filterText ? rows.filter(r => filterText(r).toLowerCase().includes(needle)) : rows;
    const col = sort && columns.find(c => c.id === sort.id);
    if (col?.sort) { const f = col.sort, d = sort!.dir === 'asc' ? 1 : -1; list = [...list].sort((a, b) => d * cmp(f(a), f(b))); }
    return list;
  }, [rows, q, sort, columns, filterText]);

  const toggle = (c: Column<T>) => { if (!c.sort) return; setSort(s => (s?.id === c.id ? (s.dir === 'asc' ? { id: c.id, dir: 'desc' } : null) : { id: c.id, dir: 'asc' })); };

  return (
    <div className="space-y-3">
      {filterText && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative"><Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden /><input type="search" aria-label={`Filter ${caption.toLowerCase()}`} placeholder="Filter" className={`${INPUT} !w-56 !pl-9`} value={q} onChange={e => setQ(e.target.value)} /></div>
          <span className="text-xs text-slate-500 tabular-nums" role="status">{shown.length === rows.length ? `${rows.length} row${rows.length === 1 ? '' : 's'}` : `${shown.length} of ${rows.length}`}</span>
        </div>
      )}
      <div className={`overflow-auto rounded-xl border border-slate-200 bg-white ${maxHeight}`}>
        <table className="w-full text-sm border-separate border-spacing-0">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map(c => {
                const dir = sort?.id === c.id ? sort.dir : null;
                return (
                  <th key={c.id} scope="col" aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : c.sort ? 'none' : undefined}
                    className={`sticky top-0 z-10 bg-slate-50 border-b border-slate-200 px-4 h-10 text-xs font-medium text-slate-500 whitespace-nowrap ${c.align === 'right' ? 'text-right' : 'text-left'} ${c.className || ''}`}>
                    {c.sort ? (
                      <button type="button" className="inline-flex items-center gap-1 hover:text-slate-900" onClick={() => toggle(c)}>
                        {c.header}
                        {dir === 'asc' ? <ArrowUp className="w-3 h-3" aria-hidden /> : dir === 'desc' ? <ArrowDown className="w-3 h-3" aria-hidden /> : <ChevronsUpDown className="w-3 h-3 text-slate-300" aria-hidden />}
                      </button>
                    ) : c.header}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={columns.length} className="px-3 py-6 text-center text-sm text-slate-500">{rows.length ? 'No row matches the filter.' : empty}</td></tr>}
            {shown.map(r => {
              const extra = below?.(r);
              return (
                <RowGroup key={rowKey(r)}>
                  <tr className={`align-top transition-colors hover:bg-slate-50/70 ${rowClass?.(r) || ''}`}>
                    {columns.map(c => <td key={c.id} className={`px-4 py-3 border-b border-slate-100 ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}>{c.render(r)}</td>)}
                  </tr>
                  {extra && <tr><td colSpan={columns.length} className="px-4 py-4 border-b border-slate-100 bg-slate-50/60">{extra}</td></tr>}
                </RowGroup>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const RowGroup = ({ children }: { children: React.ReactNode }) => <>{children}</>;
