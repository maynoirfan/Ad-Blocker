import {
  DYNAMIC_RULE_MAX_ID,
  DYNAMIC_RULE_START_ID,
  YOUTUBE_INITIATORS,
  YOUTUBE_TOP_DOMAINS
} from "./constants.js";
import { isProtectedDomain, normalizeDomain } from "./domain.js";

export function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function ruleIdForDomain(domain, prefix = DYNAMIC_RULE_START_ID, maxId = DYNAMIC_RULE_MAX_ID) {
  const normalized = normalizeDomain(domain);
  if (!normalized) throw new Error("Invalid domain");
  const range = maxId - prefix + 1;
  if (range < 1) throw new Error("Invalid rule ID range");
  return prefix + (fnv1a(normalized) % range);
}

export function deduplicateRules(rules) {
  const byKey = new Map();
  for (const rule of rules) {
    if (!rule || typeof rule !== "object") continue;
    const key = JSON.stringify([
      rule.action?.type,
      rule.condition?.urlFilter,
      rule.condition?.regexFilter,
      rule.condition?.requestDomains,
      rule.condition?.resourceTypes,
      rule.condition?.topDomains,
      rule.condition?.initiatorDomains
    ]);
    if (!byKey.has(key)) byKey.set(key, rule);
  }
  return [...byKey.values()];
}

export function resolveRuleIdCollisions(rules, prefix = DYNAMIC_RULE_START_ID, maxId = DYNAMIC_RULE_MAX_ID) {
  const used = new Set();
  if (rules.length > maxId - prefix + 1) throw new Error("Rule ID range exhausted");
  return rules.map((rule) => {
    if (!Number.isInteger(rule.id) || rule.id < prefix || rule.id > maxId) {
      throw new Error(`Rule ID outside range: ${rule.id}`);
    }
    if (!used.has(rule.id)) {
      used.add(rule.id);
      return rule;
    }
    let candidate = rule.id;
    while (used.has(candidate)) {
      candidate += 1;
      if (candidate > maxId) candidate = prefix;
    }
    used.add(candidate);
    return { ...rule, id: candidate };
  });
}

// Dynamic rules are generated from domain data only. Reject arbitrary filter syntax,
 // extra conditions and any attempt to broaden the YouTube scope.
export function validateRuleScope(rule, protectedDomains) {
  if (!rule || typeof rule !== "object" || !Number.isInteger(rule.id) || rule.id < 1) return false;
  if (Object.keys(rule).some((key) => !["id", "priority", "action", "condition"].includes(key))) return false;
  const action = rule.action;
  const condition = rule.condition;
  if (!action || !["block", "allow"].includes(action.type) || Object.keys(action).length !== 1) return false;
  if (!condition || Object.keys(condition).some((key) =>
    !["urlFilter", "resourceTypes", "topDomains", "initiatorDomains"].includes(key))) return false;
  const exact = (actual, expected) => Array.isArray(actual) &&
    actual.length === expected.length && expected.every((value) => actual.includes(value));
  if (!exact(condition.topDomains, YOUTUBE_TOP_DOMAINS) ||
      !exact(condition.initiatorDomains, YOUTUBE_INITIATORS)) return false;
  if (!exact(condition.resourceTypes, ["sub_frame", "script", "image", "xmlhttprequest", ...(action.type === "allow" ? ["media", "ping"] : [])])) return false;
  if (typeof condition.urlFilter !== "string") return false;
  const match = /^\|\|([^/]+)\/$/.exec(condition.urlFilter);
  if (!match || normalizeDomain(match[1]) !== match[1]) return false;
  if (action.type === "block") return rule.priority === 1 && !isProtectedDomain(match[1], protectedDomains);
  return rule.priority === 100;
}

export function domainToBlockRule(domain, protectedDomains, prefix = DYNAMIC_RULE_START_ID, maxId = DYNAMIC_RULE_MAX_ID) {
  const normalized = normalizeDomain(domain);
  if (!normalized || isProtectedDomain(normalized, protectedDomains)) return null;
  return {
    id: ruleIdForDomain(normalized, prefix, maxId),
    priority: 1,
    action: { type: "block" },
    condition: {
      urlFilter: `||${normalized}/`,
      resourceTypes: ["sub_frame", "script", "image", "xmlhttprequest"],
      topDomains: [...YOUTUBE_TOP_DOMAINS],
      initiatorDomains: [...YOUTUBE_INITIATORS]
    }
  };
}

export function enforceRuleQuota(rules, quota) {
  if (!Number.isInteger(quota) || quota < 1) throw new Error("Invalid rule quota");
  if (rules.length > quota) throw new Error(`Rule quota exceeded: ${rules.length} > ${quota}`);
  const ids = new Set();
  const result = [];
  for (const rule of rules) {
    if (ids.has(rule.id)) throw new Error(`Duplicate rule ID: ${rule.id}`);
    ids.add(rule.id);
    result.push(rule);
  }
  return result;
}
