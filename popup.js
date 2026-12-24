/**
 * popup.js — Ayar penceresinin mantığı.
 * Anahtarı okur, kaydeder (chrome.storage.local) ve kullanıcıya durum bildirir.
 */

const input = document.getElementById('apiKey');
const saveBtn = document.getElementById('save');
const status = document.getElementById('status');

// Açılışta kayıtlı anahtar varsa (varsa) göster.
chrome.storage.local.get('vtApiKey', (data) => {
  if (data.vtApiKey) input.value = data.vtApiKey;
});

saveBtn.addEventListener('click', () => {
  const key = input.value.trim();

  if (!key) {
    status.textContent = '⚠️ Anahtar boş olamaz.';
    status.className = 'err';
    return;
  }

  chrome.storage.local.set({ vtApiKey: key }, () => {
    status.textContent = '✅ Anahtar kaydedildi. Artık GitHub\'daki "🛡️ Tarama" butonunu kullanabilirsiniz.';
    status.className = 'ok';
  });
});
