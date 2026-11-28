// Schémas du chapitre 2 : boîtes pastel et relations orthogonales.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const out = path.join(__dirname, 'figures');
const chrome = process.env.CHROME_BIN || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profile = path.join(__dirname, '.chrome-schema-render');
const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
function box(x,y,w,h,lines,tone='pink') {
  const fills={pink:'#f6d4d4',blue:'#d8e8f6',yellow:'#fff0c9',green:'#dcebd9',lilac:'#e8dff6'};
  const values=Array.isArray(lines)?lines:[lines];
  const first=y+h/2-(values.length-1)*15+8;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${fills[tone]}" stroke="#242424" stroke-width="2.2"/>`+
    values.map((v,i)=>`<text x="${x+w/2}" y="${first+i*30}" text-anchor="middle" class="boxText">${esc(v)}</text>`).join('');
}
function link(d,label='',x=0,y=0,dashed=false) {
  return `<path d="${d}" fill="none" stroke="#242424" stroke-width="2.3"${dashed?' stroke-dasharray="7 6"':''} marker-end="url(#arrow)"/>`+
    (label?`<text x="${x}" y="${y}" text-anchor="middle" class="linkText">${esc(label)}</text>`:'');
}
function wire(d) { return `<path d="${d}" fill="none" stroke="#242424" stroke-width="2.3"/>`; }
function diagram(height,parts) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${height}" viewBox="0 0 1200 ${height}">
  <defs><marker id="arrow" markerWidth="12" markerHeight="10" refX="11" refY="5" orient="auto"><path d="M1 1 L11 5 L1 9 Z" fill="#242424"/></marker></defs>
  <style>.boxText{font-family:Arial,Helvetica,sans-serif;font-size:24px;fill:#202020}.linkText{font-family:Arial,Helvetica,sans-serif;font-size:18px;fill:#202020;paint-order:stroke;stroke:#fff;stroke-width:7px;stroke-linejoin:round}</style>
  <rect width="1200" height="${height}" fill="#fff"/>${parts.join('')}</svg>`;
}
const diagrams={
  'vue-ensemble-espaces':diagram(590,[
    wire('M600 250 V195 H155 M600 195 H1025'),
    wire('M600 335 V395 H155 M600 395 H1025'),
    link('M155 195 V140'),link('M445 195 V140'),link('M735 195 V140'),link('M1025 195 V140'),
    link('M155 395 V450'),link('M445 395 V450'),link('M735 395 V450'),link('M1025 395 V450'),
    box(25,50,260,90,['Comptes et','authentification'],'blue'),
    box(315,50,260,90,['Rendez-vous et','file d’attente'],'green'),
    box(605,50,260,90,['Dossier patient','longitudinal'],'yellow'),
    box(895,50,260,90,['Consultation et','prescription'],'lilac'),
    box(475,250,250,85,'MediAssist','pink'),
    box(25,450,260,90,['Documents','imprimables'],'blue'),
    box(315,450,260,90,['Référentiel','médicaments (AMO)'],'green'),
    box(605,450,260,90,['Suivi financier, stock','et statistiques'],'yellow'),
    box(895,450,260,90,['Résumé IA et rappels','WhatsApp'],'lilac')]),
  'schema-dossier-patient':diagram(390,[
    link('M300 185 H385 V100 H470','visites',390,88),
    link('M300 185 H385 V270 H470','certificats',392,257),
    link('M750 100 H875','0..1',812,86),
    link('M175 225 V350 H1025 V310','lien logique',680,340,true),
    box(45,145,255,80,'Patient'),box(470,60,280,80,'Rendez-vous','blue'),
    box(470,230,280,80,'Certificat','yellow'),box(875,60,280,80,'Description clinique','green'),
    box(875,230,280,80,'Document déposé','lilac')]),
  'schema-visite':diagram(385,[
    link('M280 192 H430','1 à 0..*',350,177),
    link('M720 192 H790 V76 H880','date / état',795,62),
    link('M720 192 H880','clinique',802,180),
    link('M720 192 H790 V308 H880','finances',800,296),
    box(30,152,250,80,'Patient'),box(430,152,290,80,'Rendez-vous','blue'),
    box(880,36,285,80,'Parcours du jour','green'),box(880,152,285,80,'Données cliniques','yellow'),
    box(880,268,285,80,'Suivi financier','lilac')]),
  'schema-prescriptions':diagram(385,[
    link('M295 190 H370 V100 H440','0..*',370,85),
    link('M295 190 H370 V280 H440','0..*',370,267),
    link('M740 100 H865','produit',803,85),
    link('M740 280 H865','examen',803,266),
    box(35,150,260,80,'Rendez-vous'),
    box(440,60,300,80,['Ligne de prescription','numéro d’ordonnance'],'blue'),
    box(440,240,300,80,['Demande d’analyse','numéro de demande'],'blue'),
    box(865,60,290,80,'Médicament','green'),box(865,240,290,80,'Analyse','yellow')]),
  'schema-comptes':diagram(390,[
    link('M295 190 H365 V90 H440','0..1 réglages',370,76),
    link('M295 190 H440','0..* échanges',366,177),
    link('M295 190 H365 V290 H440','0..* fermetures',370,277),
    link('M735 190 H865','masquage',800,176),
    box(35,150,260,80,'Compte du personnel'),box(440,50,295,80,'Paramètres du cabinet','blue'),
    box(440,150,295,80,'Messages','green'),box(440,250,295,80,'Jours de fermeture','yellow'),
    box(865,150,290,80,'Suppression pour soi','lilac')]),
  'schema-medicaments':diagram(370,[
    link('M305 185 H465','ref. ou nom',385,169),
    link('M765 185 H835 V85 H900','régimes',843,72),
    link('M765 185 H835 V285 H900','groupes',842,272),
    box(35,145,270,80,'Catalogue du cabinet'),box(465,145,300,80,'Fiche nationale','blue'),
    box(900,45,265,80,'Prise en charge AMO','green'),box(900,245,265,80,'Équivalents','yellow')]),
  'schema-abip-calcul':diagram(390,[
    link('M290 195 H350 V100 H400'),
    link('M290 195 H350 V290 H400'),
    link('M610 100 H675'),link('M885 100 H950'),
    link('M610 290 H675'),link('M885 290 H950'),
    box(30,150,260,90,['ABIP 15 MG','PPV = base : 372 DH']),
    box(400,60,210,80,'70 %','blue'),box(675,60,210,80,['Remboursé','260,40 DH'],'green'),
    box(950,60,220,80,['Reste à charge','111,60 DH'],'yellow'),
    box(400,250,210,80,'100 %','blue'),box(675,250,210,80,['Remboursé','372,00 DH'],'green'),
    box(950,250,220,80,['Reste à charge','0,00 DH'],'yellow')]),
  'schema-securite-acces':diagram(345,[
    link('M250 110 H340'),
    link('M560 110 H640'),
    link('M840 110 H900'),
    link('M740 150 V270 H900','à étendre',815,256,true),
    box(30,70,220,80,'Personnel'),
    box(340,70,220,80,'Connexion','blue'),
    box(640,70,200,80,['Jeton','et rôle'],'green'),
    box(900,70,270,80,['Comptes, messages','et paramètres'],'green'),
    box(900,230,270,80,['Dossiers, visites','et documents'],'yellow')]),
};
fs.mkdirSync(out,{recursive:true});
for(const [name,markup] of Object.entries(diagrams)){
  const svgPath=path.join(out,`${name}.svg`),pngPath=path.join(out,`${name}.png`);
  const height=Number(markup.match(/height="(\d+)"/)[1]);
  const htmlPath=path.join(out,`${name}.render.html`);
  fs.writeFileSync(svgPath,markup,'utf8');
  fs.writeFileSync(htmlPath,`<!doctype html><meta charset="utf-8"><style>html,body{margin:0;width:1200px;height:${height}px;overflow:hidden;background:white}svg{display:block}</style>${markup}`,'utf8');
  const url=`file:///${htmlPath.replaceAll('\\','/')}`;
  const result=spawnSync(chrome,['--headless=new','--disable-gpu','--no-sandbox','--no-first-run',`--user-data-dir=${profile}`,
    `--window-size=1200,${height}`,`--screenshot=${pngPath}`,url],{encoding:'utf8',timeout:30000});
  if(result.status!==0||!fs.existsSync(pngPath))throw new Error(`Échec de rendu ${name}: ${result.stderr||result.stdout}`);
  fs.unlinkSync(htmlPath);
  console.log(`${name}.png`);
}
