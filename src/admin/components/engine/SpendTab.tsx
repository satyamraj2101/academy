import { CARD } from '../discovery/ui';
import { DataTable, type Column } from './DataTable';
import { FailuresPanel } from './FailuresPanel';
import type { Engine } from './engineApi';

const BUDGET_TEXT = { none: 'No monthly budget is set', ok: 'Within the budget', warn: 'Nearly used', over: 'Reached: new videos are refused' } as const;

/** Spend and settings: what this month cost, the spending switch, what the website itself holds, and the rules the team keeps. */
export function SpendTab({ e }: { e: Engine }) {
  const s = e.spend, b = s.budget;
  const rows: { k: string; v: string; note: string }[] = [
    { k: `Videos made, ${s.month}`, v: String(s.videosRendered), note: `at about $${s.perVideoUsd} each` },
    { k: 'Estimated Modal spend', v: `$${s.estimatedUsd.toFixed(2)}`, note: s.note || 'The number of videos times the measured cost of one. The real balance is on the Modal dashboard.' },
    { k: 'Monthly budget', v: b?.monthlyUsd ? `$${b.monthlyUsd}` : 'none', note: b ? `${BUDGET_TEXT[b.state]}${b.pct != null ? `, ${b.pct}% used` : ''}${b.leftUsd != null ? `, $${b.leftUsd.toFixed(2)} left` : ''}` : 'MODAL_BUDGET_USD is not set' },
    { k: 'Scripts written this month', v: String(s.scriptsWritten), note: 'on free accounts' },
  ];
  const cols: Column<typeof rows[number]>[] = [
    { id: 'k', header: 'Measure', render: r => <span className="text-slate-900">{r.k}</span> },
    { id: 'v', header: 'Value', align: 'right', render: r => <span className="font-medium text-slate-900">{r.v}</span> },
    { id: 'n', header: 'Note', render: r => <span className="text-xs text-slate-600">{r.note}</span> },
  ];
  const site = [
    { k: 'Gemini keys on the website', v: String(e.pages.geminiKeys) },
    { k: 'Cloudflare Workers AI', v: e.pages.workersAi ? 'Connected' : 'Not connected' },
    { k: 'Modal workspaces woken for each job', v: String(e.pages.workers) },
  ];
  const siteCols: Column<typeof site[number]>[] = [{ id: 'k', header: 'The website itself', render: r => r.k }, { id: 'v', header: 'Now', align: 'right', render: r => <span className="tabular-nums">{r.v}</span> }];

  return (
    <div className="space-y-5">
      <FailuresPanel show="spending" />

      <section className={`${CARD} space-y-3`} aria-labelledby="eng-spend">
        <h2 id="eng-spend" className="text-base font-medium text-slate-900">This month</h2>
        <DataTable caption="Spend this month" columns={cols} rows={rows} rowKey={r => r.k} />
      </section>

      <section className={`${CARD} space-y-3`} aria-labelledby="eng-web">
        <h2 id="eng-web" className="text-base font-medium text-slate-900">Settings the website holds</h2>
        <DataTable caption="The website itself" columns={siteCols} rows={site} rowKey={r => r.k} />
        <p className="text-xs text-slate-500">The discovery agent and the course questions use the website's own keys. Lesson scripts and videos use the worker's.</p>
      </section>

      <section className={`${CARD} space-y-2`} aria-labelledby="eng-rules">
        <h2 id="eng-rules" className="text-base font-medium text-slate-900">Rules to keep</h2>
        <ul className="list-disc pl-5 text-xs leading-relaxed text-slate-600 space-y-1">
          <li>Several Groq accounts are connected on the team's confirmation from Groq. Keep Groq's written reply where the team can find it. Each account has its own limits and its own count.</li>
          <li>Google may use free-tier Gemini content to improve its products, and people may read it. Use paid or Cloudflare accounts if the content must stay private.</li>
          <li>Modal's terms point to a "No-Fee Use Limitations" document that has not been read. Read it before opening more workspaces for the free credit.</li>
          <li>NVIDIA's trial is for evaluation only and is never used for real lessons.</li>
          <li>A key entered here is stored encrypted, tried with the provider first, and never shown again. Only a superadmin can add, replace or remove one. Never send a key by chat or email.</li>
        </ul>
      </section>
    </div>
  );
}
