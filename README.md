# 🛡️ GitHub VirusTotal Scanner

**Two scans in one click** for any GitHub repository — instant URL reputation
plus a full background file scan via **VirusTotal**. Works with a **free**
VirusTotal API key.

[![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue)]()
[![Brave](https://img.shields.io/badge/Brave-Chromium-orange)]()
[![License](https://img.shields.io/badge/license-MIT-green)]()

---

## ✨ What it does

When you open any repository on `github.com`, a green **🛡️ Tarama (Scan)**
button appears next to the repo title. One click starts **both** scans:

### 🌐 Address reputation — instant
The repo URL (`https://github.com/owner/repo`) is checked against VirusTotal's
70+ engine reputation data. The verdict (✅ clean / ⚠️ risky, scan date,
report link) appears in the panel within seconds.

### 📦 File scan — in the background
Meanwhile the extension downloads the repository **as a ZIP**, uploads it to
VirusTotal (`POST /files`), and **70+ antivirus engines scan every file inside**.
The panel shows live progress ("downloading…" → "engines analyzing…") and the
file verdict appears as soon as it's ready — you can keep browsing meanwhile.

Already-scanned repos are not re-uploaded: VirusTotal identifies the ZIP by
its SHA-256 hash, so re-clicking the button fetches the cached result instantly.

The button and panel follow GitHub's theme automatically (light & dark).

## 💸 Do I need to pay for VirusTotal?

**No.** A free VirusTotal Community account is enough:
sign up at [virustotal.com](https://www.virustotal.com), copy your personal API
key from [your API key page](https://www.virustotal.com/gui/my-apikey), and paste
it into the extension.

**Free key limits to know about:**
- File scans: max **32 MB** (the extension warns you for bigger repos)
- 4 requests/minute — the extension stays under it automatically
- First-time file scans take 1–3 minutes while engines run

## 🔐 Is my API key safe?

Yes. The key is stored **only on your computer** in `chrome.storage.local`.
It is never hardcoded, never sent anywhere except to VirusTotal's own API
(in the request header). No analytics, no tracking, no bundled secrets.

**What gets uploaded?** Only the repository's ZIP archive, sent directly from
your browser to VirusTotal — plus the repo URL for the reputation check.

## 📥 Installation (Brave or Chrome)

1. **Get a free API key** at [virustotal.com/gui/my-apikey](https://www.virustotal.com/gui/my-apikey).
2. **Download this project** — click **Code → Download ZIP** above, then unzip it
   to a permanent folder (e.g. `C:\Tools\github-virustotal-scanner`).
   *Don't leave it in Downloads; the extension loads from its folder, so it must stay put.*
3. Open the extensions page:
   - Brave: type `brave://extensions` in the address bar
   - Chrome: type `chrome://extensions` in the address bar
4. Turn on **Developer mode** (top-right toggle).
5. Click **Load unpacked** and select the unzipped folder.
6. Pin the extension to the toolbar, click its 🛡️ icon, paste your API key, and hit **Save**.
7. Open any repo — e.g. `https://github.com/torvalds/linux` — and click **🛡️ Tarama**.

## 🖼️ How it looks

| Section | States |
|---|---|
| 🌐 Address reputation | ⏳ → ✅ clean / ⚠️ risky + date + report link |
| 📦 File scan | ⏳ downloading → uploading → analyzing → ✅/⚠️ verdict, or "queued", or 32 MB warning |

The panel updates live — no need to wait around with nothing happening.

## 🧩 Files

| File | Purpose |
|---|---|
| `manifest.json` | Extension manifest (Manifest V3, permissions) |
| `content.js` | Content script: scan button + live two-section result panel |
| `background.js` | Service worker: URL check, ZIP download, VirusTotal uploads/polls |
| `popup.html` / `popup.js` | Settings popup for saving your API key |
| `README.md` | This guide |
| `LICENSE` | MIT |

## 🛠️ How it works (for developers)

1. `content.js` detects repo pages (`github.com/{owner}/{repo}`) and injects
   the button (re-injected on SPA navigation via `MutationObserver`).
2. On click it opens a **port** (`chrome.runtime.connect`) to the service
   worker — a one-shot message wouldn't allow live updates.
3. `background.js` runs both scans concurrently and pushes progress messages
   over the port:
   - **URL:** `GET /api/v3/urls/{base64-of-url}` → (if unknown) `POST /api/v3/urls`
     → poll every 20 s.
   - **Files:** repo metadata from `api.github.com` (branch + 32 MB size check)
     → ZIP from `codeload.github.com` → SHA-256 (`crypto.subtle`)
     → `GET /api/v3/files/{sha256}` (cache hit = instant)
     → otherwise `POST /api/v3/files` → poll every 20 s (~2 min).
   - Records with empty analysis stats are treated as "not ready" so the panel
     never shows empty engine counts.
4. `content.js` renders a two-section state machine panel from these messages.

## 📋 Notes & limits

- Repos whose ZIP exceeds 32 MB: file scan is skipped with a size warning
  (URL reputation still works); drag-and-drop the ZIP on virustotal.com instead.
- Private repos can't be downloaded without your GitHub login — file scan
  works on public repos only.
- VirusTotal's file queue can take a few minutes; the panel says "queued" and
  a second click fetches the finished result without re-uploading.
- Free key limits: 4 req/min, 500 req/day — the extension paces itself.

## 📄 License

MIT — use it, modify it, ship your own version. Just keep the copyright notice.
