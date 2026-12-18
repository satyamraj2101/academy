import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const admin = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('../admin/hooks/useD1Query', () => ({ adminFetch: admin.fetch }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../admin/components/builder/ModalAccountSelect', () => ({ ModalAccountSelect: () => null }));

import { lessonTextLevel, MIN_TEXT, VERY_SHORT_TEXT, SHORT_TEXT } from '../admin/components/builder/lessonText';
import { ScriptsPanel } from '../admin/components/builder/ScriptsPanel';

describe('how much lesson text there is', () => {
  it('uses the same limits as the engine', () => {
    expect([MIN_TEXT, VERY_SHORT_TEXT, SHORT_TEXT]).toEqual([120, 700, 1200]);
    expect(lessonTextLevel(0).level).toBe('too-little');
    expect(lessonTextLevel(119).level).toBe('too-little');
    expect(lessonTextLevel(120).level).toBe('very-short');
    expect(lessonTextLevel(699).level).toBe('very-short');
    expect(lessonTextLevel(700).level).toBe('short');
    expect(lessonTextLevel(1199).level).toBe('short');
    expect(lessonTextLevel(1200)).toEqual({ level: 'ok', label: '', hint: '' });
    expect(lessonTextLevel(743).hint).toMatch(/743 characters/);
    expect(lessonTextLevel(NaN).level).toBe('too-little');
  });
});

const text = (n: number) => ({ section_type: 'markdown', content: 'word '.repeat(Math.ceil(n / 5)).slice(0, n) });
const modules = [{ title: 'Unit 1', lessons: [
  { id: 'a', title: 'A long lesson', sections: [text(2500)] },
  { id: 'b', title: 'A short lesson', sections: [text(900)] },
  { id: 'c', title: 'A very short lesson', sections: [text(400)] },
  { id: 'd', title: 'An empty lesson', sections: [text(50)] },
] }];
const brief = { total: 1, answered: 1, unanswered: 0, required: 1, requiredAnswered: 1, missingRequired: [], courseAnswered: 1, courseTotal: 1 } as any;

beforeEach(() => { admin.fetch.mockReset(); admin.fetch.mockImplementation(async (p: string) => (p.includes('video-drafts') ? [] : [])); });

describe('the lesson list', () => {
  it('flags lessons whose text is short, before any script is written, and leaves long ones alone', async () => {
    render(<ScriptsPanel courseId="c1" modules={modules as any} brief={brief} onNeedBrief={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText('A long lesson')).toBeTruthy();
    expect(screen.getAllByText('Short text')).toHaveLength(1);
    expect(screen.getAllByText('Very short text')).toHaveLength(1);
    expect(screen.getByText('Very short text').getAttribute('title')).toMatch(/399 characters/);
    expect(screen.getByText(/Too little lesson text to write from yet/)).toBeTruthy();
  });
});

describe('the lesson list and a script waiting for its review', () => {
  it('tags the script and does not let it be ticked for approval', async () => {
    const waiting = { id: 'd9', course_id: 'c1', lesson_id: 'a', version: 2, status: 'review', created_at: '', updated_at: '', review: { pending: true } };
    const ready = { id: 'd8', course_id: 'c1', lesson_id: 'b', version: 1, status: 'review', created_at: '', updated_at: '', review: {} };
    admin.fetch.mockImplementation(async (p: string) => (p.includes('video-drafts') ? [waiting, ready] : []));
    render(<ScriptsPanel courseId="c1" modules={modules as any} brief={brief} onNeedBrief={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText('Waiting for its review')).toBeTruthy();
    expect(screen.getAllByText('Waiting for its review')).toHaveLength(1);
    expect(screen.getByLabelText('Select A long lesson for approval')).toBeDisabled();
    expect(screen.getByLabelText('Select A short lesson for approval')).toBeEnabled();
  });
});

