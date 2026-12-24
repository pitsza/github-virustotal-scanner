# 🛡️ GitHub VirusTotal Scanner

Scan the **actual files of any GitHub repository** with **VirusTotal in one
click** — right from the repo page. Works with a **free** VirusTotal API key.

[![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue)]()
[![Brave](https://img.shields.io/badge/Brave-Chromium-orange)]()
[![License](https://img.shields.io/badge/license-MIT-green)]()

---

## ✨ What it does

When you open any repository on `github.com`, a green **🛡️ Tarama (Scan)** button
appears next to the repo title. One click:

1. **Downloads the repository as a ZIP** (all files, default branch)
2. **Uploads it to VirusTotal** via the API v3 (`POST /files`)
3. **70+ antivirus engines scan every file** inside the ZIP
4. A small panel on the page shows the result:
   - ✅ / ⚠️ How many engines flagged something vs. found it clean
   - 📅 Date of the scan
   - 🔗 Link to the full VirusTotal **file report**
   - 🔒 Quick links to GitHub's own security pages (dependency graph,
     Dependabot alerts, `SECURITY.md`)

Already-scanned repos are not re-uploaded — VirusTotal identifies the ZIP by
its SHA-256 hash, so a second click just fetches the cached result instantly.

The button and panel follow GitHub's theme automatically (light & dark).

## 💸 Do I need to pay for VirusTotal?

**No.** A free VirusTotal Community account is enough:
sign up at [virustotal.com](https://www.virustotal.com), copy your personal API
key from [your API key page](https://www.virustotal.com/gui/my-apikey), and paste
it into the extension.

**Free key limits to know about:**
- Max file size: **32 MB** (the extension warns you if the repo ZIP is bigger)
- 4 requests/minute — the extension stays under it automatically
- First-time scans take a minute or two while VirusTotal processes the files

## 🔐 Is my API key safe?

Yes. The key is stored **only on your computer** in `chrome.storage.local`.
It is never hardcoded, never sent anywhere except to VirusTotal's own API
(in the request header). The extension contains no analytics, no tracking,
and no bundled secrets.

**What gets uploaded?** Only the repository's ZIP archive, sent directly from
your browser to VirusTotal. Nothing else, nowhere else.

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
| ⏳ Scanning | "Downloading ZIP, uploading to VirusTotal…" (1–2 min on first scan) |
| ✅ Clean | Engines that found it clean (green) |
| ⚠️ Risky | Engines that flagged it (red) |
| 📨 Still processing | "Queued" note — click the button again in a few minutes (no re-upload) |
| 📦 Repo too big | Size warning + how to scan manually on virustotal.com |
| 🔑 No key | Instructions with a link to get a free key |

## 🧩 Files

| File | Purpose |
|---|---|
| `manifest.json` | Extension manifest (Manifest V3, permissions) |
| `content.js` | Content script: adds the scan button + result panel to GitHub |
| `background.js` | Service worker: downloads the ZIP and talks to the VirusTotal API |
| `popup.html` / `popup.js` | Settings popup for saving your API key |
| `README.md` | This guide |
| `LICENSE` | MIT |

## 🛠️ How it works (for developers)

1. `content.js` detects repo pages (`github.com/{owner}/{repo}`), injects the
   button, and re-injects it on SPA navigation via a `MutationObserver`.
2. On click it messages the service worker with the repo coordinates.
3. `background.js`:
   - Fetches repo metadata from `api.github.com` (default branch + size check).
   - Downloads the ZIP from `codeload.github.com`.
   - Computes the ZIP's SHA-256 (`crypto.subtle`).
   - Queries `GET /api/v3/files/{sha256}` — a cache hit returns instantly.
   - Otherwise uploads via `POST /api/v3/files` (multipart) and polls every
     20 s (staying under the free 4 req/min limit; 429s are retried, not surfaced).
4. The result (stats, scan date, report URL) is rendered by `content.js`.

Colors use GitHub's own CSS variables with `prefers-color-scheme` fallbacks,
so it stays consistent if GitHub's UI changes.

## 📋 Notes & limits

- Repos whose ZIP exceeds 32 MB can't be scanned with a free key — the panel
  tells you and suggests the manual drag-and-drop route on virustotal.com.
- Private repos can't be downloaded without your GitHub login — the extension
  only scans public repos.
- VirusTotal's file queue can take a few minutes; the panel says "queued" and
  a second click fetches the finished result without re-uploading.
- GitHub's DOM changes often; if the button disappears, a page refresh (F5)
  usually brings it back.

## 📄 License

MIT — use it, modify it, ship your own version. Just keep the copyright notice.
