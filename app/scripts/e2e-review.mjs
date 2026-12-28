import { chromium } from 'playwright-core';
import fs from 'node:fs';
const exe = process.env.CHROME_PATH || `${process.env.HOME || ''}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome`;
const out = process.env.OUT || '/tmp/e2e-review';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-webgl'] });
const errors = [];
const issues = [];
async function audit(page, tag) {
  const res = await page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
    const clipped = [];
    for (const el of document.querySelectorAll('main *, .topbar *, nav *')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if ((cs.overflowX === 'hidden' || cs.overflow === 'hidden') && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) {
        clipped.push((el.className || el.tagName).toString().slice(0, 40) + ':' + el.scrollWidth + '>' + el.clientWidth);
      }
    }
    const small = [];
    for (const el of document.querySelectorAll('button, a.btn, input, select')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.height < 38 || r.width < 38) small.push((el.innerText || el.getAttribute('aria-label') || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 30) + ` ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return { overflow, clipped: [...new Set(clipped)].slice(0, 8), small: [...new Set(small)].slice(0, 10), text: document.body.innerText };
  });
  if (res.overflow) issues.push(`${tag}: overflow horizontal`);
  if (res.clipped.length) issues.push(`${tag}: clipped ${res.clipped.join(', ')}`);
  if (res.small.length) issues.push(`${tag}: small targets ${res.small.join(' | ')}`);
  return res;
}
const FRENCH_LEAKS_EN = [/Mes trajets/g, /Réglages/g, /Aujourd’hui/g, /Enregistrer/g, /Supprimer/g, /Trajet ajouté/g, /Conseil/g, /Semaine/g, /Mois/g, /Année/g, /Paramètres/g];
for (const [w, h, label] of [[320, 568, 'small'], [430, 932, 'large']]) {
  for (const lang of ['fr', 'en']) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, locale: lang === 'en' ? 'en-GB' : 'fr-FR', timezoneId: 'Europe/Paris' });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${label}-${lang}: ${m.text().slice(0, 120)}`); });
    page.on('pageerror', (e) => errors.push(`${label}-${lang}: ${e.message}`));
    await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(450);
    if (lang === 'en') { await page.getByRole('button', { name: 'EN', exact: true }).click(); await page.waitForTimeout(200); }
    await page.screenshot({ path: `${out}/${label}-${lang}-light-setup.png`, fullPage: true });
    await page.getByRole('button', { name: lang === 'en' ? 'Continue' : 'Continuer' }).click(); await page.waitForTimeout(200);
    await page.screenshot({ path: `${out}/${label}-${lang}-light-setup-places.png`, fullPage: false });
    await page.getByRole('button', { name: lang === 'en' ? 'Continue' : 'Continuer' }).click(); await page.waitForTimeout(2600);
    await page.getByRole('button', { name: lang === 'en' ? 'Continue' : 'Continuer' }).click(); await page.waitForTimeout(200);
    await page.getByRole('button', { name: lang === 'en' ? /Finish setup/ : /Terminer/ }).click(); await page.waitForTimeout(700);
    const tabs = lang === 'en'
      ? [['My trips', 'trips'], ['Map', 'map'], ['World', 'world'], ['Nature', 'nature'], ['News', 'news']]
      : [['Mes trajets', 'trips'], ['Carte', 'map'], ['Le monde', 'world'], ['Le vivant', 'nature'], ['Actus', 'news']];
    for (const theme of ['light', 'dark']) {
      // Réglages -> thème
      await page.getByRole('button', { name: lang === 'en' ? /Open settings/ : /Ouvrir les réglages/ }).click(); await page.waitForTimeout(400);
      await page.getByRole('button', { name: lang === 'en' ? (theme === 'light' ? 'Light' : 'Dark') : (theme === 'light' ? 'Clair' : 'Sombre'), exact: true }).click(); await page.waitForTimeout(300);
      const sres = await audit(page, `${label}-${lang}-${theme}-settings`);
      await page.screenshot({ path: `${out}/${label}-${lang}-${theme}-settings.png`, fullPage: true });
      if (lang === 'en') {
        for (const re of FRENCH_LEAKS_EN) {
          // ignore intentional language button and quotes
          const matches = sres.text.match(re) || [];
          if (matches.length && !['Réglages'].includes(re.source)) issues.push(`${label}-${lang}-${theme}-settings: French leak ${re.source} x${matches.length}`);
        }
      }
      for (const [name, id] of tabs) {
        await page.getByRole('navigation').getByRole('button', { name }).click();
        await page.waitForTimeout(id === 'map' || id === 'nature' ? 3000 : 500);
        const res = await audit(page, `${label}-${lang}-${theme}-${id}`);
        await page.screenshot({ path: `${out}/${label}-${lang}-${theme}-${id}.png`, fullPage: true });
        if (lang === 'en') {
          for (const re of FRENCH_LEAKS_EN) {
            const matches = res.text.match(re) || [];
            if (matches.length) issues.push(`${label}-${lang}-${theme}-${id}: French leak ${re.source} x${matches.length}`);
          }
        }
      }
    }
    await ctx.close();
  }
}
console.log('ERRORS:', errors.length ? errors : 'none');
console.log('ISSUES:', issues.length);
for (const i of issues) console.log(' -', i);
await browser.close();
