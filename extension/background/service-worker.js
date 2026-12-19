const API_BASE = "https://mobucheeri-twitter-bot-detector.hf.space";
const CLIENT_VERSION = chrome.runtime.getManifest().version;
const REQUEST_TIMEOUT_MS = 20000; // the free Space can take a while to wake up
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 300;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "PREDICT") {
    predict(message.profile).then(sendResponse);
    return true;
  }
  if (message.type === "OPEN_REPORT") {
    openReport(message.report).then(sendResponse);
    return true;
  }
  return false;
});

// Version 1.1.0 and earlier saved the most recent estimate here. Remove it on update.
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.remove("last_analysis");
});

// ------------------------------------------------------------------ scoring

// Only the fields the model uses are sent. No post text, display name or URL.
function requestBody(profile) {
  return {
    client_version: CLIENT_VERSION,
    username: profile.username,
    followers_count: profile.followers_count,
    following_count: profile.following_count,
    tweet_count: profile.tweet_count,
    account_age_days: profile.account_age_days,
    bio: profile.bio,
    verified_type: profile.verified_type,
  };
}

function cacheKey(body) {
  return "score:" + JSON.stringify(body);
}

async function readCache(key) {
  const stored = await chrome.storage.local.get(key);
  const entry = stored[key];
  if (entry && Date.now() - entry.at < CACHE_TTL_MS) return entry.data;
  return null;
}

async function writeCache(key, data) {
  await chrome.storage.local.set({ [key]: { at: Date.now(), data } });
  const all = await chrome.storage.local.get(null);
  const keys = Object.keys(all).filter((k) => k.startsWith("score:"));
  if (keys.length > CACHE_MAX_ENTRIES) {
    keys.sort((a, b) => all[a].at - all[b].at);
    await chrome.storage.local.remove(keys.slice(0, keys.length - CACHE_MAX_ENTRIES));
  }
}

async function predict(profile) {
  const body = requestBody(profile);
  const key = cacheKey(body);
  const cached = await readCache(key);
  if (cached) return { success: true, data: cached, cached: true };
  const result = await apiPost("/predict", body);
  if (result.success) await writeCache(key, result.data);
  return result;
}

// ------------------------------------------------------------------ API access

let registration = null; // one registration shared by concurrent requests

async function getApiKey() {
  const stored = await chrome.storage.local.get("apiKey");
  if (stored.apiKey) return stored.apiKey;
  if (!registration) {
    registration = registerApiKey().finally(() => { registration = null; });
  }
  return registration;
}

async function registerApiKey() {
  const response = await fetchWithTimeout(`${API_BASE}/register`, { method: "POST" });
  if (!response.ok) throw new Error(`registration failed (${response.status})`);
  const data = await response.json();
  await chrome.storage.local.set({ apiKey: data.api_key });
  return data.api_key;
}

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function friendlyError(status) {
  if (status === 429) return "Scan limit reached. Please wait a minute and try again.";
  if (status === 503) return "The scoring service is starting up. Please try again in a minute.";
  if (status === 422) return "This profile could not be read correctly, so it was not scored.";
  return "The scoring service had a problem. Please try again later.";
}

async function apiPost(path, body) {
  try {
    // A missing key is not fatal: the server accepts keyless requests unless REQUIRE_API_KEY is on.
    let key = "";
    try {
      key = await getApiKey();
    } catch (err) {
      console.warn("X Bot Detector: could not obtain an API key:", err.message);
    }
    const send = (apiKey) => fetchWithTimeout(`${API_BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(apiKey ? { "X-API-Key": apiKey } : {}) },
      body: JSON.stringify(body),
    });

    let response = await send(key);
    if (response.status === 401) {
      await chrome.storage.local.remove("apiKey");
      response = await send(await getApiKey());
    }
    if (!response.ok) return { success: false, status: response.status, error: friendlyError(response.status) };
    return { success: true, data: await response.json() };
  } catch (err) {
    const timedOut = err && err.name === "AbortError";
    return {
      success: false,
      error: timedOut
        ? "The scoring service took too long to answer. It may be waking up, so try again in a minute."
        : "Could not reach the scoring service. Check your connection and try again.",
    };
  }
}

// ------------------------------------------------------------------ thread report

// The report data stays in session storage (cleared when the browser closes)
// instead of the URL, so handles do not end up in browser history.
async function openReport(report) {
  const id = crypto.randomUUID();
  await chrome.storage.session.set({ ["report:" + id]: report });
  await chrome.tabs.create({ url: chrome.runtime.getURL(`report/report.html?id=${id}`) });
  return { success: true };
}
