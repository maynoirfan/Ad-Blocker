# YT AdShield

YT AdShield is a privacy-first Manifest V3 Chrome extension for YouTube (`www.youtube.com` and `m.youtube.com`). It is scoped strictly to top-level YouTube pages and is not a general-purpose ad blocker.

## Requirements

- **Browser**: Google Chrome `145` or newer (or a Chromium-based browser supporting Manifest V3 `declarativeNetRequest` `topDomains` and Chrome 145 APIs)
- **Build tools** (when building from source): Node.js and npm

## Features

- **YouTube-scoped network filtering**: Static `declarativeNetRequest` rules blocking ad-tech domains (`doubleclick.net`, `googlesyndication.com`, `googleadservices.com`) and YouTube ad/tracking endpoints (`/pagead/`, `/api/stats/ads`, `/ptracking`, `/get_midroll_info`) while preserving `googlevideo.com` media playback.
- **Video ad skipping** removes known ad fields from the initial player data and from watch, playlist and prefetch responses. It reads saved settings independently of filter downloads. When an ad still loads, it mutes the ad and clicks Skip when available. Ads stitched into the video stream and new player formats can still interrupt playback.
- **Cosmetic ad hiding**: Hides sponsored cards, in-feed ads, companion ads and mobile YouTube promotional placements using local CSS and a `MutationObserver`.
- **Automatic & manual filter updates**: Fetches domain lists over HTTPS (HaGeZi Light via jsDelivr) with timeout, size, and syntax validation, plus manual `.txt` filter import (`hagezi-domains` and `easylist-text` domain rules).
- **Custom domains & exclusions**: Add custom blocked domains or exclude specific domains in the Settings page.
- **Fail-safe recovery**: Last-known-good rule backup and restoration if a filter update fails validation.
- **Local-only stats & settings**: Popup and full Settings page with independent toggles for protection, network filtering, video skipping, sponsored filtering, Shorts protection, and automatic updates.

## Importing hosts files

In Settings, select **HaGeZi domains or hosts file** and choose a local .hosts or .txt file. Use one bare domain per line or multiple aliases after a sinkhole address, for example `::1 ads.example.org tracker.example.org # local`. Supported addresses are `0.0.0.0`, `127.0.0.1`, `::` and `::1`. Invalid lines are skipped. Paths, filter modifiers and cosmetic selectors cannot become domain blocks. For EasyList, use the separate format with entries like `||ads.example.org^`.

## Installation

### Option 1: Build from source (Recommended)

1. Clone the repository:
   ```powershell
   git clone https://github.com/maynoirfan/Ad-Blocker.git
   cd Ad-Blocker
   ```
2. Install dependencies and build the extension:
   ```powershell
   npm ci
   npm run build
   ```
3. Open Chrome and navigate to `chrome://extensions`.
4. Enable **Developer mode** (toggle in the top-right corner).
5. Click **Load unpacked** and select the `dist/extension` folder inside the project directory.
6. Pin **YT AdShield** from the Chrome Extensions menu if you want quick access to the popup.

### Updating an already-loaded unpacked extension

If you already loaded `dist/extension` in Chrome and pull new changes:

1. Run `npm run build`.
2. Open `chrome://extensions`.
3. Click the **Reload** (circular arrow) icon on the **YT AdShield** card—no need to remove and re-add it.
4. Refresh any open YouTube tabs.

### Option 2: Package zip archive

To generate a distributable ZIP (`dist/YT-AdShield-v1.0.6.zip`):

```powershell
npm run package
```

## Configuration

Click the **YT AdShield** toolbar icon for quick toggles (Protection, Network Filtering, Video Skipping, Sponsored Filtering, Shorts Protection, Automatic Updates) and aggregate skip-attempt/hidden counts, or click **Settings** to manage:

- Custom blocked domains and domain exclusions
- Manual filter file import and last-known-good rule restoration
- Update source status and error diagnostics
- Resetting statistics or restoring default settings

## Development & Validation

```powershell
npm ci
npm run lint
npm test
npm run validate
npm run audit:permissions
npm run build
npm run package
```

To run the Playwright browser integration check against the built extension:

```powershell
npm run test:browser
```

## Privacy & Security

YT AdShield only runs on `https://www.youtube.com/*` and `https://m.youtube.com/*` (excluding `/embed/*` frames). It does not run on unrelated websites and does not request `host_permissions`, `tabs`, `activeTab`, `history`, `cookies`, `webNavigation`, `webRequest`, or `declarativeNetRequestFeedback`.

See [PRIVACY.md](PRIVACY.md) and [SECURITY_AUDIT.md](SECURITY_AUDIT.md) for details.

## Temporary ad diagnostics

To investigate ads that still play, run `npm run build:diagnostics` and load `dist/diagnostics` as an unpacked extension in the affected Chrome profile. Disable the regular YT AdShield extension while testing to avoid running both copies. The diagnostic build has its own extension settings. Refresh YouTube after loading it and verify that the protection settings match the ones you want to test.

You can also extract `dist/YT-AdShield-Diagnostics-v1.0.6.zip` and load the extracted folder. Run `npm run package:diagnostics` to recreate that ZIP.

When an ad appears, open **YT AdShield diagnostics** in the corner of the YouTube page and click **Refresh report**. Reports contain only reader labels, counts and yes/no playback changes. **Stop and clear** ends collection for that document. Closing or leaving the page clears its report. Unload the diagnostic build when finished and re-enable your regular copy.

See [the diagnostic testing notes](docs/TESTING.md#interpreting-ad-diagnostics) for what the results can establish.

## Limitations

- Server-side or rapidly changing YouTube ad formats may vary by client, account, or region.
- Network filtering does not display per-request blocked counts because that requires `declarativeNetRequestFeedback`, which is intentionally excluded for privacy.
- Live YouTube behavior is not represented as tested unless explicitly verified in a browser session.

## Browser verification

The package name follows the manifest version. Use `npm run test:browser:fixture` for deterministic YouTube-origin and iframe fixtures, and `npm run test:browser` for a separate live-page check. A fixture pass does not prove actual YouTube video playback or ad behavior.
