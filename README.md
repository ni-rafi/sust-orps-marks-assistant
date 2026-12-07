# ORPS Marks Assistant

A Chrome & Microsoft Edge Manifest V3 side-panel extension for **SUST-ORPS** that validates, auto-fills, and verifies Attendance/Class Performance, Final Exam, and Course Tabulation marks directly from Excel data.

By **Md. Nazmul Islam Rafi**, Assistant Professor, Dept. of CEE, SUST.

---

## Features

- **Pre-Fill Validation Gate:** Checks numeric bounds against ORPS totals (`No. of Classes`, `Mid-Semester Total`, `Evaluation Total`, `Exam Total Mark`), detects duplicate or malformed rows, and enforces a strict 1-to-1 student roster match across Regular and Previous Student tables before filling a single cell.
- **Closed-Loop Fill → Verify → Delta Retry:**
  - Hardened GWT inline-grid fill engine with strict cell-overlap editor targeting, stray-editor cleanup, and condition-based commit polling.
  - Automatically runs a full-table live verification sweep after filling.
  - Automatically retries only failed or mismatched cells (up to 3 passes with speed backoff `Fast → Normal → Safe` and a no-progress circuit breaker), plus a manual **Retry Mismatches** button for stragglers.
  - Captures a pre-fill snapshot across all columns to alert on any unexpected edits outside targeted cells, and never overwrites intentionally skipped cells when **Overwrite existing values** is off.
- **Standalone Checker & Course Tabulation Audit:**
  - Dedicated **Check Marks** mode (automatically synced after Fill & Verify runs) with page cell highlights (green matches, red mismatches) and click-to-scroll student rows.
  - Supports **Course Tabulation** check-only mode with separate sub-tabs for Attendance/Mid/Eval and 1st/2nd/3rd Examiner columns.
- **Tab-Scoped & Course/Table-Isolated Side Panel:**
  - Opens only on the tab where you click the toolbar icon (clicking again toggles it off; navigating that tab to another website automatically closes and clears it).
  - Separates saved Excel inputs and reports both **per browser tab** and **per course/table context** (`modalType`, `courseCode`, `semester`, `subjectPart`, `examinerType`), so switching between Attendance, Final Exam Part A/B, or different courses never mixes data.

---

## Installation

### Option 1: Chrome Web Store / Microsoft Edge Add-ons *(No Developer Mode Required)*
- **Chrome / Brave:** *(Add your unlisted Chrome Web Store link here once published)* → click **Add to Chrome**.
- **Microsoft Edge:** *(Add your Edge Add-ons link here once published)* → click **Get**.

### Option 2: Load Unpacked (Developer Mode)
1. Download the latest release zip from **Releases** (or run `npm run pack` locally) and extract it to a folder.
2. Open `chrome://extensions` (or `edge://extensions`) and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted folder (the folder containing `manifest.json`).
4. Open an ORPS marks modal and click the **ORPS Marks Assistant** toolbar icon.

---

## Privacy Policy

- **100% Local Execution:** All parsing, validation, auto-filling, and verification run locally in your browser. The extension makes **zero** external network requests, uses no analytics or telemetry, and never transmits student marks or registration numbers anywhere.
- **Minimal Permissions (`activeTab`, `scripting`, `sidePanel`, `storage`):** The extension only interacts with the active tab when you click its toolbar icon—it does not inject scripts into other websites or read browsing history.
- **Session-Only Memory:** Pasted marks and check reports are kept per-tab in `chrome.storage.session` (RAM only), are never written to disk or synced, and are automatically cleared when the tab or browser closes or navigates to another website.

---

## Project Architecture

```text
├── manifest.json           # MV3 config (activeTab + scripting + sidePanel + storage)
├── background.js           # Tab-scoped sidePanel lifecycle & cross-origin auto-close
├── sidepanel.html          # Side panel markup
├── sidepanel.css           # Stylesheet entrypoint (@import src/styles/*)
├── sidepanel.js            # Side panel event wiring & initialization
├── icons/                  # Store icons (16, 48, 128 px)
├── scripts/pack.mjs        # Builds clean store-ready dist/*.zip
├── src/
│   ├── core/               # Pure unit-tested domain logic (parser, validator, checker, reconciler, modal-schemas)
│   ├── content/            # Ordered GWT DOM scraper, highlighter & fill engine scripts
│   ├── sidepanel/          # Tab-bridge, session storage, views & fill/check controllers
│   └── styles/             # Modular CSS (base, forms, results)
└── tests/                  # Node built-in test suite (node:test)
```

---

## Development & Packaging

Requires **Node.js 18+** (zero external npm dependencies):

```bash
# Run all unit tests
npm test

# Build a clean store-ready extension zip in dist/
npm run pack
```
