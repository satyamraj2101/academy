import { describe, it, expect } from 'vitest';
import { buildLessonPackFile, planLessonImport, packBlocksOf, diffBlocks, LESSON_PACK_KIND, type StoredSection } from '../../functions/api/admin/academy/_lessonPack';

const video = JSON.stringify({ videoId: 'v1', title: 'What a contract is', src: '/v.mp4', duration: 90, checkpoints: [] });
const sections = (): StoredSection[] => [
  { section_type: 'markdown', content: '## What is a contract\n\nA contract is an agreement.', is_mandatory: 0 },
  { section_type: 'interactive_video', content: video, is_mandatory: 1 },
  { section_type: 'quiz', content: '{"quizId":"q1"}', is_mandatory: 0 },
];
const cur = () => ({ lessonId: 'l1', title: 'Contracts', sections: sections() });
const file = () => buildLessonPackFile({ courseId: 'c1', lessonId: 'l1', number: '1.1', moduleId: 'm1', module: 'Basics', title: 'Contracts', published: true, sections: sections() });
const quizIds = new Set(['q1', 'q2']);

describe('lesson pack: export', () => {
  it('holds the title and blocks, with a video only as a reference', () => {
    const f = file();
    expect(f.kind).toBe(LESSON_PACK_KIND);
    expect(f.blocks[0]).toEqual({ type: 'markdown', markdown: sections()[0].content });
    expect(f.blocks[1]).toEqual({ type: 'interactive_video', mandatory: true, ref: 'video-1', title: 'What a contract is' });
    expect(f.blocks[2]).toEqual({ type: 'quiz', data: { quizId: 'q1' } });
    expect(JSON.stringify(f)).not.toContain('/v.mp4');
  });
  it('keeps plain text that is not JSON as text', () => {
    expect(packBlocksOf([{ section_type: 'video', content: 'https://x/y.mp4' }])[0]).toEqual({ type: 'video', text: 'https://x/y.mp4' });
  });
});

describe('lesson pack: import plan', () => {
  it('changes nothing when the file is as exported, even after a JSON round trip', () => {
    expect(planLessonImport(JSON.parse(JSON.stringify(file())), cur(), { quizIds }).state).toBe('none');
  });

  it('saves an edited text block and keeps the video exactly as stored', () => {
    const f = file(); f.blocks[0].markdown = '## What is a contract\n\nA contract is a promise the law will enforce.';
    const p = planLessonImport(f, cur(), { quizIds });
    expect(p.state).toBe('ok');
    expect(p.sections![1].content).toBe(video);
    expect(p.sections![0].content).toContain('the law will enforce');
    expect(p.changes[0]).toMatch(/^Block 1 text edited/);
    expect(p.titleChanged).toBe(false);
  });

  it('lets blocks be added and moved, and a title change alone is a change', () => {
    const f = file(); f.title = 'What a contract is';
    f.blocks = [f.blocks[1], f.blocks[0], { type: 'markdown', markdown: 'Key takeaways' }, f.blocks[2]];
    const p = planLessonImport(f, cur(), { quizIds });
    expect(p.state).toBe('ok');
    expect(p.sections!.map(s => s.section_type)).toEqual(['interactive_video', 'markdown', 'markdown', 'quiz']);
    expect(p.changes[0]).toContain('Title');
    expect(p.changes.some(c => c.includes('added'))).toBe(true);
  });

  it('refuses a file whose video was removed, duplicated or invented', () => {
    const removed = file(); removed.blocks.splice(1, 1);
    expect(planLessonImport(removed, cur()).state).toBe('invalid');
    const twice = file(); twice.blocks.push({ ...twice.blocks[1] });
    expect(planLessonImport(twice, cur()).problems[0]).toMatch(/twice/);
    const invented = file(); invented.blocks.push({ type: 'interactive_video', ref: 'video-2' });
    expect(planLessonImport(invented, cur()).state).toBe('invalid');
  });

  it('holds a lesson that changed after the export', () => {
    const later = cur(); later.sections[0].content += ' Edited in the admin.';
    expect(planLessonImport(file(), later).state).toBe('held');
  });

  it('refuses unknown block types, a quiz of another course and a bad exercise', () => {
    const f = file(); f.blocks.push({ type: 'banner', markdown: 'x' });
    expect(planLessonImport(f, cur()).state).toBe('invalid');
    const q = file(); q.blocks[2].data = { quizId: 'other' };
    expect(planLessonImport(q, cur(), { quizIds }).problems[0]).toMatch(/not a quiz of this course/);
    const e = file(); e.blocks.push({ type: 'exercise', data: { kind: 'nope' } });
    expect(planLessonImport(e, cur()).problems[0]).toMatch(/exercise needs fixing/);
  });

  it('plans a new lesson, without a video', () => {
    const f = { ...file(), lessonId: '', baselineHash: '', title: 'Signatures', blocks: [{ type: 'markdown', markdown: 'How signing works.' }] };
    const p = planLessonImport(f, null, { quizIds });
    expect(p.state).toBe('ok');
    expect(p.create).toBe(true);
    expect(p.sections).toHaveLength(1);
    const withVideo = { ...f, blocks: [{ type: 'interactive_video', ref: 'video-1' }] };
    expect(planLessonImport(withVideo, null).problems[0]).toMatch(/cannot have a lesson video/);
  });

  it('is not fooled by a script pack or junk', () => {
    expect(planLessonImport({ schema: 1, scenes: [] }, cur()).state).toBe('invalid');
    expect(planLessonImport(null, cur()).state).toBe('invalid');
  });
});

describe('lesson pack: diff', () => {
  it('names a removed block', () => {
    const before = sections(); const after = [before[0], before[1]];
    expect(diffBlocks(before, after)).toEqual(['Block 3 removed: quiz']);
  });
});

describe('lesson pack: text change excerpt', () => {
  it('shows where the text differs', async () => {
    const { textChange } = await import('../../functions/api/admin/academy/_lessonPack');
    const [was, now] = textChange('## What is a contract\n\nA contract is an agreement.', '## What is a contract\n\nA contract is a promise the law will enforce.');
    expect(was).toContain('an agreement');
    expect(now).toContain('a promise the law will enforce');
    expect(was.startsWith('…')).toBe(true);
  });
});
