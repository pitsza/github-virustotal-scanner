/**
 * content.js — GitHub sayfasına "🛡️ Tarama" butonunu ekleyen content script.
 *
 * Davranış:
 *  - Kullanıcı bir repository sayfasındaysa (github.com/{sahip}/{repo})
 *    sayfanın başlık çubuğuna belirgin bir buton ekler.
 *  - Butona basılınca background.js'e mesaj atar ve sonucu
 *    sayfanın sağ üstünde küçük bir panelde gösterir.
 *  - Tarama GERÇEK DOSYA taramasıdır: background.js repo ZIP'ini indirip
 *    VirusTotal'a yükler, 70+ motor zip içindeki her dosyayı tarar.
 *  - GitHub bir SPA'dır: sayfa değişimlerini MutationObserver ile
 *    takip eder, buton gerekirse yeniden eklenir.
 *
 * Renkler GitHub'ın kendi CSS değişkenlerinden alınır, böylece
 * açık/koyu tema uyumludur. Değişken yoksa prefers-color-scheme
 * ile yedek renkler devreye girer.
 */

(function () {
  'use strict';

  const BUTTON_ID = 'vt-scan-button';
  const PANEL_ID = 'vt-scan-panel';

  // Bu ilk segmentler repository sayfası değildir (ör. /settings, /explore).
  const NON_REPO_PATHS = new Set([
    'features', 'security', 'enterprise', 'team', 'customer-stories',
    'readme', 'pricing', 'topics', 'trending', 'collections', 'events',
    'marketplace', 'explore', 'notifications', 'settings', 'orgs',
    'organizations', 'login', 'signup', 'join', 'session', 'dashboard',
    'pulls', 'issues', 'watching', 'new', 'import', 'codespaces',
    'search', 'sponsors', 'apps', 'account', 'site'
  ]);

  /** Geçerli URL bir repository sayfası mı? Evetse {owner, repo} döner. */
  function parseRepo() {
    const parts = location.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const [owner, repo] = parts;
    if (NON_REPO_PATHS.has(owner)) return null;
    // .github.io gibi özel sayfalar da birer repodur, aynen kabul edilir.
    return { owner, repo, url: 'https://github.com/' + owner + '/' + repo };
  }

  /** GitHub tema değişkenlerine eriş; yoksa koyu/açık temaya göre yedek. */
  function cssVar(name, fallbackDark, fallbackLight) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (v) return v;
    const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    return dark ? fallbackDark : fallbackLight;
  }

  /** Buton stilleri (bir kez eklenir). */
  function injectStyles() {
    if (document.getElementById('vt-scan-styles')) return;
    const style = document.createElement('style');
    style.id = 'vt-scan-styles';
    style.textContent = `
      #${BUTTON_ID} {
        display: inline-flex; align-items: center; gap: 6px;
        padding: 5px 14px; font-size: 13px; font-weight: 600;
        border-radius: 6px; cursor: pointer;
        color: ${cssVar('--fgColor-onEmphasis', '#ffffff', '#ffffff')};
        background-color: ${cssVar('--bgColor-emphasis', '#1f883d', '#1f883d')};
        border: 1px solid rgba(31,35,40,0.15);
        transition: background-color .15s ease;
      }
      #${BUTTON_ID}:hover { filter: brightness(1.08); }
      #${BUTTON_ID}:disabled { opacity: .6; cursor: wait; }

      #${PANEL_ID} {
        position: fixed; top: 64px; right: 16px; z-index: 9999;
        width: 340px; max-height: 80vh; overflow-y: auto;
        padding: 16px; border-radius: 8px; font-size: 13px;
        line-height: 1.5;
        color: ${cssVar('--fgColor-default', '#c9d1d9', '#1f2328')};
        background-color: ${cssVar('--bgColor-default', '#0d1117', '#ffffff')};
        border: 1px solid ${cssVar('--borderColor-default', '#30363d', '#d0d7de')};
        box-shadow: 0 8px 24px rgba(0,0,0,0.35);
      }
      #${PANEL_ID} h3 { margin: 0 0 8px; font-size: 14px; }
      #${PANEL_ID} .vt-close {
        float: right; cursor: pointer; border: none; background: none;
        font-size: 15px; color: inherit; padding: 0 4px;
      }
      #${PANEL_ID} .vt-row { margin: 4px 0; }
      #${PANEL_ID} .vt-good  { color: #3fb950; font-weight: 600; }
      #${PANEL_ID} .vt-bad   { color: #f85149; font-weight: 600; }
      #${PANEL_ID} .vt-muted { color: ${cssVar('--fgColor-muted', '#8b949e', '#656d76')}; }
      #${PANEL_ID} a { color: ${cssVar('--accentColor-fg', '#58a6ff', '#0969da')};
                       text-decoration: none; }
      #${PANEL_ID} a:hover { text-decoration: underline; }
      #${PANEL_ID} .vt-links {
        margin-top: 12px; padding-top: 10px;
        border-top: 1px solid ${cssVar('--borderColor-muted', '#21262d', '#d8dee4')};
      }
    `;
    document.head.appendChild(style);
  }

  /** Tarama butonunu repo başlık çubuğuna yerleştir. */
  function addButton() {
    const repo = parseRepo();
    if (!repo) return;

    // Zaten bu repo için eklenmişse tekrar ekleme.
    const existing = document.getElementById(BUTTON_ID);
    if (existing && existing.dataset.repo === repo.owner + '/' + repo.repo) return;
    if (existing) existing.remove(); // farklı repoya gittik, yeniden ekleyeceğiz

    injectStyles();

    const btn = document.createElement('button');
    btn.id = BUTTON_ID;
    btn.dataset.repo = repo.owner + '/' + repo.repo;
    btn.title = 'Repo dosyalarını VirusTotal ile tara';
    btn.textContent = '🛡️ Tarama';
    btn.addEventListener('click', () => runScan(repo, btn));

    // Buton için ev sahibi: GitHub'ın repo başlık çubuğu.
    // DOM sık değiştiği için birkaç seçici denenir, olmazsa başlığın yanına.
    const host =
      document.querySelector('.pagehead-actions') ||
      document.querySelector('ul[data-view-component="true"].pagehead-actions') ||
      document.querySelector('#repository-details-container') ||
      document.querySelector('.Layout-main .pagehead-actions');

    if (host && !host.contains(btn)) {
      const li = document.createElement('li');
      li.appendChild(btn);
      host.prepend(li);
    } else {
      // Yedek: sayfanın sağ üstünde sabit konumda göster.
      btn.style.position = 'fixed';
      btn.style.top = '64px';
      btn.style.right = '16px';
      btn.style.zIndex = '9998';
      document.body.appendChild(btn);
    }
  }

  /** Taramayı başlat: paneli aç, background'a mesaj at, sonucu yaz. */
  function runScan(repo, btn) {
    btn.disabled = true;
    openPanel(`<h3>⏳ Dosyalar taranıyor…</h3>
               <div class="vt-muted">${repo.url}</div>
               <div class="vt-muted">Repo ZIP olarak indirilip VirusTotal'a yükleniyor.
               İlk tarama 1–2 dakika sürebilir, sayfayı kapatmayın.</div>`);

    chrome.runtime.sendMessage(
      { type: 'SCAN', url: repo.url, owner: repo.owner, repo: repo.repo },
      (resp) => {
      btn.disabled = false;

      if (chrome.runtime.lastError) {
        openPanel(`<h3>❌ Hata</h3><div>${chrome.runtime.lastError.message}</div>`);
        return;
      }
      if (!resp) {
        openPanel(`<h3>❌ Hata</h3><div>Uzantıdan yanıt alınamadı.</div>`);
        return;
      }
      if (resp.error === 'NO_KEY') {
        openPanel(`
          <h3>🔑 API anahtarı gerekli</h3>
          <div>Uzantı ikonuna tıklayıp ücretsiz VirusTotal anahtarınızı kaydedin.</div>
          <div style="margin-top:8px">
            <a href="https://www.virustotal.com/gui/my-apikey" target="_blank" rel="noopener">
              Anahtarımı nereden alırım? →</a>
          </div>`);
        return;
      }
      if (resp.error === 'TOO_BIG') {
        openPanel(`
          <h3>📦 Repo çok büyük</h3>
          <div>Bu repo yaklaşık <b>${resp.sizeMB} MB</b>; ücretsiz VirusTotal anahtarı
          en fazla 32 MB dosya kabul ediyor.</div>
          <div class="vt-muted">Manuel tarama: repoyu ZIP indirip
          <a href="https://www.virustotal.com" target="_blank" rel="noopener">virustotal.com</a>
          ana sayfasına sürükleyin.</div>`);
        return;
      }
      if (resp.error === 'DOWNLOAD_FAILED') {
        openPanel(`
          <h3>📥 ZIP indirilemedi</h3>
          <div>Repo özel (private) olabilir veya GitHub geçici bir hata verdi.</div>`);
        return;
      }
      if (resp.error) {
        openPanel(`<h3>❌ Hata</h3><div>${resp.message || resp.error}</div>`);
        return;
      }
      if (resp.queued) {
        openPanel(`
          <h3>📨 Tarama kuyruğa alındı</h3>
          <div>VirusTotal dosyaları hâlâ işliyor. Birkaç dakika sonra
          <b>tekrar aynı butona basın</b> — sonuç hazır olduğunda gösterilecek
          (yeniden yükleme yapmaz).</div>
          <div style="margin-top:8px"><a href="${resp.reportUrl}" target="_blank" rel="noopener">VirusTotal raporunu aç →</a></div>`);
        return;
      }

      renderResult(resp);
    });
  }

  /** Başarılı tarama sonucunu panelde göster (DOSYA taraması). */
  function renderResult(resp) {
    const s = resp.stats || {};
    const harmful = (s.malicious || 0) + (s.suspicious || 0);
    const clean = (s.harmless || 0) + (s.undetected || 0);

    let date = 'Bilinmiyor';
    if (resp.lastScanDate) {
      date = new Date(resp.lastScanDate * 1000).toLocaleString('tr-TR');
    }

    let verdict;
    if (harmful > 0) {
      verdict = `<div class="vt-row vt-bad">⚠️ ${harmful} motor risk buldu</div>`;
    } else {
      verdict = `<div class="vt-row vt-good">✅ ${harmful} motor risk buldu</div>`;
    }

    openPanel(`
      <h3>🛡️ VirusTotal Dosya Taraması</h3>
      <div class="vt-row vt-muted">Taranan: repo ZIP'i (tüm dosyalar)</div>
      ${verdict}
      <div class="vt-row">Temiz bulan motorlar: <span class="vt-good">${clean}</span></div>
      <div class="vt-row">Kötü bulan motorlar: <span class="vt-bad">${harmful}</span></div>
      <div class="vt-row vt-muted">Son tarama: ${date}</div>
      <div class="vt-links">
        <div class="vt-row"><a href="${resp.reportUrl}" target="_blank" rel="noopener">VirusTotal rapor sayfası (dosya detayları) →</a></div>
        <div class="vt-row"><a href="https://github.com/${location.pathname.split('/').filter(Boolean).slice(0,2).join('/')}/network/dependencies" target="_blank" rel="noopener">Dependency grafı & uyarılar →</a></div>
        <div class="vt-row"><a href="${location.origin + location.pathname}/security/policy" target="_blank" rel="noopener">Security policy (SECURITY.md) →</a></div>
        <div class="vt-row"><a href="${location.origin + location.pathname}/security/dependabot" target="_blank" rel="noopener">Dependabot uyarıları →</a></div>
      </div>
    `);
  }

  /** Paneli aç / güncelle. */
  function openPanel(html) {
    closePanel();
    const panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.innerHTML = html + '<button class="vt-close" title="Kapat">✕</button>';
    panel.querySelector('.vt-close').addEventListener('click', closePanel);
    document.body.appendChild(panel);
  }

  function closePanel() {
    document.getElementById(PANEL_ID)?.remove();
  }

  // GitHub SPA olduğundan sayfa değişimlerini izleyip butonu tazele.
  const observer = new MutationObserver(() => addButton());
  observer.observe(document.body, { childList: true, subtree: true });
  addButton();
})();
