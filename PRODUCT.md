# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Everyday X users (confirmed). They are scrolling X, see a reply or profile that feels off, and want a quick, trustworthy second opinion without leaving the page. Most checks happen in a few seconds, in the middle of reading something else.

## Product Purpose

X Bot Detector is a browser extension (Chrome and Brave, Manifest V3) that estimates whether an X account posts like automation and shows the reasons behind the estimate. On a profile page it scores the account from the numbers X shows publicly. On a thread it checks the replies for signs of coordinated or automated posting.

Success means a user can tell in a glance whether an account deserves a closer look, understand why, and never be misled into accusing a real person.

## Positioning

All four were confirmed as truly the product's own:

- **Works where you already are.** It runs inside X, on the profile or thread being read, with no separate site or sign-up.
- **Shows its reasons.** Every estimate comes with the specific signals behind it, not just a number.
- **Private by design.** Thread checks run in the browser, and nothing about the person using the extension is collected.
- **Honest about uncertainty.** It says "Unclear" or "Not enough data" instead of guessing, and never calls a person a bot outright.

## Operating Context

- Used on x.com in Chrome or Brave on desktop, alongside X's own interface, in X's light, dim or dark theme.
- Three surfaces: a panel injected under the profile header, small markers and a floating summary on thread pages, and the toolbar popup. A full thread report opens in its own tab.
- X changes its page structure without notice. In December 2026 it removed almost all `data-testid` hooks, so the extension reads pages through links, articles and visible text.

## Capabilities and Constraints

- Profile estimates come from an XGBoost model served by a Hugging Face Space. It uses followers, following, posts, join date, handle, bio and checkmark type when visible, and marks the rest as unknown.
- Labels are "Posts like a person", "Unclear", "Posts like an automated account", "Verified organization" (gold or grey checkmarks are not scored) and "Not enough data".
- Thread checks run locally: duplicate text across accounts, self-revealing chatbot phrases, auto-suggested handles, and Community Notes as a fact.
- Chrome Web Store policy applies: minimal permissions, no remote code, and data limited to what the single purpose needs.
- Join date parsing is English only. Bio and checkmark color are not read yet, pending a confirmed page structure.
- Open decision: whether the profile model moves fully into the extension (planned for version 2).

## Brand Commitments

- The injected UI must look native to X rather than like a separate brand (confirmed). The name and icon are free to change.

## Evidence on Hand

- `AUDIT.md`: the full audit, including the finding that the training data labels many large organizations, CNN among them, as bots.
- `models/release/model_info.json` (built by `src/train_visible.py`): test metrics by missingness pattern.
- No user testimonials, usage analytics or current hand-labeled evaluation set exist. Do not invent them.

## Product Principles

1. A wrong accusation costs more than a missed bot. Prefer "Unclear" over a confident mistake.
2. Show the evidence next to the estimate, in plain words.
3. Nothing leaves the browser unless the feature truly needs it.
4. Stay out of the way of X itself. The extension adds a second opinion, not a takeover.
