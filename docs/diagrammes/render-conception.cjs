// Schémas du chapitre « Conception » (non techniques).
// SVG écrits à la main, sans dépendance. PNG produits ensuite par Chrome.
const fs = require('fs');
const path = require('path');
const BLUE = '#1F3A6E';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function svg(w, h, title, body) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="t">` +
    `<title id="t">${esc(title)}</title>` +
    `<style>text{font-family:Segoe UI,Arial,sans-serif;fill:#172033}</style>` +
    `<rect width="${w}" height="${h}" fill="#f8fafc"/>` + body + `</svg>`
  );
}
function header(title, sub) {
  return (
    `<text x="40" y="54" font-size="31" font-weight="700" fill="${BLUE}">${esc(title)}</text>` +
    (sub ? `<text x="42" y="88" font-size="18" fill="#475569">${esc(sub)}</text>` : '')
  );
}
function box(x, y, w, h, label, o = {}) {
  const fs = o.fs || 18, lines = label.split('\n'), lh = fs + 4;
  const sy = y + h / 2 - ((lines.length - 1) * lh) / 2 + fs / 2 - 2;
  let t = '';
  lines.forEach((ln, i) => {
    const wgt = i === 0 && o.boldFirst !== false ? 'font-weight:700;' : '';
    const sz = i === 0 ? fs : fs - 3, col = i === 0 ? o.tc || '#172033' : '#475569';
    t += `<text x="${x + w / 2}" y="${sy + i * lh}" text-anchor="middle" style="${wgt}" font-size="${sz}" fill="${col}">${esc(ln)}</text>`;
  });
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.rx || 10}" fill="${o.fill || '#fff'}" stroke="${o.stroke || BLUE}" stroke-width="${o.sw || 2.4}" ${o.dash ? 'stroke-dasharray="8 6"' : ''}/>${t}`;
}
function arrow(x1, y1, x2, y2, o = {}) {
  const id = 'a' + Math.random().toString(36).slice(2, 8), col = o.stroke || '#64748b';
  const lbl = o.label ? `<text x="${(x1 + x2) / 2 + (o.lx || 0)}" y="${(y1 + y2) / 2 + (o.ly || -8)}" text-anchor="middle" font-size="13.5" fill="#475569">${esc(o.label)}</text>` : '';
  return (
    `<defs><marker id="${id}" markerWidth="11" markerHeight="9" refX="9" refY="4.5" orient="auto"><path d="M0 0 L9 4.5 L0 9 z" fill="${col}"/></marker></defs>` +
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="2.4" ${o.dash ? 'stroke-dasharray="7 5"' : ''} marker-end="url(#${id})"/>${lbl}`
  );
}
function actor(x, y, label, color) {
  // stick figure centré en x, tête au-dessus de y
  const c = color || BLUE;
  return (
    `<circle cx="${x}" cy="${y}" r="15" fill="none" stroke="${c}" stroke-width="2.6"/>` +
    `<line x1="${x}" y1="${y + 15}" x2="${x}" y2="${y + 52}" stroke="${c}" stroke-width="2.6"/>` +
    `<line x1="${x - 22}" y1="${y + 28}" x2="${x + 22}" y2="${y + 28}" stroke="${c}" stroke-width="2.6"/>` +
    `<line x1="${x}" y1="${y + 52}" x2="${x - 18}" y2="${y + 80}" stroke="${c}" stroke-width="2.6"/>` +
    `<line x1="${x}" y1="${y + 52}" x2="${x + 18}" y2="${y + 80}" stroke="${c}" stroke-width="2.6"/>` +
    `<text x="${x}" y="${y + 104}" text-anchor="middle" font-size="16" font-weight="700" fill="${c}">${esc(label)}</text>`
  );
}
const outDir = __dirname;
function write(name, content) { fs.writeFileSync(path.join(outDir, name), content, 'utf8'); console.log(name); }

/* ===== A — DÉMARCHE DE CONCEPTION ===== */
(function demarche() {
  const W = 1760, H = 360;
  let b = header('La démarche de conception', 'Des besoins vers l’organisation de l’application, étape par étape.');
  const steps = [
    ['1. Besoins', 'ce que le cabinet\nattend', '#dbeafe', '#2563eb'],
    ['2. Cas d’utilisation', 'qui fait quoi\navec l’application', '#ede9fe', '#7c3aed'],
    ['3. Scénarios', 'le déroulement\nde chaque action', '#ccfbf1', '#0d9488'],
    ['4. Modèle de données', 'les informations\net leurs liens', '#fef3c7', '#b45309'],
    ['5. Organisation', 'la structure\nde l’application', '#dcfce7', '#15803d'],
  ];
  const n = steps.length, bw = 300, bh = 150, gap = (W - 80 - n * bw) / (n - 1), y = 160;
  steps.forEach((s, i) => {
    const x = 40 + i * (bw + gap);
    b += box(x, y, bw, bh, s[0] + '\n' + s[1], { fill: s[2], stroke: s[3], fs: 19 });
    if (i < n - 1) { const ax = x + bw + 8; b += arrow(ax, y + bh / 2, ax + gap - 16, y + bh / 2); }
  });
  write('fig-demarche.svg', svg(W, H, 'Démarche', b));
})();

/* ===== B — CAS D'UTILISATION ===== */
(function casUsage() {
  const W = 1860, H = 1260;
  let b = header('Diagramme des cas d’utilisation', 'Qui utilise l’application et pour quoi faire.');

  // Système
  const sx = 520, sy = 130, sw = 1140, sh = 1080;
  b += `<rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" rx="14" fill="#ffffff" stroke="#cbd5e1" stroke-width="2.5"/>`;
  b += `<text x="${sx + sw / 2}" y="${sy + 40}" text-anchor="middle" font-size="22" font-weight="700" fill="${BLUE}">MediAssist</text>`;

  // Bandes
  const bands = [
    ['Accueil et dossier', '#f0fdfa', '#0d9488', sy + 70, [
      'Gérer les patients et leurs dossiers',
      'Lire la carte d’identité',
      'Planifier et suivre les rendez-vous',
      'Gérer la file d’attente',
      'Échanger des messages',
    ]],
    ['Consultation et prescription', '#eff6ff', '#2563eb', 0, [
      'Renseigner la consultation',
      'Prescrire et produire les documents',
      'Demander un résumé du dossier',
      'Gérer médicaments, analyses et stock',
      'Consulter les statistiques',
    ]],
    ['Administration', '#faf5ff', '#7c3aed', 0, [
      'Se connecter et gérer son profil',
      'Gérer les comptes et les accès',
      'Configurer le cabinet',
      'Sauvegarder les données',
    ]],
  ];
  // calcul vertical
  let cy = sy + 72;
  const ucH = 56, ucGap = 14, bandGap = 34, ucW = (sw - 90) / 2, bandPad = 54;
  const bandBoxes = [];
  bands.forEach((bd) => {
    const rows = Math.ceil(bd[4].length / 2);
    const bh = bandPad + rows * (ucH + ucGap);
    bandBoxes.push({ name: bd[0], fill: bd[1], stroke: bd[2], y: cy, h: bh, ucs: bd[4] });
    cy += bh + bandGap;
  });
  bandBoxes.forEach((bd) => {
    b += `<rect x="${sx + 24}" y="${bd.y}" width="${sw - 48}" height="${bd.h}" rx="12" fill="${bd.fill}" stroke="${bd.stroke}" stroke-width="1.6"/>`;
    b += `<text x="${sx + 44}" y="${bd.y + 32}" font-size="18" font-weight="700" fill="${bd.stroke}">${esc(bd.name)}</text>`;
    bd.ucs.forEach((uc, i) => {
      const ux = sx + 44 + (i % 2) * (ucW + 10);
      const uy = bd.y + 46 + Math.floor(i / 2) * (ucH + ucGap);
      b += `<rect x="${ux}" y="${uy}" width="${ucW}" height="${ucH}" rx="${ucH / 2}" fill="#ffffff" stroke="${bd.stroke}" stroke-width="1.8"/>`;
      b += `<text x="${ux + ucW / 2}" y="${uy + ucH / 2 + 6}" text-anchor="middle" font-size="15.5" fill="#172033">${esc(uc)}</text>`;
    });
  });

  // Acteurs à gauche (généralisation)
  const ax = 150;
  const recY = bandBoxes[0].y + bandBoxes[0].h / 2 - 40;
  const infY = bandBoxes[1].y + 20;
  const medY = bandBoxes[2].y - 40;
  b += actor(ax, medY, 'Médecin / Administrateur', BLUE);
  b += actor(ax, infY, 'Infirmier', '#b45309');
  b += actor(ax, recY, 'Réceptionniste', '#be185d');
  // généralisation (triangle creux)
  const tri = (x, y) => `<path d="M${x} ${y} l-10 16 l20 0 z" fill="#fff" stroke="#475569" stroke-width="2"/>`;
  b += `<line x1="${ax}" y1="${recY - 16}" x2="${ax}" y2="${infY + 104}" stroke="#475569" stroke-width="2"/>` + tri(ax, infY + 84);
  b += `<line x1="${ax}" y1="${infY - 16}" x2="${ax}" y2="${medY + 104}" stroke="#475569" stroke-width="2"/>` + tri(ax, medY + 84);

  // associations acteur -> bande (niveau groupe, pour la lisibilité)
  b += arrow(ax + 40, recY + 28, sx + 24, bandBoxes[0].y + bandBoxes[0].h / 2, { stroke: '#be185d' });
  b += arrow(ax + 40, infY + 28, sx + 24, bandBoxes[1].y + 30, { stroke: '#b45309' });
  b += arrow(ax + 40, medY + 28, sx + 24, bandBoxes[2].y + 30, { stroke: BLUE });

  // Acteurs externes à droite
  const ex = W - 150;
  const tY = bandBoxes[0].y + 30, mY = bandBoxes[0].y + 230, pY = bandBoxes[0].y + 430, aY = bandBoxes[1].y + 60;
  b += actor(ex, tY, 'Temps programmé', '#64748b');
  b += actor(ex, mY, 'Service de messagerie', '#15803d');
  b += actor(ex, pY, 'Patient', '#0d9488');
  b += actor(ex, aY, 'Assistant de synthèse', '#7c3aed');
  // relier à quelques cas (rappels, résumé) — repères visuels
  b += `<text x="${sx + sw - 44}" y="${bandBoxes[0].y + bandBoxes[0].h - 2}" text-anchor="end" font-size="13" fill="#94a3b8">Les rappels et le résumé s’appuient sur ces acteurs externes.</text>`;

  // note généralisation
  b += `<text x="40" y="${H - 44}" font-size="15" fill="#475569">Le triangle indique l’héritage des rôles : le médecin dispose aussi des fonctions de l’infirmier et du réceptionniste, et il administre le cabinet.</text>`;
  b += `<text x="40" y="${H - 20}" font-size="15" fill="#475569">Pour la lisibilité, chaque acteur est relié à son groupe de fonctions plutôt qu’à chaque fonction individuellement.</text>`;
  write('fig-cas-usage.svg', svg(W, H, 'Cas d’utilisation', b));
})();

/* ===== C — CYCLE DE VIE D'UN RENDEZ-VOUS ===== */
(function etatsRdv() {
  const W = 1760, H = 520;
  let b = header('Le cycle de vie d’un rendez-vous', 'Les états par lesquels passe un rendez-vous, de sa création à sa clôture.');
  const states = [
    ['Programmé', '#dbeafe', '#2563eb'],
    ['En salle d’attente', '#ccfbf1', '#0d9488'],
    ['En préparation', '#fef3c7', '#b45309'],
    ['En consultation', '#ede9fe', '#7c3aed'],
    ['Terminé', '#dcfce7', '#15803d'],
  ];
  const n = states.length, bw = 270, bh = 92, gap = (W - 80 - n * bw) / (n - 1), y = 180;
  const cxs = [];
  states.forEach((s, i) => {
    const x = 40 + i * (bw + gap); cxs.push(x + bw / 2);
    b += box(x, y, bw, bh, s[0], { fill: s[1], stroke: s[2], fs: 20, rx: 14 });
    if (i < n - 1) { const ax = x + bw + 8; b += arrow(ax, y + bh / 2, ax + gap - 16, y + bh / 2); }
  });
  // début
  b += `<circle cx="40" cy="${y - 50}" r="12" fill="${BLUE}"/>`;
  b += arrow(46, y - 44, 40 + bw / 2 - 20, y, { stroke: '#64748b' });
  // fin
  b += `<circle cx="${cxs[n - 1]}" cy="${y + bh + 70}" r="14" fill="#fff" stroke="#15803d" stroke-width="3"/><circle cx="${cxs[n - 1]}" cy="${y + bh + 70}" r="7" fill="#15803d"/>`;
  b += arrow(cxs[n - 1], y + bh, cxs[n - 1], y + bh + 56, { stroke: '#64748b' });
  // Annulé (dessous, accessible depuis Programmé / salle d'attente)
  const anY = y + 220;
  b += box(40 + bw / 2 - 135, anY, 270, 80, 'Annulé', { fill: '#fee2e2', stroke: '#dc2626', fs: 20, rx: 14 });
  b += arrow(cxs[0], y + bh, cxs[0], anY, { stroke: '#dc2626', dash: true, label: 'annulation', ly: -8 });
  b += arrow(cxs[1] - 60, y + bh, 40 + bw / 2 + 60, anY, { stroke: '#dc2626', dash: true });
  // fin annulé
  b += arrow(40 + bw / 2, anY + 80, 40 + bw / 2, anY + 120, { stroke: '#64748b' });
  b += `<circle cx="${40 + bw / 2}" cy="${anY + 134}" r="14" fill="#fff" stroke="#15803d" stroke-width="3"/><circle cx="${40 + bw / 2}" cy="${anY + 134}" r="7" fill="#15803d"/>`;
  b += `<text x="40" y="${H - 20}" font-size="15" fill="#475569">Un rendez-vous peut être annulé tant qu’il n’a pas commencé. Une seule consultation peut être « en consultation » à la fois dans la journée.</text>`;
  write('fig-etats-rdv.svg', svg(W, H, 'Cycle de vie du rendez-vous', b));
})();

/* ===== D — MODÈLE CONCEPTUEL DES DONNÉES ===== */
(function modele() {
  const W = 1860, H = 1180;
  let b = header('Le modèle conceptuel des données', 'Les grandes informations gérées par l’application et les liens entre elles.');
  const ent = (x, y, w, h, title, attrs, color) => {
    let s = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="#ffffff" stroke="${color}" stroke-width="2.6"/>`;
    s += `<rect x="${x}" y="${y}" width="${w}" height="40" rx="10" fill="${color}"/><rect x="${x}" y="${y + 24}" width="${w}" height="16" fill="${color}"/>`;
    s += `<text x="${x + w / 2}" y="${y + 27}" text-anchor="middle" font-size="18" font-weight="700" fill="#fff">${esc(title)}</text>`;
    attrs.forEach((a, i) => { s += `<text x="${x + 16}" y="${y + 66 + i * 26}" font-size="14.5" fill="#334155">• ${esc(a)}</text>`; });
    return s;
  };
  // positions
  const C = { pat: '#0d9488', rdv: '#2563eb', cons: '#7c3aed', ord: '#b45309', med: '#be185d', ana: '#0891b2', doc: '#15803d', usr: BLUE };
  b += ent(60, 150, 300, 190, 'Patient', ['Identité et coordonnées', 'Antécédents, allergies', 'Groupe sanguin', 'Documents rattachés'], C.pat);
  b += ent(60, 560, 300, 150, 'Document', ['Certificat, lettre', 'Facture', 'Pièce jointe'], C.doc);
  b += ent(600, 150, 300, 170, 'Rendez-vous', ['Date et type', 'État (voir cycle de vie)', 'Paiement et crédit'], C.rdv);
  b += ent(600, 470, 300, 180, 'Consultation', ['Constantes', 'Diagnostic', 'Actes réalisés', 'Notes'], C.cons);
  b += ent(600, 820, 300, 150, 'Demande d’analyse', ['Analyse demandée', 'Regroupée en bilan'], C.ana);
  b += ent(1120, 470, 320, 180, 'Ordonnance', ['Médicament prescrit', 'Posologie', 'Durée', 'Plusieurs par consultation'], C.ord);
  b += ent(1120, 150, 320, 180, 'Médicament', ['Nom et dosage', 'Classe thérapeutique', 'Remboursement (référentiel)'], C.med);
  b += ent(1120, 820, 320, 150, 'Analyse', ['Type d’analyse', 'Département'], C.ana);
  b += ent(60, 800, 300, 170, 'Membre de l’équipe', ['Rôle', 'Accès aux pages', 'Profil'], C.usr);

  const link = (x1, y1, x2, y2, c1, c2, lbl) => {
    let s = `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#94a3b8" stroke-width="2"/>`;
    s += `<text x="${x1 + 14}" y="${y1 - 6}" font-size="14" font-weight="700" fill="#475569">${c1}</text>`;
    s += `<text x="${x2 - 14}" y="${y2 - 6}" text-anchor="end" font-size="14" font-weight="700" fill="#475569">${c2}</text>`;
    if (lbl) s += `<text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 8}" text-anchor="middle" font-size="14" fill="#64748b">${esc(lbl)}</text>`;
    return s;
  };
  b += link(360, 235, 600, 235, '1', '0..*', 'prend');
  b += link(210, 340, 150, 560, '1', '0..*', '');
  b += `<text x="250" y="455" font-size="14" fill="#64748b">possède</text>`;
  b += link(750, 320, 750, 470, '1', '0..1', 'donne lieu à');
  b += link(750, 650, 750, 820, '1', '0..*', 'déclenche');
  b += link(900, 560, 1120, 560, '1', '0..*', 'contient');
  b += link(1280, 470, 1280, 330, '0..*', '1', 'porte sur');
  b += link(900, 895, 1120, 895, '0..*', '1', 'porte sur');
  b += link(360, 845, 600, 300, '1', '0..*', 'gère');
  b += link(360, 880, 600, 590, '1', '0..*', 'conduit');

  b += `<text x="40" y="${H - 24}" font-size="15" fill="#475569">Les nombres (1, 0..1, 0..*) indiquent combien d’éléments peuvent être reliés : par exemple, un patient prend plusieurs rendez-vous, et chaque rendez-vous donne lieu à au plus une consultation.</text>`;
  write('fig-modele-donnees.svg', svg(W, H, 'Modèle conceptuel', b));
})();

/* ===== E — NAVIGATION ===== */
(function navigation() {
  const W = 1760, H = 760;
  let b = header('L’organisation de l’application', 'Les grands espaces de travail accessibles depuis le menu.');
  const root = box(W / 2 - 170, 120, 340, 76, 'Tableau de bord\nde la journée', { fill: '#c7d2fe', stroke: BLUE, fs: 19 });
  b += root;
  const areas = [
    ['Patients', '#0d9488', '#ccfbf1'], ['Agenda', '#2563eb', '#dbeafe'], ['Consultation', '#7c3aed', '#ede9fe'],
    ['Médicaments', '#be185d', '#fce7f3'], ['Analyses', '#0891b2', '#cffafe'], ['Stock', '#b45309', '#fef3c7'],
    ['Documents', '#15803d', '#dcfce7'], ['Messagerie', '#4338ca', '#e0e7ff'], ['Statistiques', '#9333ea', '#f3e8ff'],
    ['Paramètres', '#64748b', '#f1f5f9'],
  ];
  const n = areas.length, bw = 150, bh = 92, perRow = 5, gapX = (W - 80 - perRow * bw) / (perRow - 1), top = 360;
  areas.forEach((a, i) => {
    const col = i % perRow, rw = Math.floor(i / perRow);
    const x = 40 + col * (bw + gapX), y = top + rw * (bh + 60);
    b += box(x, y, bw, bh, a[0], { fill: a[2], stroke: a[1], fs: 17 });
    b += arrow(W / 2, 196, x + bw / 2, y, { stroke: '#cbd5e1' });
  });
  write('fig-navigation.svg', svg(W, H, 'Navigation', b));
})();

/* ===== SCÉNARIOS (séquence non technique) ===== */
function scenario(file, title, lanes, steps, note) {
  const colW = 300, x0 = 150, W = Math.max(1200, x0 * 2 + (lanes.length - 1) * colW + 200);
  const topY = 150, rowH = 86, bodyY = 250, H = bodyY + steps.length * rowH + (note ? 150 : 90);
  const colors = ['#0d9488', '#2563eb', '#7c3aed', '#be185d', '#b45309', '#15803d'];
  const X = lanes.map((_, i) => x0 + i * colW);
  let b = header(title, lanes.length ? '' : '');
  // en-têtes + lignes de vie
  lanes.forEach((ln, i) => {
    const c = colors[i % colors.length];
    b += `<rect x="${X[i] - 130}" y="${topY}" width="260" height="60" rx="10" fill="#fff" stroke="${c}" stroke-width="2.4"/>`;
    b += `<text x="${X[i]}" y="${topY + 37}" text-anchor="middle" font-size="16" font-weight="700" fill="${c}">${esc(ln)}</text>`;
    b += `<line x1="${X[i]}" y1="${topY + 60}" x2="${X[i]}" y2="${H - 50}" stroke="#cbd5e1" stroke-width="1.6" stroke-dasharray="6 6"/>`;
  });
  let y = bodyY;
  steps.forEach((s, i) => {
    const from = X[s[0]], to = X[s[1]], c = colors[s[0] % colors.length];
    const num = `<circle cx="${Math.min(from, to) - 2}" cy="${y - 2}" r="0" />`;
    if (s[0] === s[1]) {
      b += `<path d="M${from + 60} ${y - 8} h40 v20 h-40" fill="none" stroke="${c}" stroke-width="2.2" marker-end="url(#sa${i})"/>`;
      b += `<defs><marker id="sa${i}" markerWidth="10" markerHeight="8" refX="8" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8" fill="${c}"/></marker></defs>`;
      b += `<text x="${from + 120}" y="${y + 2}" font-size="15" fill="#172033">${esc(s[2])}</text>`;
    } else {
      const rev = to < from, sx = from + (rev ? -70 : 70), ex = to + (rev ? 70 : -70);
      b += `<defs><marker id="sa${i}" markerWidth="11" markerHeight="9" refX="9" refY="4.5" orient="auto"><path d="M0 0 L9 4.5 L0 9 z" fill="${c}"/></marker></defs>`;
      b += `<line x1="${sx}" y1="${y}" x2="${ex}" y2="${y}" stroke="${c}" stroke-width="2.4" ${s[3] === 'ret' ? 'stroke-dasharray="7 5"' : ''} marker-end="url(#sa${i})"/>`;
      b += `<text x="${(sx + ex) / 2}" y="${y - 10}" text-anchor="middle" font-size="15" fill="#172033">${esc(s[2])}</text>`;
    }
    // numéro
    b += `<circle cx="40" cy="${y}" r="13" fill="${BLUE}"/><text x="40" y="${y + 5}" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">${i + 1}</text>`;
    y += rowH;
  });
  if (note) {
    b += `<rect x="40" y="${y + 6}" width="${W - 80}" height="90" rx="10" fill="#fff7ed" stroke="#fdba74" stroke-width="2"/>`;
    const nl = note.split('\n');
    nl.forEach((t, i) => { b += `<text x="64" y="${y + 40 + i * 26}" font-size="15" fill="#7c2d12">${esc(t)}</text>`; });
  }
  write(file.endsWith('.svg') ? file : file + '.svg', svg(W, H, title, b));
}

scenario('fig-sc-connexion', 'Scénario : se connecter', ['Utilisateur', 'Application'], [
  [0, 1, 'Saisir son identifiant et son mot de passe'],
  [1, 1, 'Vérifier les informations'],
  [1, 0, 'Ouvrir l’espace de travail', 'ret'],
], 'Si les informations sont incorrectes, l’application affiche un message et ne donne pas accès.');

scenario('fig-sc-rdv', 'Scénario : prendre un rendez-vous', ['Personnel', 'Application'], [
  [0, 1, 'Choisir le patient, la date et le type'],
  [1, 1, 'Vérifier la disponibilité (jour ouvré, patient actif)'],
  [1, 1, 'Enregistrer le rendez-vous'],
  [1, 0, 'Afficher le rendez-vous dans l’agenda', 'ret'],
], 'Si le cabinet est fermé ce jour-là, l’application refuse et indique le motif de fermeture.');

scenario('fig-sc-consultation', 'Scénario : consultation et prescription', ['Médecin', 'Application'], [
  [0, 1, 'Saisir constantes, diagnostic et notes'],
  [0, 1, 'Ajouter les médicaments et leurs posologies'],
  [0, 1, 'Demander des analyses si besoin'],
  [1, 1, 'Enregistrer l’ensemble de façon cohérente'],
  [1, 0, 'Documents prêts à imprimer (ordonnance, etc.)', 'ret'],
], 'Tout est enregistré ensemble : en cas d’interruption, rien n’est enregistré à moitié.');

scenario('fig-sc-cin', 'Scénario : lire la carte d’identité', ['Personnel', 'Application'], [
  [0, 1, 'Présenter la carte d’identité à lire'],
  [1, 1, 'Lire la carte et en extraire les champs'],
  [1, 0, 'Proposer nom, prénom, numéro, date de naissance', 'ret'],
  [0, 1, 'Vérifier, corriger puis créer le dossier'],
], 'La lecture est une aide : les champs proposés sont toujours vérifiés avant l’enregistrement.');

scenario('fig-sc-resume', 'Scénario : générer le résumé du dossier', ['Médecin', 'Application', 'Assistant de synthèse'], [
  [0, 1, 'Demander un résumé du dossier'],
  [1, 2, 'Transmettre l’historique du patient'],
  [2, 2, 'Rédiger le résumé'],
  [2, 1, 'Renvoyer le résumé', 'ret'],
  [1, 0, 'Afficher le résumé à relire', 'ret'],
], 'Le résumé ne décide de rien : le médecin le relit et le valide avant tout usage.');

scenario('fig-sc-rappel', 'Scénario : envoyer les rappels', ['Temps programmé', 'Application', 'Service de messagerie', 'Patient'], [
  [0, 1, 'Déclencher à l’heure prévue'],
  [1, 1, 'Repérer les rendez-vous du lendemain'],
  [1, 2, 'Demander l’envoi du rappel'],
  [2, 3, 'Remettre le rappel au patient'],
  [1, 1, 'Noter l’envoi pour ne pas le répéter'],
], 'Le processus est automatique : le personnel n’a aucune action à faire.');
