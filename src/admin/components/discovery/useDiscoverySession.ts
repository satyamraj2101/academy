import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { discoveryApi, parseError, readiness, type DiscoveryDoc, type ResourceMeta, type Session } from './discoveryApi';

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';
const DELAY = 1200;

/**
 * One discovery session being edited. Every change is saved a moment after the typing stops. The version number travels with each save, so two people
 * editing at once cannot silently overwrite each other: the second save is refused and the screen offers to reload or to keep this person's edits.
 * The local text is never replaced by the saved copy while editing (the server trims text, which would eat a space just typed).
 */
export function useDiscoverySession(id: string) {
  const [session, setSession] = useState<Session | null>(null);
  const [doc, setDoc] = useState<DiscoveryDoc | null>(null);
  const [title, setTitleState] = useState('');
  const [resources, setResources] = useState<ResourceMeta[]>([]);
  const [state, setState] = useState<SaveState>('saved');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');

  const docRef = useRef<DiscoveryDoc | null>(null), titleRef = useRef(''), version = useRef(0);
  const dirty = useRef(false), saving = useRef<Promise<boolean> | null>(null), timer = useRef<number | undefined>(undefined);

  const apply = useCallback((s: Session) => {
    setSession(s); setDoc(s.doc); docRef.current = s.doc; setTitleState(s.title); titleRef.current = s.title; setResources(s.resources);
    version.current = s.version; dirty.current = false; setState('saved'); setError('');
  }, []);

  const reload = useCallback(async () => {
    try { apply(await discoveryApi.get(id)); setLoadError(''); } catch (e) { setLoadError(parseError(e).message); }
  }, [id, apply]);

  useEffect(() => { void reload(); }, [reload]);

  const save = useCallback(async (): Promise<boolean> => {
    window.clearTimeout(timer.current);
    if (saving.current) { await saving.current; if (!dirty.current) return true; }
    if (!dirty.current || !docRef.current) return true;
    const run = (async () => {
      dirty.current = false; setState('saving');
      try {
        const r = await discoveryApi.save(id, version.current, docRef.current!, titleRef.current);
        version.current = r.version;
        setState(dirty.current ? 'dirty' : 'saved'); setError('');
        if (dirty.current) timer.current = window.setTimeout(() => void save(), DELAY);
        return true;
      } catch (e) {
        const err = parseError(e);
        dirty.current = true;
        if (err.conflict) { setState('conflict'); setError(err.message); }
        else { setState('error'); setError(err.message); }
        return false;
      } finally { saving.current = null; }
    })();
    saving.current = run;
    return run;
  }, [id]);

  const schedule = useCallback(() => {
    dirty.current = true; setState(s => (s === 'saving' || s === 'conflict' ? s : 'dirty'));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(), DELAY);
  }, [save]);

  const update = useCallback((fn: (d: DiscoveryDoc) => DiscoveryDoc) => {
    if (!docRef.current) return;
    const next = fn(docRef.current);
    docRef.current = next; setDoc(next); schedule();
  }, [schedule]);

  const setTitle = useCallback((t: string) => { titleRef.current = t; setTitleState(t); schedule(); }, [schedule]);

  /** After a conflict: keep what is on this screen and save it over the newer version. */
  const keepMine = useCallback(async () => {
    try { const s = await discoveryApi.get(id); version.current = s.version; setSession(prev => prev && { ...prev, version: s.version }); dirty.current = true; setState('dirty'); await save(); } catch (e) { setError(parseError(e).message); }
  }, [id, save]);

  const refreshResources = useCallback(async () => { try { setResources(await discoveryApi.resources(id)); } catch { /* keep the list that is shown */ } }, [id]);

  /** Replace the document with one the server produced (after an import). */
  const replaceDoc = useCallback((d: DiscoveryDoc, v: number) => { docRef.current = d; setDoc(d); version.current = v; dirty.current = false; setState('saved'); }, []);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => { window.removeEventListener('beforeunload', warn); window.clearTimeout(timer.current); if (dirty.current) void save(); };
  }, [save]);

  const ready = useMemo(() => (doc ? readiness(doc) : null), [doc]);
  return { session, doc, title, setTitle, resources, state, error, loadError, ready, update, save, reload, keepMine, refreshResources, replaceDoc, version: () => version.current };
}
