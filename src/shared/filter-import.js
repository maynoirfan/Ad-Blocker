import {
  domainToBlockRule,
  deduplicateRules,
  enforceRuleQuota,
  resolveRuleIdCollisions,
  validateRuleScope
} from "./rule-engine.js";
import { normalizeDomain } from "./domain.js";

export const SUPPORTED_SOURCE_TYPES = ["hagezi-domains", "easylist-text"];

// The settings normalizer accepts URLs. Imports must never widen a path
// or a filter modifier into a domain-wide block.
function importedDomain(token) {
  return /^[a-z0-9.-]+$/i.test(token) ? normalizeDomain(token) : null;
}

export function parseDomainList(text, protectedDomains) {
  const rules = [];
  const rejected = [];
  const seen = new Set();
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("!")) continue;
    const fields = line.replace(/\s+#.*$/, "").split(/\s+/);
    const hosts = ["0.0.0.0", "127.0.0.1", "::", "::1"].includes(fields[0]);
    const domains = (hosts ? fields.slice(1) : fields).map(importedDomain);
    if (!domains.length || (!hosts && domains.length !== 1) || domains.includes(null)) {
      rejected.push(line);
      continue;
    }
    for (const domain of domains) {
      if (seen.has(domain)) continue;
      seen.add(domain);
      const rule = domainToBlockRule(domain, protectedDomains);
      if (rule) rules.push(rule);
    }
  }
  return { rules, rejected };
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
    domain = importedDomain(domain);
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
