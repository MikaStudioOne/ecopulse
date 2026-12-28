import { chromium } from 'playwright-core';
import fs from 'node:fs';
const exe = process.env.CHROME_PATH || `${process.env.HOME || ''}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome`;
const out = process.env.OUT || '/tmp/e2e-interactions';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-webgl'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(400);
// Setup rapide
await page.getByRole('button', { name: 'Continuer' }).click();
await page.getByRole('button', { name: 'Continuer' }).click();
await page.waitForTimeout(2600);
await page.getByRole('button', { name: 'Continuer' }).click();
await page.waitForTimeout(200);
await page.getByRole('button', { name: /Terminer/ }).click();
await page.waitForTimeout(700);
const before = await page.locator('main').innerText();
const co2Before = (before.match(/CO₂ SUR LA PÉRIODE\s+([\d,]+)/) || [])[1];
// Ajouter un trajet manuel voiture aller-retour 10 km
await page.getByRole('button', { name: /Ajouter/ }).click();
await page.getByLabel('Distance (km, un aller)').fill('10');
await page.getByRole('button', { name: 'Enregistrer le trajet' }).click();
await page.waitForTimeout(300);
const afterAdd = await page.locator('main').innerText();
console.log('ADD_TRIP', /Trajet ajouté/.test(afterAdd), /20,0 km/.test(afterAdd), 'beforeCo2', co2Before);
// Simuler un départ dimanche voiture -> alerte
await page.getByRole('button', { name: 'Ouvrir', exact: true }).click();
await page.getByRole('button', { name: 'Simuler le départ' }).click();
await page.waitForTimeout(300);
const sim = await page.locator('main').innerText();
console.log('SIM_ALERT', /Alerte déclenchée/.test(sim), /Alerte :/.test(sim));
await page.screenshot({ path: `${out}/sim.png`, fullPage: true });
// J'essaie un conseil
await page.getByRole('button', { name: 'J’essaie' }).first().click();
await page.waitForTimeout(200);
const tip = await page.locator('main').innerText();
console.log('TIP_TRIED', /conseils inclus/.test(tip));
// Carte : recalculer l'itinéraire
await page.getByRole('navigation').getByRole('button', { name: 'Carte' }).click();
await page.waitForTimeout(3500);
await page.getByRole('button', { name: /Recalculer l’itinéraire/ }).click();
await page.waitForTimeout(2500);
// Monde : changer de pays
await page.getByRole('navigation').getByRole('button', { name: 'Le monde' }).click();
await page.waitForTimeout(500);
await page.locator('select').first().selectOption('United States');
await page.waitForTimeout(500);
const us = await page.locator('main').innerText();
console.log('US_WORLD', /États-Unis/.test(us), /notre modèle prévoyait|modèle prévoyait/.test(us));
await page.screenshot({ path: `${out}/world-us.png`, fullPage: true });
// Actus : décocher un sujet
await page.getByRole('navigation').getByRole('button', { name: 'Actus' }).click();
await page.waitForTimeout(300);
const beforeNews = (await page.locator('main').innerText()).match(/Articles\s+(\d+)/)?.[1];
await page.getByRole('button', { name: 'Nature', exact: true }).click();
await page.waitForTimeout(200);
const afterNews = (await page.locator('main').innerText()).match(/Articles\s+(\d+)/)?.[1];
console.log('NEWS_FILTER', beforeNews, '->', afterNews);
// Réglages : enregistrer
await page.getByRole('button', { name: /Ouvrir les réglages/ }).click();
await page.waitForTimeout(300);
await page.getByLabel('Budget carburant mensuel (€)').fill('75');
await page.getByLabel('Prix du litre (€)').fill('1.99');
await page.getByRole('button', { name: 'Enregistrer les réglages' }).click();
await page.waitForTimeout(250);
const saved = await page.locator('main').innerText();
console.log('SETTINGS_SAVED', /Enregistré/.test(saved));
// Vérifier état localStorage
const st = await page.evaluate(() => JSON.parse(localStorage.getItem('ecopulse_state_v1')));
console.log('STATE', 'trips', st.trips.length, 'tips', st.profile.triedTips.join(','), 'fuelPrice', st.profile.fuelPrice, 'budget', st.profile.monthlyBudget);
console.log('ERRORS', errors.length ? errors : 'none');
await browser.close();
