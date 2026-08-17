/**
 * Downloads the REAL product images from the live storefront.
 *
 * The storefront serves the catalogue from GET /api/products, and every product
 * carries an `image_url` pointing at the central Supabase `product-images`
 * bucket — that is the source of truth every device renders from. Guests get the
 * catalogue with prices withheld, but the image URLs are public, so no token is
 * needed just to pull imagery.
 *
 *   node fetch-real-images.js [baseUrl] [outDir]
 *
 * Defaults to the production host and ./real.
 *
 * NOTE: as of writing, this session's egress policy denies both
 * colourmatch-orders-production.up.railway.app and *.supabase.co (the proxy
 * answers 403 to CONNECT), so this cannot run here. It needs either an
 * environment whose policy allows those hosts, or to be run locally.
 */
const fs = require('fs');
const path = require('path');

const BASE = process.argv[2] || 'https://colourmatch-orders-production.up.railway.app';
const OUT = path.join(__dirname, process.argv[3] || 'real');

const extFor = (url, contentType) => {
  const fromUrl = (url.split('?')[0].match(/\.(png|jpe?g|webp|avif)$/i) || [])[1];
  if (fromUrl) return '.' + fromUrl.toLowerCase().replace('jpeg', 'jpg');
  if (/webp/.test(contentType)) return '.webp';
  if (/png/.test(contentType)) return '.png';
  return '.jpg';
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });

  const res = await fetch(BASE + '/api/products');
  if (!res.ok) throw new Error('GET /api/products -> ' + res.status);
  const { products = [] } = await res.json();
  console.log('catalogue returned ' + products.length + ' products');

  const withImage = products.filter(p => p.image_url);
  const without = products.filter(p => !p.image_url).map(p => p.code);
  console.log(withImage.length + ' carry an image_url; ' + without.length + ' do not');
  if (without.length) console.log('  no image_url: ' + without.join(', '));

  const manifest = {};
  let ok = 0, failed = [];

  for (const p of withImage) {
    try {
      const r = await fetch(p.image_url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      const file = p.code + extFor(p.image_url, r.headers.get('content-type') || '');
      fs.writeFileSync(path.join(OUT, file), buf);
      manifest[p.code] = { file, name: p.name, url: p.image_url, bytes: buf.length };
      ok++;
    } catch (e) {
      failed.push(p.code + ' (' + e.message + ')');
    }
  }

  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
  console.log('downloaded ' + ok + ' images -> ' + OUT);
  if (failed.length) console.log('failed: ' + failed.join(', '));

  // Distinct images only: the importer points every unmatched product at one
  // shared placeholder tin, so a high count here does not mean high coverage.
  const seen = {};
  for (const c of Object.keys(manifest)) {
    const k = manifest[c].bytes;
    (seen[k] = seen[k] || []).push(c);
  }
  const shared = Object.values(seen).filter(g => g.length > 1);
  if (shared.length) {
    console.log('\nproducts sharing an identical image (likely the placeholder tin):');
    for (const g of shared) console.log('  ' + g.length + ' products: ' + g.join(', '));
  }
})();
