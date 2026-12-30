# Privacy Policy — Udemy Transcript Copier

**Last updated: December 2026**

## Summary

Udemy Transcript Copier does not collect, store, or send any personal data to the developer or to third parties. Transcripts are processed on your device.

## Data Collection

This extension collects **no data** of any kind. Specifically:

- No transcript content is stored or sent anywhere; it goes only to your clipboard
- No usage analytics or telemetry are collected
- No personal information (name, email, account details) is accessed
- No cookies are set or read by the extension
- The only network requests go to Udemy (its API and its caption files), to fetch the lesson you are watching. Your browser sends your existing Udemy session with the API requests, as it does when you use the site

## Permissions Used

| Permission | Purpose |
|------------|---------|
| `storage` | Save your copy format preference (plain/markdown/JSON) locally in Chrome |
| `host_permissions` for `udemy.com` | Inject the copy button into Udemy lecture pages |

## Local Storage

The only data stored locally (via `chrome.storage.sync`) is your format preference:
- `format`: `"plain"`, `"markdown"`, or `"json"`
- `includeMetadata`: `true` or `false`

This data never leaves your device and is only used to remember your settings.

## Contact

For questions or concerns, open an issue at:
https://github.com/LironeFitoussi/udemy-transcript-extension/issues
