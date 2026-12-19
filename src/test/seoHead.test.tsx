import { describe, it, expect } from 'vitest';
import { render, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, Link } from 'react-router-dom';
import { RouteSeo, Seo } from '../components/Seo';

const all = (sel: string) => [...document.head.querySelectorAll(sel)];
const content = (sel: string) => all(sel).map(e => e.getAttribute('content') ?? (e as HTMLLinkElement).href);

const app = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <RouteSeo />
    <Routes>
      <Route path="/courses" element={<><Seo title="Courses | SpotCLM Academy" description="All courses" /><Link to="/dashboard">dash</Link></>} />
      <Route path="/courses/:id" element={<Seo title="CLM 101 | SpotCLM Academy" description="Learn CLM" image="/banners/clm.png" />} />
      <Route path="/dashboard" element={<p>dashboard</p>} />
    </Routes>
  </MemoryRouter>,
);

describe('head tags', () => {
  it('a course page gets one canonical, one robots tag and its own share card', async () => {
    app('/courses/clm-101');
    await waitFor(() => expect(content('meta[property="og:title"]')).toEqual(['CLM 101 | SpotCLM Academy']));
    expect(content('link[rel="canonical"]')).toEqual(['https://academy.spotclm.com/courses/clm-101']);
    expect(content('meta[property="og:url"]')).toEqual(['https://academy.spotclm.com/courses/clm-101']);
    expect(content('meta[name="robots"]')).toEqual(['index, follow, max-image-preview:large']);
    expect(content('meta[name="description"]')).toEqual(['Learn CLM']);
    expect(content('meta[property="og:image"]')).toEqual(['https://academy.spotclm.com/banners/clm.png']);
  });

  it('moving to a signed-in page resets to the defaults and turns on noindex', async () => {
    const { getByText } = app('/courses');
    await waitFor(() => expect(content('meta[name="description"]')).toEqual(['All courses']));
    fireEvent.click(getByText('dash'));
    await waitFor(() => expect(content('meta[name="robots"]')).toEqual(['noindex, follow']));
    expect(content('link[rel="canonical"]')).toEqual(['https://academy.spotclm.com/dashboard']);
    expect(content('meta[property="og:title"]')[0]).toMatch(/^SpotCLM Academy \|/);
    expect(content('meta[property="og:image"]')).toEqual(['https://academy.spotclm.com/og-image.png']);
  });
});
