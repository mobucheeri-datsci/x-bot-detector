(function () {
  "use strict";
  const FLAG_TEXT = { suspicious: "Strong signals", possibly_suspicious: "Weak signals", typical: "No signals" };
  const ORDER = ["suspicious", "possibly_suspicious", "typical"];
  // Mark style per flag: solid ink for strong, outlined for weak, a thin muted line for none.
  const MARK_DIR = { suspicious: "bot", possibly_suspicious: "human", typical: "none" };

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

  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

  // A Community Note is a fact about the reply, not a signal about the account.
  // Display only: the stored reason strings and the report payload are unchanged.
  const COMMUNITY_NOTE = /Community Note/i;
  const isNote = (reason) => COMMUNITY_NOTE.test(String(reason || ""));

  // Display only: the stored reason strings stay lowercase.
  const sentenceCase = (text) => {
    const s = String(text || "");
    return s.charAt(0).toUpperCase() + s.slice(1);
  };

  // An evidence mark whose length is a share (0..1). Zero draws no mark, only the baseline.
  function markCell(share, dir) {
    const cell = el("dd", { class: "xbd-mark-cell", "aria-hidden": "true" });
    if (share > 0) {
      const mark = el("span", { class: "xbd-mark", "data-dir": dir });
      mark.style.setProperty("--xbd-len", `${Math.min(100, share * 100).toFixed(1)}%`);
      cell.append(mark);
    }
    return cell;
  }

  function evidenceRow(term, value, share, dir) {
    return [el("dt", {}, term), el("dd", { class: "value" }, value), markCell(share, dir)];
  }

  function fail(text) {
    const page = document.querySelector(".page");
    page.replaceChildren(el("header", { class: "label" }, el("h1", {}, "Thread scan report"), el("p", { class: "note" }, text)));
    page.removeAttribute("aria-busy");
  }

  function ledeText(totals, total) {
    const strong = totals.suspicious || 0;
    const weak = totals.possibly_suspicious || 0;
    if (!total) return "No accounts had been checked when this report was made.";
    const of = `of ${plural(total, "account")}`;
    if (strong && weak) return `${strong} ${of} showed strong signals and ${weak} showed weak signals.`;
    if (strong) return `${strong} ${of} showed strong signals.`;
    if (weak) return `${weak} ${of} showed weak signals.`;
    return total === 1 ? "The one account checked showed no signals." : `None of the ${total} accounts checked showed a signal.`;
  }

  function renderMeta(report) {
    const parts = [];
    const url = String(report.threadUrl || "");
    if (/^https:\/\/(x|twitter)\.com\//.test(url)) {
      parts.push(el("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, url.replace(/^https:\/\//, "")));
    }
    const when = report.timestamp ? new Date(report.timestamp) : null;
    if (when && !Number.isNaN(when.getTime())) {
      parts.push(`Scanned ${when.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`);
    }
    document.getElementById("meta").replaceChildren(...parts.flatMap((part, i) => (i ? [" · ", part] : [part])));
  }

  function render(report) {
    const totals = report.totals || {};
    const replies = Array.isArray(report.replies) ? report.replies : [];
    const total = ORDER.reduce((sum, flag) => sum + (totals[flag] || 0), 0);

    renderMeta(report);
    document.getElementById("lede").textContent = ledeText(totals, total);

    // Summary: the three flags, marks as share of accounts checked.
    document.getElementById("summary").replaceChildren(...ORDER.flatMap((flag) => {
      const count = totals[flag] || 0;
      return evidenceRow(FLAG_TEXT[flag], String(count), total ? count / total : 0, MARK_DIR[flag]);
    }));
    document.getElementById("summary-block").hidden = false;

    const flagged = replies.filter((r) => r.flag !== "typical");

    // Most common reasons, marks as share of flagged accounts.
    const counts = new Map();
    let noted = 0;
    for (const reply of flagged) {
      const reasons = reply.reasons || [];
      if (reasons.some(isNote)) noted += 1;
      for (const reason of reasons) {
        if (!isNote(reason)) counts.set(reason, (counts.get(reason) || 0) + 1);
      }
    }
    const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const reasonList = document.getElementById("reasons");
    reasonList.replaceChildren(...top.flatMap(([reason, count]) =>
      evidenceRow(sentenceCase(reason), plural(count, "account"), count / flagged.length, "bot")));
    reasonList.hidden = !top.length;
    document.getElementById("reasons-empty").hidden = top.length > 0;
    const notes = document.getElementById("reasons-notes");
    // With one flagged account, its row already says it; say it once.
    notes.textContent = noted === 1
      ? "1 of these replies has a Community Note."
      : `${noted} of these replies have a Community Note.`;
    notes.hidden = noted === 0 || flagged.length === 1;

    // Accounts with signals, filterable.
    const filters = document.getElementById("filters");
    const options = [["flagged", "With signals"], ["suspicious", "Strong"], ["possibly_suspicious", "Weak"]];
    let current = "flagged";
    const buttons = options.map(([value, label]) => {
      const button = el("button", { type: "button", "aria-pressed": String(value === current) }, label);
      button.addEventListener("click", () => {
        current = value;
        buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(options[i][0] === current)));
        fillTable();
      });
      return button;
    });
    filters.replaceChildren(...buttons);

    function signalCell(flag) {
      const known = Object.prototype.hasOwnProperty.call(FLAG_TEXT, flag);
      return el("span", { class: "flag", "data-flag": known ? flag : "unknown" },
        known ? FLAG_TEXT[flag] : "Unknown",
        flag === "suspicious" || flag === "possibly_suspicious" ? el("span", { class: "flag-mark", "data-flag": flag, "aria-hidden": "true" }) : null);
    }

    // Signals as a list; a Community Note as a separate muted line after it.
    function reasonsCell(reasons) {
      const signals = reasons.filter((reason) => !isNote(reason));
      return el("td", { class: "reasons", role: "cell" },
        signals.length ? el("ul", {}, signals.map((reason) => el("li", {}, sentenceCase(reason)))) : null,
        reasons.some(isNote) ? el("p", { class: "aside" }, "This reply has a Community Note.") : null);
    }

    function fillTable() {
      const rows = replies
        .filter((r) => (current === "flagged" ? r.flag !== "typical" : r.flag === current))
        .sort((a, b) => ORDER.indexOf(a.flag) - ORDER.indexOf(b.flag));
      const body = document.getElementById("rows");
      const status = document.getElementById("filter-status");
      if (!rows.length) {
        body.replaceChildren(el("tr", { role: "row" }, el("td", { colspan: "3", class: "empty", role: "cell" }, "No accounts match this filter.")));
        status.textContent = "No accounts match this filter.";
        return;
      }
      status.textContent = `${plural(rows.length, "account")} shown`;
      body.replaceChildren(...rows.map((r) => {
        const handle = /^[A-Za-z0-9_]{1,15}$/.test(r.handle || "") ? r.handle : null;
        return el("tr", { role: "row" },
          el("td", { class: "account", role: "cell" }, handle
            ? el("a", { href: `https://x.com/${handle}`, target: "_blank", rel: "noopener noreferrer" }, "@" + handle)
            : el("span", { class: "unknown" }, "Unknown account")),
          el("td", { class: "signals", role: "cell" }, signalCell(r.flag)),
          reasonsCell(r.reasons || []));
      }));
    }
    fillTable();

    // Quiet until it matters: with no flagged accounts the note already says so,
    // so the reasons and accounts sections stay out of the way.
    document.getElementById("reasons-block").hidden = !flagged.length;
    document.getElementById("accounts-block").hidden = !flagged.length;
    document.getElementById("closing").hidden = false;
    document.querySelector(".page").removeAttribute("aria-busy");
  }

  const id = new URLSearchParams(location.search).get("id");
  if (!id) return fail("Open this report from the thread scan panel on X.");
  chrome.storage.session.get("report:" + id, (stored) => {
    const report = stored["report:" + id];
    if (!report) return fail("This report is no longer available. Reports are kept only until the browser closes.");
    render(report);
  });
})();
