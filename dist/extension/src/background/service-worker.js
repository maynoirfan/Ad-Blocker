import { DEFAULT_SETTINGS, YOUTUBE_ORIGINS } from "../shared/constants.js";
import { getSettings, validateImportedSettings } from "../shared/settings.js";
import {
  UPDATE_SOURCES,
  applyFilterRules,
  downloadSource,
  installValidatedRules,
  restoreLastKnownGood,
  sha256Text
} from "./filter-manager.js";

let updateLock = false;
let mutationQueue = Promise.resolve();
function enqueueMutation(task) {
  const pending = mutationQueue.then(task);
  mutationQueue = pending.catch(() => {});
  return pending;
}

async function commitSettings(patch, replace = false) {
  const previous = await getSettings();
  const next = validateImportedSettings(replace ? patch : { ...previous, ...patch });
  await applyFilterRules(next);
  try {
    await chrome.storage.local.set({ ytAdShieldSettings: next });
    await ensureAlarm();
  } catch (error) {
    await chrome.storage.local.set({ ytAdShieldSettings: previous });
    await applyFilterRules(previous);
    throw error;
  }
  return next;
}

async function initialize() {
  const existing = await chrome.storage.local.get(["ytAdShieldStats", "ytAdShieldSettings"]);
  if (!existing.ytAdShieldStats) {
    await chrome.storage.local.set({
      ytAdShieldStats: { skippedAds: 0, hiddenAds: 0, resetAt: Date.now() }
    });
  }
  if (!existing.ytAdShieldSettings) {
    await chrome.storage.local.set({ ytAdShieldSettings: { ...DEFAULT_SETTINGS } });
  }
  await applyFilterRules(await getSettings());
  await ensureAlarm();
}

async function ensureAlarm() {
  const settings = await getSettings();
  const existing = await chrome.alarms.get("yt-adshield-updates");
  if (settings.automaticUpdatesEnabled && !existing) {
    await chrome.alarms.create("yt-adshield-updates", {
      delayInMinutes: 240,
      periodInMinutes: 240
    });
  } else if (!settings.automaticUpdatesEnabled && existing) {
    await chrome.alarms.clear("yt-adshield-updates");
  }
}

async function runUpdate(sourceId) {
  if (updateLock) return { ok: false, error: "Update already in progress" };
  const updateLease = await chrome.storage.local.get(["updateInProgressAt"]);
  if (updateLease.updateInProgressAt &&
      Date.now() - updateLease.updateInProgressAt < 15 * 60 * 1000) {
    return { ok: false, error: "Update already in progress" };
  }
  updateLock = true;
  const source = UPDATE_SOURCES.find((item) => item.id === sourceId) || UPDATE_SOURCES[0];
  try {
    await chrome.storage.local.set({ updateInProgressAt: Date.now(), lastUpdateAttempt: Date.now() });
    const text = await downloadSource(source);
    const hash = await sha256Text(text);
    const stored = await chrome.storage.local.get(["lastKnownGoodHash"]);
    if (stored.lastKnownGoodHash === hash) {
      await chrome.storage.local.set({
        lastSuccessfulUpdate: Date.now(),
        lastUpdateAttempt: Date.now(),
        lastUpdateError: "",
        lastUpdateSource: source.id
      });
      return { ok: true, unchanged: true };
    }
    await installValidatedRules(text, source.type, chrome.storage.local, source.name);
    await chrome.storage.local.set({ lastUpdateSource: source.id });
    return { ok: true, unchanged: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Update failed";
    await chrome.storage.local.set({ lastUpdateError: message });
    await restoreLastKnownGood().catch(() => {});
    return { ok: false, error: message };
  } finally {
    updateLock = false;
    await chrome.storage.local.remove("updateInProgressAt");
  }
}

function isYouTubeMessageOrigin(sender) {
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || !sender.url) return false;
  try {
    const url = new URL(sender.url);
    return YOUTUBE_ORIGINS.includes(url.origin) && !url.pathname.startsWith("/embed/");
  } catch {
    return false;
  }
}

function isExtensionSurface(sender, surface) {
  if (sender.id !== chrome.runtime.id || !["popup", "settings"].includes(surface)) return false;
  const file = surface === "popup" ? "src/popup/popup.html" : "src/settings/settings.html";
  return sender.url === chrome.runtime.getURL(file);
}

chrome.runtime.onInstalled.addListener(() => enqueueMutation(async () => {
  await initialize();
  const settings = await getSettings();
  if (settings.automaticUpdatesEnabled) await runUpdate();
}).catch(console.error));

chrome.runtime.onStartup.addListener(() => enqueueMutation(initialize).catch(console.error));
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== "yt-adshield-updates") return;
  enqueueMutation(async () => {
    const settings = await getSettings();
    if (settings.automaticUpdatesEnabled) await runUpdate();
  }).catch(console.error);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handle = async () => {
    const trustedSurface = isExtensionSurface(sender, message?.surface);
    switch (message?.type) {
      case "getState": {
        if (!isYouTubeMessageOrigin(sender) && !trustedSurface) {
          throw new Error("Unauthorized origin");
        }
        const settings = await getSettings();
        const stored = await chrome.storage.local.get([
          "ytAdShieldStats",
          "lastKnownGoodRules",
          "lastSuccessfulUpdate",
          "lastUpdateAttempt",
          "lastUpdateError",
          "lastUpdateSource",
          "activeDynamicRuleCount"
        ]);
        return {
          settings,
          stats: stored.ytAdShieldStats || { skippedAds: 0, hiddenAds: 0, resetAt: Date.now() },
          activeRuleCount: settings.protectionEnabled &&
            settings.networkFilteringEnabled &&
            !settings.recoveryMode
            ? (Number.isInteger(stored.activeDynamicRuleCount) ? stored.activeDynamicRuleCount : 0)
            : 0,
          lastSuccessfulUpdate: stored.lastSuccessfulUpdate || null,
          lastUpdateAttempt: stored.lastUpdateAttempt || null,
          lastUpdateError: stored.lastUpdateError || "",
          lastUpdateSource: stored.lastUpdateSource || "",
          sources: UPDATE_SOURCES.map(({ id, name, license }) => ({ id, name, license }))
        };
      }
      case "saveSettings": {
        if (!trustedSurface) throw new Error("Unauthorized surface");
        if (!message.settings || typeof message.settings !== "object" || Array.isArray(message.settings)) throw new Error("Invalid settings patch");
        const settings = await commitSettings(message.settings);
        return { ok: true, settings };
      }
      case "checkUpdates":
        if (!trustedSurface) throw new Error("Unauthorized surface");
        return runUpdate(message.sourceId);
      case "restoreLastKnownGood":
        if (!trustedSurface || message.surface !== "settings") throw new Error("Unauthorized surface");
        await restoreLastKnownGood();
        return { ok: true };
      case "importManualFilter":
        if (!trustedSurface || message.surface !== "settings") throw new Error("Unauthorized surface");
        await installValidatedRules(message.text, message.sourceType || "hagezi-domains");
        return { ok: true };
      case "resetToDefaults":
        if (!trustedSurface || message.surface !== "settings") throw new Error("Unauthorized surface");
        const resetSettings = await commitSettings(DEFAULT_SETTINGS, true);
        return { ok: true, settings: resetSettings };
      case "resetStatistics":
        if (!trustedSurface) throw new Error("Unauthorized surface");
        await chrome.storage.local.set({
          ytAdShieldStats: { skippedAds: 0, hiddenAds: 0, resetAt: Date.now() }
        });
        return { ok: true };
      case "recordSkip":
        if (!isYouTubeMessageOrigin(sender)) throw new Error("Unauthorized origin");
        const skipStored = await chrome.storage.local.get("ytAdShieldStats");
        const skipStats = skipStored.ytAdShieldStats || { skippedAds: 0, hiddenAds: 0, resetAt: Date.now() };
        skipStats.skippedAds += 1;
        await chrome.storage.local.set({ ytAdShieldStats: skipStats });
        return { ok: true };
      case "recordHidden":
        if (!isYouTubeMessageOrigin(sender)) throw new Error("Unauthorized origin");
        const amount = Number.isInteger(message.count) ? message.count : 1;
        if (amount < 1 || amount > 500) throw new Error("Invalid hidden count");
        const hiddenStored = await chrome.storage.local.get("ytAdShieldStats");
        const hiddenStats = hiddenStored.ytAdShieldStats || { skippedAds: 0, hiddenAds: 0, resetAt: Date.now() };
        hiddenStats.hiddenAds += amount;
        await chrome.storage.local.set({ ytAdShieldStats: hiddenStats });
        return { ok: true };
      default:
        throw new Error("Unknown message");
    }
  };
  enqueueMutation(handle).then((result) => sendResponse({ ok: true, result })).catch((error) => {
    sendResponse({ ok: false, error: error instanceof Error ? error.message : "Request failed" });
  });
  return true;
});
