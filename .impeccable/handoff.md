# Redesign handoff

State of the impeccable redesign of the extension UI, carried over from a cloud session that could not show the decision page. Continue in a local session on branch `mb/tier1-fixes`.

## Already settled

- **init:** PRODUCT.md is written and confirmed. Do not rerun init.
- **new-work step 2 answers (Operate mode, extension panel, thread markers, popup, report):**
  - First glance: the verdict first, reasons one tap away.
  - Presence: quiet until it matters. A small calm line on every profile that expands on tap. Thread markers only on replies with signals.
  - Feels wrong: reads like an accusation, competes with X's content, looks like an ad or a different app, too technical.
- **Brand commitment:** the injected UI must look native to X (binding). Name and icon may change.
- **Build path:** code-led (Operate surface).
- **Telemetry:** the user chose "No, opt out".

## Direction decision (2026-12-16)

- **Chosen: Wall label** (assigned card, first hand). Direction contract is in `.impeccable/surfaces/extension-content-content-js.md`; the chosen sketch is `.impeccable/mocks/decision/assigned.html`.
- The roll was reproduced locally. Same assignment and challengers; on this machine the seed reference reads `seed:bbbab54a2404916a`.
- One re-roll was seen and passed over (window sticker, film rating box, boarding pass). The user does not want the usual.
- **Built (2026-12-16):** profile panel, thread markers and card, floating summary, popup and report rebuilt in the wall-label direction. Stylesheet split: `extension/content/xbd.css` (tokens, shared atoms, panel) and `extension/content/xbd-thread.css` (thread). `DESIGN.md` and `.impeccable/design.json` written from the shipped build.
- **Checked:** e2e, xpage unit tests and API tests pass. Three audits ran (accessibility, product truth, live-X robustness) and their confirmed findings are fixed. Then a finish review, fixes, and a verdict pass on the recaptures.
- **Not checked:** marker placement and clipping on the real x.com (the fixtures only imitate its markup). A quick look on a live thread in Chrome is still owed.
- **Left for the owner:** "Wrong score?" wording on unscored labels (organization, automated) may read better as "Wrong label?".
- **Captures:** a capture script covering every theme and state was used from the session scratchpad; the e2e harness pattern in `tests/extension/e2e.cjs` reproduces it.

## The direction roll (history)

- `concept-seed --scope direction --mode operate` ran with seed key `55c64eb5112ea2558821e5376f7d07d8` (seed reference `seed:86151ecbe297aec2`). Reproduce the same hand with `--from 55c64eb5112ea2558821e5376f7d07d8 --candidate-count 7`.
- Assigned index: 4.
- Grounded list, ranked by resonance:
  1. Community Notes context box
  2. Proofreader's margin marks
  3. Weather forecast likelihood
  4. Museum wall label (assigned)
  5. Nutrition facts label
  6. Itemized receipt
  7. Blue information road sign
- Challenger verdicts:
  - Airport wayfinding sign (`wayfinding-cartography-signage-terminal-yellow-wayfinding`): competitive on product clarity, loses on audience identification because the yellow reads as a different app inside X.
  - Declined, with the discipline each lends to the assigned direction:
    - `variable-font-specimen`: hierarchy by size and weight contrast only, no colored badges.
    - `pop-culture-shelf-character-goods-catalog`: every account carries the same fixed label anatomy on every surface.
    - `notation-diagram-systems-labanotation`: evidence strength shown by mark length, not percentages.
    - `crouwel-grid-specimen`: strict 4px rhythm and a term and value grid.
    - `brand-identity-canon-saville-catalog-sleeve`: nothing is said twice.
- Cards to present: Wall label (assigned, raised), Context note (impeccable's pick, risk: most familiar and close enough to X's own Community Notes to imply X wrote it), Next-step sign (competitive challenger), The usual.

## Craft-floor issues in the old build (all fixed in the redesign)

- `.xbd-eyebrow` "Bot Detector" label above the verdict, and the "X Bot Detector" label above the report title (kicker ban).
- `article[data-xbd-flag]` uses an inset colored bar down one side (side-bar ban).
- The report's three big-number cards (hero-metric template).
- 11px scale labels.

## Files in scope

`extension/content/xbd.css`, the panel builder in `extension/content/content.js`, markers and panel in `extension/content/thread.js`, `extension/popup/`, `extension/report/`.

## Checking the build

`tests/extension/e2e.cjs` loads the unpacked extension against fixture pages that mirror X's current markup and saves screenshots when `SHOTS` is set. It needs the API on a local port:

```
pip install -r requirements-dev.txt
python -m src.train_visible --out models/release
MODEL_DIR=models/release uvicorn api.app:app --port 7861
API_URL=http://localhost:7861 SHOTS=/tmp/xbd-shots node tests/extension/e2e.cjs
```
