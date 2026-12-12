import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');
const modulePath = process.env.ETOPUP_PLAYWRIGHT_MODULE;
assert.ok(modulePath, 'Indiquer le module Playwright local avec ETOPUP_PLAYWRIGHT_MODULE');
const { chromium } = await import(pathToFileURL(resolve(modulePath)).href);

const child = spawn(process.execPath, [
  '--require', './scripts/orders-lot1/loopback-only.cjs', '--import', 'tsx', './scripts/orders-lot1/develop-orders.ts', '--receipt-demo',
], { stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
let browser;
try {
  await new Promise((resolve, reject) => {
    const deadline = setTimeout(() => reject(new Error('Délai du serveur dépassé\n' + output)), 90_000);
    const receive = buffer => {
      output += buffer.toString();
      if (output.includes('/admin#orders')) { clearTimeout(deadline); resolve(); }
    };
    child.stdout.on('data', receive);
    child.stderr.on('data', receive);
    child.once('exit', code => { clearTimeout(deadline); reject(new Error('Serveur arrêté ' + code + '\n' + output)); });
  });
  browser = await chromium.launch({
    executablePath: process.env.ETOPUP_CHROME_PATH,
    args: ['--disable-background-networking', '--no-proxy-server'],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.route(/^https?:/, route => {
    const url = new URL(route.request().url());
    return url.hostname === '127.0.0.1' && ['4178', '9099', '8080'].includes(url.port)
      ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:4178/admin#orders');
  await page.getByRole('button', { name: 'Ouvrir la session locale' }).click({ timeout: 45_000 });
  await page.getByRole('heading', { name: 'Liste des commandes' }).waitFor({ timeout: 45_000 });
  assert.equal(await page.locator('.orders-row').count(), 25);
  const receiptRow=page.getByRole('button',{name:'DEMO-02',exact:true});
  await receiptRow.click();
  await page.getByText('Suivi vérifié en simulation').waitFor();
  await page.getByText('Simulation · Reçu non fiscal').waitFor();
  assert.equal(await page.locator('.orders-detail time').count(),6);
  assert.match(await page.locator('.orders-detail code').innerText(),/^[a-f0-9]{64}$/);
  await page.keyboard.press('Escape');
  await receiptRow.waitFor();
  console.log('PASS Auth + Firestore + Express + Chrome, DEMO-02, paiement, suivi et reçu privé');
  await page.getByRole('button', { name: 'Suivant', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.orders-row').length === 5);
  await page.getByLabel('Du (UTC)', { exact: true }).fill('2026-12-01');
  await page.getByLabel('Au (UTC)', { exact: true }).fill('2026-12-01');
  await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.orders-row').length === 10);
  await page.getByRole('checkbox', { name: 'Dates inconnues' }).check();
  await page.waitForFunction(() => document.querySelectorAll('.orders-row').length === 6);
  const rowButton = page.locator('.orders-reference').first();
  const reference = await rowButton.textContent();
  await rowButton.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Résumé · ' + reference }).waitFor();
  assert.equal(await page.locator('.orders-detail section').count(), 5);
  assert.equal(await page.getByText('Coût masqué', { exact: true }).count(), 1);
  await page.getByRole('button', { name: 'Retour aux commandes' }).click();
  await page.getByRole('button', { name: reference, exact: true }).waitFor();
  await page.waitForFunction(text => document.activeElement?.textContent === text, reference);
  await page.getByRole('button', { name: 'Basculer le thème' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.locator('.admin-center').getAttribute('data-theme'), 'dark');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByRole('button', { name: 'Afficher ou replier le menu' }).click();
  await page.getByRole('link', { name: 'Catalogue', exact: true }).click();
  await page.getByRole('heading', { name: 'Catalogue commercial' }).waitFor();
  await page.getByRole('button', { name: 'Nouvelle catégorie', exact: true }).click();
  await page.getByLabel('Identifiant du référentiel').fill('chrome-child');
  await page.getByLabel('Nom du référentiel').fill('Sous-catégorie Chrome');
  await page.getByLabel('Catégorie parente').selectOption('games');
  await page.getByRole('button', { name: 'Enregistrer le référentiel' }).click();
  await page.getByRole('button', { name: 'Sous-catégorie Chrome' }).waitFor();
  await page.getByRole('button', { name: 'Nouveau produit' }).click();
  await page.getByLabel('Identifiant').fill('draft-chrome');
  await page.getByLabel('Nom du produit').fill('Produit Chrome');
  await page.getByRole('form', { name: 'Brouillon de produit' }).getByLabel('Catégorie').selectOption('chrome-child');
  await page.getByLabel('Marque').selectOption('demo-brand');
  await page.getByLabel('SKU', { exact: true }).fill('CHROME-A');
  await page.getByLabel('Libellé').fill('Variante A');
  await page.getByRole('group', { name: 'Offre 1' }).getByLabel('Prix', { exact: true }).fill('15.00');
  await page.getByRole('button', { name: 'Ajouter une offre' }).click();
  const offerTwo = page.getByRole('group', { name: 'Offre 2', exact: true });
  await offerTwo.getByRole('combobox', { name: /^Marché/ }).selectOption('demo-market-two');
  await offerTwo.getByLabel('Prix', { exact: true }).fill('1800.00');
  assert.equal(await offerTwo.getByRole('combobox', { name: /^Devise/ }).inputValue(), 'HTG');
  await page.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
  await page.getByText('Brouillon enregistré.').waitFor();
  await page.getByRole('button', { name: 'Produit Chrome' }).waitFor();
  await page.getByRole('button', { name: 'Produit Chrome' }).click();
  assert.equal(await page.getByRole('group', { name: 'Offre 2' }).getByLabel('Prix').inputValue(), '1800.00');
  await page.getByRole('form', { name: 'Brouillon de produit' }).getByRole('button', { name: 'Annuler' }).click();
  const link = page.getByRole('group', { name: 'Lier une référence fournisseur' });
  await link.getByRole('combobox', { name: /^SKU commercial/ }).selectOption('CHROME-A');
  await link.getByRole('combobox', { name: /^Fournisseur/ }).selectOption('fixture-a');
  await link.getByLabel('Référence fournisseur').fill('CHROME-FOURN-A');
  await link.getByRole('button', { name: 'Enregistrer l’association' }).click();
  await page.getByText(/CHROME-A · Fournisseur A .* · CHROME-FOURN-A/).waitFor();
  await page.getByRole('button', { name: /^Publier la révision/ }).click();
  await page.getByText('Version locale publiée.').waitFor();
  await page.getByText(/^Consulter la révision publiée/).click();
  await page.getByText(/Variante A · .*1800.00 HTG/).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByRole('button', { name: 'Afficher ou replier le menu' }).click();
  await page.getByRole('link', { name: 'Clients', exact: true }).click();
  await page.getByRole('button', { name: 'Suivant' }).click();
  await page.getByRole('button', { name: 'Profil démo 24' }).waitFor();
  await page.getByRole('button', { name: 'Précédent' }).click();
  await page.getByRole('button', { name: 'Compte Alpha' }).click();
  await page.getByRole('heading', { name: 'Historique des commandes' }).waitFor();
  await page.getByText(/^DEMO-24 ·/).waitFor();
  assert.equal(await page.getByText(/^DEMO-02 ·/).count(), 0);
  const history = page.getByRole('navigation', { name: 'Pagination de l’historique' });
  await history.getByRole('button', { name: 'Suivant' }).click();
  await history.getByText('Page 2').waitFor();
  assert.equal(await page.getByText(/^DEMO-02 ·/).count(), 0);
  await history.getByRole('button', { name: 'Précédent' }).click();
  await page.getByText(/^DEMO-24 ·/).waitFor();
  await page.getByRole('combobox', { name: /^Langue du client/ }).selectOption('es');
  await page.getByRole('button', { name: 'Enregistrer les préférences' }).click();
  await page.getByText('Préférences enregistrées.').waitFor();
  await page.getByRole('button', { name: 'Ouvrir le dossier' }).click();
  await page.getByRole('button', { name: 'Clore le dossier' }).click();
  await page.getByText(/Compte · Clos/).waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement?.textContent === 'Compte Alpha');
  assert.deepEqual(errors, []);
  console.log('Chrome : période Commandes, association fournisseur, publication locale et pagination, préférences et assistance Clients validées.');
} catch (error) {
  console.error(output);
  throw error;
} finally {
  await browser?.close();
  child.kill();
}
