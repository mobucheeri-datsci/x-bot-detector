(function () {
  "use strict";
  const xpage = globalThis.XBD.xpage;

  // All thread checks run in the browser. Nothing from a thread is sent anywhere.
  const SCAN_DEBOUNCE_MS = 400;
  const DUPLICATE_MIN_CHARS = 25;
  const SELF_REVEALING = /\b(as an ai language model|as a large language model|i cannot fulfill (this|that) request|i'?m sorry,? but i can'?t (help|assist) with that|regenerate response)\b/i;
  const FLAG_TEXT = { typical: "No signals", possibly_suspicious: "Weak signals", suspicious: "Strong signals" };
  const FLAG_ORDER = { typical: 0, possibly_suspicious: 1, suspicious: 2 };

  let thread = null; // { author, statusId } while on a thread page
  let observer = null;
  let scanTimer = null;
  let results = new Map(); // handle -> { handle, flag, reasons }
  let panel = null;
  const cycleIndex = { possibly_suspicious: -1, suspicious: -1 };

  // ---------------------------------------------------------------- lifecycle

  function onRoute() {
    const next = xpage.threadFromPath(location.pathname);
    const same = thread && next && next.statusId === thread.statusId;
    if (same) return;
    teardown();
    thread = next;
    if (!thread) return;
    ensurePanel();
    observer = new MutationObserver(scheduleScan);
    observer.observe(document.body, { childList: true, subtree: true });
    scheduleScan();
  }

  function teardown() {
    if (observer) observer.disconnect();
    observer = null;
    clearTimeout(scanTimer);
    results = new Map();
    document.querySelectorAll(".xbd-dot").forEach((node) => node.remove());
    document.querySelectorAll("[data-xbd-flag]").forEach((node) => node.removeAttribute("data-xbd-flag"));
    if (panel) panel.remove();
    panel = null;
    thread = null;
  }

  // X is a single-page app. Watch the URL instead of relying on full page loads.
  let lastPath = "";
  setInterval(() => {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      onRoute();
    }
  }, 500);

  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, SCAN_DEBOUNCE_MS);
  }

  // ---------------------------------------------------------------- checks

  function normalize(text) {
    return (text || "")
      .toLowerCase()
      .replace(/https?:\/\/\S+/g, "")
      .replace(/@[a-z0-9_]+/g, "")
      .replace(/[^\p{L}\p{N}\s]/gu, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function handleSignal(handle) {
    const digits = (handle.match(/\d/g) || []).length;
    if (/\d{8,}$/.test(handle)) return "handle ends in a long number, like an auto-suggested handle";
    if (digits >= 6) return `handle contains ${digits} digits`;
    return null;
  }

  // Scores every reply on the page. Rerun on each scan, because duplicates only show up as replies load.
  function evaluate(posts) {
    const byText = new Map();
    for (const post of posts) {
      const key = normalize(post.text);
      if (key.length < DUPLICATE_MIN_CHARS) continue;
      if (!byText.has(key)) byText.set(key, new Set());
      byText.get(key).add(post.handle.toLowerCase());
    }

    const out = new Map();
    for (const post of posts) {
      const strong = [];
      const weak = [];
      const facts = [];
      if (post.text && SELF_REVEALING.test(post.text)) strong.push("reply contains a phrase chatbots use about themselves");
      const key = normalize(post.text);
      const others = key.length >= DUPLICATE_MIN_CHARS ? byText.get(key).size - 1 : 0;
      if (others >= 2) strong.push(`same text as replies from ${others} other accounts in this thread`);
      else if (others === 1) weak.push("same text as a reply from one other account in this thread");
      const handle = handleSignal(post.handle);
      if (handle) weak.push(handle);
      if (post.communityNote) facts.push("this reply has a Community Note");

      const flag = strong.length ? "suspicious" : weak.length ? "possibly_suspicious" : "typical";
      const prev = out.get(post.handle.toLowerCase());
      const reasons = [...strong, ...weak, ...facts];
      if (!prev || FLAG_ORDER[flag] > FLAG_ORDER[prev.flag]) {
        out.set(post.handle.toLowerCase(), { handle: post.handle, flag, reasons: reasons.length ? reasons : ["nothing unusual in what is visible"] });
      }
    }
    return out;
  }

  function scan() {
    if (!thread) return;
    const author = thread.author.toLowerCase();
    const posts = xpage.readThreadPosts().filter((p) => p.handle.toLowerCase() !== author && !p.promoted);
    if (!posts.length) {
      setStatus(xpage.selfCheck("thread") ? "Waiting for replies" : "Replies not found on this page");
      return;
    }
    results = evaluate(posts);
    for (const post of posts) decorate(post, results.get(post.handle.toLowerCase()));
    updatePanel();
  }

  // ---------------------------------------------------------------- page decoration

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) node.setAttribute(key, value);
    for (const child of children.flat()) {
      if (child === null || child === undefined) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function decorate(post, result) {
    if (!result) return;
    const article = post.el;
    if (result.flag === "typical") {
      article.removeAttribute("data-xbd-flag");
      const old = article.querySelector(".xbd-dot");
      if (old) old.remove();
      return;
    }
    article.setAttribute("data-xbd-flag", result.flag);
    const existing = article.querySelector(".xbd-dot");
    if (existing && existing.dataset.flag === result.flag && existing.dataset.count === String(result.reasons.length)) return;
    if (existing) existing.remove();

    const link = Array.from(article.querySelectorAll("a[href]")).find((a) => (a.getAttribute("href") || "").toLowerCase() === "/" + post.handle.toLowerCase());
    if (!link) return;
    const label = `${FLAG_TEXT[result.flag]}: ${result.reasons.join(", ")}`;
    const dot = el("span", { class: "xbd-dot", "data-flag": result.flag, "data-count": String(result.reasons.length), tabindex: "0", role: "img", "aria-label": label },
      el("span", { class: "xbd-card", role: "tooltip", "data-theme": XBD.theme() },
        el("span", { class: "xbd-card-title" }, FLAG_TEXT[result.flag]),
        el("ul", {}, result.reasons.map((r) => el("li", {}, r))),
        el("span", { class: "xbd-card-note" }, "Checked in your browser from what this thread shows.")));
    link.after(dot);
  }

  // ---------------------------------------------------------------- panel

  function ensurePanel() {
    if (panel) return;
    panel = el("section", { class: "xbd-thread-panel", "aria-label": "Bot Detector thread scan", "data-theme": XBD.theme() },
      el("div", { class: "xbd-thread-head" },
        el("span", { class: "xbd-thread-title" }, "Thread scan"),
        el("span", { class: "xbd-thread-status", id: "xbd-thread-status", "aria-live": "polite" }, "Scanning")),
      el("div", { class: "xbd-thread-counts" },
        countButton("suspicious"), countButton("possibly_suspicious"), countButton("typical")),
      el("div", { class: "xbd-thread-actions" },
        el("button", { class: "xbd-link-button", type: "button", id: "xbd-open-report" }, "Open report")));
    document.body.appendChild(panel);
    panel.querySelectorAll("[data-cycle]").forEach((button) => button.addEventListener("click", () => cycle(button.dataset.cycle)));
    panel.querySelector("#xbd-open-report").addEventListener("click", openReport);
  }

  function countButton(flag) {
    const attrs = { class: "xbd-count", type: "button", "data-flag": flag, id: `xbd-count-${flag}` };
    if (flag !== "typical") attrs["data-cycle"] = flag;
    else attrs.disabled = "";
    return el("button", attrs, el("span", { class: "xbd-count-num" }, "0"), el("span", { class: "xbd-count-label" }, FLAG_TEXT[flag]));
  }

  function totals() {
    const t = { typical: 0, possibly_suspicious: 0, suspicious: 0 };
    for (const r of results.values()) t[r.flag] += 1;
    return t;
  }

  function setStatus(text) {
    const node = panel && panel.querySelector("#xbd-thread-status");
    if (node) node.textContent = text;
  }

  function updatePanel() {
    if (!panel) return;
    panel.setAttribute("data-theme", XBD.theme());
    const t = totals();
    for (const flag of Object.keys(t)) {
      const num = panel.querySelector(`#xbd-count-${flag} .xbd-count-num`);
      if (num) num.textContent = String(t[flag]);
    }
    setStatus(`${results.size} accounts checked`);
  }

  function cycle(flag) {
    const articles = Array.from(document.querySelectorAll(`article[data-xbd-flag="${flag}"]`));
    if (!articles.length) {
      setStatus("None on screen yet. Scroll to load more replies.");
      return;
    }
    cycleIndex[flag] = (cycleIndex[flag] + 1) % articles.length;
    const target = articles[cycleIndex[flag]];
    target.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    target.classList.add("xbd-flash");
    setTimeout(() => target.classList.remove("xbd-flash"), 1200);
    setStatus(`${cycleIndex[flag] + 1} of ${articles.length} on screen`);
  }

  function openReport() {
    chrome.runtime.sendMessage({
      type: "OPEN_REPORT",
      report: { threadUrl: location.origin + location.pathname, timestamp: Date.now(), totals: totals(), replies: Array.from(results.values()) },
    });
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === "GET_THREAD_STATS") {
      sendResponse({ success: true, data: { on_thread_page: !!thread, totals: totals(), replies: Array.from(results.values()) } });
    }
    return false;
  });

  // Exposed for tests.
  globalThis.XBD.thread = { evaluate, normalize, handleSignal };
})();
