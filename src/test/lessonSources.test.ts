import { describe, it, expect } from 'vitest';
import { cleanRecord, picturesOf, outdated, sourceFindings, lessonStates, type SourceRecord } from '../../functions/api/admin/academy/_lessonSources';

const rec = (over: Partial<SourceRecord>): SourceRecord => ({ id: 'r', lessonId: 'L1', kind: 'source', ref: '', title: 'Guide', origin: 'docs', permission: 'public', vendor: '', screenVersion: '', refreshBy: null, note: '', checkedBy: null, checkedAt: null, ...over });
const vendors = [{ vendor: 'docusign', name: 'DocuSign', currentVersion: '2026 R2' }];
const lessons = [{ id: 'L1', title: 'Envelopes', pictures: ['/api/assets/a.png', '/api/assets/b.png'] }, { id: 'L2', title: 'Clauses', pictures: [] }];
const ids = (f: { id: string }[]) => f.map(x => x.id);

describe('lesson sources (Q15, Q16, X6)', () => {
  it('finds the pictures in image blocks and in the text', () => {
    expect(picturesOf([{ section_type: 'image', content: ' /api/assets/a.png ' }, { section_type: 'markdown', content: 'See ![the screen](/api/assets/b.png) and ![x]( https://e.com/c.jpg )' }, { section_type: 'video', content: 'v.mp4' }]))
      .toEqual(['/api/assets/a.png', '/api/assets/b.png', 'https://e.com/c.jpg']);
  });
  it('cleans a record and says what is missing', () => {
    expect(cleanRecord({ kind: 'screenshot', title: 'Send screen', vendor: 'DocuSign' })).toEqual({ problems: ['Pick the picture in the lesson this record is about.', 'Say which version of the vendor screen the screenshot shows.'] });
    expect(cleanRecord({ kind: 'nope' })).toMatchObject({ problems: expect.arrayContaining(['Say what it is or where it came from.']) });
    expect(cleanRecord({ kind: 'source', title: 'Guide', permission: 'weird', refreshBy: '30/06/2027' })).toEqual({ problems: ['The refresh date must look like 2027-06-30.'] });
    const ok = cleanRecord({ kind: 'logo', ref: '/a.png', origin: '  press kit  ', permission: 'permitted', refreshBy: '2027-06-30' });
    expect(ok).toMatchObject({ record: { kind: 'logo', origin: 'press kit', permission: 'permitted', refreshBy: '2027-06-30' } });
  });
  it('flags a screenshot of an older vendor screen, ignoring case', () => {
    expect(outdated(rec({ kind: 'screenshot', vendor: 'DocuSign', screenVersion: '2025 R1' }), vendors)?.currentVersion).toBe('2026 R2');
    expect(outdated(rec({ kind: 'screenshot', vendor: 'docusign', screenVersion: '2026 r2' }), vendors)).toBeNull();
    expect(outdated(rec({ kind: 'screenshot', vendor: 'Icertis', screenVersion: '1' }), vendors)).toBeNull();
  });
  it('blocks publish on an unchecked screenshot or a "may not be used" item, and warns about the rest', () => {
    const records = [
      rec({ id: '1', kind: 'screenshot', ref: '/api/assets/a.png', vendor: 'DocuSign', screenVersion: '2025 R1', permission: 'permitted', refreshBy: '2026-01-01' }),
      rec({ id: '2', kind: 'logo', ref: '/api/assets/gone.png', permission: 'not_allowed' }),
      rec({ id: '3', kind: 'source', permission: 'unknown' }),
    ];
    const f = sourceFindings(lessons, records, vendors, '2026-12-16');
    expect(ids(f)).toEqual(['sources-unchecked', 'screens-outdated', 'screens-refresh', 'sources-permission', 'sources-pictures', 'sources-none']);
    expect(f.find(x => x.id === 'sources-unchecked')!.level).toBe('block');
    expect(f.find(x => x.id === 'sources-none')!.lessons).toEqual(['Clauses']);
    const st = lessonStates(lessons, records, vendors, '2026-12-16')[0];
    expect(st.unrecorded).toEqual(['/api/assets/b.png']);
    expect(st.notAllowed).toBe(0);
  });
  it('is quiet when everything is recorded, checked and current', () => {
    const records = [rec({ id: '1', kind: 'screenshot', ref: '/api/assets/a.png', vendor: 'DocuSign', screenVersion: '2026 R2', permission: 'permitted', checkedAt: 'x', checkedBy: 'a' }), rec({ id: '2', kind: 'import', ref: '/api/assets/b.png', permission: 'own' }), rec({ id: '3', lessonId: 'L2' })];
    expect(sourceFindings(lessons, records, vendors, '2026-12-16')).toEqual([]);
    expect(ids(sourceFindings(lessons, [...records, rec({ id: '4', lessonId: 'L2', permission: 'not_allowed' })], vendors, '2026-12-16'))).toEqual(['sources-not-allowed']);
  });
});
