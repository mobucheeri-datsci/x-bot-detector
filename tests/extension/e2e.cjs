// End-to-end test: loads the unpacked extension in Chromium, serves fixture pages
// at x.com URLs and forwards API calls to a local backend.
// Usage: API_URL=http://localhost:7861 SHOTS=/path/for/screenshots node tests/extension/e2e.cjs
const path = require("path");
const fs = require("fs");
const os = require("os");
const assert = require("assert/strict");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..", "..");
const EXT = path.join(ROOT, "extension");
const FIX = path.join(__dirname, "fixtures");
const API_URL = process.env.API_URL || "http://localhost:7861";
const SHOTS = process.env.SHOTS || null;
const SPACE = "https://mobucheeri-twitter-bot-detector.hf.space";

async function main() {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "xbd-e2e-"));
  const context = await chromium.launchPersistentContext(userData, {
    channel: "chromium",
    headless: true,
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 2,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  const apiCalls = [];
  await context.route(`${SPACE}/**`, async (route) => {
    const req = route.request();
    const url = req.url().replace(SPACE, API_URL);
    if (req.method() === "POST" && req.url().endsWith("/predict")) apiCalls.push(JSON.parse(req.postData() || "{}"));
    const response = await fetch(url, { method: req.method(), headers: { "content-type": "application/json" }, body: req.method() === "POST" ? req.postData() : undefined });
    await route.fulfill({ status: response.status, headers: { "content-type": "application/json", "access-control-allow-origin": "*" }, body: await response.text() });
  });
  await context.route("https://x.com/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    const file = p === "/CNN" ? "profile.html" : p.startsWith("/home") ? "home.html" : null;
    if (!file) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ status: 200, contentType: "text/html", body: fs.readFileSync(path.join(FIX, file)) });
  });

  let worker = context.serviceWorkers()[0] || (await context.waitForEvent("serviceworker"));
  const extensionId = new URL(worker.url()).host;

  // ---- profile
  const page = await context.newPage();
  await page.goto("https://x.com/CNN");
  await page.waitForSelector("#xbd-panel", { timeout: 20000 });
  const panelText = await page.textContent("#xbd-panel");
  assert.equal(apiCalls.length, 1, "one predict call");
  const sent = apiCalls[0];
  assert.deepEqual(Object.keys(sent).sort(), ["account_age_days", "bio", "client_version", "followers_count", "following_count", "tweet_count", "username", "verified_type"].sort(), "only model fields are sent");
  assert.equal(sent.followers_count, 61600000);
  assert.equal(sent.following_count, 1043);
  assert.equal(sent.tweet_count, 430800);
  assert.ok(sent.account_age_days > 7000, "join date read from the about link");
  assert.equal(sent.bio, null);
  assert.equal(sent.verified_type, null);
  assert.match(panelText, /Unclear|Posts like/);
  console.log("profile: ok,", panelText.slice(0, 80));
  if (SHOTS) await page.locator("main").screenshot({ path: path.join(SHOTS, "profile-panel.png") });
  await page.click("#xbd-panel summary");
  if (SHOTS) await page.locator("#xbd-panel").screenshot({ path: path.join(SHOTS, "profile-panel-why.png") });

  // ---- popup on the profile
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await popup.waitForTimeout(500);
  const popupText = await popup.textContent("#view");
  assert.match(popupText, /Open X|Open a profile|Reload|@CNN/);
  await popup.close();

  // ---- thread opened by a click on the home timeline (no page load)
  const home = await context.newPage();
  await home.goto("https://x.com/home");
  await home.click("#open-thread");
  await home.waitForFunction(() => document.querySelectorAll(".xbd-dot").length >= 4, null, { timeout: 10000 });
  const flags = await home.$$eval("article", (arts) => arts.map((a) => [a.querySelector("a").getAttribute("href").slice(1), a.getAttribute("data-xbd-flag")]));
  const byHandle = Object.fromEntries(flags);
  assert.equal(byHandle.newsroom, null, "thread author is not scored");
  assert.equal(byHandle.alice_w, null, "ordinary reply has no flag");
  assert.equal(byHandle.bot_a1, "suspicious", "duplicate text across three accounts");
  assert.equal(byHandle.bot_b2, "suspicious", "near-duplicate with punctuation differences");
  assert.equal(byHandle.user48213377, "suspicious");
  assert.equal(byHandle.helper_ai, "suspicious", "self-revealing phrase");
  assert.equal(byHandle.promo, null, "promoted post skipped");
  const counts = await home.$$eval(".xbd-count-num", (nodes) => nodes.map((n) => n.textContent));
  console.log("thread: ok, counts", counts, "panel theme", await home.getAttribute(".xbd-thread-panel", "data-theme"));
  assert.equal(await home.getAttribute(".xbd-thread-panel", "data-theme"), "dim");
  await home.focus(".xbd-dot");
  if (SHOTS) await home.screenshot({ path: path.join(SHOTS, "thread.png") });

  // ---- report opens from the panel with data from session storage, not the URL
  const [report] = await Promise.all([context.waitForEvent("page"), home.click("#xbd-open-report")]);
  await report.waitForSelector("#rows tr");
  assert.ok(!report.url().includes("bot_a1"), "no handles in the report URL");
  const rows = await report.$$eval("#rows tr", (r) => r.length);
  console.log("report: ok,", rows, "rows,", report.url().replace(/^chrome-extension:\/\/[a-p]+/, ""));
  if (SHOTS) await report.screenshot({ path: path.join(SHOTS, "report.png"), fullPage: true });

  // ---- popup on the thread
  const popup2 = await context.newPage();
  await home.bringToFront();
  await popup2.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await popup2.waitForTimeout(500);
  if (SHOTS) await popup2.setViewportSize({ width: 340, height: 420 });

  // ---- leaving the thread removes the panel and badges
  await home.evaluate(() => history.pushState({}, "", "/home"));
  await home.waitForFunction(() => !document.querySelector(".xbd-thread-panel"), null, { timeout: 3000 });
  assert.equal(await home.$$eval(".xbd-dot", (d) => d.length), 0);
  console.log("navigation away: ok");

  await context.close();
  console.log("all extension checks passed");
}

main().catch((err) => { console.error(err); process.exit(1); });
