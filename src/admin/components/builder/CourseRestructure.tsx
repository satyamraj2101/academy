import { useEffect, useState } from 'react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';
import { partsOf, type Block } from '../../../../functions/api/admin/academy/_restructure';
import { MergeDialog, SplitDialog } from './RestructureDialog';
import { errorText, post } from './videoWorkflowApi';

export interface Restructure { kind: 'merge' | 'split'; lessonId: string }
interface Mod { id: string; title: string; lessons?: { id: string; title: string }[] }

const VIDEO_NOTE = 'Videos already made stay as they are. To get one video for the new content, write a new script for the lesson.';
const KIND: Record<string, string> = { markdown: 'Text', interactive_video: 'Video', quiz: 'Quiz', assignment: 'Assignment', exercise: 'Exercise' };

/** Merge or split lessons of a real course, before or after their videos are made. */
export function CourseRestructure({ courseId, modules, action, onClose, onDone }: { courseId: string; modules: Mod[]; action: Restructure; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [blocks, setBlocks] = useState<Block[] | null>(null);
  const all = modules.flatMap(m => (m.lessons || []).map(l => ({ id: l.id, title: l.title, group: m.title })));
  const target = all.find(l => l.id === action.lessonId);

  useEffect(() => {
    if (action.kind !== 'split') return;
    adminFetch(`/academy/courses/${encodeURIComponent(courseId)}/structure`)
      .then((r: any) => setBlocks((r.structure || []).flatMap((m: any) => m.lessons || []).find((l: any) => l.id === action.lessonId)?.sections || []))
      .catch(e => { toast.error('Could not open the lesson', errorText(e)); onClose(); });
  }, [courseId, action.kind, action.lessonId]);

  if (!target) return null;

  const run = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      await post('/academy/lesson-restructure', { courseId, ...body });
      toast.success(done); onDone(); onClose();
    } catch (e: any) {
      const learners = e?.detail?.learners;
      if (learners && window.confirm(`${e.detail.error}\n\nMerge anyway?`)) { await run({ ...body, confirm: true }, done); return; }
      if (!learners) toast.error('Not changed', errorText(e));
    } finally { setBusy(false); }
  };

  if (action.kind === 'merge') {
    return <MergeDialog target={target} others={all.filter(l => l.id !== target.id)} busy={busy} onClose={onClose}
      note={`The content of the ticked lessons moves into this one, in course order, and they are removed. ${VIDEO_NOTE}`}
      onMerge={(ids, title) => void run({ action: 'merge', targetId: target.id, lessonIds: ids, title }, 'Lessons merged')} />;
  }
  if (!blocks) return null;
  return <SplitDialog title={target.title} items={partsOf(blocks).map(p => ({ label: p.label, kind: KIND[p.type] || p.type }))} busy={busy} onClose={onClose}
    note={`Text is divided at its headings. The new lessons come right after this one. ${VIDEO_NOTE}`}
    onSplit={(titles, assign) => void run({ action: 'split', lessonId: target.id, titles, assign }, 'Lesson split')} />;
}
