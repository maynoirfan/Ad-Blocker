import fs from "node:fs/promises";

const manifest = JSON.parse(await fs.readFile("manifest.json", "utf8"));
const allowedPermissions = new Set(["storage", "alarms", "declarativeNetRequest"]);
const prohibitedPermissions = [
  "tabs", "activeTab", "history", "cookies", "webRequest", "webNavigation",
  "declarativeNetRequestWithHostAccess", "declarativeNetRequestFeedback"
];
const errors = [];
for (const permission of manifest.permissions || []) {
  if (!allowedPermissions.has(permission)) errors.push(`Unexpected permission: ${permission}`);
  if (prohibitedPermissions.includes(permission)) errors.push(`Prohibited permission: ${permission}`);
}
if (manifest.optional_permissions?.length || manifest.optional_host_permissions?.length) errors.push("Optional permissions are prohibited");
if (manifest.host_permissions?.length) errors.push("Host permissions are prohibited");
for (const script of manifest.content_scripts || []) {
  if (!script.matches || script.matches.length !== 2) errors.push("Content script matches must be exactly YouTube domains");
  const matches = new Set(script.matches);
  if (!matches.has("https://www.youtube.com/*") || !matches.has("https://m.youtube.com/*")) {
    errors.push("Content script has an out-of-scope YouTube match");
  }
  if (script.all_frames || script.match_about_blank || script.match_origin_as_fallback) errors.push("Content scripts must run in the matched top frame only");
  const excludes = script.exclude_globs || [];
  if (!excludes.includes("*://www.youtube.com/embed/*") || !excludes.includes("*://m.youtube.com/embed/*")) errors.push("Embed exclusions missing");
}
const rules = JSON.parse(await fs.readFile("rules/static-rules.json", "utf8"));
for (const rule of rules) {
  if (rule.condition?.resourceTypes?.includes("main_frame")) errors.push(`Rule ${rule.id} permits main-frame blocking`);
  if (!Array.isArray(rule.condition?.resourceTypes) || !rule.condition.resourceTypes.length) errors.push(`Rule ${rule.id} must specify resource types`);
  if (!["block", "allow"].includes(rule.action?.type)) errors.push(`Rule ${rule.id} has forbidden action`);
  const tops = rule.condition?.topDomains || [];
  const initiators = rule.condition?.initiatorDomains || [];
  if (tops.length !== 1 || tops[0] !== "youtube.com" || initiators.length !== 2 || !initiators.includes("www.youtube.com") || !initiators.includes("m.youtube.com")) errors.push(`Rule ${rule.id} lacks YouTube scoping`);
  if (!initiators.every((domain) => ["www.youtube.com", "m.youtube.com"].includes(domain))) {
    errors.push(`Rule ${rule.id} has an initiator outside top-level YouTube pages`);
  }
}
for (const relative of [
  "src/background/service-worker.js",
  "src/background/filter-manager.js",
  "src/content/content-script.js",
  "src/content/player-filter.js",
  "scripts/diagnostics/player-probe.js",
  "src/popup/popup.js",
  "src/settings/settings.js"
]) {
  const source = await fs.readFile(relative, "utf8");
  const prohibitedSourceApis = [
    "chrome.tabs", "chrome.webRequest", "chrome.webNavigation", "chrome.history",
    "chrome.cookies", "chrome.scripting", "activeTab", "all_urls",
    "declarativeNetRequestWithHostAccess"
  ];
  for (const api of prohibitedSourceApis) {
    if (source.includes(api)) errors.push(`${relative}: prohibited source API or scope: ${api}`);
  }
}
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log("Permission and scope audit passed.");
