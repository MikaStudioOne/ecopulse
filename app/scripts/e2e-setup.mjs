import { chromium } from 'playwright-core';
import fs from 'node:fs';

const exe = process.env.CHROME_PATH || `${process.env.HOME || ''}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome`;
const out = process.env.OUT || '/tmp/e2e';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'fr-FR' });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/01-setup-car.png`, fullPage: false });
// étape voiture -> lieux
await page.getByRole('button', { name: 'Continuer' }).click();
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/02-setup-places.png`, fullPage: false });
// lieux -> habitudes (OSRM)
await page.getByRole('button', { name: 'Continuer' }).click();
await page.waitForTimeout(3500);
await page.screenshot({ path: `${out}/03-setup-habits.png`, fullPage: false });
// habitudes -> permissions
await page.getByRole('button', { name: 'Continuer' }).click();
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/04-setup-ready.png`, fullPage: false });
await page.getByRole('button', { name: /Terminer/ }).click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/05-trips.png`, fullPage: true });
console.log('URL', page.url());
console.log('errors', errors.length ? errors : 'none');
console.log('body start', (await page.locator('body').innerText()).slice(0, 300).replace(/\n/g, ' | '));
await browser.close();
