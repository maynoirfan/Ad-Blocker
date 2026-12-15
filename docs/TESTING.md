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

The browser fixture holds an early reference to the initial player response and simulates a ten-second ad slot in a batched watch response. It verifies removal on desktop and mobile, compares against disabled skipping and recovery mode, and checks prefetched and prefixed JSON. A separate fallback test delays a sibling Skip control for five seconds and ignores its first click.

Run `npm run test:browser:fixture` for the deterministic Playwright fixture using intercepted local content. It does not contact YouTube for playback and does not prove live ad behavior. Regression tests cover rule quota priority, strict dynamic scope, rollback, recovery state and playback preservation. The separate live harness is informational; test artifacts are not committed by default.

The previously committed v1.0.0 browser report is historical and is not evidence that v1.0.1 passed browser tests. No live video titles or URLs are recorded by the newer harness.
