import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { LessonTour, visibleSteps, tourSeen, TOUR_SEEN_KEY, type TourStep } from '../components/player/LessonTour';

const STEPS: TourStep[] = [
  { target: '#a', title: 'Part A', body: 'What A does' },
  { target: '#missing', title: 'Missing', body: 'Not on the page' },
  { target: '#b', title: 'Part B', body: 'What B does' },
];

function page() {
  document.body.innerHTML = '<div id="a"></div><div id="b"></div>';
  for (const id of ['a', 'b']) {
    vi.spyOn(document.getElementById(id)!, 'getBoundingClientRect').mockReturnValue({ top: 10, left: 10, bottom: 60, right: 210, width: 200, height: 50, x: 10, y: 10, toJSON: () => ({}) } as DOMRect);
  }
}

describe('lesson tour', () => {
  beforeEach(() => { localStorage.removeItem(TOUR_SEEN_KEY); page(); });

  it('skips parts that are not on the page', () => {
    expect(visibleSteps(STEPS).map(s => s.title)).toEqual(['Part A', 'Part B']);
  });

  it('walks through the steps and remembers that it was seen', () => {
    const onClose = vi.fn();
    render(<LessonTour open onClose={onClose} steps={STEPS} />);
    expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Part A' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(screen.getByRole('dialog', { name: 'Part B' })).toBeTruthy();
    expect(tourSeen()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(onClose).toHaveBeenCalled();
    expect(tourSeen()).toBe(true);
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(<LessonTour open onClose={onClose} steps={STEPS} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
    expect(tourSeen()).toBe(true);
  });
});
