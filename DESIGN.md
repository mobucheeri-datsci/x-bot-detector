---
name: X Bot Detector
description: A museum wall label for every X account, set in X's own type and neutrals.
colors:
  paper: "#ffffff"
  ink: "#0f1419"
  slate: "#536471"
  hairline: "#eff3f4"
  rule: "#cfd9de"
  hover-wash: "rgba(15, 20, 25, 0.04)"
  link-blue: "#0f75c4"
  focus-blue: "#1d9bf0"
  flash-wash: "rgba(29, 155, 240, 0.14)"
  dim-paper: "#15202b"
  dim-ink: "#f7f9f9"
  dim-slate: "#8b98a5"
  dim-hairline: "#38444d"
  dim-rule: "#4b5a66"
  dim-hover-wash: "rgba(247, 249, 249, 0.06)"
  dim-flash-wash: "rgba(29, 155, 240, 0.22)"
  dark-paper: "#000000"
  dark-ink: "#e7e9ea"
  dark-slate: "#8b9095"
  dark-hairline: "#2f3336"
  dark-rule: "#4a4f54"
  dark-hover-wash: "rgba(231, 233, 234, 0.06)"
  dark-flash-wash: "rgba(29, 155, 240, 0.24)"
typography:
  page:
    fontFamily: "TwitterChirp, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "28px"
    fontWeight: 800
    lineHeight: "32px"
    letterSpacing: "-0.3px"
  label-title-open:
    fontFamily: "TwitterChirp, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "23px"
    fontWeight: 800
    lineHeight: "28px"
    letterSpacing: "-0.01em"
  title:
    fontFamily: "TwitterChirp, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "20px"
    fontWeight: 800
    lineHeight: "24px"
    letterSpacing: "-0.01em"
  sub:
    fontFamily: "TwitterChirp, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "17px"
    fontWeight: 800
    lineHeight: "20px"
  body:
    fontFamily: "TwitterChirp, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: "20px"
    fontFeature: "tnum"
  small:
    fontFamily: "TwitterChirp, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "16px"
    fontFeature: "tnum"
rounded:
  mark: "1px"
  label: "4px"
  pill: "9999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
components:
  label-panel:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.label}"
    padding: "0 16px 16px"
  label-summary:
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    padding: "0 16px"
    height: "44px"
  label-summary-hover:
    backgroundColor: "{colors.hover-wash}"
  evidence-mark:
    backgroundColor: "{colors.ink}"
    rounded: "{rounded.mark}"
    height: "6px"
    width: "96px"
  reply-marker:
    textColor: "{colors.ink}"
    typography: "{typography.small}"
    rounded: "{rounded.label}"
    padding: "0 4px"
    height: "24px"
  reply-marker-weak:
    textColor: "{colors.slate}"
  reply-card:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.label}"
    padding: "12px 16px"
    width: "280px"
  thread-summary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.label}"
    padding: "12px 16px"
    width: "280px"
  thread-count-row:
    textColor: "{colors.ink}"
    rounded: "{rounded.label}"
    padding: "4px 8px"
    height: "32px"
  thread-count-row-hover:
    backgroundColor: "{colors.hover-wash}"
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "36px"
  filter-chip:
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "32px"
  filter-chip-pressed:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
  link:
    textColor: "{colors.link-blue}"
---

# Design System: X Bot Detector

## Overview

**Creative North Star: "The Museum Wall Label"**

Every account the extension looks at gets the same small printed card a gallery hangs beside a work: what it is, how we know, a short note, and the evidence. The card sits inside X as if X had printed it. It uses X's own face (TwitterChirp), X's own theme neutrals for light, dim and dark, and X's own blue only where X uses it, for links and focus. There is no brand colour of its own.

Hierarchy comes from size and weight alone. The verdict is the heaviest thing on the card; the basis for it is a grey line under it, said once; the note is plain ink sentences; the evidence is a term, value and mark grid in which the strength of each fact is the length of an ink mark. The system rejects the category default outright: no red, amber or green score pill, no gauge, no percentages printed as text, no tinted reply rows.

The label is quiet until asked. On a profile it is one calm line that opens on tap; on a thread only replies with signals get a marker; the floating summary folds away. The only authored motion is the label opening.

**Key Characteristics:**
- One label anatomy everywhere: title, medium line, note, evidence grid, foot.
- X's type and neutrals; blue for links and focus only; no tone colours.
- Evidence as ink marks: solid toward automated, outlined toward a person, length is strength, a hairline baseline shows full length.
- Strict 4px rhythm; 13px is the smallest text; tabular numerals on every number.
- Native to X in light, dim and dark; English labels stay left to right on RTL pages.

## Colors

A monochrome ink-on-paper palette borrowed wholesale from X's three themes, with X's blue held back for links and focus.

### Primary
- **Ink** (#0f1419; dim #f7f9f9; dark #e7e9ea): titles, values, note text and every evidence mark. Ink is the only "signal" colour the system has.

### Secondary
- **Link Blue** (#0f75c4 on light; #1d9bf0 on dim and dark): link text and link-buttons ("Wrong score?", "Open report", "Privacy"). On white, X's #1d9bf0 is darkened to #0f75c4 so 15px bold link text clears 4.5:1.
- **Focus Blue** (#1d9bf0 in every theme): the 2px focus ring, and the base of the flash wash (14%, 22%, 24% alpha by theme) used for selection and for the reply a reader steps to.

### Neutral
- **Paper** (#ffffff; dim #15202b; dark #000000): the label, card and summary background, identical to X's page.
- **Slate** (#536471; dim #8b98a5; dark #8b9095): the medium line, evidence terms, foot, scale end labels, weak reply flags, table headers.
- **Rule** (#cfd9de; dim #4b5a66; dark #4a4f54): the label border, scale track, mark baselines, filter-chip outline.
- **Hairline** (#eff3f4; dim #38444d; dark #2f3336): dividers between label sections, table rows and the popup bar.
- **Hover Wash** (ink at 4% on light, 6% on dim and dark): hover on the summary line, reply marker, count rows, filter chips and the minimise control.

The injected UI reads X's `data-theme` (light, dim, dark). The popup and report are separate pages that cannot read X's theme, so they carry the light set on `:root` and the dark set under `prefers-color-scheme: dark`; they have no dim variant.

### Named Rules
**The No Badges Rule.** No coloured badge, pill, dot, gradient or tinted row ever states a verdict. If a verdict needs colour to be understood, the words are wrong.

**The Blue Does Two Jobs Rule.** X's blue appears only as link text and as the focus ring (and its wash on a stepped-to reply). It never fills a button, marks a score or decorates a heading.

## Typography

**Display, Body and Label Font:** TwitterChirp, falling back to -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif. One family at every level, X's own, so the label reads as part of the page rather than another product.

Sizes sit on X's 15px base. Weight carries hierarchy: 800 for titles, 700 for values, flags, group headings and links, 400 for everything else. Every number uses tabular numerals.

### Hierarchy
- **Page** (800, 28px/32px, -0.3px): the report's h1 only.
- **Label Title, open** (800, 23px/28px, -0.01em): the verdict once the profile label opens.
- **Title** (800, 20px/24px, -0.01em): the popup label title.
- **Sub** (800, 17px/20px): the thread summary title, report section headings, popup messages.
- **Body** (400, 15px/20px): notes, evidence terms and values, the closed summary line (at 700), reply-card titles (at 800). Notes cap at 65ch.
- **Small** (400, 13px/16px): medium lines on cards and the popup, evidence group headings (at 700), scale end labels, foot lines, reply markers, table headers.

### Named Rules
**The 13px Floor Rule.** Nothing is set below 13px/16px, in any surface, in any state.

## Layout

All spacing is a multiple of 4px, drawn from six steps (4, 8, 12, 16, 20, 24px). The label pads 16px inside; the title, medium line and note are spaced 4px then 12px; the scale, evidence grid and foot each sit 16px below what precedes them, with the evidence opened by a hairline and 12px of padding.

The evidence grid is three columns: term (`minmax(0, 1fr)`), value (`auto`, right aligned), mark column (96px on the profile panel, 64px in the popup, 80px in the thread summary, 160px on the report, 64px on the report below 560px). Column gap 12px, row gap 8px. Groups and rows inherit the columns through subgrid so values and marks align across "Toward automated" and "Toward person".

Placement: the profile label sits in X's profile column with 12px above, 16px either side and 4px below. The thread summary is fixed 20px from the right and 96px from the bottom, 280px wide. The reply card is fixed on `<body>`, at most 280px wide, placed by script so the reply cannot clip it. The popup is 340px wide. The report is a single 720px column with 40px top and 64px bottom padding (24px and 48px below 560px), sections 40px apart; below 560px its table restacks into one block per account.

## Elevation & Depth

Flat by default. The profile label lies in the page with a 1px Rule border and no shadow, like a card pinned to a wall. Only the two surfaces that float above X's content take a shadow.

**Shadow Vocabulary**
- **Popover, light** (`0 4px 16px rgba(15, 20, 25, 0.12), 0 1px 3px rgba(15, 20, 25, 0.08)`): reply card and floating thread summary.
- **Popover, dim** (`0 4px 16px rgba(0, 0, 0, 0.45), 0 1px 3px rgba(0, 0, 0, 0.3)`).
- **Popover, dark** (`0 4px 16px rgba(255, 255, 255, 0.06), 0 0 0 1px rgba(255, 255, 255, 0.04)`): a faint light halo, since a dark shadow vanishes on black.

### Named Rules
**The Only Floaters Cast Shadows Rule.** A shadow means the element is fixed above X's content (the reply card, the thread summary). Anything in the page flow is border-only.

## Shapes

Small, printed-card corners: 4px on the label, card, summary, marker hit area, count rows and minimise control. Evidence marks round only 1px so they read as ink strokes. Fully round (9999px) shapes appear only where X itself uses them: the popup's primary button and the report's filter chips. Borders are always 1px; the label and floating surfaces use Rule, internal dividers use Hairline.

Icons are drawn as inline SVG chevrons, 1.5px stroke in `currentColor`: 20px on the profile summary (rotates 180deg on open), 16px in the thread summary's minimise control (points up when folded).

## Components

### Profile Label (signature)
A `<details>` that is closed by default: one calm line under the profile header.
- **Closed:** the summary line is the whole hit area, at least 44px tall, 0 16px padding: verdict (Body 700, Ink), then the score as Slate "84 of 100" for scored labels, then the chevron pushed right. Hover: Hover Wash, on the closed line only; once open, the title shares the label's ground.
- **Open:** the verdict grows to Label Title (23/28, 800); the summary's score hides because the medium line now carries it, once ("84 of 100 · An estimate from public profile numbers, not a verdict."). Then the note, the scale, the evidence grid and the foot.
- **Scale:** a 2px Rule track, the Unclear band as a 2px Slate segment, a 2px by 16px Ink tick at the score; 13px Slate end labels "Like a person", "Unclear", "Like automation". Under 460px of label width, "Unclear" drops to its own line, still centred on the band.
- **Evidence grid:** two groups, each with a 13px/700 Ink heading ("Toward automated", "Toward person"); rows are Slate term, Ink 700 value, mark. An empty group shows one Slate row "No strong signals".
- **Foot:** Slate 13px facts on the left (what was not visible and so not used, where facts came from); the single action "Wrong score?" as a link on the right, 24px clear of the facts.
- **Unscored labels** (organization, not enough data, self-labelled automated): verdict and chevron closed; title, note and foot open. No scale, no grid.

### Evidence Mark (atom)
The unit of evidence on every surface: a 6px-tall bar in a fixed-width cell, length set by `--xbd-len` (minimum 18px, so the shortest mark is still a 3:1 bar and never reads as a box), with a 1px Rule baseline 2px below showing what full length would be.
- **Solid Ink:** pushes toward automated, or counts more signals.
- **Outlined** (1.5px inset Ink stroke, no fill): pushes toward a person.
- **None:** a 1px Slate line centred in the row: "No signals", never evidence either way.
- **Zero count:** no mark; the baseline alone shows the empty share.

### Reply Marker
An inline label after a reply's handle: the flag in words, then a short 6px mark. Strong signals: Ink 700 with a 16px solid mark. Weak signals: Slate 400 with an 8px outlined mark. 13px/16px, 0 4px padding, 24px hit area on negative block margins so X's row never grows; hover and expanded state use Hover Wash. The reply itself is never tinted or barred.

### Reply Card
The label anatomy at small scale, opened from a marker: title (Body 800), medium line (Small, Slate), note (reasons as a disc list with Slate markers, first letter capitalised for display), and a Community Note as a Slate fact line after the list. Paper, 1px Rule border, 4px corners, 12px 16px padding, up to 280px, Popover shadow.

### Floating Thread Summary
A fixed 280px card: title sentence (Sub 800) with the minimise control beside it, a Slate status line, then a three-row count grid (term, count in a 4ch column, 80px mark) and "Open report" right-aligned in the foot. Each count row is a button (min 32px, 4px 8px padding, Hover Wash) that steps to the next matching reply; disabled rows keep full Ink. In the quiet state (nothing flagged or nothing checked yet) the same box shows only the title and status line.
- **Minimise:** a 24px square button in Slate (Ink on hover, Hover Wash), its 16px chevron rotating 180deg over 200ms when folded.
- **Stepping to a reply:** the reply flashes the Flash Wash for 1200ms, holding for the first 24% then fading.

### Popup
The same label in a 340px window: a bar with the icon and product name (window chrome, not a label above the title), the label (Title 800, Small medium line, Body note, scale, evidence, foot), and a footer with the privacy line and link. Thread pages get the **Primary Button**: Ink fill, Paper text, Body 700, 36px tall, fully round; hover mixes 12% Paper in, active 20%. While loading, a 2px Rule track carries a sliding Ink segment.

### Report
The label at page scale: h1 (Page), medium line, note, then sections headed in Sub 800, each opening with a hairline. Evidence grids use a 160px mark column. **Filter chips**: 32px pills, 1px Rule outline, Ink 700 text; pressed fills Ink with Paper text. **Accounts table**: Small Slate headers, rows divided by Hairlines with 12px cell padding, flags with their short marks, reasons as a disc list. Below 560px each row restacks to handle and flag on one line, reasons below, with ARIA table roles preserved.

### Logo

A black rounded tile, like an app icon on X in dark mode, holding a white profile silhouette (round head over shoulders). A thin X blue scan beam crosses the head at the brow and runs past it on both sides, and two square black eyes show in the part of the head the beam has already read. The scan finds the machine in the account. Colors are black `#000000`, white `#ffffff` and X blue `#1d9bf0`, with a 1px `#2f3336` edge on the tile at large sizes. It never uses the X letterform, a bird, a magnifier or an alert color. The 16px icon is drawn on whole pixels with a full-bleed tile, and 32, 48 and 128 come from the master. Sources are `assets/logo/master.svg` (128 grid, tile inside the central 96px) and `assets/logo/small.svg` (16 grid).

### Links and Focus
Links are Link Blue, 700, no underline until hover (2px offset). Inside a Slate medium line, a link drops to 400 and keeps a 1px underline so it differs by more than hue. Focus is a 2px Focus Blue outline at 2px offset on every interactive element; the profile summary insets it to -2px so the label border never clips it.

## Do's and Don'ts

### Do:
- **Do** build every surface from the same anatomy: title, medium line, note, evidence grid, foot.
- **Do** show strength as an evidence mark's length (`--xbd-len`), solid for toward automated and outlined for toward a person, over its 1px baseline.
- **Do** say each fact once per surface: the score lives in the closed summary or the open medium line, never both.
- **Do** use X's neutrals for each theme (Paper #ffffff / #15202b / #000000) and match X's `data-theme` on injected UI.
- **Do** keep all spacing on the 4px steps and every number in tabular numerals.
- **Do** keep the one authored moment: on open, the body fades and rises 4px over 280ms on `cubic-bezier(0.16, 1, 0.3, 1)`, and marks draw from the left with a 30ms stagger starting at 80ms; remove it under `prefers-reduced-motion`, where a stepped-to reply keeps a static Flash Wash instead.
- **Do** redraw marks, scale and pressed states in system colours (CanvasText, GrayText, Highlight) under `forced-colors: active`.
- **Do** keep English label text left to right and isolated on RTL pages.

### Don't:
- **Don't** use red, amber, green or any tone colour for a verdict, and don't add coloured badges, pills, dots, gradients or tinted reply rows.
- **Don't** print a percentage as text; put exact numbers in `aria-label` only.
- **Don't** set anything below 13px.
- **Don't** use Link Blue or Focus Blue for anything but links, link-buttons, focus and the flash wash.
- **Don't** put an eyebrow or kicker above a title; the title is the first thing on a label.
- **Don't** add new colours, shadows on in-flow elements, or a brand palette that makes the label look like another app.
- **Don't** use #1d9bf0 as link text on white; use #0f75c4.
