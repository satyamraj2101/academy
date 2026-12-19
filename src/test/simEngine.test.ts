import { describe, it, expect } from 'vitest';
import {
  pickVariant, fill, renderMission, validateEvent, reduceEvents, gradeRedline, validatePack, hintFor, missionCard,
  type SimEvent, type Mission, type Decision,
} from '../../functions/api/academy/_simEngine';
import { LARKSPUR, MISSIONS, NDA_VENDOR, SAAS_MSA, findMission } from '../../functions/api/academy/_simPacks';
import { reportForMode } from '../../functions/api/academy/sims/_attempts';

// The model answer for a mission: the best action (and fallback) for every clause.
function perfect(m: Mission): Record<string, Decision> {
  const out: Record<string, Decision> = {};
  for (const c of m.clauses) {
    if (c.truth.kind === 'clean') out[c.id] = { action: 'accept' };
    else {
      const a = c.truth.accepted[0];
      out[c.id] = a === 'revise' ? { action: 'revise', fallbackId: c.truth.bestFallback } : { action: a };
    }
  }
  return out;
}
const decideAll = (ds: Record<string, Decision>): SimEvent[] => Object.entries(ds).map(([clauseId, decision]) => ({ type: 'decide', clauseId, decision }));

describe('simulator packs', () => {
  it('every mission passes the content checks', () => {
    expect(validatePack(LARKSPUR, MISSIONS)).toEqual([]);
  });

  it('catches a broken pack', () => {
    const broken: Mission = {
      ...NDA_VENDOR, id: 'broken', variants: {},
      clauses: [
        { ...NDA_VENDOR.clauses[1], truth: { kind: 'issue', skill: 'nope', severity: 'major', accepted: ['accept', 'revise'], why: '' } },
        { ...NDA_VENDOR.clauses[1], topicId: 'missing.topic' },
      ],
    };
    const errors = validatePack(LARKSPUR, [broken]).join('\n');
    expect(errors).toMatch(/duplicate clause id/);
    expect(errors).toMatch(/unknown playbook topic/);
    expect(errors).toMatch(/unknown skill nope/);
    expect(errors).toMatch(/accept cannot fix/);
    expect(errors).toMatch(/no bestFallback/);
    expect(errors).toMatch(/token cp has no variant values/);
  });

  it('plants a mix of issues and clean clauses in each mission', () => {
    for (const m of MISSIONS) {
      const issues = m.clauses.filter(c => c.truth.kind === 'issue').length;
      expect(issues).toBeGreaterThanOrEqual(4);
      expect(m.clauses.length - issues).toBeGreaterThanOrEqual(4);
      expect(m.clauses.some(c => c.truth.kind === 'issue' && c.truth.severity === 'critical')).toBe(true);
    }
  });

  it('finds missions by id', () => {
    expect(findMission(SAAS_MSA.id)?.world.id).toBe('larkspur');
    expect(findMission('nope')).toBeNull();
  });
});

describe('variants', () => {
  it('is deterministic per seed and differs across seeds', () => {
    const a = pickVariant(SAAS_MSA.variants, 'seed-1');
    expect(pickVariant(SAAS_MSA.variants, 'seed-1')).toEqual(a);
    const seen = new Set(Array.from({ length: 30 }, (_, i) => pickVariant(SAAS_MSA.variants, `s${i}`).cp));
    expect(seen.size).toBeGreaterThan(1);
    for (const v of seen) expect(SAAS_MSA.variants.cp).toContain(v);
  });

  it('fills known tokens and leaves unknown ones', () => {
    expect(fill('{{cp}} and {{x}}', { cp: 'Acme' })).toBe('Acme and {{x}}');
  });
});

describe('renderMission', () => {
  const rendered = renderMission(SAAS_MSA, LARKSPUR, 'abc');

  it('never sends the answer key to the browser', () => {
    const json = JSON.stringify(rendered);
    expect(json).not.toContain('"truth"');
    expect(json).not.toContain('bestFallback');
    for (const c of SAAS_MSA.clauses) expect(json).not.toContain(c.truth.why);
  });

  it('fills every token and numbers the clauses', () => {
    expect(JSON.stringify(rendered)).not.toMatch(/\{\{\w+\}\}/);
    expect(rendered.clauses.map(c => c.number)).toEqual(SAAS_MSA.clauses.map((_, i) => i + 1));
    expect(SAAS_MSA.variants.cp).toContain(rendered.counterparty);
  });

  it('only includes the playbook topics this mission uses', () => {
    const used = new Set(SAAS_MSA.clauses.map(c => c.topicId));
    expect(rendered.world.playbook.every(t => used.has(t.id))).toBe(true);
    expect(rendered.world.playbook.length).toBe(used.size);
  });

  it('builds a catalogue card', () => {
    expect(missionCard(NDA_VENDOR, LARKSPUR)).toMatchObject({ id: NDA_VENDOR.id, clauses: 12, company: LARKSPUR.company });
  });
});

describe('validateEvent', () => {
  it('accepts a revise with a fallback from the clause’s topic', () => {
    const r = validateEvent({ type: 'decide', clauseId: 'liability', decision: { action: 'revise', fallbackId: 'cap-12m-supercap', note: '  why  ', extra: 1 } }, SAAS_MSA, LARKSPUR);
    expect(r).toEqual({ ok: true, event: { type: 'decide', clauseId: 'liability', decision: { action: 'revise', fallbackId: 'cap-12m-supercap', note: 'why' } } });
  });

  it('rejects a fallback from another topic, unknown clauses, actions and types', () => {
    expect(validateEvent({ type: 'decide', clauseId: 'liability', decision: { action: 'revise', fallbackId: 'mutual' } }, SAAS_MSA, LARKSPUR).ok).toBe(false);
    expect(validateEvent({ type: 'decide', clauseId: 'nope', decision: { action: 'accept' } }, SAAS_MSA, LARKSPUR).ok).toBe(false);
    expect(validateEvent({ type: 'decide', clauseId: 'liability', decision: { action: 'sue' } }, SAAS_MSA, LARKSPUR).ok).toBe(false);
    expect(validateEvent({ type: 'delete', clauseId: 'liability' }, SAAS_MSA, LARKSPUR).ok).toBe(false);
    expect(validateEvent(null, SAAS_MSA, LARKSPUR).ok).toBe(false);
  });

  it('drops the fallback when the action is not revise', () => {
    const r = validateEvent({ type: 'decide', clauseId: 'liability', decision: { action: 'escalate', fallbackId: 'cap-6m' } }, SAAS_MSA, LARKSPUR);
    expect(r.ok && r.event.type === 'decide' && r.event.decision).toEqual({ action: 'escalate' });
  });
});

describe('reduceEvents', () => {
  it('keeps the last decision per clause, honours clears and records hints', () => {
    const s = reduceEvents([
      { type: 'decide', clauseId: 'a', decision: { action: 'accept' } },
      { type: 'decide', clauseId: 'a', decision: { action: 'strike' } },
      { type: 'decide', clauseId: 'b', decision: { action: 'accept' } },
      { type: 'clear', clauseId: 'b' },
      { type: 'hint', clauseId: 'c' },
    ]);
    expect(s.decisions).toEqual({ a: { action: 'strike' } });
    expect(s.hints).toEqual({ c: true });
  });
});

describe('gradeRedline', () => {
  for (const m of MISSIONS) {
    it(`${m.id}: the model answer scores 100 and Expert`, () => {
      const r = gradeRedline(m, LARKSPUR, reduceEvents(decideAll(perfect(m))));
      expect(r.score).toBe(100);
      expect(r.level).toBe('expert');
      expect(r.issuesFound).toBe(r.issuesTotal);
      expect(r.falseAlarms).toBe(0);
      expect(r.skills.every(s => s.pct === 100)).toBe(true);
    });

    it(`${m.id}: accepting everything scores 0 and misses every issue`, () => {
      const r = gradeRedline(m, LARKSPUR, reduceEvents([]));
      expect(r.score).toBe(0);
      expect(r.level).toBe('not_yet');
      expect(r.issuesFound).toBe(0);
      expect(r.unanswered).toBe(m.clauses.length);
      expect(r.criticalMissed).toBeGreaterThan(0);
    });
  }

  it('gives half credit for spotting an issue with the wrong action, and more for the wrong fallback', () => {
    const only = (d: Decision) => gradeRedline(SAAS_MSA, LARKSPUR, reduceEvents(decideAll({ liability: d }))).clauses.find(c => c.clauseId === 'liability')!;
    // critical: weight 3
    expect(only({ action: 'strike' })).toMatchObject({ earned: 1.5, outcome: 'partial' });
    expect(only({ action: 'revise', fallbackId: 'cap-6m' })).toMatchObject({ earned: 2.4, outcome: 'partial' });
    expect(only({ action: 'revise', fallbackId: 'cap-12m-supercap' })).toMatchObject({ earned: 3, outcome: 'correct' });
    expect(only({ action: 'escalate' })).toMatchObject({ earned: 3, outcome: 'correct' });
  });

  it('halves credit when a hint was used', () => {
    const r = gradeRedline(SAAS_MSA, LARKSPUR, reduceEvents([{ type: 'hint', clauseId: 'liability' }, ...decideAll({ liability: { action: 'escalate' } })]));
    const c = r.clauses.find(x => x.clauseId === 'liability')!;
    expect(c).toMatchObject({ earned: 1.5, outcome: 'correct', usedHint: true });
    expect(r.hintsUsed).toBe(1);
  });

  it('charges false alarms on clean clauses and caps the level when a critical issue is missed', () => {
    const answers = perfect(SAAS_MSA);
    const r1 = gradeRedline(SAAS_MSA, LARKSPUR, reduceEvents(decideAll({ ...answers, law: { action: 'escalate' }, security: { action: 'strike' } })));
    expect(r1.falseAlarms).toBe(2);
    expect(r1.score).toBeLessThan(100);

    // Pad the mission with more issues so that missing one critical issue still scores in the Expert band.
    const extra = [2, 3, 4, 5].map(n => ({ ...SAAS_MSA.clauses.find(c => c.id === 'changes')!, id: `changes${n}` }));
    const big: Mission = { ...SAAS_MSA, clauses: [...SAAS_MSA.clauses, ...extra] };
    const r2 = gradeRedline(big, LARKSPUR, reduceEvents(decideAll({ ...perfect(big), data: { action: 'accept' } })));
    expect(r2.criticalMissed).toBe(1);
    expect(r2.score).toBeGreaterThanOrEqual(85);
    expect(r2.level).toBe('practitioner');
  });

  it('never goes below zero', () => {
    const everything = Object.fromEntries(SAAS_MSA.clauses.map(c => [c.id, { action: 'strike' as const }]));
    const onlyClean = Object.fromEntries(SAAS_MSA.clauses.filter(c => c.truth.kind === 'clean').map(c => [c.id, { action: 'strike' as const }]));
    expect(gradeRedline(SAAS_MSA, LARKSPUR, reduceEvents(decideAll(onlyClean))).score).toBe(0);
    expect(gradeRedline(SAAS_MSA, LARKSPUR, reduceEvents(decideAll(everything))).score).toBeGreaterThan(0);
  });

  it('hides model answers in assessment mode', () => {
    const r = gradeRedline(NDA_VENDOR, LARKSPUR, reduceEvents([]));
    const hidden = reportForMode(r, 'assessment');
    expect(hidden.clauses.every(c => c.why === '' && c.expected.length === 0 && c.bestFallback === null)).toBe(true);
    expect(hidden.score).toBe(r.score);
    expect(reportForMode(r, 'practice')).toBe(r);
  });
});

describe('hintFor', () => {
  it('says whether the clause needs work and where to look, without the answer', () => {
    const issue = NDA_VENDOR.clauses.find(c => c.id === 'residuals')!;
    const clean = NDA_VENDOR.clauses.find(c => c.id === 'remedies')!;
    expect(hintFor(issue, LARKSPUR)).toMatch(/needs action.*NDA: residuals/);
    expect(hintFor(clean, LARKSPUR)).toMatch(/within the playbook/);
    expect(hintFor(issue, LARKSPUR)).not.toMatch(/strike/i);
  });
});
