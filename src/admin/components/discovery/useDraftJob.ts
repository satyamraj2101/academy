import { useCallback, useEffect, useRef, useState } from 'react';
import { discoveryApi, parseError, type DraftJob, type DraftOptions } from './discoveryApi';

const POLL_MS = 3000;
const seenKey = (jobId: string) => `discovery:proposal-closed:${jobId}`;
const isActive = (j: DraftJob | null) => !!j && (j.status === 'queued' || j.status === 'running');

/**
 * The background job that reads the documents and drafts the outline. It runs on the worker, so it goes on when the page is closed:
 * opening the discovery again finds it and shows where it is. A finished proposal is shown until the creator uses it or closes it.
 */
export function useDraftJob(id: string) {
  const [job, setJob] = useState<DraftJob | null>(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [closed, setClosed] = useState<string>('');
  const timer = useRef<number | undefined>(undefined);

  const load = useCallback(async () => {
    try { const j = await discoveryApi.latestDraft(id); setJob(j); setError(''); return j; } catch (e) { setError(parseError(e).message); return null; }
  }, [id]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    window.clearTimeout(timer.current);
    if (!isActive(job)) return;
    timer.current = window.setTimeout(() => void load(), POLL_MS);
    return () => window.clearTimeout(timer.current);
  }, [job, load]);

  const start = useCallback(async (options: Partial<DraftOptions>, analyzeOnly = false) => {
    setStarting(true); setError('');
    try { await discoveryApi.startDraft(id, options, analyzeOnly); await load(); return true; }
    catch (e) { setError(parseError(e).message); return false; } finally { setStarting(false); }
  }, [id, load]);

  const close = useCallback((jobId: string) => { try { localStorage.setItem(seenKey(jobId), '1'); } catch { /* the proposal simply shows again next time */ } setClosed(jobId); }, []);
  const wasClosed = !!job && (closed === job.id || (() => { try { return localStorage.getItem(seenKey(job.id)) === '1'; } catch { return false; } })());

  return { job, error, starting, active: isActive(job), proposal: job?.status === 'done' && job.result && !wasClosed ? job.result : null, start, close, reload: load, jobId: job?.id || '' };
}
export type DraftJobState = ReturnType<typeof useDraftJob>;
