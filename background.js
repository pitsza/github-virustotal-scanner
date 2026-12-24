/**
 * background.js — Service Worker (Manifest V3)
 *
 * GÖREV: GERÇEK DOSYA TARAMASI.
 *  Butona basılınca repodaki TÜM DOSYALAR taranır:
 *
 *   1) api.github.com'dan repo bilgisi alınır (varsayılan dal + boyut)
 *   2) Repo ZIP olarak indirilir (codeload.github.com)
 *   3) ZIP'in SHA-256 özeti hesaplanır
 *   4) VirusTotal'da daha önce taranmış mı bakılır (GET /files/{sha256})
 *   5) Taranmamışsa YÜKLENİR (POST /files) ve sonuç 20 sn aralıklarla beklenir
 *
 * LİMİTLER (ücretsiz VT anahtarı):
 *   - Dosya boyutu: 32 MB (biz 30 MB'ta güvenli sınır çekeriz)
 *   - İstek: 4/dakika → sorgular 20 sn arayla atılır, 429'da beklenir
 *
 * Not: Anahtar KODDA SAKLANMAZ. chrome.storage.local'den okunur
 * ve yalnızca API isteğinin header'ında kullanılır.
 */

const VT_API_BASE = 'https://www.virustotal.com/api/v3';
const GITHUB_API = 'https://api.github.com/repos';
const CODELOAD = 'https://codeload.github.com';

// VT ücretsiz limiti 32 MB; güvenli marj için 30 MB'ta kesiyoruz.
const MAX_ZIP_BYTES = 30 * 1024 * 1024;

// Sonuç bekleme: dakikada en fazla ~3 VT isteği olacak şekilde.
// Dosya analizi VT kuyruğunda birkaç dakika sürebildiği için toplam ~2 dk bekleriz.
const POLL_MAX_TRIES = 6;
const POLL_INTERVAL_MS = 20000;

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

/** Repo meta verisi: varsayılan dal ve boyut (KB cinsinden). */
async function getRepoInfo(owner, repo) {
  const res = await fetch(`${GITHUB_API}/${owner}/${repo}`);
  if (!res.ok) return null; // oran limiti veya özel repo → devam edilebilir
  const json = await res.json();
  return { defaultBranch: json.default_branch || 'HEAD', sizeKB: json.size || 0 };
}

/** Repo ZIP'ini indir. Başarısızsa null döner. */
async function downloadRepoZip(owner, repo, branch) {
  const url = `${CODELOAD}/${owner}/${repo}/zip/refs/heads/${branch}`;
  const res = await fetch(url);
  if (!res.ok) {
    // Dal adı tutmadıysa HEAD ile tekrar dene (varsayılan dal).
    if (branch !== 'HEAD') {
      const res2 = await fetch(`${CODELOAD}/${owner}/${repo}/zip/HEAD`);
      if (res2.ok) return res2.arrayBuffer();
    }
    return null;
  }
  return res.arrayBuffer();
}

/** Dosya raporunu çek (GET /files/{sha256}). Analiz HAZIR değilse null döner.
 *
 * ÖNEMLİ: VirusTotal, dosyayı yükledikten hemen sonra kaydı oluşturur ama
 * motor sonuçları (last_analysis_stats) ancak analiz bitince dolar.
 * Bu yüzden istatistikler boşsa/eksikse null döndürüp beklemeye devam ederiz.
 */
async function fetchFileReport(sha256, apiKey) {
  const res = await fetch(`${VT_API_BASE}/files/${sha256}`, {
    headers: { 'x-apikey': apiKey }
  });
  if (res.status === 404) return null; // henüz taranmamış
  if (!res.ok) throw new Error(vtError(res.status));
  const json = await res.json();
  const attrs = json.data.attributes || {};

  const stats = attrs.last_analysis_stats || null;
  const counted =
    (stats ? (stats.malicious || 0) + (stats.suspicious || 0) +
             (stats.harmless || 0) + (stats.undetected || 0) : 0);

  if (!stats || counted === 0) {
    // Kayıt var ama analiz henüz tamamlanmamış → "hazır değil" say.
    return null;
  }

  return {
    ok: true,
    sha256: sha256,
    fileName: attrs.meaningful_name || 'repo.zip',
    stats: stats,
    lastScanDate: attrs.last_analysis_date || null, // UNIX saniye
    // Kullanıcının tarayıcıda açacağı rapor sayfası:
    reportUrl: `https://www.virustotal.com/gui/file/${sha256}`
  };
}

/** ZIP'i VirusTotal'a dosya olarak yükle (POST /files, multipart). */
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

/** Tarama sonucunu bekle (20 sn arayla, en fazla POLL_MAX_TRIES kez). */
async function pollUntilReady(sha256, apiKey) {
  for (let i = 0; i < POLL_MAX_TRIES; i++) {
    await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));
    try {
      const report = await fetchFileReport(sha256, apiKey);
      if (report) return report;
    } catch (err) {
      // 429 (limit) gibi geçici hatalarda beklemeye devam et; hata fırlatma.
    }
  }
  return null; // süre doldu; arayüz "kuyruğa alındı" gösterir
}

/** Ana akış: repo → ZIP → SHA-256 → VT taraması → sonuç. */
async function scanRepo(msg) {
  const apiKey = await getApiKey();
  if (!apiKey) return { error: 'NO_KEY' };

  // 1) Repo bilgisi (dal + boyut). Olmazsa HEAD ile devam ederiz.
  const info = await getRepoInfo(msg.owner, msg.repo);
  const branch = info ? info.defaultBranch : 'HEAD';

  // Boyut kontrolü: ücretsiz VT anahtarı 32 MB üstünü kabul etmez.
  if (info && info.sizeKB * 1024 > MAX_ZIP_BYTES) {
    return {
      error: 'TOO_BIG',
      sizeMB: (info.sizeKB / 1024).toFixed(1)
    };
  }

  // 2) ZIP'i indir.
  const buffer = await downloadRepoZip(msg.owner, msg.repo, branch);
  if (!buffer) {
    return { error: 'DOWNLOAD_FAILED' };
  }
  if (buffer.byteLength > MAX_ZIP_BYTES) {
    return { error: 'TOO_BIG', sizeMB: (buffer.byteLength / 1048576).toFixed(1) };
  }

  // 3) SHA-256 hesapla.
  const sha256 = await sha256Hex(buffer);

  // 4) Daha önce taranmış mı?
  let report = await fetchFileReport(sha256, apiKey);

  // 5) Taranmamışsa yükle ve bekle.
  if (!report) {
    await uploadZip(buffer, msg.repo + '.zip', apiKey);
    report = await pollUntilReady(sha256, apiKey);
    if (!report) {
      return {
        ok: true,
        queued: true,
        reportUrl: `https://www.virustotal.com/gui/file/${sha256}`
      };
    }
  }

  return report;
}

/** Mesaj yönlendirici. */
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type !== 'SCAN') return; // yalnızca tarama isteklerini işle

  (async () => {
    try {
      sendResponse(await scanRepo(msg));
    } catch (err) {
      sendResponse({ error: 'UNKNOWN', message: err && err.message });
    }
  })();

  return true; // sendResponse asenkron kullanıldığı için true döndürmek şart
});
