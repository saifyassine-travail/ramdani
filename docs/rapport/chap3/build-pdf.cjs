// Prépare une version HTML imprimable du chapitre 3 puis l'imprime en PDF
// via Chrome headless — sans dépendance LaTeX. Gère figures et tableaux.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const dir = __dirname;
const chrome = process.env.CHROME_BIN || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const source = fs.readFileSync(path.join(dir, 'ch03-donnees-pilotage.tex'), 'utf8');
const escapeHtml = t => t.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

let content = source.replace(/^%.*\r?\n/gm, '');

// ── Figures ─────────────────────────────────────────────────────────
const figures = [];
content = content.replace(/\\begin\{figure\}\[H\]\\centering([\s\S]*?)\\end\{figure\}/g, (_, block) => {
  const caption = block.match(/\\caption\{([^}]+)\}/)?.[1] || '';
  const label = block.match(/\\label\{([^}]+)\}/)?.[1] || '';
  const png = block.match(/\\includegraphics\[[^\]]*\]\{([^}]+)\}/)?.[1];
  if (!png || !fs.existsSync(path.resolve(dir, png))) throw new Error(`Image absente : ${label}`);
  figures.push({ src: png, caption, label });
  return `\n\n@@FIG${figures.length - 1}@@\n\n`;
});

// ── Tableaux ────────────────────────────────────────────────────────
const tables = [];
content = content.replace(/\\begin\{table\}\[H\]\\centering([\s\S]*?)\\end\{table\}/g, (_, block) => {
  const caption = block.match(/\\caption\{([^}]+)\}/)?.[1] || '';
  const label = block.match(/\\label\{([^}]+)\}/)?.[1] || '';
  // Le spec de colonnes peut contenir des accolades imbriquées (@{}) : on les saute.
  const body = block.match(/\\begin\{tabularx\}\{[^}]*\}\{(?:[^{}]|\{[^}]*\})*\}([\s\S]*?)\\end\{tabularx\}/)?.[1] || '';
  const rows = body.split('\\\\')
    .map(r => r.replace(/\\(toprule|midrule|bottomrule)/g, '').trim())
    .filter(Boolean)
    .map(r => r.split('&').map(c => c.trim()));
  tables.push({ caption, label, rows });
  return `\n\n@@TAB${tables.length - 1}@@\n\n`;
});

content = content.replace(/^(\\(?:chapter|section|subsection)\{[^}]+\}(?:\\label\{[^}]+\})?)[ \t]*$/gm, '\n\n$1\n\n');

// Numérotation : figures 3.x, tableaux 3.x (compteurs séparés).
const figNum = Object.fromEntries(figures.map((f, i) => [f.label, `3.${i + 1}`]));
const tabNum = Object.fromEntries(tables.map((t, i) => [t.label, `3.${i + 1}`]));
const refs = text => text.replace(/\\ref\{([^}]+)\}/g, (_, l) => figNum[l] || tabNum[l] || '?').replaceAll('~', ' ');

const inlineFmt = raw => {
  let s = refs(raw.replace(/\s*\n\s*/g, ' '));
  s = escapeHtml(s)
    .replace(/\\code\{([^}]+)\}/g, '<code>$1</code>')
    .replace(/\\texttt\{([^}]+)\}/g, '<code>$1</code>')
    .replace(/\\emph\{([^}]+)\}/g, '<em>$1</em>')
    .replace(/\\textbf\{([^}]+)\}/g, '<strong>$1</strong>')
    .replaceAll('\\,', '&thinsp;')
    .replaceAll('\\_', '_')
    .replaceAll('\\%', '%')
    .replaceAll('\\&', '&amp;')
    .replaceAll('---', '&mdash;')
    .replaceAll('--', '&ndash;');
  return s;
};

const htmlTable = t => {
  const head = t.rows[0].map(c => `<th>${inlineFmt(c)}</th>`).join('');
  const body = t.rows.slice(1).map(r => `<tr>${r.map(c => `<td>${inlineFmt(c)}</td>`).join('')}</tr>`).join('');
  return `<figure class="tbl"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>` +
    `<figcaption>Tableau ${tabNum[t.label]} — ${escapeHtml(t.caption)}</figcaption></figure>`;
};

const blocks = [];
for (const raw of content.split(/\n\s*\n/)) {
  const item = raw.trim();
  if (!item) continue;
  let m;
  if ((m = item.match(/^@@FIG(\d+)@@$/))) {
    const f = figures[Number(m[1])];
    blocks.push(`<figure id="${escapeHtml(f.label)}"><img src="${escapeHtml(f.src)}" alt="${escapeHtml(f.caption)}"><figcaption>Figure ${figNum[f.label]} — ${escapeHtml(f.caption)}</figcaption></figure>`);
    continue;
  }
  if ((m = item.match(/^@@TAB(\d+)@@$/))) { blocks.push(htmlTable(tables[Number(m[1])])); continue; }
  if ((m = item.match(/^\\(chapter|section|subsection)\{([^}]+)\}(?:\\label\{[^}]+\})?$/))) {
    const tag = { chapter: 'h1', section: 'h2', subsection: 'h3' }[m[1]];
    blocks.push(`<${tag}>${inlineFmt(m[2])}</${tag}>`);
    continue;
  }
  blocks.push(`<p>${inlineFmt(item)}</p>`);
}

const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>MediAssist — Chapitre 3 : Référentiel médicamenteux, pilotage et paramétrage</title>
<style>
@page { size: A4; margin: 25mm; @top-left { content: "Rapport PFA — MediAssist"; font: 9pt 'Times New Roman',serif; color: #28374b; } @top-right { content: "DONNÉES ET PILOTAGE"; font: 8pt 'Times New Roman',serif; color: #536174; } @bottom-center { content: counter(page); font: 10pt 'Times New Roman',serif; color: #28374b; } }
* { box-sizing: border-box; }
html { color: #1e2733; background: white; }
body { margin: 0; font: 12pt/1.5 'Times New Roman', Times, serif; }
h1,h2,h3 { break-after: avoid; }
main h1 { color: #1f3a6e; font-size: 30pt; line-height: 1.18; margin: 16mm 0 10mm; }
main h1::before { content: "Chapitre 3"; display: block; font-size: 19pt; margin-bottom: 4mm; }
h2 { color: #1f3a6e; font-size: 17pt; margin: 11mm 0 4mm; }
h3 { color: #1e2733; font-size: 14pt; margin: 8mm 0 3mm; }
p { margin: 0 0 4mm; text-align: justify; orphans: 3; widows: 3; }
figure { margin: 5mm 0 9mm; text-align: center; break-inside: avoid; }
figure img { display: block; max-width: 100%; max-height: 200mm; width: auto; height: auto; margin: 0 auto; object-fit: contain; }
figure figcaption { margin-top: 3mm; color: #28374b; font: 10pt/1.3 'Times New Roman',serif; }
figure.tbl { margin: 6mm 0 9mm; }
table { width: 100%; border-collapse: collapse; font-size: 11pt; }
table th { text-align: left; border-bottom: 1.4pt solid #1f3a6e; padding: 2.4mm 3mm; color: #1f3a6e; }
table td { border-bottom: 0.5pt solid #cbd7e2; padding: 2.2mm 3mm; vertical-align: top; }
table td:last-child, table th:last-child { text-align: right; }
table tr:last-child td { border-bottom: 1.2pt solid #1f3a6e; }
code { font: 0.94em Consolas, 'Courier New', monospace; color: #174d6d; }
@media print { body { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
</style></head><body>
<main>${blocks.join('\n')}</main></body></html>`;

const htmlPath = path.join(dir, 'ch03-donnees-pilotage-print.html');
fs.writeFileSync(htmlPath, html, 'utf8');

const pdfPath = path.join(dir, 'ch03-donnees-pilotage.pdf');
const profile = path.join(dir, '.chrome-chap3-pdf');
const url = `file:///${htmlPath.replaceAll('\\', '/')}`;
const r = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
  `--user-data-dir=${profile}`, '--no-pdf-header-footer', `--print-to-pdf=${pdfPath}`, url],
  { encoding: 'utf8', timeout: 60000 });
if (!fs.existsSync(pdfPath)) throw new Error(`Échec de l'impression PDF : ${r.stderr || r.stdout}`);
console.log(`${figures.length} figures, ${tables.length} tableaux`);
console.log(pdfPath);
