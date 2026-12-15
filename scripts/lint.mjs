import fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const ignore = new Set(["node_modules", ".git", "dist"]);
const jsFiles = [];

async function walk(directory) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    if (ignore.has(entry.name)) continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) await walk(full);
    else if (entry.name.endsWith(".js") || entry.name.endsWith(".mjs")) jsFiles.push(full);
  }
}
await walk(root);
const errors = [];
for (const file of jsFiles) {
  if (file.endsWith("scripts\\lint.mjs") || file.endsWith("/scripts/lint.mjs")) continue;
  const syntax = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (syntax.status !== 0) errors.push(`${file}: syntax check failed: ${syntax.stderr || syntax.error?.message || "Unknown error"}`);
  const source = await fs.readFile(file, "utf8");
  if (source.includes("eval(") || source.includes("new Function(")) errors.push(`${file}: dynamic executable code is prohibited`);
  if (source.includes("declarativeNetRequestWithHostAccess") && file.includes("scripts")) continue;
  if (source.includes("chrome://") || source.includes("browser://")) errors.push(`${file}: browser internal URL found`);
}
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`Lint passed: ${jsFiles.length} JavaScript files.`);
