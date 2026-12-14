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
