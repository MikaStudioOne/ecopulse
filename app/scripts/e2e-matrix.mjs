import { chromium } from 'playwright-core';
import fs from 'node:fs';
const exe = process.env.CHROME_PATH || `${process.env.HOME || ''}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome`;
const out = process.env.OUT || '/tmp/e2e-matrix';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-webgl'] });
const errors = [];
async function setupPage(viewport, locale, lang) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, locale, timezoneId: 'Europe/Paris' });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${lang} ${viewport.width}: ${m.text().slice(0, 140)}`); });
  page.on('pageerror', (e) => errors.push(`${lang} ${viewport.width}: ${e.message}`));
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
  if (lang === 'en') {
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await page.waitForTimeout(150);
  }
  await page.getByRole('button', { name: lang === 'en' ? 'Continue' : 'Continuer' }).click();
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: lang === 'en' ? 'Continue' : 'Continuer' }).click();
  await page.waitForTimeout(2800);
  await page.getByRole('button', { name: lang === 'en' ? 'Continue' : 'Continuer' }).click();
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: lang === 'en' ? /Finish setup/ : /Terminer/ }).click();
  await page.waitForTimeout(800);
  return { ctx, page };
}
for (const [w, h, label] of [[320, 568, 'small'], [430, 932, 'large']]) {
  for (const lang of ['fr', 'en']) {
    const { ctx, page } = await setupPage({ width: w, height: h }, lang === 'en' ? 'en-GB' : 'fr-FR', lang);
    const tabs = lang === 'en'
      ? [['My trips', 'trips'], ['Map', 'map'], ['World', 'world'], ['Nature', 'nature'], ['News', 'news']]
      : [['Mes trajets', 'trips'], ['Carte', 'map'], ['Le monde', 'world'], ['Le vivant', 'nature'], ['Actus', 'news']];
    for (const [name, id] of tabs) {
      if (id !== 'trips') {
        await page.getByRole('navigation').getByRole('button', { name }).click();
        await page.waitForTimeout(id === 'map' || id === 'nature' ? 3800 : 700);
      }
      await page.screenshot({ path: `${out}/${label}-${lang}-${id}.png`, fullPage: true });
    }
    await page.getByRole('button', { name: lang === 'en' ? /Open settings/ : /Ouvrir les réglages/ }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/${label}-${lang}-settings.png`, fullPage: true });
    await page.getByRole('button', { name: lang === 'en' ? 'Dark' : 'Sombre' }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/${label}-${lang}-settings-dark.png`, fullPage: true });
    await page.getByRole('navigation').getByRole('button', { name: tabs[0][0] }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/${label}-${lang}-trips-dark.png`, fullPage: true });
    await ctx.close();
  }
}
console.log('done; errors:', errors.length ? errors : 'none');
await browser.close();
