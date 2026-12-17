import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';

vi.mock('../academy/api', () => ({ academyAPI: { courses: { start: vi.fn() } } }));
vi.mock('../academy/context', () => ({ useAcademy: () => ({ user: null, loading: false, refreshUser: vi.fn(), logout: vi.fn() }) }));
vi.mock('../academy/AuthDialog', () => ({ useAuthDialog: () => ({ openAuth: vi.fn() }) }));

import { CourseCard } from '../components/CourseCard';
import { ScrollChips } from '../components/ScrollChips';
import { BottomSheet } from '../components/BottomSheet';
import { NotFoundComponent } from '../pages/NotFound';
import { PageBand } from '../components/PageBand';

const course = { id: 'c1', title: 'CLM Basics', description: 'Learn', level: 'Beginner', duration: '4 Weeks', price_usd: 150000, category: 'Admin', platforms: [], prerequisites: [], review_count: 0 };

function Where() { const l = useLocation(); return <p data-testid="where">{l.pathname + l.search}</p>; }

beforeEach(() => { vi.clearAllMocks(); });

describe('course card preview button', () => {
  it('has a visible "Preview" word, and its accessible name still names the course', () => {
    render(<MemoryRouter><CourseCard course={course} onPreview={vi.fn()} /></MemoryRouter>);
    const btn = screen.getByRole('button', { name: 'Preview CLM Basics' });
    expect(btn).toHaveTextContent('Preview');
  });

  it('shows the price in the tabular figure style, not as code', () => {
    render(<MemoryRouter><CourseCard course={course} /></MemoryRouter>);
    const price = screen.getByText('$1,500');
    expect(price.className).toContain('tabular');
    expect(price.className).not.toContain('font-mono');
  });
});

describe('chips that scroll sideways', () => {
  it('renders the group with both fade edges, hidden while nothing overflows', () => {
    render(<ScrollChips label="Category"><button>All</button><button>Platforms</button></ScrollChips>);
    expect(screen.getByRole('group', { name: 'Category' })).toBeInTheDocument();
    expect(screen.getByTestId('fade-left').className).toContain('opacity-0');
    expect(screen.getByTestId('fade-right').className).toContain('opacity-0');
  });
});

describe('bottom sheet', () => {
  it('opens as a dialog with its title and footer, and closes from its button', () => {
    const onClose = vi.fn();
    render(<BottomSheet open onClose={onClose} title="Filters" footer={<button>Show 3 courses</button>}><p>Level</p></BottomSheet>);
    expect(screen.getByRole('dialog', { name: 'Filters' })).toBeInTheDocument();
    expect(screen.getByText('Show 3 courses')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close filters' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('renders nothing while closed', () => {
    render(<BottomSheet open={false} onClose={vi.fn()} title="Filters"><p>Level</p></BottomSheet>);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('404 page', () => {
  const at = (path: string) => render(
    <HelmetProvider><MemoryRouter initialEntries={[path]}><Where /><Routes><Route path="*" element={<NotFoundComponent />} /><Route path="/courses" element={<p>catalogue</p>} /></Routes></MemoryRouter></HelmetProvider>,
  );

  it('has a clear title and a way out', () => {
    at('/nope');
    expect(screen.getByRole('heading', { level: 1, name: "We can't find that page" })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse all courses' })).toHaveAttribute('href', '/courses');
  });

  it('searches the catalogue with what was typed', () => {
    at('/nope');
    fireEvent.change(screen.getByLabelText('Search courses'), { target: { value: 'contract basics' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/courses?q=contract%20basics');
  });
});

describe('page band', () => {
  it('is shorter for a signed-in student', () => {
    const { container, rerender } = render(<PageBand title="Courses" subtitle="12 courses">x</PageBand>);
    expect(container.querySelector('h1')!.className).toContain('md:text-4xl');
    rerender(<PageBand title="Courses" subtitle="12 courses" compact>x</PageBand>);
    expect(container.querySelector('h1')!.className).toContain('md:text-3xl');
  });
});
