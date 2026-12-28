import { chromium } from 'playwright-core';
import fs from 'node:fs';

const exe = process.env.CHROME_PATH || `${process.env.HOME || ''}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome`;
const out = process.env.OUT || '/tmp/e2e-full';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-webgl'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
const page = await ctx.newPage();
const errors = [];
const failed = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('requestfailed', (r) => failed.push(r.url().slice(0, 110) + ' :: ' + (r.failure()?.errorText ?? '')));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(600);
await page.screenshot({ path: `${out}/01-setup-car.png` });
await page.getByRole('button', { name: 'Continuer' }).click();
await page.waitForTimeout(250);
await page.getByRole('button', { name: 'Continuer' }).click();
await page.waitForTimeout(3200);
await page.screenshot({ path: `${out}/02-setup-habits.png` });
await page.getByRole('button', { name: 'Continuer' }).click();
await page.waitForTimeout(250);
await page.getByRole('button', { name: /Terminer/ }).click();
await page.waitForTimeout(900);
await page.screenshot({ path: `${out}/03-trips.png`, fullPage: true });
const tripsText = await page.locator('main').innerText();
console.log('TRIPS_HAS_BASE', /Base du jour/.test(tripsText), 'CO2_DAY', (tripsText.match(/CO₂ SUR LA PÉRIODE\s+([\d,]+)/) || [])[1]);

// Simulateur web : dimanche -> alerte
await page.getByRole('button', { name: 'Ouvrir', exact: true }).click();
await page.getByRole('button', { name: 'Simuler le départ' }).click();
await page.waitForTimeout(400);
const simText = await page.locator('main').innerText();
console.log('SIM_ALERT', /Alerte déclenchée|Alerte :/.test(simText));
await page.screenshot({ path: `${out}/04-trips-sim.png`, fullPage: true });

// Carte
await page.getByRole('navigation').getByRole('button', { name: 'Carte' }).click();
await page.waitForTimeout(4500);
await page.screenshot({ path: `${out}/05-map.png`, fullPage: true });
const mapText = await page.locator('main').innerText();
console.log('MAP_ROUTE', /18[,.]0 km/.test(mapText), 'MAP_STATION', /Gain net|Aucune station rentable/.test(mapText));
console.log('MAP_STATION_LINE', (mapText.match(/(Gain net[^\n]*|Aucune station rentable[^\n]*)/) || [])[0]);

// Monde
await page.getByRole('navigation').getByRole('button', { name: 'Le monde' }).click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/06-world.png`, fullPage: true });
const worldText = await page.locator('main').innerText();
console.log('WORLD_PRED', /Prévision 2030/.test(worldText), /4[,.]15 t/.test(worldText) || /3[,.]72 t/.test(worldText));
console.log('WORLD_SENTENCE', (worldText.match(/En 2025[^\n]*/) || [])[0]?.slice(0, 180));

// Vivant
await page.getByRole('navigation').getByRole('button', { name: 'Le vivant' }).click();
await page.waitForTimeout(5000);
await page.screenshot({ path: `${out}/07-nature.png`, fullPage: true });
const natureText = await page.locator('main').innerText();
console.log('NATURE', /espèces affichées/.test(natureText), /Risque du pays/.test(natureText));

// Actus
await page.getByRole('navigation').getByRole('button', { name: 'Actus' }).click();
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/08-news.png`, fullPage: true });
const newsText = await page.locator('main').innerText();
console.log('NEWS', /Articles/.test(newsText), /Sources|Source/.test(newsText));

// Réglages
await page.getByRole('button', { name: /Ouvrir les réglages/ }).click();
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/09-settings.png`, fullPage: true });
const setText = await page.locator('main').innerText();
console.log('SETTINGS', /Données, sources/.test(setText), /wow/.test(setText));

// Anglais
await page.getByRole('button', { name: 'English' }).click();
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/10-settings-en.png`, fullPage: true });
const enText = await page.locator('main').innerText();
console.log('EN_TEXT', /Settings/.test(enText), /Data, sources/.test(enText));
await page.getByRole('button', { name: 'Français' }).click();
await page.waitForTimeout(200);

console.log('ERRORS', JSON.stringify(errors, null, 1));
console.log('FAILED_COUNT', failed.length);
console.log('FAILED', JSON.stringify(failed.slice(0, 8), null, 1));
await browser.close();
