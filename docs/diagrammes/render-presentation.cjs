// Génère les schémas du chapitre de présentation (SVG écrits à la main, sans
// dépendance externe) : architecture, parcours patient, rôles et permissions,
// fonctionnalités. Même approche que render-gantt.cjs. Les PNG sont produits
// ensuite par Chrome headless (voir la commande du rapport).
const fs = require('fs');
const path = require('path');

const BLUE = '#1F3A6E';
const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function svg(w, h, title, body) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="t">` +
    `<title id="t">${esc(title)}</title>` +
    `<style>text{font-family:Segoe UI,Arial,sans-serif;fill:#172033}` +
    `.h{font-weight:700}.sub{fill:#475569}.sm{font-size:15px}</style>` +
    `<rect width="${w}" height="${h}" fill="#f8fafc"/>` +
    body +
    `</svg>`
  );
}

// Boîte arrondie avec titre + lignes optionnelles.
function box(x, y, w, h, label, opt = {}) {
  const fill = opt.fill || '#ffffff';
  const stroke = opt.stroke || BLUE;
  const fs = opt.fs || 18;
  const tc = opt.tc || '#172033';
  const lines = label.split('\n');
  const lh = fs + 4;
  const startY = y + h / 2 - ((lines.length - 1) * lh) / 2 + fs / 2 - 2;
  let t = '';
  lines.forEach((ln, i) => {
    const weight = i === 0 && opt.boldFirst !== false ? 'font-weight:700;' : '';
    const sz = i === 0 ? fs : fs - 3;
    const col = i === 0 ? tc : '#475569';
    t += `<text x="${x + w / 2}" y="${startY + i * lh}" text-anchor="middle" style="${weight}" font-size="${sz}" fill="${col}">${esc(ln)}</text>`;
  });
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${opt.rx || 10}" fill="${fill}" stroke="${stroke}" stroke-width="${opt.sw || 2.5}"/>${t}`;
}

function arrow(x1, y1, x2, y2, opt = {}) {
  const id = 'ar' + Math.random().toString(36).slice(2, 8);
  const col = opt.stroke || '#64748b';
  const dash = opt.dash ? 'stroke-dasharray="7 5"' : '';
  const label = opt.label
    ? `<text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 7}" text-anchor="middle" font-size="13" fill="#475569">${esc(opt.label)}</text>`
    : '';
  return (
    `<defs><marker id="${id}" markerWidth="11" markerHeight="9" refX="9" refY="4.5" orient="auto">` +
    `<path d="M0 0 L9 4.5 L0 9 z" fill="${col}"/></marker></defs>` +
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="2.4" ${dash} marker-end="url(#${id})"/>${label}`
  );
}

function header(w, title, sub) {
  return (
    `<text x="40" y="52" class="h" font-size="30">${esc(title)}</text>` +
    (sub ? `<text x="42" y="84" class="sub" font-size="18">${esc(sub)}</text>` : '')
  );
}

const outDir = __dirname;
function write(name, content) {
  fs.writeFileSync(path.join(outDir, name), content, 'utf8');
  console.log(name);
}

/* ============================================================ A — ARCHITECTURE */
(function architecture() {
  const W = 1680,
    H = 1020;
  let b = header(W, 'Architecture globale de MediAssist', 'Flux HTTP/JSON avec jeton Bearer ; le résumé et les rappels lisent directement PostgreSQL.');

  // Rangée principale
  const y0 = 150,
    bw = 220,
    bh = 90;
  const user = [40, y0];
  const front = [320, y0];
  const nginx = [600, y0];
  const api = [880, y0];
  b += box(user[0], user[1], bw, bh, 'Personnel\ndu cabinet', { fill: '#eef2f7', stroke: '#94a3b8' });
  b += box(front[0], front[1], bw, bh, 'Frontend\nNext.js (React)', { fill: '#dbeafe' });
  b += box(nginx[0], nginx[1], bw, bh, 'Nginx\nproxy HTTP', { fill: '#e2e8f0', stroke: '#94a3b8' });
  b += box(api[0], api[1], bw, bh, 'API Laravel\n(PHP 8.2, Sanctum)', { fill: '#c7d2fe' });
  b += arrow(user[0] + bw, y0 + bh / 2, front[0], y0 + bh / 2);
  b += arrow(front[0] + bw, y0 + bh / 2, nginx[0], y0 + bh / 2, { label: 'HTTP + Bearer' });
  b += arrow(nginx[0] + bw, y0 + bh / 2, api[0], y0 + bh / 2, { label: 'FastCGI' });

  // Données à droite
  const dx = 1300;
  const pg = [dx, 120],
    redis = [dx, 235],
    store = [dx, 350];
  b += box(pg[0], pg[1], 320, 86, 'PostgreSQL\nmétier + med_ref', { fill: '#ccfbf1', stroke: '#0d9488' });
  b += box(redis[0], redis[1], 320, 80, 'Redis — cache', { fill: '#fef3c7', stroke: '#b45309' });
  b += box(store[0], store[1], 320, 80, 'Stockage local\ndes documents', { fill: '#ffffff', stroke: '#94a3b8' });
  b += arrow(api[0] + bw, y0 + 20, pg[0], pg[1] + 43);
  b += arrow(api[0] + bw, y0 + 45, redis[0], redis[1] + 40);
  b += arrow(api[0] + bw, y0 + 70, store[0], store[1] + 40);

  // Service résumé
  const sum = [900, 560],
    llm = [930, 770];
  b += box(sum[0], sum[1], 300, 100, 'Service résumé\nDjango (lecture seule)', { fill: '#ede9fe', stroke: '#7c3aed' });
  b += box(llm[0], llm[1], 300, 90, 'Ollama local\nqwen2.5:7b', { fill: '#f5f3ff', stroke: '#7c3aed' });
  b += arrow(api[0] + bw / 2, y0 + bh, sum[0] + 150, sum[1], { label: 'HTTP interne' });
  b += arrow(sum[0] + 150, sum[1] + 100, llm[0] + 150, llm[1]);
  b += arrow(sum[0] + 300, sum[1] + 20, pg[0] + 60, pg[1] + 86, { dash: true, label: 'lecture seule' });

  // Service rappels
  const rem = [320, 560],
    sqlite = [40, 770],
    meta = [470, 770];
  b += box(rem[0], rem[1], 300, 100, 'Service rappels\nDjango + APScheduler', { fill: '#fce7f3', stroke: '#be185d' });
  b += box(sqlite[0], sqlite[1], 240, 90, 'SQLite\nsent_reminders', { fill: '#ffffff', stroke: '#94a3b8' });
  b += box(meta[0], meta[1], 300, 90, 'Meta WhatsApp\nCloud API', { fill: '#dcfce7', stroke: '#15803d' });
  b += arrow(rem[0] + 150, rem[1], pg[0], pg[1] + 70, { dash: true, label: 'lecture directe' });
  b += arrow(rem[0] + 70, rem[1] + 100, sqlite[0] + 180, sqlite[1]);
  b += arrow(rem[0] + 230, rem[1] + 100, meta[0] + 150, meta[1]);

  b += `<text x="40" y="${H - 30}" class="sub sm">Le modèle de langage s'exécute sur la machine hôte : le contenu clinique pseudonymisé ne quitte pas le poste.</text>`;
  write('fig-architecture.svg', svg(W, H, 'Architecture globale de MediAssist', b));
})();

/* ============================================================ P — PROBLEMATIQUE */
(function problematique() {
  const W = 1680,
    H = 640;
  let b = header(W, 'La problématique : des outils dispersés', 'Sans outil unique, l’information d’un même patient se disperse et le cabinet en souffre.');

  // Colonne gauche : outils séparés (bordure pointillée = non reliés)
  b += `<text x="60" y="140" font-size="21" font-weight="700" fill="#64748b">Des outils séparés</text>`;
  const tools = [
    ['Agenda', 'papier ou à part'],
    ['Ordonnances', 'au traitement de texte'],
    ['Caisse & stock', 'au tableur'],
    ['Dossiers', 'papier'],
  ];
  const tx = 60,
    tw = 300,
    th = 118,
    tgapX = 24,
    tgapY = 26,
    tTop = 170;
  tools.forEach((t, i) => {
    const x = tx + (i % 2) * (tw + tgapX);
    const y = tTop + Math.floor(i / 2) * (th + tgapY);
    b += `<rect x="${x}" y="${y}" width="${tw}" height="${th}" rx="10" fill="#f1f5f9" stroke="#94a3b8" stroke-width="2.5" stroke-dasharray="8 6"/>`;
    b += `<text x="${x + tw / 2}" y="${y + th / 2 - 4}" text-anchor="middle" font-size="21" font-weight="700" fill="#334155">${esc(t[0])}</text>`;
    b += `<text x="${x + tw / 2}" y="${y + th / 2 + 24}" text-anchor="middle" font-size="16" fill="#64748b">${esc(t[1])}</text>`;
  });
  // symbole de non-liaison au centre du bloc
  const bcx = tx + tw + tgapX / 2,
    bcy = tTop + th + tgapY / 2;
  b += `<circle cx="${bcx}" cy="${bcy}" r="26" fill="#fff" stroke="#ef4444" stroke-width="2.5"/>`;
  b += `<path d="M${bcx - 11} ${bcy - 11} l22 22 M${bcx + 11} ${bcy - 11} l-22 22" stroke="#ef4444" stroke-width="2.5" stroke-linecap="round"/>`;
  b += `<text x="${tx + tw + tgapX / 2}" y="${tTop + 2 * th + tgapY + 34}" text-anchor="middle" font-size="15" fill="#ef4444">non reliés</text>`;

  // Grande flèche vers la droite
  const arrY = 350;
  b += arrow(700, arrY, 850, arrY, { stroke: '#64748b', label: 'entraînent' });

  // Colonne droite : difficultés
  b += `<text x="880" y="140" font-size="21" font-weight="700" fill="#9a3412">Les difficultés qui en découlent</text>`;
  const probs = [
    ['Accès au dossier lent', 'Retrouver antécédents et prescriptions passées prend du temps.'],
    ['Ressaisie et incohérences', 'Les mêmes informations sont recopiées d’un outil à l’autre.'],
    ['Équipe sans vue partagée', 'Accueil, infirmier et médecin n’ont pas le même état des patients.'],
    ['Traçabilité faible', 'Les opérations ne laissent pas de trace homogène et exploitable.'],
  ];
  const px = 880,
    pw = 740,
    ph = 96,
    pgap = 18,
    pTop = 168;
  probs.forEach((p, i) => {
    const y = pTop + i * (ph + pgap);
    b += `<rect x="${px}" y="${y}" width="${pw}" height="${ph}" rx="10" fill="#fff7ed" stroke="#fb923c" stroke-width="2.2"/>`;
    b += `<rect x="${px}" y="${y}" width="8" height="${ph}" rx="4" fill="#ea580c"/>`;
    b += `<text x="${px + 28}" y="${y + 38}" font-size="20" font-weight="700" fill="#9a3412">${esc(p[0])}</text>`;
    b += `<text x="${px + 28}" y="${y + 70}" font-size="16.5" fill="#7c2d12">${esc(p[1])}</text>`;
  });

  write('fig-problematique.svg', svg(W, H, 'La problématique', b));
})();

/* ============================================================ B — PARCOURS PATIENT */
(function parcours() {
  const W = 1680,
    H = 420;
  let b = header(W, 'Le parcours patient dans MediAssist', 'Chaque étape produit ou consomme de l’information sur le même dossier.');
  const steps = [
    ['1. Patient', 'Dossier créé\nou retrouvé', '#dbeafe', '#2563eb'],
    ['2. Rendez-vous', 'Programmation\net contrôle', '#ede9fe', '#7c3aed'],
    ['3. Accueil', 'File d’attente,\npréparation', '#ccfbf1', '#0d9488'],
    ['4. Consultation', 'Constantes,\ndiagnostic', '#fef3c7', '#b45309'],
    ['5. Prescriptions', 'Ordonnances,\ndocuments', '#fce7f3', '#be185d'],
    ['6. Suivi', 'Paiements,\nstatistiques', '#dcfce7', '#15803d'],
  ];
  const n = steps.length;
  const bw = 230,
    bh = 130,
    gap = (W - 80 - n * bw) / (n - 1);
  const y = 170;
  steps.forEach((s, i) => {
    const x = 40 + i * (bw + gap);
    b += box(x, y, bw, bh, s[0] + '\n' + s[1], { fill: s[2], stroke: s[3], fs: 19 });
    if (i < n - 1) {
      const ax = x + bw + 6;
      b += arrow(ax, y + bh / 2, ax + gap - 12, y + bh / 2, { stroke: '#475569' });
    }
  });
  write('fig-parcours.svg', svg(W, H, 'Parcours patient', b));
})();

/* ============================================================ C — ROLES (matrice) */
(function roles() {
  const W = 1560;
  let b = header(W, 'Rôles et accès aux pages', 'Qui accède à quoi : le médecin voit tout, l’infirmier et le réceptionniste voient les pages utiles à leur travail.');

  // Colonnes de rôles
  const roleCols = [
    ['Médecin', BLUE, '#c7d2fe'],
    ['Infirmier', '#b45309', '#fef3c7'],
    ['Réceptionniste', '#be185d', '#fce7f3'],
  ];
  // Lignes : page + accès par rôle [médecin, infirmier, réceptionniste]
  const rows = [
    ['Tableau de bord', [1, 1, 1]],
    ['Espace médecin', [1, 0, 0]],
    ['Patients', [1, 1, 1]],
    ['Agenda', [1, 1, 1]],
    ['Médicaments', [1, 1, 0]],
    ['Analyses', [1, 1, 0]],
    ['Stock', [1, 1, 0]],
    ['Lettres', [1, 0, 0]],
    ['Statistiques', [1, 0, 0]],
    ['Paramètres et comptes', [1, 0, 0]],
  ];

  const tableX = 40,
    tableY = 140,
    nameW = 420,
    colW = (W - 2 * tableX - nameW) / roleCols.length,
    headH = 72,
    rowH = 58;
  const tableW = nameW + roleCols.length * colW;
  const bodyTop = tableY + headH;
  const tableH = headH + rows.length * rowH;

  // Cadre
  b += `<rect x="${tableX}" y="${tableY}" width="${tableW}" height="${tableH}" rx="12" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>`;

  // En-tête
  b += `<rect x="${tableX}" y="${tableY}" width="${nameW}" height="${headH}" fill="#f1f5f9"/>`;
  b += `<text x="${tableX + 22}" y="${tableY + headH / 2 + 7}" font-size="19" font-weight="700" fill="${BLUE}">Page de l’application</text>`;
  roleCols.forEach((r, i) => {
    const cx = tableX + nameW + i * colW;
    b += `<rect x="${cx}" y="${tableY}" width="${colW}" height="${headH}" fill="${r[1]}"/>`;
    b += `<text x="${cx + colW / 2}" y="${tableY + headH / 2 + 7}" text-anchor="middle" font-size="19" font-weight="700" fill="#ffffff">${esc(r[0])}</text>`;
  });

  // check (disque coloré + coche blanche)
  const check = (cx, cy, color) =>
    `<circle cx="${cx}" cy="${cy}" r="16" fill="${color}"/>` +
    `<path d="M${cx - 7} ${cy} l5 5 l9 -10" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
  const dash = (cx, cy) =>
    `<line x1="${cx - 9}" y1="${cy}" x2="${cx + 9}" y2="${cy}" stroke="#cbd5e1" stroke-width="3" stroke-linecap="round"/>`;

  rows.forEach((row, ri) => {
    const ry = bodyTop + ri * rowH;
    if (ri % 2 === 1) b += `<rect x="${tableX}" y="${ry}" width="${tableW}" height="${rowH}" fill="#f8fafc"/>`;
    b += `<line x1="${tableX}" y1="${ry}" x2="${tableX + tableW}" y2="${ry}" stroke="#e2e8f0" stroke-width="1"/>`;
    b += `<text x="${tableX + 22}" y="${ry + rowH / 2 + 6}" font-size="18" fill="#172033">${esc(row[0])}</text>`;
    row[1].forEach((v, ci) => {
      const cx = tableX + nameW + ci * colW + colW / 2;
      const cy = ry + rowH / 2;
      b += v ? check(cx, cy, roleCols[ci][1]) : dash(cx, cy);
    });
  });
  // séparateurs verticaux
  for (let i = 0; i <= roleCols.length; i++) {
    const vx = tableX + nameW + i * colW;
    b += `<line x1="${vx}" y1="${tableY}" x2="${vx}" y2="${tableY + tableH}" stroke="#e2e8f0" stroke-width="1.2"/>`;
  }
  b += `<line x1="${tableX + nameW}" y1="${tableY}" x2="${tableX + nameW}" y2="${tableY + tableH}" stroke="#cbd5e1" stroke-width="2"/>`;

  // Légende / note
  const ny = tableY + tableH + 34;
  b += check(tableX + 12, ny - 6, '#15803d');
  b += `<text x="${tableX + 40}" y="${ny}" font-size="16" fill="#334155">accès à la page</text>`;
  b += dash(tableX + 230, ny - 6);
  b += `<text x="${tableX + 250}" y="${ny}" font-size="16" fill="#334155">page masquée</text>`;
  b += `<text x="${tableX}" y="${ny + 34}" font-size="16" fill="#64748b">Répartition donnée à titre d’exemple : le médecin, qui administre le cabinet, ajuste ces accès page par page selon l’organisation.</text>`;

  const H = ny + 60;

  write('fig-roles.svg', svg(W, H, 'Rôles et permissions', b));
})();

/* ============================================================ D — FONCTIONNALITES */
(function fonctionnalites() {
  const W = 1680,
    H = 640;
  let b = header(W, 'Fonctionnalités principales par domaine', 'Cinq domaines couvrant l’ensemble du parcours du cabinet.');
  const cards = [
    ['Dossier patient', ['Identité, antécédents', 'Recherche, archivage', 'Pièces jointes', 'Historique longitudinal'], '#dbeafe', '#2563eb'],
    ['Agenda & consultation', ['Rendez-vous, contrôles', 'File d’attente temps réel', 'Constantes, diagnostic', 'Jours de fermeture'], '#ccfbf1', '#0d9488'],
    ['Prescription & documents', ['Ordonnances multiples', 'Analyses, certificats', 'Lettres, factures', 'Référentiel + remboursement'], '#fef3c7', '#b45309'],
    ['Gestion du cabinet', ['Catalogues', 'Stock et seuils', 'Montants, crédits', 'Statistiques'], '#fce7f3', '#be185d'],
    ['Coordination & IA', ['Messagerie interne', 'Notifications, journal', 'Résumé IA du dossier', 'Rappels WhatsApp'], '#dcfce7', '#15803d'],
  ];
  const n = cards.length;
  const cw = (W - 80 - (n - 1) * 24) / n,
    cy = 140,
    chh = 400;
  cards.forEach((c, i) => {
    const x = 40 + i * (cw + 24);
    b += `<rect x="${x}" y="${cy}" width="${cw}" height="${chh}" rx="12" fill="${c[2]}" stroke="${c[3]}" stroke-width="2.5"/>`;
    b += `<rect x="${x}" y="${cy}" width="${cw}" height="64" rx="12" fill="${c[3]}"/>`;
    b += `<rect x="${x}" y="${cy + 40}" width="${cw}" height="24" fill="${c[3]}"/>`;
    // titre (wrap sur 2 lignes si besoin)
    const words = c[0].split(' ');
    let line1 = c[0],
      line2 = '';
    if (c[0].length > 16) {
      const mid = Math.ceil(words.length / 2);
      line1 = words.slice(0, mid).join(' ');
      line2 = words.slice(mid).join(' ');
    }
    if (line2) {
      b += `<text x="${x + cw / 2}" y="${cy + 30}" text-anchor="middle" fill="#fff" font-weight="700" font-size="18">${esc(line1)}</text>`;
      b += `<text x="${x + cw / 2}" y="${cy + 54}" text-anchor="middle" fill="#fff" font-weight="700" font-size="18">${esc(line2)}</text>`;
    } else {
      b += `<text x="${x + cw / 2}" y="${cy + 42}" text-anchor="middle" fill="#fff" font-weight="700" font-size="19">${esc(line1)}</text>`;
    }
    c[1].forEach((it, j) => {
      const iy = cy + 110 + j * 70;
      b += `<circle cx="${x + 26}" cy="${iy - 6}" r="5" fill="${c[3]}"/>`;
      b += `<text x="${x + 44}" y="${iy}" font-size="16.5" fill="#172033">${esc(it)}</text>`;
    });
  });
  write('fig-fonctionnalites.svg', svg(W, H, 'Fonctionnalités par domaine', b));
})();

/* ============================================================ FLUX EN 3 ÉTAPES */
function threeStep(file, title, sub, steps) {
  const W = 1680,
    H = 380;
  let b = header(W, title, sub);
  const bw = 440,
    bh = 160,
    y = 170,
    gap = (W - 80 - steps.length * bw) / (steps.length - 1);
  steps.forEach((s, i) => {
    const x = 40 + i * (bw + gap);
    b += box(x, y, bw, bh, s[0] + '\n' + s[1], { fill: s[2], stroke: s[3], fs: 21 });
    if (i < steps.length - 1) {
      const ax = x + bw + 10;
      b += arrow(ax, y + bh / 2, ax + gap - 20, y + bh / 2, { stroke: '#475569' });
    }
  });
  write(file, svg(W, H, title, b));
}

threeStep(
  'fig-rappel.svg',
  'Les rappels de rendez-vous',
  'Un message la veille, envoyé sans intervention de l’équipe.',
  [
    ['Rendez-vous\ndu lendemain', 'repéré automatiquement', '#dbeafe', '#2563eb'],
    ['Rappel WhatsApp', 'envoyé au patient', '#dcfce7', '#15803d'],
    ['Moins d’oublis', 'et moins d’absences', '#ccfbf1', '#0d9488'],
  ]
);

threeStep(
  'fig-cin.svg',
  'La lecture de la carte d’identité',
  'Scanner la CIN pour éviter la saisie manuelle à l’accueil.',
  [
    ['Carte d’identité', 'scannée', '#dbeafe', '#2563eb'],
    ['Champs pré-remplis', 'nom, prénom, CIN, naissance', '#ede9fe', '#7c3aed'],
    ['Accueil plus rapide', 'et moins d’erreurs', '#ccfbf1', '#0d9488'],
  ]
);

threeStep(
  'fig-resume.svg',
  'Le résumé du dossier',
  'Gagner du temps à la relecture, sans jamais remplacer le médecin.',
  [
    ['Dossier complet', 'du patient', '#dbeafe', '#2563eb'],
    ['Résumé généré', 'automatiquement', '#ede9fe', '#7c3aed'],
    ['Le médecin relit', 'et décide', '#c7d2fe', BLUE],
  ]
);

/* ============================================================ SECURITE */
(function securite() {
  const W = 1680,
    H = 520;
  let b = header(W, 'La protection des données de santé', 'Les données du patient sont sensibles : plusieurs mesures les protègent.');

  // Bouclier à gauche
  const sx = 120,
    sy = 300;
  b += `<path d="M${sx} ${sy - 120} L${sx + 95} ${sy - 85} L${sx + 95} ${sy + 5} Q${sx + 95} ${sy + 80} ${sx} ${sy + 120} Q${sx - 95} ${sy + 80} ${sx - 95} ${sy + 5} L${sx - 95} ${sy - 85} Z" fill="#e0f2fe" stroke="${BLUE}" stroke-width="3"/>`;
  b += `<path d="M${sx - 38} ${sy - 6} l28 30 l52 -58" fill="none" stroke="${BLUE}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`;
  b += `<text x="${sx}" y="${sy + 170}" text-anchor="middle" font-size="19" font-weight="700" fill="${BLUE}">Données</text>`;
  b += `<text x="${sx}" y="${sy + 196}" text-anchor="middle" font-size="19" font-weight="700" fill="${BLUE}">protégées</text>`;

  // 4 mesures à droite (2x2)
  const measures = [
    ['Comptes et accès par rôle', 'Chacun n’accède qu’aux pages qui le concernent.', '#2563eb', '#dbeafe'],
    ['IA exécutée sur place', 'Le contenu clinique ne quitte pas le poste du cabinet.', '#7c3aed', '#ede9fe'],
    ['Sauvegardes chiffrées', 'Les copies de sauvegarde sont protégées.', '#15803d', '#dcfce7'],
    ['Données pseudonymisées', 'Les identifiants sont masqués avant le résumé.', '#b45309', '#fef3c7'],
  ];
  const gx = 320,
    gw = (W - gx - 40 - 28) / 2,
    gh = 150,
    ggap = 28,
    gy = 150;
  measures.forEach((m, i) => {
    const x = gx + (i % 2) * (gw + ggap);
    const y = gy + Math.floor(i / 2) * (gh + ggap);
    b += `<rect x="${x}" y="${y}" width="${gw}" height="${gh}" rx="12" fill="${m[3]}" stroke="${m[2]}" stroke-width="2.5"/>`;
    b += `<rect x="${x}" y="${y}" width="9" height="${gh}" rx="4" fill="${m[2]}"/>`;
    b += `<text x="${x + 30}" y="${y + 52}" font-size="22" font-weight="700" fill="${m[2]}">${esc(m[0])}</text>`;
    b += `<text x="${x + 30}" y="${y + 92}" font-size="17" fill="#334155">${esc(m[1])}</text>`;
  });
  write('fig-securite.svg', svg(W, H, 'La protection des données', b));
})();
