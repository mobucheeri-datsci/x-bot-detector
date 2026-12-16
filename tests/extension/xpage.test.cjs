// Unit tests for extension/lib/xpage.js. Run: node --test tests/extension
const test = require("node:test");
const assert = require("node:assert/strict");
const xpage = require("../../extension/lib/xpage.js");

test("parseCount handles X's count formats", () => {
  assert.equal(xpage.parseCount("61.6M Followers"), 61600000);
  assert.equal(xpage.parseCount("1,043 Following"), 1043);
  assert.equal(xpage.parseCount("430.8K"), 430800);
  assert.equal(xpage.parseCount("0 Followers"), 0);
  assert.equal(xpage.parseCount("63,2 M abonnés"), 63200000);
  assert.equal(xpage.parseCount("1 043 abonnements"), 1043);
  assert.equal(xpage.parseCount("12,5 mil seguidores"), 12500);
  assert.equal(xpage.parseCount("no number"), null);
  assert.equal(xpage.parseCount(""), null);
});

test("parseJoined reads English join dates and nothing else", () => {
  const now = new Date(Date.UTC(2026, 11, 16));
  assert.equal(xpage.parseJoined("Joined February 2007", now), Math.floor((now - Date.UTC(2007, 1, 15)) / 86400000));
  assert.equal(xpage.parseJoined("A rejoint X en février 2007", now), null);
  assert.equal(xpage.parseJoined("Joined Smarch 2007", now), null);
  assert.equal(xpage.parseJoined("Joined December 2026", new Date(Date.UTC(2026, 11, 1))), null);
});

test("profileHandleFromPath ignores X's own pages", () => {
  assert.equal(xpage.profileHandleFromPath("/CNN"), "CNN");
  assert.equal(xpage.profileHandleFromPath("/CNN/"), "CNN");
  for (const path of ["/home", "/explore", "/settings", "/i", "/jobs", "/tos", "/CNN/status/1", "/CNN/about", "/averyveryverylonghandle"]) {
    assert.equal(xpage.profileHandleFromPath(path), null, path);
  }
});

test("threadFromPath", () => {
  assert.deepEqual(xpage.threadFromPath("/elonmusk/status/2133139671651864708"), { author: "elonmusk", statusId: "2133139671651864708" });
  assert.equal(xpage.threadFromPath("/elonmusk"), null);
});
