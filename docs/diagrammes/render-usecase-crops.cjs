const fs=require('node:fs');
const path=require('node:path');
const root=__dirname;
const png=fs.readFileSync(path.join(root,'02-cas-utilisation-jury.png')).toString('base64');
const parts=[['acces',120,470],['dossier',565,465],['consultation',1010,690]];
for(const [name,y,height] of parts){
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="${height}" viewBox="0 ${y} 1600 ${height}"><title>Cas d'utilisation : ${name}</title><image href="data:image/png;base64,${png}" width="1600" height="1840"/></svg>`;
 fs.writeFileSync(path.join(root,`fig-cas-${name}-jury.svg`),svg,'utf8');
}
