const settingIds = [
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

function toast(text) {
  const element = document.getElementById("toast");
  element.textContent = text;
  element.classList.add("show");
  setTimeout(() => element.classList.remove("show"), 2600);
}

function formatDate(timestamp) {
  return timestamp ? new Date(timestamp).toLocaleString() : "Never";
}

async function load() {
  const response = await send({ type: "getState", surface: "settings" });
  if (!response?.ok) {
    toast(response?.error || "Unable to load settings");
    return;
  }
  const state = response.result;
  for (const id of settingIds) document.getElementById(id).checked = Boolean(state.settings[id]);
  document.getElementById("customDomains").value = (state.settings.customDomains || []).join("\n");
  document.getElementById("domainExclusions").value = (state.settings.domainExclusions || []).join("\n");
  document.getElementById("activeRuleCount").textContent = state.activeRuleCount;
  document.getElementById("lastAttempt").textContent = formatDate(state.lastUpdateAttempt);
  document.getElementById("lastSuccess").textContent = formatDate(state.lastSuccessfulUpdate);
  document.getElementById("updateSource").textContent = state.lastUpdateSource || "Bundled";
  document.getElementById("updateError").textContent = state.lastUpdateError || "None";
  document.getElementById("skippedAds").textContent = state.stats.skippedAds;
  document.getElementById("hiddenAds").textContent = state.stats.hiddenAds;
  document.getElementById("sourceDetail").textContent =
    `Last attempt: ${formatDate(state.lastUpdateAttempt)}; Last success: ${formatDate(state.lastSuccessfulUpdate)}`;
  document.getElementById("recoveryMode").textContent = state.settings.recoveryMode ? "Exit recovery mode" : "Temporarily disable filtering";
  document.getElementById("sourceStatus").textContent = state.lastUpdateError ? `Error: ${state.lastUpdateError}` : "Ready";
}

async function savePatch(patch) {
  const response = await send({ type: "saveSettings", surface: "settings", settings: patch });
  if (!response?.ok) toast(response?.error || "Unable to save settings");
  else toast("Settings saved");
  await load();
}

for (const id of settingIds) {
  document.getElementById(id).addEventListener("change", async () => {
    await savePatch({ [id]: document.getElementById(id).checked });
  });
}

document.querySelectorAll("nav button").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll("nav button").forEach((item) => item.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((panel) => { panel.hidden = true; });
    button.classList.add("active");
    document.getElementById(button.dataset.target).hidden = false;
  });
});

document.getElementById("saveDomains").addEventListener("click", async () => {
  const customDomains = document.getElementById("customDomains").value.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
  const domainExclusions = document.getElementById("domainExclusions").value.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
  await savePatch({ customDomains, domainExclusions });
});

document.getElementById("checkUpdates").addEventListener("click", async () => {
  document.getElementById("checkUpdates").disabled = true;
  const response = await send({ type: "checkUpdates", surface: "settings" });
  toast(response?.ok && response.result?.ok ? "Filter update check completed" : `Update failed: ${response?.error || response?.result?.error || "Unknown error"}`);
  document.getElementById("checkUpdates").disabled = false;
  await load();
});

document.getElementById("importFilter").addEventListener("click", async () => {
  const file = document.getElementById("filterFile").files[0];
  if (!file) return toast("Choose a filter file");
  const text = await file.text();
  const response = await send({
    type: "importManualFilter",
    surface: "settings",
    text,
    sourceType: document.getElementById("importFormat").value
  });
  toast(response?.ok ? "Filter file imported" : `Import rejected: ${response?.error || "Unknown error"}`);
  await load();
});

document.getElementById("restoreRules").addEventListener("click", async () => {
  const response = await send({ type: "restoreLastKnownGood", surface: "settings" });
  toast(response?.ok ? "Last-known-good rules restored" : `Restore failed: ${response?.error || "Unavailable"}`);
  await load();
});

document.getElementById("recoveryMode").addEventListener("click", async () => {
  const stateResponse = await send({ type: "getState", surface: "settings" });
  if (!stateResponse?.ok) return;
  await savePatch({ recoveryMode: !stateResponse.result.settings.recoveryMode });
});

document.getElementById("resetSettings").addEventListener("click", async () => {
  const response = await send({ type: "resetToDefaults", surface: "settings" });
  toast(response?.ok ? "Default settings restored" : "Reset failed");
  await load();
});

document.getElementById("exportSettings").addEventListener("click", async () => {
  const response = await send({ type: "getState", surface: "settings" });
  if (!response?.ok) return;
  const blob = new Blob([JSON.stringify(response.result.settings, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "yt-adshield-settings.json";
  link.click();
  URL.revokeObjectURL(url);
});

document.getElementById("importSettings").addEventListener("click", async () => {
  const file = document.getElementById("settingsFile").files[0];
  if (!file) return toast("Choose a settings JSON file");
  try {
    const imported = JSON.parse(await file.text());
    const allowed = {};
    for (const id of settingIds) if (typeof imported[id] === "boolean") allowed[id] = imported[id];
    if (Array.isArray(imported.customDomains)) allowed.customDomains = imported.customDomains.filter((value) => typeof value === "string").slice(0, 500);
    if (Array.isArray(imported.domainExclusions)) allowed.domainExclusions = imported.domainExclusions.filter((value) => typeof value === "string").slice(0, 500);
    if (typeof imported.recoveryMode === "boolean") allowed.recoveryMode = imported.recoveryMode;
    if (typeof imported.theme === "string" && ["dark", "light"].includes(imported.theme)) allowed.theme = imported.theme;
    await savePatch(allowed);
  } catch {
    toast("Settings JSON is invalid");
  }
});

load();
