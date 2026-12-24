# 🛡️ GitHub VirusTotal Scanner

Check any GitHub repository's URL reputation with **VirusTotal in one click** —
right from the repo page. **Instant results**, works with a **free** VirusTotal
API key.

[![Manifest V3](https://img.shields.io/badge/Manifest-V3-blue)]()
[![Brave](https://img.shields.io/badge/Brave-Chromium-orange)]()
[![License](https://img.shields.io/badge/license-MIT-green)]()

---

## ✨ What it does

When you open any repository on `github.com`, a green **🛡️ Tarama (Scan)** button
appears next to the repo title. One click sends the repo's URL to the
[VirusTotal API v3](https://docs.virustotal.com/reference/url-info) and shows the
result in a small panel on the page:

- ✅ / ⚠️ A single clear verdict: risky or clean
- 📅 Date of the last VirusTotal scan
- 🔗 Direct link to the full VirusTotal report
- 🔒 Quick links to GitHub's own security pages:
  - Dependency graph & alerts
  - Dependabot alerts
  - Security policy (`SECURITY.md`)

The button and panel follow GitHub's theme automatically (light & dark).

## ⚡ Why URL reputation (not file upload)?

This extension is built for **speed**: most GitHub URLs are already known to
VirusTotal, so the verdict usually appears **instantly**.

It answers *"is this address trusted?"* — not *"is every file in this repo
safe?"*. For a deep, file-by-file scan: open the linked VirusTotal report page
and drag-and-drop the repo's ZIP there (Code → Download ZIP). VirusTotal will
run 70+ engines over every file.

## 💸 Do I need to pay for VirusTotal?

**No.** A free VirusTotal Community account is enough:
sign up at [virustotal.com](https://www.virustotal.com), copy your personal API
key from [your API key page](https://www.virustotal.com/gui/my-apikey), and paste
it into the extension. Free keys allow 4 requests/minute — the extension stays
under that automatically.

## 🔐 Is my API key safe?

Yes. The key is stored **only on your computer** in `chrome.storage.local`.
It is never hardcoded, never sent anywhere except to VirusTotal's own API
(in the request header). The extension contains no analytics, no tracking,
and no bundled secrets. Nothing is uploaded anywhere — only the repo URL is
checked.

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
| ⏳ Scanning | "Taranıyor…" (instant for most repos) |
| ✅ Clean | "Riskli bulunmadı — adres temiz görünüyor" |
| ⚠️ Risky | How many engines flagged the address |
| 📨 First-ever scan | "Queued" note — retry in a minute |
| 🔑 No key | Instructions with a link to get a free key |

## 🧩 Files

| File | Purpose |
|---|---|
| `manifest.json` | Extension manifest (Manifest V3, permissions) |
| `content.js` | Content script: adds the scan button + result panel to GitHub |
| `background.js` | Service worker: all VirusTotal API calls (avoids CORS) |
| `popup.html` / `popup.js` | Settings popup for saving your API key |
| `README.md` | This guide |
| `LICENSE` | MIT |

## 🛠️ How it works (for developers)

1. `content.js` detects repo pages (`github.com/{owner}/{repo}`), injects the
   button, and re-injects it on SPA navigation via a `MutationObserver`.
2. On click it messages the service worker with the repo URL.
3. `background.js`:
   - Reads the key from `chrome.storage.local` (never from the page).
   - Queries `GET /api/v3/urls/{id}` where `{id}` = base64 of the URL (padding stripped).
   - If never scanned, submits `POST /api/v3/urls` and polls every 20 s
     (staying under the free 4 req/min limit; 429s are retried, not surfaced).
   - Records with empty analysis stats are treated as "not ready" so the panel
     never shows empty engine counts.
4. The result (verdict, scan date, report URL) is rendered by `content.js`.

Colors use GitHub's own CSS variables with `prefers-color-scheme` fallbacks,
so it stays consistent if GitHub's UI changes.

## 📋 Notes & limits

- URLs never scanned before must go through VirusTotal's queue — the panel
  tells you and you can retry shortly after.
- Free key limits: 4 req/min, 500 req/day.
- GitHub's DOM changes often; if the button disappears, a page refresh (F5)
  usually brings it back.

## 📄 License

MIT — use it, modify it, ship your own version. Just keep the copyright notice.
