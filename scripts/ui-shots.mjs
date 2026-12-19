// Screenshots of the student pages against the fake API (scripts/ui-mock-api.mjs) and Vite on :3000.
//   node scripts/ui-shots.mjs docs/screens --widths 1280,1512,1920,2560 --themes light,dark --scale 0.5 [--pages dashboard,catalogue]
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const out = args[0] || 'docs/screens';
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const widths = opt('widths', '1280,1512,1920,2560').split(',').map(Number);
const themes = opt('themes', 'light,dark').split(',');
const scale = Number(opt('scale', '0.5'));
const only = opt('pages', '') ? opt('pages', '').split(',') : null;
const quality = Number(opt('quality', '55'));
const base = opt('base', 'http://127.0.0.1:3000');
const maxH = Number(opt('maxh', '2200'));

// auth: 'in' (signed in), 'out' (signed out), 'empty' (signed in, nothing enrolled)
export const PAGES = [
  { id: 'home', url: '/', auth: 'out' },
  { id: 'catalogue', url: '/courses', auth: 'out' },
  { id: 'catalogue-in', url: '/courses', auth: 'in' },
  { id: 'course', url: '/courses/c1', auth: 'out' },
  { id: 'dashboard', url: '/dashboard', auth: 'in' },
  { id: 'dashboard-empty', url: '/dashboard', auth: 'empty' },
  { id: 'certificates-tab', url: '/dashboard?tab=certificates', auth: 'in' },
  { id: 'my-learning', url: '/courses?tab=my-courses', auth: 'in' },
  { id: 'certifications', url: '/certifications', auth: 'out' },
  { id: 'wallet', url: '/wallet', auth: 'in' },
  { id: 'leaderboard', url: '/leaderboard', auth: 'in' },
  { id: 'peer-reviews', url: '/peer-reviews', auth: 'in' },
  { id: 'settings', url: '/settings', auth: 'in' },
  { id: 'help', url: '/help', auth: 'out' },
  { id: 'practice', url: '/practice', auth: 'in' },
  { id: 'practice-desk', url: '/practice/redline-nda-vendor', auth: 'in' },
  { id: 'practice-results', url: '/practice/redline-nda-vendor', auth: 'submitted' },
  { id: 'preview-lesson', url: '/preview/l1', auth: 'out' },
  { id: 'lesson-player', url: '/course-player/c1/lesson/l1', auth: 'in' },
  { id: 'quiz', url: '/quiz-player/q1', auth: 'in' },
  { id: 'checkout', url: '/checkout/c2', auth: 'in' },
  { id: 'review', url: '/courses/c4/review', auth: 'in' },
  { id: 'signin', url: '/login', auth: 'out' },
];

const exe = process.env.PW_CHROME || undefined;
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
for (const theme of themes) for (const w of widths) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w < 600 ? 844 : 900 }, deviceScaleFactor: scale, reducedMotion: 'reduce', isMobile: w < 600, hasTouch: w < 600 });
  await ctx.addInitScript(t => { try { localStorage.setItem('cn-theme', t); localStorage.setItem('spotclm_cookie_consent', 'declined'); } catch {} }, theme);
  for (const p of PAGES) {
    if (only && !only.includes(p.id)) continue;
    await ctx.clearCookies();
    const host = new URL(base).hostname;
    if (p.auth === 'out') await ctx.addCookies([{ name: 'mock_out', value: '1', domain: host, path: '/' }]);
    if (p.auth === 'submitted') await ctx.addCookies([{ name: 'mock_submitted', value: '1', domain: host, path: '/' }]);
    if (p.auth === 'empty') await ctx.addCookies([{ name: 'mock_empty', value: '1', domain: host, path: '/' }]);
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(String(e).slice(0, 160)));
    try {
      await page.goto(base + p.url, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(1800);
      await page.evaluate(() => document.querySelectorAll('[data-testid*=cookie], .cookie-banner').forEach(e => e.remove()));
      const file = path.join(out, `${p.id}-${w}-${theme}.jpg`);
      fs.mkdirSync(out, { recursive: true });
      const h = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.screenshot({ path: file, type: 'jpeg', quality, fullPage: true, clip: { x: 0, y: 0, width: w, height: Math.min(h, maxH) } });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      console.log(`${p.id} ${w} ${theme} h=${h}${over > 0 ? ` OVERFLOW+${over}` : ''}${errs.length ? ' ERR ' + errs.join(' | ') : ''}`);
    } catch (e) { console.log(`${p.id} ${w} ${theme} FAILED ${String(e).slice(0, 120)}`); }
    await page.close();
  }
  await ctx.close();
}
await browser.close();
