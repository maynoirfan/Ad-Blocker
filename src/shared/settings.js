import { DEFAULT_SETTINGS, MAX_USER_DOMAINS } from "./constants.js";

export async function getSettings(storage = chrome.storage.local) {
  const stored = await storage.get("ytAdShieldSettings");
  const saved = stored.ytAdShieldSettings || {};
  return validateImportedSettings(saved);
}

export async function saveSettings(patch, storage = chrome.storage.local) {
  const current = await getSettings(storage);
  const next = validateImportedSettings({ ...current, ...patch });
  await storage.set({ ytAdShieldSettings: next });
  return next;
}

export function validateImportedSettings(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid settings file");
  const result = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (!(key in value)) continue;
    if (typeof DEFAULT_SETTINGS[key] === "boolean" && typeof value[key] === "boolean") result[key] = value[key];
    if (typeof DEFAULT_SETTINGS[key] === "string" && typeof value[key] === "string" && ["dark", "light"].includes(value[key])) result[key] = value[key];
    if (Array.isArray(DEFAULT_SETTINGS[key]) && Array.isArray(value[key])) {
      result[key] = value[key].filter((item) => typeof item === "string" && item.length <= 253).slice(0, MAX_USER_DOMAINS);
    }
  }
  return result;
}
