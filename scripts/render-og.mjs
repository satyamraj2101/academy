// Renders scripts/og/academy-card.html to public/og-image.png (1200x630), the image social sites show for an Academy link.
import { chromium } from 'playwright';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const src = pathToFileURL(path.resolve('scripts/og/academy-card.html')).href;
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.goto(src, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: 'public/og-image.png', type: 'png' });
await browser.close();
console.log('Wrote public/og-image.png');
