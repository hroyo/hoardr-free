# Mascot asset pipeline layout

Canonical inputs live in `character-sheet/`. Generated intermediate files live in `edge-cleaned/` and `keylined/`; only transparent WebP exports in `exports/{1x,2x,3x}/` are production-consumable.

Naming: `raccoon-<pose>-<density>.webp`, for example `exports/2x/raccoon-paws-up-2x.webp`. Every export must be previewed on `#0B35F1` and `#000000` before approval.
