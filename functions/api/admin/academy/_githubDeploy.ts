// Starting the deploy workflow from the AI Engine page. The site holds one GitHub token (entered once on the page, stored encrypted like the other tokens) that may run
// workflows in this one repository; saving a workspace's Modal token or pressing "Deploy now" asks GitHub to run the deploy workflow, which reads the workspaces
// from the site. No function here logs or returns the token. The fetch is injected so the rules are unit-tested.
export const DEPLOY_REPO_DEFAULT = 'satyamraj2101/academy';
export const DEPLOY_WORKFLOW = 'deploy-modal.yml';
export const BILLING_WORKFLOW = 'modal-billing.yml';

const headers = (token: string) => ({ Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'spotclm-academy-engine' });
const repoOf = (env: Record<string, unknown>) => { const r = typeof env.GITHUB_DEPLOY_REPO === 'string' ? env.GITHUB_DEPLOY_REPO.trim() : ''; return /^[\w.-]+\/[\w.-]+$/.test(r) ? r : DEPLOY_REPO_DEFAULT; };
export { repoOf as deployRepo };

/** What a pasted GitHub token should look like, without repeating it. */
export function checkGithubToken(raw: unknown): { ok: true; token: string } | { ok: false; error: string } {
  const t = typeof raw === 'string' ? raw.replace(/\s+/g, '') : '';
  if (!t) return { ok: false, error: 'The GitHub token is empty.' };
  if (!/^(github_pat_|ghp_|gho_|ghs_)[A-Za-z0-9_]{20,}$/.test(t)) return { ok: false, error: 'That does not look like a GitHub token. A fine-grained token starts with github_pat_.' };
  return { ok: true, token: t };
}

export interface RunInfo { status: string; conclusion: string | null; at: string; url: string; event: string }

/** Whether the token can see the workflow (a read), in plain words. */
export async function testGithubToken(token: string, repo: string, f: typeof fetch = fetch): Promise<{ ok: boolean; message: string }> {
  try {
    const r = await f(`https://api.github.com/repos/${repo}/actions/workflows/${DEPLOY_WORKFLOW}`, { headers: headers(token), signal: AbortSignal.timeout(15_000) });
    if (r.ok) return { ok: true, message: 'GitHub accepted the token and found the deploy workflow.' };
    if (r.status === 401) return { ok: false, message: 'GitHub refused the token (expired or wrong).' };
    if (r.status === 404) return { ok: false, message: `GitHub cannot see ${repo} or its deploy workflow with this token. Give the token access to that repository only, with Actions set to Read and write, and check the workflow is on main.` };
    return { ok: false, message: `GitHub answered ${r.status}.` };
  } catch { return { ok: false, message: 'GitHub could not be reached.' }; }
}

/** Asks GitHub to run the deploy workflow on main. */
export async function dispatchDeploy(token: string, repo: string, f: typeof fetch = fetch, workflow: string = DEPLOY_WORKFLOW): Promise<{ ok: boolean; message: string }> {
  try {
    const r = await f(`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`, { method: 'POST', headers: { ...headers(token), 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: 'main' }), signal: AbortSignal.timeout(20_000) });
    if (r.status === 204) return { ok: true, message: workflow === DEPLOY_WORKFLOW ? 'The deploy was started.' : 'The spend read was started.' };
    if (r.status === 401) return { ok: false, message: 'GitHub refused the stored token. Store a new one.' };
    if (r.status === 403 || r.status === 404) return { ok: false, message: 'GitHub would not let the token run the deploy. The token needs Actions: Read and write on this repository.' };
    return { ok: false, message: `GitHub answered ${r.status}.` };
  } catch { return { ok: false, message: 'GitHub could not be reached.' }; }
}

/** The newest run of the deploy workflow, for the status line. */
export async function latestDeployRun(token: string, repo: string, f: typeof fetch = fetch, workflow: string = DEPLOY_WORKFLOW): Promise<RunInfo | null> {
  try {
    const r = await f(`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/runs?per_page=1`, { headers: headers(token), signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return null;
    const j = await r.json() as any; const run = j?.workflow_runs?.[0];
    return run ? { status: String(run.status), conclusion: run.conclusion ? String(run.conclusion) : null, at: String(run.created_at), url: String(run.html_url), event: String(run.event) } : null;
  } catch { return null; }
}
