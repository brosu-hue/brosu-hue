# FretForge — Note & String Detection Training Plan

Goal: an audio+vision fusion engine that identifies not just *what note*
was played but *which string*, accurately enough to handle chords, sweep
picking, and legato — sellable as FretForge to customers with their own
guitars, not just tuned to one personal rig.

## 1. Why this needs two separate models, not one

Audio alone can't resolve string identity — the same pitch exists on
multiple strings, and no published audio-only method solves this
reliably in real playing conditions (see prior research review: TabCNN
~90% tablature disambiguation, Barbancho et al. ~88%/1.5% error on
*isolated notes only*, all on curated academic datasets).

Once FretForge has to work on a customer's guitar we've never seen, we
inherit the same cross-instrument generalization problem those papers
still haven't solved — different pickups, string gauges, ages, and
preamp coloration all shift the harmonic signature a string classifier
depends on. There's no way around this by training harder on one
guitar's data. So the system splits into two models with two different
jobs and two different training regimes:

| | Base model | Calibration layer |
|---|---|---|
| Trained by | Us, once | Each customer, at setup |
| Data | Diverse guitars (real + synthetic) | ~5-10 min on their own guitar |
| Method | Extended training w/ weight decay ("grokking" run) | Fast fine-tune, frozen backbone |
| Duration | Hours–days, one time | Seconds–minutes, per customer |
| Job | Generalize across gear | Specialize to one instrument |

## 2. System architecture

```
CAMERA ─┐                                    ┌─ per-string harmonic
        ├─ Vision rail (fretboard + hand)     │  features (inharmonicity,
MIC ────┘                                     │  harmonic ratios, decay)
        └─ Audio rail (pitch, onset) ─────────┘
                        │
                        ▼
        Frozen base feature extractor (grokked, shared across all customers)
                        │
                        ▼
        Per-customer calibration layer (small, fine-tuned at onboarding)
                        │
                        ▼
        6-head per-string classifier (fret 0–19 or silent, per string)
                        │
                        ▼
        Confidence-weighted fusion (audio + vision, weighted by occlusion/noise)
                        │
                        ▼
        Temporal decoder (chord/sweep/legato priors — see signal-path diagram)
                        │
                        ▼
        Note event stream → AR overlay / live tab
```

Full visual reference: signal-path schematic published earlier in this
session (vision + audio rails → fusion → decoder → output).

## 3. Data strategy

### Track A — generic base dataset (solves cross-guitar generalization)

- **Real data:** GuitarSet (hex-pickup verified per-string ground truth,
  multiple players/guitars) as the real-data foundation.
- **Synthetic augmentation:** simulate pickup type (single-coil vs.
  humbucker), string gauge/age, and preamp/EQ coloration on top of clean
  recordings — SynthTab-style — to widen gear coverage without owning
  hundreds of physical guitars.
- **Scope constraint locked in:** clean line/DI input only, no
  microphone/room-acoustics support. This keeps the augmentation space to
  *instrument and signal-chain* variation only, not room/mic variation —
  a meaningfully smaller and more tractable problem.
- Isolated notes across all string/fret positions, dynamics variants,
  chord shapes, and technique passes (sweep runs, legato runs, bends) —
  same content categories as the personal-rig plan, just sourced across
  many instruments instead of one.

### Track B — per-customer calibration protocol

- Reuses the `dataset_recorder.py` tool (prompted note-by-note
  recording, ground truth from the prompt rather than inferred) as a
  guided in-app onboarding flow.
- ~5-10 minutes: unison pairs (open string vs. fret-5/fret-4 on the
  string below), a scan across frets on each string, a few dynamics
  variants, a couple of common chord shapes.
- Output: a small labeled dataset used only to fine-tune the final
  classification layer(s) on top of the frozen base — not a full
  retrain.

## 4. Feature extraction

Per note event (after onset detection/alignment):

- **Inharmonicity coefficient** — deviation of partials from integer
  multiples of the fundamental. The single most string-diagnostic,
  pitch-normalized feature.
- **Harmonic amplitude ratios** — relative loudness between partials,
  also pitch-invariant.
- **Decay rate per harmonic** — how fast each overtone dies out, differs
  by string mass/damping.
- **Raw CQT patch** — kept as a fallback representation alongside the
  hand-engineered features, so the CNN isn't limited to only what we
  thought to hand-design.

## 5. Model architecture

- Backbone: small CNN (TabCNN-scale, well under the compute budget of an
  RTX 4070) on CQT + harmonic-feature input.
- Output: 6 independent softmax heads, one per string, each over
  {silent, fret 0–19}. Chords fall out for free — heads fire
  independently, no explicit multi-pitch estimation needed.
- Calibration mechanism: freeze the backbone after the base-model
  training run; only the final head(s) (or a small adapter transform
  ahead of them) retrain per customer. Chosen over full per-customer
  retraining because (a) it fits the minutes-not-days onboarding budget,
  (b) a tiny calibration dataset risks catastrophic forgetting if the
  whole network is unfrozen, (c) it's cheap to store/serve — one shared
  base plus a small delta per customer, not a full model copy each.

## 6. Training methodology

**Base model (Track A):**
1. Fast sanity-check run first (a few dozen epochs) — confirm labels,
   features, and pipeline are correct before committing real compute.
2. Extended run: weight decay + long training well past the overfit
   point, watching the validation curve for a generalization jump.
   Estimated hours to a few days on the RTX 4070 depending on dataset
   size and how many steps-past-overfit it takes (unknowable in
   advance — this is empirically observed, not scheduled).
3. Note: real recorded audio isn't the clean, exactly-reproducible data
   grokking research is built on, so expect this to plausibly show up as
   gradual generalization improvement rather than a dramatic overnight
   transition. Worth doing regardless — just don't bet the roadmap on a
   guaranteed cliff at a specific hour count.

**Calibration layer (Track B):**
- Fast fine-tune, small learning rate, few epochs, frozen backbone.
  Runs in the app at customer onboarding, not as a background research
  job.

## 7. Handling chords, sweep picking, legato

(Recap from the temporal decoder design — full detail in the earlier
signal-path artifact.)

- **Chords:** parallel string-heads, no serialization required.
- **Sweep picking:** adjacent-string monotonic-direction prior in the
  decoder; vision confidence discounted under motion blur (camera
  currently locked to 30fps in `app.py` — should be raised to 60fps
  where supported); audio carries more weight during fast passages.
- **Legato:** hybrid onset detection (energy-based *and*
  pitch-contour-based, since hammer-ons/pull-offs have no fresh
  transient) plus a same-string continuity prior — legato notes never
  change strings, so string ID inherits from the previous note in the
  run.

## 8. Realistic accuracy expectations

- Base model, generalizing across arbitrary customer guitars: expect to
  land in the ~88-97% range reported in published cross-guitar research
  (TabCNN TDR ~90%, Barbancho et al. ~88% on isolated notes) — not
  100%, and not close to it.
- Per-customer, post-calibration: meaningfully higher than the generic
  base, though still bounded by real physics that no training method
  removes — overlapping harmonic series in chords, faint sympathetic
  string resonance, slow inharmonicity drift as strings age.
- Practical mitigation, not a training trick: judge each note across a
  short multi-frame window (not a single sample) and calibrate
  confidence so genuinely ambiguous events surface as "uncertain" rather
  than a forced wrong guess. This is what makes the *experienced*
  accuracy feel close to perfect even though no individual measurement
  is provably perfect.

## 9. Build order

1. Track A dataset assembly — GuitarSet ingestion + synthetic
   augmentation pipeline scoping.
2. Track A base model + extended training script.
3. Track B — adapt `dataset_recorder.py` into the guided onboarding
   calibration flow + fast fine-tune script.
4. Integration into `app.py`'s detection engine (replaces the current
   `note == audio_note` check at line ~631), wired into the fusion +
   temporal decoder stages.

## 10. Open decisions / risks

- Synthetic augmentation fidelity is unproven for our specific feature
  set (inharmonicity/harmonic-ratio) — needs early validation against a
  held-out set of *real* diverse-guitar recordings before trusting it.
- Track A real-data coverage (GuitarSet) may be too narrow on its own
  (limited players/guitars) — likely needs supplementing with our own
  multi-guitar recording pass before/alongside synthetic augmentation.
- Grokking-style training on real (non-algorithmic) audio data is a
  genuine open experiment, not a guaranteed technique — budget the
  extended run as "worth trying and monitoring," not as a scheduled
  deliverable with a fixed accuracy target.
- Camera FPS lock (`app.py:372`, currently 30fps) needs raising for
  sweep-picking support — separate from the model work, but a
  prerequisite for the vision rail to be useful during fast passages.
