import fs from "node:fs/promises";

const manifest = JSON.parse(await fs.readFile("manifest.json", "utf8"));
if (manifest.manifest_version !== 3) throw new Error("Manifest must be V3");
if (manifest.minimum_chrome_version !== "145") throw new Error("Minimum Chrome version must be 145");
const rules = JSON.parse(await fs.readFile("rules/static-rules.json", "utf8"));
const ids = new Set();
for (const rule of rules) {
  if (ids.has(rule.id)) throw new Error(`Duplicate static rule ID ${rule.id}`);
  ids.add(rule.id);
  if (rule.action.type !== "block" && rule.action.type !== "allow") throw new Error(`Invalid static action ${rule.action.type}`);
  if (!rule.condition.topDomains?.includes("youtube.com")) throw new Error(`Rule ${rule.id} lacks topDomains`);
  if (!rule.condition.initiatorDomains?.length) throw new Error(`Rule ${rule.id} lacks initiatorDomains`);
  if (rule.condition.resourceTypes?.includes("main_frame")) throw new Error(`Rule ${rule.id} includes main_frame`);
}
console.log(`Validation passed: manifest and ${rules.length} static rules.`);
