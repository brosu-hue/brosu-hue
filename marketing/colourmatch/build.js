/**
 * Builds the Colour Match Coatings "Workshop Staples" advert.
 *
 *  1. Inlines the real brand + product assets (logo, DIYE tin photograph, the
 *     bundled colour-chart swatch crops) and the Barlow webfonts as data URIs,
 *     so the page renders identically anywhere with no network.
 *  2. Renders it at 1080x1080 with Chromium and writes the PNG.
 *
 * Assets come straight from the colourmatch-orders repo (server/public), so the
 * advert shows the same imagery the storefront shows.
 */
const fs = require('fs');
const path = require('path');
// Playwright may be installed locally or globally; accept either.
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }

const DIR = __dirname;
const A = p => path.join(DIR, 'assets', p);

const mime = f => ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
                     '.woff2': 'font/woff2' })[path.extname(f)];
const dataUri = f => `data:${mime(f)};base64,${fs.readFileSync(A(f)).toString('base64')}`;

// One relabelled tin per product (see ../tins/gen-tins.js), pre-knocked-out.
const TIN_CODES = ['A509', 'A510', 'A009', 'C100', 'C102', 'C131'];

const SUBS = {
  __LOGO__:   dataUri('logo.png'),
  ...Object.fromEntries(TIN_CODES.map(c => [`__TIN_${c}__`, dataUri(`${c}-tin.webp`)])),
  __F_B400__: dataUri('Barlow-400.woff2'),
  __F_B500__: dataUri('Barlow-500.woff2'),
  __F_B600__: dataUri('Barlow-600.woff2'),
  __F_B700__: dataUri('Barlow-700.woff2'),
  __F_C600__: dataUri('BarlowCondensed-600.woff2'),
  __F_C700__: dataUri('BarlowCondensed-700.woff2'),
  __F_C800__: dataUri('BarlowCondensed-800.woff2'),
};

let html = fs.readFileSync(path.join(DIR, 'ad.template.html'), 'utf8');
for (const [k, v] of Object.entries(SUBS)) html = html.split(k).join(v);

const OUT_HTML = path.join(DIR, 'ad.built.html');
const OUT_PNG  = path.join(DIR, 'colourmatch-workshop-staples-1080.png');
fs.writeFileSync(OUT_HTML, html);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1080, height: 1080 },
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto('file://' + OUT_HTML, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => Promise.all(
    [...document.images].map(i => i.complete ? null : i.decode().catch(() => null))));
  await page.waitForTimeout(350);

  await page.locator('#ad').screenshot({ path: OUT_PNG });
  await browser.close();

  if (errors.length) { console.log('PAGE ERRORS:\n' + errors.join('\n')); process.exitCode = 1; }
  console.log('wrote ' + OUT_PNG + '  (' + fs.statSync(OUT_PNG).size + ' bytes)');
})();
