# Testing

## Automated commands

- `npm run lint`: detects prohibited dynamic code and browser-internal URL assumptions
- `npm test`: runs Node unit tests
- `npm run validate`: validates manifest and static rules
- `npm run audit:permissions`: verifies permissions and content-script scope
- `npm run build`: creates `dist/extension`
- `npm run package`: creates the release ZIP

## Unit coverage

Tests cover domain parsing, protected domains, deterministic IDs, rule scope, deduplication, quotas, unsupported syntax, ad-state detection, skip verification, and settings import.

## Synthetic integration goals

Browser integration should verify YouTube request matching, unrelated-origin non-match, top-frame-only script injection, main-frame exclusion, protection disablement, cosmetic reversal, and browser restart persistence.

## Live testing

Live YouTube behavior must not be reported as verified unless the browser session was actually performed and its version/layout captured.

The browser fixture holds an early reference to the initial player response and simulates a ten-second ad slot in both the batched watch response and prefetched data from `/youtubei/v1/navigation/resolve_url`. It verifies removal on desktop and mobile, compares against disabled skipping and recovery mode, and checks prefixed JSON. A separate fallback test delays a sibling Skip control for five seconds and ignores its first click.

Run `npm run test:browser:fixture` for the deterministic Playwright fixture using intercepted local content. It does not contact YouTube for playback and does not prove live ad behavior. Regression tests cover rule quota priority, strict dynamic scope, rollback, recovery state and playback preservation. The separate live harness is informational; test artifacts are not committed by default.

The previously committed v1.0.0 browser report is historical and is not evidence that v1.0.1 passed browser tests. No live video titles or URLs are recorded by the newer harness.

## Interpreting ad diagnostics

`npm run test:browser:diagnostics` loads a separate diagnostic build in a temporary Chromium profile. Its synthetic page checks response coverage, ad metadata, media changes, report redaction and teardown.

The diagnostic build starts observing at document start and keeps the latest four navigations and six ad observations per navigation within the current YouTube document. It stops and clears after 15 minutes, on page exit, or when you select **Stop and clear**. A full reload starts a fresh report. Results stay in that document's memory.

- **Readers** counts calls, pruning attempts and responses changed for the initial object and known same-origin player endpoints. Stream access and reader acquisition are reported separately. Neither counts bytes consumed.
- **Ads** reports whether the player's unofficial `getPlayerResponse()` returned known ad fields. `unavailable` means the method could not be read. Media fields record load events, video or source changes, and jumps in duration or playback position. A single previous playback sample is held temporarily for comparisons. No raw source or playback value is written into the report.
- **Known ad fields present** suggests content reached the player through a path worth checking. **Fields absent and a new media load** suggests looking for another signal. **Fields absent and a continuous timeline** is consistent with ads stitched into the media, with other explanations still possible.

Record observations during the same ad and compare fresh navigations across profiles. A signed-out run in which no ad appears can check playback compatibility alongside the synthetic tests. Confirmation on a live ad requires a run where the ad is observed or can be compared with playback under the same conditions.
