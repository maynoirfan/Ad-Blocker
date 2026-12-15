import {
  DYNAMIC_RULE_START_ID, DYNAMIC_RULE_MAX_ID,
  CUSTOM_RULE_MAX_ID,
  CUSTOM_RULE_START_ID,
  PROTECTED_DOMAINS, EXCLUSION_RULE_START_ID, EXCLUSION_RULE_MAX_ID, MAX_DYNAMIC_RULES, MAX_USER_DOMAINS, YOUTUBE_TOP_DOMAINS, YOUTUBE_INITIATORS
} from "../shared/constants.js";
import { compileFilterText } from "../shared/filter-import.js";
import { domainToBlockRule, ruleIdForDomain, deduplicateRules, enforceRuleQuota, resolveRuleIdCollisions, validateRuleScope } from "../shared/rule-engine.js";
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
  for (const rawDomain of (settings.customDomains || []).slice(0, MAX_USER_DOMAINS)) {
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
  if (!normalizedExclusions.size) return rules.slice();
  return rules.filter((rule) => {
    const urlFilter = rule.condition?.urlFilter || "";
    const domains = rule.condition?.requestDomains || [];
    const candidateDomain = domains.find(Boolean) ||
      urlFilter.match(/\|\|([^/]+)\//)?.[1] ||
      null;
    if (!candidateDomain) return true;
    const normalized = normalizeDomain(candidateDomain);
    if (!normalized) return true;
    // Only a complete label suffix can match a parent exclusion.
    let suffix = normalized;
    while (suffix.includes(".")) {
      if (normalizedExclusions.has(suffix)) return false;
      suffix = suffix.slice(suffix.indexOf(".") + 1);
    }
    return true;
  });
}

export function buildExclusionRules(settings) {
  const domains = [...new Set((settings.domainExclusions || []).slice(0, MAX_USER_DOMAINS)
    .map(normalizeDomain).filter(Boolean))];
  const rules = domains.map((domain) => ({
    id: ruleIdForDomain(domain, EXCLUSION_RULE_START_ID, EXCLUSION_RULE_MAX_ID),
    priority: 100,
    action: { type: "allow" },
    condition: {
      urlFilter: `||${domain}/`,
      resourceTypes: ["sub_frame", "script", "image", "xmlhttprequest", "media", "ping"],
      topDomains: [...YOUTUBE_TOP_DOMAINS],
      initiatorDomains: [...YOUTUBE_INITIATORS]
    }
  }));
  return resolveRuleIdCollisions(rules, EXCLUSION_RULE_START_ID, EXCLUSION_RULE_MAX_ID);
}

export function selectActiveRules(settings, downloaded = []) {
  if (!settings.networkFilteringEnabled || !settings.protectionEnabled || settings.recoveryMode) return [];
  // User settings must take precedence over a full downloaded list.
  const custom = applyDomainExclusions(buildCustomRules(settings), settings.domainExclusions);
  const exclusions = buildExclusionRules(settings);
  for (const rule of downloaded) {
    if (rule.action?.type !== "block" || !validateRuleScope(rule, PROTECTED_DOMAINS) ||
        rule.id < DYNAMIC_RULE_START_ID || rule.id > DYNAMIC_RULE_MAX_ID) throw new Error("Invalid downloaded rule");
  }
  const imported = applyDomainExclusions(downloaded, settings.domainExclusions);
  const active = deduplicateRules([...exclusions, ...custom, ...imported]).slice(0, MAX_DYNAMIC_RULES);
  for (const rule of active) {
    if (!validateRuleScope(rule, PROTECTED_DOMAINS)) throw new Error("Out-of-scope dynamic rule");
  }
  return enforceRuleQuota(active, MAX_DYNAMIC_RULES);
}

export async function applyFilterRules(settings, candidateRules = undefined) {
  const api = chrome.declarativeNetRequest;
  if (!api) throw new Error("DeclarativeNetRequest unavailable");
  const existing = await chrome.storage.local.get(["lastKnownGoodRules"]);
  const dynamicRules = selectActiveRules(settings, candidateRules ?? existing.lastKnownGoodRules ?? []);
  const enabled = settings.protectionEnabled && settings.networkFilteringEnabled && !settings.recoveryMode;
  const previousDynamic = await api.getDynamicRules();
  const wasStaticEnabled = (await api.getEnabledRulesets()).includes("yt_adshield_static");
  const setStatic = async (value) => api.updateEnabledRulesets({
    disableRulesetIds: value ? [] : ["yt_adshield_static"],
    enableRulesetIds: value ? ["yt_adshield_static"] : []
  });
  try {
    await api.updateDynamicRules({ removeRuleIds: previousDynamic.map((rule) => rule.id), addRules: dynamicRules });
    if (enabled !== wasStaticEnabled) await setStatic(enabled);
    await chrome.storage.local.set({ activeDynamicRuleCount: dynamicRules.length });
  } catch (error) {
    const rollback = await Promise.allSettled([
      (async () => {
        const current = await api.getDynamicRules();
        await api.updateDynamicRules({ removeRuleIds: current.map((rule) => rule.id), addRules: previousDynamic });
      })(),
      setStatic(wasStaticEnabled)
    ]);
    if (rollback.some((result) => result.status === "rejected")) {
      throw new Error(`Rule update failed; rollback incomplete: ${error instanceof Error ? error.message : error}`);
    }
    throw error;
  }
  return dynamicRules.length;
}

export async function installValidatedRules(text, sourceType, storage = chrome.storage.local, sourceName = "manual import") {
  const settings = await getSettings(storage);
  const rules = compileFilterText(text, PROTECTED_DOMAINS, sourceType, 5000);
  const hash = await sha256Text(text);
  const previous = await storage.get(["lastKnownGoodRules", "lastKnownGoodHash",
    "lastSuccessfulUpdate", "lastUpdateAttempt", "lastUpdateError", "lastUpdateSource"]);
  // Never replace the persisted working filter until the browser accepts the candidate.
  await applyFilterRules(settings, rules);
  try {
    await storage.set({
      lastKnownGoodRules: rules,
      lastKnownGoodHash: hash,
      lastSuccessfulUpdate: Date.now(),
      lastUpdateAttempt: Date.now(),
      lastUpdateError: "",
      lastUpdateSource: sourceName
    });
  } catch (error) {
    await applyFilterRules(settings, previous.lastKnownGoodRules || []);
    throw error;
  }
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
