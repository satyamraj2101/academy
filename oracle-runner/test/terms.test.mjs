import test from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { cleanTerms, validateScene } from '../src/video/edits.mjs';

test('key terms: at most three, each a short term with a plain-words meaning', () => {
  const out = cleanTerms([
    { term: 'Workflow', meaning: 'A set of rules that sends a contract to the right people.' },
    { term: 'workflow', meaning: 'A duplicate with another case.' },
    { term: 'x', meaning: 'too short a term' },
    { term: 'Redline', meaning: 'short' },
    { term: 'C L M', meaning: 'Managing a contract from request to renewal.' },
    { term: 'Playbook', meaning: 'The positions your company will accept in a negotiation.' },
    { term: 'Fallback', meaning: 'A pre-approved second choice for a clause.' },
  ]);
  assert.deepEqual(out.map(t => t.term), ['Workflow', 'CLM', 'Playbook']);
});

test('key terms: junk in is nothing out', () => {
  assert.deepEqual(cleanTerms(undefined), []);
  assert.deepEqual(cleanTerms('workflow'), []);
  assert.deepEqual(cleanTerms([null, 5, {}]), []);
});

test('a scene keeps its cleaned key terms, and loses them when there are none left', () => {
  const base = { id: 'a', narration: 'Hello there.', spoken: 'Hello there.', slide: { layout: 'hook', title: 'T' } };
  const kept = validateScene({ ...base, terms: [{ term: 'Workflow', meaning: 'Rules that route a contract to the right people.' }] }, base);
  assert.equal(kept.scene.terms.length, 1);
  const none = validateScene({ ...base, terms: [{ term: 'a', meaning: 'x' }] }, base);
  assert.equal('terms' in none.scene, false);
});
