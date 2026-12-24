# 🛡️ GitHub VirusTotal Scanner

Scan the **actual files of any GitHub repository** with **VirusTotal in one
click** — the extension uploads the repo ZIP and hands you the live report
link instantly. **No waiting in a panel.** Works with a **free** VirusTotal
API key.

[![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue)]()
[![Brave](https://img.shields.io/badge/Brave-Chromium-orange)]()
[![License](https://img.shields.io/badge/license-MIT-green)]()

---

## ✨ What it does

When you open any repository on `github.com`, a green **🛡️ Tarama (Scan)**
button appears next to the repo title. One click:

1. **Downloads the repository as a ZIP** (all files, default branch) — takes
   a couple of seconds, panel shows live progress
2. **Uploads it to VirusTotal** (`POST /files`) — the moment it's uploaded,
   the panel shows a big green button: **▶ Taramayı VirusTotal'da izle**
3. **You watch the scan live on VirusTotal's site** — 70+ engines fill in
   one by one, the page updates itself. No waiting in a tiny panel.
4. If the repo was scanned before, you get the **finished verdict instantly**
   (VirusTotal recognizes the ZIP by its SHA-256 hash — no re-upload).

The panel also links to GitHub's own security pages: dependency graph &
alerts, Dependabot alerts, and `SECURITY.md`.

The button and panel follow GitHub's theme automatically (light & dark).

## 💸 Do I need to pay for VirusTotal?

**No.** A free VirusTotal Community account is enough:
sign up at [virustotal.com](https://www.virustotal.com), copy your personal API
key from [your API key page](https://www.virustotal.com/gui/my-apikey), and paste
it into the extension. Free keys allow 4 requests/minute and files up to
**32 MB** — the extension checks the repo size first and warns you if it's
too big (with a manual drag-and-drop suggestion).

## 🔐 Is my API key safe?

Yes. The key is stored **only on your computer** in `chrome.storage.local`.
It is never hardcoded, never sent anywhere except to VirusTotal's own API
(in the request header). No analytics, no tracking, no bundled secrets.

**What gets uploaded?** Only the repository's ZIP archive, sent directly from
your browser to VirusTotal.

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

| State | Panel shows |
|---|---|
| ⏳ Preparing | "ZIP indiriliyor…" → "VirusTotal'a yükleniyor…" (seconds) |
| 📤 Uploaded | Green **▶ Taramayı VirusTotal'da izle** button — watch it live on VT |
| ⚡ Already scanned | Instant verdict + report link (no re-upload) |
| 📦 Repo too big | Size warning + manual drag-and-drop suggestion |
| 🔑 No key | Instructions with a link to get a free key |

## 🧩 Files

| File | Purpose |
|---|---|
| `manifest.json` | Extension manifest (Manifest V3, permissions) |
| `content.js` | Content script: scan button + result panel |
| `background.js` | Service worker: ZIP download, SHA-256, VirusTotal upload |
| `popup.html` / `popup.js` | Settings popup for saving your API key |
| `README.md` | This guide |
| `LICENSE` | MIT |

## 🛠️ How it works (for developers)

1. `content.js` detects repo pages (`github.com/{owner}/{repo}`) and injects
   the button (re-injected on SPA navigation via `MutationObserver`).
2. On click it opens a **port** (`chrome.runtime.connect`) to the service
   worker so progress updates flow live.
3. `background.js`:
   - Fetches repo metadata from `api.github.com` (default branch + 32 MB size check).
   - Downloads the ZIP from `codeload.github.com`.
   - Computes the ZIP's SHA-256 (`crypto.subtle`).
   - `GET /api/v3/files/{sha256}` — if already scanned and engines finished,
     the verdict returns instantly.
   - Otherwise `POST /api/v3/files` (multipart upload) and the report URL is
     returned **immediately** — no polling, the user watches on VT's site.
4. `content.js` renders the panel as a small state machine from these messages.

## 📋 Notes & limits

- Repos whose ZIP exceeds 32 MB can't be scanned with a free key — the panel
  suggests the manual drag-and-drop route on virustotal.com.
- Private repos can't be downloaded without your GitHub login — file scan
  works on public repos only.
- A brand-new upload needs a few minutes on VirusTotal's side; that waiting
  happens on VT's page, which updates itself live.
- Free key limits: 4 req/min, 500 req/day — a scan uses only 2 requests.
- GitHub's DOM changes often; if the button disappears, a page refresh (F5)
  usually brings it back.

## 📄 License

MIT — use it, modify it, ship your own version. Just keep the copyright notice.
