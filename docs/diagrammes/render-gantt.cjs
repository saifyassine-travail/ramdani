// Génère 01-gantt.svg depuis le planning décrit dans 01-gantt.md.
// Même approche que render-classes.cjs et render-sequences.cjs : SVG écrit à la
// main, sans dépendance externe. Les décalages sont exprimés en jours depuis le
// premier jour de S1 (jour 0), ce qui évite toute date calendaire inventée.
const fs = require('fs');
const path = require('path');

const PHASES = [
  {
    name: 'Cadrage et conception',
    stroke: '#2563eb',
    fill: '#dbeafe',
    band: '#eff6ff',
    items: [
      ["Besoins, périmètre et étude de l'existant", 0, 5],
      ['Architecture et choix de conception', 3, 4],
      ['Conception UML et schéma de la base', 7, 5],
    ],
  },
  {
    name: 'Socle technique',
    stroke: '#7c3aed',
    fill: '#ede9fe',
    band: '#f5f3ff',
    items: [
      ["Base de données et socle applicatif", 7, 7],
      ['Authentification et permissions', 11, 4],
      ['Interface, navigation et tableau de bord', 14, 5],
    ],
  },
  {
    name: 'Dossier patient et agenda',
    stroke: '#0d9488',
    fill: '#ccfbf1',
    band: '#f0fdfa',
    items: [
      ['Patients, dossiers et documents', 14, 7],
      ["Rendez-vous, agenda et file d'attente", 18, 7],
      ['Consultations, constantes et diagnostic', 23, 6],
    ],
  },
  {
    name: 'Prescription et médicaments',
    stroke: '#b45309',
    fill: '#fef3c7',
    band: '#fffbeb',
    items: [
      ['Catalogue des médicaments et recherche', 25, 5],
      ['Référentiel national et remboursement', 30, 6],
      ["Ordonnances, posologies et demandes d'analyses", 32, 6],
      ['Impression ordonnance, certificat, facture', 36, 4],
    ],
  },
  {
    name: 'Cabinet et services',
    stroke: '#be185d',
    fill: '#fce7f3',
    band: '#fdf2f8',
    items: [
      ['Paiements, statistiques et stock', 35, 5],
      ["Lecture de la carte d'identité", 38, 4],
      ['Résumé du dossier patient', 40, 4],
      ['Rappels WhatsApp', 42, 3],
      ['Messagerie, paramètres et sauvegardes', 42, 5],
    ],
  },
  {
    name: 'Validation et livraison',
    stroke: '#15803d',
    fill: '#dcfce7',
    band: '#f0fdf4',
    items: [
      ["Intégration, jeux d'essai et validation", 45, 6],
      ['Corrections et mise en service', 49, 4],
      ['Rapport et préparation de la soutenance', 47, 9],
      ['Livraison proposée', 56, 0],
    ],
  },
];

const WEEKS = 8;
const DAYS = WEEKS * 7;
const PAD = 40;
const LABEL_W = 560;
const DAY_W = 25;
const CHART_X = PAD + LABEL_W;
const CHART_W = DAYS * DAY_W;
const RIGHT_PAD = 84; // marge droite élargie : le jalon tombe sur le bord du cadre.
const WIDTH = CHART_X + CHART_W + RIGHT_PAD;
const GRID_TOP = 48;
const WEEK_H = 40;
const ROW_H = 42;
const PHASE_H = 48;
const BAR_H = 24;

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const dayX = (d) => CHART_X + d * DAY_W;

// Hauteur totale : une ligne par tâche, un bandeau par phase.
const rowsTotal = PHASES.reduce((n, p) => n + p.items.length, 0);
const bodyH = PHASES.length * PHASE_H + rowsTotal * ROW_H;
const GRID_BOTTOM = GRID_TOP + WEEK_H + bodyH;
const HEIGHT = GRID_BOTTOM + 32;

const out = [];
out.push(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="t d">` +
    `<title id="t">MediAssist — planning proposé sur 8 semaines</title>` +
    `<desc id="d">Diagramme de Gantt du projet MediAssist : six phases réparties sur huit semaines, du cadrage à la livraison.</desc>` +
    `<style>text{font-family:Segoe UI,Arial,sans-serif;fill:#172033}` +
    `.task{font-size:17px}.phase{font-size:20px;font-weight:700}` +
    `.week{font-size:17px;font-weight:700;text-anchor:middle}` +
    `.dur{font-size:14px;font-weight:600}.legend{font-size:15px;fill:#475569}</style>`
);
out.push(`<rect width="${WIDTH}" height="${HEIGHT}" fill="#f8fafc"/>`);

// Cadre et colonnes de semaines.
out.push(
  `<rect x="${CHART_X}" y="${GRID_TOP}" width="${CHART_W}" height="${WEEK_H}" fill="#e2e8f0"/>`
);
for (let w = 0; w < WEEKS; w += 1) {
  const x = dayX(w * 7);
  if (w % 2 === 1) {
    out.push(
      `<rect x="${x}" y="${GRID_TOP + WEEK_H}" width="${7 * DAY_W}" height="${bodyH}" fill="#eef2f7"/>`
    );
  }
  out.push(
    `<text class="week" x="${x + (7 * DAY_W) / 2}" y="${GRID_TOP + 27}">S${w + 1}</text>`
  );
}
for (let w = 0; w <= WEEKS; w += 1) {
  const x = dayX(w * 7);
  out.push(
    `<line x1="${x}" y1="${GRID_TOP}" x2="${x}" y2="${GRID_BOTTOM}" stroke="#94a3b8" stroke-width="1.4"/>`
  );
}

// Lignes de tâches.
let y = GRID_TOP + WEEK_H;
PHASES.forEach((phase) => {
  out.push(
    `<rect x="${PAD}" y="${y}" width="${WIDTH - 2 * PAD}" height="${PHASE_H}" fill="${phase.band}"/>` +
      `<rect x="${PAD}" y="${y}" width="7" height="${PHASE_H}" fill="${phase.stroke}"/>` +
      `<line x1="${PAD}" y1="${y}" x2="${WIDTH - PAD}" y2="${y}" stroke="#cbd5e1" stroke-width="1.4"/>` +
      `<text class="phase" x="${PAD + 22}" y="${y + 31}">${esc(phase.name)}</text>`
  );
  y += PHASE_H;

  phase.items.forEach(([label, start, duration]) => {
    const cy = y + ROW_H / 2;
    out.push(
      `<text class="task" x="${CHART_X - 18}" y="${cy + 6}" text-anchor="end">${esc(label)}</text>`
    );
    out.push(
      `<line x1="${PAD}" y1="${y + ROW_H}" x2="${WIDTH - PAD}" y2="${y + ROW_H}" stroke="#e2e8f0" stroke-width="1"/>`
    );

    if (duration === 0) {
      // Jalon : losange au premier jour de S9, soit après huit semaines pleines.
      const mx = dayX(start);
      out.push(
        `<path d="M${mx} ${cy - 14} L${mx + 14} ${cy} L${mx} ${cy + 14} L${mx - 14} ${cy} Z" fill="${phase.stroke}" stroke="#0f172a" stroke-width="1.5"/>` +
          `<text class="dur" x="${mx - 24}" y="${cy + 5}" fill="#0f172a" text-anchor="end">jalon — fin de S8</text>`
      );
    } else {
      const bx = dayX(start);
      const bw = duration * DAY_W;
      out.push(
        `<rect x="${bx}" y="${cy - BAR_H / 2}" width="${bw}" height="${BAR_H}" rx="6" fill="${phase.fill}" stroke="${phase.stroke}" stroke-width="2"/>` +
          `<text class="dur" x="${bx + bw + 9}" y="${cy + 5}" fill="${phase.stroke}">${duration} j</text>`
      );
    }
    y += ROW_H;
  });
});

out.push(
  `<line x1="${PAD}" y1="${GRID_BOTTOM}" x2="${WIDTH - PAD}" y2="${GRID_BOTTOM}" stroke="#94a3b8" stroke-width="1.4"/>`
);

out.push('</svg>');

const file = path.join(__dirname, '01-gantt.svg');
fs.writeFileSync(file, out.join('\n'), 'utf8');
console.log(`01-gantt.svg  ${WIDTH}x${HEIGHT}  ${rowsTotal} tâches, ${PHASES.length} phases`);
