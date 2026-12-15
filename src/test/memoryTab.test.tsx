import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ get: vi.fn(), add: vi.fn(), edit: vi.fn(), retire: vi.fn(), restore: vi.fn(), timeline: vi.fn() }));
vi.mock('../admin/components/discovery/discoveryApi', async (orig) => ({ ...(await orig<any>()), memoryApi: api }));
vi.mock('../lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { MemoryTab } from '../admin/components/discovery/MemoryTab';

const data = () => ({
  rules: [{ id: 'r1', text: 'Never state law as advice.', tag: 'legal_advice', source: 'creator', status: 'active', created_by: 'a', created_at: 'x' }, { id: 'r2', text: 'Old rule that is retired.', tag: '', source: 'creator', status: 'retired', created_by: 'a', created_at: 'x' }],
  reasons: [{ key: 'legal_advice', label: 'Sounds like legal advice', rule: 'r' }, { key: 'repeats', label: 'Repeats itself', rule: 'r' }],
  suggestions: [{ tag: 'repeats', label: 'Repeats itself', text: 'Do not repeat an idea that an earlier scene already used.', lessons: ['Indemnity', 'Liability'], times: 3 }],
  learned: [{ tag: 'repeats', label: 'Repeats itself', times: 3, lessons: ['Indemnity', 'Liability'] }],
  rejections: [{ lessonId: 'L1', lessonTitle: 'Indemnity', tags: ['repeats'], note: 'Scene 5 repeats scene 4', at: '2026-12-12T10:00:00Z' }],
});
beforeEach(() => { Object.values(api).forEach(f => f.mockReset()); api.get.mockResolvedValue(data()); api.add.mockResolvedValue({ id: 'n' }); api.edit.mockResolvedValue({ ok: true }); api.retire.mockResolvedValue({ ok: true }); api.restore.mockResolvedValue({ ok: true }); });

describe('Memory tab', () => {
  it('lists the rules, the suggestion and what was learned from rejections', async () => {
    render(<MemoryTab courseId="C1" />);
    expect(await screen.findByText('Never state law as advice.')).toBeInTheDocument();
    expect(screen.getByText(/Rules \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/rejected 3 times in 2 lessons/)).toBeInTheDocument();
    expect(screen.getByText(/Scene 5 repeats scene 4/)).toBeInTheDocument();
  });
  it('a suggestion becomes a rule only when the person taps it', async () => {
    render(<MemoryTab courseId="C1" />);
    await screen.findByText('Never state law as advice.');
    expect(api.add).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Make this a rule' }));
    await waitFor(() => expect(api.add).toHaveBeenCalledWith('C1', 'Do not repeat an idea that an earlier scene already used.', 'repeats', true));
  });
  it('adds, edits, retires and restores a rule', async () => {
    render(<MemoryTab courseId="C1" />);
    fireEvent.change(await screen.findByPlaceholderText(/everyday example/i), { target: { value: 'Always give an everyday example.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add rule' }));
    await waitFor(() => expect(api.add).toHaveBeenCalledWith('C1', 'Always give an everyday example.'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Edit the rule'), { target: { value: 'Never present law as advice.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.edit).toHaveBeenCalledWith('r1', 'Never present law as advice.'));
    fireEvent.click(screen.getByRole('button', { name: 'Retire' }));
    await waitFor(() => expect(api.retire).toHaveBeenCalledWith('r1'));
    fireEvent.click(screen.getByText(/1 retired rule/));
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(api.restore).toHaveBeenCalledWith('r2'));
  });
  it('says memory starts with the course when there is none yet', () => {
    render(<MemoryTab courseId={null} />);
    expect(screen.getByText(/starts with the course/i)).toBeInTheDocument();
  });
});
