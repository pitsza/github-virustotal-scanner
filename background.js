/**
 * background.js — Service Worker (Manifest V3)
 *
 * GÖREV: HİBRİT TARAMA — hem hız hem derinlik:
 *
 *   1) URL İTİBARI (anında): repo adresi VirusTotal'da sorgulanır,
 *      sonuç content script'e hemen gönderilir.
 *   2) DOSYA TARAMASI (arka plan): repo ZIP indirilir → SHA-256 →
 *      VT'ye yüklenir → 70+ motor analiz eder. Her adımda content
 *      script'e canlı durum bildirimi yapılır (port üzerinden).
 *
 * Content script ile iletişim: chrome.runtime.connect port'u.
 * Tek seferlik sendMessage yerine port kullanıyoruz çünkü dosya
 * taraması dakikalar sürebilir ve panelin canlı güncellenmesi gerekir.
 *
 * LİMİTLER (ücretsiz VT anahtarı):
 *   - Dosya: 32 MB (30 MB'ta güvenli sınır)
 *   - 4 istek/dk → sorgular 20 sn arayla, 429'da hata fırlatmadan bekleriz
 *
 * Not: Anahtar KODDA SAKLANMAZ. chrome.storage.local'den okunur
 * ve yalnızca API isteğinin header'ında kullanılır.
 */

const VT_API_BASE = 'https://www.virustotal.com/api/v3';
const GITHUB_API = 'https://api.github.com/repos';
const CODELOAD = 'https://codeload.github.com';

const MAX_ZIP_BYTES = 30 * 1024 * 1024; // ücretsiz VT limiti 32 MB

// Sorgu aralıkları: dakikada ~3 istekte kalırız (limit 4/dk).
const URL_POLL_MAX = 3;
const FILE_POLL_MAX = 6; // dosya analizi uzun sürebildiği için daha çok bekleriz
const POLL_INTERVAL_MS = 20000;

/** VirusTotal'ın kullandığı URL kimliği: base64(url), '=' dolgusu atılmış. */
function vtUrlId(url) {
  return btoa(url).replace(/=+$/, '');
}

/** Şık bir hata mesajı üret (status koduna göre). */
function vtError(status) {
  if (status === 401) return 'API anahtarı geçersiz veya eksik (401).';
  if (status === 403) return 'Bu uç nokta için yetkiniz yok (403).';
  if (status === 429) return 'VirusTotal oran limiti aşıldı, biraz bekleyin (429).';
  return 'VirusTotal isteği başarısız oldu (HTTP ' + status + ').';
}

/** Anahtarı storage'dan oku. */
async function getApiKey() {
  const data = await chrome.storage.local.get('vtApiKey');
  return data.vtApiKey || null;
}

/** Bayt dizisinden SHA-256 hex özeti hesapla. */
async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)]
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Repo meta verisi: varsayılan dal ve boyut (KB). */
async function getRepoInfo(owner, repo) {
  const res = await fetch(`${GITHUB_API}/${owner}/${repo}`);
  if (!res.ok) return null;
  const json = await res.json();
  return { defaultBranch: json.default_branch || 'HEAD', sizeKB: json.size || 0 };
}

/** Repo ZIP'ini indir. Başarısızsa null döner. */
async function downloadRepoZip(owner, repo, branch) {
  const res = await fetch(`${CODELOAD}/${owner}/${repo}/zip/refs/heads/${branch}`);
  if (!res.ok) {
    if (branch !== 'HEAD') {
      const res2 = await fetch(`${CODELOAD}/${owner}/${repo}/zip/HEAD`);
      if (res2.ok) return res2.arrayBuffer();
    }
    return null;
  }
  return res.arrayBuffer();
}

/* --------------------------- URL İTİBARI --------------------------- */

/** URL raporunu çek. 404 veya analiz henüz bitmemişse null döner. */
async function fetchUrlReport(url, apiKey) {
  const res = await fetch(`${VT_API_BASE}/urls/${vtUrlId(url)}`, {
    headers: { 'x-apikey': apiKey }
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(vtError(res.status));
  const json = await res.json();
  const attrs = json.data.attributes || {};

  const stats = attrs.last_analysis_stats || null;
  const counted =
    (stats ? (stats.malicious || 0) + (stats.suspicious || 0) +
             (stats.harmless || 0) + (stats.undetected || 0) : 0);

  // Kayıt var ama motor sonuçları hâlâ boş → "hazır değil".
  if (!stats || counted === 0) return null;

  return {
    stats: stats,
    lastScanDate: attrs.last_analysis_date || null,
    reportUrl: 'https://www.virustotal.com/gui/url/' + json.data.id
  };
}

/** URL'yi taramaya gönder (POST /urls). */
async function submitScan(url, apiKey) {
  const body = new URLSearchParams({ url: url });
  const res = await fetch(`${VT_API_BASE}/urls`, {
    method: 'POST',
    headers: { 'x-apikey': apiKey, 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });
  if (!res.ok) throw new Error(vtError(res.status));
}

/** URL sonucunu bekle (20 sn arayla). */
async function pollUrl(url, apiKey) {
  for (let i = 0; i < URL_POLL_MAX; i++) {
    await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));
    try {
      const report = await fetchUrlReport(url, apiKey);
      if (report) return report;
    } catch (err) { /* 429 vb. → beklemeye devam */ }
  }
  return null;
}

/** URL itibar taramasını çalıştır ve sonucu port'tan bildir. */
async function scanUrl(port, msg, apiKey) {
  let report = await fetchUrlReport(msg.url, apiKey);
  if (!report) {
    try {
      await submitScan(msg.url, apiKey);
    } catch (err) {
      port.postMessage({ stage: 'url', error: true, message: err.message });
      return;
    }
    report = await pollUrl(msg.url, apiKey);
    if (!report) {
      port.postMessage({
        stage: 'url', queued: true,
        reportUrl: 'https://www.virustotal.com/gui/url/' + vtUrlId(msg.url)
      });
      return;
    }
  }
  port.postMessage({ stage: 'url', report: report });
}

/* --------------------------- DOSYA TARAMASI --------------------------- */

/** Dosya raporunu çek. 404 veya analiz bitmemişse null döner. */
async function fetchFileReport(sha256, apiKey) {
  const res = await fetch(`${VT_API_BASE}/files/${sha256}`, {
    headers: { 'x-apikey': apiKey }
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(vtError(res.status));
  const json = await res.json();
  const attrs = json.data.attributes || {};

  const stats = attrs.last_analysis_stats || null;
  const counted =
    (stats ? (stats.malicious || 0) + (stats.suspicious || 0) +
             (stats.harmless || 0) + (stats.undetected || 0) : 0);

  if (!stats || counted === 0) return null; // analiz hâlâ sürüyor

  return {
    stats: stats,
    lastScanDate: attrs.last_analysis_date || null,
    reportUrl: `https://www.virustotal.com/gui/file/${sha256}`
  };
}

/** ZIP'i VT'ye dosya olarak yükle (POST /files, multipart). */
async function uploadZip(buffer, fileName, apiKey) {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: 'application/zip' }), fileName);
  const res = await fetch(`${VT_API_BASE}/files`, {
    method: 'POST',
    headers: { 'x-apikey': apiKey },
    body: form
  });
  if (!res.ok) throw new Error(vtError(res.status));
}

/** Dosya sonucunu bekle (20 sn arayla, ~2 dk'ya kadar). */
async function pollFile(sha256, apiKey) {
  for (let i = 0; i < FILE_POLL_MAX; i++) {
    await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));
    try {
      const report = await fetchFileReport(sha256, apiKey);
      if (report) return report;
    } catch (err) { /* 429 vb. → beklemeye devam */ }
  }
  return null;
}

/** Dosya taramasını çalıştır; her adımı port'tan bildir. */
async function scanFiles(port, msg, apiKey) {
  port.postMessage({ stage: 'file', status: 'checking' });

  // 1) Repo bilgisi (dal + boyut).
  const info = await getRepoInfo(msg.owner, msg.repo);
  const branch = info ? info.defaultBranch : 'HEAD';
  if (info && info.sizeKB * 1024 > MAX_ZIP_BYTES) {
    port.postMessage({ stage: 'file', error: 'TOO_BIG', sizeMB: (info.sizeKB / 1024).toFixed(1) });
    return;
  }

  // 2) ZIP'i indir.
  port.postMessage({ stage: 'file', status: 'downloading' });
  const buffer = await downloadRepoZip(msg.owner, msg.repo, branch);
  if (!buffer) {
    port.postMessage({ stage: 'file', error: 'DOWNLOAD_FAILED' });
    return;
  }
  if (buffer.byteLength > MAX_ZIP_BYTES) {
    port.postMessage({ stage: 'file', error: 'TOO_BIG', sizeMB: (buffer.byteLength / 1048576).toFixed(1) });
    return;
  }

  // 3) SHA-256 hesapla ve VT'de önceden taranmış mı bak.
  const sha256 = await sha256Hex(buffer);
  port.postMessage({ stage: 'file', status: 'checking_vt' });
  let report = await fetchFileReport(sha256, apiKey);

  // 4) Taranmamışsa yükle ve analiz bitmesini bekle.
  if (!report) {
    port.postMessage({ stage: 'file', status: 'uploading' });
    try {
      await uploadZip(buffer, msg.repo + '.zip', apiKey);
    } catch (err) {
      port.postMessage({ stage: 'file', error: true, message: err.message });
      return;
    }

    port.postMessage({ stage: 'file', status: 'analyzing' });
    report = await pollFile(sha256, apiKey);
    if (!report) {
      port.postMessage({
        stage: 'file', queued: true,
        reportUrl: `https://www.virustotal.com/gui/file/${sha256}`
      });
      return;
    }
  }

  port.postMessage({ stage: 'file', report: report });
}

/* --------------------------- PORT YÖNLENDİRİCİ --------------------------- */

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'vt-scan') return;

  port.onMessage.addListener(async (msg) => {
    if (msg.type !== 'SCAN') return;

    const apiKey = await getApiKey();
    if (!apiKey) {
      port.postMessage({ stage: 'url', error: 'NO_KEY' });
      return;
    }

    // İki tarama da paralel başlar; URL sonucu ekrana önce gelir.
    // Her biri kendi hatalarını kendi bölümüne bildirir.
    scanUrl(port, msg, apiKey).catch(err => {
      port.postMessage({ stage: 'url', error: true, message: err && err.message });
    });
    scanFiles(port, msg, apiKey).catch(err => {
      port.postMessage({ stage: 'file', error: true, message: err && err.message });
    });
  });
});
