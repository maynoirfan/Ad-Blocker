export function normalizeDomain(value) {
  if (typeof value !== "string") return null;
  let text = value.trim().toLowerCase();
  if (!text) return null;
  text = text.replace(/^(https?:\/\/)/, "").split(/[/?#]/)[0].replace(/\.$/, "");
  text = text.replace(/^\*\./, "");
  if (text.includes("@") || text.includes(":")) return null;
  if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(text)) return null;
  return text;
}

export function isProtectedDomain(domain, protectedDomains = []) {
  const normalized = normalizeDomain(domain);
  if (!normalized) return true;
  return protectedDomains.some((protectedDomain) => {
    const base = normalizeDomain(protectedDomain);
    return normalized === base || normalized.endsWith(`.${base}`);
  });
}

export function getRegistrableDomainHint(domain) {
  const normalized = normalizeDomain(domain);
  if (!normalized) return null;
  const parts = normalized.split(".");
  return parts.length >= 2 ? parts.slice(-2).join(".") : normalized;
}
