import { isValidElement, useEffect, useMemo, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import DOMPurify from 'dompurify';
import { Lightbulb, TriangleAlert, Sparkles, Compass, Info } from 'lucide-react';
import { MermaidDiagram, hydrateDiagrams, useIsDark } from '../MermaidDiagram';
import { remarkReader, cleanLessonText, type CalloutKind } from '../../lib/reader';

// Older lessons were authored as HTML; those are sanitised and drawn as they are.
export const HTML_CONTENT = /^\s*<(?:h[1-6]|p|div|ul|ol|table|section|article|blockquote|figure)[\s>]/i;

const CALLOUT: Record<CalloutKind, { icon: typeof Lightbulb; box: string; label: string }> = {
  idea: { icon: Lightbulb, box: 'border-indigo-500/40 bg-indigo-50 dark:border-indigo-400/40 dark:bg-indigo-400/10', label: 'text-indigo-700 dark:text-indigo-300' },
  tip: { icon: Sparkles, box: 'border-emerald-500/40 bg-emerald-50 dark:border-emerald-400/40 dark:bg-emerald-400/10', label: 'text-emerald-700 dark:text-emerald-300' },
  warning: { icon: TriangleAlert, box: 'border-amber-500/50 bg-amber-50 dark:border-amber-400/40 dark:bg-amber-400/10', label: 'text-amber-800 dark:text-amber-300' },
  important: { icon: Info, box: 'border-sky-500/40 bg-sky-50 dark:border-sky-400/40 dark:bg-sky-400/10', label: 'text-sky-800 dark:text-sky-300' },
  example: { icon: Compass, box: 'border-slate-300 bg-slate-50 dark:border-slate-600 dark:bg-slate-800/60', label: 'text-slate-700 dark:text-slate-300' },
};

/** A quote in the notes, drawn as a callout with a label and an icon. */
function Callout({ kind, label, children }: { kind: CalloutKind; label: string; children: React.ReactNode }) {
  const c = CALLOUT[kind] || CALLOUT.idea;
  const Icon = c.icon;
  return (
    <aside aria-label={label} className={`reader-callout my-6 rounded-card border-l-4 px-5 py-4 ${c.box}`}>
      <p className={`mb-1.5 flex items-center gap-2 text-sm font-semibold ${c.label}`}><Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />{label}</p>
      <div className="[&>p]:my-0 [&>p+p]:mt-2 text-slate-800 dark:text-slate-200">{children}</div>
    </aside>
  );
}

/** A link in the notes to another site opens in a new tab, so following it never replaces the lesson the learner is in. */
export const isExternal = (href: string | undefined) => !!href && /^(https?:)?\/\//i.test(href);
/** For older HTML lessons: the same rule, applied to every link in the sanitised markup. */
export function openLinksInNewTab(html: string): string {
  if (typeof document === 'undefined') return html;
  const t = document.createElement('template');
  t.innerHTML = html;
  t.content.querySelectorAll('a[href]').forEach(a => { if (isExternal(a.getAttribute('href') || '')) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer'); } });
  return t.innerHTML;
}

const COMPONENTS: React.ComponentProps<typeof ReactMarkdown>['components'] = {
  a: ({ href, children }) => (isExternal(href) ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <a href={href}>{children}</a>),
  // The chapter title is the section's h3, so headings inside a chapter start one level lower.
  h3: ({ children }) => <h4>{children}</h4>,
  h4: ({ children }) => <h5>{children}</h5>,
  blockquote: (props) => {
    const p = props as Record<string, unknown>;
    return <Callout kind={(p['data-callout'] as CalloutKind) || 'idea'} label={(p['data-label'] as string) || 'Remember'}>{props.children}</Callout>;
  },
  table: ({ children }) => <div className="reader-table"><table>{children}</table></div>,
  // A fenced ```mermaid block becomes a drawn diagram; every other code block renders as before.
  pre: ({ children }) => {
    const child = Array.isArray(children) ? children[0] : children;
    const props = isValidElement(child) ? (child.props as { className?: string; children?: unknown }) : null;
    if (props && /\blanguage-mermaid\b/.test(props.className || '')) return <MermaidDiagram code={String(props.children ?? '')} />;
    return <pre>{children}</pre>;
  },
};

const PROSE =
  'reader-prose prose prose-slate dark:prose-invert max-w-none text-slate-700 dark:text-slate-300 ' +
  'prose-headings:font-medium prose-headings:tracking-tight prose-headings:text-slate-900 dark:prose-headings:text-white ' +
  'prose-h4:mt-9 prose-h4:mb-3 prose-h4:text-lg prose-h5:mt-6 ' +
  'prose-li:marker:text-indigo-500 dark:prose-li:marker:text-indigo-400 ' +
  'prose-strong:font-semibold prose-strong:text-slate-900 dark:prose-strong:text-white ' +
  'prose-a:font-medium prose-a:text-indigo-600 dark:prose-a:text-indigo-300 ' +
  'prose-code:rounded prose-code:bg-slate-100 dark:prose-code:bg-slate-800 prose-code:px-1.5 prose-code:py-0.5 prose-code:font-normal prose-code:before:content-none prose-code:after:content-none ' +
  'prose-img:rounded-control prose-img:shadow-raised';

function Html({ content }: { content: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const dark = useIsDark();
  const html = useMemo(() => ({ __html: openLinksInNewTab(DOMPurify.sanitize(content)) }), [content]);
  useEffect(() => (ref.current ? hydrateDiagrams(ref.current, dark) : undefined), [html, dark]);
  return <div ref={ref} className={PROSE} dangerouslySetInnerHTML={html} />;
}

/** One chapter's text. Markdown by default, sanitised HTML for older lessons. */
export function ReaderProse({ content: stored }: { content: string }) {
  const content = useMemo(() => cleanLessonText(stored), [stored]);
  if (HTML_CONTENT.test(content)) return <Html content={content} />;
  return (
    <div className={PROSE}>
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath, remarkReader]} rehypePlugins={[rehypeKatex]} components={COMPONENTS}>{content}</ReactMarkdown>
    </div>
  );
}
