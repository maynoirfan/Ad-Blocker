const ids = [
  "protectionEnabled", "networkFilteringEnabled", "videoSkippingEnabled",
  "sponsoredFilteringEnabled", "shortsProtectionEnabled", "automaticUpdatesEnabled"
];

function send(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
      else resolve(response);
    });
  });
}

function formatDate(timestamp) {
  if (!timestamp) return "Never";
  return new Intl.DateTimeFormat(undefined, {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"
  }).format(timestamp);
}

async function load() {
  const response = await send({ type: "getState", surface: "popup" });
  if (!response?.ok) return;
  const state = response.result;
  for (const id of ids) document.getElementById(id).checked = Boolean(state.settings[id]);
  document.getElementById("skippedAds").textContent = state.stats.skippedAds;
  document.getElementById("hiddenAds").textContent = state.stats.hiddenAds;
  document.getElementById("activeRuleCount").textContent = state.activeRuleCount;
  document.getElementById("lastUpdate").textContent = formatDate(state.lastSuccessfulUpdate);
  document.getElementById("updateStatus").textContent = state.lastUpdateError || (state.lastSuccessfulUpdate ? "Filters are up to date" : "Bundled rules ready");
  const status = document.getElementById("statusText");
  const active = state.settings.protectionEnabled && !state.settings.recoveryMode;
  status.classList.toggle("off", !active);
  status.replaceChildren(document.createElement("span"),
    state.settings.recoveryMode ? "Recovery mode" : active ? "Protection active" : "Protection paused");
  document.getElementById("version").textContent = `v${chrome.runtime.getManifest().version}`;
}

async function saveSettings() {
  const patch = {};
  for (const id of ids) patch[id] = document.getElementById(id).checked;
  const response = await send({ type: "saveSettings", surface: "popup", settings: patch });
  await load();
  if (!response?.ok) document.getElementById("updateStatus").textContent = response?.error || "Settings update failed";
}

for (const id of ids) document.getElementById(id).addEventListener("change", saveSettings);

document.getElementById("checkUpdates").addEventListener("click", async () => {
  const button = document.getElementById("checkUpdates");
  button.disabled = true;
  button.textContent = "Checking...";
  const response = await send({ type: "checkUpdates", surface: "popup" });
  await load();
  const success = response?.ok && response.result?.ok;
  document.getElementById("updateStatus").textContent = success
    ? (response.result.unchanged ? "No updates available" : "Filters updated")
    : `Update failed: ${response?.error || response?.result?.error || "Unknown error"}`;
  button.disabled = false;
  button.textContent = "Check for Updates";
});

document.getElementById("openSettings").addEventListener("click", () => chrome.runtime.openOptionsPage());
document.getElementById("resetStats").addEventListener("click", async () => {
  await send({ type: "resetStatistics", surface: "popup" });
  await load();
});

load();
