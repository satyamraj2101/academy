// Tabs through the dashboard at 1920px and reports the order of regions and whether the focused element shows a ring.
import { chromium } from '@playwright/test';
const exe = process.env.PW_CHROME;
const b = await chromium.launch(exe ? { executablePath: exe } : {});
for (const theme of ['light', 'dark']) {
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1000 } });
  await ctx.addInitScript(t => { localStorage.setItem('cn-theme', t); localStorage.setItem('spotclm_cookie_consent', 'declined'); }, theme);
  const p = await ctx.newPage();
  await p.goto('http://127.0.0.1:3000/dashboard', { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  const seq = [];
  for (let i = 0; i < 45; i++) {
    await p.keyboard.press('Tab');
    seq.push(await p.evaluate(() => {
      const e = document.activeElement; if (!e || e === document.body) return null;
      const region = e.closest('.learner-side') ? 'sidebar' : e.closest('.learner-rail-col') ? 'rail' : e.closest('.learner-main') ? 'content' : e.closest('header,nav') ? 'sitebar' : 'other';
      const cs = getComputedStyle(e);
      const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
      return `${region}|${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 28)}|${ring ? 'ring' : 'NO-RING'}`;
    }));
  }
  const regions = []; for (const s of seq) { const r = s && s.split('|')[0]; if (r && regions[regions.length - 1] !== r) regions.push(r); }
  console.log(theme, 'region order:', regions.join(' > '), '| elements without ring:', seq.filter(s => s && s.endsWith('NO-RING')).length);
  console.log(seq.filter(s => s && s.endsWith('NO-RING')).slice(0, 6));
  await ctx.close();
}
await b.close();
