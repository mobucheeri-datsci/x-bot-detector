(function () {
  "use strict";
  const FLAG_TEXT = { suspicious: "Strong signals", possibly_suspicious: "Weak signals", typical: "No signals" };
  const ORDER = ["suspicious", "possibly_suspicious", "typical"];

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

  function fail(text) {
    document.querySelector(".page").replaceChildren(el("h1", {}, "Thread scan report"), el("p", { class: "empty" }, text));
  }

  function render(report) {
    const totals = report.totals || {};
    const replies = Array.isArray(report.replies) ? report.replies : [];
    const total = ORDER.reduce((sum, flag) => sum + (totals[flag] || 0), 0);

    const meta = document.getElementById("meta");
    const url = String(report.threadUrl || "");
    if (/^https:\/\/(x|twitter)\.com\//.test(url)) {
      meta.append("Thread: ", el("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, url.replace(/^https:\/\//, "")));
    }
    if (report.timestamp) meta.append(` · Scanned ${new Date(report.timestamp).toLocaleString()}`);

    const summary = document.getElementById("summary");
    summary.replaceChildren(...ORDER.map((flag) =>
      el("div", { class: "stat", "data-flag": flag }, el("div", { class: "num" }, String(totals[flag] || 0)), el("div", { class: "label" }, FLAG_TEXT[flag]))));
    if (total) {
      summary.after(el("div", { class: "bar", role: "img", "aria-label": ORDER.map((f) => `${totals[f] || 0} ${FLAG_TEXT[f].toLowerCase()}`).join(", ") },
        ORDER.filter((f) => totals[f]).map((f) => el("span", { "data-flag": f, style: { width: `${(totals[f] / total) * 100}%` } }))));
    }

    const counts = new Map();
    for (const reply of replies) {
      if (reply.flag === "typical") continue;
      for (const reason of reply.reasons || []) counts.set(reason, (counts.get(reason) || 0) + 1);
    }
    const reasons = document.getElementById("reasons");
    const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
    reasons.replaceChildren(...(top.length
      ? top.map(([reason, count]) => el("div", { class: "reason" }, el("span", {}, reason), el("span", { class: "count" }, `${count} account${count === 1 ? "" : "s"}`)))
      : [el("p", { class: "empty" }, "No account in this thread showed a signal.")]));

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

    function fillTable() {
      const rows = replies
        .filter((r) => (current === "flagged" ? r.flag !== "typical" : r.flag === current))
        .sort((a, b) => ORDER.indexOf(a.flag) - ORDER.indexOf(b.flag));
      const body = document.getElementById("rows");
      if (!rows.length) {
        body.replaceChildren(el("tr", {}, el("td", { colspan: "3", class: "empty" }, "No accounts match this filter.")));
        return;
      }
      body.replaceChildren(...rows.map((r) => {
        const handle = /^[A-Za-z0-9_]{1,15}$/.test(r.handle || "") ? r.handle : null;
        return el("tr", {},
          el("td", {}, handle ? el("a", { href: `https://x.com/${handle}`, target: "_blank", rel: "noopener noreferrer" }, "@" + handle) : "unknown"),
          el("td", {}, el("span", { class: "pill", "data-flag": r.flag }, FLAG_TEXT[r.flag] || "Unknown")),
          el("td", {}, el("ul", {}, (r.reasons || []).map((reason) => el("li", {}, reason)))));
      }));
    }
    fillTable();
  }

  const id = new URLSearchParams(location.search).get("id");
  if (!id) return fail("Open this report from the thread scan panel on X.");
  chrome.storage.session.get("report:" + id, (stored) => {
    const report = stored["report:" + id];
    if (!report) return fail("This report is no longer available. Reports are kept only until the browser closes.");
    render(report);
  });
})();
