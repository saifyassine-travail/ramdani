// Opens a visible Chrome on the MediAssist login page, waits for the user to
// log in, then captures every page (and every tab on it) as PNG.
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');

const BASE = 'http://localhost:3000';
const OUT = process.argv[2];
const ONLY = process.argv[3] ? new RegExp(process.argv[3]) : null;
fs.mkdirSync(OUT, { recursive: true });

const PAGES = [
  ['02-tableau-de-bord', '/'],
  ['03-patients', '/patients'],
  ['04-dossier-patient', '/patients/280'],
  ['05-consultation', '/appointments/368'],
  ['06-ordonnance', '/appointments/368/ordonnance'],
  ['07-consultation-en-cours', '/appointments/225'],
  ['08-espace-medecin', '/medecin'],
  ['09-statistiques', '/medecin/statistics'],
  ['10-medicaments', '/medicaments'],
  ['11-analyses', '/analyses'],
  ['12-stock', '/stock'],
  ['13-lettres', '/letters'],
  ['14-lettre-detail', '/letters/1'],
  ['15-nouvelle-lettre', '/letters/new'],
  ['16-actualites', '/news'],
  ['17-recherche', '/research'],
  ['18-profil', '/profile'],
  ['19-parametres', '/settings'],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function settle(page, extra = 2500) {
  try { await page.waitForNetworkIdle({ idleTime: 800, timeout: 20000 }); } catch {}
  await sleep(extra); // let entrance animations finish
}

async function snap(page, name) {
  await page.screenshot({ path: path.join(OUT, name + '.png') });
  console.log('saved', name);
  // The app scrolls inside an inner container, so capture the rest of long
  // pages as numbered continuation shots.
  for (let part = 2; part <= 20; part++) {
    const moved = await page.evaluate(() => {
      const els = [document.scrollingElement, ...document.querySelectorAll('main, main *, [class*=overflow]')];
      const sc = els.filter((e) => e && e.scrollHeight > e.clientHeight + 150 && e.clientHeight > 400 &&
        (e === document.scrollingElement || /(auto|scroll)/.test(getComputedStyle(e).overflowY)))
        .sort((a, b) => b.clientHeight - a.clientHeight)[0];
      if (!sc) return false;
      const before = sc.scrollTop;
      sc.scrollTop = before + sc.clientHeight * 0.85;
      return sc.scrollTop > before + 50;
    });
    if (!moved) break;
    await sleep(900);
    await page.screenshot({ path: path.join(OUT, `${name}-${part}.png`) });
    console.log('saved', `${name}-${part}`);
  }
  await page.evaluate(() => document.querySelectorAll('*').forEach((e) => { if (e.scrollTop) e.scrollTop = 0; }));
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

  // ── login ───────────────────────────────────────────────────────────
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  await settle(page, 1500);
  const loggedIn = () => page.evaluate(() => !!localStorage.getItem('user')).catch(() => false);
  if (!(await loggedIn()) && !ONLY) await snap(page, '01-connexion');
  if (!(await loggedIn())) {
    console.log('WAITING_FOR_LOGIN');
    const deadline = Date.now() + 15 * 60 * 1000;
    while (!(await loggedIn())) {
      if (Date.now() > deadline) { console.log('LOGIN_TIMEOUT'); await browser.close(); process.exit(2); }
      await sleep(1500);
    }
    console.log('LOGGED_IN');
    await sleep(3000);
  }

  // ── pages + each tab on them ────────────────────────────────────────
  for (const [name, url] of PAGES) {
    if (ONLY && !ONLY.test(name)) continue;
    try {
      await page.goto(BASE + url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await settle(page, 3000);
      await snap(page, name);

      const tabs = await page.$$eval('[role="tab"]', (els) =>
        els.map((e, i) => ({ i, label: (e.textContent || '').trim(), selected: e.getAttribute('aria-selected') === 'true' })));
      for (const t of tabs) {
        if (t.selected || !t.label) continue;
        const els = await page.$$('[role="tab"]');
        if (!els[t.i]) continue;
        await els[t.i].click();
        await settle(page, 1500);
        const slug = t.label.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
        await snap(page, `${name}--${slug}`);
      }
    } catch (e) {
      console.log('FAILED', name, e.message);
    }
  }

  await browser.close();
  console.log('DONE');
})();
