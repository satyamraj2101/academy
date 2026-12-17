// The Ask Soomy tutor chat. Standalone: give it the lesson and it does the rest (history, streaming, citations, thumbs, daily count).
// It sits in the right-hand slot of the lesson player (and in a bottom sheet on phones); it knows nothing about the player around it.
import { useCallback, useEffect, useRef, useState, isValidElement, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { Send, Sparkles, ThumbsUp, ThumbsDown, BookOpen, Info } from 'lucide-react';
import { MermaidDiagram } from '../MermaidDiagram';
import { askSoomy, soomyHistory, rateSoomy, sourceHref, sourceLabel, SoomyError, type SoomySource } from '../../lib/soomyStream';
import { STARTER_QUESTIONS, AI_LABEL, PRIVACY_NOTE, CAP_NOTE } from '../../lib/soomyText';

export interface SoomySeed { question: string; selection?: string; nonce: number }
interface Msg { id?: string; role: 'user' | 'assistant'; content: string; sources?: SoomySource[]; rating?: number; pending?: boolean; notice?: boolean }

const mdComponents = {
  pre: ({ children }: any) => {
    const child = Array.isArray(children) ? children[0] : children;
    const p = isValidElement(child) ? (child.props as { className?: string; children?: unknown }) : null;
    if (p && /\blanguage-mermaid\b/.test(p.className || '')) return <MermaidDiagram code={String(p.children ?? '')} />;
    return <pre>{children}</pre>;
  },
};

export function SoomyChat({ lessonId, courseId, seed }: { lessonId: string; courseId: string; lessonTitle?: string; seed?: SoomySeed | null }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState<{ remaining: number; cap: number } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const used = useRef<number>(-1);

  useEffect(() => {
    let live = true; setMsgs([]);
    soomyHistory(lessonId).then(h => {
      if (!live || !h) return;
      setMsgs(cur => cur.length ? cur : h.messages.map(m => ({ id: m.id, role: m.role, content: m.content, sources: m.sources, rating: m.rating })));   // never over a question asked while history loaded
      setLeft({ remaining: h.remaining, cap: h.cap });
    });
    return () => { live = false; };
  }, [lessonId]);
  useEffect(() => { end.current?.scrollIntoView?.({ behavior: 'smooth' }); }, [msgs]);

  const ask = useCallback(async (text: string, selection?: string) => {
    const question = text.trim();
    if (!question || busy) return;
    setInput(''); setBusy(true);
    setMsgs(m => [...m, { role: 'user', content: question }, { role: 'assistant', content: '', pending: true }]);
    const patch = (f: (m: Msg) => Msg) => setMsgs(all => all.map((m, i) => i === all.length - 1 ? f(m) : m));
    let counted = false;
    try {
      await askSoomy({ lessonId, question, selection }, e => {
        if (e.type === 'meta') { patch(m => ({ ...m, sources: e.sources })); counted = !e.cached && (e.level === 'hint' || e.level === 'answer'); }
        else if (e.type === 'delta') patch(m => ({ ...m, content: m.content + e.t }));
        else if (e.type === 'replace') patch(m => ({ ...m, content: e.t }));
        else if (e.type === 'error') patch(m => ({ ...m, content: m.content || e.message, notice: true }));
        else if (e.type === 'done') patch(m => ({ ...m, id: e.messageId || undefined, pending: false }));
      });
      if (counted) setLeft(l => l ? { ...l, remaining: Math.max(0, l.remaining - 1) } : l);
    } catch (err) {
      const text = err instanceof SoomyError ? err.message : 'Soomy could not answer just now. Try again in a moment.';
      if (err instanceof SoomyError && err.code === 'cap') setLeft(l => l ? { ...l, remaining: 0 } : l);
      patch(m => ({ ...m, content: text, pending: false, notice: true }));
    } finally { setBusy(false); patch(m => ({ ...m, pending: false })); }
  }, [busy, lessonId]);

  useEffect(() => { if (seed && seed.nonce !== used.current) { used.current = seed.nonce; void ask(seed.question, seed.selection); } }, [seed, ask]);

  const rate = async (i: number, r: 1 | -1) => {
    const m = msgs[i]; if (!m?.id) return;
    const next = m.rating === r ? 0 : r;
    setMsgs(all => all.map((x, k) => k === i ? { ...x, rating: next } : x));
    if (!(await rateSoomy(m.id, next as 1 | -1 | 0))) setMsgs(all => all.map((x, k) => k === i ? { ...x, rating: m.rating } : x));
  };

  const empty = msgs.length === 0;
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="soomy-chat">
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {empty && (
          <div>
            <p className="text-sm text-slate-700 dark:text-slate-300">I'm Soomy, your study helper. Ask me about this lesson and I'll guide you to the answer. Say "just tell me" when you want it spelled out.</p>
            <p className="mb-2 mt-4 text-xs text-slate-500">Try one of these</p>
            <div className="flex flex-col gap-2">
              {STARTER_QUESTIONS.map(q => <button key={q} type="button" onClick={() => void ask(q)} className="min-h-[40px] rounded-control border border-slate-200 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">{q}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m, i) => m.role === 'user' ? (
          <div key={i} className="flex justify-end"><p className="max-w-[85%] whitespace-pre-wrap rounded-card rounded-tr-sm bg-indigo-600 px-4 py-2.5 text-sm text-white">{m.content}</p></div>
        ) : (
          <div key={i} className="max-w-[95%]" data-testid="soomy-answer">
            <div className={`rounded-card rounded-tl-sm px-4 py-2.5 text-sm ${m.notice ? 'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100' : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200'}`}>
              {m.content
                ? <div className="prose prose-sm max-w-none dark:prose-invert prose-p:leading-relaxed"><ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]} components={mdComponents as any}>{m.content}</ReactMarkdown></div>
                : <span className="text-slate-500" aria-live="polite">Soomy is thinking…</span>}
            </div>
            {!m.notice && !m.pending && m.content && (
              <div className="mt-1.5 space-y-1.5 px-1">
                {!!m.sources?.length && (
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400"><BookOpen className="h-3.5 w-3.5" aria-hidden="true" />From:
                    {m.sources.map((s, k) => <Link key={k} to={sourceHref(courseId, s)} className="font-medium text-link hover:underline">{sourceLabel(s)}</Link>)}
                  </p>
                )}
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1"><Sparkles className="h-3 w-3" aria-hidden="true" />{AI_LABEL}</span>
                  {m.id && <>
                    <button type="button" aria-label="Helpful" aria-pressed={m.rating === 1} onClick={() => void rate(i, 1)} className={`rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800 ${m.rating === 1 ? 'text-emerald-700' : ''}`}><ThumbsUp className="h-3.5 w-3.5" /></button>
                    <button type="button" aria-label="Not helpful" aria-pressed={m.rating === -1} onClick={() => void rate(i, -1)} className={`rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800 ${m.rating === -1 ? 'text-rose-700' : ''}`}><ThumbsDown className="h-3.5 w-3.5" /></button>
                  </>}
                </div>
              </div>
            )}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); void ask(input); }} className="border-t border-slate-200/60 bg-slate-50/50 p-3 dark:border-slate-800/60 dark:bg-slate-900/50">
        <div className="relative flex items-center">
          <input value={input} onChange={e => setInput(e.target.value)} maxLength={800} disabled={busy} placeholder="Ask Soomy about this lesson" aria-label="Ask Soomy about this lesson" className="w-full rounded-full border border-slate-200 bg-white py-2.5 pl-4 pr-12 text-sm focus:border-indigo-500 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800" />
          <button type="submit" disabled={!input.trim() || busy} aria-label="Send question" className="absolute right-1.5 rounded-full bg-indigo-600 p-1.5 text-white hover:bg-indigo-700 disabled:bg-slate-300 disabled:opacity-60 dark:disabled:bg-slate-700"><Send className="h-4 w-4" /></button>
        </div>
        <p className="mt-2 flex items-start gap-1.5 text-xs leading-snug text-slate-500"><Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" /><span>{PRIVACY_NOTE}{left && <> <span data-testid="soomy-left" className="font-medium">{CAP_NOTE(left.remaining, left.cap)}.</span></>}</span></p>
      </form>
    </div>
  );
}
