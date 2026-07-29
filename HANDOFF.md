# Handoff: Training Data Pipeline for Fret Detection

## Goal

Expand the training set for the fret/neck detection model (`trained_models/real_guitar_test3`) with more images — electric guitars only, no acoustics, prioritizing 24-fret necks, minimum 900px on both dimensions.

## What's built

Two scripts, meant to run in sequence, both on your own machine (not in a cloud/remote session — see "Known limitation" below).

### 1. `fetch_training_images.py` — pull candidate images

Downloads from freely licensed sources into `raw_data/images/`, filtered to `--min-size` (default 900px).

- **Wikimedia Commons** — works with no API key.
- **Pexels** / **Pixabay** — optional, need free API keys:
  - Pexels: https://www.pexels.com/api/ → `PEXELS_API_KEY`
  - Pixabay: https://pixabay.com/api/docs/ → `PIXABAY_API_KEY`

```bash
python fetch_training_images.py --min-size 900 --limit 60
# or, with more sources:
PEXELS_API_KEY=... PIXABAY_API_KEY=... python fetch_training_images.py \
  --sources wikimedia pexels pixabay \
  --query "24 fret electric guitar" "extended range electric guitar" "ibanez rg guitar neck"
```

Default search terms are already electric/24-fret-leaning (see `DEFAULT_QUERIES` in the script), but search results won't be perfectly clean — acoustics and low-quality shots will slip through. That's what step 2 is for.

Produces `raw_data/images/manifest.csv`: filename, source, license, author, dimensions, per image. Safe to re-run — already-downloaded URLs are skipped.

### 2. `label_review.py` — sort and tag what got fetched

A local web UI (Flask) for going through `raw_data/images/` one photo at a time.

```bash
python label_review.py --images-dir raw_data/images
# open http://localhost:5050
```

Per image: keep as electric (type the fret count you count, defaults to 24) or reject (acoustic / not usable). Shortcuts: `Enter` = keep electric, `A` = reject acoustic, `X` = reject unusable, `S` = skip for now, `U` = undo last decision.

Kept images move to `raw_data/curated/<fret_count>_fret/` — so fret count is already encoded by folder when you import into a labeling tool. Every decision is logged to `raw_data/images/labels.csv` (filename, instrument_type, fret_count, status).

## Known limitation

This was built and tested from a cloud session whose egress proxy hard-blocks `commons.wikimedia.org`, `api.pexels.com`, and `pixabay.com` (confirmed `403 connect_rejected`, an org policy denial, not transient). `label_review.py`'s logic was verified end-to-end there using dummy local image files (label/skip/undo, file moves, CSV writes all correct) — but the actual fetch has never run against live data. Run `fetch_training_images.py` locally first and sanity-check the results before relying on it for volume.

## Next steps

1. Run `fetch_training_images.py` locally (Wikimedia alone needs no setup; add Pexels/Pixabay keys for more volume).
2. Run `label_review.py`, go through the batch: reject acoustics/bad shots, tag fret count on the rest.
3. Point your labeling tool (Roboflow/CVAT/LabelImg) at `raw_data/curated/24_fret/` first since that's the priority class — draw the actual neck/fret/nut bounding boxes there.
4. Merge into the existing training set and retrain/fine-tune `trained_models/real_guitar_test3`.
5. `raw_data/` is gitignored — none of the fetched/curated images are meant to be committed to this repo.
