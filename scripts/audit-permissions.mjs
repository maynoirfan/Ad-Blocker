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
if (manifest.host_permissions?.length) errors.push("Host permissions are prohibited");
for (const script of manifest.content_scripts || []) {
  if (!script.matches || script.matches.length !== 2) errors.push("Content script matches must be exactly YouTube domains");
  const matches = new Set(script.matches);
  if (!matches.has("https://www.youtube.com/*") || !matches.has("https://m.youtube.com/*")) {
    errors.push("Content script has an out-of-scope YouTube match");
  }
  if (script.all_frames) errors.push("Content scripts must not run in all frames");
}
const rules = JSON.parse(await fs.readFile("rules/static-rules.json", "utf8"));
for (const rule of rules) {
  if (rule.condition?.resourceTypes?.includes("main_frame")) errors.push(`Rule ${rule.id} permits main-frame blocking`);
  if (rule.action?.type === "redirect" || rule.action?.type === "modifyHeaders") errors.push(`Rule ${rule.id} has forbidden action`);
  const tops = rule.condition?.topDomains || [];
  const initiators = rule.condition?.initiatorDomains || [];
  if (!tops.includes("youtube.com") || initiators.length === 0) errors.push(`Rule ${rule.id} lacks YouTube scoping`);
  if (!initiators.every((domain) => ["www.youtube.com", "m.youtube.com"].includes(domain))) {
    errors.push(`Rule ${rule.id} has an initiator outside top-level YouTube pages`);
  }
}
for (const relative of [
  "src/background/service-worker.js",
  "src/background/filter-manager.js",
  "src/content/content-script.js",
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
