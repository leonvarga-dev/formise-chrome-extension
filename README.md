# Formise — Zero-Upload PDF Toolkit (Chrome Extension, MV3)

A zero-dependency, strict Manifest V3 Chrome extension that inspects PDFs 100% locally in browser memory and provides 1-click access to [Formise](https://formise.app/tools)'s zero-upload PDF tools.

## Features

- **100% Local PDF Drop-Zone Inspector (RAM-only, 0 bytes uploaded):**
  - Verifies `%PDF-` header, version, byte size, and page count.
  - Checks exact portal file-size limits (`500 KB`, `1 MB`, `2 MB`, `6 MB USCIS`) with instant `PASS` / `OVER` badges.
  - Detects **Dynamic XFA (`"Please wait..."` lock)** including inside FlateDecode-compressed streams.
  - Detects **AcroForm** fillable fields and signature widgets.
  - Audits active PDF scripts (`/JavaScript`, `/JS`, `/OpenAction`, `/AA`, `/Launch`, `/SubmitForm`).
  - Highlights the exact 1-click zero-upload tool on `formise.app` based on scan results.
- **Quick-Launch 6-Tool Grid:** Fill & Sign (`PDF/DOCX`), Compress `<1MB`, Redact SSN, Fix XFA, Merge/Split, WhatsApp E2EE Sign, plus companion iPhone app link.
- **Right-Click `.pdf` Link Context Menu:** `Formise: Fill, Sign, Redact or Compress (Zero-Upload)` opens `https://formise.app/tools/fill-and-sign-pdf`.
- **Minimal Permissions:** Requests `contextMenus` **only** — no `<all_urls>`, no `tabs`, no `webRequest`, no host permissions, no tracking.

## Development & Verification

Requires Node.js 20+. Zero npm dependencies.

```bash
# Run unit tests (MV3 manifest, CSP audit, and local PDF scanner tests)
npm test

# Build clean Chrome Web Store upload zip -> dist/formise-chrome-extension-v1.0.0.zip
npm run build

# Regenerate Chrome Web Store promotional screenshots (requires local headless Chromium)
node scripts/capture-store-assets.mjs
```

## Load Unpacked in Chrome

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `extension/` folder.

## Links

- Web Tools: https://formise.app/tools
- iPhone App: https://apps.apple.com/app/id6824193272
- Privacy Policy: https://formise.app/privacy
- Support: https://formise.app/support

## License

MIT — see [LICENSE](LICENSE).
