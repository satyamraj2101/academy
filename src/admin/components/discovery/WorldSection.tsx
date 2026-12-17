import { ASKER_LOOKS, RULE_SWITCHES, guessRules, type DiscoveryDoc, type DWorld, type RuleKey } from './discoveryApi';
import { useEffect, useId, useState } from 'react';
import { CARD, Field, INPUT } from './ui';

interface Props { doc: DiscoveryDoc; update: (fn: (d: DiscoveryDoc) => DiscoveryDoc) => void }

/** One item per line, exactly as typed (these lines hold "|" separators, so a line never continues the one before it). */
function LinesField({ label, help, value, onChange, placeholder }: { label: string; help?: string; value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const id = useId(), [text, setText] = useState(value.join('\n'));
  const parse = (t: string) => t.split('\n').map(x => x.trim()).filter(Boolean);
  useEffect(() => { if (JSON.stringify(parse(text)) !== JSON.stringify(value)) setText(value.join('\n')); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [value]);
  return (
    <Field label={label} help={help} htmlFor={id}>
      <textarea id={id} rows={4} value={text} placeholder={placeholder} className={INPUT} onChange={e => { setText(e.target.value); onChange(parse(e.target.value)); }} />
    </Field>
  );
}

const EMPTY: DWorld = { companies: [], people: [], asker: null, running: [], blocklist: [] };
const bar = (s: string) => s.split('|').map(x => x.trim());
const companies = (w: DWorld) => w.companies.map(c => `${c.name} | ${c.about}`);
const people = (w: DWorld) => w.people.map(p => [p.name, p.role, p.appears].filter((x, i) => i < 2 || x).join(' | '));
const running = (w: DWorld) => w.running.map(r => `${r.fromModule}-${r.toModule} | ${r.text}`);

/** The course's example world: companies, recurring people, the asking character and its look, running examples, a blocklist. Saved as a normal plan edit. */
export function WorldSection({ doc, update }: Props) {
  const w = doc.world || EMPTY;
  const set = (patch: Partial<DWorld>) => update(d => ({ ...d, world: { ...(d.world || EMPTY), ...patch } }));
  const asker = w.asker || { name: '', role: '', how: '', look: 'lily' };
  const guessed = guessRules(doc);
  const setRule = (key: RuleKey, v: boolean | null) => {
    const next: Partial<Record<RuleKey, boolean>> = { ...(w.rules || {}) };
    if (v === null) delete next[key]; else next[key] = v;
    set({ rules: Object.keys(next).length ? next : undefined });
  };
  const setAsker = (patch: Partial<NonNullable<DWorld['asker']>>) => set({ asker: { ...asker, ...patch } });
  return (
    <section className={`${CARD} space-y-4`} aria-labelledby="d-world">
      <div>
        <h2 id="d-world" className="text-base font-medium text-slate-900">Example world</h2>
        <p className="text-xs text-slate-500">The made-up companies and people the videos use, and who asks the questions. Only these names are allowed in examples. Leave a box empty to read it from "Real examples" above. Soomy and Indoo are the same in every course.</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <LinesField label="Example companies" help="One per line: name | what it is." value={companies(w)} placeholder="Northfield Foods | food maker"
          onChange={v => set({ companies: v.map(bar).filter(p => p[0]).map(p => ({ name: p[0], about: p[1] || '' })) })} />
        <LinesField label="Recurring people" help="One per line: name | role | how they appear (optional)." value={people(w)} placeholder="Meera Nair | contract manager at Northfield Foods"
          onChange={v => set({ people: v.map(bar).filter(p => p[0]).map(p => ({ name: p[0], role: p[1] || '', appears: p[2] || '' })) })} />
        <LinesField label="Running examples" help="One per line: first module-last module | the example." value={running(w)} placeholder="5-7 | Brightline Software sells a subscription to Northfield Foods."
          onChange={v => set({ running: v.map(bar).map(p => { const m = /^(\d+)\s*-\s*(\d+)$/.exec(p[0] || ''); return m && p[1] ? { fromModule: Number(m[1]), toModule: Number(m[2]), text: p[1] } : null; }).filter((x): x is DWorld['running'][number] => !!x) })} />
        <LinesField label="Never use these names" help="One per line. Real companies and stock names are refused anyway." value={w.blocklist} onChange={v => set({ blocklist: v })} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <Field label="Asking character" help="Empty means Lily." htmlFor="d-asker"><input id="d-asker" className={INPUT} value={asker.name} onChange={e => setAsker({ name: e.target.value })} placeholder="Lily" /></Field>
        <Field label="Role" htmlFor="d-asker-role"><input id="d-asker-role" className={INPUT} value={asker.role} onChange={e => setAsker({ role: e.target.value })} placeholder="CLM analyst" /></Field>
        <Field label="How they ask" htmlFor="d-asker-how"><input id="d-asker-how" className={INPUT} value={asker.how} onChange={e => setAsker({ how: e.target.value })} placeholder="a beginner with one short question" /></Field>
        <Field label="Look" help="Drawn from the same kit, no new artwork." htmlFor="d-asker-look">
          <select id="d-asker-look" className={INPUT} value={asker.look} onChange={e => setAsker({ look: e.target.value })}>{ASKER_LOOKS.map(l => <option key={l} value={l}>{l}</option>)}</select>
        </Field>
      </div>
      <fieldset>
        <legend className="text-sm font-medium text-slate-800">Course rules</legend>
        <p className="text-xs text-slate-500">The video engine checks every script against these. A rule you have not set follows the plan's "Must avoid" lines and tone (marked "from the plan"); setting it here decides.</p>
        <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
          {RULE_SWITCHES.map(([key, label]) => {
            const set = typeof w.rules?.[key] === 'boolean';
            const value = set ? !!w.rules![key] : guessed[key];
            return (
              <label key={key} className="flex items-center gap-2 min-h-[32px] px-2.5 rounded-lg border border-slate-200 text-xs text-slate-700 cursor-pointer">
                <input type="checkbox" checked={value} onChange={e => setRule(key, e.target.checked)} />
                <span className="flex-1">{label}</span>
                {set ? <button type="button" className="text-slate-500 underline underline-offset-2" onClick={e => { e.preventDefault(); setRule(key, null); }}>use the plan</button> : <span className="text-slate-400">from the plan</span>}
              </label>
            );
          })}
        </div>
      </fieldset>
    </section>
  );
}
