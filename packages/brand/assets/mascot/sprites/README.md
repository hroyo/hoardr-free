# Spritesheet exports — "the sift" (DS-14)

Frame assets for the live-scan Skia scene (`docs/DESIGN_RESEARCH.md` DS-14) and the landing-page cinemagraph blink (DS-11). Same pipeline as `../exports/`: frames derive from `character-sheet/` poses, pass through `edge-cleaned/`/`keylined/`, and must be previewed on `#0B35F1` and `#000000` before approval.

## Animation model: paper puppet, not redrawn film

The mascot is a photograph — frame animation works as **cut-out poses moved by transforms**, not painted motion. A small pose set + rotation/translation gives the full dig without a 60-frame sheet, and the slightly mechanical wiggle is the collage look. Skia `Atlas` draws every sprite in one call; Reanimated supplies timing.

## Pose set (v0 target: 8–12 poses)

| Pose | Use | Frames |
|------|-----|--------|
| `idle` | default rest | 1 |
| `blink` | idle variety / DS-11 hero | 2 (open, closed) |
| `dig` | sifting a listing | 3 (anticipation, buried, surface) |
| `reject-flick` | junk verdict | 2 |
| `keeper-grab` | keeper verdict | 2 |
| `sniff` | inspecting / judging | 1 |
| `paws-up` | celebration hit | 1 (already in exports) |

## Export layout

```
sprites/
  {1x,2x,3x}/
    raccoon-<pose>-<frame>-<density>.webp   # e.g. raccoon-dig-02-2x.webp
  raccoon-sift-<density>.webp              # packed sheet per density
  raccoon-sift.atlas.json                  # frame map + sequences
```

`atlas.json` shape (consumed by scene code, generated — don't hand-edit):

```json
{
  "frames": {
    "raccoon-dig-02": { "x": 0, "y": 0, "w": 240, "h": 240, "anchorX": 120, "anchorY": 200 }
  },
  "sequences": {
    "dig": { "frames": ["raccoon-dig-01", "raccoon-dig-02", "raccoon-dig-03"], "fps": 8, "loop": true }
  }
}
```

`anchorY` is the ground contact point — the scene positions sprites by anchor, not top-left, so poses can vary in size without reflow.

## Rules

- No redrawing the raccoon — poses come from photographed/staged source like all mascot art (§12 craft claim).
- Grain overlay (DS-12) applies to the marketing canvas only; sprite frames stay clean so the scene controls texture.
- One accent treatment max per frame — the scene's accent budget belongs to verdict flashes, not costume color.
