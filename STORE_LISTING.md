# Chrome Web Store Submission Pack — Formise — Zero-Upload PDF Toolkit

Ready-to-paste metadata, privacy disclosures, and visual assets for the Chrome Web Store Developer Dashboard.

---

## 1. Store Listing Fields

- **Extension Name:** `Formise — Zero-Upload PDF Toolkit`
- **Short Summary (125 / 132 chars):**
  ```text
  Inspect PDFs locally for XFA locks, portal size limits & hidden scripts. 1-click zero-upload Fill, Sign, Redact & Compress.
  ```
- **Category:** `Productivity`
- **Language:** `English (United States)`
- **Homepage URL:** `https://formise.app/tools`
- **Support URL:** `https://formise.app/support`
- **Privacy Policy URL:** `https://formise.app/privacy`
- **Package Upload File:** `dist/formise-chrome-extension-v1.0.0.zip`

---

## 2. Detailed Description (Copy-Paste into Chrome Web Store)

```text
Formise — Zero-Upload PDF Toolkit is a lightweight, privacy-first Manifest V3 Chrome extension for inspecting and fixing PDFs without ever uploading sensitive tax, immigration, legal, or HR files to a cloud server.

Drop any PDF directly inside the toolbar popup to run an instant, 100% in-browser (RAM-only) structural audit—then launch the exact zero-upload Formise tool in one click.

■ INSTANT LOCAL PDF INSPECTOR (0 BYTES UPLOADED)
Drop or pick any .pdf right inside the popup to check:
• Header & Format Verification — Confirms a valid %PDF- signature header, PDF version, exact byte size, and page count.
• Exact Portal File-Size Matrix — Instant green PASS / red OVER badges against real-world upload ceilings:
  - 500 KB (strict visa & web portals)
  - 1 MB (HR, banking, and tax portals)
  - 2 MB (standard government portals)
  - 6 MB USCIS (USCIS online immigration filing limit)
• Dynamic XFA ("Please wait...") Lock Detector — Detects Adobe LiveCycle Dynamic XFA forms (including compressed FlateDecode streams) that show the broken "Please wait... If this message is not eventually replaced" error in Chrome, Safari, and Mac Preview.
• AcroForm Fillable Field Audit — Detects interactive AcroForm fields, counts fillable text/checkbox/choice widgets, and flags signature fields.
• Active Script Security Scan — Flags potentially risky embedded PDF actions (/JavaScript, /JS, /OpenAction, /AA, /Launch, /SubmitForm) before you open or submit an untrusted file.

■ SMART 1-CLICK ZERO-UPLOAD TOOL LAUNCHER
Based on what the local scanner detects, Formise highlights the exact zero-upload browser tool you need on formise.app:
01. Fill & Sign PDF / Word (.docx) — Type text, place checkboxes, and draw crisp vector signatures locally.
02. Compress Under 500KB / 1MB / 2MB / 6MB — Shrink PDFs to hit strict USCIS, visa, and HR portal caps with zero cloud upload.
03. Permanently Redact SSN & PII — True raster burn-in redaction that destroys underlying text layers so nobody can copy-paste under black bars.
04. Fix XFA "Please Wait..." Error — Unlock government and immigration XFA forms directly in Chrome without installing Adobe Acrobat.
05. Merge & Split PDF Pages — Combine, reorder, or extract pages locally in browser memory.
06. WhatsApp E2EE Sign Link — Place Sign-Here, Date, and Text boxes and send end-to-end encrypted signature links.

■ RIGHT-CLICK ANY .PDF LINK
Right-click any .pdf link on any webpage and choose:
"Formise: Fill, Sign, Redact or Compress (Zero-Upload)"
Opens the Formise zero-upload workspace directly—no page injection, no content scripts, no tracking parameters.

■ BUILT FOR STRICT PRIVACY & FAST REVIEW
• Minimal permissions: requests ONLY "contextMenus".
• Zero host permissions (no <all_urls>, no tabs, no webRequest, no cookies, no browsing history).
• Zero analytics, zero telemetry, zero remote JavaScript, strict Manifest V3 CSP.

■ COMPANION APP FOR iPHONE & iPAD
Need to scan paper forms with your camera or autofill forms from an offline Face ID passport & ID vault?
Formise on the App Store: https://apps.apple.com/app/id6824193272
```

---

## 3. Chrome Web Store Privacy Practices Tab

### Single Purpose Description
```text
Inspect local PDF files strictly in browser memory (checking %PDF headers, portal file-size limits, Dynamic XFA locks, AcroForm fields, and active scripts) and provide quick 1-click navigation and a .pdf link context menu to Formise's zero-upload browser PDF tools.
```

### Permission Justifications
- **`contextMenus`** *(only requested permission)*:
  ```text
  Used solely to register a single right-click menu item on links ending in .pdf ("Formise: Fill, Sign, Redact or Compress (Zero-Upload)") that opens https://formise.app/tools/fill-and-sign-pdf in a new tab. No page content is read or modified, and no URLs or user data are transmitted.
  ```
- **Remote Code:** `No, I am not using remote code.` (All JavaScript, CSS, SVG, icons, and WOFF2 fonts are bundled inside the extension package under strict MV3 CSP `script-src 'self'`.)

### Data Usage Disclosures
- **Does this extension collect or transmit any user data?** **No — Zero data collected.**
- Leave all user-data checkboxes **UNCHECKED** (Personally identifiable info, Health, Financial, Authentication, Personal communications, Location, Web history, User activity, Website content).
- Check the three required Chrome Web Store Data Usage certifications:
  1. I do not sell or transfer user data to third parties, outside of the approved use cases.
  2. I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
  3. I do not use or transfer user data to determine creditworthiness or for lending purposes.

---

## 4. Visual Assets Checklist

| Asset | Path | Exact Dimensions |
|---|---|---|
| Extension Icon (128×128) | `extension/icons/icon-128.png` | `128 × 128` PNG |
| Screenshot 1 — Hero & Popup | `store-assets/screenshot-1-popup.png` | `1280 × 800` PNG |
| Screenshot 2 — Live XFA / Limit / Script Scan | `store-assets/screenshot-2-xfa-scan.png` | `1280 × 800` PNG |
| Screenshot 3 — Right-Click Menu & 6 Tools | `store-assets/screenshot-3-tools.png` | `1280 × 800` PNG |
| Small Promo Tile (Marquee) | `store-assets/marquee-440x280.png` | `440 × 280` PNG |
