/**
 * background.js — Service Worker (Manifest V3)
 *
 * GÖREV: DOSYA TARAMASI — beklemeden, link odaklı:
 *
 *   1) Repo ZIP indirilir (codeload.github.com)
 *   2) SHA-256 hesaplanır
 *   3) VT'de önceden taranmışsa → hazır sonuç anında gösterilir
 *   4) Taranmamışsa VT'ye YÜKLENİR ve panel HEMEN rapor linkini verir.
 *      Bekleme olmaz; kullanıcı VT sayfasında taramayı canlı izler
 *      (VT sayfası otomatik güncellenir).
 *
 * Neden polling yok? Ücretsiz anahtarla dosya analizi dakikalar sürer ve
 * kullanıcıyı boş bekletmek yerine sonucu VT'nin kendi sayfasında izlemek
 * daha hızlı ve daha keyifli. Ayrıca istek sayısı düşük kalır (2 istek).
 *
 * LİMİT (ücretsiz VT anahtarı): dosya 32 MB (30 MB'ta kesiyoruz).
 *
 * Not: Anahtar KODDA SAKLANMAZ. chrome.storage.local'den okunur
 * ve yalnızca API isteğinin header'ında kullanılır.
 */

const VT_API_BASE = 'https://www.virustotal.com/api/v3';
const GITHUB_API = 'https://api.github.com/repos';
const CODELOAD = 'https://codeload.github.com';

const MAX_ZIP_BYTES = 30 * 1024 * 1024; // ücretsiz VT limiti 32 MB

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

/** Dosya raporunu çek (GET /files/{sha256}). Analiz hazırsa sonucu döndürür.
 *
 * VT dosyayı yükledikten hemen sonra kaydı açar ama motor sonuçları
 * ancak analiz bitince dolar — istatistikler boşsa null döneriz.
 */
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

/** Ana akış: repo → ZIP → SHA-256 → (hazırsa sonuç) → (değilse yükle + link). */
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
  const report = await fetchFileReport(sha256, apiKey);
  if (report) {
    // Cache isabeti: sonuç hazır, anında göster.
    port.postMessage({ stage: 'file', report: report });
    return;
  }

  // 4) Taranmamış: yükle ve HEMEN link ver. Bekleme VT sayfasında olur.
  port.postMessage({ stage: 'file', status: 'uploading' });
  try {
    await uploadZip(buffer, msg.repo + '.zip', apiKey);
  } catch (err) {
    port.postMessage({ stage: 'file', error: true, message: err.message });
    return;
  }

  port.postMessage({
    stage: 'file',
    started: true,
    reportUrl: `https://www.virustotal.com/gui/file/${sha256}`
  });
}

/* --------------------------- PORT YÖNLENDİRİCİ --------------------------- */

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'vt-scan') return;

  port.onMessage.addListener(async (msg) => {
    if (msg.type !== 'SCAN') return;

    const apiKey = await getApiKey();
    if (!apiKey) {
      port.postMessage({ stage: 'file', error: 'NO_KEY' });
      return;
    }

    scanFiles(port, msg, apiKey).catch(err => {
      port.postMessage({ stage: 'file', error: true, message: err && err.message });
    });
  });
});
