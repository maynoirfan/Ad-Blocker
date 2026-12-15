# YT AdShield Privacy Policy

## Scope

YT AdShield operates only on top-level pages hosted at `www.youtube.com` and `m.youtube.com`. It does not operate on unrelated websites and does not modify embedded YouTube players.

## Data collection

YT AdShield does not collect or transmit:

- Browsing history
- Open tabs
- Cookies or account credentials
- Video titles or search terms
- Personal information
- Analytics or telemetry
- Network match events

Settings, timestamps, filter rules, and aggregate skip/hidden counters are stored locally using Chrome Storage. They are not transmitted to a server.

Video ad skipping edits known ad fields in YouTube player data in memory. Its page script has no Chrome extension API bridge and makes no requests. Only a setting flag is exposed to the page. The extension does not read cookies, session IDs, request headers, or request bodies.

## Permissions

The extension uses only `storage`, `alarms`, and `declarativeNetRequest`. It does not request host permissions or prohibited browsing APIs.

## Updates

Filter updates use fixed HTTPS URLs and anonymous requests with credentials omitted. Update files are checked for size, format, domain validity, SHA-256 integrity, protected-domain violations, unsupported syntax, duplicates, and rule quota limits. A failed update preserves the last-known-good ruleset.

## Recovery

Users can disable protection, enable recovery mode, restore working rules, or reset settings. Every network rule uses YouTube top-domain and initiator conditions. Chrome associates service-worker requests without a top-level document with their initiator domain; a synthetic test cannot establish all live browser cases. The extension content script never operates in embedded frames.
