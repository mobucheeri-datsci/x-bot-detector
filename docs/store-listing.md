# Chrome Web Store listing for version 1.2.0

Paste these into the developer dashboard when version 1.2.0 is submitted. The current listing still describes version 1.1.0, including claims the audit found inaccurate: "2018 to 2020" data, and an F1 of 0.8076 presented as live accuracy.

## Summary (132 characters or fewer)

See whether an X account posts like automation, with the reasons shown. Thread checks run in your browser.

## Description

X Bot Detector gives you a second opinion on the X profile or thread you are reading.

On a profile, a small panel shows one of these estimates, with the signals behind it one tap away:
- Posts like a person
- Unclear
- Posts like an automated account
- Verified organization (gold and grey checkmarks are not scored)
- Not enough data

On a post with replies, the extension checks the replies in your browser and marks the ones with signals, such as the same text posted by several accounts, or phrases chatbots use about themselves. A full report opens in its own tab.

What it uses: the follower, following and post counts and the join date shown on the profile. These are sent to the project's scoring service to compute the estimate. Thread checks never leave your browser. Nothing about you is collected.

An estimate is not a verdict. It is weakest on small personal accounts and on very new accounts, and it will sometimes be wrong. Every panel links to a form for reporting a wrong estimate.

Open source: https://github.com/mobucheeri-datsci/x-bot-detector

## Single purpose

Estimate whether X accounts post like automation, and show the reasons, on the X pages the user is viewing.

## Permission justifications

- **storage:** keeps an anonymous access key for the scoring service, recent estimates for 6 hours, and thread reports until the browser closes.
- **Host permission for x.com and twitter.com:** reads the profile and thread the user is viewing in order to show estimates and thread signals on that page.

## Privacy practices

- **Data collected:** website content (the counts and join date on profiles the user views, and replies on threads, which stay on the device) and web browsing activity (the handle of each profile scored is sent to the scoring service).
- **Certify:** not sold to third parties, not used or transferred for purposes unrelated to the single purpose, and not used or transferred to determine creditworthiness or for lending.
- **Privacy policy URL:** https://github.com/mobucheeri-datsci/x-bot-detector/blob/main/PRIVACY.md
