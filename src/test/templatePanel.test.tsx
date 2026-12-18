import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({
  templateSections: vi.fn(), templateExtras: vi.fn(), templateMarkdown: vi.fn(), templateSchema: vi.fn(),
  previewTemplate: vi.fn(), submitTemplate: vi.fn(), decideExtra: vi.fn(), addTemplateSection: vi.fn(),
}));
vi.mock('../admin/components/discovery/discoveryApi', async (orig) => ({ ...(await orig<any>()), discoveryApi: api }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { TemplatePanel } from '../admin/components/discovery/TemplatePanel';

const fit = { handles: 'The plan has a glossary.', cannot: 'Only term lines fit.', suggested: 'map', field: 'glossary', options: [{ choice: 'map', label: 'Add it to Glossary' }], fromAi: '', method: 'Fixed rules.' };
const extra = { id: 'x1', name: 'Key terms', reason: 'Learners mix them up', content: '- Redline: a draft', status: 'pending', decision: null, createdBy: 'aditya@x.com', createdAt: 'now', decidedBy: null, decidedAt: null, fit };

beforeEach(() => {
  vi.clearAllMocks();
  api.templateSections.mockResolvedValue({ version: 2, sections: [] });
  api.templateExtras.mockResolvedValue({ extras: [extra], fields: [{ key: 'glossary', label: 'Glossary' }] });
});

describe('template panel', () => {
  it('checks a pasted copy, lists what is missing and not read, then sends it for approval', async () => {
    const flush = vi.fn(async () => true);
    api.previewTemplate.mockResolvedValue({ templateVersion: 1, siteVersion: 2, baseVersion: 4, notes: ['This copy is template version 1.'], missing: ['Brief: Goal'], invalid: [{ where: '"## Pricing"', why: 'not part of the template' }], changes: [{ kind: 'changed', area: 'lesson', label: 'Lesson "Intake": summary', before: 'a', after: 'b' }], extras: [], submitted: false });
    api.submitTemplate.mockResolvedValue({ submitted: true, proposed: 'p1', note: 'waits', changes: [], extras: [] });
    render(<TemplatePanel id="D1" flush={flush} />);
    expect(await screen.findByText('(version 2)')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Bring a filled copy back'), { target: { value: '<!-- spotclm-academy discovery template -->' } });
    fireEvent.click(screen.getByText('Check it'));
    expect(await screen.findByText('Brief: Goal')).toBeTruthy();
    expect(screen.getByText(/not part of the template/)).toBeTruthy();
    expect(screen.getByText('This copy is template version 1.')).toBeTruthy();
    fireEvent.click(screen.getByText('Send for approval'));
    await waitFor(() => expect(api.submitTemplate).toHaveBeenCalledWith('D1', '<!-- spotclm-academy discovery template -->', 4, false));
    expect(flush).toHaveBeenCalled();
  });

  it('shows the fit report of a waiting extra and sends the decision', async () => {
    api.decideExtra.mockResolvedValue({ ok: true, proposed: 'p2', note: 'waits', extras: [] });
    render(<TemplatePanel id="D1" flush={async () => true} />);
    expect(await screen.findByText('Key terms')).toBeTruthy();
    expect(screen.getByText('The plan has a glossary.')).toBeTruthy();
    fireEvent.click(screen.getByText('Add to this field'));
    await waitFor(() => expect(api.decideExtra).toHaveBeenCalledWith('x1', 'map', { field: 'glossary' }));
    await waitFor(() => expect(screen.getByText('Nothing waiting.')).toBeTruthy());
  });
});
