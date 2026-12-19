import { useCallback, useMemo, useRef, useState } from 'react';
import { AgmxEditor, type AgmxEditorHandle } from '@agmx/editor';
import '@agmx/editor/styles.css';
import type { HostContext } from '@agmx/embed';
import { ErrorBoundary } from '../../../components/ErrorBoundary';
import { createSampleContractDocx, SAMPLE_CONTRACT_FILE_NAME } from '../../../practice-sandbox/sampleContract';

// Studio-only and hidden from the admin menu: a place to see the document
// engine running inside the Academy before any student-facing sandbox exists
// (ISS-184). Nothing here is saved; reload starts over.

type SessionMode = 'author' | 'review';

const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function download(bytes: Uint8Array, fileName: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: DOCX_TYPE }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export default function DocEngineLabPage() {
  const [doc, setDoc] = useState<{ bytes: Uint8Array; name: string }>(() => ({ bytes: createSampleContractDocx(), name: SAMPLE_CONTRACT_FILE_NAME }));
  const [mode, setMode] = useState<SessionMode>('author');
  const [status, setStatus] = useState('Practice NDA loaded. Edit it, switch to review to track changes, or open your own .docx.');
  const editorRef = useRef<AgmxEditorHandle>(null);

  const host = useMemo<HostContext>(() => ({ fieldCatalog: { fields: [] }, values: {}, capabilities: { mode } }), [mode]);

  const openFile = useCallback((file: File) => {
    setStatus(`Opening ${file.name}…`);
    file.arrayBuffer().then(
      (buf) => { setDoc({ bytes: new Uint8Array(buf), name: file.name }); setStatus(`${file.name} opened.`); },
      (err: unknown) => setStatus(`Could not read ${file.name}: ${err instanceof Error ? err.message : String(err)}`),
    );
  }, []);

  const save = useCallback(() => {
    try {
      const result = editorRef.current!.generate();
      download(result.document, `edited-${doc.name}`);
      setStatus(`Saved a copy (${result.document.byteLength.toLocaleString()} bytes).`);
    } catch (err) {
      setStatus(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [doc.name]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Document engine lab</h1>
        <p className="text-sm text-slate-600">Internal test page for the practice sandbox. Students never see this screen.</p>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-slate-700">Session</span>
          <select value={mode} onChange={(e) => { setMode(e.target.value as SessionMode); setStatus('Session switched. The document reopened as it was last loaded, so unsaved edits are gone.'); }} className="rounded border border-slate-300 px-2 py-1">
            <option value="author">Author (write and tag)</option>
            <option value="review">Review (changes are tracked)</option>
          </select>
        </label>
        <button type="button" onClick={() => { setDoc({ bytes: createSampleContractDocx(), name: SAMPLE_CONTRACT_FILE_NAME }); setStatus('Practice NDA reset.'); }} className="rounded border border-slate-300 px-3 py-1 hover:bg-slate-50">Reset practice NDA</button>
        <label className="cursor-pointer rounded border border-slate-300 px-3 py-1 hover:bg-slate-50">
          Open a .docx
          <input type="file" accept=".docx" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) openFile(f); e.target.value = ''; }} />
        </label>
        <button type="button" onClick={save} className="rounded bg-slate-900 px-3 py-1 text-white hover:bg-slate-700">Save a copy</button>
      </div>

      <p role="status" className="text-sm text-slate-600">{status}</p>

      <ErrorBoundary fallback={<div className="rounded border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">The editor failed to open this document.</div>}>
        <div className="overflow-auto rounded-lg border border-slate-200 bg-white" style={{ minHeight: '70vh' }}>
          <AgmxEditor
            key={`${doc.name}:${mode}`}
            ref={editorRef}
            document={doc.bytes}
            fileName={doc.name}
            host={host}
            templateVersion="lab"
            onError={(err) => setStatus(`Could not open: ${err.message}`)}
          />
        </div>
      </ErrorBoundary>
    </div>
  );
}
