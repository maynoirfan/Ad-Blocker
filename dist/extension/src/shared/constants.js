export const YOUTUBE_TOP_DOMAINS = ["youtube.com"];
export const YOUTUBE_INITIATORS = ["www.youtube.com", "m.youtube.com"];
export const YOUTUBE_ORIGINS = ["https://www.youtube.com", "https://m.youtube.com"];

export const PROTECTED_DOMAINS = [
  "youtube.com",
  "googlevideo.com",
  "ytimg.com",
  "youtubei.googleapis.com",
  "accounts.google.com",
  "gstatic.com",
  "googleapis.com"
];

export const DEFAULT_SETTINGS = Object.freeze({
  protectionEnabled: true,
  networkFilteringEnabled: true,
  videoSkippingEnabled: true,
  sponsoredFilteringEnabled: true,
  shortsProtectionEnabled: true,
  automaticUpdatesEnabled: true,
  customDomains: [],
  domainExclusions: [],
  recoveryMode: false,
  theme: "dark"
});

export const DYNAMIC_RULE_START_ID = 200000;
export const DYNAMIC_RULE_MAX_ID = 499999;
export const CUSTOM_RULE_START_ID = 500000;
export const CUSTOM_RULE_MAX_ID = 699999;

export const EXCLUSION_RULE_START_ID = 700000;
export const EXCLUSION_RULE_MAX_ID = 899999;
export const MAX_DYNAMIC_RULES = 5000;
export const MAX_USER_DOMAINS = 500;
