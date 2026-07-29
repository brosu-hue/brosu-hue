"""
Local web tool for reviewing fetched guitar images before they go to a
labeling tool. For each image you pick electric/acoustic and, for electric,
type in the fret count you count in the photo. Kept images get sorted into
raw_data/curated/<fret_count>_fret/ so the fret count is already encoded in
the folder when you import into Roboflow/CVAT/LabelImg; rejects (acoustic or
unusable) go to raw_data/rejected/. A labels.csv logs every decision.

Usage:
    python label_review.py --images-dir raw_data/images
    Open http://localhost:5050

Keyboard shortcuts: Enter = keep as electric, A = reject (acoustic),
X = reject (not usable), S = skip for now, U = undo last decision.
"""
import argparse
import csv
import os
import shutil

from flask import Flask, jsonify, render_template_string, request, send_from_directory

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
LABEL_FIELDS = ["filename", "instrument_type", "fret_count", "status"]

app = Flask(__name__)
STATE = {"skipped": set(), "history": []}


def load_labels(path):
    labels = {}
    if os.path.exists(path):
        with open(path, newline="", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                labels[row["filename"]] = row
    return labels


def append_label(path, row):
    is_new = not os.path.exists(path)
    with open(path, "a", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=LABEL_FIELDS)
        if is_new:
            writer.writeheader()
        writer.writerow(row)


def rewrite_labels(path, labels):
    with open(path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=LABEL_FIELDS)
        writer.writeheader()
        for row in labels.values():
            writer.writerow(row)


def list_pending():
    images_dir = STATE["images_dir"]
    files = sorted(f for f in os.listdir(images_dir) if os.path.splitext(f)[1].lower() in IMAGE_EXTS)
    return [f for f in files if f not in STATE["skipped"]]


PAGE = """
<!doctype html>
<html>
<head>
<title>Fret Label Review</title>
<style>
 body { font-family: system-ui, sans-serif; background:#111; color:#eee; margin:0; }
 .bar { padding: 10px 16px; background:#1c1c1c; display:flex; justify-content:space-between; align-items:center; }
 .stage { display:flex; flex-direction:column; align-items:center; padding: 16px; }
 img { max-width: 90vw; max-height: 65vh; border: 1px solid #333; background:#000; }
 .controls { margin-top: 16px; display:flex; gap: 12px; align-items:center; flex-wrap: wrap; justify-content:center;}
 button { font-size: 16px; padding: 10px 16px; border-radius: 6px; border: none; cursor:pointer; }
 .keep { background:#2e7d32; color:white; }
 .reject { background:#8b2e2e; color:white; }
 .skip { background:#444; color:white; }
 input[type=number] { width: 70px; font-size:16px; padding:6px; }
 .fname { opacity:0.7; font-size: 13px; }
 .hint { opacity:0.6; font-size:12px; margin-top:8px;}
 .empty { padding: 40px; font-size: 20px; }
</style>
</head>
<body>
<div class="bar">
  <div>Remaining: <span id="remaining">0</span></div>
  <div class="fname" id="fname"></div>
</div>
<div class="stage" id="stage">
  <img id="photo" src="" alt="">
  <div class="controls">
    <button class="keep" onclick="submitLabel('electric')">Keep — Electric (Enter)</button>
    <label>frets <input type="number" id="fretCount" value="24" min="12" max="30"></label>
    <button class="reject" onclick="submitLabel('acoustic')">Reject — Acoustic (A)</button>
    <button class="reject" onclick="submitLabel('bad')">Reject — Not usable (X)</button>
    <button class="skip" onclick="skip()">Skip for now (S)</button>
    <button class="skip" onclick="undo()">Undo last (U)</button>
  </div>
  <div class="hint">Enter=keep electric &middot; A=acoustic &middot; X=reject &middot; S=skip &middot; U=undo</div>
</div>
<script>
let current = null;

async function loadNext() {
  const res = await fetch('/api/next');
  const data = await res.json();
  document.getElementById('remaining').textContent = data.remaining;
  current = data.filename;
  if (!current) {
    document.getElementById('stage').innerHTML = '<div class="empty">All done! Nothing left to review.</div>';
    return;
  }
  document.getElementById('photo').src = '/image/' + encodeURIComponent(current) + '?t=' + Date.now();
  document.getElementById('fname').textContent = current;
  document.getElementById('fretCount').value = 24;
}

async function submitLabel(kind) {
  if (!current) return;
  const fretCount = document.getElementById('fretCount').value;
  await fetch('/api/label', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({filename: current, kind, fret_count: fretCount})
  });
  loadNext();
}

async function skip() {
  if (!current) return;
  await fetch('/api/skip', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({filename: current})
  });
  loadNext();
}

async function undo() {
  await fetch('/api/undo', { method: 'POST' });
  loadNext();
}

document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') {
    if (e.key === 'Enter') submitLabel('electric');
    return;
  }
  const k = e.key.toLowerCase();
  if (e.key === 'Enter') submitLabel('electric');
  else if (k === 'a') submitLabel('acoustic');
  else if (k === 'x') submitLabel('bad');
  else if (k === 's') skip();
  else if (k === 'u') undo();
});

loadNext();
</script>
</body>
</html>
"""


@app.route("/")
def index():
    return render_template_string(PAGE)


@app.route("/api/next")
def api_next():
    pending = list_pending()
    filename = pending[0] if pending else None
    return jsonify({"filename": filename, "remaining": len(pending)})


@app.route("/image/<path:filename>")
def image(filename):
    return send_from_directory(STATE["images_dir"], filename)


@app.route("/api/skip", methods=["POST"])
def api_skip():
    filename = request.get_json()["filename"]
    STATE["skipped"].add(filename)
    return jsonify({"ok": True})


@app.route("/api/label", methods=["POST"])
def api_label():
    data = request.get_json()
    filename = data["filename"]
    kind = data["kind"]
    fret_count = str(data.get("fret_count") or "").strip()

    images_dir = STATE["images_dir"]
    src = os.path.join(images_dir, filename)
    if not os.path.exists(src):
        return jsonify({"ok": False, "error": "file not found"}), 404

    if kind == "electric":
        dest_dir = os.path.join(STATE["curated_dir"], f"{fret_count or 'unknown'}_fret")
        instrument_type = "electric"
    elif kind == "acoustic":
        dest_dir = os.path.join(STATE["rejected_dir"], "acoustic")
        instrument_type = "acoustic"
        fret_count = ""
    else:
        dest_dir = os.path.join(STATE["rejected_dir"], "other")
        instrument_type = ""
        fret_count = ""

    os.makedirs(dest_dir, exist_ok=True)
    dest = os.path.join(dest_dir, filename)
    shutil.move(src, dest)

    row = {"filename": filename, "instrument_type": instrument_type, "fret_count": fret_count, "status": kind}
    append_label(STATE["labels_path"], row)
    STATE["history"].append({"filename": filename, "dest": dest})

    return jsonify({"ok": True})


@app.route("/api/undo", methods=["POST"])
def api_undo():
    if not STATE["history"]:
        return jsonify({"ok": False, "error": "nothing to undo"})

    last = STATE["history"].pop()
    filename, dest = last["filename"], last["dest"]
    src_back = os.path.join(STATE["images_dir"], filename)
    if os.path.exists(dest):
        shutil.move(dest, src_back)

    labels = load_labels(STATE["labels_path"])
    labels.pop(filename, None)
    rewrite_labels(STATE["labels_path"], labels)

    return jsonify({"ok": True})


def main():
    parser = argparse.ArgumentParser(description="Review fetched images: tag electric/acoustic + fret count.")
    parser.add_argument("--images-dir", default="raw_data/images")
    parser.add_argument("--port", type=int, default=5050)
    args = parser.parse_args()

    images_dir = os.path.abspath(args.images_dir)
    base_dir = os.path.dirname(images_dir)

    STATE["images_dir"] = images_dir
    STATE["labels_path"] = os.path.join(images_dir, "labels.csv")
    STATE["curated_dir"] = os.path.join(base_dir, "curated")
    STATE["rejected_dir"] = os.path.join(base_dir, "rejected")

    if not os.path.isdir(images_dir):
        raise SystemExit(f"Images directory not found: {images_dir}")

    print(f"Reviewing images in {images_dir}")
    print(f"Curated (electric, sorted by fret count) -> {STATE['curated_dir']}")
    print(f"Rejected (acoustic / unusable)            -> {STATE['rejected_dir']}")
    print(f"Open http://localhost:{args.port}")
    app.run(port=args.port, debug=False)


if __name__ == "__main__":
    main()
