# Privacy Policy for X Bot Detector

**Last updated:** December 19, 2026
**Applies to:** extension version 1.2.0 and later. Earlier versions are described at the end.

X Bot Detector is a browser extension that estimates whether an X account posts like automation and shows the reasons behind the estimate. This policy explains what the extension reads, what it sends, what it stores, and for how long.

## 1. Who is responsible

The extension is a free, open-source, non-commercial project maintained by its author, who is the data controller for the processing described here. Questions about this policy go to the project's GitHub Issues page:

https://github.com/mobucheeri-datsci/x-bot-detector/issues

## 2. Nothing about you is collected

The extension does not collect your name, email, X account, login details, cookies, direct messages, browsing history outside x.com, or activity on other sites. It has no analytics, no advertising, and no third-party tracking code.

## 3. What the extension reads on x.com

The extension only reads pages you open on x.com, while you have them open.

**On a profile page:**

- The account's handle.
- The follower, following and post counts shown on the page.
- The join date shown on the page, which is turned into an account age in days.
- Whether the profile shows an "Automated by" label.

**On an "About this account" page, only when you open it yourself:**

- The "Verified since" date and the "Connected via" line.
- The "Account based in" country is never stored or sent.

**On a post with replies:**

- The handle and text of each reply on screen, whether a reply shows a Community Note, and whether it is promoted.

## 4. What is sent, and where

**Profile estimates.** To score a profile, the extension sends these fields over HTTPS to the project's scoring service on Hugging Face Spaces (https://mobucheeri-twitter-bot-detector.hf.space):

- The handle, follower count, following count, post count and account age.
- Two fields, the bio and the checkmark type, which version 1.2.0 sends as empty because it does not read them yet. A version that reads them will update this policy first.
- The extension's version number and an anonymous access key (see section 5).

**Thread checks stay on your device.** Reply handles and reply text are checked inside your browser and are never sent anywhere.

**"About this account" details stay on your device.** They are never sent.

The service returns an estimate and the reasons for it. It does not store the fields it receives. Its application logs record only the route, the response status, the time taken and a random request number, with no handles, profile data or IP addresses.

## 5. The anonymous access key

On first use the extension gets a random access key from the scoring service and sends it with each request, so the service can apply fair-use limits.

- The key is random and contains no information about you.
- It does let the service count requests from one installation. The counts reset every day. The counters live only in the service's memory and are cleared whenever the service restarts.
- Requests without a key are counted by IP address in the same temporary way, and new keys are limited per IP address per hour.

## 6. What is stored on your device

The extension keeps its data in Chrome's extension storage, which other sites and extensions cannot read. One display preference is kept in the X tab itself.

| What | Where | How long |
|---|---|---|
| Anonymous access key | `chrome.storage.local` | Until you uninstall or clear extension data |
| Recent estimates: the fields sent in section 4 and the estimate returned | `chrome.storage.local` | Used for 6 hours. At most 300 are kept, and the oldest are removed first |
| "Verified since" and "Connected via" for profiles whose About page you opened | `chrome.storage.local` | Until you uninstall or clear extension data |
| Thread reports you open | `chrome.storage.session` | Until you close the browser |
| Whether you folded the thread summary. A single on or off flag with no account data | The X tab's session storage | Until you close the tab |

Thread report data is passed through session storage, not the address bar, so handles do not end up in your browser history.

## 7. Third parties

Hugging Face, Inc. hosts the scoring service and may keep standard infrastructure logs, such as IP addresses, under its own privacy policy: https://huggingface.co/privacy. The extension's author has no access to those logs.

Nothing is sold, rented or shared with anyone else, and nothing is used for advertising, credit decisions or any purpose other than the estimate shown to you.

## 8. Chrome Web Store Limited Use

The use of information received from Chrome APIs adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements. The extension:

- Uses the page content it reads only to show you estimates and thread signals.
- Sends only the fields listed in section 4, only to produce the estimate you are looking at.
- Does not allow people to read this data, except where needed for security, to comply with the law, or with your consent.
- Does not transfer this data for advertising, data brokering or credit purposes.

## 9. If your account is the one being scored

The extension only uses numbers X already shows publicly on your profile. An estimate is a probabilistic signal shown to the person viewing your profile. It is not a determination, it does not change anything about your account, and it is not stored by the service.

If you think an estimate about your account is wrong, open a "Wrong estimate" issue: https://github.com/mobucheeri-datsci/x-bot-detector/issues/new/choose

## 10. Your rights

Depending on where you live, you may have rights to access, correct, delete or restrict the processing of personal data, and to complain to a data protection authority. Because the service keeps no profile data and the extension stores data only on your device, you can delete everything by uninstalling the extension or clearing its data in Chrome. For any other request, open an issue at the address in section 1.

## 11. Children

The extension is not directed at children under 13, and X itself requires users to be at least 13.

## 12. Security

All traffic to the scoring service uses HTTPS. To report a security problem, use GitHub's private vulnerability reporting as described in [SECURITY.md](SECURITY.md), not a public issue.

## 13. Changes to this policy

Changes are recorded in this file's history in the repository, and the date at the top is updated. A change that expands what is read or sent is published before the version that does it.

## 14. Earlier versions

Versions 1.1.0 and earlier read and sent more than version 1.2.0:

- From profile pages, they also sent the display name, bio, up to 20 recent post texts, a listed count and other fields to the scoring service. The post texts were not used by the model.
- On thread pages, they sent reply handles and display names to the scoring service.
- They kept the most recent estimate in `chrome.storage.local`, and put thread report data in the report page's address.

Version 1.2.0 removed all of these, and on update it deletes the estimate that earlier versions saved.
