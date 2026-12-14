# YT AdShield

YT AdShield is a privacy-first Manifest V3 Chrome extension that provides YouTube-specific advertisement filtering. It is not a general-purpose ad blocker.

## Features

- YouTube top-level and initiator-scoped DeclarativeNetRequest rules
- Bundled offline starter rules
- Verified Skip Ad control activation
- Reviewed cosmetic filtering for YouTube promotional placements
- Fixed HTTPS filter updates with timeout, size, and format validation
- Local settings and aggregate statistics
- Popup and advanced settings UI
- Last-known-good recovery and manual filter import

## Installation

1. Run `npm install`.
2. Run `npm run build`.
3. Open `chrome://extensions`.
4. Enable Developer mode.
5. Choose **Load unpacked**.
6. Select `dist/extension`.

## Development

```powershell
npm install
npm run lint
npm test
npm run validate
npm run audit:permissions
npm run build
npm run package
```

The release archive is `dist/YT-AdShield-v1.0.0.zip`.

## Privacy

YT AdShield only matches `https://www.youtube.com/*` and `https://m.youtube.com/*`. It does not run on embedded YouTube players or unrelated sites. It does not request host permissions, browsing history, cookies, tabs, activeTab, webNavigation, or webRequest access.

See [PRIVACY.md](PRIVACY.md) for the complete policy.

## Limitations

- Server-side advertisements may not expose a verified control and cannot be guaranteed removable.
- Cosmetic layouts vary by YouTube client and region.
- Network filtering does not report matched request counts because that would require prohibited feedback permissions.
- Live YouTube behavior is not represented as tested unless explicitly verified in a browser session.
