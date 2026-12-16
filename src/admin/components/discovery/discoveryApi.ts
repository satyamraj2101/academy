import { modalAccountBody } from '../../modalAccount';
import { adminFetch } from '../../hooks/useD1Query';
import type { DiscoveryDoc, DModule, DTerm, Op, Readiness } from '../../../../functions/api/admin/academy/_discovery';
import type { DraftOptions } from '../../../../functions/api/admin/academy/_discoveryDraft';
import type { PlanCompare } from '../../../../functions/api/admin/academy/_plan';
import type { PlanChange, Affects } from '../../../../functions/api/admin/academy/_planChange';

export type { PlanChange, Affects } from '../../../../functions/api/admin/academy/_planChange';
export { SOURCE_NAMES } from '../../../../functions/api/admin/academy/_planChange';
import type { Board } from '../../../../functions/api/admin/academy/_board';
export type { Board, BoardRow, BoardCounts, ViewKey, FilterKey } from '../../../../functions/api/admin/academy/_board';
export { filterRows } from '../../../../functions/api/admin/academy/_board';

export type { DiscoveryDoc, DModule, DLesson, DNote, DTerm, Op, Readiness } from '../../../../functions/api/admin/academy/_discovery';
export { ASKER_LOOKS, RULE_SWITCHES, guessRules, NORMAL_MINUTES, LONGER_MINUTES } from '../../../../functions/api/admin/academy/_discovery';
export type { DWorld, RuleKey } from '../../../../functions/api/admin/academy/_discovery';
export { describeOp, readiness, newLesson, newModule, newId, applyOps, lessonsOf, LIMITS, LEVELS } from '../../../../functions/api/admin/academy/_discovery';
export type { PlanCompare, PlanModuleStatus, PlanLessonStatus, Stage, Drift, ExtraItem } from '../../../../functions/api/admin/academy/_plan';
export { cleanOptions, targetShape, type DraftOptions, type Shape } from '../../../../functions/api/admin/academy/_discoveryDraft';

export interface SessionRow { id: string; title: string; status: 'draft' | 'converting' | 'converted'; course_id: string | null; version: number; created_by?: string; created_at: string; updated_at?: string; modules: number; lessons: number; score: number; ready: boolean }
export interface ResourceMeta { id: string; kind: 'file' | 'link' | 'text'; name: string; url: string; mime: string; size: number; note: string; extracted: 'ok' | 'none' | 'failed' | ''; chars: number; created_at: string; analyzed_at?: string | null; a_topics?: number | null; a_terms?: number | null; a_procedures?: number | null; a_minutes?: number | null; a_summary?: string | null }
export interface Session { id: string; title: string; status: SessionRow['status']; version: number; course_id: string | null; doc: DiscoveryDoc; resources: ResourceMeta[]; readiness: Readiness; updated_at?: string }
export interface Finding { id: string; severity: 'gap' | 'conflict' | 'order' | 'tip'; text: string; lessonId?: string; op?: Op; label?: string }
export interface Analysis { title: string; summary: string; level: string; minutesToRead: number; words: number; partsRead: number; partsFailed: number; truncated: boolean; sections: { title: string; summary: string }[]; topics: { name: string; summary: string; level: string }[]; terms: { term: string; definition: string }[]; procedures: { name: string; steps: string[] }[]; facts: string[]; examples: string[]; warnings: string[] }
export interface DraftModule extends Omit<DModule, 'lessons'> { lessons: (DModule['lessons'][number] & { minutes?: number })[] }
export interface Proposal {
  title: string; modules: DraftModule[]; glossary: DTerm[]; questions: string[]; unusedResources: string[]; weak: string[];
  /** Brief fields and must-cover items read out of the documents, for what the creator left blank. */
  brief?: Partial<DiscoveryDoc['brief']>; requirements?: { must?: string[] };
  coverage: { item: string; covered: boolean; lessons: { module: string; lesson: string }[] }[];
  shape: { modules: number; lessonsPerModule: number; lessons: number; minutes: number }; options: DraftOptions;
  stats: { aiCalls: number; plannedLessons: number; repaired: number; addedForCoverage: number; planWarnings?: string[] };
  resources: { id: string; name: string; analysed: boolean; summary: string }[]; analyzedOnly?: boolean; note?: string;
}
export interface DraftJob { id: string; status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled'; progress: { step?: string; done?: number; total?: number } | null; result: Proposal | null; error: string | null; created_at: string; started_at?: string | null; finished_at?: string | null }
export interface BriefFill { brief: Partial<DiscoveryDoc['brief']>; requirements: DiscoveryDoc['requirements']; glossary: DTerm[]; notes: { id: string; title: string; text: string }[]; model: string; sampled: boolean }
export interface Question { q: string; why: string; area: 'brief' | 'requirements' | 'outline' | 'resources' }
export interface ImportChange { kind: 'added' | 'changed' | 'removed'; area: string; label: string; detail?: string }
export interface ImportPreview { proposed?: string | null; changes: ImportChange[]; issues: string[]; readiness: { score: number; ready: boolean }; baseVersion: number; fromVersion: number | null; newResources: number; applied: boolean; nothing?: boolean; version?: number; doc?: DiscoveryDoc; skippedResources?: number }

/** Server errors arrive as the response text, usually JSON with an `error` (and sometimes `blocking`, `version`). */
export class ApiError extends Error {
  status?: number; detail: Record<string, any>;
  constructor(message: string, detail: Record<string, any> = {}) { super(message); this.detail = detail; }
  get conflict() { return typeof this.detail.version === 'number'; }
}
export function parseError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  const raw = e instanceof Error ? e.message : String(e);
  try { const j = JSON.parse(raw); if (j && typeof j === 'object') return new ApiError(String(j.error || raw), j); } catch { /* plain text */ }
  return new ApiError(raw.slice(0, 300) || 'Something went wrong');
}
async function call<T>(path: string, init?: RequestInit): Promise<T> {
  try { return await adminFetch(path, init) as T; } catch (e) { throw parseError(e); }
}
const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
const form = (data: Record<string, string | Blob>) => { const f = new FormData(); for (const [k, v] of Object.entries(data)) f.append(k, v); return { method: 'POST', body: f } as RequestInit; };

export interface PlanChangeRow { id: string; source: string; summary: string; why: string; status: 'pending' | 'approved' | 'rejected' | 'withdrawn'; baseVersion: number; proposedBy: string | null; proposedAt: string; decidedBy: string | null; decidedAt: string | null; decisionReason: string | null; changes: PlanChange[]; affects: Affects; applied: { applied: string[]; conflicts: { id: string; label: string; why: string }[]; notChosen: string[] } | null }
export interface PlanLogRow { id: string; at: string; actor: string; kind: string; source: string; summary: string; detail: { kind: string; label: string; before: string; after: string }[] | null; reason: string | null; version: number | null }
export interface StaleRow { id: string; lesson_id: string; kind: string; reason: string; marked_at: string; lesson_title: string | null }
export interface PlanChangeList { version: number; pending: PlanChangeRow[]; decided: PlanChangeRow[]; log: PlanLogRow[]; stale: StaleRow[] }
export interface DecideResult { ok: true; version: number; applied: number; skipped: number; conflicts: { id: string; label: string; why: string }[]; staleMarked: number }

export interface MemoryRule { id: string; text: string; tag: string; source: string; status: 'active' | 'retired'; created_by: string | null; created_at: string }
export interface CourseMemory {
  rules: MemoryRule[]; reasons: { key: string; label: string; rule: string }[];
  suggestions: { tag: string; label: string; text: string; lessons: string[]; times: number }[];
  learned: { tag: string; label: string; times: number; lessons: string[] }[];
  rejections: { lessonId: string; lessonTitle?: string; tags: string[]; note: string; by?: string | null; at: string }[];
  fromLearners?: { open: number; items: { category: string; lesson: string; message: string; status: string; at: string }[] };
}
export interface TimelineEvent { at: string; kind: string; who: string; what: string; why?: string }
export const memoryApi = {
  get: (courseId: string) => call<CourseMemory>(`/academy/course-memory?courseId=${encodeURIComponent(courseId)}`),
  add: (courseId: string, text: string, tag = '', fromSuggestion = false) => call<{ id: string }>('/academy/course-memory', json('POST', { action: 'add', courseId, text, tag, fromSuggestion })),
  edit: (id: string, text: string) => call<{ ok: true }>('/academy/course-memory', json('POST', { action: 'edit', id, text })),
  retire: (id: string) => call<{ ok: true }>('/academy/course-memory', json('POST', { action: 'retire', id })),
  restore: (id: string) => call<{ ok: true }>('/academy/course-memory', json('POST', { action: 'restore', id })),
  timeline: (courseId: string, lessonId: string) => call<{ events: TimelineEvent[] }>(`/academy/lesson-timeline?courseId=${encodeURIComponent(courseId)}&lessonId=${encodeURIComponent(lessonId)}`).then(r => r.events),
};

export const videoFirstApi = {
  /** ST-I: drafts the lesson text from an approved script. `replace` is needed when the lesson already has text (it is kept in the history). */
  textFromScript: (draftId: string, replace = false) => call<{ ok: true; chars: number; versionKept: boolean; needsReview: true }>('/academy/video-drafts', json('POST', { action: 'text-from-script', draftId, replace })),
};

export const boardApi = {
  get: (discoveryId: string) => call<{ courseId: string | null; version: number; board: Board; order?: { kind: 'ahead' | 'overlap'; lessonIds: string[]; text: string }[]; error?: string }>(`/academy/lesson-board?discoveryId=${encodeURIComponent(discoveryId)}`),
};

export const planChangesApi = {
  list: (discoveryId: string) => call<PlanChangeList>(`/academy/plan-changes?discoveryId=${encodeURIComponent(discoveryId)}`),
  approve: (id: string, accept: string[] | undefined, reason: string) => call<DecideResult>('/academy/plan-changes', json('POST', { action: 'approve', id, accept, reason })),
  reject: (id: string, reason: string) => call<DecideResult>('/academy/plan-changes', json('POST', { action: 'reject', id, reason })),
  withdraw: (id: string) => call<{ ok: true }>('/academy/plan-changes', json('POST', { action: 'withdraw', id })),
  clearStale: (id: string) => call<{ ok: boolean }>('/academy/plan-changes', json('POST', { action: 'clear-stale', id })),
};

export interface TemplateFit { handles: string; cannot: string; suggested: 'map' | 'note' | 'link' | 'section' | 'dismiss'; field: string | null; options: { choice: 'map' | 'note' | 'link' | 'section' | 'dismiss'; label: string }[]; fromAi: string; method: string }
export interface TemplatePreview {
  templateVersion: number; siteVersion: number; baseVersion: number; notes: string[]; missing: string[]; invalid: { where: string; why: string }[];
  changes: { kind: 'added' | 'changed' | 'removed'; area: string; label: string; before: string; after: string }[];
  extras: { name: string; reason: string; fit: TemplateFit }[];
  submitted: boolean; proposed?: string | null; extrasAdded?: number; extrasSkipped?: number; note?: string;
}
export interface TemplateExtra { id: string; name: string; reason: string; content: string; status: 'pending' | 'decided' | 'dismissed'; decision: { choice: string; field?: string; url?: string; sectionKey?: string; proposal?: string | null } | null; createdBy: string | null; createdAt: string; decidedBy: string | null; decidedAt: string | null; fit: TemplateFit }
export interface TemplateSection { key: string; title: string; help: string; version: number }

export interface PlanTemplateRow { id: string; name: string; description: string; builtIn: boolean; createdBy: string | null; createdAt: string | null; modules: number; lessons: number; outline: string[] }

export const discoveryApi = {
  list: () => call<{ sessions: SessionRow[] }>('/academy/discovery').then(r => r.sessions),
  get: (id: string) => call<Session>(`/academy/discovery?id=${encodeURIComponent(id)}`),
  create: (title: string, doc?: Partial<DiscoveryDoc>) => call<{ id: string }>('/academy/discovery', json('POST', { title, doc })),
  save: (id: string, version: number, doc: DiscoveryDoc, title?: string) => call<{ version: number; doc: DiscoveryDoc; readiness: Readiness; updated_at: string }>('/academy/discovery', json('PUT', { id, version, doc, title })),
  remove: (id: string) => call<{ ok: true }>(`/academy/discovery?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** The plan against the real course: status per item, drift, and what exists only in the course. */
  compare: (id: string) => call<{ id: string; courseId: string | null; version: number; plan: PlanCompare | null; error?: string }>(`/academy/discovery?id=${encodeURIComponent(id)}&compare=1`),
  /** direction 'push': the plan decides what the course looks like; 'pull': the course decides what the plan looks like. dryRun only reports. */
  syncCourse: (id: string, version: number, direction: 'push' | 'pull', dryRun: boolean) =>
    call<{ dryRun?: boolean; direction: 'push' | 'pull'; created?: { modules: number; lessons: number }; added?: { modules: number; lessons: number }; updated: number | { modules: number; lessons: number }; notes: string[]; version?: number; proposed?: string | null; summary?: string }>('/academy/discovery', json('POST', { action: 'sync-course', id, version, direction, dryRun })),
  /** A plan for a course that was made without a discovery. */
  adoptCourse: (courseId: string) => call<{ id: string; version: number; added: { modules: number; lessons: number } }>('/academy/discovery', json('POST', { action: 'adopt-course', courseId })),
  /** ST10: course templates a new plan starts from. */
  planTemplates: () => call<{ templates: PlanTemplateRow[] }>('/academy/plan-templates').then(r => r.templates),
  startFromTemplate: (templateId: string, title: string) => call<{ id: string }>('/academy/plan-templates', json('POST', { action: 'start', templateId, title })),
  saveAsTemplate: (discoveryId: string, name: string, description: string) => call<{ id: string }>('/academy/plan-templates', json('POST', { action: 'save', discoveryId, name, description })),
  deleteTemplate: (id: string) => call<{ ok: true }>('/academy/plan-templates', json('POST', { action: 'delete', id })),
  createCourse: (id: string, version: number) => call<{ courseId: string; modules: number; lessons: number }>('/academy/discovery', json('POST', { action: 'create-course', id, version })),

  addFile: (discoveryId: string, file: File, note = '') => call<{ id: string; extracted: string; chars: number }>('/academy/discovery-resources', form({ discoveryId, file, note })),
  addText: (discoveryId: string, name: string, text: string, note = '') => call<{ id: string }>('/academy/discovery-resources', json('POST', { discoveryId, kind: 'text', name, text, note })),
  addLink: (discoveryId: string, name: string, url: string, text = '', note = '') => call<{ id: string }>('/academy/discovery-resources', json('POST', { discoveryId, kind: 'link', name, url, text, note })),
  resourceText: (id: string) => call<{ text: string }>(`/academy/discovery-resources?id=${encodeURIComponent(id)}&text=1`),
  editResource: (id: string, patch: { name?: string; note?: string; text?: string }) => call<{ ok: true }>('/academy/discovery-resources', json('PATCH', { id, ...patch })),
  removeResource: (id: string) => call<{ ok: true }>(`/academy/discovery-resources?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  resources: (discoveryId: string) => call<{ resources: ResourceMeta[] }>(`/academy/discovery-resources?discoveryId=${encodeURIComponent(discoveryId)}`).then(r => r.resources),

  interview: (id: string) => call<{ questions: Question[]; model: string }>('/academy/discovery-agent', json('POST', { id, action: 'interview' })),
  outline: (id: string, modules?: number) => call<{ modules: DModule[]; model: string }>('/academy/discovery-agent', json('POST', { id, action: 'outline', modules })),
  fillBrief: (id: string, resourceId: string) => call<BriefFill>('/academy/discovery-agent', json('POST', { id, action: 'fill-brief', resourceId })),
  analysis: (resourceId: string) => call<{ id: string; name: string; analyzed_at: string | null; analysis: Analysis | null }>(`/academy/discovery-resources?id=${encodeURIComponent(resourceId)}&analysis=1`),
  startDraft: (id: string, options: Partial<DraftOptions>, analyzeOnly = false) => call<{ jobId: string; started: boolean }>('/academy/discovery-draft', json('POST', { id, options, analyzeOnly, ...modalAccountBody() })),
  latestDraft: (id: string) => call<{ job: DraftJob | null }>(`/academy/discovery-draft?discoveryId=${encodeURIComponent(id)}`).then(r => r.job),
  fillLesson: (id: string, lesson: DiscoveryDoc['modules'][number]['lessons'][number], answers: { q: string; a: string }[]) =>
    call<{ fields: Partial<DiscoveryDoc['modules'][number]['lessons'][number]>; questions: string[]; model: string }>('/academy/discovery-agent', json('POST', { id, action: 'fill-lesson', lesson, answers })),
  align: (id: string) => call<{ summary: string; findings: Finding[]; model: string }>('/academy/discovery-agent', json('POST', { id, action: 'align' })),

  previewImport: (id: string, file: File, applyRemovals: boolean) => call<ImportPreview>('/academy/discovery-zip', form({ id, file, applyRemovals: applyRemovals ? '1' : '0' })),
  applyImport: (id: string, file: File, version: number, applyRemovals: boolean) => call<ImportPreview>('/academy/discovery-zip', form({ id, file, apply: '1', version: String(version), applyRemovals: applyRemovals ? '1' : '0' })),

  /** The zip, as a file the browser can save. Not through adminFetch because the answer is not JSON. */
  async downloadZip(id: string): Promise<{ blob: Blob; name: string }> {
    const headers: Record<string, string> = {};
    try { const dev = localStorage.getItem('spotclm_admin_dev'); if (dev) headers.Authorization = `Bearer ${JSON.parse(dev).email}`; } catch { /* no local dev login */ }
    const res = await fetch(`/api/admin/academy/discovery-zip?id=${encodeURIComponent(id)}`, { credentials: 'include', headers });
    if (!res.ok) throw parseError(new Error(await res.text()));
    const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'course-discovery.zip';
    return { blob: await res.blob(), name };
  },
  templateMarkdown: (id: string | null) => call<{ markdown: string; version: number; filename: string }>(`/academy/discovery-template?kind=${id ? 'filled' : 'blank'}${id ? `&id=${encodeURIComponent(id)}` : ''}&format=json`),
  templateSchema: () => call<Record<string, unknown>>('/academy/discovery-template?kind=schema'),
  previewTemplate: (id: string, markdown: string, applyRemovals: boolean) => call<TemplatePreview>('/academy/discovery-template', json('POST', { action: 'preview', id, markdown, applyRemovals })),
  submitTemplate: (id: string, markdown: string, version: number, applyRemovals: boolean) => call<TemplatePreview>('/academy/discovery-template', json('POST', { action: 'submit', id, markdown, version, applyRemovals })),
  templateExtras: (id: string) => call<{ extras: TemplateExtra[]; fields: { key: string; label: string }[] }>(`/academy/discovery-template?kind=extras&id=${encodeURIComponent(id)}`),
  decideExtra: (extraId: string, choice: string, opts: { field?: string; url?: string; sectionKey?: string } = {}) => call<{ ok: true; proposed?: string | null; note?: string; extras: TemplateExtra[] }>('/academy/discovery-template', json('POST', { action: 'decide_extra', extraId, choice, ...opts })),
  templateSections: () => call<{ version: number; sections: TemplateSection[] }>('/academy/discovery-template?kind=sections'),
  addTemplateSection: (title: string, help: string) => call<{ ok: true; key: string; version: number; sections: TemplateSection[] }>('/academy/discovery-template', json('POST', { action: 'add_section', title, help })),
  downloadUrl: (resourceId: string) => `/api/admin/academy/discovery-resources?id=${encodeURIComponent(resourceId)}&download=1`,
};

export { renderUsdFor, RENDER } from '../../../../functions/api/admin/academy/_aiEngine';
