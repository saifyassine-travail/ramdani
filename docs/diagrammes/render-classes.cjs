// Rend les deux diagrammes de classes Mermaid en SVG autonomes.
// Les positions sont réglées pour garder les classes lisibles dans une image imprimable.
const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const specs = [
  {
    file:'03-classes-generales', title:'MediAssist — diagramme de classes général',
    rows:[
      ['User','ParametresUtilisateur','ClosedDay','BackupLog'],
      ['Message','Patient','Appointment','CaseDescription'],
      ['Certificate','PatientDocument','CompteRendu','ResearchCase'],
      ['Analysis','DemandeAnalyse','LignePrescription','Medicament'],
      [null,null,null,'StockItem']
    ],
    color:{User:'#7c3aed',ParametresUtilisateur:'#7c3aed',ClosedDay:'#7c3aed',BackupLog:'#7c3aed',Message:'#7c3aed',Patient:'#0284c7',Appointment:'#0284c7',CaseDescription:'#0284c7',Certificate:'#0284c7',PatientDocument:'#0284c7',CompteRendu:'#0284c7',ResearchCase:'#64748b',Analysis:'#0f766e',DemandeAnalyse:'#0f766e',LignePrescription:'#0f766e',Medicament:'#0f766e',StockItem:'#d97706'}
  },
  {
    file:'05-classes-medicaments', title:'MediAssist — classes de la partie médicaments',
    rows:[
      ['Patient','Appointment','LignePrescription','Medicament'],
      ['LaboratoireReference','ClasseTherapeutiqueReference','MedicamentReference','CompositionReference'],
      ['SubstanceReference','RegimeAMO','RapprochementRemboursement','RemboursementReference'],
      [null,null,null,'StockItem']
    ],
    color:{Patient:'#0284c7',Appointment:'#0284c7',LignePrescription:'#0f766e',Medicament:'#0f766e',LaboratoireReference:'#7c3aed',ClasseTherapeutiqueReference:'#7c3aed',MedicamentReference:'#7c3aed',CompositionReference:'#7c3aed',SubstanceReference:'#7c3aed',RegimeAMO:'#d97706',RapprochementRemboursement:'#d97706',RemboursementReference:'#d97706',StockItem:'#64748b'}
  }
];
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const width=1900, cardW=380, x0=40, gapX=85, y0=145, gapY=105;
for(const spec of specs){
 const cardH=spec.file==='03-classes-generales'?290:450;
 const md=fs.readFileSync(path.join(root,spec.file+'.md'),'utf8');
 const mermaid=md.match(/```mermaid\s*([\s\S]*?)```/)[1];
 const classes=new Map([...mermaid.matchAll(/class (\w+) \{([\s\S]*?)\n    \}/g)].map(m=>[m[1],m[2].trim().split(/\r?\n/).map(x=>x.trim())]));
 const links=[...mermaid.matchAll(/^    (\w+) "([^"]+)" (--|\.\.>) "([^"]+)" (\w+) : ([^\r\n]+)/gm)].map(m=>({from:m[1],fromCard:m[2],kind:m[3],toCard:m[4],to:m[5],label:m[6]}));
 const height=y0+spec.rows.length*(cardH+gapY)+30;
 const pos={}; spec.rows.forEach((row,r)=>row.forEach((name,c)=>{if(name)pos[name]={x:x0+c*(cardW+gapX),y:y0+r*(cardH+gapY)};}));
 for(const name of classes.keys())if(!pos[name])throw Error(`Position manquante : ${name}`);
 const svg=[`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title"><title id="title">${esc(spec.title)}</title><style>text{font-family:Segoe UI,Arial,sans-serif;fill:#172033}.card{fill:white;stroke-width:2}.line{fill:none;stroke:#94a3b8;stroke-width:2;stroke-opacity:.75}.dash{stroke-dasharray:7 6}.cardtitle{fill:white}</style><rect width="${width}" height="${height}" fill="#f8fafc"/><text x="40" y="68" font-size="36" font-weight="700">${esc(spec.title)}</text><text x="42" y="105" font-size="19" fill="#64748b">Classes, attributs essentiels et relations du code source</text>`];
 // Dessiner les liens en arrière-plan pour préserver la lisibilité des cartes.
 for(const link of links){
  const a=pos[link.from],b=pos[link.to];if(!a||!b)throw Error(`Lien inconnu : ${link.from} -> ${link.to}`);
  let x1,y1,x2,y2;
  if(Math.abs(b.x-a.x)>=Math.abs(b.y-a.y)){
   const forward=b.x>a.x; x1=a.x+(forward?cardW:0); x2=b.x+(forward?0:cardW);y1=a.y+cardH/2;y2=b.y+cardH/2;
  }else{
   const down=b.y>a.y; x1=a.x+cardW/2;x2=b.x+cardW/2;y1=a.y+(down?cardH:0);y2=b.y+(down?0:cardH);
  }
  const midX=(x1+x2)/2,midY=(y1+y2)/2;
  svg.push(`<path class="line ${link.kind==='..>'?'dash':''}" d="M${x1} ${y1} Q${midX} ${midY} ${x2} ${y2}"/>`);
  svg.push(`<rect x="${midX-55}" y="${midY-17}" width="110" height="34" rx="7" fill="#f8fafc" stroke="#e2e8f0"/><text x="${midX}" y="${midY+5}" font-size="14" text-anchor="middle">${esc(link.label)}</text>`);
  svg.push(`<text x="${x1+(x2>x1?8:-8)}" y="${y1-8}" text-anchor="${x2>x1?'start':'end'}" font-size="13">${esc(link.fromCard)}</text><text x="${x2+(x2>x1?-8:8)}" y="${y2-8}" text-anchor="${x2>x1?'end':'start'}" font-size="13">${esc(link.toCard)}</text>`);
 }
 for(const [name,lines] of classes){
  const p=pos[name],color=spec.color[name]||'#475569';
  svg.push(`<rect class="card" x="${p.x}" y="${p.y}" width="${cardW}" height="${cardH}" rx="13" stroke="${color}"/><rect x="${p.x}" y="${p.y}" width="${cardW}" height="50" rx="13" fill="${color}"/><rect x="${p.x}" y="${p.y+38}" width="${cardW}" height="12" fill="${color}"/><text class="cardtitle" x="${p.x+16}" y="${p.y+33}" font-size="21" font-weight="700">${esc(name)}</text>`);
  let ly=p.y+75;
  for(const raw of lines){
   if(raw.startsWith('<<')){svg.push(`<text x="${p.x+16}" y="${ly}" font-size="15" font-style="italic" fill="${color}">${esc(raw)}</text>`);ly+=29;continue;}
   if(ly>p.y+cardH-15)throw Error(`Carte trop petite : ${name}`);
   svg.push(`<text x="${p.x+16}" y="${ly}" font-size="16">${esc(raw)}</text>`);ly+=27;
  }
 }
 svg.push(`</svg>`);
 fs.writeFileSync(path.join(root,spec.file+'.svg'),svg.join('\n'),'utf8');
 console.log(`${spec.file}: ${classes.size} classes, ${links.length} relations`);
}
