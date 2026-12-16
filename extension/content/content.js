(function () {
  "use strict";
  const xpage = globalThis.XBD.xpage;

  const HEADER_WAIT_MS = 8000;
  const POLL_MS = 300;

  let lastUrl = "";
  let generation = 0; // increases on every navigation, so stale work is dropped
  let state = { status: "idle" };

  new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      onNavigate();
    }
  }).observe(document.body, { childList: true, subtree: true });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === "GET_RESULT") {
      sendResponse({ success: true, state });
      return false;
    }
    return false;
  });

  function onNavigate() {
    const myGeneration = ++generation;
    removePanel();
    const aboutMatch = location.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/about\/?$/);
    if (aboutMatch) {
      state = { status: "not_profile" };
      waitFor(() => readAboutPage(aboutMatch[1]), myGeneration);
      return;
    }
    const handle = xpage.profileHandleFromPath(location.pathname);
    if (!handle) {
      state = { status: "not_profile" };
      return;
    }
    state = { status: "reading", handle };
    waitFor(() => {
      const result = xpage.readProfile(handle);
      return result.ready ? result : null;
    }, myGeneration).then((result) => {
      if (myGeneration !== generation) return;
      if (!result) {
        // The header never appeared: suspended, protected, missing, or X changed its page.
        state = { status: "unreadable", handle };
        return;
      }
      handleProfile(handle, result, myGeneration);
    });
  }

  function waitFor(read, myGeneration) {
    const deadline = Date.now() + HEADER_WAIT_MS;
    return new Promise((resolve) => {
      const tick = () => {
        if (myGeneration !== generation) return resolve(null);
        const value = read();
        if (value) return resolve(value);
        if (Date.now() > deadline) return resolve(null);
        setTimeout(tick, POLL_MS);
      };
      tick();
    });
  }

  async function handleProfile(handle, result, myGeneration) {
    const about = await readAboutFacts(handle);
    const facts = { ...result.facts, ...about };

    if (facts.automated_by) {
      state = { status: "scored", handle, data: localResult(handle, "automated", "Says it is automated", [`This account labels itself as automated, run by @${facts.automated_by}.`]), facts };
      injectPanel(state.data, facts);
      return;
    }
    const required = ["followers_count", "following_count", "tweet_count"];
    if (required.some((field) => result.profile[field] === null)) {
      state = { status: "scored", handle, data: localResult(handle, "insufficient_data", "Not enough data", ["Not enough of this profile is visible to score it."]), facts };
      injectPanel(state.data, facts);
      return;
    }

    chrome.runtime.sendMessage({ type: "PREDICT", profile: result.profile }, (response) => {
      if (chrome.runtime.lastError || myGeneration !== generation) return;
      if (response && response.success) {
        state = { status: "scored", handle, data: response.data, facts };
        injectPanel(response.data, facts);
      } else {
        state = { status: "error", handle, error: (response && response.error) || "Could not score this profile." };
      }
    });
  }

  function localResult(handle, label, displayLabel, signals) {
    return { username: handle, label, display_label: displayLabel, signals, bot_probability: null, contributions: null };
  }

  // ---------------------------------------------------------------- About this account

  // Reads the page only when the user opens it. The "Account based in" row is never read.
  function readAboutPage(handle) {
    const lines = (document.body.innerText || "").split("\n").map((s) => s.trim()).filter(Boolean);
    const after = (label) => {
      const index = lines.findIndex((line) => line === label);
      return index >= 0 && index + 1 < lines.length ? lines[index + 1] : null;
    };
    if (!lines.includes("About this account")) return null;
    const verified = after("Verified");
    const facts = {
      verified_since: verified && /^Since\s/.test(verified) ? verified.replace(/^Since\s+/, "") : null,
      connected_via: after("Connected via"),
      at: Date.now(),
    };
    chrome.storage.local.set({ ["about:" + handle.toLowerCase()]: facts });
    return facts;
  }

  async function readAboutFacts(handle) {
    const key = "about:" + handle.toLowerCase();
    const stored = await chrome.storage.local.get(key);
    const facts = stored[key];
    return facts ? { verified_since: facts.verified_since, connected_via: facts.connected_via } : {};
  }

  // ---------------------------------------------------------------- panel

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

  function removePanel() {
    const existing = document.getElementById("xbd-panel");
    if (existing) existing.remove();
  }

  function scale(data) {
    const pct = (v) => Math.max(0, Math.min(100, v * 100));
    const low = pct(data.threshold - data.margin);
    const high = pct(data.threshold + data.margin);
    return el("div", { class: "xbd-scale", role: "img", "aria-label": `Score ${data.bot_score} out of 100. Unclear from ${Math.round(low)} to ${Math.round(high)}.` },
      el("div", { class: "xbd-scale-track" },
        el("div", { class: "xbd-scale-zone", style: { width: `${low}%` } }),
        el("div", { class: "xbd-scale-zone", style: { width: `${high - low}%` } }),
        el("div", { class: "xbd-scale-zone", style: { width: `${100 - high}%` } }),
        el("div", { class: "xbd-scale-marker", style: { left: `${pct(data.bot_probability)}%` } })),
      el("div", { class: "xbd-scale-labels", "aria-hidden": "true" },
        el("span", { style: { width: `${low}%` } }, "Person-like"),
        el("span", { style: { width: `${high - low}%` } }, "Unclear"),
        el("span", { style: { width: `${100 - high}%` } }, "Automated")));
  }

  function bars(entries, direction) {
    if (!entries || entries.length === 0) return [el("div", { class: "xbd-empty" }, "No strong signals")];
    return entries.map((entry) => {
      const pct = Math.round(entry.percentage || 0);
      return el("div", { class: "xbd-bar" },
        el("div", { class: "xbd-bar-text" },
          el("span", {}, entry.description || entry.feature),
          el("span", { class: "xbd-bar-value" }, entry.value)),
        el("div", { class: "xbd-bar-track", role: "img", "aria-label": `${pct} percent of the explanation` },
          el("div", { class: "xbd-bar-fill", "data-dir": direction, style: { width: `${pct}%` } })));
    });
  }

  function factLines(data, facts) {
    const lines = [];
    if (facts.verified_since) lines.push(`Verified since ${facts.verified_since}, from About this account`);
    if (facts.connected_via) lines.push(`Connected via ${facts.connected_via}`);
    const names = { account_age_days: "join date", bio: "bio", verified_type: "checkmark type" };
    const unknown = (data.missing_fields || []).map((f) => names[f]).filter(Boolean);
    if (unknown.length) lines.push(`Not visible, so not used: ${unknown.join(", ")}`);
    return lines;
  }

  function injectPanel(data, facts) {
    removePanel();
    const header = xpage.findProfileHeader(data.username);
    if (!header || !header.parentElement) return;

    const scored = typeof data.bot_probability === "number" && data.label !== "organization";
    const contribs = data.contributions || { toward_bot: [], toward_human: [] };
    const facts_ = factLines(data, facts);

    const panel = el("section", { id: "xbd-panel", class: "xbd-panel", "data-theme": XBD.theme(), "data-label": data.label, "aria-label": "Bot Detector" },
      el("div", { class: "xbd-panel-top" },
        el("div", {},
          el("div", { class: "xbd-eyebrow" }, "Bot Detector"),
          el("div", { class: "xbd-verdict" }, data.display_label || "Unknown")),
        scored ? el("div", { class: "xbd-score" }, el("strong", {}, String(data.bot_score)), " / 100") : null),
      scored ? scale(data) : null,
      el("ul", { class: "xbd-signals" }, (data.signals || []).map((s) => el("li", {}, s))),
      scored ? el("details", { class: "xbd-why" },
        el("summary", {}, "Why this score"),
        el("div", { class: "xbd-why-grid" },
          el("div", {}, el("div", { class: "xbd-why-title" }, "Toward automated"), bars(contribs.toward_bot, "bot")),
          el("div", {}, el("div", { class: "xbd-why-title" }, "Toward person"), bars(contribs.toward_human, "human")))) : null,
      facts_.length ? el("div", { class: "xbd-facts" }, facts_.map((line) => el("div", {}, line))) : null,
      el("div", { class: "xbd-footer" },
        el("span", {}, "An estimate from public profile numbers, not a verdict."),
        el("a", { href: "https://github.com/mobucheeri-datsci/x-bot-detector/issues/new?template=inaccurate_score.yml", target: "_blank", rel: "noopener noreferrer" }, "Wrong score?")));

    header.parentElement.insertBefore(panel, header.nextSibling);
  }

  lastUrl = location.href;
  onNavigate();
})();
