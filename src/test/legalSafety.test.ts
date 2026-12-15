import { describe, it, expect } from 'vitest';
import { legalFlags, scriptParts, withLegalFlags } from '../../functions/api/admin/academy/_legalSafety';

const t = (text: string, ground = '') => legalFlags([{ where: 'Scene 2', text }], ground);

describe('law stated as advice (N8)', () => {
  it.each([
    'The law requires you to keep every contract for seven years.',
    'An unsigned NDA is illegal in most cases.',
    'A verbal agreement is never enforceable.',
    'You are legally required to renew on time.',
    'You could be sued if you miss the notice date.',
    'Always sign the first draft you receive.',
  ])('flags: %s', s => { const f = t(s); expect(f.map(x => x.kind)).toContain('advice'); expect(f.find(x => x.kind === 'advice')!.level).toBe('block'); });

  it.each([
    'A clause usually says who pays when something goes wrong.',
    'Many teams keep contracts in one place so they can find them.',
    'Check with your own lawyer before you rely on this.',
  ])('leaves alone: %s', s => { expect(t(s)).toEqual([]); });
});

describe('invented cases, clauses and statutes (N8)', () => {
  it('flags a case, a statute and a citation the material never mentions', () => {
    const kinds = (s: string) => t(s).filter(f => f.kind === 'citation').map(f => f.quote);
    expect(kinds('This was decided in Smith v. Jones, so the cap applies.')).toEqual(['Smith v. Jones']);
    expect(kinds('See the Indian Contract Act 1872 for the rule.')).toEqual(['Indian Contract Act 1872']);
    expect(kinds('The court said so in [2019] UKSC 12.')).toEqual(['[2019] UKSC 12']);
    expect(kinds('Under 15 U.S.C. § 7001 a signature counts.')).toEqual(['15 U.S.C. § 7001']);
    expect(kinds('Section 12(3) of the Sale of Goods Act covers it.')).toHaveLength(1);
  });
  it('allows one the lesson material itself names', () => {
    expect(t('The Companies Act 2013 sets the rule.', 'The lesson explains the Companies Act 2013 and board approval.')).toEqual([]);
    expect(t('As in Smith v. Jones.', 'We read Smith v. Jones in module 2.')).toEqual([]);
  });
  it('does not mistake ordinary sentences for a case', () => { expect(t('It is a question of A v. B only in name.').filter(f => f.kind === 'citation')).toHaveLength(0); expect(t('Think about it: Soomy v. Indoo is not a case.')).toHaveLength(1); });
});

describe('claims that depend on the country', () => {
  it('warns, never blocks, unless the material says it', () => {
    const f = t('Under US law the signature is valid, and GDPR covers the data.');
    expect(f.filter(x => x.kind === 'jurisdiction').map(x => x.level)).toEqual(['warn', 'warn']);
    expect(t('GDPR covers the data.', 'This lesson is about GDPR.')).toEqual([]);
  });
});

describe('script parts and the review (Q6, Q7)', () => {
  const script = { scenes: [{ spoken: 'Welcome to the course.' }, { spoken: 'The law requires you to sign in blue ink.', slide: { title: 'Signing', bullets: [{ text: 'Sign' }] } }] };
  it('reads every scene and names the scene', () => {
    const f = legalFlags(scriptParts(script));
    expect(f).toHaveLength(1); expect(f[0].where).toBe('Scene 2');
  });
  it('adds flags to a review in the writer\'s own shape, once, and counts them', () => {
    const f = legalFlags(scriptParts(script));
    const rv = withLegalFlags({ flags: [{ level: 'info', text: 'repeats: recap' }] }, f);
    expect(rv.flags).toHaveLength(2); expect(rv.flags[1]).toMatchObject({ level: 'block', kind: 'legal-advice' });
    expect(rv.legal).toMatchObject({ flags: 1, blocking: 1 });
    expect(withLegalFlags(rv, f).flags).toHaveLength(2);                            // no repeat when run again
  });
});
