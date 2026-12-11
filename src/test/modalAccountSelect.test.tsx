import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const admin = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('../admin/hooks/useD1Query', () => ({ adminFetch: admin.fetch }));
import { ModalAccountSelect, forgetModalAccounts } from '../admin/components/builder/ModalAccountSelect';
import { getModalAccount, modalAccountBody } from '../admin/modalAccount';

describe('"Run on" Modal account picker', () => {
  beforeEach(() => { localStorage.clear(); admin.fetch.mockReset(); forgetModalAccounts(); });

  it('lists every account and any, and the choice goes into the next job request', async () => {
    admin.fetch.mockResolvedValue({ accounts: [{ id: 'satyamraj620', label: 'satyamraj620' }, { id: 'adiroy12266', label: 'adiroy12266' }] });
    render(<ModalAccountSelect />);
    const box = await screen.findByLabelText(/modal account to run on/i);
    expect([...(box as unknown as HTMLSelectElement).options].map(o => o.value)).toEqual(['', 'satyamraj620', 'adiroy12266']);
    expect(modalAccountBody()).toEqual({});
    fireEvent.change(box, { target: { value: 'adiroy12266' } });
    expect(modalAccountBody()).toEqual({ account: 'adiroy12266' });
    expect(getModalAccount()).toBe('adiroy12266');
    fireEvent.change(box, { target: { value: '' } });
    expect(modalAccountBody()).toEqual({});
  });

  it('forgets a saved choice that is no longer an account of the site', async () => {
    localStorage.setItem('spotclm_modal_account', 'gone');
    admin.fetch.mockResolvedValue({ accounts: [{ id: 'satyamraj620', label: 'satyamraj620' }] });
    render(<ModalAccountSelect />);
    await screen.findByLabelText(/modal account to run on/i);
    await waitFor(() => expect(getModalAccount()).toBe(''));
  });

  it('shows nothing when the site has no account', async () => {
    admin.fetch.mockResolvedValue({ accounts: [] });
    const { container } = render(<ModalAccountSelect />);
    await waitFor(() => expect(admin.fetch).toHaveBeenCalled());
    expect(container.innerHTML).toBe('');
  });
});
