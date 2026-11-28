// Schémas du chapitre 3 : sécurité, base médicaments, statistiques, paramètres.
// Même langage visuel que le chapitre 2 (boîtes pastel, traits orthogonaux),
// enrichi de graphiques (barres, anneau, matrice d'état) pour alléger le texte.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const out = path.join(__dirname, 'figures');
const chrome = process.env.CHROME_BIN || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profile = path.join(__dirname, '.chrome-schema-render');
const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const FILLS = { pink:'#f6d4d4', blue:'#d8e8f6', yellow:'#fff0c9', green:'#dcebd9', lilac:'#e8dff6', grey:'#ececec', white:'#ffffff' };
const BARC = ['#4361ee', '#2a9d8f', '#e9c46a', '#e76f51', '#7209b7', '#1f3a6e', '#d81159', '#457b9d'];

function box(x, y, w, h, lines, tone = 'pink', opt = {}) {
  const values = Array.isArray(lines) ? lines : [lines];
  const first = y + h / 2 - (values.length - 1) * 15 + 8;
  const fill = FILLS[tone] || tone;
  const dash = opt.dashed ? ' stroke-dasharray="7 6"' : '';
  const sw = opt.strong ? 3 : 2.2;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${fill}" stroke="#242424" stroke-width="${sw}"${dash}/>` +
    values.map((v, i) => `<text x="${x + w / 2}" y="${first + i * 30}" text-anchor="middle" class="boxText">${esc(v)}</text>`).join('');
}
function link(d, label = '', x = 0, y = 0, dashed = false) {
  return `<path d="${d}" fill="none" stroke="#242424" stroke-width="2.3"${dashed ? ' stroke-dasharray="7 6"' : ''} marker-end="url(#arrow)"/>` +
    (label ? `<text x="${x}" y="${y}" text-anchor="middle" class="linkText">${esc(label)}</text>` : '');
}
function wire(d, dashed = false) {
  return `<path d="${d}" fill="none" stroke="#242424" stroke-width="2.3"${dashed ? ' stroke-dasharray="7 6"' : ''}/>`;
}
function text(x, y, s, cls = 'noteText', anchor = 'middle') {
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${cls}">${esc(s)}</text>`;
}
function dot(cx, cy, r, fill) {
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="#242424" stroke-width="1.6"/>`;
}
// Diagramme à barres vertical.
function barChart(ox, oy, plotW, plotH, data, opt = {}) {
  const max = opt.max || Math.max(...data.map(d => d.value), 1);
  const n = data.length;
  const slot = plotW / n;
  const bw = slot * (1 - (opt.gap ?? 0.38));
  let s = `<line x1="${ox - 6}" y1="${oy + plotH}" x2="${ox + plotW}" y2="${oy + plotH}" stroke="#242424" stroke-width="2.2"/>`;
  data.forEach((d, i) => {
    const h = max > 0 ? (d.value / max) * plotH : 0;
    const x = ox + i * slot + (slot - bw) / 2;
    const y = oy + plotH - h;
    const fill = d.tone || BARC[i % BARC.length];
    s += `<rect x="${x}" y="${y}" width="${bw}" height="${h}" rx="6" fill="${fill}" stroke="#242424" stroke-width="1.6"/>`;
    s += `<text x="${x + bw / 2}" y="${y - 12}" text-anchor="middle" class="valText">${esc(opt.fmt ? opt.fmt(d.value) : d.value)}</text>`;
    s += `<text x="${x + bw / 2}" y="${oy + plotH + 32}" text-anchor="middle" class="catText">${esc(d.label)}</text>`;
  });
  return s;
}
// Anneau (donut) avec pourcentages.
function donut(cx, cy, r, data, opt = {}) {
  const fills = opt.fills || BARC;
  const total = data.reduce((a, d) => a + d.value, 0);
  const inner = opt.inner || r * 0.56;
  let ang = -Math.PI / 2, s = '';
  data.forEach((d, i) => {
    const frac = total > 0 ? d.value / total : 0;
    const a2 = ang + frac * 2 * Math.PI;
    const large = frac > 0.5 ? 1 : 0;
    const p = (rad, a) => `${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`;
    s += `<path d="M${p(r, ang)} A${r} ${r} 0 ${large} 1 ${p(r, a2)} L${p(inner, a2)} A${inner} ${inner} 0 ${large} 0 ${p(inner, ang)} Z" fill="${fills[i % fills.length]}" stroke="#fff" stroke-width="2.5"/>`;
    const mid = (ang + a2) / 2, lr = (r + inner) / 2;
    if (frac > 0.04) s += `<text x="${(cx + lr * Math.cos(mid)).toFixed(2)}" y="${(cy + lr * Math.sin(mid) + 7).toFixed(2)}" text-anchor="middle" class="donText">${Math.round(frac * 100)}%</text>`;
    ang = a2;
  });
  return s;
}
function legend(x, y, items, opt = {}) {
  const gap = opt.gap || 34;
  return items.map((it, i) => dot(x + 9, y + i * gap - 5, 9, it.color) +
    text(x + 28, y + i * gap, it.label, 'legText', 'start')).join('');
}
function frame(w, h, parts) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs><marker id="arrow" markerWidth="12" markerHeight="10" refX="11" refY="5" orient="auto"><path d="M1 1 L11 5 L1 9 Z" fill="#242424"/></marker></defs>
  <style>
  .boxText{font-family:Arial,Helvetica,sans-serif;font-size:23px;fill:#202020}
  .linkText{font-family:Arial,Helvetica,sans-serif;font-size:18px;fill:#202020;paint-order:stroke;stroke:#fff;stroke-width:7px;stroke-linejoin:round}
  .noteText{font-family:Arial,Helvetica,sans-serif;font-size:19px;fill:#404040}
  .titleText{font-family:Arial,Helvetica,sans-serif;font-size:26px;font-weight:bold;fill:#1f3a6e}
  .valText{font-family:Arial,Helvetica,sans-serif;font-size:22px;font-weight:bold;fill:#1f2a40}
  .catText{font-family:Arial,Helvetica,sans-serif;font-size:19px;fill:#303030}
  .donText{font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:bold;fill:#fff}
  .legText{font-family:Arial,Helvetica,sans-serif;font-size:19px;fill:#303030}
  .tagText{font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:bold;fill:#fff}
  </style>
  <rect width="${w}" height="${h}" fill="#fff"/>${parts.join('')}</svg>`;
}

const diagrams = {

  // ───────────────────────── BASE MÉDICAMENTS ─────────────────────────
  // Chaîne de fabrication de la base.
  'med-pipeline': frame(1200, 470, [
    text(600, 40, 'La chaîne de construction de la base médicaments', 'titleText'),
    // collecte
    link('M330 120 H380'),
    box(30, 85, 300, 70, ['enumerate_listing.py', 'A → Z, catalogue vivant'], 'blue'),
    box(380, 85, 300, 70, ['scrape_medicaments.py', '1 requête / fiche'], 'blue'),
    // sources officielles
    link('M680 120 H740 V95 H800'), link('M680 120 H740 V175 H800'),
    box(800, 60, 360, 70, ['fetch_cnss.py — 5 pages × 2000', 'taux par produit, PPV-BR'], 'green'),
    box(800, 140, 360, 70, ['fetch_cnops.py — 1 appel JSON', 'groupe de substitution, PBR'], 'green'),
    // jointure
    link('M330 120 V290 H560'), link('M980 210 V290 H800', '', 0, 0, false),
    box(560, 260, 240, 70, ['build_db.py', 'normalise + joint'], 'yellow', { strong: true }),
    // sorties (bus commun)
    wire('M680 330 V352'), wire('M300 352 H910'), link('M300 352 V365'), link('M910 352 V365'),
    box(70, 365, 460, 72, ['out/ : medicaments_ma.sqlite', '.sql · quality_report.txt'], 'lilac'),
    box(680, 365, 470, 72, ['load_postgres.sh →', 'schéma med_ref de l\'application'], 'pink'),
    text(600, 458, 'La jointure se fait sur le code-barres EAN-13 ; la table applicative n\'est jamais touchée', 'noteText'),
  ]),

  // Trois sources et leur recoupement.
  'med-sources': frame(1200, 370, [
    text(600, 40, 'Trois sources, un même pivot : le code-barres EAN-13', 'titleText'),
    box(30, 90, 330, 110, ['medicament.ma', 'catalogue : forme, composition,', 'code ATC, prix — 5 030 produits'], 'blue'),
    box(435, 80, 330, 90, ['CNSS', 'taux appliqué par produit', 'base PPV − BR'], 'green'),
    box(435, 210, 330, 90, ['CNOPS', 'groupe de substitution', 'base PBR · générique'], 'green'),
    link('M360 150 H435', '', 0, 0, false),
    link('M360 150 V255 H435', '', 0, 0, true),
    link('M765 125 H840 V175 H915'), link('M765 255 H840 V195 H915'),
    box(915, 150, 255, 90, ['Fiche unifiée', '7 661 EAN communs'], 'yellow', { strong: true }),
    text(600, 345, 'La base de remboursement est identique dans 5 164 cas sur 5 189 comparables', 'noteText'),
  ]),

  // Rapprochement et garde-fou du score.
  'med-rapprochement': frame(1200, 350, [
    text(600, 40, "Rattacher la bonne ligne avant d'afficher un remboursement", 'titleText'),
    box(30, 120, 300, 90, ['Nom commercial (ancre)', 'dosage + conditionnement'], 'blue'),
    link('M330 165 H360'),
    box(360, 120, 200, 90, ['Score de', 'rapprochement'], 'yellow', { strong: true }),
    link('M560 150 H640 V135 H700', 'score ≥ 90', 628, 123),
    link('M560 185 H640 V272 H700', 'nom seul', 625, 258, true),
    box(700, 95, 460, 82, ['Remboursement affiché', '(nom + dosage + conditionnement)'], 'green'),
    box(700, 235, 460, 82, ['Jamais de montant', 'exclu des vues d\'argent'], 'pink', { dashed: true }),
    text(600, 340, 'La même marque est listée en plusieurs présentations ; un écart de volume est pénalisé', 'noteText'),
  ]),

  // Trois niveaux d'équivalence.
  'med-equivalence': frame(1200, 384, [
    text(600, 40, "Trois niveaux d'équivalence, sans substitution automatique", 'titleText'),
    box(30, 85, 360, 75, ['1 · Groupe officiel CNOPS', '(CODE_GROUPE) — opposable'], 'green', { strong: true }),
    box(30, 180, 360, 75, ['2 · Même DCI + dosage + forme', '(equiv_key) — substituable'], 'blue'),
    box(30, 275, 360, 65, ['3 · Même DCI — alternative'], 'yellow'),
    wire('M390 122 H470'), wire('M390 217 H470'), wire('M390 307 H470'),
    wire('M470 122 V307'),
    link('M470 215 H540'),
    box(540, 175, 330, 85, ['La fiche compare', 'et chiffre l\'économie'], 'lilac'),
    link('M870 217 H940'),
    box(940, 175, 230, 85, ['Le médecin', 'décide'], 'pink', { strong: true }),
    text(600, 372, 'Du plus strict au plus large : prescrire ne déclenche aucune sortie de stock du cabinet', 'noteText'),
  ]),

  // Contenu chiffré de la base (barres).
  'med-chiffres': frame(1200, 500, [
    text(600, 42, 'Ce que contient la base chargée dans med_ref', 'titleText'),
    barChart(110, 95, 1000, 330, [
      { label: 'Médicaments', value: 5030 },
      { label: 'Remboursements', value: 17894 },
      { label: 'Substances', value: 1471 },
      { label: 'Remb. CNSS', value: 5261 },
      { label: 'Remb. CNOPS', value: 5196 },
    ], { fmt: v => v.toLocaleString('fr-FR') }),
    text(600, 478, '73 % des fiches du catalogue sont rattachées à au moins une liste officielle', 'noteText'),
  ]),

  // Intégration côté application.
  'med-integration': frame(1200, 420, [
    text(600, 40, 'Comment l\'application lit la base nationale', 'titleText'),
    box(30, 100, 260, 90, ['Catalogue du cabinet', 'medicaments.ref_id'], 'blue'),
    link('M290 145 H360', 'lien logique', 325, 132, true),
    box(360, 100, 300, 90, ['MedicamentReference', 'Controller'], 'yellow', { strong: true }),
    link('M510 190 V240'),
    box(360, 240, 300, 70, ['Schéma med_ref', 'en lecture seule'], 'green'),
    link('M660 145 H730'),
    box(730, 82, 440, 126, ['Points d\'accès :', 'search · coverage ·', 'remboursement · equivalents', 'couverture par page, pas par ligne'], 'lilac'),
    link('M510 310 V355 H760 V320', '', 0, 0, true),
    box(730, 250, 440, 70, ['Schéma absent → available:false', 'le cabinet garde son catalogue'], 'pink', { dashed: true }),
    text(600, 405, 'Même base PostgreSQL, pas de seconde connexion ; l\'argent exige toujours un score ≥ 90', 'noteText'),
  ]),

  // ───────────────────────── STATISTIQUES ─────────────────────────
  // Flux de calcul des statistiques.
  'stats-flux': frame(1200, 320, [
    text(600, 40, 'Du rendez-vous enregistré au tableau de bord', 'titleText'),
    link('M330 140 H385'), link('M685 140 H740'), link('M1010 140 H1055'),
    box(20, 100, 310, 80, ['Rendez-vous et patients', '(base PostgreSQL)'], 'blue'),
    box(385, 100, 300, 80, ['Agrégation SQL', 'portable pgsql / mysql'], 'green'),
    box(740, 100, 270, 80, ['Cache 30 min', '(Redis ou fichier)'], 'yellow'),
    box(1055, 90, 130, 100, ['Tableau', 'de bord'], 'lilac', { strong: true }),
    text(600, 245, 'Les sommes de revenu ne comptent que les consultations « Terminé » : un rendez-vous', 'noteText'),
    text(600, 272, 'non clôturé n\'a encore produit aucune recette', 'noteText'),
  ]),

  // Charge par jour de semaine (barres, valeurs d'illustration).
  'stats-charge-semaine': frame(1200, 440, [
    text(600, 42, 'Charge par jour de semaine (90 derniers jours)', 'titleText'),
    barChart(110, 90, 1000, 280, [
      { label: 'Lun', value: 38 }, { label: 'Mar', value: 44 }, { label: 'Mer', value: 29 },
      { label: 'Jeu', value: 47 }, { label: 'Ven', value: 41 }, { label: 'Sam', value: 22 }, { label: 'Dim', value: 3 },
    ], { fills: Array(7).fill('#4361ee') }),
    text(600, 420, 'Lecture mesurée, utile pour placer les créneaux longs — valeurs d\'illustration', 'noteText'),
  ]),

  // Charge par heure (barres, valeurs d'illustration).
  'stats-charge-heure': frame(1200, 430, [
    text(600, 42, 'Charge par heure de la journée (valeurs d\'illustration)', 'titleText'),
    barChart(90, 90, 1030, 270, [
      { label: '08h', value: 9 }, { label: '09h', value: 18 }, { label: '10h', value: 24 },
      { label: '11h', value: 27 }, { label: '12h', value: 12 }, { label: '14h', value: 20 },
      { label: '15h', value: 23 }, { label: '16h', value: 26 }, { label: '17h', value: 19 }, { label: '18h', value: 8 },
    ], { fills: Array(10).fill('#2a9d8f') }),
    text(600, 410, 'Le pic de la journée aide à anticiper la salle d\'attente', 'noteText'),
  ]),

  // Démographie (anneau).
  'stats-demographie': frame(1040, 440, [
    text(520, 42, 'Répartition des patients par tranche d\'âge', 'titleText'),
    donut(330, 250, 155, [
      { value: 14 }, { value: 41 }, { value: 28 }, { value: 17 },
    ]),
    legend(600, 170, [
      { color: BARC[0], label: '0 – 18 ans' },
      { color: BARC[1], label: '19 – 35 ans' },
      { color: BARC[2], label: '36 – 50 ans' },
      { color: BARC[3], label: 'plus de 50 ans' },
    ], { gap: 48 }),
    text(520, 420, 'Calculée en base sur la date de naissance — valeurs d\'illustration', 'noteText'),
  ]),

  // Honnêteté des indicateurs : mock supprimé.
  'stats-honnetete': frame(1200, 360, [
    text(600, 40, 'Un principe : mesuré, ou pas affiché', 'titleText'),
    box(40, 95, 470, 120, ['Avant — « prévisions »', '85 % · 92 % · 95 %', 'constantes écrites en dur'], 'pink', { dashed: true }),
    `<line x1="70" y1="110" x2="480" y2="200" stroke="#d7452f" stroke-width="3"/>`,
    `<line x1="480" y1="110" x2="70" y2="200" stroke="#d7452f" stroke-width="3"/>`,
    link('M510 155 H600', 'supprimé', 555, 142),
    box(600, 85, 560, 150, ['Après — indicateurs mesurés', 'présence · encaissé · fidélisation', 'charge par jour et par heure', 'patients à relancer'], 'green', { strong: true }),
    text(600, 300, 'Afficher un chiffre inventé comme un résultat d\'algorithme n\'a pas sa place', 'noteText'),
    text(600, 327, 'dans un outil médical : chaque action proposée repose sur un nombre réel', 'noteText'),
  ]),

  // ───────────────────────── PARAMÈTRES ─────────────────────────
  // Carte des familles de réglages.
  'params-carte': frame(1200, 470, [
    text(600, 40, 'Les familles de réglages du cabinet', 'titleText'),
    box(470, 200, 260, 90, ['Paramètres', 'du cabinet'], 'yellow', { strong: true }),
    // haut (rayons depuis le centre)
    link('M490 200 V178 H215 V157'), link('M600 200 V157'), link('M710 200 V178 H985 V157'),
    box(70, 85, 290, 70, ['Horaires et jours', 'd\'ouverture'], 'blue'),
    box(455, 85, 290, 70, ['Actes médicaux', 'et tarifs'], 'blue'),
    box(840, 85, 290, 70, ['Documents', 'imprimés'], 'blue'),
    // bas (rayons depuis le centre)
    link('M490 290 V312 H215 V338'), link('M600 290 V338'), link('M710 290 V312 H985 V338'),
    box(70, 340, 290, 70, ['Préférences', 'médicament'], 'green'),
    box(455, 340, 290, 70, ['Notifications', 'et rappels'], 'green'),
    box(840, 340, 290, 70, ['Sécurité', 'et session'], 'green'),
    text(600, 450, 'Les réglages par défaut s\'appliquent tant qu\'un membre ne les a pas enregistrés', 'noteText'),
  ]),

  // Mécanisme de liste blanche.
  'params-whitelist': frame(1200, 330, [
    text(600, 40, 'Une liste blanche protège la table des réglages', 'titleText'),
    box(30, 115, 290, 80, ['Formulaire envoyé', '(plusieurs champs)'], 'blue'),
    link('M320 155 H390'),
    box(390, 115, 280, 80, ['Filtre $allowed', 'des colonnes connues'], 'yellow', { strong: true }),
    link('M670 140 H745 V120 H800', 'connu', 730, 108),
    link('M670 170 H745 V235 H800', 'inconnu', 725, 223, true),
    box(800, 80, 360, 80, ['Champ enregistré', 'dans user_settings'], 'green'),
    box(800, 205, 360, 70, ['Champ ignoré silencieusement'], 'pink', { dashed: true }),
    text(600, 315, 'Une nouvelle colonne absente de la liste n\'est jamais écrite — à ajouter explicitement', 'noteText'),
  ]),

  // Personnalisation des documents imprimés.
  'params-documents': frame(1200, 360, [
    text(600, 40, 'Quatre documents, chacun personnalisable', 'titleText'),
    box(430, 150, 340, 80, ['Chaque document', 'fond + disposition'], 'yellow', { strong: true }),
    link('M430 190 H360 V110 H300', '', 0, 0, false),
    link('M430 190 H360 V270 H300', '', 0, 0, false),
    link('M770 190 H840 V110 H900', '', 0, 0, false),
    link('M770 190 H840 V270 H900', '', 0, 0, false),
    box(30, 75, 270, 70, ['Ordonnance'], 'blue'),
    box(30, 235, 270, 70, ['Facture'], 'blue'),
    box(900, 75, 270, 70, ['Demande d\'analyse'], 'green'),
    box(900, 235, 270, 70, ['Certificat'], 'green'),
    text(600, 345, 'Image de fond téléversée et disposition (JSON) enregistrées par membre', 'noteText'),
  ]),

};

fs.mkdirSync(out, { recursive: true });
for (const [name, markup] of Object.entries(diagrams)) {
  const w = Number(markup.match(/<svg[^>]*\swidth="(\d+)"/)[1]);
  const h = Number(markup.match(/<svg[^>]*\sheight="(\d+)"/)[1]);
  const svgPath = path.join(out, `${name}.svg`), pngPath = path.join(out, `${name}.png`);
  const htmlPath = path.join(out, `${name}.render.html`);
  fs.writeFileSync(svgPath, markup, 'utf8');
  fs.writeFileSync(htmlPath, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden;background:white}svg{display:block}</style>${markup}`, 'utf8');
  const url = `file:///${htmlPath.replaceAll('\\', '/')}`;
  const result = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', `--user-data-dir=${profile}`,
    `--window-size=${w},${h}`, `--screenshot=${pngPath}`, url], { encoding: 'utf8', timeout: 30000 });
  if (result.status !== 0 || !fs.existsSync(pngPath)) throw new Error(`Échec de rendu ${name}: ${result.stderr || result.stdout}`);
  fs.unlinkSync(htmlPath);
  console.log(`${name}.png`);
}
