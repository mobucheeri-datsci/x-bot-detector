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
      state = { status: "scored", handle, data: localResult(handle, "automated", "Says it is automated", [`Run by @${facts.automated_by}, according to the account's own label.`]), facts };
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

  // The panel is a wall label: closed it is one calm line (verdict, score,
  // chevron); open it reads title, medium line, note, scale, evidence, foot.

  const ISSUE_URL = "https://github.com/mobucheeri-datsci/x-bot-detector/issues/new?template=inaccurate_score.yml";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const UNSCORED = new Set(["organization", "insufficient_data", "automated"]);

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (key === "style") {
        for (const [prop, v] of Object.entries(value)) {
          if (prop.startsWith("--")) node.style.setProperty(prop, v);
          else node.style[prop] = v;
        }
      } else node.setAttribute(key, value);
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function chevron() {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "xbd-chevron");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("width", "20");
    svg.setAttribute("height", "20");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", "M5 7.5l5 5 5-5");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.5");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    return svg;
  }

  function removePanel() {
    const existing = document.getElementById("xbd-panel");
    if (existing) existing.remove();
  }

  function clampPct(v) {
    return Math.max(0, Math.min(100, Number(v) || 0));
  }

  // A hairline track, the Unclear band drawn in grey, and an ink tick at the score.
  function scale(data) {
    const pct = (v) => clampPct(v * 100);
    const low = pct(data.threshold - data.margin);
    const high = pct(data.threshold + data.margin);
    const at = pct(data.bot_probability);
    return el("div", { class: "xbd-scale", role: "img", "aria-label": `Score ${data.bot_score} of 100, where 0 is like a person and 100 is like automation. Unclear from ${Math.round(low)} to ${Math.round(high)}.` },
      el("div", { class: "xbd-scale-rail" },
        el("span", { class: "xbd-scale-track" }),
        el("span", { class: "xbd-scale-band", style: { left: `${low}%`, width: `${high - low}%` } }),
        el("span", { class: "xbd-scale-tick", style: { "--xbd-at": `${at}%` } })),
      el("div", { class: "xbd-scale-ends" },
        el("span", { class: "xbd-scale-end" }, "Like a person"),
        el("span", { class: "xbd-scale-mid", style: { left: `${(low + high) / 2}%` } }, "Unclear"),
        el("span", { class: "xbd-scale-end" }, "Like automation")));
  }

  // One evidence group: a heading row, then term / value / mark rows.
  // `start` continues the row count across groups so the marks draw in one sweep.
  function bars(entries, direction, heading, start) {
    const headingId = `xbd-ev-${direction}`;
    const rows = !entries || entries.length === 0
      ? [el("div", { class: "xbd-ev-empty" }, "No strong signals")]
      : entries.map((entry, i) => {
        const pct = Math.round(clampPct(entry.percentage));
        return el("div", { class: "xbd-ev-row", style: { "--xbd-i": String(start + i) } },
          el("span", { class: "xbd-ev-term" }, termCase(entry.description || entry.feature)),
          el("span", { class: "xbd-ev-value" }, entry.value),
          el("span", { class: "xbd-mark-cell", role: "img", "aria-label": `${pct} percent of the explanation` },
            el("span", { class: "xbd-mark", "data-dir": direction, style: { "--xbd-len": `${pct}%` } })));
      });
    return el("div", { class: "xbd-ev-group", role: "group", "aria-labelledby": headingId },
      el("div", { class: "xbd-ev-head", id: headingId }, heading),
      rows);
  }

  function evidence(contributions) {
    const towardBot = contributions.toward_bot || [];
    const towardHuman = contributions.toward_human || [];
    return el("div", { class: "xbd-evidence" },
      bars(towardBot, "bot", "Toward automated", 0),
      bars(towardHuman, "human", "Toward person", towardBot.length));
  }

  // A missing join date already has its own signal in the note
  // ("Join date not visible, so the score is less certain"); say it there only,
  // as the popup does.
  const JOIN_DATE_SIGNAL = /^join date not visible/i;

  function factLines(data, facts, scored) {
    const lines = [];
    if (facts.verified_since) lines.push(`Verified since ${facts.verified_since}, from About this account`);
    if (facts.connected_via) lines.push(`Connected via ${facts.connected_via}`);
    const names = { account_age_days: "join date", bio: "bio", verified_type: "checkmark type" };
    const joinDateInNote = (data.signals || []).some((s) => JOIN_DATE_SIGNAL.test(String(s).trim()));
    const unknown = (data.missing_fields || [])
      .filter((f) => !(f === "account_age_days" && joinDateInNote))
      .map((f) => names[f])
      .filter(Boolean);
    if (scored && unknown.length) lines.push(`Not visible, so not used: ${unknown.join(", ")}`);
    return lines;
  }

  // The API's feature descriptions are lowercase phrases; show them as labels.
  function termCase(text) {
    const t = String(text || "");
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  function sentence(text) {
    const s = String(text || "").trim();
    if (!s) return "";
    return /[.!?]$/.test(s) ? s : `${s}.`;
  }

  // The signals as plain sentences. A signal that opens by restating the title
  // ("Verified organization. ...") loses that opening, so nothing is said twice.
  function noteText(data) {
    if (data.label === "insufficient_data") return "Not enough of this profile is visible to score it.";
    const title = sentence(data.display_label).toLowerCase();
    return (data.signals || [])
      .map(sentence)
      .map((s) => (title && s.toLowerCase().startsWith(title) ? s.slice(title.length).trim() : s))
      .filter(Boolean)
      .join(" ");
  }

  function injectPanel(data, facts) {
    removePanel();
    const header = xpage.findProfileHeader(data.username);
    if (!header || !header.parentElement) return;

    const scored = typeof data.bot_probability === "number" && !UNSCORED.has(data.label);
    const note = noteText(data);
    const footLines = factLines(data, facts, scored);
    const medium = scored
      ? `${data.bot_score} of 100 · An estimate from public profile numbers, not a verdict.`
      // The organization and not-enough-data notes already say the account is not scored.
      : data.label === "automated" ? "Not scored." : null;

    const summary = el("summary", { class: "xbd-summary" },
      el("span", { class: "xbd-title" }, data.display_label || "Unknown"),
      scored ? el("span", { class: "xbd-summary-score" }, `${data.bot_score} of 100`) : null,
      chevron());

    const body = el("div", { class: "xbd-body" },
      medium ? el("p", { class: "xbd-medium" }, medium) : null,
      note ? el("p", { class: "xbd-note" }, note) : null,
      scored ? scale(data) : null,
      scored && data.contributions ? evidence(data.contributions) : null,
      el("div", { class: "xbd-foot" },
        footLines.length ? el("div", { class: "xbd-foot-facts" }, footLines.map((line) => el("p", {}, line))) : null,
        el("a", { class: "xbd-foot-action", href: ISSUE_URL, target: "_blank", rel: "noopener noreferrer" }, "Wrong score?")));

    const panel = el("details", {
      id: "xbd-panel",
      class: "xbd-panel",
      dir: "ltr",
      "data-theme": XBD.theme(),
      "data-label": data.label,
      "aria-label": "Second opinion on this account",
    }, summary, body);

    header.parentElement.insertBefore(panel, header.nextSibling);
  }

  lastUrl = location.href;
  onNavigate();
})();
