# Security policy

## Reporting a vulnerability

Please report security problems privately, not in a public issue.

Use GitHub's private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability**. Only the maintainer can see the report.

Include what you found, how to reproduce it, and which part it affects: the browser extension (`extension/`), the scoring API (`api/`), or the deployment (`Dockerfile`, `.github/workflows/`). You can expect a first reply within a week.

## Scope

In scope:

- The extension running on x.com, its popup and its report page.
- The API served from the Hugging Face Space and its key and rate-limit handling.
- The build and deployment workflows in this repository.

Out of scope:

- Wrong estimates. Use the "Wrong estimate" issue form instead.
- Problems in X, Hugging Face or Chrome themselves.
