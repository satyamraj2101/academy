// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { outlineFromHeadings, outlineFromSlides, outlineFromTexts, CAPS } from '../admin/components/discovery/outlineFromText';
import { proposalFromStructure } from '../admin/components/discovery/fromDocument';

const deck = [
  'Slide 1\nIcertis for legal ops',
  'Slide 2\nGetting started',
  'Slide 3\nSigning in\n- SSO with your work account\n- MFA on first login\nSpeaker notes: Show the login screen and explain why SSO matters.',
  'Slide 4\nYour home screen\nTiles for contracts\nTasks waiting on you',
  'Slide 5\nDaily work',
  'Slide 6\nCreating a contract\n- Pick a template\n- Fill the fields',
].join('\n\n');

describe('outline from slides and headings (ST11)', () => {
  it('reads section slides as modules, other slides as lessons, and speaker notes as the summary', () => {
    const o = outlineFromSlides(deck, 'R1', 'icertis.pptx')!;
    expect(o.from).toBe('slides');
    expect(o.modules.map(m => [m.title, m.lessons.map(l => l.title)])).toEqual([['Getting started', ['Signing in', 'Your home screen']], ['Daily work', ['Creating a contract']]]);
    const signIn = o.modules[0].lessons[0];
    expect(signIn).toMatchObject({ summary: 'Show the login screen and explain why SSO matters.', keyPoints: ['SSO with your work account', 'MFA on first login'], resourceId: 'R1' });
    expect(o.modules[0].lessons[1].keyPoints).toEqual(['Tiles for contracts', 'Tasks waiting on you']);
  });
  it('reads two heading levels as modules and lessons, and one level as lessons', () => {
    const two = '# Basics\nWhy it matters.\n## What an indemnity is\nIt moves a loss to the other side.\n- Who pays\n- For what\n## Where it sits\nText.\n# Practice\n## Negotiating it\n- Ask for a cap';
    const o = outlineFromHeadings(two, 'R2', 'notes.docx')!;
    expect(o.modules.map(m => [m.title, m.lessons.map(l => l.title)])).toEqual([['Basics', ['What an indemnity is', 'Where it sits']], ['Practice', ['Negotiating it']]]);
    expect(o.modules[0].description).toBe('Why it matters.');
    expect(o.modules[0].lessons[0]).toMatchObject({ summary: 'It moves a loss to the other side.', keyPoints: ['Who pays', 'For what'] });
    const one = outlineFromHeadings('## One\na\n## Two\nb\n## Three\nc', 'R3', 'Caps guide.md')!;
    expect(one.modules).toHaveLength(1);
    expect(one.modules[0].title).toBe('Caps guide');
    expect(one.modules[0].lessons).toHaveLength(3);
  });
  it('gives nothing for fewer than three lessons or plain prose', () => {
    expect(outlineFromSlides('Slide 1\nTitle\n\nSlide 2\nA\n- x\n\nSlide 3\nB\n- y', 'R', 'x')).toBeNull();
    expect(outlineFromHeadings('# A\n# B\ntext', 'R', 'x')).toBeNull();
    expect(outlineFromTexts([{ id: 'R', name: 'memo.txt', text: 'Just a memo with no structure at all.' }])).toBeNull();
  });
  it('stops at the plan limits and says so', () => {
    const big = Array.from({ length: 20 }, (_, m) => `# Module ${m + 1}\n` + Array.from({ length: 8 }, (_, l) => `## Lesson ${m + 1}.${l + 1}\ntext.`).join('\n')).join('\n');
    const o = outlineFromTexts([{ id: 'R', name: 'big.md', text: big }])!;
    expect(o.cut).toBe(true);
    expect(o.modules.reduce((n, m) => n + m.lessons.length, 0)).toBeLessThanOrEqual(CAPS.lessons);
    expect(o.modules.length).toBeLessThanOrEqual(CAPS.modules);
  });
  it('makes a proposal that links each lesson to its document and lists what is left to fill', () => {
    const p = proposalFromStructure([{ id: 'R1', name: 'icertis.pptx', text: deck }, { id: 'R9', name: 'memo.txt', text: 'Plain words.' }])!;
    expect(p.modules.flatMap(m => m.lessons.map(l => l.resourceIds))).toEqual([['R1'], ['R1'], ['R1']]);
    expect(p.unusedResources).toEqual(['memo.txt']);
    expect(p.weak).toContain('Signing in');
    expect(p.note).toContain('slides of icertis.pptx');
    expect(p.stats.aiCalls).toBe(0);
  });
});
