const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const esc = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const write = (name, value) => fs.writeFileSync(path.join(root,name),value,'utf8');

// Le diagramme de cas d'utilisation fourni possède deux généralisations d'acteurs.
const usecase = fs.readFileSync(path.join(root,'02-cas-utilisation.svg'),'utf8');
const inheritance = `<g fill="none" stroke="#64748b" stroke-width="2.4"><path d="M95 505 V800"/><path d="M95 1120 V1410"/></g><g fill="#f8fafc" stroke="#64748b" stroke-width="2.4"><path d="M95 480 L82 505 L108 505 Z"/><path d="M95 1095 L82 1120 L108 1120 Z"/></g>`;
write('02-cas-utilisation-jury.svg',usecase.replace('</svg>',`${inheritance}</svg>`));

function svg(W,H,title,inner){return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><title>${esc(title)}</title><style>text{font-family:Arial,Segoe UI,sans-serif}</style><rect width="100%" height="100%" fill="#ffffff"/>${inner}</svg>`;}
function text(x,y,value,size=24,weight=400,fill='#203047'){return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}">${esc(value)}</text>`;}

// Cartes de lecture pour le jury : parcours et responsabilités.
const flowSteps=[['01','Dossier patient','Identité, antécédents et contacts'],['02','Rendez-vous','Date, type et place dans la journée'],['03','Préparation','Accueil, file et constantes'],['04','Consultation','Diagnostic et décisions du médecin'],['05','Documents','Ordonnance, analyses, certificat'],['06','Suivi','Paiement, historique et rappel']];
let flow=text(65,85,'Le parcours du patient dans MediAssist',38,700);
flowSteps.forEach((s,i)=>{const x=65+(i%3)*570,y=145+Math.floor(i/3)*230,c=['#1f8d89','#2b7ca8','#385d9e','#6e54aa','#ad568c','#ba7950'][i];flow+=`<rect x="${x}" y="${y}" width="505" height="165" rx="18" fill="#f8fbfd" stroke="${c}" stroke-width="3"/><circle cx="${x+54}" cy="${y+54}" r="31" fill="${c}"/>${text(x+35,y+63,s[0],24,700,'#fff')}${text(x+105,y+61,s[1],29,700)}${text(x+35,y+115,s[2],20)}`;if(i!==2&&i!==5)flow+=`<path d="M${x+507} ${y+80}h48" stroke="#a6b4c4" stroke-width="3" marker-end="url(#arrow)"/>`;});
flow=`<defs><marker id="arrow" markerWidth="12" markerHeight="10" refX="10" refY="5" orient="auto"><path d="M1 1L11 5L1 9" fill="none" stroke="#a6b4c4" stroke-width="2"/></marker></defs>${flow}<path d="M1580 340v30H170v22" fill="none" stroke="#a6b4c4" stroke-width="3" marker-end="url(#arrow)"/>`;
write('fig-parcours-jury.svg',svg(1800,645,'Parcours du patient',flow));

let roles=text(65,78,'Qui intervient à chaque étape ?',38,700);
const rows=[['Réceptionniste','#d97706','Dossier, rendez-vous, accueil, paiement'],['Infirmier / infirmière','#0284c7','Accueil et préparation, file, constantes'],['Médecin / administrateur','#7c3aed','Consultation, prescriptions, pilotage et comptes']];
rows.forEach((r,i)=>{const y=135+i*150;roles+=`<rect x="65" y="${y}" width="1660" height="116" rx="15" fill="#f8fafc" stroke="${r[1]}" stroke-width="2"/><rect x="65" y="${y}" width="345" height="116" rx="15" fill="${r[1]}"/>${text(92,y+69,r[0],25,700,'#fff')}${text(445,y+67,r[2],24)}`;});
roles+=text(70,620,'Le médecin reprend aussi les tâches infirmières et celles de l’accueil.',23,600);
write('fig-roles-jury.svg',svg(1800,680,'Responsabilités du cabinet',roles));

const puml=fs.readFileSync(path.join(root,'06-classes-generales-detaille.puml'),'utf8');
const classNames=['Patient','Appointment','CaseDescription','Certificate','PatientDocument','LignePrescription','Medicament','DemandeAnalyse','Analysis','User','UserSettings','Message','MessageDeletion','ClosedDay','StockItem','ActivityLog','AppNotification','BackupLog','CompteRendu','ResearchCase','CustomDocument'];
const cls={};
for(const name of classNames){const m=puml.match(new RegExp(`class ${name} <<([^>]+)>> \\{([\\s\\S]*?)\\n  \\}`));if(!m)throw Error(`Classe absente : ${name}`);cls[name]={tag:m[1],lines:m[2].split(/\r?\n/).map(x=>x.trim()).filter(x=>x.startsWith('+')).map(x=>x.slice(2).replaceAll('\\n',' '))};}
const panels=[
 {id:'dossier',title:'Dossier patient et consultation',color:'#2868a5',W:1970,H:1480,items:[['Patient',55,120,550],['Appointment',650,120,660],['CaseDescription',1350,120,565],['Certificate',55,950,550],['PatientDocument',650,950,660]]},
 {id:'prescription',title:'Prescription et catalogues du cabinet',color:'#0e877e',W:1970,H:1480,items:[['LignePrescription',55,120,600],['Medicament',710,120,630],['DemandeAnalyse',55,890,600],['Analysis',710,890,630]]},
 {id:'comptes',title:'Comptes, configuration et communication',color:'#8052ad',W:1970,H:1480,items:[['User',55,120,825],['UserSettings',935,120,920],['Message',55,920,680],['MessageDeletion',785,920,520],['ClosedDay',1355,920,500]]},
 {id:'autonomes',title:'Suivi et données autonomes',color:'#64748b',W:2550,H:1480,items:[['StockItem',55,120,570],['ActivityLog',680,120,570],['AppNotification',1305,120,570],['BackupLog',1930,120,565],['CompteRendu',55,875,570],['ResearchCase',680,875,570],['CustomDocument',1305,875,570]]}
];
function card(name,x,y,w,color){const c=cls[name], lineH=28, h=100+c.lines.length*lineH;let result=`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="#fff" stroke="#6e7b88" stroke-width="2"/><rect x="${x}" y="${y}" width="${w}" height="72" rx="8" fill="#e8ebee"/>${text(x+20,y+31,name,25,700)}${text(x+20,y+58,`«${c.tag}»`,17,400,'#5e6d7c')}`;c.lines.forEach((line,i)=>{let shortened=line.length>Math.floor(w/14)?line.slice(0,Math.floor(w/14)-2)+'…':line;result+=text(x+19,y+103+i*lineH,shortened,18);});return result;}
function link(x1,y1,x2,y2,label,tx,ty){return `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="#6b7886" stroke-width="3" fill="none" marker-end="url(#carr)"/><rect x="${tx-5}" y="${ty-25}" width="${Math.max(135,label.length*11)}" height="34" rx="5" fill="#fff" stroke="#d3dbe4"/>${text(tx,ty,label,18)}`;}
function panel(p){let out=`<defs><marker id="carr" markerWidth="12" markerHeight="10" refX="10" refY="5" orient="auto"><path d="M1 1L11 5L1 9" fill="none" stroke="#6b7886" stroke-width="2"/></marker></defs><rect x="18" y="18" width="${p.W-36}" height="${p.H-36}" rx="18" fill="#fafbfd" stroke="${p.color}" stroke-width="3"/><rect x="18" y="18" width="${p.W-36}" height="75" rx="18" fill="#e9edf1"/>${text(55,70,p.title,35,700)}`;
 if(p.id==='dossier')out+=link(605,380,650,380,'1 → 0..*',610,355)+link(1310,380,1350,380,'1 → 0..1',1312,355)+link(330,860,330,950,'1 → 0..*',350,916)+link(610,800,900,950,'1 → 0..*',700,856);
 if(p.id==='prescription')out+=link(655,330,710,330,'0..* → 1',665,302)+link(655,1040,710,1040,'0..* → 1',665,1010);
 if(p.id==='comptes')out+=link(880,350,935,350,'1 → 0..1',865,320)+link(430,800,430,920,'1 → 0..*',455,875)+link(735,1040,785,1040,'1 → 0..*',720,1010)+link(820,810,1600,920,'1 → 0..*',1200,850);
 p.items.forEach(([name,x,y,w])=>out+=card(name,x,y,w,p.color));return svg(p.W,p.H,p.title,out);}
for(const p of panels)write(`fig-classes-${p.id}-jury.svg`,panel(p));
// Vue complète : les quatre domaines du diagramme fourni sont conservés.
const cols=[{p:panels[0],x:0,y:0},{p:panels[1],x:1970,y:0},{p:panels[2],x:0,y:1480},{p:panels[3],x:1970,y:1480}];
let full=text(45,70,'MediAssist — classes métier principales',49,700);
for(const {p,x,y} of cols){const b64=Buffer.from(panel(p)).toString('base64');full+=`<image x="${x+25}" y="${y+105}" width="${p.W}" height="${p.H}" href="data:image/svg+xml;base64,${b64}"/>`;}
full+=`<path d="M1330 410 H2050" fill="none" stroke="#4b6074" stroke-width="4"/><rect x="1570" y="374" width="180" height="38" rx="6" fill="#fff"/>${text(1580,400,'1 → 0..*',24)}`;
full+=`<path d="M1330 520 H1950 V1150 H2050" fill="none" stroke="#4b6074" stroke-width="4"/><rect x="1580" y="1070" width="220" height="38" rx="6" fill="#fff"/>${text(1590,1097,'1 → 0..*',24)}`;
write('fig-classes-generales-jury.svg',svg(4600,3250,'Classes métier principales',full));

// Schéma de lecture des relations les plus importantes.
const relationNodes=[['Patient',90,145,'#2868a5'],['Rendez-vous / consultation',670,145,'#2868a5'],['Détails cliniques',1290,145,'#2868a5'],['Ligne de prescription',670,445,'#0e877e'],['Médicament',1290,445,'#0e877e'],['Demande d’analyse',670,695,'#0e877e'],['Analyse',1290,695,'#0e877e']];
let rel=text(65,80,'Comment lire les relations entre classes ?',39,700);
for(const [name,x,y,c] of relationNodes){rel+=`<rect x="${x}" y="${y}" width="440" height="95" rx="12" fill="#fff" stroke="${c}" stroke-width="3"/>${text(x+18,y+58,name,25,700)}`;}
const lines=[[530,192,670,192,'1 dossier → plusieurs visites'],[1110,192,1290,192,'une visite → détails cliniques'],[900,240,900,445,'une visite → plusieurs lignes'],[1110,492,1290,492,'une ligne → un médicament'],[1110,742,1290,742,'une demande → une analyse']];
for(const [x1,y1,x2,y2,label] of lines){rel+=`<path d="M${x1} ${y1}L${x2} ${y2}" stroke="#8794a3" stroke-width="3" fill="none" marker-end="url(#rarr)"/>`;}
rel+=`<path d="M690 240 H625 V742 H670" stroke="#8794a3" stroke-width="3" fill="none" marker-end="url(#rarr)"/>`;
rel+=`<defs><marker id="rarr" markerWidth="12" markerHeight="10" refX="10" refY="5" orient="auto"><path d="M1 1L11 5L1 9" fill="none" stroke="#8794a3" stroke-width="2"/></marker></defs>`;
rel+=text(565,125,'1 → 0..*',22,700)+text(1150,125,'1 → 0..1',22,700)+text(930,355,'1 → 0..*',22,700)+text(1150,430,'0..* → 1',22,700)+text(470,630,'1 → 0..*',22,700)+text(1150,680,'0..* → 1',22,700);
rel+=text(85,925,'Un trait montre un lien ; les multiplicités précisent combien d’éléments peuvent être liés.',23);
write('fig-relations-classes-jury.svg',svg(1850,1000,'Relations entre classes',rel));

console.log('Diagrammes jury générés.');
