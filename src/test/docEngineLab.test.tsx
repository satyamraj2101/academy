import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import DocEngineLabPage from '../admin/pages/academy/DocEngineLabPage';

// jsdom does no layout, so the engine's text measuring gets empty boxes here.
// This proves the editor mounts and shows the contract; how it looks on a page
// is checked in a real browser.
beforeAll(() => {
  const empty = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) });
  Range.prototype.getClientRects ??= (() => Object.assign([], { item: () => null })) as unknown as () => DOMRectList;
  Range.prototype.getBoundingClientRect ??= empty as unknown as () => DOMRect;
});

describe('document engine lab page', () => {
  it('mounts the editor with the practice NDA open', async () => {
    const { container } = render(<DocEngineLabPage />);
    expect(screen.getByRole('heading', { name: 'Document engine lab' })).toBeInTheDocument();
    await waitFor(() => expect(container.querySelector('.agmx-editor')).not.toBeNull());
    await waitFor(() => expect(container.textContent).toContain('Acme Example Supplies Pvt Ltd'));
    expect(screen.queryByText('The editor failed to open this document.')).toBeNull();
  });
});
