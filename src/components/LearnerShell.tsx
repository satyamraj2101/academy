import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { LearnerRail } from './LearnerRail';
import { Award, BookOpen, GraduationCap, Settings, Trophy, Users, Wallet } from 'lucide-react';

export type LearnerSection = 'courses' | 'certificates' | 'leaderboard' | 'peer-reviews' | 'wallet' | 'settings';

const GROUPS: { title: string; items: { id: LearnerSection | 'browse'; label: string; to: string; icon: typeof BookOpen }[] }[] = [
  { title: 'Learn', items: [
    { id: 'courses', label: 'My courses', to: '/dashboard', icon: BookOpen },
    { id: 'certificates', label: 'Certificates', to: '/dashboard?tab=certificates', icon: Award },
    { id: 'browse', label: 'Browse courses', to: '/courses', icon: GraduationCap },
  ] },
  { title: 'Community', items: [
    { id: 'leaderboard', label: 'Leaderboard', to: '/leaderboard', icon: Trophy },
    { id: 'peer-reviews', label: 'Peer reviews', to: '/peer-reviews', icon: Users },
  ] },
  { title: 'Account', items: [
    { id: 'wallet', label: 'Wallet and referrals', to: '/wallet', icon: Wallet },
    { id: 'settings', label: 'Settings', to: '/settings', icon: Settings },
  ] },
];

/**
 * The frame every signed-in learner page shares: the same top offset, the same width, and the same navigation panel on the left
 * (a swipeable row of chips on smaller screens), and from 1480px of frame a right-hand rail (LearnerRail), so moving between My courses, Certificates, Leaderboard, Peer reviews, Wallet and
 * Settings never shifts the page.
 */
export function LearnerShell({ current, counts = {}, railSkipLead = false, children }: { current: LearnerSection; counts?: Partial<Record<LearnerSection, number>>; railSkipLead?: boolean; children: ReactNode }) {
  const all = GROUPS.flatMap(g => g.items);
  // On a phone the chip row scrolls sideways: bring the current section's chip into view.
  const chipsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const row = chipsRef.current, on = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row && on) row.scrollLeft = Math.max(0, on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2);
  }, [current]);
  return (
    <div className="min-h-screen pb-16 pt-[84px] md:pt-[100px]">
      <div className="page-frame learner-shell">
        <div className="learner-grid">
          <aside className="learner-side">
            <nav aria-label="My learning" className="learner-nav glass rounded-card p-2.5">
              {GROUPS.map(g => (
                <div key={g.title} className="learner-nav-group">
                  <p className="learner-nav-title">{g.title}</p>
                  <ul>
                    {g.items.map(it => {
                      const on = it.id === current, Icon = it.icon, n = it.id !== 'browse' ? counts[it.id] : undefined;
                      return (
                        <li key={it.id}>
                          <Link to={it.to} aria-current={on ? 'page' : undefined} className={`learner-nav-item ${on ? 'learner-nav-item--on' : ''}`}>
                            <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.6} aria-hidden="true" />
                            <span className="flex-1 truncate">{it.label}</span>
                            {!!n && <span className="tabular text-xs text-slate-600 dark:text-slate-300">{n}</span>}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>
          </aside>

          <div className="learner-main min-w-0">
            <nav ref={chipsRef} aria-label="My learning sections" className="learner-chips -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 hide-scrollbar sm:-mx-6 sm:px-6">
              {all.filter(it => it.id !== 'browse').map(it => {
                const on = it.id === current, Icon = it.icon;
                return (
                  <Link key={it.id} to={it.to} aria-current={on ? 'page' : undefined} className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-full px-3.5 text-sm transition-colors ${on ? 'bg-primary font-medium text-on-primary' : 'glass-chip text-body hover:text-ink'}`}>
                    <Icon className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />{it.label}
                  </Link>
                );
              })}
            </nav>
            <div className="page-in">{children}</div>
          </div>

          <div className="learner-rail-col"><LearnerRail skipLead={railSkipLead} /></div>
        </div>
      </div>
    </div>
  );
}
