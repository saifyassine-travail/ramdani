// Prépare une version HTML imprimable du chapitre LaTeX, sans dépendance externe.
const fs = require('node:fs');
const path = require('node:path');

const dir = __dirname;
const source = fs.readFileSync(path.join(dir, 'ch02-conception.tex'), 'utf8');
const escapeHtml = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const svgForLabel = {
  'fig:uc-accueil': '../../diagrammes/fig-uc-01-accueil-dossier.svg',
  'fig:uc-soins': '../../diagrammes/fig-uc-02-soins-consultation.svg',
  'fig:uc-admin': '../../diagrammes/fig-uc-03-administration-cabinet.svg',
  'fig:seq-compte': '../../diagrammes/08-sequence-07-creation-d-un-compte-de-l-equipe.svg',
  'fig:seq-reset': '../../diagrammes/08-sequence-08-reinitialisation-du-mot-de-passe-parcours-propose.svg',
};

const figures = [];
let content = source.replace(/^%.*\r?\n/gm, '');
content = content.replace(/\\begin\{figure\}\[H\]\\centering([\s\S]*?)\\end\{figure\}/g, (_, block) => {
  const caption = block.match(/\\caption\{([^}]+)\}/)?.[1] || '';
  const label = block.match(/\\label\{([^}]+)\}/)?.[1] || '';
  const png = block.match(/\\includegraphics\[[^\]]*\]\{([^}]+)\}/)?.[1];
  const src = png || svgForLabel[label];
  if (!src) throw new Error(`Figure sans image : ${label}`);
  if (!fs.existsSync(path.resolve(dir, src))) throw new Error(`Image absente : ${src}`);
  figures.push({ src, caption, label });
  return `\n\n@@FIG${figures.length - 1}@@\n\n`;
});
content = content.replaceAll('\\begin{landscape}', '\n\n@@LANDSTART@@\n\n')
  .replaceAll('\\end{landscape}', '\n\n@@LANDEND@@\n\n')
  .replaceAll('\\clearpage', '');
content = content.replace(/^(\\(?:chapter|section|subsection)\{[^}]+\}(?:\\label\{[^}]+\})?)[ \t]*$/gm, '\n\n$1\n\n');

const numbers = Object.fromEntries(figures.map((f, index) => [f.label, `2.${index + 1}`]));
const references = text => text.replace(/\\ref\{([^}]+)\}/g, (_, label) => numbers[label] || '?').replaceAll('~', ' ');
const paragraphs = [];
for (const raw of content.split(/\n\s*\n/)) {
  const item = raw.trim();
  if (!item) continue;
  if (item === '@@LANDSTART@@') { paragraphs.push('<section class="poster-spread">'); continue; }
  if (item === '@@LANDEND@@') { paragraphs.push('</section>'); continue; }
  const fig = item.match(/^@@FIG(\d+)@@$/);
  if (fig) {
    const f = figures[Number(fig[1])];
    const className = f.label === 'fig:conception-cas' ? ' class="portrait-full"' : ['fig:conception-classes', 'fig:conception-resume-propose'].includes(f.label) ? ' class="full-diagram"' : '';
    paragraphs.push(`<figure id="${escapeHtml(f.label)}"${className}><img src="${escapeHtml(f.src)}" alt="${escapeHtml(f.caption)}"><figcaption>Figure ${numbers[f.label]} — ${escapeHtml(f.caption)}</figcaption></figure>`);
    continue;
  }
  const heading = item.match(/^\\(chapter|section|subsection)\{([^}]+)\}(?:\\label\{[^}]+\})?$/);
  if (heading) {
    const tag = { chapter: 'h1', section: 'h2', subsection: 'h3' }[heading[1]];
    paragraphs.push(`<${tag}>${escapeHtml(heading[2])}</${tag}>`);
    continue;
  }
  const joined = references(item.replace(/\s*\n\s*/g, ' '));
  const inline = escapeHtml(joined)
    .replace(/\\texttt\{([^}]+)\}/g, '<code>$1</code>')
    .replace(/\\emph\{([^}]+)\}/g, '<em>$1</em>')
    .replace(/\\textbf\{([^}]+)\}/g, '<strong>$1</strong>')
    .replaceAll('\\,', '&thinsp;')
    .replaceAll('\\_', '_')
    .replaceAll('\\%', '%');
  paragraphs.push(`<p>${inline}</p>`);
}

const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>MediAssist — Chapitre 2 : Conception et modélisation</title>
<style>
@page { size: A4; margin: 25mm; @top-left { content: "Rapport PFA — MediAssist"; font: 9pt 'Times New Roman',serif; color: #28374b; } @top-right { content: "CONCEPTION ET MODÉLISATION"; font: 8pt 'Times New Roman',serif; color: #536174; } @bottom-center { content: counter(page); font: 10pt 'Times New Roman',serif; color: #28374b; } }
@page poster { size: A4 landscape; margin: 18mm; @top-left { content: "Rapport PFA — MediAssist"; font: 9pt 'Times New Roman',serif; color: #28374b; } @top-right { content: "CONCEPTION ET MODÉLISATION"; font: 8pt 'Times New Roman',serif; color: #536174; } @bottom-center { content: counter(page); font: 10pt 'Times New Roman',serif; color: #28374b; } }
* { box-sizing: border-box; }
html { color: #1e2733; background: white; }
body { margin: 0; font: 12pt/1.5 'Times New Roman', Times, serif; }
h1,h2,h3 { break-after: avoid; }
main h1 { color: #1f3a6e; font-size: 30pt; line-height: 1.18; margin: 16mm 0 10mm; }
main h1::before { content: "Chapitre 2"; display: block; font-size: 19pt; margin-bottom: 4mm; }
h2 { color: #1f3a6e; font-size: 17pt; margin: 11mm 0 4mm; }
h3 { color: #1e2733; font-size: 14pt; margin: 8mm 0 3mm; }
p { margin: 0 0 4mm; text-align: justify; orphans: 3; widows: 3; }
figure { margin: 5mm 0 9mm; text-align: center; break-inside: avoid; }
figure img { display: block; max-width: 100%; max-height: 190mm; width: auto; height: auto; margin: 0 auto; object-fit: contain; }
figure figcaption { margin-top: 3mm; color: #28374b; font: 10pt/1.3 'Times New Roman',serif; }
section.poster-spread { page: poster; break-before: page; break-after: page; }
section.poster-spread figure { margin: 0 0 5mm; }
section.poster-spread figure img { width: 100%; max-height: 150mm; }
section.poster-spread:has(figure[id="fig:conception-resume-propose"]) figure img { max-height: 75mm; }
section.poster-spread:has(figure[id="fig:conception-resume-propose"]) p { margin: 0 auto 4mm; font-size: 10pt; line-height: 1.38; }
section.poster-spread:has(figure[id="fig:conception-resume-propose"]) p:first-of-type { border-top: 1px solid #cbd7e2; padding-top: 5mm; }
figure.portrait-full { break-before: page; break-after: page; }
figure.portrait-full img { max-height: 210mm; }
code { font: 0.94em Consolas, 'Courier New', monospace; color: #174d6d; }
figure:has(img[src$='.svg']) img { max-height: 175mm; }
figure:has(img[src*='fig-cas-usage']) img { max-height: 220mm; }
@media print { body { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
</style></head><body>
<main>${paragraphs.join('\n')}</main></body></html>`;
const output = path.join(dir, 'ch02-conception-print.html');
fs.writeFileSync(output, html, 'utf8');
console.log(output);
