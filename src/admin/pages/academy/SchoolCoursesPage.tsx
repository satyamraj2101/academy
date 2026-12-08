import { useState } from 'react';
import { BookOpen, X, Loader2 } from 'lucide-react';
import { useD1Query, adminFetch } from '../../hooks/useD1Query';
import { DataTable } from '../../components/DataTable';
import { toast } from '../../../lib/toast';

// The school's course screen (prod). It runs courses: price, whether they are live, the certificate switch. What a course says
// is made and fixed in the studio and arrives through Publish to production, so nothing here edits lessons or text.

interface Course extends Record<string, unknown> {
  id: string;
  title: string;
  status: string;
  price_usd: number;
  price_inr: number;
  has_certification?: number | boolean;
  certification_name?: string | null;
  updated_at: string;
  students?: number;
}

const dollars = (cents: number) => (cents / 100).toLocaleString(undefined, { style: 'currency', currency: 'USD', minimumFractionDigits: 0 });

function SettingsPanel({ course, onClose, onSaved }: { course: Course; onClose: () => void; onSaved: () => void }) {
  const [usd, setUsd] = useState(String((course.price_usd || 0) / 100));
  const [inr, setInr] = useState(String((course.price_inr || 0) / 100));
  const [live, setLive] = useState(course.status === 'published');
  const [cert, setCert] = useState(!!course.has_certification);
  const [certName, setCertName] = useState(course.certification_name || '');
  const [saving, setSaving] = useState(false);

  const toMinor = (v: string) => Math.round(Number(v) * 100);
  const valid = Number.isFinite(Number(usd)) && Number(usd) >= 0 && Number.isFinite(Number(inr)) && Number(inr) >= 0;

  const save = async () => {
    setSaving(true);
    try {
      await adminFetch('/academy/courses', {
        method: 'PUT',
        body: JSON.stringify({
          id: course.id,
          price_usd: toMinor(usd),
          price_inr: toMinor(inr),
          status: live ? 'published' : 'draft',
          has_certification: cert,
          certification_name: cert ? certName : '',
        }),
      });
      toast.success('Course updated');
      onSaved();
      onClose();
    } catch (e: any) {
      toast.error(e.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const field = 'h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-indigo-500';
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={`Settings for ${course.title}`} className="relative flex h-full w-full max-w-md flex-col bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-5">
          <div className="min-w-0">
            <p className="text-xs text-slate-500">Course settings</p>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">{course.title}</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          <p className="rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            Lessons, videos and text are made in the studio and sent here. To change what a course says, fix it in the studio and publish it again.
          </p>

          <div className="grid grid-cols-2 gap-4">
            <label className="block text-sm font-medium text-slate-700">Price (USD)
              <input className={`${field} mt-1.5`} inputMode="decimal" value={usd} onChange={e => setUsd(e.target.value)} />
            </label>
            <label className="block text-sm font-medium text-slate-700">Price (INR)
              <input className={`${field} mt-1.5`} inputMode="decimal" value={inr} onChange={e => setInr(e.target.value)} />
            </label>
          </div>

          <label className="flex items-start justify-between gap-4">
            <span>
              <span className="block text-sm font-medium text-slate-700">Live for students</span>
              <span className="block text-xs text-slate-500">Turning it on tells every active student a new course is available.</span>
            </span>
            <input type="checkbox" checked={live} onChange={e => setLive(e.target.checked)} className="mt-1 h-5 w-5 accent-indigo-600" />
          </label>

          <div>
            <label className="flex items-start justify-between gap-4">
              <span>
                <span className="block text-sm font-medium text-slate-700">Issue a certificate</span>
                <span className="block text-xs text-slate-500">Students who finish the course receive a verifiable certificate.</span>
              </span>
              <input type="checkbox" checked={cert} onChange={e => setCert(e.target.checked)} className="mt-1 h-5 w-5 accent-indigo-600" />
            </label>
            {cert && (
              <label className="mt-3 block text-sm font-medium text-slate-700">Name on the certificate
                <input className={`${field} mt-1.5`} value={certName} onChange={e => setCertName(e.target.value)} placeholder={course.title} />
              </label>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 p-4">
          <button onClick={onClose} className="h-10 rounded-lg px-4 text-sm font-medium text-slate-600 hover:bg-slate-100">Cancel</button>
          <button onClick={save} disabled={saving || !valid} className="flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save
          </button>
        </div>
      </div>
    </div>
  );
}

export default function SchoolCoursesPage() {
  const { data, loading, error, refetch } = useD1Query<{ courses: Course[]; total: number }>('/academy/courses');
  const [editing, setEditing] = useState<Course | null>(null);
  const courses = data?.courses || [];

  return (
    <div className="space-y-6">
      <div className="min-w-0">
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-slate-900">
          <BookOpen className="h-6 w-6 shrink-0 text-indigo-600" />
          <span className="truncate">Courses</span>
        </h1>
        <p className="mt-1 text-sm text-slate-500">Set the price, whether a course is live and whether it issues a certificate. Courses arrive from the studio.</p>
      </div>

      {error ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center font-medium text-red-500 shadow-sm">Error loading courses: {error}</div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
          <DataTable<Course>
            columns={[
              { key: 'title', label: 'Course', render: c => <p className="text-sm font-medium text-slate-900">{c.title}</p> },
              {
                key: 'status', label: 'Status', hideOnMobile: true, render: c => (
                  <span className={`inline-flex items-center rounded-md border px-2 py-1 text-[11px] font-medium ${c.status === 'published' ? 'border-emerald-200 bg-emerald-50 text-emerald-600' : 'border-slate-200 bg-slate-100 text-slate-500'}`}>
                    {c.status === 'published' ? 'Live' : 'Hidden'}
                  </span>
                ),
              },
              { key: 'price_usd', label: 'Price', hideOnMobile: true, render: c => <span className="text-sm tabular-nums">{c.price_usd > 0 ? dollars(c.price_usd) : 'Free'}</span> },
              { key: 'has_certification', label: 'Certificate', hideOnMobile: true, render: c => <span className="text-sm text-slate-600">{c.has_certification ? 'Yes' : 'No'}</span> },
              { key: 'students', label: 'Students', hideOnMobile: true, render: c => <span className="text-sm tabular-nums">{c.students ?? 0}</span> },
              {
                key: 'actions', label: '', className: 'text-right', render: c => (
                  <button onClick={() => setEditing(c)} className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm font-medium text-indigo-600 transition-colors hover:bg-indigo-100">Settings</button>
                ),
              },
            ]}
            data={courses}
            loading={loading}
            searchable
            searchKeys={['title']}
            emptyMessage="No courses yet. Approved courses from the studio will appear here."
          />
        </div>
      )}

      {editing && <SettingsPanel course={editing} onClose={() => setEditing(null)} onSaved={() => refetch()} />}
    </div>
  );
}
