// Second pass: dialogs, drawers, context menus and print previews that only
// appear after a click. Reuses the logged-in Chrome profile from shoot.js.
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');

const BASE = 'http://localhost:3000';
const OUT = process.argv[2];
const ONLY = process.argv[3] ? new RegExp(process.argv[3]) : null;
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function settle(page, extra = 2000) {
  try { await page.waitForNetworkIdle({ idleTime: 800, timeout: 15000 }); } catch {}
  await sleep(extra);
}
async function go(page, url) {
  await page.goto(BASE + url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await settle(page, 3000);
}
async function snap(page, name, fullPage = false) {
  await page.screenshot({ path: path.join(OUT, name + '.png'), fullPage });
  console.log('saved', name);
}
// Click the smallest visible element whose own text matches `text`.
async function clickText(page, text, { right = false, nth = 0, selector = 'button, a, [role=tab], [role=menuitem], div, span' } = {}) {
  const box = await page.evaluate((text, nth, selector) => {
    const els = [...document.querySelectorAll(selector)].filter((e) => {
      const t = (e.innerText || '').trim();
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && t.includes(text) && t.length < text.length + 60;
    });
    // innermost match first
    const leaves = els.filter((e) => !els.some((o) => o !== e && e.contains(o)));
    const el = leaves[nth];
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, text, nth, selector);
  if (!box) throw new Error('not found: ' + text);
  await page.mouse.click(box.x, box.y, { button: right ? 'right' : 'left' });
}
async function clickSel(page, sel) {
  await page.waitForSelector(sel, { visible: true, timeout: 8000 });
  await page.click(sel);
}
async function close(page) {
  await page.keyboard.press('Escape');
  await sleep(700);
}

const STEPS = [
  ['21-modal-nouveau-rv', async (p) => { await go(p, '/'); await clickText(p, 'Nouveau RV', { selector: 'button' }); await settle(p, 1200); }],
  ['22-modal-nouveau-patient', async (p) => { await go(p, '/'); await clickText(p, 'Nouveau Patient', { selector: 'button' }); await settle(p, 1200); }],
  ['23-messagerie', async (p) => { await go(p, '/'); await clickSel(p, 'button[aria-label="Messages"]'); await settle(p, 1500);
    // open the conversation with the nurse if a list is shown
    try { await clickText(p, 'infermier'); await settle(p, 1500); } catch {} }],
  ['24-notifications', async (p) => { await go(p, '/'); await clickSel(p, 'button[aria-label="Notifications"]'); await settle(p, 1200); }],
  ['25-board-reporter-rv', async (p) => { await go(p, '/'); await clickText(p, 'BENJELLOUN Karim', { right: true }); await settle(p, 1500); }],
  ['26-board-prise-constantes', async (p) => { await go(p, '/'); await clickText(p, 'BENNANI Zineb', { right: true }); await settle(p, 1500); }],
  ['27-board-rv-termine', async (p) => { await go(p, '/'); await clickText(p, 'SQALLI Hicham', { right: true }); await settle(p, 1500); }],
  ['28-calendrier-mois', async (p) => { await go(p, '/'); await clickText(p, 'Octobre 2026', { selector: 'button' }); await settle(p, 1200); }],

  // ── médicaments: fiche détaillée (remboursement CNSS/CNOPS, équivalents) ──
  ['10b-medicament-details-glucophage', async (p) => { await openMed(p, 'GLUCOPHAGE 850', 'GLUCOPHAGE 850 MG'); }],
  ['10c-medicament-details-glucophage-suite', async (p) => { await openMed(p, 'GLUCOPHAGE 850', 'GLUCOPHAGE 850 MG'); await scrollDialog(p); }],
  ['10d-medicament-details-coversyl', async (p) => { await openMed(p, 'COVERSYL 5', 'COVERSYL 5 MG'); }],
  ['10d-medicament-details-coversyl-suite', async (p) => { await openMed(p, 'COVERSYL 5', 'COVERSYL 5 MG'); await scrollDialog(p); }],
  ['10e-medicaments-recherche', async (p) => { await go(p, '/medicaments'); await p.type('input[placeholder^="Rechercher"]', 'amoxicilline'); await settle(p, 2500); }],

  // ── actualités: wait until real article cards are rendered ──
  ['16-actualites', async (p) => {
    await go(p, '/news');
    await p.waitForFunction(() => !/Toutes\s*0\b/.test(document.body.innerText) && document.querySelectorAll('a[href^="http"]').length > 6, { timeout: 120000 });
    await settle(p, 2500);
  }],

  // ── bibliothèque de cas cliniques (E3C) ──
  ['17-recherche', async (p) => { await go(p, '/research'); }],
  ['17b-recherche-diabete', async (p) => { await go(p, '/research'); await p.type('input[placeholder^="Rechercher par mots"]', 'diabète'); await settle(p, 2500); }],
  ['17c-recherche-cas-detail', async (p) => {
    await go(p, '/research'); await p.type('input[placeholder^="Rechercher par mots"]', 'diabète'); await settle(p, 2500);
    await p.click('.cursor-pointer.transition-all'); await settle(p, 2000);
  }],

  // ── dossier patient: actions rapides ──
  ['04b-patient-certificat', async (p) => { await go(p, '/patients/280'); await clickText(p, 'Certificat Médical'); await settle(p, 2000); }],
  ['04c-patient-imprimer-medicaments', async (p) => { await go(p, '/patients/280'); await clickText(p, 'Imprimer Médicaments'); await settle(p, 2500); }],
  ['04d-patient-ajouter-controle', async (p) => { await go(p, '/patients/280'); await clickText(p, 'Ajouter Contrôle'); await settle(p, 2000); }],
  ['04e-patient-documents', async (p) => { await go(p, '/patients/280'); await clickText(p, 'Documents du Patient'); await settle(p, 1000); }],

  // ── consultation: facture, actes, impression ──
  ['05b-consultation-facture', async (p) => { await go(p, '/appointments/368'); await clickText(p, 'Facture', { selector: 'button' }); await settle(p, 2500); }],
  ['05c-consultation-actes', async (p) => { await go(p, '/appointments/368'); await clickText(p, 'Actes Médicaux', { selector: 'button' }); await settle(p, 1500); }],
  ['05d-consultation-impression-ordonnance', async (p) => { await go(p, '/appointments/368'); await clickText(p, 'Imprimer', { selector: 'button', nth: 0 }); await settle(p, 2500); }],
  ['05e-consultation-impression-analyses', async (p) => { await go(p, '/appointments/368'); await clickText(p, 'Imprimer', { selector: 'button', nth: 1 }); await settle(p, 2500); }],
  ['05f-consultation-analyses', async (p) => { await go(p, '/appointments/368'); await clickText(p, 'Analyses', { selector: 'h2, h3, span, div' , nth: 0 }); await settle(p, 800); }],
];

async function openMed(p, query, rowText) {
  await go(p, '/medicaments');
  await p.type('input[placeholder^="Rechercher"]', query);
  await settle(p, 2500);
  await clickText(p, rowText, { selector: 'td, tr' });
  await p.waitForSelector('[role="dialog"]', { visible: true, timeout: 10000 });
  await settle(p, 3000); // reimbursement + equivalents load inside the panel
}
async function scrollDialog(p) {
  await p.evaluate(() => {
    const d = document.querySelector('[role="dialog"]');
    const sc = [d, ...d.querySelectorAll('*')].find((e) => e.scrollHeight > e.clientHeight + 20 && getComputedStyle(e).overflowY !== 'visible');
    if (sc) sc.scrollTop = sc.scrollHeight;
  });
  await sleep(1200);
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: false,
    userDataDir: path.join(__dirname, 'profile'),
    defaultViewport: { width: 1600, height: 900, deviceScaleFactor: 1.5 },
    args: ['--window-size=1650,1000', '--lang=fr-FR'],
  });
  const page = (await browser.pages())[0] || (await browser.newPage());
  await go(page, '/');
  if (!(await page.evaluate(() => !!localStorage.getItem('user')))) { console.log('NOT_LOGGED_IN'); await browser.close(); process.exit(2); }

  for (const [name, fn] of STEPS) {
    if (ONLY && !ONLY.test(name)) continue;
    try { await fn(page); await snap(page, name); await close(page); }
    catch (e) { console.log('FAILED', name, e.message); }
  }
  await browser.close();
  console.log('DONE');
})();
