// Construit le rapport PFA complet (front matter + 3 chapitres + conclusion
// générale + bibliographie) en HTML puis l'imprime en PDF via Chrome headless.
// Aucune dépendance LaTeX. Les figures sont résolues dans l'ordre :
//   captures/ · chap1/ · chap2/ · chap2/figures/ · chap3/ · chap3/figures/
//   · ../diagrammes/
// Compteurs : chapitre arabe, section/figure/tableau par chapitre (3.1, 3.2…).
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const dir = __dirname;
const chrome = process.env.CHROME_BIN || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SEARCH = ['captures', 'chap1', 'chap2', 'chap2/figures', 'chap3', 'chap3/figures', '../diagrammes'];
const resolveFigure = rel => {
  for (const base of SEARCH) {
    const p = path.resolve(dir, base, rel);
    if (fs.existsSync(p)) return path.relative(dir, p).replaceAll('\\', '/');
  }
  return null;
};

// Ordre des fichiers à inclure, et s'ils sont numérotés (arabe) ou non (front/back).
const SOURCES = [
  { file: 'chapitres/00-remerciements.tex', kind: 'front' },
  { file: 'chapitres/00-resumes.tex', kind: 'front' },
  { file: 'chapitres/00-introduction.tex', kind: 'front' },
  { file: 'chapitres/ch01-presentation.tex', kind: 'numbered', num: 1 },
  { file: 'chapitres/ch02-conception.tex', kind: 'numbered', num: 2 },
  { file: 'chapitres/ch03-donnees-pilotage.tex', kind: 'numbered', num: 3 },
  { file: 'chapitres/99-conclusion-generale.tex', kind: 'back' },
];

const esc = t => t.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

// ── Pré-passe : collecte des libellés pour \ref ─────────────────────
const labelMap = {}; // label → "3.4" (figure/table) ou "3" (chapter) ou "3.2" (section)
const srcTexts = SOURCES.map(s => fs.readFileSync(path.join(dir, s.file), 'utf8').replace(/^%.*\r?\n/gm, ''));

SOURCES.forEach((src, idx) => {
  const text = srcTexts[idx];
  const chapNum = src.kind === 'numbered' ? src.num : null;
  let secCount = 0, figCount = 0, tabCount = 0;
  // Chaque \section (arabe) incrémente ; même pour les chapitres non numérotés on
  // numérote localement pour que les \ref{sec:...} internes aient une forme.
  const tokens = [];
  const re = /\\(chapter|section|subsection|begin\{figure\}|begin\{table\})[^\n]*/g;
  let m;
  while ((m = re.exec(text)) !== null) tokens.push({ kind: m[1], pos: m.index });
  for (const t of tokens) {
    const after = text.slice(t.pos, t.pos + 800);
    const labMatch = after.match(/\\label\{([^}]+)\}/);
    if (t.kind === 'chapter') {
      if (chapNum !== null) {
        secCount = 0; figCount = 0; tabCount = 0;
        if (labMatch) labelMap[labMatch[1]] = String(chapNum);
      }
    } else if (t.kind === 'section' && chapNum !== null) {
      secCount++;
      if (labMatch) labelMap[labMatch[1]] = `${chapNum}.${secCount}`;
    } else if (t.kind.startsWith('begin{figure}') && chapNum !== null) {
      figCount++;
      // Label peut être dans tout le bloc figure, pas seulement 800 car.
      const end = text.indexOf('\\end{figure}', t.pos);
      const block = text.slice(t.pos, end);
      const lab2 = block.match(/\\label\{([^}]+)\}/);
      if (lab2) labelMap[lab2[1]] = `${chapNum}.${figCount}`;
    } else if (t.kind.startsWith('begin{table}') && chapNum !== null) {
      tabCount++;
      const end = text.indexOf('\\end{table}', t.pos);
      const block = text.slice(t.pos, end);
      const lab2 = block.match(/\\label\{([^}]+)\}/);
      if (lab2) labelMap[lab2[1]] = `${chapNum}.${tabCount}`;
    }
  }
});

// ── Formatage d'un texte en ligne ───────────────────────────────────
function inlineFmt(raw) {
  let s = raw.replace(/\s*\n\s*/g, ' ');
  // références
  s = s.replace(/\\ref\{([^}]+)\}/g, (_, l) => labelMap[l] || '?');
  s = s.replaceAll('~', ' ');
  s = esc(s);
  // Arabe d'abord — sinon \textbf{\RL{...}} est mal découpé.
  // \RL et \textarabic admettent un niveau d'imbrication (\emph{…}) dans leur contenu.
  s = s.replace(/\\textarabic\{((?:[^{}]|\{[^}]*\})*)\}/g, '<span lang="ar" dir="rtl">$1</span>');
  s = s.replace(/\\RL\{((?:[^{}]|\{[^}]*\})*)\}/g, '<span dir="rtl">$1</span>');
  s = s
    .replace(/\\code\{([^}]+)\}/g, '<code>$1</code>')
    .replace(/\\texttt\{([^}]+)\}/g, '<code>$1</code>')
    .replace(/\\emph\{([^}]+)\}/g, '<em>$1</em>')
    .replace(/\\textbf\{((?:[^{}]|\{[^}]*\})+)\}/g, '<strong>$1</strong>')
    .replace(/\\textit\{([^}]+)\}/g, '<em>$1</em>')
    .replace(/\\textsuperscript\{([^}]+)\}/g, '<sup>$1</sup>')
    .replace(/\\url\{([^}]+)\}/g, '<a href="$1">$1</a>')
    .replace(/\\footnote\{([^}]+)\}/g, '<sup class="fn">($1)</sup>')
    .replaceAll('\\,', '&thinsp;')
    .replaceAll('\\_', '_')
    .replaceAll('\\%', '%')
    .replaceAll('\\&', '&amp;')
    .replaceAll('\\#', '#')
    .replaceAll('\\$', '$')
    .replaceAll('---', '&mdash;')
    .replaceAll('--', '&ndash;');
  return s;
}

// ── Conversion d'un fichier source en blocs HTML ────────────────────
function convertSource(src, text) {
  const chapNum = src.kind === 'numbered' ? src.num : null;
  // Extraction des figures et tableaux.
  const figures = [];
  text = text.replace(/\\begin\{figure\}\[H\]\s*\\centering([\s\S]*?)\\end\{figure\}/g, (_, block) => {
    const caption = block.match(/\\caption\{([^}]+)\}/)?.[1] || '';
    const label = block.match(/\\label\{([^}]+)\}/)?.[1] || '';
    const inc = block.match(/\\includegraphics\[[^\]]*\]\{([^}]+)\}/)?.[1];
    if (!inc) return '';
    const resolved = resolveFigure(inc);
    figures.push({ src: resolved, caption, label });
    return `\n\n@@FIG${figures.length - 1}@@\n\n`;
  });
  // Variante landscape : \begin{landscape}\begin{figure}...\end{figure}\end{landscape}
  text = text.replace(/\\begin\{figure\}\[H\]([\s\S]*?)\\end\{figure\}/g, (_, block) => {
    const caption = block.match(/\\caption\{([^}]+)\}/)?.[1] || '';
    const label = block.match(/\\label\{([^}]+)\}/)?.[1] || '';
    const inc = block.match(/\\includegraphics\[[^\]]*\]\{([^}]+)\}/)?.[1];
    if (!inc) return '';
    const resolved = resolveFigure(inc);
    figures.push({ src: resolved, caption, label });
    return `\n\n@@FIG${figures.length - 1}@@\n\n`;
  });

  const tables = [];
  text = text.replace(/\\begin\{table\}\[H\]\s*\\centering([\s\S]*?)\\end\{table\}/g, (_, block) => {
    const caption = block.match(/\\caption\{([^}]+)\}/)?.[1] || '';
    const label = block.match(/\\label\{([^}]+)\}/)?.[1] || '';
    const body = block.match(/\\begin\{tabularx\}\{[^}]*\}\{(?:[^{}]|\{[^}]*\})*\}([\s\S]*?)\\end\{tabularx\}/)?.[1] || '';
    const rows = body.split('\\\\').map(r => r.replace(/\\(toprule|midrule|bottomrule)/g, '').replace(/\\addlinespace(?:\[[^\]]*\])?/g, '').trim()).filter(Boolean).map(r => r.split('&').map(c => c.trim()));
    tables.push({ caption, label, rows });
    return `\n\n@@TAB${tables.length - 1}@@\n\n`;
  });

  // Supprime les environnements de mise en page.
  text = text.replaceAll('\\begin{landscape}', '').replaceAll('\\end{landscape}', '').replaceAll('\\clearpage', '').replaceAll('\\cleardoublepage', '').replaceAll('\\phantomsection', '');
  text = text.replace(/\\addcontentsline\{[^}]*\}\{[^}]*\}\{[^}]*\}/g, '');
  // Environnement arabe → marque chaque paragraphe à part (le bloc englobe
  // plusieurs \n\n, donc un simple START/END ne survit pas au découpage).
  text = text.replace(/\\begin\{otherlanguage\*\}\{arabic\}([\s\S]*?)\\end\{otherlanguage\*\}/g, (_, c) => {
    const body = c.replaceAll('\\begin{flushright}', '').replaceAll('\\end{flushright}', '').trim();
    return '\n\n' + body.split(/\n\s*\n/).map(p => '@@ARPAR@@' + p.trim() + '@@ARPAREND@@').join('\n\n') + '\n\n';
  });
  text = text.replaceAll('\\begin{flushright}', '').replaceAll('\\end{flushright}', '');

  // Isole les titres pour les transformer en balises HTML.
  // La capture admet UN niveau d'accolades imbriquées (\textarabic{…} dans le titre).
  text = text.replace(/^(\\(?:chapter\*?|section\*?|subsection\*?)\{(?:[^{}]|\{[^}]*\})*\}(?:\\label\{[^}]+\})?)[ \t]*$/gm, '\n\n$1\n\n');
  // Listes itemize.
  text = text.replace(/\\begin\{itemize\}\[[^\]]*\]([\s\S]*?)\\end\{itemize\}/g, (_, c) => '\n\n@@ULSTART@@' + c.replace(/\\item\s+/g, '@@LI@@') + '@@ULEND@@\n\n');
  text = text.replace(/\\begin\{itemize\}([\s\S]*?)\\end\{itemize\}/g, (_, c) => '\n\n@@ULSTART@@' + c.replace(/\\item\s+/g, '@@LI@@') + '@@ULEND@@\n\n');
  text = text.replace(/\\begin\{enumerate\}\[[^\]]*\]([\s\S]*?)\\end\{enumerate\}/g, (_, c) => '\n\n@@OLSTART@@' + c.replace(/\\item\s+/g, '@@LI@@') + '@@OLEND@@\n\n');
  // thebibliography traité à part.
  text = text.replace(/\\begin\{thebibliography\}\{[^}]*\}([\s\S]*?)\\end\{thebibliography\}/g, (_, body) => {
    const items = body.split('\\bibitem').slice(1).map(it => it.replace(/^\{[^}]*\}/, '').trim());
    return '\n\n@@BIBSTART@@' + items.map(i => '@@BI@@' + i).join('') + '@@BIBEND@@\n\n';
  });

  // Nettoyage : commandes de longueur, espacements, booktabs, etc.
  text = text.replace(/\\setlength\{[^}]*\}\{[^}]*\}/g, '');
  text = text.replace(/\\vspace\{[^}]*\}/g, '');
  text = text.replace(/\\smallskip|\\medskip|\\bigskip|\\addlinespace(?:\[[^\]]*\])?/g, '');
  text = text.replace(/\\renewcommand\{[^}]*\}\{[^}]*\}/g, '');
  text = text.replace(/\\hfill/g, '');
  text = text.replace(/\\noindent/g, '');
  text = text.replace(/\\ldots/g, '…');
  // Citation \begin{quote}…\end{quote} → <blockquote>
  text = text.replace(/\\begin\{quote\}([\s\S]*?)\\end\{quote\}/g, (_, c) => '\n\n@@QUOTESTART@@' + c.trim() + '@@QUOTEEND@@\n\n');

  const blocks = [];
  for (const raw of text.split(/\n\s*\n/)) {
    const item = raw.trim();
    if (!item) continue;
    let m;
    if ((m = item.match(/^@@FIG(\d+)@@$/))) {
      const f = figures[Number(m[1])];
      const num = labelMap[f.label];
      const prefix = num ? `Figure&nbsp;${num}` : 'Figure';
      if (!f.src) { blocks.push(`<figure class="missing"><div class="miss">[Image manquante]</div><figcaption>${prefix} &mdash; ${esc(f.caption)}</figcaption></figure>`); continue; }
      blocks.push(`<figure><img src="${esc(f.src)}" alt="${esc(f.caption)}"><figcaption>${prefix} &mdash; ${esc(f.caption)}</figcaption></figure>`);
      continue;
    }
    if ((m = item.match(/^@@TAB(\d+)@@$/))) {
      const t = tables[Number(m[1])];
      const num = labelMap[t.label];
      const prefix = num ? `Tableau&nbsp;${num}` : 'Tableau';
      const head = t.rows[0].map(c => `<th>${inlineFmt(c)}</th>`).join('');
      const body = t.rows.slice(1).map(r => `<tr>${r.map(c => `<td>${inlineFmt(c)}</td>`).join('')}</tr>`).join('');
      blocks.push(`<figure class="tbl"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table><figcaption>${prefix} &mdash; ${esc(t.caption)}</figcaption></figure>`);
      continue;
    }
    if ((m = item.match(/^\\chapter\*?\{((?:[^{}]|\{[^}]*\})*)\}(?:\\label\{[^}]+\})?$/))) {
      const title = inlineFmt(m[1]);
      if (src.kind === 'numbered') {
        blocks.push(`<section class="chapter-opening"><div class="ch-number">Chapitre ${src.num}</div><h1 class="chapter-title">${title}</h1></section>`);
      } else {
        blocks.push(`<section class="chapter-opening front"><h1 class="chapter-title">${title}</h1></section>`);
      }
      continue;
    }
    if ((m = item.match(/^\\section\*?\{((?:[^{}]|\{[^}]*\})*)\}(?:\\label\{[^}]+\})?$/))) {
      blocks.push(`<h2>${inlineFmt(m[1])}</h2>`);
      continue;
    }
    if ((m = item.match(/^\\subsection\*?\{((?:[^{}]|\{[^}]*\})*)\}(?:\\label\{[^}]+\})?$/))) {
      blocks.push(`<h3>${inlineFmt(m[1])}</h3>`);
      continue;
    }
    // Listes et biblio : traitement spécifique.
    if (item.includes('@@ULSTART@@') || item.includes('@@OLSTART@@')) {
      let out = item
        .replace(/@@ULSTART@@/g, '<ul>').replace(/@@ULEND@@/g, '</ul>')
        .replace(/@@OLSTART@@/g, '<ol>').replace(/@@OLEND@@/g, '</ol>');
      // Divise les @@LI@@ en <li>…</li>
      out = out.replace(/@@LI@@([\s\S]*?)(?=@@LI@@|<\/(?:ul|ol)>)/g, (_, body) => `<li>${inlineFmt(body.trim())}</li>`);
      blocks.push(out);
      continue;
    }
    if (item.includes('@@BIBSTART@@')) {
      const body = item.replace(/@@BIBSTART@@|@@BIBEND@@/g, '');
      const items = body.split('@@BI@@').filter(Boolean);
      const lis = items.map(i => `<li>${inlineFmt(i.trim())}</li>`).join('');
      blocks.push(`<ol class="biblio">${lis}</ol>`);
      continue;
    }
    if (item.startsWith('@@QUOTESTART@@') && item.endsWith('@@QUOTEEND@@')) {
      const inside = item.slice('@@QUOTESTART@@'.length, -'@@QUOTEEND@@'.length).trim();
      blocks.push(`<blockquote>${inlineFmt(inside)}</blockquote>`);
      continue;
    }
    if (item.startsWith('@@ARPAR@@') && item.endsWith('@@ARPAREND@@')) {
      const inside = item.slice('@@ARPAR@@'.length, -'@@ARPAREND@@'.length).trim();
      blocks.push(`<p lang="ar" dir="rtl" class="arabic">${inlineFmt(inside)}</p>`);
      continue;
    }
    blocks.push(`<p>${inlineFmt(item)}</p>`);
  }
  return blocks.join('\n');
}

const parts = SOURCES.map((src, idx) => convertSource(src, srcTexts[idx]));
// Ajout de la bibliographie à la fin.
const biblioText = fs.readFileSync(path.join(dir, 'bibliographie.tex'), 'utf8').replace(/^%.*\r?\n/gm, '');
parts.push(convertSource({ kind: 'back', file: 'bibliographie.tex' }, biblioText));

const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>Rapport PFA — MediAssist</title>
<style>
@page { size: A4; margin: 24mm; @top-left { content: "Rapport PFA — MediAssist"; font: 9pt 'Times New Roman',serif; color: #28374b; } @bottom-center { content: counter(page); font: 10pt 'Times New Roman',serif; color: #28374b; } }
* { box-sizing: border-box; }
html { color: #1e2733; background: white; }
body { margin: 0; font: 12pt/1.5 'Times New Roman', Times, 'Segoe UI', serif; }
.titlepage { height: 265mm; display: flex; flex-direction: column; align-items: center; text-align: center; padding: 20mm 10mm; break-after: page; }
.titlepage h1 { font-size: 36pt; color: #1f3a6e; margin: 20mm 0 4mm; letter-spacing: 1px; }
.titlepage h2 { font-size: 18pt; font-weight: normal; margin: 0 0 20mm; color: #1e2733; }
.titlepage .inst { font-size: 14pt; font-weight: bold; margin-bottom: 4mm; }
.titlepage .year { font-size: 12pt; color: #536174; margin-bottom: 30mm; }
.titlepage .meta { font-size: 13pt; margin-top: 10mm; line-height: 2; }
.titlepage .rule { border-top: 1.2pt solid #1f3a6e; border-bottom: 1.2pt solid #1f3a6e; padding: 6mm 0; width: 70%; margin: 0 auto; }
.chapter-opening { break-before: page; padding-top: 10mm; margin-bottom: 8mm; }
.chapter-opening.front { padding-top: 6mm; }
.chapter-opening .ch-number { color: #1f3a6e; font-weight: bold; font-size: 18pt; margin-bottom: 4mm; }
.chapter-title { color: #1f3a6e; font-size: 28pt; margin: 0 0 8mm; line-height: 1.18; font-weight: bold; }
h1, h2, h3 { break-after: avoid; }
h2 { color: #1f3a6e; font-size: 16pt; margin: 10mm 0 4mm; font-weight: bold; }
h3 { color: #1e2733; font-size: 13pt; margin: 7mm 0 3mm; font-weight: bold; }
p { margin: 0 0 4mm; text-align: justify; orphans: 3; widows: 3; }
ul, ol { margin: 0 0 4mm 6mm; padding: 0 0 0 4mm; }
li { margin-bottom: 1.6mm; text-align: justify; }
ol.biblio { font-size: 11pt; line-height: 1.45; }
ol.biblio li { margin-bottom: 3.2mm; }
figure { margin: 5mm 0 9mm; text-align: center; break-inside: avoid; }
figure img { display: block; max-width: 100%; max-height: 180mm; width: auto; height: auto; margin: 0 auto; object-fit: contain; }
figure figcaption { margin-top: 2.5mm; color: #28374b; font: 10pt/1.3 'Times New Roman',serif; }
figure.tbl { margin: 6mm 0 9mm; }
figure.missing { padding: 8mm; border: 1pt dashed #a33; }
figure.missing .miss { color: #a33; font-style: italic; }
table { width: 100%; border-collapse: collapse; font-size: 11pt; }
table th { text-align: left; border-bottom: 1.4pt solid #1f3a6e; padding: 2.4mm 3mm; color: #1f3a6e; }
table td { border-bottom: 0.5pt solid #cbd7e2; padding: 2.2mm 3mm; vertical-align: top; }
table tr:last-child td { border-bottom: 1.2pt solid #1f3a6e; }
code { font: 0.94em Consolas, 'Courier New', monospace; color: #174d6d; }
blockquote { margin: 4mm 6mm 6mm; padding: 2mm 5mm; border-left: 3pt solid #cbd7e2; color: #28374b; font-style: italic; }
a { color: #174d6d; text-decoration: none; }
.arabic { font-family: 'Segoe UI', 'Traditional Arabic', 'Noto Naskh Arabic', serif; font-size: 13pt; line-height: 1.9; direction: rtl; text-align: right; }
.arabic p { text-align: right; }
sup.fn { color: #536174; font-size: 0.75em; }
@media print { body { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
</style></head><body>
<section class="titlepage">
  <div class="inst">École Normale Supérieure de l'Enseignement<br>Technique de Mohammedia (ENSET)</div>
  <div class="year">Cycle d'ingénieur — Année universitaire 2026 / 2027</div>
  <div class="rule"><div style="font-size:14pt;color:#536174;letter-spacing:1px;">RAPPORT DE PROJET DE FIN D'ANNÉE</div></div>
  <h1>MediAssist</h1>
  <h2>Application web de gestion de cabinet médical</h2>
  <div class="meta">
    <strong>Réalisé par :</strong> Saif Yassine TOUIL<br>
    <strong>Encadré par :</strong> ………………………………<br>
    <strong>Période :</strong> ………………………………
  </div>
</section>
${parts.join('\n')}
</body></html>`;

const htmlPath = path.join(dir, 'rapport-mediassist-print.html');
fs.writeFileSync(htmlPath, html, 'utf8');

const pdfPath = path.join(dir, 'rapport-mediassist.pdf');
const profile = path.join(dir, '.chrome-rapport-pdf');
const url = `file:///${htmlPath.replaceAll('\\', '/')}`;
const r = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
  `--user-data-dir=${profile}`, '--no-pdf-header-footer', `--print-to-pdf=${pdfPath}`, url],
  { encoding: 'utf8', timeout: 90000 });
if (!fs.existsSync(pdfPath)) throw new Error(`Échec de l'impression PDF : ${r.stderr || r.stdout}`);
console.log(`HTML : ${htmlPath}`);
console.log(`PDF  : ${pdfPath}`);
console.log(`Labels indexés : ${Object.keys(labelMap).length}`);
