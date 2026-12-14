import {
  CUSTOM_RULE_MAX_ID,
  CUSTOM_RULE_START_ID,
  PROTECTED_DOMAINS
} from "../shared/constants.js";
import { compileFilterText } from "../shared/filter-import.js";
import { domainToBlockRule, deduplicateRules, enforceRuleQuota, resolveRuleIdCollisions, validateRuleScope } from "../shared/rule-engine.js";
import { normalizeDomain } from "../shared/domain.js";
import { getSettings } from "../shared/settings.js";

export const UPDATE_SOURCES = Object.freeze([
  {
    id: "hagezi-light",
    name: "HaGeZi Light",
    url: "https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/wildcard/light-onlydomains.txt",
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
    const rule = domainToBlockRule(
      domain,
      [...PROTECTED_DOMAINS, ...(settings.domainExclusions || [])],
      CUSTOM_RULE_START_ID,
      CUSTOM_RULE_MAX_ID
    );
    if (rule) rules.push(rule);
  }
  return resolveRuleIdCollisions(deduplicateRules(rules), CUSTOM_RULE_START_ID, CUSTOM_RULE_MAX_ID);
}

export function applyDomainExclusions(rules, exclusions) {
  const normalizedExclusions = new Set(
    (exclusions || []).map((value) => normalizeDomain(value)).filter(Boolean)
  );
  return rules.filter((rule) => {
    const urlFilter = rule.condition?.urlFilter || "";
    const domains = rule.condition?.requestDomains || [];
    const candidateDomain = domains.find(Boolean) ||
      urlFilter.match(/\|\|([^/]+)\//)?.[1] ||
      null;
    if (!candidateDomain) return true;
    const normalized = normalizeDomain(candidateDomain);
    if (!normalized) return true;
    for (const excluded of normalizedExclusions) {
      if (normalized === excluded || normalized.endsWith(`.${excluded}`)) return false;
    }
    return true;
  });
}

export async function applyFilterRules(settings) {
  if (!chrome.declarativeNetRequest) throw new Error("DeclarativeNetRequest unavailable");
  const existing = await chrome.storage.local.get(["lastKnownGoodRules"]);
  let dynamicRules = [];
  if (settings.networkFilteringEnabled && settings.protectionEnabled && !settings.recoveryMode) {
    dynamicRules = existing.lastKnownGoodRules || [];
    dynamicRules = dynamicRules.concat(buildCustomRules(settings));
    dynamicRules = applyDomainExclusions(dynamicRules, settings.domainExclusions);
  }
  dynamicRules = deduplicateRules(dynamicRules);
  for (const rule of dynamicRules) {
    if (!validateRuleScope(rule, PROTECTED_DOMAINS)) throw new Error("Out-of-scope dynamic rule");
  }
  dynamicRules = enforceRuleQuota(dynamicRules.slice(0, 5000), 5000);
  const enabled = settings.protectionEnabled &&
    settings.networkFilteringEnabled &&
    !settings.recoveryMode;
  const existingDynamic = await chrome.declarativeNetRequest.getDynamicRules();
  try {
    await chrome.declarativeNetRequest.updateEnabledRulesets({
      disableRulesetIds: ["yt_adshield_static"],
      enableRulesetIds: []
    });
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: existingDynamic.map((rule) => rule.id),
      addRules: dynamicRules
    });
    if (enabled) {
      await chrome.declarativeNetRequest.updateEnabledRulesets({
        disableRulesetIds: [],
        enableRulesetIds: ["yt_adshield_static"]
      });
    }
  } catch (error) {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: (await chrome.declarativeNetRequest.getDynamicRules()).map((rule) => rule.id),
      addRules: existingDynamic
    }).catch(() => {});
    throw error;
  }
  await chrome.storage.local.set({ activeDynamicRuleCount: dynamicRules.length });
  return dynamicRules.length;
}

export async function installValidatedRules(text, sourceType, storage = chrome.storage.local, sourceName = "manual import") {
  const settings = await getSettings(storage);
  const rules = compileFilterText(text, PROTECTED_DOMAINS, sourceType, 5000);
  const previous = await storage.get(["lastKnownGoodRules", "lastKnownGoodHash"]);
  await storage.set({ lastKnownGoodRules: rules });
  try {
    await applyFilterRules(settings);
  } catch (error) {
    await storage.set({
      lastKnownGoodRules: previous.lastKnownGoodRules || [],
      lastKnownGoodHash: previous.lastKnownGoodHash || ""
    });
    await applyFilterRules(settings).catch(() => {});
    throw error;
  }
  await storage.set({
    lastKnownGoodRules: rules,
    lastKnownGoodHash: await sha256Text(text),
    lastSuccessfulUpdate: Date.now(),
    lastUpdateAttempt: Date.now(),
    lastUpdateError: "",
    lastUpdateSource: sourceName
  });
  return rules.length;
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
