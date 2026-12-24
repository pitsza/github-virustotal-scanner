/**
 * background.js — Service Worker (Manifest V3)
 *
 * GÖREV: HIZLI URL REPUTASYON TARAMASI.
 *  Repo sayfasının URL'si (https://github.com/{sahip}/{repo}) VirusTotal'a
 *  gönderilir; VT'nin 70+ motorundan gelen itibar sonucu döndürülür.
 *
 *  Neden dosya taraması değil? Ücretsiz anahtarla dosya analizi VT
 *  kuyruğunda dakikalar sürüyor; URL taraması çoğu adres için anında.
 *  Dosya bazlı derin tarama için panel, kullanıcıyı VT rapor sayfasına
 *  yönlendirir (ZIP'i oraya elle sürükleyebilir).
 *
 * LİMİT (ücretsiz VT anahtarı): 4 istek/dakika → sorgular 20 sn arayla
 * atılır, 429 gibi geçici hatalarda hata fırlatmadan beklenir.
 *
 * Not: Anahtar KODDA SAKLANMAZ. chrome.storage.local'den okunur
 * ve yalnızca API isteğinin header'ında kullanılır.
 */

const VT_API_BASE = 'https://www.virustotal.com/api/v3';

// Yeni bir tarama gönderildikten sonra sonucun hazır olması için
// kaç kez ve ne aralıkla kontrol edileceği (toplam ~1 dk).
const POLL_MAX_TRIES = 3;
const POLL_INTERVAL_MS = 20000;

/** VirusTotal'ın kullandığı URL kimliği: base64(url), '=' dolgusu atılmış. */
function vtUrlId(url) {
  // btoa yalnızca ASCII kabul eder; GitHub URL'leri ASCII'dir.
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

/** Bir URL'yi VirusTotal'a taramak için gönder (POST /urls). */
async function submitScan(url, apiKey) {
  const body = new URLSearchParams({ url: url });
  const res = await fetch(VT_API_BASE + '/urls', {
    method: 'POST',
    headers: { 'x-apikey': apiKey, 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });
  if (!res.ok) throw new Error(vtError(res.status));
  const json = await res.json();
  return json.data.id;
}

/** URL raporunu çek (GET /urls/{id}). Analiz HAZIR değilse null döner.
 *
 * ÖNEMLİ: VT, URL kaydını hemen açar ama motor sonuçları ancak analiz
 * bitince dolar. İstatistikler boşsa null döndürüp beklemeye devam ederiz.
 */
async function fetchUrlReport(url, apiKey) {
  const res = await fetch(VT_API_BASE + '/urls/' + vtUrlId(url), {
    headers: { 'x-apikey': apiKey }
  });
  if (res.status === 404) return null; // URL VT'de hiç taranmamış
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
    id: json.data.id,
    stats: stats,
    lastScanDate: attrs.last_analysis_date || null, // UNIX saniye
    // Kullanıcının tarayıcıda açacağı rapor sayfası:
    reportUrl: 'https://www.virustotal.com/gui/url/' + json.data.id
  };
}

/** Analiz sonucunu bekle (20 sn arayla). */
async function pollUntilReady(url, apiKey) {
  for (let i = 0; i < POLL_MAX_TRIES; i++) {
    await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));
    try {
      const report = await fetchUrlReport(url, apiKey);
      if (report) return report;
    } catch (err) {
      // 429 (limit) gibi geçici hatalarda beklemeye devam et; hata fırlatma.
    }
  }
  return null; // süre doldu; arayüz "kuyruğa alındı" gösterir
}

/** Mesaj yönlendirici. */
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type !== 'SCAN') return; // yalnızca tarama isteklerini işle

  (async () => {
    try {
      const apiKey = await getApiKey();
      if (!apiKey) {
        sendResponse({ error: 'NO_KEY' });
        return;
      }

      // 1) Daha önce taranmış mı? Önce raporu sorgula (çoğu GitHub URL'si için anında gelir).
      let report = await fetchUrlReport(msg.url, apiKey);

      // 2) Taranmamışsa gönder ve kısa süre poll et.
      if (!report) {
        await submitScan(msg.url, apiKey);
        report = await pollUntilReady(msg.url, apiKey);
        if (!report) {
          sendResponse({
            ok: true,
            queued: true,
            reportUrl: 'https://www.virustotal.com/gui/url/' + vtUrlId(msg.url)
          });
          return;
        }
      }

      sendResponse(report);
    } catch (err) {
      sendResponse({ error: 'UNKNOWN', message: err && err.message });
    }
  })();

  return true; // sendResponse asenkron kullanıldığı için true döndürmek şart
});
