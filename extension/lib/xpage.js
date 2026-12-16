// Reads X pages for X Bot Detector. Every page-structure assumption lives here.
//
// X removed almost all data-testid attributes in December 2026, so nothing here
// depends on them. The hooks used instead are links by href pattern
// (/{handle}/following, /{handle}/verified_followers, /{handle}/about), plain
// <article> elements, and the lang attribute X puts on post text. When a hook is
// missing, the field is reported as unknown (null) instead of a made-up default.
(function () {
  "use strict";

  const RESERVED_PATHS = new Set([
    "home", "explore", "search", "notifications", "messages", "settings", "i", "compose",
    "hashtag", "jobs", "login", "logout", "signup", "tos", "privacy", "lists", "bookmarks",
    "communities", "premium", "verified-choose", "grok", "follower_requests", "account",
    "intent", "share", "download", "about", "help", "x", "twitter",
  ]);

  const MONTHS = {
    january: 0, february: 1, march: 2, april: 3, may: 4, june: 5,
    july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
  };

  function profileHandleFromPath(pathname) {
    const match = pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/);
    if (!match || RESERVED_PATHS.has(match[1].toLowerCase())) return null;
    return match[1];
  }

  function threadFromPath(pathname) {
    const match = pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)/);
    return match ? { author: match[1], statusId: match[2] } : null;
  }

  // "61.6M", "1,043", "430.8K", "63,2 M" (French), "1 043" (thin or narrow spaces).
  function parseCount(text) {
    if (!text) return null;
    const match = String(text).replace(/[   ]/g, " ").match(/(\d[\d.,\s]*)\s*([KMB]|k|mil|Mio\.?|Mrd\.?)?/);
    if (!match) return null;
    let digits = match[1].trim();
    const suffix = (match[2] || "").toLowerCase();
    const multiplier = suffix.startsWith("k") ? 1e3 : suffix === "m" || suffix.startsWith("mio") ? 1e6 : suffix === "b" || suffix.startsWith("mrd") ? 1e9 : suffix === "mil" ? 1e3 : 1;
    if (multiplier > 1) {
      // With a suffix, a single comma or dot is the decimal separator.
      digits = digits.replace(/\s/g, "").replace(",", ".");
    } else {
      // Without a suffix, commas, dots and spaces are thousands separators.
      digits = digits.replace(/[.,\s]/g, "");
    }
    const value = parseFloat(digits);
    return Number.isFinite(value) ? Math.round(value * multiplier) : null;
  }

  // "Joined February 2007" (English only). Other languages return null.
  function parseJoined(text, now = new Date()) {
    const match = String(text || "").match(/Joined\s+([A-Za-z]+)\s+(\d{4})/);
    if (!match) return null;
    const month = MONTHS[match[1].toLowerCase()];
    if (month === undefined) return null;
    const joined = Date.UTC(Number(match[2]), month, 15);
    const days = Math.floor((now.getTime() - joined) / 86400000);
    return days >= 0 ? Math.max(days, 1) : null;
  }

  function linkTo(handle, suffix) {
    return document.querySelector(`a[href="/${handle}/${suffix}" i]`);
  }

  // The smallest element that holds both the join-date link and the following link.
  function findProfileHeader(handle) {
    const about = linkTo(handle, "about");
    const following = linkTo(handle, "following");
    if (!following) return null;
    let node = about || following;
    while (node && !(node.contains(following) && (!about || node.contains(about)))) node = node.parentElement;
    return node;
  }

  function leafTexts(root, maxLength) {
    const out = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent.trim();
      if (text && text.length <= maxLength) out.push({ text, el: node.parentElement });
    }
    return out;
  }

  function readPostCount() {
    // The profile top bar shows "430.8K posts" as one text node (English).
    for (const { text } of leafTexts(document.body, 30)) {
      const match = text.match(/^([\d.,\s ]+\s*[KMB]?)\s*posts?$/i);
      if (match) return parseCount(match[1]);
    }
    return null;
  }

  // Reads one profile. Returns { ready, profile, facts, missing }.
  // `ready` is false until the header for this handle is on the page.
  function readProfile(handle) {
    const header = findProfileHeader(handle);
    if (!header) return { ready: false };

    const followersLink = linkTo(handle, "verified_followers") || linkTo(handle, "followers");
    const followingLink = linkTo(handle, "following");
    const aboutLink = linkTo(handle, "about");
    const headerText = header.textContent || "";

    const profile = {
      username: handle,
      followers_count: followersLink ? parseCount(followersLink.textContent) : null,
      following_count: followingLink ? parseCount(followingLink.textContent) : null,
      tweet_count: readPostCount(),
      account_age_days: aboutLink ? parseJoined(aboutLink.textContent) : null,
      // Not read until their markup is confirmed on the live page. Unknown is safer than a guess.
      bio: null,
      verified_type: null,
    };

    const automated = headerText.match(/Automated by\s*@([A-Za-z0-9_]{1,15})/);
    const facts = {
      automated_by: automated ? automated[1] : null,
    };

    const missing = Object.entries(profile).filter(([, value]) => value === null).map(([key]) => key);
    return { ready: true, profile, facts, missing };
  }

  // Replies on a thread page. Each item: { el, handle, text, communityNote, promoted }.
  function readThreadPosts() {
    const items = [];
    for (const article of document.querySelectorAll("article")) {
      let handle = null;
      for (const link of article.querySelectorAll("a[href]")) {
        const match = (link.getAttribute("href") || "").match(/^\/([A-Za-z0-9_]{1,15})$/);
        if (match && !RESERVED_PATHS.has(match[1].toLowerCase())) { handle = match[1]; break; }
      }
      if (!handle) continue;
      const textEl = article.querySelector("[lang]");
      const all = article.textContent || "";
      items.push({
        el: article,
        handle,
        text: textEl ? textEl.textContent.trim() : null,
        communityNote: /Readers added context/i.test(all),
        promoted: /(^|\s)(Promoted|Ad)(\s|$)/.test(all.slice(0, 200)),
      });
    }
    return items;
  }

  // A cheap check that the page still has the structure this file expects.
  function selfCheck(kind, handle) {
    if (kind === "profile") return !!findProfileHeader(handle);
    if (kind === "thread") return document.querySelectorAll("article").length > 0;
    return false;
  }

  const api = { profileHandleFromPath, threadFromPath, parseCount, parseJoined, findProfileHeader, readProfile, readThreadPosts, selfCheck };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.XBD = Object.assign(globalThis.XBD || {}, { xpage: api });
})();
