// (Samples the middle 60% of the width: the content column, where text sits directly on the desk.)
// Measures the real backdrop: hides the page content, screenshots the empty desk, and reports the worst contrast of the muted text colours over it.
import { chromium } from '@playwright/test';
import { PNG } from 'pngjs';
const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const texts = { light: [['muted #4f5f77', '#4f5f77'], ['body #314158', '#314158']], dark: [['muted #A3B1C6', '#A3B1C6'], ['subtle #8D9CB4', '#8D9CB4']] };
const exe = process.env.PW_CHROME;
const b = await chromium.launch(exe ? { executablePath: exe } : {});
for (const theme of ['light', 'dark']) for (const w of [390, 1280, 1920, 2560]) {
  const ctx = await b.newContext({ viewport: { width: w, height: 900 } });
  await ctx.addInitScript(t => { localStorage.setItem('cn-theme', t); localStorage.setItem('spotclm_cookie_consent', 'declined'); }, theme);
  const p = await ctx.newPage();
  await p.goto('http://127.0.0.1:3000/dashboard', { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  await p.addStyleTag({ content: '#root{visibility:hidden!important}' });
  const png = PNG.sync.read(await p.screenshot({ fullPage: true }));
  let lo = null, hi = null;
  for (let y = 0; y < png.height; y += 7) for (let x = Math.floor(png.width * 0.2); x < png.width * 0.8; x += 7) {
    const i = (y * png.width + x) * 4, c = [png.data[i], png.data[i + 1], png.data[i + 2]], L = lum(c);
    if (!lo || L < lo.L) lo = { L, c }; if (!hi || L > hi.L) hi = { L, c };
  }
  for (const [name, col] of texts[theme]) {
    const worst = theme === 'light' ? lo : hi;
    console.log(theme, w, name, 'worst backdrop rgb(' + worst.c + ') ratio', cr(hex(col), worst.c).toFixed(2));
  }
  await ctx.close();
}
await b.close();
