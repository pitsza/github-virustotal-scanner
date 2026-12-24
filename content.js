/**
 * content.js — GitHub sayfasına "🛡️ Tarama" butonunu ekleyen content script.
 *
 * Davranış:
 *  - Kullanıcı bir repository sayfasındaysa (github.com/{sahip}/{repo})
 *    sayfanın başlık çubuğuna belirgin bir buton ekler.
 *  - Butona basılınca background.js'e PORT üzerinden bağlanır; repo ZIP'i
 *    indirilip VirusTotal'a yüklenir ve panel HEMEN rapor linkini gösterir.
 *    Kullanıcı beklemez — taramayı VT sayfasında canlı izler.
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
      #${PANEL_ID} .vt-close {
        float: right; cursor: pointer; border: none; background: none;
        font-size: 15px; color: inherit; padding: 0 4px;
      }
      #${PANEL_ID} .vt-row { margin: 4px 0; }
      #${PANEL_ID} .vt-good  { color: #3fb950; font-weight: 600; }
      #${PANEL_ID} .vt-bad   { color: #f85149; font-weight: 600; }
      #${PANEL_ID} .vt-muted { color: ${cssVar('--fgColor-muted', '#8b949e', '#656d76')}; }
      #${PANEL_ID} .vt-links {
        margin-top: 12px; padding-top: 10px;
        border-top: 1px solid ${cssVar('--borderColor-muted', '#21262d', '#d8dee4')};
      }
      #${PANEL_ID} a { color: ${cssVar('--accentColor-fg', '#58a6ff', '#0969da')};
                       text-decoration: none; }
      #${PANEL_ID} a:hover { text-decoration: underline; }
      #${PANEL_ID} .vt-big-link {
        display: inline-block; padding: 8px 14px; border-radius: 6px;
        font-weight: 600;
        color: ${cssVar('--fgColor-onEmphasis', '#ffffff', '#ffffff')} !important;
        background-color: ${cssVar('--bgColor-emphasis', '#1f883d', '#1f883d')};
        text-decoration: none !important;
      }
      #${PANEL_ID} .vt-big-link:hover { filter: brightness(1.08); text-decoration: none !important; }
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
    btn.title = 'Repo dosyalarını VirusTotal ile tara';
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

  let state = null;
  let port = null;

  function runScan(repo, btn) {
    btn.disabled = true;

    state = { status: 'pending' };
    renderPanel();

    // Port: background her adımı bize haber verir.
    port = chrome.runtime.connect({ name: 'vt-scan' });
    port.onMessage.addListener(onPortMessage);
    port.onDisconnect.addListener(() => { port = null; btn.disabled = false; });
    port.postMessage({ type: 'SCAN', url: repo.url, owner: repo.owner, repo: repo.repo });
  }

  function onPortMessage(msg) {
    if (msg.error) state = { status: 'error', error: msg.error, message: msg.message };
    else if (msg.report) state = { status: 'done', report: msg.report };
    else if (msg.started) state = { status: 'started', reportUrl: msg.reportUrl };
    else state = { status: msg.status };
    renderPanel();
  }

  /** Panel HTML'ini mevcut duruma göre üret. */
  function renderPanel() {
    let body = '';

    if (state.status === 'pending') {
      body = `<div class="vt-row vt-muted"><span class="vt-spin">⏳</span> Hazırlanıyor…</div>`;
    } else if (state.status in STATUS_TEXT) {
      body = `<div class="vt-row vt-muted"><span class="vt-spin">⏳</span> ${STATUS_TEXT[state.status]}</div>
              <div class="vt-row vt-muted">Bu birkaç saniye sürer, sonra linke tıklayıp
              taramayı VirusTotal sayfasında canlı izleyebilirsin.</div>`;
    } else if (state.status === 'error') {
      if (state.error === 'NO_KEY') {
        body = `<div class="vt-row">🔑 Uzantı ikonuna tıklayıp ücretsiz VirusTotal
                anahtarınızı kaydedin.
                <a href="https://www.virustotal.com/gui/my-apikey" target="_blank" rel="noopener">Anahtar al →</a></div>`;
      } else if (state.error === 'TOO_BIG') {
        body = `<div class="vt-row">📦 Repo ~<b>${state.sizeMB} MB</b>; ücretsiz VirusTotal
                anahtarı 32 MB üstünü kabul etmiyor.</div>
                <div class="vt-row vt-muted">Manuel tarama: repoyu ZIP indirip
                <a href="https://www.virustotal.com" target="_blank" rel="noopener">virustotal.com</a>
                ana sayfasına sürükleyin.</div>`;
      } else if (state.error === 'DOWNLOAD_FAILED') {
        body = `<div class="vt-row">📥 ZIP indirilemedi — repo özel (private) olabilir
                veya GitHub geçici bir hata verdi.</div>`;
      } else {
        body = `<div class="vt-row vt-bad">❌ ${state.message || state.error}</div>`;
      }
    } else if (state.status === 'started') {
      // ZIP yüklendi; bekleme yok. Kullanıcı VT sayfasında canlı izler.
      body = `
        <div class="vt-row vt-good">📤 ZIP VirusTotal'a yüklendi — tarama başladı!</div>
        <div class="vt-row vt-muted">Sonucu VT sayfasında canlı izleyebilirsin
        (sayfa kendini günceller, 70+ motor tek tek dolacak).</div>
        <div class="vt-row" style="margin-top:8px">
          <a class="vt-big-link" href="${state.reportUrl}" target="_blank" rel="noopener">
            ▶ Taramayı VirusTotal'da izle</a>
        </div>`;
    } else if (state.status === 'done') {
      // Önceden taranmış: sonuç anında geldi.
      const r = state.report;
      const harmful = (r.stats.malicious || 0) + (r.stats.suspicious || 0);
      const date = r.lastScanDate ? new Date(r.lastScanDate * 1000).toLocaleString('tr-TR') : 'Bilinmiyor';
      body = `
        <div class="vt-row vt-good">✅ Bu repo daha önce taranmış — anında sonuç:</div>
        <div class="vt-row">${harmful > 0
          ? `<span class="vt-bad">⚠️ ${harmful} motor risk buldu</span>`
          : `<span class="vt-good">Riskli bulunmadı — dosyalar temiz görünüyor</span>`}</div>
        <div class="vt-row vt-muted">Son tarama: ${date}</div>
        <div class="vt-row" style="margin-top:8px">
          <a class="vt-big-link" href="${r.reportUrl}" target="_blank" rel="noopener">
            ▶ VirusTotal raporunu aç</a>
        </div>`;
    }

    const links = `
      <div class="vt-links">
        <div class="vt-row"><a href="https://github.com/${location.pathname.split('/').filter(Boolean).slice(0,2).join('/')}/network/dependencies" target="_blank" rel="noopener">Dependency grafı & uyarılar →</a></div>
        <div class="vt-row"><a href="${location.origin + location.pathname}/security/policy" target="_blank" rel="noopener">Security policy (SECURITY.md) →</a></div>
        <div class="vt-row"><a href="${location.origin + location.pathname}/security/dependabot" target="_blank" rel="noopener">Dependabot uyarıları →</a></div>
      </div>`;

    openPanel(`<h3>🛡️ VirusTotal Dosya Taraması</h3>${body}${links}`);
  }

  const STATUS_TEXT = {
    checking:    'Repo bilgileri alınıyor…',
    downloading: 'ZIP indiriliyor…',
    checking_vt: 'VT\'de önceden taranmış mı bakılıyor…',
    uploading:   'ZIP VirusTotal\'a yükleniyor…'
  };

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
