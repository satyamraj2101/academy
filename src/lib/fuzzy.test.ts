import { describe, expect, it } from 'vitest';
import { editDistance, queryTokens, searchDoc, searchScore, suggestWords } from './fuzzy';

const negotiation = searchDoc({ title: 'Contract Negotiation Essentials', description: 'Plan and run a negotiation with playbooks.', category: 'Contract Basics' });
const ironclad = searchDoc({ title: 'Ironclad Administration', description: 'Configure workflows and templates.', category: 'Platforms', platforms: ['Ironclad'] });

describe('fuzzy search', () => {
  it('measures a typo and a swapped pair as one edit', () => {
    expect(editDistance('negotation', 'negotiation', 2)).toBe(1);
    expect(editDistance('contarct', 'contract', 2)).toBe(1);
    expect(editDistance('abc', 'xyz', 1)).toBeGreaterThan(1);
  });

  it('finds a course despite a typo', () => {
    expect(searchScore(negotiation, 'negotation')).toBeGreaterThan(0);
    expect(searchScore(ironclad, 'ironclda')).toBeGreaterThan(0);
  });

  it('does not match unrelated words', () => {
    expect(searchScore(negotiation, 'kubernetes')).toBe(0);
    expect(searchScore(negotiation, 'cat')).toBe(0);
  });

  it('ignores filler words such as "course"', () => {
    expect(queryTokens('the negotiation course')).toEqual(['negotiation']);
    expect(searchScore(negotiation, 'negotiation course')).toBeGreaterThan(0);
  });

  it('lets a long question miss one word, but a two-word query needs both', () => {
    expect(searchScore(negotiation, 'contract negotiation playbooks kubernetes')).toBeGreaterThan(0);
    expect(searchScore(negotiation, 'negotiation kubernetes')).toBe(0);
  });

  it('ranks a title hit above a description hit', () => {
    const inDescription = searchDoc({ title: 'Reporting', description: 'Covers negotiation metrics.' });
    expect(searchScore(negotiation, 'negotiation')).toBeGreaterThan(searchScore(inDescription, 'negotiation'));
  });

  it('suggests the closest known word', () => {
    expect(suggestWords('negotation', ['negotiation', 'contract', 'ironclad'])).toEqual([{ from: 'negotation', to: 'negotiation' }]);
    expect(suggestWords('contract', ['negotiation', 'contract'])).toEqual([]);
  });
});
