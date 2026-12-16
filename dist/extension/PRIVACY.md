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

The separately loaded diagnostic build keeps only coarse reports in the current YouTube document's memory. It records reader counts and yes/no ad and media changes. To detect a transition it compares a single temporary media sample locally. Reports contain no URLs, video IDs, response bodies, account state or exact playback times. It does not send reports to the extension worker or any server. Closing the page, selecting **Stop and clear**, or reaching the 15-minute timeout clears the report.

Video ad skipping edits known ad fields in YouTube player data in memory. Its page script has no Chrome extension API bridge and makes no requests. The isolated content script reads settings from local extension storage and uses page attributes to indicate which protections are active. Navigation checks use the page path without saving a page URL. The extension does not read cookies, session IDs, request headers, or request bodies.

## Permissions

The extension uses only `storage`, `alarms`, and `declarativeNetRequest`. It does not request host permissions or prohibited browsing APIs.

## Updates

Automatic updates are enabled by default. They request the same HaGeZi list from jsDelivr on installation and every four hours, with credentials omitted. The provider can see the connection's IP address. These requests carry no YouTube browsing data. Turn off Automatic updates in Settings to use only manual updates. The extension uses SHA-256 to detect changes and checks size, format, domain validity, protected domains, duplicates and rule quotas before installing rules.

## Recovery

Users can disable protection, enable recovery mode, restore working rules, or reset settings. Every network rule uses YouTube top-domain and initiator conditions. Chrome associates service-worker requests without a top-level document with their initiator domain; a synthetic test cannot establish all live browser cases. The extension content script never operates in embedded frames.
