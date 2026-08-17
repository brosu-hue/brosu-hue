/**
 * Renders a contact sheet of every generated tin so all labels can be
 * proofread in one pass.  usage: node contact-sheet.js <tinDir> <out.png>
 */
const fs = require('fs');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }

const DIR = __dirname;
const tinDir = path.join(DIR, process.argv[2] || 'out/tin');
const outFile = path.join(DIR, process.argv[3] || 'contact-sheet.png');

const catalogue = JSON.parse(fs.readFileSync(path.join(DIR, 'catalogue-missing.json'), 'utf8'));
const byCode = Object.fromEntries(catalogue.map(p => [p.code, p]));

const files = fs.readdirSync(tinDir).filter(f => f.endsWith('.webp')).sort();
const items = files.map(f => {
  const code = f.replace(/\.webp$/, '');
  return {
    code,
    name: (byCode[code] || {}).name || '',
    cat: (byCode[code] || {}).cat || '',
    uri: 'data:image/webp;base64,' + fs.readFileSync(path.join(tinDir, f)).toString('base64'),
  };
});

const COLS = 9;
const CELL_W = 180, CELL_H = 250, PAD = 28, HEAD = 96;
const width = COLS * CELL_W + PAD * 2;
const rows = Math.ceil(items.length / COLS);
const height = HEAD + rows * CELL_H + PAD;

const html = `<!doctype html><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
body{width:${width}px;height:${height}px;background:#0A0D14;
     font-family:"Liberation Sans",Arial,sans-serif;color:#E8F0FA}
h1{position:absolute;left:${PAD}px;top:26px;font-size:26px;font-weight:700;letter-spacing:.02em}
h1 small{display:block;font-size:14px;font-weight:400;color:#8FA6C4;margin-top:5px}
.grid{position:absolute;left:${PAD}px;top:${HEAD}px;
      display:grid;grid-template-columns:repeat(${COLS},${CELL_W}px)}
.cell{width:${CELL_W}px;height:${CELL_H}px;display:flex;flex-direction:column;
      align-items:center;justify-content:flex-start;padding:6px}
.cell img{width:126px;height:158px;object-fit:contain;display:block}
.c{font-size:13px;font-weight:700;margin-top:6px;color:#CFE0F5}
.n{font-size:11px;color:#8CA3C0;text-align:center;line-height:1.25;margin-top:2px;
   max-height:28px;overflow:hidden}
</style>
<h1>Colour Match Coatings — generated product tins
  <small>${items.length} DIYE catalogue products that had no photograph · relabelled from the A100 base plate</small></h1>
<div class="grid">${items.map(i => `
  <div class="cell">
    <img src="${i.uri}" alt="">
    <div class="c">${i.code}</div>
    <div class="n">${i.name}</div>
  </div>`).join('')}</div>`;

const tmp = path.join(DIR, '_sheet.html');
fs.writeFileSync(tmp, html);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto('file://' + tmp, { waitUntil: 'networkidle' });
  await page.screenshot({ path: outFile, fullPage: true });
  await browser.close();
  fs.unlinkSync(tmp);
  console.log('wrote ' + outFile + ' (' + items.length + ' tins, ' + width + 'x' + height + ')');
})();
