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
- `assets/C131.jpg` — the studio photograph of the C131 Fine Silver DIYE tin
- `assets/*.woff2` — Barlow / Barlow Condensed (Google Fonts, latin subset)

The white studio background is knocked out of the tin photograph at build time by
a border-seeded flood fill, so the white `QC PASSED` label on the tin face
survives (a plain brightness threshold punches a hole straight through it).

The three non-colour products (clear, hardener, primer) and the three toners all
use rendered paint-finish tiles rather than the bundled colour-chart crops — the
crops are 236×70 and, stretched to card width, read dull and inconsistent beside
each other. To use the real crops instead, copy `swatches/<CODE>.webp` into
`assets/` and give the product a `swatch:` key instead of `tile:`.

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
