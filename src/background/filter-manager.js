import { PROTECTED_DOMAINS, YOUTUBE_INITIATORS, YOUTUBE_TOP_DOMAINS } from "../shared/constants.js";
import { compileFilterText } from "../shared/filter-import.js";
import { domainToBlockRule, deduplicateRules, enforceRuleQuota, validateRuleScope } from "../shared/rule-engine.js";
import { normalizeDomain } from "../shared/domain.js";
import { getSettings } from "../shared/settings.js";

export const UPDATE_SOURCES = Object.freeze([
  {
    id: "hagezi-light",
    name: "HaGeZi Light",
    url: "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/domains/light.txt",
    type: "hagezi-domains",
    license: "GPL-3.0"
  }
]);

export async function sha256Text(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function downloadSource(source, timeoutMs = 15000) {
  if (!source.url.startsWith("https://")) throw new Error("Refusing non-HTTPS filter source");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(source.url, {
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
      headers: { "Accept": "text/plain" }
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (text.length > 2_000_000) throw new Error("Downloaded filter exceeds size limit");
    return text;
  } finally {
    clearTimeout(timeout);
  }
}

export function buildCustomRules(settings) {
  const rules = [];
  for (const rawDomain of settings.customDomains || []) {
    const domain = normalizeDomain(rawDomain);
    if (!domain) continue;
    const rule = domainToBlockRule(domain, [...PROTECTED_DOMAINS, ...(settings.domainExclusions || [])]);
    if (rule) rules.push(rule);
  }
  return deduplicateRules(rules);
}

export async function applyFilterRules(settings) {
  if (!chrome.declarativeNetRequest) throw new Error("DeclarativeNetRequest unavailable");
  const existing = await chrome.storage.local.get(["lastKnownGoodRules"]);
  let dynamicRules = [];
  if (settings.networkFilteringEnabled && settings.protectionEnabled && !settings.recoveryMode) {
    dynamicRules = existing.lastKnownGoodRules || [];
    dynamicRules = dynamicRules.concat(buildCustomRules(settings));
  }
  dynamicRules = deduplicateRules(dynamicRules);
  for (const rule of dynamicRules) {
    if (!validateRuleScope(rule, PROTECTED_DOMAINS)) throw new Error("Out-of-scope dynamic rule");
  }
  const quota = await chrome.declarativeNetRequest.getAvailableStaticRuleCount?.() ?? 5000;
  dynamicRules = enforceRuleQuota(dynamicRules, Number.isFinite(quota) ? 5000 : 5000);

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: (await chrome.declarativeNetRequest.getDynamicRules()).map((rule) => rule.id),
    addRules: dynamicRules
  });
  await chrome.declarativeNetRequest.updateEnabledRulesets({
    disableRulesetIds: ["yt_adshield_static"],
    enableRulesetIds: settings.protectionEnabled && settings.networkFilteringEnabled && !settings.recoveryMode
      ? ["yt_adshield_static"]
      : []
  });
  return dynamicRules.length;
}

export async function installValidatedRules(text, sourceType, storage = chrome.storage.local) {
  const settings = await getSettings(storage);
  const rules = compileFilterText(text, PROTECTED_DOMAINS, sourceType, 5000);
  await storage.set({
    lastKnownGoodRules: rules,
    lastKnownGoodHash: await sha256Text(text),
    lastSuccessfulUpdate: Date.now(),
    lastUpdateError: ""
  });
  return applyFilterRules(settings);
}

export async function restoreLastKnownGood(storage = chrome.storage.local) {
  const stored = await storage.get(["lastKnownGoodRules"]);
  if (!Array.isArray(stored.lastKnownGoodRules) || stored.lastKnownGoodRules.length === 0) {
    throw new Error("No valid last-known-good rules are available");
  }
  const settings = await getSettings(storage);
  for (const rule of stored.lastKnownGoodRules) {
    if (!validateRuleScope(rule, PROTECTED_DOMAINS)) throw new Error("Last-known-good rules failed validation");
  }
  return applyFilterRules(settings);
}
