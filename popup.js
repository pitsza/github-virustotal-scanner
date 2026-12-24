/**
 * popup.js — Ayar penceresinin mantığı: API anahtarı + dil seçimi.
 * Her ikisi chrome.storage.local'e kaydedilir; content script ve
 * background bu değerleri okuyarak davranır.
 */

/* ------------------------- ÇEVRİ SÖZLÜĞÜ ------------------------- */

const STR = {
  tr: {
    title: '🛡️ VirusTotal Ayarları',
    sub: 'Ücretsiz anahtarınızı virustotal.com üzerinden alın. Anahtar yalnızca bu bilgisayarda (chrome.storage.local) saklanır.',
    langLabel: 'Dil (Language)',
    langAuto: 'Otomatik (tarayıcı dili)',
    langTr: 'Türkçe',
    langEn: 'English',
    keyLabel: 'VirusTotal API anahtarı',
    keyPlaceholder: 'VirusTotal API anahtarı',
    save: 'Kaydet',
    saved: '✅ Anahtar kaydedildi. Artık GitHub\'daki "🛡️ Tarama" butonunu kullanabilirsiniz.',
    empty: '⚠️ Anahtar boş olamaz.',
    langSaved: '✅ Dil kaydedildi — GitHub sekmelerine hemen uygulanır.',
    getKey: 'Anahtarımı nereden alırım?'
  },
  en: {
    title: '🛡️ VirusTotal Settings',
    sub: 'Get your free key from virustotal.com. The key is stored only on this computer (chrome.storage.local).',
    langLabel: 'Language (Dil)',
    langAuto: 'Automatic (browser language)',
    langTr: 'Türkçe',
    langEn: 'English',
    keyLabel: 'VirusTotal API key',
    keyPlaceholder: 'VirusTotal API key',
    save: 'Save',
    saved: '✅ Key saved. You can now use the "🛡️ Scan" button on GitHub.',
    empty: '⚠️ Key cannot be empty.',
    langSaved: '✅ Language saved — applied to GitHub tabs instantly.',
    getKey: 'Where do I get a key?'
  }
};

let LANG = 'tr';

/* Tarayıcı dilinden başlangıç dili. */
function browserLang() {
  const ui = (chrome.i18n && chrome.i18n.getUILanguage
    ? chrome.i18n.getUILanguage()
    : (navigator.language || 'en')).toLowerCase();
  return ui.startsWith('tr') ? 'tr' : 'en';
}

const $ = (id) => document.getElementById(id);

/** Seçili dile göre tüm etiketleri uygula. */
function applyLang() {
  const s = STR[LANG];
  $('title').textContent = s.title;
  $('sub').textContent = s.sub;
  $('langLabel').textContent = s.langLabel;
  $('lang').options[0].textContent = s.langAuto;
  $('lang').options[1].textContent = s.langTr;
  $('lang').options[2].textContent = s.langEn;
  $('keyLabel').textContent = s.keyLabel;
  $('apiKey').placeholder = s.keyPlaceholder;
  $('save').textContent = s.save;
}

// Depodaki tercihleri yükle.
chrome.storage.local.get(['vtApiKey', 'uiLang'], (data) => {
  LANG = data.uiLang && data.uiLang !== 'auto' ? data.uiLang : browserLang();
  if (data.uiLang) $('lang').value = data.uiLang;
  if (data.vtApiKey) $('apiKey').value = data.vtApiKey;
  applyLang();
});

// Dil değişince anında uygula ve kaydet.
$('lang').addEventListener('change', () => {
  const pref = $('lang').value; // auto | tr | en
  chrome.storage.local.set({ uiLang: pref }, () => {
    LANG = pref === 'auto' ? browserLang() : pref;
    applyLang();
    $('status').textContent = STR[LANG].langSaved;
    $('status').className = 'ok';
  });
});

// Anahtarı kaydet.
$('save').addEventListener('click', () => {
  const key = $('apiKey').value.trim();

  if (!key) {
    $('status').textContent = STR[LANG].empty;
    $('status').className = 'err';
    return;
  }

  chrome.storage.local.set({ vtApiKey: key }, () => {
    $('status').textContent = STR[LANG].saved;
    $('status').className = 'ok';
  });
});
