import test from "node:test";
import assert from "node:assert/strict";
import { normalizeDomain, isProtectedDomain } from "../src/shared/domain.js";
import { resolveRuleIdCollisions, domainToBlockRule, ruleIdForDomain, deduplicateRules, enforceRuleQuota, validateRuleScope } from "../src/shared/rule-engine.js";
import { compileFilterText } from "../src/shared/filter-import.js";
import { detectAdState, findVerifiedSkipControls } from "../src/shared/ad-detection.js";
import { validateImportedSettings } from "../src/shared/settings.js";
import { applyDomainExclusions } from "../src/background/filter-manager.js";
import { CUSTOM_RULE_MAX_ID, CUSTOM_RULE_START_ID } from "../src/shared/constants.js";

test("normalizes valid domains and rejects malformed domains", () => {
  assert.equal(normalizeDomain(" Ads.Example.COM "), "ads.example.com");
  assert.equal(normalizeDomain("https://ads.example.com/path"), "ads.example.com");
  assert.equal(normalizeDomain("javascript:alert(1)"), null);
  assert.equal(normalizeDomain("localhost"), null);
});

test("protected domains include subdomains", () => {
  assert.equal(isProtectedDomain("googlevideo.com", ["googlevideo.com"]), true);
  assert.equal(isProtectedDomain("cdn.googlevideo.com", ["googlevideo.com"]), true);
  assert.equal(isProtectedDomain("ads.example.com", ["googlevideo.com"]), false);
});

test("domains become YouTube-scoped rules with deterministic IDs", () => {
  const first = domainToBlockRule("ads.example.com", ["youtube.com"]);
  const second = domainToBlockRule("ads.example.com", ["youtube.com"]);
  assert.deepEqual(first, second);
  assert.equal(ruleIdForDomain("ads.example.com"), first.id);
  assert.equal(first.condition.topDomains[0], "youtube.com");
  assert.ok(first.condition.initiatorDomains.includes("www.youtube.com"));
});

test("protected domains and duplicate rules are rejected or removed", () => {
  assert.equal(domainToBlockRule("googlevideo.com", ["googlevideo.com"]), null);
  const rule = domainToBlockRule("ads.example.com", ["youtube.com"]);
  assert.equal(deduplicateRules([rule, { ...rule }]).length, 1);
});

test("out-of-scope and main-frame rules are rejected", () => {
  const rule = domainToBlockRule("ads.example.com", ["youtube.com"]);
  assert.equal(validateRuleScope(rule, ["youtube.com"]), true);
  rule.condition.resourceTypes = ["main_frame"];
  assert.equal(validateRuleScope(rule, ["youtube.com"]), false);
});

test("filter compilation rejects unsupported syntax and preserves valid domains", () => {
  const result = compileFilterText("0.0.0.0 ads.example.com\n##.bad\n||example.org^$script\n", ["youtube.com"], "hagezi-domains", 5000);
  assert.equal(result.length, 1);
  assert.throws(() => compileFilterText("##.bad\n||example.org^$script", ["youtube.com"], "hagezi-domains"), /No valid/);
});

test("rule quota rejects oversize sets", () => {
  const rule = domainToBlockRule("ads.example.com", ["youtube.com"]);
  assert.throws(() => enforceRuleQuota([rule, { ...rule, id: 999999 }], 1), /quota/);
});

test("ad detection and skip verification work with synthetic elements", () => {
  const fakeControls = [];
  const documentRef = {
    querySelector(selector) { return selector === ".ad-showing" ? { selector } : null; },
    querySelectorAll() { return fakeControls; }
  };
  assert.equal(detectAdState(documentRef), true);
  assert.deepEqual(findVerifiedSkipControls(documentRef), []);
});

test("settings import validates types and booleans", () => {
  const result = validateImportedSettings({
    protectionEnabled: false,
    networkFilteringEnabled: "yes",
    customDomains: ["ads.example.com", 42],
    theme: "light"
  });
  assert.equal(result.protectionEnabled, false);
  assert.equal(result.networkFilteringEnabled, true);
  assert.deepEqual(result.customDomains, ["ads.example.com"]);
  assert.equal(result.theme, "light");
});

test("custom rules use a separate ID range", () => {
  const rule = domainToBlockRule("ads.example.com", ["youtube.com"], CUSTOM_RULE_START_ID, CUSTOM_RULE_MAX_ID);
  assert.ok(rule.id >= CUSTOM_RULE_START_ID);
  assert.ok(rule.id < 700000);
});

test("domain exclusions remove downloaded and custom matching domains", () => {
  const downloaded = domainToBlockRule("ads.example.com", ["youtube.com"]);
  const custom = domainToBlockRule("ads.example.org", ["youtube.com"], CUSTOM_RULE_START_ID, CUSTOM_RULE_MAX_ID);
  assert.equal(applyDomainExclusions([downloaded, custom], ["example.com"]).length, 1);
  assert.equal(applyDomainExclusions([downloaded, custom], ["example.org"]).length, 1);
});

test("hosts aliases, IPv6, comments and duplicate names respect protected domains", () => {
  const rules = compileFilterText("::1 ads.test b.test youtube.com # local\n0.0.0.0 ADS.test c.test", ["youtube.com"]);
  assert.deepEqual(rules.map(r => r.condition.urlFilter), ["||ads.test/", "||b.test/", "||c.test/"]);
});

test("unsupported filters never widen into whole-domain blocks", () => {
  for (const text of ["ads.test/path", "ads.test$script", "ads.test##div", "a.test b.test", "0.0.0.0 a.test b.test/path"]) {
    assert.throws(() => compileFilterText(text, []), /No valid/);
  }
  assert.throws(() => compileFilterText("||ads.test/path^", [], "easylist-text"), /No valid/);
});

test("exclusions match full label suffixes only", () => {
  const rules = compileFilterText("a.b.ads.test\notherads.test", []);
  assert.deepEqual(applyDomainExclusions(rules, ["ADS.test"]), [rules[1]]);
});

test("an exhausted ID range fails without probing forever", () => {
  assert.throws(() => resolveRuleIdCollisions([{id:1}, {id:1}], 1, 1), /exhausted/);
});
