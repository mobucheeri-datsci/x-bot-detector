---
version: 1
slug: "extension-content-content-js"
primary_target: "extension/content/content.js"
related_targets: ["extension/content/xbd.css","extension/content/thread.js","extension/popup/popup.html","extension/report/report.html"]
---

# Extension UI (profile panel, thread markers, popup, report)

- **Scope:** redesign of the injected profile panel, thread markers and floating summary, toolbar popup, and the thread report tab.
- **Mode:** Operate. Code-led.
- **Audience and job:** everyday X users mid-scroll who want a quick, trustworthy second opinion on an account without leaving the page.
- **Settled answers:** verdict first, reasons one tap away; quiet until it matters (a calm line on every profile that expands on tap; thread markers only on replies with signals); must not read as an accusation, compete with X's content, look like an ad or another app, or feel too technical.
- **Constraints:** looks native to X in light, dim and dark (binding brand commitment); X's page structure changes without notice; no remote code.
- **Open decisions:** none for direction. Build order and the collapsed-line copy get settled during the build.

## Direction contract

**THESIS:** Every account gets a museum wall label: what it is, how we know, a short note. It refuses the category default of a coloured score badge with a red, amber or green pill and a gauge.

**OWN-WORLD:** X's own system type and theme neutrals, with hierarchy from size and weight alone and no coloured badges. One fixed label anatomy (title, medium line, note, evidence grid) on every surface. Evidence strength is shown as ink marks of different lengths, never percentages. Strict 4px rhythm with a term, value and mark grid. Nothing is said twice.

**STORY:** The reader sees one calm line under the header, taps it, reads the verdict, the basis (public numbers, how many of them were visible) and a two-sentence note, scans which facts pushed each way, and can report a wrong score.

**FIRST VIEWPORT:** In the profile column under the header: the verdict at about 23px/800, a grey medium line with the score and its basis, the note, a hairline scale with the Unclear band, then the evidence grid in two groups (toward automated, toward person). The footer has what was not used, plus "Wrong score?".

**FORM:** Museum wall label, position 4 of the grounded list. Seed reference: seed:bbbab54a2404916a.

**FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
