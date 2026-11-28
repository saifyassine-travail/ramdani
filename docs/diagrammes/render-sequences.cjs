// Génère une image SVG par séquence Mermaid présente dans 04-sequences.md.
const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const md = fs.readFileSync(path.join(root, '04-sequences.md'), 'utf8');
const sections = md.split(/^## /m).slice(1).map(part => {
  const head = part.match(/^(\d+)\. ([^\r\n]+)\r?\n/);
  return head ? [null, head[1], head[2], part.slice(head[0].length)] : null;
}).filter(Boolean);
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const colors = ['#36aaa6','#267eb2','#6936ae','#c13b85','#df8731','#536477'];
const icon = (p, px, c) => {
  const name=p.name.toLowerCase(), y=119;
  if (/postgres|sqlite|base/.test(name)) return `<ellipse cx="${px}" cy="${y-12}" rx="17" ry="6" fill="none" stroke="${c}" stroke-width="3"/><path d="M${px-17} ${y-12}v22c0 8 34 8 34 0v-22M${px-17} ${y-1}c0 8 34 8 34 0" fill="none" stroke="${c}" stroke-width="3"/>`;
  if (/interface|formulaire|page|dossier/.test(name)) return `<rect x="${px-21}" y="${y-19}" width="42" height="30" rx="3" fill="none" stroke="${c}" stroke-width="3"/><path d="M${px-8} ${y+16}h16m-8-5v5" fill="none" stroke="${c}" stroke-width="3"/><circle cx="${px}" cy="${y-8}" r="5" fill="${c}"/><path d="M${px-11} ${y+5}q11-14 22 0" fill="none" stroke="${c}" stroke-width="3"/>`;
  if (/utilisateur|personnel|patient/.test(name)) return `<circle cx="${px}" cy="${y-12}" r="10" fill="none" stroke="${c}" stroke-width="3"/><path d="M${px-17} ${y+12}q1-20 17-20t17 20" fill="none" stroke="${c}" stroke-width="3"/><path d="M${px-13} ${y+3}h26" stroke="${c}" stroke-width="3"/>`;
  return `<rect x="${px-18}" y="${y-19}" width="36" height="36" rx="5" fill="none" stroke="${c}" stroke-width="3"/><path d="M${px-11} ${y-9}h22m-22 9h22m-22 9h15" stroke="${c}" stroke-width="3"/>`;
};
const wrap = (text, maxChars) => { const out=[]; let line=''; for(const word of text.split(/\s+/)){if(line&&`${line} ${word}`.length>maxChars){out.push(line);line=word;}else line=line?`${line} ${word}`:word;}if(line)out.push(line);return out;};
for (const section of sections) {
  const [, number, title, body] = section;
  const block = body.match(/```mermaid\s*([\s\S]*?)```/);
  if (!block) continue;
  const lines = block[1].split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const people = [];
  for (const line of lines) {
    const m = line.match(/^(?:actor|participant)\s+(\w+)\s+as\s+(.+)$/);
    if (m) people.push({ id: m[1], name: m[2] });
  }
  const rows = [];
  for (const line of lines) {
    if (/^sequenceDiagram$/.test(line) || /^(?:actor|participant)\s/.test(line)) continue;
    const msg = line.match(/^(\w+)(-->>|->>|--)\s*(\w+):\s*(.+)$/);
    if (msg) { rows.push({ type: 'message', from: msg[1], arrow: msg[2], to: msg[3], text: msg[4] }); continue; }
    const frame = line.match(/^(alt|else|opt|loop)\s*(.*)$/);
    if (frame) { rows.push({ type: frame[1], text: frame[2] }); continue; }
    if (line === 'end') { rows.push({ type: 'end' }); continue; }
    const note = line.match(/^Note over ([\w, ]+):\s*(.+)$/);
    if (note) rows.push({ type: 'note', who: note[1].split(/,\s*/), text: note[2] });
  }
  const x0 = 165, gap = 325, width = Math.max(1200, x0 * 2 + (people.length - 1) * gap + 165);
  const x = Object.fromEntries(people.map((p,i) => [p.id, x0 + i * gap]));
  const rowH = 62, bodyY = 235, height = bodyY + rows.length * rowH + 35;
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="t d"><title id="t">${esc(title)}</title><desc id="d">Diagramme de séquence MediAssist : ${esc(title)}</desc><style>text{font-family:Segoe UI,Arial,sans-serif;fill:#15191c}.lifeline{stroke-width:2;stroke-dasharray:7 6}.frame{fill:none;stroke:#bb3892;stroke-width:1.5;stroke-dasharray:6 5}.frameLabel{font-size:14px;font-weight:700}.note{fill:#fef3c7;stroke:#d97706;stroke-width:1.3}</style><rect width="100%" height="100%" fill="#fff"/><rect x="0" y="0" width="${width}" height="78" fill="#e3e6e9"/><text x="48" y="48" font-size="21" font-weight="700" fill="#40515a">♟ MediAssist</text><text x="${width/2}" y="49" font-size="30" font-weight="600" text-anchor="middle">${esc(title)}</text>`];
  people.forEach((p,i) => { const px=x[p.id], c=colors[i%colors.length]; out.push(`${icon(p,px,c)}<text x="${px}" y="165" font-size="16" font-weight="700" text-anchor="middle" fill="${c}">${esc(p.name)}</text><line class="lifeline" x1="${px}" y1="184" x2="${px}" y2="${height-20}" stroke="${c}"/>`); });
  const frames=[]; let y=bodyY;
  rows.forEach((r,i) => { const cy=y+20;
    if (['alt','opt','loop'].includes(r.type)) { const f={type:r.type,text:r.text,y:y-12}; frames.push(f); out.push(`<line x1="55" y1="${f.y}" x2="${width-55}" y2="${f.y}" stroke="#bb3892" stroke-width="1.5"/><text class="frameLabel" x="63" y="${y+3}" fill="#bb3892">[${r.type}] ${esc(r.text)}</text>`); }
    else if (r.type==='else') out.push(`<line x1="55" y1="${y-7}" x2="${width-55}" y2="${y-7}" stroke="#94a3b8" stroke-dasharray="6 5"/><text class="frameLabel" x="65" y="${y+10}">[sinon] ${esc(r.text)}</text>`);
    else if (r.type==='end') { const f=frames.pop(); if(f) out.push(`<path class="frame" d="M55 ${y+30} V${f.y} M${width-55} ${y+30} V${f.y} M55 ${y+30} H${width-55}"/>`); }
    else if (r.type==='note') { const left=Math.min(...r.who.map(k=>x[k]).filter(Number.isFinite)), right=Math.max(...r.who.map(k=>x[k]).filter(Number.isFinite)); const nx=left, nw=Math.max(210,right-left); out.push(`<rect class="note" x="${nx}" y="${y-8}" width="${nw}" height="42" rx="7"/><text x="${nx+10}" y="${y+17}" font-size="14">${esc(r.text)}</text>`); }
    else { const from=x[r.from], to=x[r.to]; if(from==null||to==null){y+=rowH;return;} const reverse=to<from, color=colors[people.findIndex(p=>p.id===r.from)%colors.length], ret=r.arrow==='-->>';
      out.push(`<defs><marker id="a${i}" markerWidth="11" markerHeight="9" refX="9" refY="4.5" orient="auto"><path d="M1 1 L9 4.5 L1 8" fill="none" stroke="#202528" stroke-width="1.5"/></marker></defs>`);
      if(r.from===r.to){out.push(`<rect x="${from-7}" y="${cy-16}" width="14" height="34" fill="${color}"/><path d="M${from+8} ${cy} h32 v22 h-32" fill="none" stroke="#202528" stroke-width="1.6" marker-end="url(#a${i})"/>`);}
      else {
        const sx=from+(reverse?-8:8), ex=to+(reverse?8:-8), mid=(sx+ex)/2, labelLines=wrap(r.text,36), boxW=Math.min(gap-24,Math.max(140,Math.min(280,Math.max(...labelLines.map(s=>s.length))*8+24))), boxH=labelLines.length*18+8;
        const left=mid-boxW/2,right=mid+boxW/2,dash=ret?'stroke-dasharray="6 4"':'';
        out.push(`<rect x="${from-7}" y="${cy-16}" width="14" height="34" fill="${color}"/><rect x="${to-7}" y="${cy-16}" width="14" height="34" fill="${colors[people.findIndex(p=>p.id===r.to)%colors.length]}"/><line x1="${sx}" y1="${cy}" x2="${left}" y2="${cy}" stroke="#202528" stroke-width="1.6" ${dash}/><line x1="${right}" y1="${cy}" x2="${ex}" y2="${cy}" stroke="#202528" stroke-width="1.6" marker-end="url(#a${i})" ${dash}/><rect x="${left}" y="${cy-boxH/2}" width="${boxW}" height="${boxH}" fill="#e6e9ec"/>${labelLines.map((s,j)=>`<text x="${mid}" y="${cy-(labelLines.length-1)*9+j*18+5}" font-size="14" text-anchor="middle">${esc(s)}</text>`).join('')}`);
      }
    }
    y+=rowH;
  });
  out.push('</svg>');
  const name=`08-sequence-${String(number).padStart(2,'0')}-${slug(title)}`;
  fs.writeFileSync(path.join(root,`${name}.svg`),out.join('\n'),'utf8');
  console.log(`${name}.svg`);
}
