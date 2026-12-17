// Tiny store behind the route progress bar: how many route skeletons are on screen right now (a lazy route that is still downloading).
let pending = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());

export function subscribeRoutePending(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }
export const getRoutePending = () => pending;

/** Call when a route skeleton mounts; returns the cleanup that says it is gone. */
export function beginRoutePending(): () => void {
  pending++; emit();
  return () => { pending = Math.max(0, pending - 1); emit(); };
}
