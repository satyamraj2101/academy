import { useState } from 'react';
import { Award, Download, Ban, PencilLine, AlertTriangle, Plus } from 'lucide-react';
import { useD1Query } from '../../hooks/useD1Query';
import { DataTable } from '../../components/DataTable';

interface Certificate extends Record<string, unknown> {
  id: string;
  student: string;
  studentEmail?: string;
  printedName?: string | null;
  course: string;
  dateIssued: string;
  status: 'valid' | 'revoked';
  basis?: string;
  revokedAt?: string | null;
  revokedReason?: string | null;
  replacedBy?: string | null;
  meetsRuleNow?: boolean;
  problems?: string[];
}

interface Missing extends Record<string, unknown> {
  userId: string;
  courseId: string;
  student: string;
  studentEmail: string;
  course: string;
}

export default function CertificatesPage() {
  const { data, loading, error, refetch, mutate } = useD1Query<{ certificates: Certificate[]; missing?: Missing[] }>('/academy/certificates');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const certificates = data?.certificates || [];
  const missing = data?.missing || [];
  const flagged = certificates.filter(c => c.status === 'valid' && c.meetsRuleNow === false);

  const run = async (key: string, body: Record<string, unknown>, done: (r: any) => string) => {
    setBusy(key);
    setNotice(null);
    try {
      const r = await mutate('POST', body);
      setNotice(done(r));
      await refetch();
    } catch (e) {
      setNotice(`Not done: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };

  const revoke = (c: Certificate) => {
    const reason = window.prompt(`Revoke ${c.id} (${c.printedName || c.student}, ${c.course})?\n\nThe code will show as revoked to anyone who checks it. Give an internal reason:`);
    if (!reason) return;
    run(c.id, { action: 'revoke', credentialId: c.id, reason }, () => `${c.id} revoked.`);
  };

  const reissue = (c: Certificate) => {
    const holderName = window.prompt(`Correct the name on ${c.id}.\n\nThe old certificate will be revoked and a new code issued. Name exactly as it should be printed:`, c.printedName || c.student);
    if (!holderName) return;
    const reason = window.prompt('How was the new name verified? (kept internally)');
    if (!reason) return;
    run(c.id, { action: 'reissue', credentialId: c.id, holderName, reason }, r => `${c.id} replaced by ${r.issued}.`);
  };

  const issue = (m: Missing) => {
    if (!window.confirm(`Issue a certificate to ${m.student} for ${m.course}? It is issued only if they meet the rule today.`)) return;
    run(`${m.userId}:${m.courseId}`, { action: 'issue', userId: m.userId, courseId: m.courseId }, r => `Issued ${r.issued}.`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-slate-900 flex items-center gap-2">
          <Award className="w-6 h-6 text-indigo-600" />
          Certificates Ledger
        </h1>
        <p className="text-sm text-slate-500 mt-1">Every certificate issued, its status, and whether it still meets the issue rule. Revoked codes show as revoked to anyone who verifies them.</p>
      </div>

      {notice && <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">{notice}</div>}

      {flagged.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex gap-2">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{flagged.length} valid certificate{flagged.length === 1 ? '' : 's'} would not be issued under today's rule (see the rule check column). Review and revoke the ones issued by mistake.</span>
        </div>
      )}

      {error ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-red-500 shadow-sm font-medium">
          Error loading certificates: {error}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 p-1 shadow-sm">
          <DataTable<Certificate>
            columns={[
              { key: 'id', label: 'Certificate ID', render: c => <span className="text-xs font-mono text-indigo-700 bg-indigo-50 px-2 py-1 rounded-md border border-indigo-200">{c.id}</span> },
              { key: 'student', label: 'Name on certificate', render: c => (
                <span className="text-sm">
                  <span className="font-bold text-slate-900">{c.printedName || c.student}</span>
                  {c.printedName && c.printedName !== c.student && <span className="block text-xs text-slate-500">Profile now: {c.student}</span>}
                </span>
              ) },
              { key: 'course', label: 'Course' },
              { key: 'dateIssued', label: 'Date Issued', render: c => <span>{new Date(c.dateIssued).toLocaleDateString()}</span> },
              { key: 'status', label: 'Status', render: c => c.status === 'revoked'
                ? <span className="text-xs font-medium text-rose-700" title={c.revokedReason || ''}>Revoked{c.replacedBy ? ` → ${c.replacedBy}` : ''}</span>
                : <span className="text-xs font-medium text-emerald-700">Valid</span> },
              { key: 'problems', label: 'Rule check', render: c => c.status === 'valid' && c.meetsRuleNow === false
                ? <span className="text-xs text-amber-700">{(c.problems || []).join('; ')}</span>
                : <span className="text-xs text-slate-400">OK</span> },
              {
                key: 'actions', label: '', className: 'text-right', render: c => (
                  <div className="flex justify-end gap-1">
                    {c.status === 'valid' && (
                      <>
                        <button title="Download" onClick={() => window.open(`/api/certificates/download/${c.id}`, '_blank')} className="text-slate-500 hover:text-slate-900 p-1.5 hover:bg-slate-100 rounded-lg"><Download className="w-4 h-4" /></button>
                        <button title="Correct the name (reissue)" disabled={busy === c.id} onClick={() => reissue(c)} className="text-slate-500 hover:text-slate-900 p-1.5 hover:bg-slate-100 rounded-lg disabled:opacity-40"><PencilLine className="w-4 h-4" /></button>
                        <button title="Revoke" disabled={busy === c.id} onClick={() => revoke(c)} className="text-rose-500 hover:text-rose-700 p-1.5 hover:bg-rose-50 rounded-lg disabled:opacity-40"><Ban className="w-4 h-4" /></button>
                      </>
                    )}
                  </div>
                )
              },
            ]}
            data={certificates}
            loading={loading}
            searchable
            searchKeys={['student', 'course', 'id']}
            emptyMessage="No certificates found."
          />
        </div>
      )}

      {missing.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-lg font-bold text-slate-900">Finished, but no certificate</h2>
          <p className="text-sm text-slate-500">These students show 100% on a published course that offers a certificate. Issuing re-checks the rule first.</p>
          <div className="bg-white rounded-xl border border-slate-200 p-1 shadow-sm">
            <DataTable<Missing>
              columns={[
                { key: 'student', label: 'Student', render: m => <span className="text-sm"><span className="font-bold text-slate-900">{m.student}</span><span className="block text-xs text-slate-500">{m.studentEmail}</span></span> },
                { key: 'course', label: 'Course' },
                { key: 'actions', label: '', className: 'text-right', render: m => (
                  <button disabled={busy === `${m.userId}:${m.courseId}`} onClick={() => issue(m)} className="inline-flex items-center gap-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50 px-2 py-1 rounded-lg disabled:opacity-40"><Plus className="w-3.5 h-3.5" /> Issue</button>
                ) },
              ]}
              data={missing}
              loading={false}
              emptyMessage=""
            />
          </div>
        </div>
      )}
    </div>
  );
}
