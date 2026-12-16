import { describe, it, expect } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { WorldSection } from '../admin/components/discovery/WorldSection';
import { ASKER_LOOKS, type DiscoveryDoc } from '../admin/components/discovery/discoveryApi';
import { emptyDoc } from '../../functions/api/admin/academy/_discovery';

let last: DiscoveryDoc;
function Host() {
  const [doc, setDoc] = useState<DiscoveryDoc>(emptyDoc());
  last = doc;
  return <WorldSection doc={doc} update={fn => setDoc(fn)} />;
}

describe('the example world form', () => {
  it('turns lines into companies, people, running examples and a blocklist, and picks the asker and its look, as a normal plan edit', () => {
    render(<Host />);
    fireEvent.change(screen.getByLabelText('Example companies'), { target: { value: 'Northfield Foods | food maker\nBrightline Software | software seller' } });
    fireEvent.change(screen.getByLabelText('Recurring people'), { target: { value: 'Meera Nair | contract manager at Northfield Foods' } });
    fireEvent.change(screen.getByLabelText('Running examples'), { target: { value: '5-7 | Brightline sells to Northfield.\nnonsense' } });
    fireEvent.change(screen.getByLabelText('Never use these names'), { target: { value: 'Zentora' } });
    fireEvent.change(screen.getByLabelText('Asking character'), { target: { value: 'Priya' } });
    fireEvent.change(screen.getByLabelText('Look'), { target: { value: 'priya' } });
    expect(last.world).toEqual({
      companies: [{ name: 'Northfield Foods', about: 'food maker' }, { name: 'Brightline Software', about: 'software seller' }],
      people: [{ name: 'Meera Nair', role: 'contract manager at Northfield Foods', appears: '' }],
      running: [{ fromModule: 5, toModule: 7, text: 'Brightline sells to Northfield.' }], blocklist: ['Zentora'],
      asker: { name: 'Priya', role: '', how: '', look: 'priya' },
    });
  });
  it('offers exactly the looks the engine can draw', () => {
    const src = readFileSync('oracle-runner/src/stage/lily.mjs', 'utf8');
    const block = /export const LOOKS = \{([\s\S]*?)\n\};/.exec(src)![1];
    expect([...block.matchAll(/^\s{2}(\w+):/gm)].map(m => m[1])).toEqual([...ASKER_LOOKS]);
  });
});
