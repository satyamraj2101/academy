import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react';
import { Link } from 'react-router-dom';
import { Award, BookOpen, ChevronDown, LogOut, Settings, UserCog, Wallet } from 'lucide-react';

interface Props {
  user: { fullName?: string; email?: string; role?: string };
  onLogout: () => void;
}

const item = 'flex min-h-[44px] w-full items-center gap-3 px-3 text-sm text-slate-700 data-[focus]:bg-slate-100 dark:text-slate-200 dark:data-[focus]:bg-slate-800';

/**
 * The one place for everything about the account: where you learn, your certificates, the wallet, settings and Sign out.
 * Sign out appears here and nowhere else on the page. Escape and a click outside close it.
 */
export function AccountMenu({ user, onLogout }: Props) {
  const name = user.fullName || 'Account';
  return (
    <Menu as="div" className="relative">
      <MenuButton className="inline-flex h-10 items-center gap-2 rounded-full border border-slate-200 pl-1 pr-2.5 text-sm text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-900" aria-label={`Account menu for ${name}`}>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600 text-sm font-medium text-white" aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
        <ChevronDown className="h-4 w-4 text-slate-500" strokeWidth={1.5} aria-hidden="true" />
      </MenuButton>
      <MenuItems anchor="bottom end" className="z-[70] mt-2 w-64 overflow-hidden rounded-card border border-slate-200 bg-white py-1 shadow-floating focus:outline-none dark:border-slate-700 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-3 py-3 dark:border-slate-800">
          <p className="truncate text-sm font-medium text-slate-900 dark:text-white">{name}</p>
          {user.email && <p className="truncate text-xs text-slate-500">{user.email}</p>}
        </div>
        <MenuItem><Link to="/dashboard" className={item}><BookOpen className="h-[18px] w-[18px] text-slate-500" strokeWidth={1.5} aria-hidden="true" />My learning</Link></MenuItem>
        <MenuItem><Link to="/dashboard?tab=certificates" className={item}><Award className="h-[18px] w-[18px] text-slate-500" strokeWidth={1.5} aria-hidden="true" />Certificates</Link></MenuItem>
        <MenuItem><Link to="/wallet" className={item}><Wallet className="h-[18px] w-[18px] text-slate-500" strokeWidth={1.5} aria-hidden="true" />Wallet and referrals</Link></MenuItem>
        <MenuItem><Link to="/settings" className={item}><Settings className="h-[18px] w-[18px] text-slate-500" strokeWidth={1.5} aria-hidden="true" />Settings</Link></MenuItem>
        {__TARGET__ === 'studio' && <MenuItem><Link to="/instructor" className={item}><UserCog className="h-[18px] w-[18px] text-slate-500" strokeWidth={1.5} aria-hidden="true" />{user.role === 'instructor' ? 'Instructor dashboard' : 'Become an instructor'}</Link></MenuItem>}
        <div className="border-t border-slate-200 dark:border-slate-800">
          <MenuItem><button type="button" onClick={onLogout} className={item}><LogOut className="h-[18px] w-[18px] text-slate-500" strokeWidth={1.5} aria-hidden="true" />Sign out</button></MenuItem>
        </div>
      </MenuItems>
    </Menu>
  );
}
