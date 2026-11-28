// Génère un SVG autonome à partir du diagramme PlantUML local, sans dépendance.
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '02-cas-utilisation.puml'), 'utf8');
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const cases = [...source.matchAll(/usecase "([^"]+)" as (\w+)/g)].map(m => ({id:m[2], label:m[1]}));
const groups = [
  {title:'Accès et administration', color:'#7c3aed', ids:['AUTH','CHAT','USERS','SETTINGS','BACKUP']},
  {title:'Dossier et prise en charge', color:'#0284c7', ids:['PAT','OCR','RDV','QUEUE','PAY']},
  {title:'Consultation et pilotage', color:'#0f766e', ids:['CONSULT','DOC','CAT','STATS','RESEARCH','SUMMARY','REMIND']}
];
const actors = {
 D:{name:'Médecin / administrateur',x:165,y:300,color:'#7c3aed'},
 N:{name:'Infirmier / infirmière',x:165,y:920,color:'#0284c7'},
 R:{name:'Réceptionniste',x:165,y:1530,color:'#d97706'},
 L:{name:'Ollama local',x:1450,y:1300,color:'#0f766e'},
 T:{name:'Déclencheur horaire',x:1450,y:1420,color:'#475569'},
 M:{name:'Meta WhatsApp',x:1450,y:1540,color:'#475569'},
 P:{name:'Patient destinataire',x:1450,y:1660,color:'#475569'}
};
let y=195;
for(const g of groups){g.y=y-48; for(const id of g.ids){const c=cases.find(c=>c.id===id); c.y=y;c.color=g.color;y+=78;} y+=48;}
const out=[`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1840" viewBox="0 0 1600 1840" role="img" aria-labelledby="title desc"><title id="title">MediAssist — diagramme de cas d'utilisation</title><desc id="desc">Acteurs du cabinet, cas d'utilisation et systèmes auxiliaires. Répartition fonctionnelle indicative, permissions configurables.</desc><defs><marker id="extend" markerWidth="12" markerHeight="12" refX="10" refY="6" orient="auto"><path d="M1 1 L10 6 L1 11" fill="none" stroke="#64748b" stroke-width="1.5"/></marker></defs><style>text{font-family:Segoe UI,Arial,sans-serif;fill:#172033}.case{font-size:18px;text-anchor:middle}.actor{font-size:18px;font-weight:600;text-anchor:middle}.link{fill:none;stroke-width:1.6;stroke-opacity:.65}</style><rect width="1600" height="1840" fill="#f8fafc"/><text x="65" y="64" font-size="34" font-weight="700">MediAssist</text><text x="65" y="98" font-size="21" fill="#64748b">Diagramme de cas d’utilisation • Vue fonctionnelle du projet</text><rect x="390" y="125" width="900" height="1565" rx="20" fill="white" stroke="#cbd5e1" stroke-width="2"/><text x="1255" y="153" text-anchor="end" font-size="17" font-weight="700">SYSTÈME MEDIASSIST</text>`];
// Associations conservées depuis le PlantUML ; seules les positions sont calculées ici.
for(const m of source.matchAll(/^(\w+) -- (\w+)$/gm)){
 const a=actors[m[1]], c=cases.find(c=>c.id===m[2]); if(!a||!c)continue;
 const left=a.x<800, x1=left?190:1330, x2=left?520:1160;
 out.push(`<path class="link" stroke="${a.color}" d="M${x1} ${a.y} C${left?340:1320} ${a.y},${left?400:1270} ${c.y},${x2} ${c.y}"/>`);
}
for(const g of groups){
 out.push(`<text x="435" y="${g.y}" font-size="16" font-weight="700" fill="${g.color}">${esc(g.title.toUpperCase())}</text>`);
 for(const id of g.ids){const c=cases.find(c=>c.id===id);out.push(`<ellipse cx="840" cy="${c.y}" rx="320" ry="29" fill="#f8fafc" stroke="${c.color}" stroke-width="1.6"/><text class="case" x="840" y="${c.y+6}">${esc(c.label)}</text>`);}
}
// Extension facultative : flèche de l'extension OCR vers le cas patient.
const py=cases.find(c=>c.id==='PAT').y, oy=cases.find(c=>c.id==='OCR').y;
out.push(`<path d="M1160 ${oy} H1210 V${py} H1160" fill="none" stroke="#64748b" stroke-dasharray="6 5" marker-end="url(#extend)"/><text x="1225" y="${(py+oy)/2}" font-size="14" transform="rotate(90 1225 ${(py+oy)/2})">«extend»</text>`);
for(const a of Object.values(actors)){
 const x=a.x,y=a.y;
 const left=x<800, width=left?250:220;
 if(left){
  out.push(`<g stroke="${a.color}" stroke-width="2.5" fill="none"><circle cx="${x}" cy="${y-45}" r="13" fill="#f8fafc"/><path d="M${x} ${y-32} V${y+3} M${x-24} ${y-17} H${x+24} M${x} ${y+3} L${x-22} ${y+29} M${x} ${y+3} L${x+22} ${y+29}"/></g><text class="actor" x="${x}" y="${y+55}">${esc(a.name)}</text>`);
 } else {
  out.push(`<rect x="${x-width/2}" y="${y-32}" width="${width}" height="64" rx="10" fill="white" stroke="${a.color}" stroke-width="2.5"/><text class="actor" x="${x}" y="${y+6}">${esc(a.name)}</text>`);
 }
}
out.push(`<rect x="65" y="1730" width="1470" height="80" rx="12" fill="#e2e8f0"/><text x="85" y="1757" font-size="16">Triangle vide : héritage vers l’acteur parent • «extend» : préremplissage CIN facultatif</text><text x="85" y="1785" font-size="16">Le médecin hérite de l’infirmier ; l’infirmier hérite du réceptionniste. Le médecin est aussi administrateur.</text></svg>`);
fs.writeFileSync(path.join(__dirname,'02-cas-utilisation.svg'),out.join('\n'),'utf8');
console.log(`SVG créé : ${cases.length} cas d'utilisation, ${Object.keys(actors).length} acteurs.`);
