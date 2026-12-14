import {
  domainToBlockRule,
  deduplicateRules,
  enforceRuleQuota,
  resolveRuleIdCollisions,
  validateRuleScope
} from "./rule-engine.js";
import { normalizeDomain } from "./domain.js";

export const SUPPORTED_SOURCE_TYPES = ["hagezi-domains", "easylist-text"];

export function parseDomainList(text, protectedDomains) {
  const rules = [];
  const rejected = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("!")) continue;
    if (/^(@@|\|\||\/|##|#\$#|#@#|!#|\$)/.test(line)) {
      rejected.push(line);
      continue;
    }
    let candidate = line.replace(/^0\.0\.0\.0\s+/, "").replace(/^127\.0\.0\.1\s+/, "");
    candidate = candidate.replace(/^[|]+/, "").replace(/[|^*$].*$/, "");
    const domain = normalizeDomain(candidate);
    if (domain) {
      const rule = domainToBlockRule(domain, protectedDomains);
      if (rule) rules.push(rule);
    } else {
      rejected.push(line);
    }
  }
  return { rules: deduplicateRules(rules), rejected };
}

export function parseEasyListText(text, protectedDomains) {
  const rules = [];
  const rejected = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("!") || line.startsWith("[")) continue;
    if (line.includes("$") || line.includes("##") || line.includes("#@#") || line.includes("#?#")) {
      rejected.push(line);
      continue;
    }
    if (!line.startsWith("||") || !line.endsWith("^")) continue;
    let domain = line.slice(2, -1);
    domain = normalizeDomain(domain);
    if (!domain) {
      rejected.push(line);
      continue;
    }
    const rule = domainToBlockRule(domain, protectedDomains);
    if (rule) rules.push(rule);
  }
  return { rules: deduplicateRules(rules), rejected };
}

export function compileFilterText(text, protectedDomains, sourceType = "hagezi-domains", quota = 5000) {
  if (typeof text !== "string" || text.length > 2_000_000) {
    throw new Error("Filter file is empty or exceeds the size limit");
  }
  if (!SUPPORTED_SOURCE_TYPES.includes(sourceType)) throw new Error("Unsupported filter source format");
  const parsed = sourceType === "easylist-text"
    ? parseEasyListText(text, protectedDomains)
    : parseDomainList(text, protectedDomains);
  if (parsed.rules.length === 0) throw new Error("No valid blocking rules found");
  for (const rule of parsed.rules) {
    if (!validateRuleScope(rule, protectedDomains)) throw new Error("Invalid or out-of-scope rule");
  }
  if (sourceType === "hagezi-domains" && parsed.rules.length > quota) {
    const bounded = resolveRuleIdCollisions(parsed.rules.slice(0, quota));
    return enforceRuleQuota(bounded, quota);
  }
  const resolved = resolveRuleIdCollisions(parsed.rules);
  return enforceRuleQuota(resolved, quota);
}
