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
  it('offers Google Colab where the screen asks for it, and keeps that choice', async () => {
    admin.fetch.mockResolvedValue({ accounts: [{ id: 'satyamraj620', label: 'satyamraj620' }] });
    render(<ModalAccountSelect colab />);
    const box = await screen.findByLabelText(/modal account to run on/i);
    expect([...(box as unknown as HTMLSelectElement).options].map(o => o.value)).toEqual(['', 'satyamraj620', 'colab']);
    fireEvent.change(box, { target: { value: 'colab' } });
    expect(modalAccountBody()).toEqual({ account: 'colab' });
    expect(await screen.findByText(/wait until you open the Colab notebook/i)).toBeTruthy();
  });

  it('a screen without Colab shows a Colab choice as any account, and says so', async () => {
    localStorage.setItem('spotclm_modal_account', 'colab');
    admin.fetch.mockResolvedValue({ accounts: [{ id: 'satyamraj620', label: 'satyamraj620' }] });
    render(<ModalAccountSelect />);
    const box = await screen.findByLabelText(/modal account to run on/i) as unknown as HTMLSelectElement;
    expect(box.value).toBe('');
    expect([...box.options].map(o => o.value)).not.toContain('colab');
    expect(getModalAccount()).toBe('colab');          // the choice is kept for the screens that can use it
    expect(screen.getByText(/goes to a Modal account/i)).toBeTruthy();
  });
});
