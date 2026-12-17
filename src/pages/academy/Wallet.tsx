import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Clock, Copy, Loader2 } from 'lucide-react';
import { academyAPI } from '../../academy/api';
import { useAcademy } from '../../academy/context';
import { toast } from '../../lib/toast';
import { formatDate, formatNumber, formatRupees } from '../../lib/format';
import { HapticButton } from '../../components/HapticButton';

const card = 'rounded-card border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900';
const primaryBtn = 'inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-control bg-indigo-600 text-sm font-medium text-white transition-colors hover:bg-indigo-700';
const secondaryBtn = 'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-control border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700';
const field = 'w-full min-h-[44px] rounded-control border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white';

/** What the server sends about the people you referred: never a name or a purchase, only when they joined. */
interface ReferredPerson { id: string; joined_at: string }

/**
 * Wallet and referrals: kept apart from learning. One currency (rupees), one explanation of it, and nothing about the people you
 * referred beyond the day they joined.
 */
export function WalletComponent() {
  const { user } = useAcademy();
  const queryClient = useQueryClient();
  const [showRequest, setShowRequest] = useState(false);
  const [amount, setAmount] = useState('');
  const [payoutDetails, setPayoutDetails] = useState('');

  const { data: tree, isLoading } = useQuery({
    queryKey: ['academy', 'referrals', 'tree'],
    queryFn: () => academyAPI.referrals.tree() as Promise<{ data: { l1: ReferredPerson[]; l2: ReferredPerson[]; totalCreditsEarned: number; creditBalance: number; partnerStatus: string } }>,
    enabled: !!user,
  });
  const { data: history } = useQuery({
    queryKey: ['academy', 'referrals', 'redemptions'],
    queryFn: () => academyAPI.referrals.redemptionHistory() as Promise<{ redemptions: any[] }>,
    enabled: !!user,
  });

  const apply = useMutation({
    mutationFn: () => academyAPI.referrals.applyPartner(),
    onSuccess: () => { toast.success('Application submitted'); queryClient.invalidateQueries({ queryKey: ['academy', 'referrals', 'tree'] }); },
    onError: (err: any) => toast.error(err.message || 'Could not apply'),
  });
  const payout = useMutation({
    mutationFn: () => academyAPI.referrals.requestPayout(Math.round(parseFloat(amount || '0') * 100), payoutDetails),
    onSuccess: () => {
      toast.success('Payout requested', 'An admin will review it.');
      setShowRequest(false); setAmount(''); setPayoutDetails('');
      queryClient.invalidateQueries({ queryKey: ['academy', 'referrals', 'redemptions'] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  if (!user) return null;
  const d = tree?.data;
  const l1 = d?.l1 || [];
  const l2 = d?.l2 || [];
  const approved = d?.partnerStatus === 'approved';
  const link = `${window.location.origin}/signup?ref=${user.referralCode}`;
  const redemptions = history?.redemptions || [];

  return (
    <div className="min-h-screen pb-16 pt-24">
      <Helmet><title>Wallet and referrals | SpotCLM Academy</title></Helmet>
      <div className="page-frame max-w-3xl">
        <Link to="/dashboard" className="mb-4 inline-flex min-h-[44px] items-center gap-2 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Back to my learning</Link>
        <h1 className="text-2xl font-medium text-slate-900 dark:text-white">Wallet and referrals</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">This is separate from your courses. Nothing here changes your progress or your points.</p>

        {isLoading ? <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-slate-400" aria-label="Loading" /></div> : (
          <div className="mt-8 space-y-6">
            <section className={`${card} p-6`} aria-labelledby="wallet-h">
              <h2 id="wallet-h" className="text-sm font-medium text-slate-900 dark:text-white">Your wallet</h2>
              <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-sm text-slate-500">Balance</p>
                  <p className="tabular text-3xl font-medium text-slate-900 dark:text-white">{formatRupees(d?.creditBalance ?? user.creditBalance)}</p>
                  <p className="mt-1 text-xs text-slate-500">Earned in total: <span className="tabular">{formatRupees(d?.totalCreditsEarned)}</span></p>
                </div>
                <button onClick={() => setShowRequest(s => !s)} className={secondaryBtn} aria-expanded={showRequest}>Request payout</button>
              </div>
              <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Your wallet is held in rupees (₹). It grows when someone buys a course through your link. It is applied automatically as a discount on your next purchase in INR, or you can ask for a payout.
              </p>

              {showRequest && (
                <form className="mt-5 space-y-4 border-t border-slate-200 pt-5 dark:border-slate-800" onSubmit={e => { e.preventDefault(); payout.mutate(); }}>
                  <div>
                    <label htmlFor="payout-amount" className="mb-1.5 block text-sm font-medium text-slate-900 dark:text-white">Amount (₹)</label>
                    <input id="payout-amount" type="number" min={1} inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className={field} />
                  </div>
                  <div>
                    <label htmlFor="payout-details" className="mb-1.5 block text-sm font-medium text-slate-900 dark:text-white">UPI ID or bank details</label>
                    <input id="payout-details" value={payoutDetails} onChange={e => setPayoutDetails(e.target.value)} className={field} />
                    <p className="mt-1 text-xs text-slate-500">Only our admin team sees this.</p>
                  </div>
                  <button type="submit" disabled={payout.isPending || !amount || !payoutDetails.trim()} className={`${primaryBtn} disabled:opacity-50`}>{payout.isPending ? 'Submitting' : 'Submit request'}</button>
                </form>
              )}
              {redemptions.length > 0 && (
                <ul className="mt-5 space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
                  {redemptions.slice(0, 5).map((r: any) => (
                    <li key={r.id} className="grid grid-cols-3 text-sm">
                      <span className="text-slate-500">{formatDate(r.created_at)}</span>
                      <span className="tabular text-slate-900 dark:text-white">{formatRupees(r.amount)}</span>
                      <span className={`text-right capitalize ${r.status === 'paid' ? 'text-emerald-700 dark:text-emerald-400' : r.status === 'rejected' ? 'text-rose-700 dark:text-rose-400' : 'text-slate-600 dark:text-slate-400'}`}>{r.status}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className={`${card} p-6`} aria-labelledby="ref-h">
              <h2 id="ref-h" className="text-sm font-medium text-slate-900 dark:text-white">Refer a friend</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">You earn 15% of the price, as wallet credit, each time someone who joined through your link buys a course.</p>
              <div className="mt-4 flex items-center gap-2 rounded-control border border-slate-200 bg-slate-50 py-1 pl-3 pr-1 dark:border-slate-700 dark:bg-slate-950/40">
                <span className="truncate font-mono text-xs text-slate-700 dark:text-slate-300">{link}</span>
                <HapticButton aria-label="Copy referral link" className="shrink-0 rounded-control p-3 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white" onClick={() => { navigator.clipboard.writeText(link); toast.success('Referral link copied'); }}>
                  <Copy className="h-4 w-4" strokeWidth={1.5} />
                </HapticButton>
              </div>
              <dl className="mt-5 grid grid-cols-2 gap-4">
                <div className="rounded-control border border-slate-200 p-4 dark:border-slate-800"><dt className="text-sm text-slate-500">People who joined</dt><dd className="tabular mt-1 text-2xl font-medium text-slate-900 dark:text-white">{formatNumber(l1.length)}</dd></div>
                <div className="rounded-control border border-slate-200 p-4 dark:border-slate-800"><dt className="text-sm text-slate-500">Earned from referrals</dt><dd className="tabular mt-1 text-2xl font-medium text-slate-900 dark:text-white">{formatRupees(d?.totalCreditsEarned)}</dd></div>
              </dl>
              <p className="mt-3 text-xs text-slate-500">For their privacy we show only when each person joined, never their name or what they bought.</p>
              {l1.length > 0 ? (
                <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
                  {l1.map((p, i) => <li key={p.id} className="flex justify-between py-2.5 text-sm"><span className="text-slate-700 dark:text-slate-300">Joined with your link</span><span className="text-slate-500">{formatDate(p.joined_at)}</span></li>)}
                </ul>
              ) : <p className="mt-3 text-sm text-slate-500">No one has joined with your link yet.</p>}
            </section>

            <section className={`${card} p-6`} aria-labelledby="partner-h">
              <h2 id="partner-h" className="text-sm font-medium text-slate-900 dark:text-white">Partner programme</h2>
              {approved ? (
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">You are an approved partner. You also earn credit when people referred by your referrals buy a course. {l2.length > 0 ? `${formatNumber(l2.length)} people joined this way.` : 'No one has joined this way yet.'}</p>
              ) : (
                <>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">Partners earn a smaller credit when people referred by their referrals buy a course. To apply, bring at least 2 people with your link. {formatNumber(l1.length)} so far.</p>
                  {d?.partnerStatus === 'pending' ? (
                    <p className="mt-4 inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400"><Clock className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />Application pending</p>
                  ) : (
                    <button onClick={() => apply.mutate()} disabled={l1.length < 2 || apply.isPending} className={`${primaryBtn} mt-4 disabled:cursor-not-allowed disabled:opacity-40`}>{apply.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Apply for partner status'}</button>
                  )}
                </>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
