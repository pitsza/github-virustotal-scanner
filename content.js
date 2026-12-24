/**
 * content.js — GitHub sayfasına "🛡️ Tarama" butonunu ekleyen content script.
 *
 * Davranış:
 *  - Kullanıcı bir repository sayfasındaysa (github.com/{sahip}/{repo})
 *    sayfanın başlık çubuğuna belirgin bir buton ekler.
 *  - Butona basılınca background.js'e PORT üzerinden bağlanır ve
 *    İKİ tarama aynı anda başlar:
 *      • URL itibarı  → anında panele düşer
 *      • Dosya taraması → arka planda sürer, panel canlı güncellenir
 *  - Panel bir durum makinesidir: her güncellemede baştan çizilir.
 *  - GitHub bir SPA'dır: MutationObserver ile buton taze tutulur.
 *
 * Renkler GitHub'ın kendi CSS değişkenlerinden alınır; yoksa
 * prefers-color-scheme yedekleri devreye girer (karanlık tema uyumlu).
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
    return { owner, repo, url: 'https://github.com/' + owner + '/' + repo };
  }

  /** GitHub tema değişkenlerine eriş; yoksa koyu/açık temaya göre yedek. */
  function cssVar(name, fallbackDark, fallbackLight) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (v) return v;
    const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    return dark ? fallbackDark : fallbackLight;
  }

  /** Buton + panel stilleri (bir kez eklenir). */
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
        width: 360px; max-height: 80vh; overflow-y: auto;
        padding: 16px; border-radius: 8px; font-size: 13px;
        line-height: 1.5;
        color: ${cssVar('--fgColor-default', '#c9d1d9', '#1f2328')};
        background-color: ${cssVar('--bgColor-default', '#0d1117', '#ffffff')};
        border: 1px solid ${cssVar('--borderColor-default', '#30363d', '#d0d7de')};
        box-shadow: 0 8px 24px rgba(0,0,0,0.35);
      }
      #${PANEL_ID} h3 { margin: 0 0 8px; font-size: 14px; }
      #${PANEL_ID} h4 { margin: 10px 0 4px; font-size: 13px; }
      #${PANEL_ID} .vt-close {
        float: right; cursor: pointer; border: none; background: none;
        font-size: 15px; color: inherit; padding: 0 4px;
      }
      #${PANEL_ID} .vt-row { margin: 4px 0; }
      #${PANEL_ID} .vt-good  { color: #3fb950; font-weight: 600; }
      #${PANEL_ID} .vt-bad   { color: #f85149; font-weight: 600; }
      #${PANEL_ID} .vt-muted { color: ${cssVar('--fgColor-muted', '#8b949e', '#656d76')}; }
      #${PANEL_ID} .vt-section {
        padding: 8px 0;
        border-top: 1px solid ${cssVar('--borderColor-muted', '#21262d', '#d8dee4')};
      }
      #${PANEL_ID} a { color: ${cssVar('--accentColor-fg', '#58a6ff', '#0969da')};
                       text-decoration: none; }
      #${PANEL_ID} a:hover { text-decoration: underline; }
      #${PANEL_ID} .vt-spin { display: inline-block; animation: vts 1s linear infinite; }
      @keyframes vts { to { transform: rotate(360deg); } }
    `;
    document.head.appendChild(style);
  }

  /** Tarama butonunu repo başlık çubuğuna yerleştir. */
  function addButton() {
    const repo = parseRepo();
    if (!repo) return;

    const existing = document.getElementById(BUTTON_ID);
    if (existing && existing.dataset.repo === repo.owner + '/' + repo.repo) return;
    if (existing) existing.remove();

    injectStyles();

    const btn = document.createElement('button');
    btn.id = BUTTON_ID;
    btn.dataset.repo = repo.owner + '/' + repo.repo;
    btn.title = 'Repo adresini ve dosyalarını VirusTotal ile tara';
    btn.textContent = '🛡️ Tarama';
    btn.addEventListener('click', () => runScan(repo, btn));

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
      btn.style.position = 'fixed';
      btn.style.top = '64px';
      btn.style.right = '16px';
      btn.style.zIndex = '9998';
      document.body.appendChild(btn);
    }
  }

  /* --------------------- PANEL DURUM MAKİNESİ --------------------- */

  // Her tarama için canlı durum: url ve file bölümleri ayrı izlenir.
  let state = null;
  let port = null;

  function runScan(repo, btn) {
    btn.disabled = true;

    state = {
      url: { status: 'pending' },
      file: { status: 'pending' }
    };
    renderPanel();

    // Port: background tarama ilerledikçe bize haber verir.
    port = chrome.runtime.connect({ name: 'vt-scan' });
    port.onMessage.addListener(onPortMessage);
    port.onDisconnect.addListener(() => { port = null; btn.disabled = false; });
    port.postMessage({ type: 'SCAN', url: repo.url, owner: repo.owner, repo: repo.repo });
  }

  function onPortMessage(msg) {
    if (msg.stage === 'url') {
      if (msg.error) state.url = { status: 'error', error: msg.error, message: msg.message };
      else if (msg.queued) state.url = { status: 'queued', reportUrl: msg.reportUrl };
      else state.url = { status: 'done', report: msg.report };
    } else if (msg.stage === 'file') {
      if (msg.error) state.file = { status: 'error', error: msg.error, message: msg.message };
      else if (msg.queued) state.file = { status: 'queued', reportUrl: msg.reportUrl };
      else if (msg.report) state.file = { status: 'done', report: msg.report };
      else state.file = { status: msg.status };
    }
    renderPanel();
  }

  /** URL bölümünün HTML'i. */
  function urlSectionHtml() {
    const u = state.url;
    if (u.status === 'pending') {
      return `<h4>🌐 Adres itibarı</h4>
              <div class="vt-row vt-muted"><span class="vt-spin">⏳</span> Sorgulanıyor…</div>`;
    }
    if (u.status === 'error') {
      if (u.error === 'NO_KEY') {
        return `<h4>🌐 Adres itibarı</h4>
          <div class="vt-row">🔑 Uzantı ikonuna tıklayıp ücretsiz VirusTotal anahtarınızı kaydedin.
          <a href="https://www.virustotal.com/gui/my-apikey" target="_blank" rel="noopener">Anahtar al →</a></div>`;
      }
      return `<h4>🌐 Adres itibarı</h4><div class="vt-row vt-bad">❌ ${u.message || u.error}</div>`;
    }
    if (u.status === 'queued') {
      return `<h4>🌐 Adres itibarı</h4>
        <div class="vt-row vt-muted">Bu adres VT'de henüz taranmamış; bir dakika sonra tekrar basın.</div>
        <div class="vt-row"><a href="${u.reportUrl}" target="_blank" rel="noopener">Rapor sayfası →</a></div>`;
    }
    // done
    const r = u.report;
    const harmful = (r.stats.malicious || 0) + (r.stats.suspicious || 0);
    const date = r.lastScanDate ? new Date(r.lastScanDate * 1000).toLocaleString('tr-TR') : 'Bilinmiyor';
    const verdict = harmful > 0
      ? `<div class="vt-row vt-bad">⚠️ ${harmful} motor bu adresi riskli buldu</div>`
      : `<div class="vt-row vt-good">✅ Riskli bulunmadı — adres temiz görünüyor</div>`;
    return `<h4>🌐 Adres itibarı</h4>
      ${verdict}
      <div class="vt-row vt-muted">Son tarama: ${date}</div>
      <div class="vt-row"><a href="${r.reportUrl}" target="_blank" rel="noopener">VirusTotal raporu →</a></div>`;
  }

  /** Dosya bölümünün HTML'i. */
  function fileSectionHtml() {
    const f = state.file;
    const statusText = {
      pending:       'Sırada…',
      checking:      'Repo bilgileri alınıyor…',
      downloading:   'ZIP indiriliyor…',
      checking_vt:   'VT\'de önceden taranmış mı bakılıyor…',
      uploading:     'ZIP VirusTotal\'a yükleniyor…',
      analyzing:     '70+ motor analiz ediyor (1–3 dk)…'
    };
    if (f.status in statusText) {
      return `<h4>📦 Dosya taraması</h4>
        <div class="vt-row vt-muted"><span class="vt-spin">⏳</span> ${statusText[f.status]}</div>
        <div class="vt-row vt-muted">Bu arka planda sürer; sonucu beklemeden sayfada gezebilirsin.</div>`;
    }
    if (f.status === 'error') {
      if (f.error === 'TOO_BIG') {
        return `<h4>📦 Dosya taraması</h4>
          <div class="vt-row">📦 Repo ~<b>${f.sizeMB} MB</b>; ücretsiz anahtar 32 MB üstünü kabul etmiyor.
          ZIP'i elle <a href="https://www.virustotal.com" target="_blank" rel="noopener">virustotal.com</a>'a sürükleyebilirsin.</div>`;
      }
      if (f.error === 'DOWNLOAD_FAILED') {
        return `<h4>📦 Dosya taraması</h4>
          <div class="vt-row">📥 ZIP indirilemedi — repo özel olabilir ya da GitHub geçici hata verdi.</div>`;
      }
      return `<h4>📦 Dosya taraması</h4><div class="vt-row vt-bad">❌ ${f.message || f.error}</div>`;
    }
    if (f.status === 'queued') {
      return `<h4>📦 Dosya taraması</h4>
        <div class="vt-row vt-muted">📨 VirusTotal dosyaları hâlâ işliyor. Birkaç dakika sonra
        <b>tekrar aynı butona bas</b> — yeniden yükleme yapmadan hazır sonucu getirir.</div>
        <div class="vt-row"><a href="${f.reportUrl}" target="_blank" rel="noopener">Rapor sayfası →</a></div>`;
    }
    // done
    const r = f.report;
    const harmful = (r.stats.malicious || 0) + (r.stats.suspicious || 0);
    const date = r.lastScanDate ? new Date(r.lastScanDate * 1000).toLocaleString('tr-TR') : 'Bilinmiyor';
    const verdict = harmful > 0
      ? `<div class="vt-row vt-bad">⚠️ ${harmful} motor dosyalarda risk buldu</div>`
      : `<div class="vt-row vt-good">✅ Dosyalarda risk bulunmadı</div>`;
    return `<h4>📦 Dosya taraması</h4>
      ${verdict}
      <div class="vt-row vt-muted">Son tarama: ${date}</div>
      <div class="vt-row"><a href="${r.reportUrl}" target="_blank" rel="noopener">Dosya detay raporu →</a></div>`;
  }

  /** Paneli mevcut duruma göre baştan çiz. */
  function renderPanel() {
    const links = `
      <div class="vt-section">
        <div class="vt-row"><a href="https://github.com/${location.pathname.split('/').filter(Boolean).slice(0,2).join('/')}/network/dependencies" target="_blank" rel="noopener">Dependency grafı & uyarılar →</a></div>
        <div class="vt-row"><a href="${location.origin + location.pathname}/security/policy" target="_blank" rel="noopener">Security policy (SECURITY.md) →</a></div>
        <div class="vt-row"><a href="${location.origin + location.pathname}/security/dependabot" target="_blank" rel="noopener">Dependabot uyarıları →</a></div>
      </div>`;

    openPanel(`
      <h3>🛡️ VirusTotal Güvenlik Taraması</h3>
      <div class="vt-section">${urlSectionHtml()}</div>
      <div class="vt-section">${fileSectionHtml()}</div>
      ${links}
    `);
  }

  /** Paneli aç / güncelle. */
  function openPanel(html) {
    closePanel();
    const panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.innerHTML = html + '<button class="vt-close" title="Kapat">✕</button>';
    panel.querySelector('.vt-close').addEventListener('click', () => {
      if (port) { port.disconnect(); port = null; }
      closePanel();
    });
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
