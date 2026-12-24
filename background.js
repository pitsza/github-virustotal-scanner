/**
 * background.js — Service Worker (Manifest V3)
 *
 * Görevi: VirusTotal API v3 çağrılarını yapmak.
 * Neden burada? Content script'ler CORS kurallarına tabidir ve
 * API anahtarını doğrudan sayfada kullanmak güvenli değildir.
 * Background (service worker), host_permissions sayesinde
 * https://www.virustotal.com/* adresine serbestçe istek atabilir.
 *
 * Not: Anahtar KODDA SAKLANMAZ. chrome.storage.local'den okunur
 * ve yalnızca API isteğinin header'ında kullanılır.
 */

const VT_API_BASE = 'https://www.virustotal.com/api/v3';

// Yeni bir tarama gönderildikten sonra sonucun hazır olması için
// kaç kez ve ne aralıkla kontrol edileceği (VirusTotal kuyruğu sürebilir).
// ÖNEMLİ: Ücretsiz anahtar limiti dakikada 4 istektir. Bu yüzden
// 20 saniyede bir soruyoruz (dakikada en fazla 3 istek) ve 429 hatası
// alırsak hata fırlatmak yerine beklemeye devam ediyoruz.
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
  // Yanıt: { data: { id: "u-<base64url>" , ... } }
  const json = await res.json();
  return json.data.id; // analiz kimliği (analizler /analyses/{id} altında)
}

/** Analiz sonucunu bekle ve hazır olunca URL raporunu döndür. */
async function pollUntilReady(url, apiKey) {
  for (let i = 0; i < POLL_MAX_TRIES; i++) {
    await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));
    try {
      const report = await fetchUrlReport(url, apiKey);
      if (report) return report; // rapor hazırsa döndür
    } catch (err) {
      // 429 (limit) gibi geçici hatalarda beklemeye devam et; hata fırlatma.
      // Böylece ücretsiz anahtar limiti tarama sırasında patlamaz.
    }
  }
  return null; // süre doldu; arayüz "tarama kuyruğa alındı" gösterir
}

/** URL raporunu çek (GET /urls/{id}). Henüz taranmamışsa null döner. */
async function fetchUrlReport(url, apiKey) {
  const res = await fetch(VT_API_BASE + '/urls/' + vtUrlId(url), {
    headers: { 'x-apikey': apiKey }
  });
  if (res.status === 404) return null; // URL VT'de hiç taranmamış
  if (!res.ok) throw new Error(vtError(res.status));
  const json = await res.json();
  const attrs = json.data.attributes || {};
  return {
    ok: true,
    id: json.data.id,
    stats: attrs.last_analysis_stats || null,
    lastScanDate: attrs.last_analysis_date || null, // UNIX saniye
    // Kullanıcının tarayıcıda açacağı rapor sayfası:
    reportUrl: 'https://www.virustotal.com/gui/url/' + json.data.id
  };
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

      // 1) Daha önce taranmış mı? Önce raporu sorgula.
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
