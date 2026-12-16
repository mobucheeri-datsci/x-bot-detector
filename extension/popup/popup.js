(function () {
  "use strict";
  const view = document.getElementById("view");
  const POLL_MS = 500;
  const POLL_LIMIT = 30;
  const FLAG_TEXT = { suspicious: "Strong signals", possibly_suspicious: "Weak signals", typical: "No signals" };
  const FLAG_MARK = { suspicious: "bot", possibly_suspicious: "human", typical: "none" };
  const ESTIMATE_NOTE = "An estimate from public profile numbers, not a verdict.";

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

  function show(...nodes) {
    view.replaceChildren(...nodes);
  }

  function plural(n, one, many) {
    return `${n} ${n === 1 ? one : many}`;
  }

  // Display only: every sentence starts with a capital and ends with a full stop.
  // The API's feature descriptions are lowercase phrases; show them as labels.
  function termCase(text) {
    const t = String(text || "");
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  function sentence(text) {
    const s = String(text).trim();
    if (!s) return "";
    const capped = s.charAt(0).toUpperCase() + s.slice(1);
    return /[.!?]$/.test(capped) ? capped : capped + ".";
  }

  // ---------------------------------------------------------------- messages

  function message(title, body) {
    show(el("section", { class: "message" },
      el("h1", { class: "message-title" }, title),
      body ? el("p", { class: "label-note" }, body) : null));
  }

  let loadingNode = null;

  function loading(text) {
    // The poll calls this every half second; keep the same node so the
    // track keeps sliding instead of restarting and the live region stays quiet.
    if (loadingNode && loadingNode.parentNode === view) return;
    loadingNode = el("section", { class: "loading" },
      el("div", { class: "loading-track", "aria-hidden": "true" }),
      el("p", { class: "label-note" }, text));
    show(loadingNode);
  }

  // ---------------------------------------------------------------- evidence

  // The dd keeps its definition semantics; the labelled image is the span inside it.
  function markCell(len, dir, label) {
    const attrs = label ? { class: "xbd-mark-cell", role: "img", "aria-label": label } : { class: "xbd-mark-cell", "aria-hidden": "true" };
    return el("dd", { class: "mark" },
      el("span", attrs, len === null ? null : el("span", { class: "xbd-mark", "data-dir": dir, style: { "--xbd-len": `${len}%` } })));
  }

  function evidenceRow(term, value, mark) {
    return el("div", { class: "evidence-row" },
      el("dt", {}, term),
      el("dd", { class: "value" }, value),
      mark);
  }

  // `body` is either a list of rows (wrapped in a dl) or one empty-state node.
  function evidenceGroup(heading, body) {
    return el("div", { class: "evidence-group" },
      heading ? el("h2", { class: "evidence-heading" }, heading) : null,
      Array.isArray(body) ? el("dl", {}, body) : body);
  }

  function contributionRows(entries, dir) {
    // An empty group is a sentence, not a term with no description.
    if (!entries || entries.length === 0) return el("p", { class: "evidence-empty" }, "No strong signals");
    return entries.map((entry) => {
      const pct = Math.max(0, Math.min(100, Math.round(entry.percentage || 0)));
      return evidenceRow(termCase(entry.description || entry.feature), entry.value,
        markCell(pct, dir, `${pct} percent of the explanation`));
    });
  }

  // ---------------------------------------------------------------- profile

  function scale(data) {
    const pct = (v) => Math.max(0, Math.min(100, v * 100));
    const low = pct(data.threshold - data.margin);
    const high = pct(data.threshold + data.margin);
    const unclear = el("span", { class: "end-unclear", style: { left: `${(low + high) / 2}%` } }, "Unclear");
    const node = el("div", { class: "scale", role: "img",
      "aria-label": `Score ${data.bot_score} of 100, where 0 is like a person and 100 is like automation. Unclear from ${Math.round(low)} to ${Math.round(high)}.` },
      el("div", { class: "scale-track" },
        el("div", { class: "scale-line" }),
        el("div", { class: "scale-band", style: { left: `${low}%`, width: `${high - low}%` } }),
        el("div", { class: "scale-tick", style: { left: `${pct(data.bot_probability)}%` } })),
      el("div", { class: "scale-ends", "aria-hidden": "true" },
        el("span", { class: "end-person" }, "Like a person"),
        unclear,
        el("span", { class: "end-automation" }, "Like automation")));
    return { node, unclear };
  }

  // "Unclear" sits centred under the band, but the band ends close to the
  // right edge, so nudge it clear of the end labels when they would touch.
  function placeUnclear(ends, unclear) {
    const box = ends.getBoundingClientRect();
    if (!box.width) return;
    const gap = 12;
    const width = unclear.getBoundingClientRect().width;
    const leftEnd = ends.querySelector(".end-person").getBoundingClientRect().right - box.left;
    const rightEnd = ends.querySelector(".end-automation").getBoundingClientRect().left - box.left;
    const centre = (parseFloat(unclear.style.left) / 100) * box.width;
    const min = leftEnd + gap;
    const max = rightEnd - gap - width;
    const left = min > max ? centre - width / 2 : Math.max(min, Math.min(max, centre - width / 2));
    unclear.style.left = `${left}px`;
    unclear.classList.add("is-placed");
  }

  // A missing join date already has its own signal in the note
  // ("Join date not visible, so the score is less certain"); say it there only.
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

  // The signals as plain sentences, as on the profile panel. A signal that
  // opens by restating the title ("Verified organization. ...") loses that
  // opening, so nothing is said twice.
  function noteText(data) {
    if (data.label === "insufficient_data") return "Not enough of this profile is visible to score it.";
    const title = sentence(data.display_label || "").toLowerCase();
    return (data.signals || [])
      .map(sentence)
      .map((s) => (title && s.toLowerCase().startsWith(title) ? sentence(s.slice(title.length)) : s))
      .filter(Boolean)
      .join(" ");
  }

  function showProfile(state) {
    const data = state.data;
    const scored = typeof data.bot_probability === "number" && data.label !== "organization";
    const medium = scored
      ? `@${data.username} · ${data.bot_score} of 100 · ${ESTIMATE_NOTE}`
      : data.label === "automated" ? `@${data.username} · Not scored.` : `@${data.username}`;
    const note = noteText(data);
    const contribs = data.contributions;
    const sc = scored ? scale(data) : null;

    show(el("section", { class: "label", "data-label": data.label },
      el("h1", { class: "label-title" }, data.display_label || "Unknown"),
      el("p", { class: "label-medium" }, medium),
      note ? el("p", { class: "label-note" }, note) : null,
      sc ? sc.node : null,
      scored && contribs ? el("div", { class: "evidence" },
        evidenceGroup("Toward automated", contributionRows(contribs.toward_bot, "bot")),
        evidenceGroup("Toward person", contributionRows(contribs.toward_human, "human"))) : null,
      el("div", { class: "label-foot" },
        factLines(data, state.facts || {}, scored).map((line) => el("span", {}, line)),
        el("span", {}, "The panel on the profile shows the same label."))));

    if (sc) requestAnimationFrame(() => placeUnclear(sc.node.querySelector(".scale-ends"), sc.unclear));
  }

  // ---------------------------------------------------------------- thread

  // Same sentence as the floating summary's title in thread.js: the title
  // names the strongest kind of signal; the counts sit in the grid below.
  function threadTitle(t, total) {
    if (!total) return "No replies checked yet";
    if (t.suspicious) return "Replies with strong signals";
    if (t.possibly_suspicious) return "Replies with weak signals";
    return `No signals in ${plural(total, "account", "accounts")}`;
  }

  function showThread(data) {
    const t = data.totals || {};
    const total = (t.typical || 0) + (t.possibly_suspicious || 0) + (t.suspicious || 0);
    if (!total) {
      message("Scanning this thread", "Scroll the replies and open this again in a few seconds.");
      return;
    }
    const flagged = (t.suspicious || 0) + (t.possibly_suspicious || 0);
    // The footer already says checks run in the browser, so the medium line is
    // the count alone; with nothing flagged the title carries the count, so
    // there is no medium line at all.
    const head = [
      el("h1", { class: "label-title" }, threadTitle(t, total)),
      flagged ? el("p", { class: "label-medium" }, `${plural(total, "account", "accounts")} checked`) : null,
    ];
    // The report stays one click away even for a clean thread, as it always was.
    const button = el("button", { class: "primary", type: "button" }, "Open full report");
    button.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "OPEN_REPORT", report: { threadUrl: data.url, timestamp: Date.now(), totals: t, replies: data.replies } });
      window.close();
    });
    // Quiet until it matters: with nothing flagged the label is its title
    // and the report button, without the count grid.
    if (!flagged) {
      show(el("section", { class: "label" }, head, button));
      return;
    }
    const rows = ["suspicious", "possibly_suspicious", "typical"].map((flag) => {
      const count = t[flag] || 0;
      const len = count ? Math.round((count / total) * 100) : null;
      return evidenceRow(FLAG_TEXT[flag], String(count), markCell(len, FLAG_MARK[flag], null));
    });
    show(el("section", { class: "label" },
      head,
      el("div", { class: "evidence" }, evidenceGroup(null, rows)),
      button));
  }

  // ---------------------------------------------------------------- wiring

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
