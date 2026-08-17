const fs=require('fs');
const html=fs.readFileSync('/workspace/colourmatch-orders/server/public/index.html','utf8');
// PRODUCTS_CATALOGUE entries: { code: "C100", name: "Pure White", cat: "1K Basecoats", ... }
const re=/\{\s*code:\s*"([^"]+)",\s*name:\s*"([^"]+)",\s*cat:\s*"([^"]+)"/g;
const all=[];let m;
while((m=re.exec(html)))all.push({code:m[1],name:m[2],cat:m[3]});
const have=new Set(fs.readdirSync('/workspace/colourmatch-orders/server/public/images/products')
  .filter(f=>/\.jpg$/i.test(f)).map(f=>f.replace(/\.jpg$/i,'')));
const missing=all.filter(p=>!have.has(p.code));
// Label text: drop parenthetical qualifiers, they don't fit and aren't on the tin.
// Drop a trailing " - explanatory note", but NOT an internal hyphen: the dash
// must be surrounded by whitespace, or "Mirror-Effect Clear Coat" becomes "Mirror".
for(const p of missing) p.label=p.name.replace(/\s*\([^)]*\)\s*/g,' ').replace(/\s+[-–]\s+.*$/,'').trim();
fs.writeFileSync('catalogue-missing.json',JSON.stringify(missing,null,1));
console.log('catalogue total:',all.length);
console.log('already have a photo:',all.filter(p=>have.has(p.code)).length);
console.log('need generating:',missing.length);
console.log('by category:');
const by={};for(const p of missing)by[p.cat]=(by[p.cat]||0)+1;
for(const k of Object.keys(by))console.log('  '+k+': '+by[k]);
console.log('longest labels:',missing.map(p=>p.label).sort((a,b)=>b.length-a.length).slice(0,5));
