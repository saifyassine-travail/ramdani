// Une seule définition de chaque relation alimente le SVG et le fichier draw.io.
const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const W = 2050;
const H = 1330;
const xml = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const n = (id,label,x,y,color='#2563eb',subtitle='') => ({id,label,x,y,w:260,h:78,color,subtitle});
const e = (from,to,a,b,label,dashed=false) => ({from,to,a,b,label,dashed});
const diagrams = [
 {name:'03-classes-generales',title:'MediAssist — classes principales',panels:[
   {x:30,y:140,w:1510,h:690,label:'Dossier patient et consultation',fill:'#eff6ff',stroke:'#bfdbfe'},
   {x:30,y:855,w:1510,h:390,label:'Comptes et communication',fill:'#f5f3ff',stroke:'#ddd6fe'},
   {x:1570,y:140,w:440,h:1105,label:'Données indépendantes',fill:'#f8fafc',stroke:'#cbd5e1'}],
  nodes:[
   n('Patient','Patient',90,340),n('Appointment','Rendez-vous / consultation',445,340),
   n('Certificate','Certificat',90,560),n('PatientDocument','Document patient',445,695),
   n('CaseDescription','Description clinique',825,210),n('CompteRendu','Compte rendu',825,340),
   n('LignePrescription','Ligne de prescription',825,490,'#0f766e','appointment_medicament'),
   n('DemandeAnalyse','Demande d’analyse',825,655,'#0f766e','appointment_analyse'),
   n('Medicament','Médicament',1195,490,'#0f766e'),n('Analysis','Analyse',1195,655,'#0f766e'),
   n('User','Compte du cabinet',90,1020,'#7c3aed','User'),
   n('ParametresUtilisateur','Paramètres utilisateur',445,915,'#7c3aed','table user_settings'),
   n('Message','Message',445,1070,'#7c3aed'),n('BackupLog','Sauvegarde',825,915,'#7c3aed'),
   n('ClosedDay','Jour de fermeture',825,1140,'#7c3aed'),
   n('StockItem','Article en stock',1650,350,'#64748b','sans lien médicament'),
   n('ResearchCase','Cas de recherche',1650,570,'#64748b','hors dossier patient')],
  edges:[
   e('Patient','Appointment','1','0..*','possède'),e('Patient','Certificate','1','0..*','reçoit'),
   e('Patient','PatientDocument','1','0..*','contient'),
   e('Appointment','CaseDescription','1','0..*','décrit (hasOne*)'),
   e('Appointment','CompteRendu','1','0..*','documente'),
   e('Appointment','LignePrescription','1','0..*','prescrit'),
   e('LignePrescription','Medicament','0..*','1','référence'),
   e('Appointment','DemandeAnalyse','1','0..*','demande'),
   e('DemandeAnalyse','Analysis','0..*','1','référence'),
   e('User','ParametresUtilisateur','1','0..1','configure'),
   e('User','Message','1','0..*','sender_id'),
   e('User','Message','1','0..*','receiver_id'),
   e('User','BackupLog','1','0..*','lance'),
   e('User','ClosedDay','1','0..*','crée')],
  foot:'* CaseDescription : hasOne dans Eloquent, mais pas de contrainte UNIQUE vérifiée sur ID_RV. Les cardinalités reflètent les clés et le code.'},
 {name:'05-classes-medicaments',title:'MediAssist — classes des médicaments',panels:[
   {x:30,y:140,w:1580,h:300,label:'Prescription et catalogue du cabinet',fill:'#ecfdf5',stroke:'#a7f3d0'},
   {x:30,y:470,w:1980,h:740,label:'Référentiel national med_ref (tables SQL, sans modèles Eloquent)',fill:'#f5f3ff',stroke:'#ddd6fe'}],
  nodes:[
   n('Patient','Patient',70,255),n('Appointment','Rendez-vous',390,255),
   n('LignePrescription','Ligne d’ordonnance',710,255,'#0f766e','appointment_medicament'),
   n('Medicament','Médicament local',1040,255,'#0f766e','medicaments'),
   n('StockItem','Article en stock',1690,255,'#64748b','stock_items : indépendant'),
   n('MedicamentReference','Médicament national',1040,575,'#7c3aed','med_ref.medicament'),
   n('LaboratoireReference','Laboratoire',1430,525,'#7c3aed','med_ref.laboratory'),
   n('ClasseTherapeutiqueReference','Classe thérapeutique',1430,655,'#7c3aed','med_ref.therapeutic_class'),
   n('CompositionReference','Composition',1040,835,'#7c3aed','med_ref.medicament_substance'),
   n('SubstanceReference','Substance',1430,835,'#7c3aed','med_ref.substance'),
   n('RapprochementRemboursement','Rapprochement AMO',710,755,'#d97706','med_ref.medicament_remboursement'),
   n('RegimeAMO','Régime AMO',390,755,'#d97706','med_ref.regime'),
   n('RemboursementReference','Remboursement publié',710,1030,'#d97706','med_ref.remboursement')],
  edges:[
   e('Patient','Appointment','1','0..*','possède'),
   e('Appointment','LignePrescription','1','0..*','contient'),
   e('LignePrescription','Medicament','0..*','1','référence'),
   e('Medicament','MedicamentReference','0..*','0..1','ref_id facultatif',true),
   e('MedicamentReference','LaboratoireReference','0..*','0..1','laboratory_id'),
   e('MedicamentReference','ClasseTherapeutiqueReference','0..*','0..1','therapeutic_class_id'),
   e('MedicamentReference','CompositionReference','1','0..*','composé de'),
   e('CompositionReference','SubstanceReference','0..*','1','substance_id'),
   e('MedicamentReference','RapprochementRemboursement','1','0..*','medicament_id'),
   e('RegimeAMO','RapprochementRemboursement','1','0..*','régime'),
   e('RegimeAMO','RemboursementReference','1','0..*','publie'),
   e('RapprochementRemboursement','RemboursementReference','0..*','0..1','régime + EAN13',true)],
  foot:'ref_id et le rapprochement régime + EAN13 sont des liens logiques. Aucun lien entre StockItem et Medicament n’existe dans les tables.'}
];
function anchor(a,b){
 const ax=a.x+a.w/2,ay=a.y+a.h/2,bx=b.x+b.w/2,by=b.y+b.h/2;
 if(Math.abs(bx-ax)>Math.abs(by-ay)*0.8)return bx>ax?[[a.x+a.w,ay],[b.x,by]]:[[a.x,ay],[b.x+b.w,by]];
 return by>ay?[[ax,a.y+a.h],[bx,b.y]]:[[ax,a.y],[bx,b.y+b.h]];
}
for(const d of diagrams){
 const map=new Map(d.nodes.map(x=>[x.id,x]));
 const svg=[`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="title"><title id="title">${xml(d.title)}</title><style>text{font-family:Segoe UI,Arial,sans-serif;fill:#172033}.panel{stroke-width:2}.node{fill:#fff;stroke-width:2.5}.edge{fill:none;stroke:#64748b;stroke-width:2}.dash{stroke-dasharray:8 6}</style><rect width="${W}" height="${H}" fill="#f8fafc"/><text x="45" y="68" font-size="36" font-weight="700">${xml(d.title)}</text><text x="47" y="104" font-size="19" fill="#475569">Une boîte = une classe ou table ; les étiquettes des liens indiquent les cardinalités.</text>`];
 const cells=[];
 for(const p of d.panels){
  svg.push(`<rect class="panel" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="18" fill="${p.fill}" stroke="${p.stroke}"/><text x="${p.x+20}" y="${p.y+33}" font-size="20" font-weight="700">${xml(p.label)}</text>`);
  cells.push(`<mxCell id="panel${cells.length}" value="${xml(p.label)}" style="rounded=1;whiteSpace=wrap;html=1;fillColor=${p.fill};strokeColor=${p.stroke};fontStyle=1;align=left;verticalAlign=top;spacingLeft=18;spacingTop=10;" vertex="1" parent="1"><mxGeometry x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" as="geometry"/></mxCell>`);
 }
 for(const link of d.edges){
  const a=map.get(link.from),b=map.get(link.to);if(!a||!b)throw Error(`Lien invalide ${link.from} -> ${link.to}`);
  const [p,q]=anchor(a,b),mx=(p[0]+q[0])/2,my=(p[1]+q[1])/2;
  const x1=p[0],y1=p[1],x2=q[0],y2=q[1];
  const horizontal=Math.abs(x2-x1)>Math.abs(y2-y1)*0.8;
  const duplicate=link.from==='User'&&link.to==='Message';
  const duplicateShift=duplicate?(link.label==='sender_id'?-14:14):0;
  const special=link.from==='User'&&link.to==='ClosedDay';
  const route=special?`M${x1} ${y1} L390 ${y1} L390 ${y2} L${x2} ${y2}`:`M${x1} ${y1} Q${mx} ${my+duplicateShift*3} ${x2} ${y2}`;
  svg.push(`<path class="edge ${link.dashed?'dash':''}" d="${route}"/>`);
  const relationText=`${link.label} · ${link.a} → ${link.b}`;
  const labW=Math.min(310,Math.max(140,relationText.length*8+20));
  let lx=special?610:(horizontal?mx:mx+83);
  let ly=special?1200:(horizontal?my-58:my+duplicateShift);
  if(link.from==='Appointment'&&link.to==='CaseDescription'){lx=665;ly=260;}
  if(link.from==='Appointment'&&link.to==='DemandeAnalyse'){lx=640;ly=520;}
  if(link.from==='User'&&link.to==='ParametresUtilisateur'){lx=350;ly=930;}
  if(link.from==='User'&&link.to==='BackupLog'){lx=765;ly=1040;}
  if(duplicate){lx=590;ly=link.label==='sender_id'?1015:1050;}
  if(link.from==='MedicamentReference'&&link.to==='LaboratoireReference'){lx=1800;ly=565;}
  if(link.from==='MedicamentReference'&&link.to==='ClasseTherapeutiqueReference'){lx=1800;ly=685;}
  if(link.from==='RegimeAMO'&&link.to==='RemboursementReference'){lx=530;ly=940;}
  if(link.from==='RapprochementRemboursement'&&link.to==='RemboursementReference'){lx=955;ly=940;}
  svg.push(`<rect x="${lx-labW/2}" y="${ly-15}" width="${labW}" height="30" rx="7" fill="#fff" stroke="#cbd5e1"/><text x="${lx}" y="${ly+5}" font-size="15" text-anchor="middle">${xml(relationText)}</text>`);
  cells.push(`<mxCell id="edge${cells.length}" value="${xml(link.label+' ['+link.a+' → '+link.b+']')}" style="edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=none;startArrow=none;strokeColor=#64748b;strokeWidth=2;${link.dashed?'dashed=1;':''}fontSize=13;labelBackgroundColor=#ffffff;" edge="1" parent="1" source="${link.from}" target="${link.to}"><mxGeometry relative="1" as="geometry"/></mxCell>`);
 }
 for(const node of d.nodes){
  svg.push(`<rect class="node" x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="12" stroke="${node.color}"/><rect x="${node.x}" y="${node.y}" width="7" height="${node.h}" rx="3" fill="${node.color}"/><text x="${node.x+20}" y="${node.y+32}" font-size="18" font-weight="700">${xml(node.label)}</text>${node.subtitle?`<text x="${node.x+20}" y="${node.y+58}" font-size="14" fill="#64748b">${xml(node.subtitle)}</text>`:''}`);
  cells.push(`<mxCell id="${node.id}" value="${xml(node.label+(node.subtitle?'<br>'+node.subtitle:''))}" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#ffffff;strokeColor=${node.color};strokeWidth=2;fontSize=17;fontStyle=1;align=center;verticalAlign=middle;" vertex="1" parent="1"><mxGeometry x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" as="geometry"/></mxCell>`);
 }
 svg.push(`<text x="48" y="1290" font-size="17" fill="#475569">${xml(d.foot)}</text></svg>`);
 cells.push(`<mxCell id="note" value="${xml(d.foot)}" style="text;html=1;whiteSpace=wrap;strokeColor=none;fillColor=none;fontSize=15;fontColor=#475569;align=left;verticalAlign=middle;" vertex="1" parent="1"><mxGeometry x="45" y="1260" width="1940" height="45" as="geometry"/></mxCell>`);
 fs.writeFileSync(path.join(root,d.name+'.svg'),svg.join('\n'),'utf8');
 const diagram=`<mxfile host="app.diagrams.net" modified="2026-11-04T00:00:00.000Z" agent="Codex" version="24.7.17"><diagram id="${d.name}" name="${xml(d.title)}"><mxGraphModel dx="${W}" dy="${H}" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="${W}" pageHeight="${H}" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel></diagram></mxfile>`;
 fs.writeFileSync(path.join(root,d.name+'.drawio'),diagram,'utf8');
 console.log(`${d.name}: ${d.nodes.length} boîtes, ${d.edges.length} relations`);
}
