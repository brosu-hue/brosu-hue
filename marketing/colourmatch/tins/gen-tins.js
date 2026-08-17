/**
 * Generates a DIYE Professional tin image for any product code.
 *
 * The DIYE tin is physically identical across the range — only the white
 * QC-PASSED label changes (code + product name), which is exactly why the
 * storefront's own AutoPlus importer falls back to a single blank-sticker tin
 * for every product it can't match a photo to. So rather than inventing a tin,
 * this takes a real photograph and re-labels it:
 *
 *   1. A max-filter (greyscale dilation) over the label rectangle swallows the
 *      printed text while preserving the label's paper shading, the curvature
 *      shading across the cylinder, and the drop shadow at its edges. A flat
 *      white rectangle would read as a paste-up; this keeps the lighting.
 *   2. A light blur smooths what the dilation leaves behind.
 *   3. The product's real code and name are typeset back on, auto-fitted to the
 *      label width, in Liberation Sans Bold (metric-compatible with the Arial
 *      the original label uses).
 *
 * Output is a transparent-background PNG: the white studio background is removed
 * with the same border-seeded flood fill the advert uses.
 */
const fs = require('fs');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }

const DIR = __dirname;
// Base plate: A100 (2K Binder). Chosen because its printed name sits entirely
// INSIDE the sticker — on most tins the name is set wider than the label and
// overhangs onto the blue body, and those overhanging glyphs survive an erase
// that is confined to the sticker, leaving ghost strokes on the tin.
const BASE = 'A100.jpg';
const LABEL = { x: 203, y: 517, w: 148, h: 98 };   // measured off the base photograph

// usage: node gen-tins.js [products.json] [outDir]
const products = JSON.parse(
  fs.readFileSync(path.join(DIR, process.argv[2] || 'products.json'), 'utf8'));
const outDir = path.join(DIR, process.argv[3] || 'out');
fs.mkdirSync(outDir, { recursive: true });

const baseUri = 'data:image/jpeg;base64,' +
  fs.readFileSync(path.join(DIR, BASE)).toString('base64');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  page.on('pageerror', e => console.log('PAGE ERROR', String(e)));

  const results = await page.evaluate(async ({ src, LABEL, products }) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const W = img.naturalWidth, H = img.naturalHeight;

    // ---- one-time: build the blank-label plate + the knocked-out alpha mask ----
    const plate = document.createElement('canvas');
    plate.width = W; plate.height = H;
    const pctx = plate.getContext('2d', { willReadFrequently: true });
    pctx.drawImage(img, 0, 0);

    // (1) max-filter the label rect so the printed text disappears into the paper.
    // Erase across the WHOLE sticker (the base tin's printed name and its drop
    // shadow reach nearly every edge, and anything left outside survives as a
    // ghost stroke) — but write the result back only through a rounded-rect mask
    // matching the sticker's own corner radius, so the corners and the edge
    // shadow that sell it as a real label are left untouched.
    const PAD = 2, RADIUS = 12;
    const rx = LABEL.x + PAD, ry = LABEL.y + PAD;
    const rw = LABEL.w - PAD * 2, rh = LABEL.h - PAD * 2;
    const inMask = (x, y) => {
      const cxs = Math.min(Math.max(x, RADIUS), rw - RADIUS);
      const cys = Math.min(Math.max(y, RADIUS), rh - RADIUS);
      const dx = x - cxs, dy = y - cys;
      return dx * dx + dy * dy <= RADIUS * RADIUS;
    };
    const R = 11;                                    // > half the thickest glyph stroke
    const region = pctx.getImageData(rx, ry, rw, rh);
    const src0 = new Uint8ClampedArray(region.data);
    const at = (a, x, y, c) => a[(y * rw + x) * 4 + c];

    // separable max filter (horizontal then vertical)
    const tmp = new Uint8ClampedArray(src0.length);
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      for (let c = 0; c < 3; c++) {
        let m = 0;
        for (let k = -R; k <= R; k++) {
          const xx = Math.min(rw - 1, Math.max(0, x + k));
          const v = at(src0, xx, y, c); if (v > m) m = v;
        }
        tmp[(y * rw + x) * 4 + c] = m;
      }
      tmp[(y * rw + x) * 4 + 3] = 255;
    }
    const dil = new Uint8ClampedArray(tmp.length);
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      for (let c = 0; c < 3; c++) {
        let m = 0;
        for (let k = -R; k <= R; k++) {
          const yy = Math.min(rh - 1, Math.max(0, y + k));
          const v = at(tmp, x, yy, c); if (v > m) m = v;
        }
        dil[(y * rw + x) * 4 + c] = m;
      }
      dil[(y * rw + x) * 4 + 3] = 255;
    }
    // (2) box-blur the dilated paper so the max-filter's blockiness disappears
    const B = 3;
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      if (!inMask(x, y)) continue;            // leave the sticker's own edge alone
      for (let c = 0; c < 3; c++) {
        let s = 0, n = 0;
        for (let dy = -B; dy <= B; dy++) for (let dx = -B; dx <= B; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= rw || yy >= rh) continue;
          s += at(dil, xx, yy, c); n++;
        }
        region.data[(y * rw + x) * 4 + c] = s / n;
      }
      region.data[(y * rw + x) * 4 + 3] = 255;
    }
    pctx.putImageData(region, rx, ry);

    // (3) alpha mask: flood fill the white studio background inward from the border
    const full = pctx.getImageData(0, 0, W, H);
    const d = full.data;
    const NEAR = 238;
    const bg = new Uint8Array(W * H);
    const stack = [];
    const push = (x, y) => { if (x >= 0 && y >= 0 && x < W && y < H) stack.push(y * W + x); };
    for (let x = 0; x < W; x++) { push(x, 0); push(x, H - 1); }
    for (let y = 0; y < H; y++) { push(0, y); push(W - 1, y); }
    while (stack.length) {
      const i = stack.pop();
      if (bg[i]) continue;
      const o = i * 4;
      if (d[o] < NEAR || d[o + 1] < NEAR || d[o + 2] < NEAR) continue;
      bg[i] = 1;
      const x = i % W, y = (i / W) | 0;
      push(x + 1, y); push(x - 1, y); push(x, y + 1); push(x, y - 1);
    }
    const alpha = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) alpha[i] = bg[i] ? 0 : 255;
    const soft = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        s += alpha[ny * W + nx]; n++;
      }
      soft[y * W + x] = s / n;
    }

    // ---- per product: stamp the label text, apply the mask, export ----
    const out = [];
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const cx = cv.getContext('2d', { willReadFrequently: true });

    const fitFont = (text, maxW, start, weight) => {
      let size = start;
      while (size > 8) {
        cx.font = `${weight} ${size}px "Liberation Sans", Arial, sans-serif`;
        if (cx.measureText(text).width <= maxW) break;
        size -= 0.5;
      }
      return size;
    };

    for (const p of products) {
      cx.clearRect(0, 0, W, H);
      cx.drawImage(plate, 0, 0);

      const cxMid = LABEL.x + LABEL.w / 2;
      cx.textAlign = 'center';
      cx.textBaseline = 'alphabetic';
      cx.fillStyle = '#141414';

      // "QC PASSED" — small, letterspaced, sits just under the label's top edge
      cx.font = 'bold 15px "Liberation Sans", Arial, sans-serif';
      cx.fillText('QC PASSED', cxMid, LABEL.y + 26);

      // product code — mid weight line
      const codeSize = fitFont(p.code, LABEL.w - 20, 24, 'bold');
      cx.font = `bold ${codeSize}px "Liberation Sans", Arial, sans-serif`;
      cx.fillText(p.code, cxMid, LABEL.y + 49);

      // Product name — the largest line. Long names are set over two lines
      // rather than shrunk into illegibility; the real labels do the same.
      const name = p.label || p.name;
      const maxW = LABEL.w - 14;
      const oneLine = fitFont(name, maxW, 30, 'bold');
      if (oneLine >= 15) {
        cx.font = `bold ${oneLine}px "Liberation Sans", Arial, sans-serif`;
        cx.fillText(name, cxMid, LABEL.y + 81);
      } else {
        // split at the word boundary nearest the middle
        const words = name.split(' ');
        let best = 1, bestDiff = Infinity;
        for (let i = 1; i < words.length; i++) {
          const diff = Math.abs(words.slice(0, i).join(' ').length -
                                words.slice(i).join(' ').length);
          if (diff < bestDiff) { bestDiff = diff; best = i; }
        }
        const l1 = words.slice(0, best).join(' '), l2 = words.slice(best).join(' ');
        const size = Math.min(fitFont(l1, maxW, 21, 'bold'), fitFont(l2, maxW, 21, 'bold'));
        cx.font = `bold ${size}px "Liberation Sans", Arial, sans-serif`;
        cx.fillText(l1, cxMid, LABEL.y + 70);
        cx.fillText(l2, cxMid, LABEL.y + 89);
      }

      // knock out the studio background
      const im = cx.getImageData(0, 0, W, H);
      for (let i = 0; i < W * H; i++) {
        im.data[i * 4 + 3] = Math.round(bg[i] ? soft[i] * 0.6 : soft[i]);
      }
      cx.putImageData(im, 0, 0);

      // Full plate, plus a crop tight to the tin body (no stir stick, no loose
      // lid) for use as a card thumbnail.
      const CROP = { x: 118, y: 300, w: 330, h: 412 };  // starts at the top rim
      const cc = document.createElement('canvas');
      cc.width = CROP.w; cc.height = CROP.h;
      cc.getContext('2d').drawImage(cv, CROP.x, CROP.y, CROP.w, CROP.h, 0, 0, CROP.w, CROP.h);

      // WebP: these are photographic with an alpha channel, where PNG is very
      // wasteful — and it matches the storefront's existing product-image
      // convention (images/products-cutout/*.webp).
      out.push({ code: p.code,
                 full: cv.toDataURL('image/webp', 0.92),
                 card: cc.toDataURL('image/webp', 0.92) });
    }
    return out;
  }, { src: baseUri, LABEL, products });

  fs.mkdirSync(path.join(outDir, 'full'), { recursive: true });
  fs.mkdirSync(path.join(outDir, 'tin'), { recursive: true });
  for (const r of results) {
    fs.writeFileSync(path.join(outDir, 'full', r.code + '.webp'),
      Buffer.from(r.full.split(',')[1], 'base64'));
    fs.writeFileSync(path.join(outDir, 'tin', r.code + '.webp'),
      Buffer.from(r.card.split(',')[1], 'base64'));
  }
  await browser.close();
  console.log('generated ' + results.length + ' tins -> ' + outDir);
})();
