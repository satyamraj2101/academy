import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const api = vi.hoisted(() => ({ login: vi.fn(), register: vi.fn(), refreshUser: vi.fn(), user: null as any }));
vi.mock('../academy/api', () => ({ academyAPI: { auth: { login: api.login, register: api.register, verify2FA: vi.fn() } } }));
vi.mock('../academy/context', () => ({ useAcademy: () => ({ user: api.user, loading: false, refreshUser: api.refreshUser, logout: vi.fn() }) }));

import { AuthDialogProvider, AuthRoute, useAuthDialog } from '../academy/AuthDialog';
import { CourseCard, Rating, courseBadge, formatPrice } from '../components/CourseCard';

function Where() { const l = useLocation(); return <p data-testid="where">{l.pathname}</p>; }
function Opener() { const { openAuth } = useAuthDialog(); return <button onClick={() => openAuth('signin', { redirect: '/checkout/c1' })}>open</button>; }

const course = (over: Record<string, unknown> = {}) => ({ id: 'c1', title: 'CLM Basics', description: 'Learn the basics', level: 'Beginner', duration: '4 Weeks', price_usd: 150000, category: 'Administration', platforms: ['Leah', 'Ironclad', 'Sirion'], enrollment_count: 0, avg_rating: 0, review_count: 0, prerequisites: [], ...over });

beforeEach(() => { vi.clearAllMocks(); api.user = null; });

describe('course card facts', () => {
  it('formats prices and earns badges only from data', () => {
    expect(formatPrice(150000)).toBe('$1,500');
    expect(formatPrice(0)).toBe('Free');
    expect(courseBadge(course())).toBeNull();
    expect(courseBadge(course({ price_usd: 0 }))).toBe('Free');
    expect(courseBadge(course({ enrollment_count: 9 }))).toBeNull();
    expect(courseBadge(course({ enrollment_count: 10 }))).toBe('Popular');
  });

  it('says a course is not rated until someone rates it', () => {
    const { rerender } = render(<Rating value={0} count={0} />);
    expect(screen.getByText('Not rated yet')).toBeInTheDocument();
    rerender(<Rating value={4.6} count={12} />);
    expect(screen.getByLabelText('Rated 4.6 out of 5 from 12 reviews')).toBeInTheDocument();
    expect(screen.getByText('(12)')).toBeInTheDocument();
  });
});

describe('sign in and sign up in a dialog', () => {
  const setup = (ui: React.ReactNode, at = '/') => render(
    <MemoryRouter initialEntries={[at]}><AuthDialogProvider><Where />{ui}</AuthDialogProvider></MemoryRouter>,
  );

  it('opens over the page and switches between sign in and sign up', async () => {
    setup(<Opener />);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByText('open'));
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create an account' }));
    expect(await screen.findByRole('heading', { name: 'Create your free account' })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Sign in' })[0]);
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
  });

  it('signs in and goes where it was asked to', async () => {
    api.login.mockResolvedValue({ success: true });
    setup(<Opener />);
    fireEvent.click(screen.getByText('open'));
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'jane@company.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Secret123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/checkout/c1'));
    expect(api.login).toHaveBeenCalledWith({ email: 'jane@company.com', password: 'Secret123' });
    expect(api.refreshUser).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('refuses a weak password before calling the server', async () => {
    setup(<Opener />);
    fireEvent.click(screen.getByText('open'));
    fireEvent.click(await screen.findByRole('button', { name: 'Create an account' }));
    fireEvent.change(await screen.findByLabelText('First name'), { target: { value: 'Jane' } });
    fireEvent.change(screen.getByLabelText('Last name'), { target: { value: 'Doe' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'jane@company.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'weak' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('at least 8 characters');
    expect(api.register).not.toHaveBeenCalled();
  });

  it('keeps /login working: the dialog opens over the page and closing returns home', async () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthDialogProvider>
          <Where />
          <Routes>
            <Route path="/" element={<p>home page</p>} />
            <Route path="/login" element={<AuthRoute mode="signin"><p>home page</p></AuthRoute>} />
          </Routes>
        </AuthDialogProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a visitor who presses Enroll on a card is asked to create an account first', async () => {
    setup(<CourseCard course={course()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enroll now' }));
    expect(await screen.findByRole('heading', { name: 'Create your free account' })).toBeInTheDocument();
  });

  it('a signed-in learner who presses Enroll goes straight to checkout', async () => {
    api.user = { id: 'u1', email: 'a@b.c', fullName: 'A B' };
    setup(<CourseCard course={course()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enroll now' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/checkout/c1'));
  });
});
