# ColourMatch — "Workshop Staples" advert

A 1080×1080 Instagram/Facebook square promoting the six workshop-staple lines
from the Colour Match Coatings catalogue.

![Workshop Staples](colourmatch-workshop-staples-1080.png)

## What's in it

Six products, with every code, name, size and price taken verbatim from the live
catalogue (`PRODUCTS_CATALOGUE` in `server/public/index.html` of the
`brosu-hue/colourmatch-orders` repo):

| Code | Product           | Category             | Sizes & prices              |
|------|-------------------|----------------------|-----------------------------|
| A509 | Clearcoat         | Hardener & Clear Coat| 1LT R99.75 · 5LT R456.00    |
| A510 | Fast Hardener     | Hardener & Clear Coat| 1LT R138.00 · 2.5LT R335.00 |
| A009 | 2K HS Primer (4:1)| Primers              | 1LT R105.00 · 4LT R400.00   |
| C100 | Pure White        | 1K Basecoats         | 1LT R175.00 · 4LT R650.00   |
| C102 | Extra Black       | 1K Basecoats         | 4LT R620.00                 |
| C131 | Fine Silver       | 1K Silver Toners     | 1LT R550.00                 |

Contact details and the VAT footnote come from the storefront's schema.org block
and its checkout copy — catalogue prices are **VAT-exclusive**, with 15% added at
checkout, so the advert says so in the fine print.

> **Note:** these are trade prices, which the storefront withholds from guests.
> The advert publishes them, which was the explicit brief.

## Assets

Real brand assets, copied from `colourmatch-orders/server/public`:

- `assets/logo.png` — the Colour Match Coatings mark
- `assets/<CODE>-tin.webp` — one relabelled tin per advertised product
- `assets/*.woff2` — Barlow / Barlow Condensed (Google Fonts, latin subset)

## Product tin images (`tins/`)

Only 41 of the 119 DIYE catalogue products had a photograph, so most products had
no image at all. The DIYE tin is physically identical across the range — only the
white QC sticker changes — which is why the storefront's own AutoPlus importer
falls back to a single blank-sticker tin for products it can't match a photo to.

`tins/gen-tins.js` uses that fact: it takes one real photograph (`tins/A100.jpg`)
and re-labels it per product.

1. A max-filter (greyscale dilation) over the sticker swallows the printed text
   while preserving the paper shading, the curvature across the cylinder and the
   drop shadow at the sticker's edges. A flat white rectangle reads as a
   paste-up; this keeps the lighting.
2. The result is written back through a rounded-rect mask matching the sticker's
   own corner radius, so the corners and edge shadow are untouched.
3. The product's real code and name are typeset back on in Liberation Sans Bold
   (metric-compatible with the Arial the original label uses), auto-fitted to the
   sticker and set over two lines when a name is too long for one.
4. The white studio background is removed by a border-seeded flood fill, so the
   white sticker on the tin face survives — a plain brightness threshold punches
   a hole straight through it.

A100 is the base plate specifically because its printed name (`2K BINDER`) sits
entirely inside the sticker. On most tins the name is set wider than the sticker
and overhangs onto the blue body, and those overhanging glyphs survive an erase
confined to the sticker, leaving ghost strokes.

**These are mockups, not photographs.** The tin, branding and label layout are
real and the code and name are the catalogue's own, but the image does not show
that specific tin being photographed. Where a real photograph exists in
`server/public/images/products/`, prefer it.

Output, 78 products × 2 crops, as WebP to match the storefront's existing
`images/products-cutout/*.webp` convention:

- `tins/product-images/full/<CODE>.webp` — 800×800 plate, tin + stir stick + lid
- `tins/product-images/tin/<CODE>.webp` — 330×412, cropped tight to the tin body
- `tins/colourmatch-tins-contact-sheet.png` — all 78 on one sheet for proofreading

```bash
node tins/extract.js                        # re-read the catalogue, diff against existing photos
node tins/gen-tins.js catalogue-missing.json out
node tins/contact-sheet.js out/tin sheet.png
```

`extract.js` shortens a few names to fit the sticker — parenthetical qualifiers
and trailing notes are dropped (`Purple (Violet)` → `Purple`). It deliberately
only splits on a dash surrounded by whitespace, so `Mirror-Effect Clear Coat`
keeps its internal hyphen.

The AutoPlus range is **not** covered: those ship in AutoPlus-branded tins, not
DIYE ones, and no AutoPlus base photograph is available in the repo.

## Rebuilding

Needs Node and Playwright's Chromium.

```bash
node build.js
```

Writes `ad.built.html` (self-contained — every asset and font is inlined as a
data URI, so it opens anywhere with no network) and
`colourmatch-workshop-staples-1080.png`.

Edit copy, pricing or the product selection in the `PRODUCTS` array near the
bottom of `ad.template.html`, then re-run. For a different size, change the
viewport in `build.js` and the `#ad` / `html,body` dimensions in the template.

To advertise different products, add their codes to `tins/ad-six.json`, run
`node tins/gen-tins.js ad-six.json out-ad`, copy the crops from `out-ad/tin/`
into `assets/` as `<CODE>-tin.webp`, and update `TIN_CODES` in `build.js`.
