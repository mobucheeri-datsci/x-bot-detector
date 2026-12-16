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
    hideCard();
    if (card) card.remove();
    card = null;
    clearTimeout(statusHoldTimer);
    statusHoldTimer = null;
    clearTimeout(liveTimer);
    statusHoldUntil = 0;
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
    syncVisibility();
  }, 500);

  // X's photo and video viewer, its engagement lists and its dialogs sit over
  // the thread. Step aside while they are open; the results are kept.
  const OVERLAY_PATH = /\/status\/\d+\/(photo|video|analytics|quotes|retweets|likes)\b/;

  function syncVisibility() {
    if (!panel) return;
    const covered = OVERLAY_PATH.test(location.pathname) || !!document.querySelector('[aria-modal="true"]');
    if (panel.hidden !== covered) panel.hidden = covered;
    if (covered && activeMarker) hideCard();
  }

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
    } else {
      results = evaluate(posts);
      for (const post of posts) decorate(post, results.get(post.handle.toLowerCase()));
      updatePanel();
    }
    syncVisibility();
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

  // One card serves every marker. It lives on <body>, fixed to the viewport,
  // so X's reply layout cannot clip it and it can be kept on screen.
  const CARD_ID = "xbd-card";
  const HOVER_SHOW_MS = 200;
  const HOVER_HIDE_MS = 150;
  const VIEWPORT_EDGE = 8;
  const CARD_GAP = 8;

  let card = null;
  let activeMarker = null;
  let pinned = false;     // opened by click, tap, Enter or Space: stays open when the pointer leaves
  let hovering = false;   // a mouse is over the active marker or the card
  let pressing = false;   // a press on a marker is in progress
  let pressInCard = false;
  let showTimer = null;
  let hideTimer = null;
  let placeFrame = 0;

  // A flagged reply gets a small inline label after its handle: the flag in
  // words and a short ink mark. It opens a reply card on hover, keyboard focus,
  // click, tap, Enter or Space.
  const markerInfo = new WeakMap(); // marker -> { flag, reasons }

  // A Community Note is a fact about the reply, not a signal. The stored
  // reasons keep it (the report counts it); display pulls it out of the list.
  const COMMUNITY_NOTE = /Community Note/;
  const COMMUNITY_NOTE_LINE = "This reply has a Community Note.";

  function splitReasons(reasons) {
    const signals = reasons.filter((reason) => !COMMUNITY_NOTE.test(reason));
    return { signals, noted: signals.length !== reasons.length };
  }

  function markerLabel(result) {
    const { signals, noted } = splitReasons(result.reasons);
    const label = signals.length ? `${FLAG_TEXT[result.flag]}: ${signals.join(", ")}` : FLAG_TEXT[result.flag];
    return noted ? `${label}. ${COMMUNITY_NOTE_LINE}` : label;
  }

  // Attribute writes only when the value changes, so a rescan with nothing new
  // leaves the page untouched.
  function setAttr(node, name, value) {
    if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  }

  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  function sameReasons(a, b) {
    return !!a && !!b && a.length === b.length && a.every((reason, i) => reason === b[i]);
  }

  function decorate(post, result) {
    if (!result) return;
    const article = post.el;
    if (result.flag === "typical") {
      if (article.hasAttribute("data-xbd-flag")) article.removeAttribute("data-xbd-flag");
      const old = article.querySelector(".xbd-dot");
      if (old) removeMarker(old);
      return;
    }
    setAttr(article, "data-xbd-flag", result.flag);
    const existing = article.querySelector(".xbd-dot");
    if (existing && existing.dataset.flag === result.flag) {
      // Same flag: refresh the reasons in place, so focus and an open card survive a rescan.
      const changed = !sameReasons((markerInfo.get(existing) || {}).reasons, result.reasons);
      markerInfo.set(existing, result);
      setAttr(existing, "data-count", String(result.reasons.length));
      setAttr(existing, "aria-label", markerLabel(result));
      // Re-render only on a real change: the card's own writes would otherwise
      // wake the observer and rescan forever while it is open.
      if (changed && existing === activeMarker) renderCard(existing);
      return;
    }
    if (existing) removeMarker(existing);

    const anchor = markerAnchor(article, post.handle);
    if (!anchor) return;
    anchor.after(buildMarker(result));
  }

  // Where the marker goes: after the @handle link, never the avatar link (which
  // shares its href and comes first). The name row is the nearest box around the
  // link that also holds the reply's own status link (its timestamp); it is found
  // by structure, not by X's test ids, which X has removed before. Between the
  // link and that row, a box that clips its content or stacks it in a column
  // would cut the label off or drop it to a new line, so go after the outermost
  // such box.
  function markerAnchor(article, handle) {
    const href = "/" + handle.toLowerCase();
    const links = Array.from(article.querySelectorAll("a[href]")).filter((a) => (a.getAttribute("href") || "").toLowerCase() === href);
    if (!links.length) return null;
    const link = links.find((a) => a.textContent.trim().startsWith("@"))
      || links.find((a) => a.textContent.trim() && !a.querySelector("img") && !a.closest('[data-testid="Tweet-User-Avatar"]'))
      || links[links.length - 1];
    let row = null;
    for (let box = link.parentElement; box && box !== article && article.contains(box); box = box.parentElement) {
      if (box.querySelector("a[href*='/status/']")) {
        row = box;
        break;
      }
    }
    if (!row) return link;
    let anchor = link;
    for (let box = link.parentElement; box && box !== row; box = box.parentElement) {
      const style = getComputedStyle(box);
      const column = style.display.includes("flex") && style.flexDirection.startsWith("column");
      const clips = style.overflowX !== "visible" || style.textOverflow !== "clip";
      if (column || clips) anchor = box;
    }
    return anchor;
  }

  function buildMarker(result) {
    const markAttrs = { class: "xbd-mark" };
    if (result.flag === "possibly_suspicious") markAttrs["data-dir"] = "human";
    const marker = el("span", {
      class: "xbd-dot",
      "data-flag": result.flag,
      "data-count": String(result.reasons.length),
      "data-theme": XBD.theme(),
      tabindex: "0",
      role: "button",
      "aria-label": markerLabel(result),
      "aria-expanded": "false",
      "aria-controls": CARD_ID,
    },
      el("span", { class: "xbd-dot-text" }, FLAG_TEXT[result.flag]),
      el("span", markAttrs));
    markerInfo.set(marker, result);

    marker.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "mouse") return;
      hovering = true;
      clearTimeout(hideTimer);
      if (activeMarker !== marker) {
        clearTimeout(showTimer);
        showTimer = setTimeout(() => showCard(marker, false), HOVER_SHOW_MS);
      }
    });
    marker.addEventListener("pointerleave", (event) => {
      if (event.pointerType !== "mouse") return;
      leaveHover();
    });
    // A press focuses the marker before its click. Let the click decide, so a
    // tap opens the card instead of opening and closing it in one gesture.
    marker.addEventListener("pointerdown", () => {
      pressing = true;
      setTimeout(() => { pressing = false; }, 0);
    });
    marker.addEventListener("focus", () => {
      if (!pressing) showCard(marker, false);
    });
    marker.addEventListener("blur", () => {
      if (activeMarker === marker && !hovering && !pressInCard) hideCard();
    });
    marker.addEventListener("click", (event) => {
      // The marker sits inside X's reply, which opens the post on click.
      event.preventDefault();
      event.stopPropagation();
      if (activeMarker === marker && pinned) hideCard();
      else showCard(marker, true);
    });
    marker.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
        event.preventDefault();
        event.stopPropagation();
        if (activeMarker === marker && pinned) hideCard();
        else showCard(marker, true);
      } else if (event.key === "Escape" && activeMarker === marker) {
        event.preventDefault();
        event.stopPropagation();
        hideCard();
      }
    });
    return marker;
  }

  function removeMarker(marker) {
    if (marker === activeMarker) hideCard();
    marker.remove();
  }

  // ---------------------------------------------------------------- reply card

  function ensureCard() {
    if (card) return card;
    card = el("div", { class: "xbd-card", id: CARD_ID, role: "tooltip", dir: "ltr", hidden: "" });
    card.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "mouse") return;
      hovering = true;
      clearTimeout(hideTimer);
    });
    card.addEventListener("pointerleave", (event) => {
      if (event.pointerType !== "mouse") return;
      leaveHover();
    });
    card.addEventListener("pointerdown", () => {
      pressInCard = true;
      setTimeout(() => { pressInCard = false; }, 0);
    });
    document.body.appendChild(card);
    return card;
  }

  function leaveHover() {
    hovering = false;
    clearTimeout(showTimer);
    if (!activeMarker || pinned) return;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!hovering && !pinned && document.activeElement !== activeMarker) hideCard();
    }, HOVER_HIDE_MS);
  }

  function renderCard(marker) {
    const info = markerInfo.get(marker);
    if (!info || !card) return;
    const { signals, noted } = splitReasons(info.reasons);
    const reasons = !signals.length ? null
      : signals.length === 1
        ? el("p", { class: "xbd-card-note" }, signals[0])
        : el("ul", { class: "xbd-card-note" }, signals.map((reason) => el("li", {}, reason)));
    setAttr(card, "data-theme", marker.getAttribute("data-theme") || XBD.theme());
    // replaceChildren would print a null as the text "null", so drop the empty parts.
    card.replaceChildren(...[
      el("p", { class: "xbd-card-title" }, FLAG_TEXT[info.flag]),
      el("p", { class: "xbd-card-medium" }, "Checked in your browser from what this thread shows."),
      reasons,
      noted ? el("p", { class: "xbd-card-fact" }, COMMUNITY_NOTE_LINE) : null,
    ].filter(Boolean));
  }

  function showCard(marker, pin) {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    if (!marker.isConnected || !markerInfo.has(marker)) return;
    if (activeMarker && activeMarker !== marker) hideCard();
    ensureCard();
    if (activeMarker !== marker) {
      activeMarker = marker;
      renderCard(marker);
      card.hidden = false;
      marker.setAttribute("aria-expanded", "true");
      document.addEventListener("pointerdown", onOutsidePress, true);
      document.addEventListener("keydown", onDocumentKey, true);
      window.addEventListener("scroll", schedulePlace, { capture: true, passive: true });
      window.addEventListener("resize", schedulePlace, { passive: true });
    }
    pinned = pinned || pin;
    placeCard();
  }

  function hideCard() {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    cancelAnimationFrame(placeFrame);
    document.removeEventListener("pointerdown", onOutsidePress, true);
    document.removeEventListener("keydown", onDocumentKey, true);
    window.removeEventListener("scroll", schedulePlace, { capture: true });
    window.removeEventListener("resize", schedulePlace);
    if (activeMarker) activeMarker.setAttribute("aria-expanded", "false");
    if (card) {
      card.hidden = true;
      card.replaceChildren();
    }
    activeMarker = null;
    pinned = false;
    hovering = false;
  }

  function onOutsidePress(event) {
    if (!activeMarker) return;
    if (activeMarker.contains(event.target) || (card && card.contains(event.target))) return;
    hideCard();
  }

  function onDocumentKey(event) {
    if (event.key !== "Escape" || !activeMarker) return;
    event.stopPropagation();
    hideCard();
  }

  function schedulePlace() {
    cancelAnimationFrame(placeFrame);
    placeFrame = requestAnimationFrame(placeCard);
  }

  // Below the marker, or above it when there is no room below; always inside the viewport.
  function placeCard() {
    if (!activeMarker || !card) return;
    if (!activeMarker.isConnected) {
      hideCard();
      return;
    }
    const rect = activeMarker.getBoundingClientRect();
    const viewWidth = document.documentElement.clientWidth || window.innerWidth;
    const viewHeight = document.documentElement.clientHeight || window.innerHeight;
    if (rect.bottom < 0 || rect.top > viewHeight) {
      hideCard();
      return;
    }
    const width = card.offsetWidth;
    const height = card.offsetHeight;
    let top = rect.bottom + CARD_GAP;
    if (top + height > viewHeight - VIEWPORT_EDGE && rect.top - CARD_GAP - height >= VIEWPORT_EDGE) {
      top = rect.top - CARD_GAP - height;
    }
    top = Math.max(VIEWPORT_EDGE, Math.min(top, viewHeight - VIEWPORT_EDGE - height));
    const left = Math.max(VIEWPORT_EDGE, Math.min(rect.left, viewWidth - VIEWPORT_EDGE - width));
    card.style.top = `${Math.round(top)}px`;
    card.style.left = `${Math.round(left)}px`;
  }

  // ---------------------------------------------------------------- panel

  // The floating summary is a label: a title sentence, a medium line, an
  // evidence grid of counts, and the report action. With nothing flagged it
  // stays quiet: title and medium line only. A disclosure in the title row
  // folds it to the title line; the choice lasts for the browser tab.
  const STATUS_HOLD_MS = 4000;
  const COLLAPSED_KEY = "xbd-thread-collapsed";
  const SVG_NS = "http://www.w3.org/2000/svg";
  let statusHoldUntil = 0;
  let statusHoldTimer = null;
  let liveTimer = null;
  const flashTimers = new WeakMap();

  function readCollapsed() {
    try { return sessionStorage.getItem(COLLAPSED_KEY) === "1"; } catch (e) { return false; }
  }

  function writeCollapsed(collapsed) {
    try {
      if (collapsed) sessionStorage.setItem(COLLAPSED_KEY, "1");
      else sessionStorage.removeItem(COLLAPSED_KEY);
    } catch (e) { /* storage blocked: the state lasts for this page only */ }
  }

  // A chevron in currentColor with a 1.5px stroke; CSS turns it when folded.
  function chevron() {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "xbd-thread-toggle-icon");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", "M4 6l4 4 4-4");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.5");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
    return svg;
  }

  function ensurePanel() {
    if (panel) return;
    const toggle = el("button", { class: "xbd-thread-toggle", type: "button", "aria-controls": "xbd-thread-body" }, chevron());
    const body = el("div", { class: "xbd-thread-body", id: "xbd-thread-body" },
      el("p", { class: "xbd-thread-status", id: "xbd-thread-status" }, "Scanning"),
      el("div", { class: "xbd-thread-counts", role: "group", "aria-label": "Accounts by signal" },
        countButton("suspicious"), countButton("possibly_suspicious"), countButton("typical")),
      el("div", { class: "xbd-thread-foot" },
        el("button", { class: "xbd-link-button", type: "button", id: "xbd-open-report" }, "Open report")));
    panel = el("section", { class: "xbd-thread-panel", dir: "ltr", "aria-label": "X Bot Detector thread scan", "data-theme": XBD.theme(), "data-quiet": "" },
      el("div", { class: "xbd-thread-head" },
        el("h2", { class: "xbd-thread-title", id: "xbd-thread-title" }, "No replies checked yet"),
        toggle),
      body,
      // Announces only what a step found, not every rescan of the thread.
      el("p", { class: "xbd-vh", id: "xbd-thread-live", "aria-live": "polite", "aria-atomic": "true" }));
    setCollapsed(readCollapsed());
    document.body.appendChild(panel);
    toggle.addEventListener("click", () => {
      const collapsed = toggle.getAttribute("aria-expanded") === "true";
      setCollapsed(collapsed);
      writeCollapsed(collapsed);
    });
    panel.querySelectorAll("[data-cycle]").forEach((button) => button.addEventListener("click", () => cycle(button.dataset.cycle)));
    panel.querySelector("#xbd-open-report").addEventListener("click", openReport);
  }

  // Folded, the summary keeps every row and id in the DOM; only the body hides.
  function setCollapsed(collapsed) {
    const toggle = panel.querySelector(".xbd-thread-toggle");
    const body = panel.querySelector("#xbd-thread-body");
    setAttr(toggle, "aria-expanded", collapsed ? "false" : "true");
    setAttr(toggle, "aria-label", collapsed ? "Expand thread summary" : "Minimise thread summary");
    if (body.hidden !== collapsed) body.hidden = collapsed;
    panel.toggleAttribute("data-collapsed", collapsed);
  }

  function announce(text) {
    const node = panel && panel.querySelector("#xbd-thread-live");
    if (!node) return;
    // Clear first so the same message (stepping to a lone reply again) is spoken again.
    clearTimeout(liveTimer);
    node.textContent = "";
    liveTimer = setTimeout(() => { node.textContent = text; }, 100);
  }

  // One evidence row: term (flag), value (count), mark (share of accounts checked).
  function countButton(flag) {
    const attrs = { class: "xbd-count", type: "button", "data-flag": flag, id: `xbd-count-${flag}`, disabled: "", "aria-label": `${FLAG_TEXT[flag]}: none yet` };
    if (flag !== "typical") attrs["data-cycle"] = flag;
    const markAttrs = { class: "xbd-mark", style: "--xbd-len: 0%", "data-empty": "" };
    if (flag === "possibly_suspicious") markAttrs["data-dir"] = "human";
    if (flag === "typical") markAttrs["data-dir"] = "none";
    return el("button", attrs,
      el("span", { class: "xbd-count-label" }, FLAG_TEXT[flag]),
      el("span", { class: "xbd-count-num" }, "0"),
      el("span", { class: "xbd-mark-cell", "aria-hidden": "true" }, el("span", markAttrs)));
  }

  function totals() {
    const t = { typical: 0, possibly_suspicious: 0, suspicious: 0 };
    for (const r of results.values()) t[r.flag] += 1;
    return t;
  }

  function accounts(n) {
    return `${n} ${n === 1 ? "account" : "accounts"}`;
  }

  // The summary's title. With replies flagged it names the strongest kind and
  // leaves the numbers to the grid and the medium line, so no count is said
  // twice. The popup keeps its own copy of these words; keep them in step.
  function headline(t, total) {
    if (!total) return "No replies checked yet";
    if (t.suspicious) return "Replies with strong signals";
    if (t.possibly_suspicious) return "Replies with weak signals";
    return `No signals in ${accounts(total)}`;
  }

  function setStatus(text) {
    const node = panel && panel.querySelector("#xbd-thread-status");
    if (node) setText(node, text);
  }

  // Every write below is guarded: the page observer counts our own changes as
  // page changes, so an unchanged scan must not touch the DOM at all.
  function updatePanel() {
    if (!panel) return;
    const theme = XBD.theme();
    setAttr(panel, "data-theme", theme);
    syncMarkers(theme);

    const t = totals();
    const total = results.size;
    for (const flag of Object.keys(t)) {
      const button = panel.querySelector(`#xbd-count-${flag}`);
      if (!button) continue;
      const count = t[flag];
      const share = total ? Math.round((count / total) * 100) : 0;
      setText(button.querySelector(".xbd-count-num"), String(count));
      const mark = button.querySelector(".xbd-mark");
      if (mark.style.getPropertyValue("--xbd-len") !== `${share}%`) mark.style.setProperty("--xbd-len", `${share}%`);
      if (mark.hasAttribute("data-empty") !== (count === 0)) mark.toggleAttribute("data-empty", count === 0);
      const steppable = flag !== "typical" && count > 0;
      if (button.disabled === steppable) button.disabled = !steppable;
      setAttr(button, "aria-label", `${FLAG_TEXT[flag]}: ${count} of ${accounts(total)}${steppable ? ". Show the next one" : ""}`);
    }

    const flagged = t.suspicious + t.possibly_suspicious;
    if (panel.hasAttribute("data-quiet") !== (flagged === 0)) panel.toggleAttribute("data-quiet", flagged === 0);
    setText(panel.querySelector("#xbd-thread-title"), headline(t, total));
    // The title carries the total when nothing is flagged; with replies flagged
    // the medium line carries it once.
    if (Date.now() >= statusHoldUntil) setStatus(flagged ? `Checked in your browser · ${accounts(total)}` : "Checked in your browser");
  }

  // Keep markers on X's current theme, and drop the card if X removed its reply.
  function syncMarkers(theme) {
    document.querySelectorAll(".xbd-dot").forEach((marker) => setAttr(marker, "data-theme", theme));
    if (activeMarker && !activeMarker.isConnected) hideCard();
    else if (activeMarker && card) setAttr(card, "data-theme", theme);
  }

  function cycle(flag) {
    const articles = Array.from(document.querySelectorAll(`article[data-xbd-flag="${flag}"]`));
    statusHoldUntil = Date.now() + STATUS_HOLD_MS;
    // Bring the medium line back when the hold ends, even if no rescan follows.
    clearTimeout(statusHoldTimer);
    statusHoldTimer = setTimeout(updatePanel, STATUS_HOLD_MS);
    if (!articles.length) {
      setStatus("None on screen yet. Scroll to load more replies.");
      announce("None on screen yet. Scroll to load more replies.");
      return;
    }
    cycleIndex[flag] = (cycleIndex[flag] + 1) % articles.length;
    const target = articles[cycleIndex[flag]];
    target.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    flash(target);
    const step = `${cycleIndex[flag] + 1} of ${articles.length} on screen`;
    setStatus(step);
    const marker = target.querySelector(".xbd-dot");
    const info = marker && markerInfo.get(marker);
    announce(info ? `${step} · @${info.handle}` : step);
  }

  // The reply sits outside the label's token scope, so lend it the flash
  // colour and ease from the panel for the length of the flash.
  function flash(target) {
    const tokens = getComputedStyle(panel);
    target.style.setProperty("--xbd-flash", tokens.getPropertyValue("--xbd-flash").trim());
    target.style.setProperty("--xbd-ease", tokens.getPropertyValue("--xbd-ease").trim());
    target.classList.remove("xbd-flash");
    void target.offsetWidth; // restart the animation when the same reply is stepped to again
    target.classList.add("xbd-flash");
    clearTimeout(flashTimers.get(target));
    flashTimers.set(target, setTimeout(() => {
      target.classList.remove("xbd-flash");
      target.style.removeProperty("--xbd-flash");
      target.style.removeProperty("--xbd-ease");
    }, 1200));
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
  // headline is the summary title wording; the popup mirrors it.
  globalThis.XBD.thread = { evaluate, normalize, handleSignal, headline };
})();
