(function () {
  "use strict";
  const view = document.getElementById("view");
  const POLL_MS = 500;
  const POLL_LIMIT = 30;
  const FLAG_TEXT = { suspicious: "Strong signals", possibly_suspicious: "Weak signals", typical: "No signals" };

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (key === "style") Object.assign(node.style, value);
      else node.setAttribute(key, value);
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function show(...nodes) {
    view.replaceChildren(...nodes);
  }

  function message(title, body) {
    show(el("div", { class: "empty" }, el("h2", {}, title), body ? el("p", {}, body) : null));
  }

  function loading(text) {
    show(el("div", { class: "empty" }, el("div", { class: "spinner", role: "presentation" }), el("p", {}, text)));
  }

  function scale(data) {
    const pct = (v) => Math.max(0, Math.min(100, v * 100));
    const low = pct(data.threshold - data.margin);
    const high = pct(data.threshold + data.margin);
    return el("div", { class: "scale", role: "img", "aria-label": `Score ${data.bot_score} out of 100` },
      el("div", { class: "track" },
        el("div", { class: "zone", style: { width: `${low}%` } }),
        el("div", { class: "zone", style: { width: `${high - low}%` } }),
        el("div", { class: "zone", style: { width: `${100 - high}%` } }),
        el("div", { class: "marker", style: { left: `${pct(data.bot_probability)}%` } })),
      el("div", { class: "scale-labels", "aria-hidden": "true" },
        el("span", { style: { width: `${low}%` } }, "Person-like"),
        el("span", { style: { width: `${high - low}%` } }, "Unclear"),
        el("span", { style: { width: `${100 - high}%` } }, "Automated")));
  }

  function showProfile(state) {
    const data = state.data;
    const scored = typeof data.bot_probability === "number" && data.label !== "organization";
    show(el("section", { "data-label": data.label },
      el("div", { class: "handle" }, "@" + data.username),
      el("div", { class: "verdict-row" },
        el("div", { class: "verdict" }, data.display_label || "Unknown"),
        scored ? el("div", { class: "score" }, el("strong", {}, String(data.bot_score)), " / 100") : null),
      scored ? scale(data) : null,
      el("ul", { class: "signals" }, (data.signals || []).map((s) => el("li", {}, s))),
      el("p", { class: "muted small" }, "An estimate from public profile numbers, not a verdict. The panel on the profile page shows why.")));
  }

  function showThread(data) {
    const t = data.totals || {};
    const total = (t.typical || 0) + (t.possibly_suspicious || 0) + (t.suspicious || 0);
    if (!total) {
      message("Scanning this thread", "Scroll the replies and open this again in a few seconds.");
      return;
    }
    const button = el("button", { class: "button", type: "button" }, "Open full report");
    button.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "OPEN_REPORT", report: { threadUrl: data.url, timestamp: Date.now(), totals: t, replies: data.replies } });
      window.close();
    });
    show(el("section", {},
      el("div", { class: "verdict-row" }, el("div", { class: "verdict" }, "Thread scan"), el("div", { class: "score" }, `${total} accounts`)),
      el("div", { class: "counts" },
        ["suspicious", "possibly_suspicious", "typical"].map((flag) =>
          el("div", { class: "count", "data-flag": flag }, el("span", { class: "num" }, String(t[flag] || 0)), el("span", { class: "muted" }, FLAG_TEXT[flag])))),
      button));
  }

  function ask(tabId, type) {
    return new Promise((resolve) => {
      chrome.tabs.sendMessage(tabId, { type }, (response) => {
        resolve(chrome.runtime.lastError ? null : response);
      });
    });
  }

  async function pollProfile(tabId, attempt = 0) {
    const response = await ask(tabId, "GET_RESULT");
    if (!response) {
      message("Reload the X tab", "The extension was updated or installed after this tab opened.");
      return;
    }
    const state = response.state || {};
    if (state.status === "scored") return showProfile(state);
    if (state.status === "not_profile" || state.status === "idle") return message("Open a profile or a post", "Visit a profile to see an estimate, or a post to scan its replies.");
    if (state.status === "unreadable") return message("This profile could not be read", "It may be protected, suspended or missing, or X changed its page. No score is shown rather than a wrong one.");
    if (state.status === "error") return message("No score right now", state.error);
    if (attempt >= POLL_LIMIT) return message("Still working", "The scoring service may be waking up. Try again in a minute.");
    loading("Reading the profile");
    setTimeout(() => pollProfile(tabId, attempt + 1), POLL_MS);
  }

  chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
    const tab = tabs[0];
    const url = tab && tab.url ? new URL(tab.url) : null;
    if (!url || !/^(x|twitter)\.com$/.test(url.hostname)) {
      message("Open X to use this", "Visit a profile to see an estimate, or a post to scan its replies.");
      return;
    }
    if (/^\/[A-Za-z0-9_]{1,15}\/status\/\d+/.test(url.pathname)) {
      const response = await ask(tab.id, "GET_THREAD_STATS");
      if (!response) return message("Reload the X tab", "The extension was updated or installed after this tab opened.");
      return showThread({ ...response.data, url: url.origin + url.pathname });
    }
    pollProfile(tab.id);
  });
})();
