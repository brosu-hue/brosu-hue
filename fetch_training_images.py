"""
Fetch guitar/fretboard training images from freely licensed sources
(Wikimedia Commons, Pexels, Pixabay), filtered to a minimum resolution.

Wikimedia Commons needs no API key. Pexels and Pixabay need a free key,
set as an env var:
    PEXELS_API_KEY   (https://www.pexels.com/api/)
    PIXABAY_API_KEY  (https://pixabay.com/api/docs/)

Usage:
    python fetch_training_images.py
    python fetch_training_images.py --min-size 900 --limit 60 \
        --sources wikimedia pexels pixabay \
        --query "24 fret guitar" "extended range guitar neck"

Downloads go to raw_data/images/ (gitignored) with a manifest.csv tracking
source URL, license, and author for each image, so re-running is safe
(already-downloaded URLs are skipped) and attribution stays traceable.
"""
import argparse
import csv
import os
import re
import time

import requests

DEFAULT_QUERIES = [
    "24 fret electric guitar",
    "electric guitar neck closeup",
    "electric guitar fretboard",
    "electric guitar frets",
    "superstrat guitar neck",
    "extended range electric guitar",
    "shred guitar neck",
    "ibanez rg guitar neck",
]

USER_AGENT = "GuitarTeacherAI-DatasetBuilder/1.0 (https://github.com/winfieldhunter/guitar-AI)"

MANIFEST_FIELDS = [
    "filename", "source", "query", "image_url", "page_url",
    "license", "author", "width", "height",
]


def strip_html(text):
    return re.sub(r"<[^>]+>", "", text or "").strip()


def load_manifest(path):
    seen = set()
    if os.path.exists(path):
        with open(path, newline="", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                seen.add(row["image_url"])
    return seen


def append_manifest(path, rows):
    is_new = not os.path.exists(path)
    with open(path, "a", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=MANIFEST_FIELDS)
        if is_new:
            writer.writeheader()
        writer.writerows(rows)


def download(url, dest):
    resp = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=30)
    resp.raise_for_status()
    with open(dest, "wb") as f:
        f.write(resp.content)


def fetch_wikimedia(query, min_size, limit, out_dir, seen):
    rows = []
    session = requests.Session()
    session.headers.update({"User-Agent": USER_AGENT})
    sroffset = 0
    fetched = 0

    while fetched < limit:
        search = session.get(
            "https://commons.wikimedia.org/w/api.php",
            params={
                "action": "query", "format": "json", "list": "search",
                "srsearch": f"{query} filetype:bitmap",
                "srnamespace": 6, "srlimit": 20, "sroffset": sroffset,
            },
            timeout=20,
        ).json()
        results = search.get("query", {}).get("search", [])
        if not results:
            break

        titles = "|".join(r["title"] for r in results)
        info = session.get(
            "https://commons.wikimedia.org/w/api.php",
            params={
                "action": "query", "format": "json", "prop": "imageinfo",
                "iiprop": "url|size|extmetadata", "titles": titles,
            },
            timeout=20,
        ).json()

        for page in info.get("query", {}).get("pages", {}).values():
            if fetched >= limit:
                break
            infos = page.get("imageinfo")
            if not infos:
                continue
            image_info = infos[0]
            width, height = image_info.get("width", 0), image_info.get("height", 0)
            if min(width, height) < min_size:
                continue
            image_url = image_info["url"]
            if image_url in seen:
                continue

            ext = os.path.splitext(image_url)[1].split("?")[0] or ".jpg"
            filename = f"wikimedia_{page['pageid']}{ext}"
            try:
                download(image_url, os.path.join(out_dir, filename))
            except requests.RequestException as e:
                print(f"  skip (download failed): {image_url}: {e}")
                continue

            meta = image_info.get("extmetadata", {})
            rows.append({
                "filename": filename, "source": "wikimedia", "query": query,
                "image_url": image_url, "page_url": image_info.get("descriptionurl", ""),
                "license": meta.get("LicenseShortName", {}).get("value", "unknown"),
                "author": strip_html(meta.get("Artist", {}).get("value", "unknown")),
                "width": width, "height": height,
            })
            seen.add(image_url)
            fetched += 1
            time.sleep(0.2)

        sroffset += 20
        if len(results) < 20:
            break

    return rows


def fetch_pexels(query, min_size, limit, out_dir, seen):
    api_key = os.environ.get("PEXELS_API_KEY")
    if not api_key:
        print("  PEXELS_API_KEY not set, skipping Pexels")
        return []

    rows = []
    session = requests.Session()
    session.headers.update({"Authorization": api_key})
    page, fetched = 1, 0

    while fetched < limit:
        resp = session.get(
            "https://api.pexels.com/v1/search",
            params={"query": query, "per_page": 80, "page": page},
            timeout=20,
        )
        if resp.status_code != 200:
            print(f"  Pexels error {resp.status_code}: {resp.text[:200]}")
            break
        data = resp.json()
        photos = data.get("photos", [])
        if not photos:
            break

        for photo in photos:
            if fetched >= limit:
                break
            width, height = photo.get("width", 0), photo.get("height", 0)
            if min(width, height) < min_size:
                continue
            image_url = photo["src"]["original"]
            if image_url in seen:
                continue

            filename = f"pexels_{photo['id']}.jpg"
            try:
                download(image_url, os.path.join(out_dir, filename))
            except requests.RequestException as e:
                print(f"  skip (download failed): {image_url}: {e}")
                continue

            rows.append({
                "filename": filename, "source": "pexels", "query": query,
                "image_url": image_url, "page_url": photo.get("url", ""),
                "license": "Pexels License", "author": photo.get("photographer", "unknown"),
                "width": width, "height": height,
            })
            seen.add(image_url)
            fetched += 1
            time.sleep(0.2)

        if not data.get("next_page"):
            break
        page += 1

    return rows


def fetch_pixabay(query, min_size, limit, out_dir, seen):
    api_key = os.environ.get("PIXABAY_API_KEY")
    if not api_key:
        print("  PIXABAY_API_KEY not set, skipping Pixabay")
        return []

    rows = []
    session = requests.Session()
    page, fetched, total_hits = 1, 0, None

    while fetched < limit and (total_hits is None or fetched < total_hits):
        resp = session.get(
            "https://pixabay.com/api/",
            params={
                "key": api_key, "q": query, "image_type": "photo",
                "min_width": min_size, "min_height": min_size,
                "per_page": 200, "page": page,
            },
            timeout=20,
        )
        if resp.status_code != 200:
            print(f"  Pixabay error {resp.status_code}: {resp.text[:200]}")
            break
        data = resp.json()
        total_hits = data.get("totalHits", 0)
        hits = data.get("hits", [])
        if not hits:
            break

        for hit in hits:
            if fetched >= limit:
                break
            image_url = hit["largeImageURL"]
            if image_url in seen:
                continue

            filename = f"pixabay_{hit['id']}.jpg"
            try:
                download(image_url, os.path.join(out_dir, filename))
            except requests.RequestException as e:
                print(f"  skip (download failed): {image_url}: {e}")
                continue

            rows.append({
                "filename": filename, "source": "pixabay", "query": query,
                "image_url": image_url, "page_url": hit.get("pageURL", ""),
                "license": "Pixabay License", "author": hit.get("user", "unknown"),
                "width": hit.get("imageWidth", 0), "height": hit.get("imageHeight", 0),
            })
            seen.add(image_url)
            fetched += 1
            time.sleep(0.1)

        page += 1

    return rows


FETCHERS = {
    "wikimedia": fetch_wikimedia,
    "pexels": fetch_pexels,
    "pixabay": fetch_pixabay,
}


def main():
    parser = argparse.ArgumentParser(
        description="Fetch freely licensed guitar/fretboard training images.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--query", nargs="+", default=DEFAULT_QUERIES,
                         help="Search terms to run against each source")
    parser.add_argument("--min-size", type=int, default=900,
                         help="Minimum width AND height in pixels (default: 900)")
    parser.add_argument("--limit", type=int, default=40,
                         help="Max images per query per source (default: 40)")
    parser.add_argument("--out-dir", default="raw_data/images")
    parser.add_argument("--sources", nargs="+", default=["wikimedia"],
                         choices=list(FETCHERS))
    args = parser.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)
    manifest_path = os.path.join(args.out_dir, "manifest.csv")
    seen = load_manifest(manifest_path)

    total = 0
    for source in args.sources:
        fetcher = FETCHERS[source]
        for query in args.query:
            print(f"[{source}] searching '{query}' (min {args.min_size}px, limit {args.limit})...")
            rows = fetcher(query, args.min_size, args.limit, args.out_dir, seen)
            if rows:
                append_manifest(manifest_path, rows)
            print(f"  -> downloaded {len(rows)} new images")
            total += len(rows)

    print(f"\nDone. {total} new images saved to {args.out_dir} (manifest: {manifest_path})")


if __name__ == "__main__":
    main()
