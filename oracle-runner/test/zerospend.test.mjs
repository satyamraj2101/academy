// C1, C2: paid providers are never in a route unless a person sets AI_ALLOW_PAID=1 on the worker. Adding a key for a paid provider must not start spending by accident.
import test from 'node:test';
import assert from 'node:assert/strict';
import { routeFor, PAID_PROVIDERS, paidAllowed } from '../src/ai.mjs';

const keys = { AI_ALLOW_PAID: '', GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q', CF_API_TOKEN: 'c', CF_ACCOUNT_ID: 'a', META_API_KEY: 'm', DEEPINFRA_API_KEY: 'd', MODAL_LLM_KEY: 'k', MODAL_LLM_URL: 'https://x.test' };
const providers = (role, env) => [...new Set(routeFor(role, env).map(r => r.provider))];

test('with every paid key present but no switch, no route holds a paid provider', () => {
  for (const role of ['script', 'script_strong', 'judge', 'judge_paid', 'outline', 'analyze', 'draft', 'small']) {
    const used = providers(role, keys);
    assert.deepEqual(used.filter(p => PAID_PROVIDERS.has(p)), [], `${role}: ${used}`);
  }
  assert.equal(routeFor('judge_paid', keys).length, 0);                    // our own GPU as the last reviewer is paid too
});

test('the free providers stay', () => {
  assert.ok(providers('script', keys).includes('gemini')); assert.ok(providers('script', keys).includes('groq'));
  assert.ok(providers('judge', keys).includes('cloudflare'));
});

test('a person setting AI_ALLOW_PAID=1 brings the paid providers back', () => {
  const on = { ...keys, AI_ALLOW_PAID: '1' };
  assert.equal(paidAllowed(on), true); assert.equal(paidAllowed(keys), false); assert.equal(paidAllowed({ AI_ALLOW_PAID: '0' }), false); assert.equal(paidAllowed({ AI_ALLOW_PAID: 'no' }), false);
  assert.ok(providers('script', on).includes('meta')); assert.ok(providers('script', on).includes('deepinfra'));
  assert.ok(routeFor('judge_paid', on).length > 0);
});
