const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const write = (name, svg) => fs.writeFileSync(path.join(root,name),svg,'utf8');
const svg = (w,h,title,body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><title>${esc(title)}</title><style>text{font-family:Arial,Segoe UI,sans-serif}</style><rect width="100%" height="100%" fill="#fff"/>${body}</svg>`;
const txt=(x,y,value,size=24,weight=400,color='#1e2a44',anchor='start')=>`<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${esc(value)}</text>`;
const wrap=(value,max)=>{const lines=[];let line='';for(const word of value.split(/\s+/)){const next=line?`${line} ${word}`:word;if(next.length>max&&line){lines.push(line);line=word;}else line=next;}if(line)lines.push(line);return lines;};
const multiline=(x,y,value,max,size=22,lineHeight=30,color='#1e2a44')=>wrap(value,max).map((line,i)=>txt(x,y+i*lineHeight,line,size,400,color)).join('');

// Reprise vectorielle du schéma central fourni par l'utilisateur.
let hub=txt(900,60,'MediAssist — vue d’ensemble des espaces de travail',39,700,'#24344d','middle');
const center={x:700,y:354,w:400,h:138};
const nodes=[
 {x:90,y:115,w:370,h:120,label:'Comptes et authentification',to:[center.x+70,center.y]},
 {x:715,y:105,w:370,h:120,label:'Rendez-vous et file d’attente',to:[center.x+200,center.y]},
 {x:1330,y:115,w:370,h:120,label:'Dossier patient longitudinal',to:[center.x+330,center.y]},
 {x:80,y:350,w:370,h:120,label:'Consultation et prescription',to:[center.x,center.y+70]},
 {x:1350,y:350,w:370,h:120,label:'Documents imprimables',to:[center.x+center.w,center.y+70]},
 {x:90,y:615,w:370,h:120,label:'Référentiel médicaments (AMO)',to:[center.x+70,center.y+center.h]},
 {x:715,y:625,w:370,h:120,label:'Suivi financier, stock et statistiques',to:[center.x+200,center.y+center.h]},
 {x:1330,y:615,w:370,h:120,label:'Résumé IA et rappels WhatsApp',to:[center.x+330,center.y+center.h]},
];
for(const n of nodes){const sx=n.x+n.w/2,sy=n.y+n.h/2;hub+=`<path d="M${sx} ${sy}L${n.to[0]} ${n.to[1]}" stroke="#8b9bb1" stroke-width="2.5" fill="none"/>`;}
for(const n of nodes){hub+=`<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="12" fill="#f0f3f8" stroke="#7489ae" stroke-width="2.5"/>`;const ls=wrap(n.label,25);ls.forEach((line,i)=>hub+=txt(n.x+n.w/2,n.y+58+(i-(ls.length-1)/2)*31,line,25,600,'#24344d','middle'));}
hub+=`<rect x="${center.x}" y="${center.y}" width="${center.w}" height="${center.h}" rx="16" fill="#293f75"/>${txt(center.x+center.w/2,center.y+82,'MediAssist',40,700,'#fff','middle')}`;
write('fig-vue-ensemble-chap2.svg',svg(1800,830,'Vue d’ensemble de MediAssist',hub));

// Reprise vectorielle du schéma de conception du résumé IA fourni par l'utilisateur.
const stages=[
 ['Collecte des données','Récupération du dossier patient : consultations, diagnostics, analyses et médicaments.','#4a83d0','#ecf4ff'],
 ['Préparation et anonymisation','Nettoyage, sélection des informations utiles et réduction des champs sensibles.','#7563c8','#f4f0ff'],
 ['Construction du prompt','Création d’un texte structuré contenant l’historique médical du patient.','#40a47c','#eaf9f2'],
 ['Appel du service IA (Django)','Envoi des données préparées au service de génération.','#c8a030','#fff8dc'],
 ['Génération par le LLM','Le modèle local produit une synthèse médicale en français.','#725bc7','#f4f0ff'],
 ['Validation et retour','Contrôle de la réponse puis retour de la synthèse vers l’application.','#3a9969','#eefaf2'],
 ['Enregistrement','Conservation du résumé et de ses informations de suivi.','#4a83d0','#ecf4ff'],
];
const W=2800,H=820,cardW=370,cardGap=27,cardX=24;
let ai=`<rect x="0" y="0" width="${W}" height="70" fill="#e9edf3"/>${txt(36,46,'Résumé intelligent — parcours de conception fourni',37,700)}<rect x="2330" y="18" width="430" height="38" rx="18" fill="#fff1d8" stroke="#d4952d"/>${txt(2545,45,'CONCEPTION PROPOSÉE',20,700,'#9d631b','middle')}`;
stages.forEach(([title,desc,border,fill],i)=>{const x=cardX+i*(cardW+cardGap);ai+=`<rect x="${x}" y="90" width="${cardW}" height="300" rx="18" fill="${fill}" stroke="${border}" stroke-width="2.5"/><circle cx="${x+43}" cy="126" r="22" fill="${border}"/>${txt(x+43,134,String(i+1),23,700,'#fff','middle')}`;const titleLines=wrap(title,18);titleLines.forEach((line,j)=>ai+=txt(x+83,132+j*31,line,26,700));ai+=multiline(x+24,225,desc,29,21,31);if(i<stages.length-1)ai+=`<path d="M${x+cardW+4} 244H${x+cardW+cardGap-7}" stroke="#283a60" stroke-width="3.2" marker-end="url(#a)"/>`;});
ai+=`<defs><marker id="a" markerWidth="12" markerHeight="10" refX="10" refY="5" orient="auto"><path d="M1 1L11 5L1 9" fill="none" stroke="#283a60" stroke-width="2"/></marker></defs>`;
ai+=`<rect x="23" y="425" width="2754" height="350" rx="22" fill="#f5f3ff" stroke="#c4b4ef" stroke-width="2"/>${txt(62,470,'Détail de la préparation des informations',31,700)}`;
const steps=[
 ['Chargement','Visites et données médicales associées.','#4a83d0','#eaf3ff'],
 ['Filtrage','Choix des informations utiles au résumé.','#7563c8','#f1edff'],
 ['Pseudonymisation','Réduction des identifiants personnels.','#40a47c','#eaf9f2'],
 ['Empreinte','Comparaison de demandes pour réutiliser un résultat.','#c8a030','#fff8dc'],
 ['Transmission','Préparation des données adressées au service IA.','#725bc7','#f1edff'],
];
steps.forEach(([title,desc,border,fill],i)=>{const x=55+i*548;ai+=`<rect x="${x}" y="505" width="505" height="215" rx="15" fill="${fill}" stroke="${border}" stroke-width="2.3"/>${txt(x+28,552,title,28,700)}${multiline(x+28,600,desc,33,22,31)}`;if(i<4)ai+=`<path d="M${x+510} 610H${x+536}" stroke="#283a60" stroke-width="3" marker-end="url(#a)"/>`;});
write('fig-resume-conception-fournie.svg',svg(W,H,'Parcours de conception proposé pour le résumé IA',ai));
console.log('Deux graphiques du chapitre 2 générés.');
