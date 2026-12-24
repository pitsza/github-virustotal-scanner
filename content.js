/**
 * content.js — GitHub sayfasına "🛡️ Tarama" butonunu ekleyen content script.
 *
 * Davranış:
 *  - Kullanıcı bir repository sayfasındaysa (github.com/{sahip}/{repo})
 *    sayfanın başlık çubuğuna belirgin bir buton ekler.
 *  - Butona basılınca background.js'e PORT üzerinden bağlanır; repo ZIP'i
 *    indirilip VirusTotal'a yüklenir ve panel HEMEN rapor linkini gösterir.
 *  - DİL DESTEĞİ: popup'tan seçilen dil (Otomatik/Türkçe/English) tüm
 *    metinlere uygulanır. "Otomatik" tarayıcı dilini algılar. Dil değişince
 *    buton ve açık panel anında güncellenir (storage.onChanged).
 *  - GitHub bir SPA'dır: MutationObserver ile buton taze tutulur.
 */

(function () {
  'use strict';

  const BUTTON_ID = 'vt-scan-button';
  const PANEL_ID = 'vt-scan-panel';

  /* ------------------------- ÇEVRİ SÖZLÜĞÜ ------------------------- */

  const STR = {
    tr: {
      btn: '🛡️ Tarama',
      btnTitle: 'Repo dosyalarını VirusTotal ile tara',
      panelTitle: '🛡️ VirusTotal Dosya Taraması',
      status: {
        checking: 'Repo bilgileri alınıyor…',
        downloading: 'ZIP indiriliyor…',
        checking_vt: "VT'de önceden taranmış mı bakılıyor…",
        uploading: "ZIP VirusTotal'a yükleniyor…"
      },
      prepHint: 'Bu birkaç saniye sürer; sonra linke tıklayıp taramayı VirusTotal sayfasında canlı izleyebilirsin.',
      started: "📤 ZIP VirusTotal'a yüklendi — tarama başladı!",
      startedHint: 'Sonucu VT sayfasında canlı izleyebilirsin (sayfa kendini günceller, 70+ motor tek tek dolacak).',
      watch: "▶ Taramayı VirusTotal'da izle",
      cached: '✅ Bu repo daha önce taranmış — anında sonuç:',
      harmful: (n) => `⚠️ ${n} motor risk buldu`,
      clean: 'Riskli bulunmadı — dosyalar temiz görünüyor',
      lastScan: 'Son tarama:',
      openReport: '▶ VirusTotal raporunu aç',
      noKey: '🔑 Uzantı ikonuna tıklayıp ücretsiz VirusTotal anahtarınızı kaydedin.',
      getKey: 'Anahtar al →',
      tooBig: (mb) => `📦 Repo ~${mb} MB; ücretsiz VirusTotal anahtarı 32 MB üstünü kabul etmiyor.`,
      manualHint: 'Manuel tarama: repoyu ZIP indirip virustotal.com ana sayfasına sürükleyin.',
      downloadFailed: '📥 ZIP indirilemedi — repo özel (private) olabilir veya GitHub geçici bir hata verdi.',
      errBadKey: '❌ API anahtarı geçersiz veya eksik — uzantı ikonundan kontrol edin.',
      errRate: '❌ VirusTotal istek limiti aşıldı — bir dakika bekleyip tekrar deneyin.',
      errHttp: (s) => `❌ VirusTotal hatası (HTTP ${s})`,
      depLink: 'Dependency grafı & uyarılar →',
      policyLink: 'Security policy (SECURITY.md) →',
      dependabotLink: 'Dependabot uyarıları →',
      locale: 'tr-TR'
    },
    en: {
      btn: '🛡️ Scan',
      btnTitle: 'Scan repository files with VirusTotal',
      panelTitle: '🛡️ VirusTotal File Scan',
      status: {
        checking: 'Fetching repo info…',
        downloading: 'Downloading ZIP…',
        checking_vt: "Checking if VT has scanned it before…",
        uploading: "Uploading ZIP to VirusTotal…"
      },
      prepHint: 'This takes a few seconds; then click the link to watch the scan live on the VirusTotal site.',
      started: "📤 ZIP uploaded to VirusTotal — scan started!",
      startedHint: 'Watch the result live on the VT page (it refreshes itself; 70+ engines will fill in one by one).',
      watch: '▶ Watch the scan on VirusTotal',
      cached: '✅ This repo was scanned before — instant result:',
      harmful: (n) => `⚠️ ${n} engine(s) flagged risk`,
      clean: 'No risk found — files look clean',
      lastScan: 'Last scan:',
      openReport: '▶ Open the VirusTotal report',
      noKey: '🔑 Click the extension icon and save your free VirusTotal API key.',
      getKey: 'Get a key →',
      tooBig: (mb) => `📦 Repo is ~${mb} MB; the free VirusTotal key accepts up to 32 MB.`,
      manualHint: 'Manual scan: download the repo ZIP and drag it onto the virustotal.com home page.',
      downloadFailed: '📥 Could not download the ZIP — the repo may be private or GitHub returned a temporary error.',
      errBadKey: '❌ API key is invalid or missing — check it from the extension icon.',
      errRate: '❌ VirusTotal rate limit hit — wait a minute and try again.',
      errHttp: (s) => `❌ VirusTotal error (HTTP ${s})`,
      depLink: 'Dependency graph & alerts →',
      policyLink: 'Security policy (SECURITY.md) →',
      dependabotLink: 'Dependabot alerts →',
      locale: 'en-US'
    }
  };

  let LANG = 'tr'; // başlangıçta tr, storage okununca düzelir

  /** Depodaki tercihe + tarayıcı diline göre etkin dili çöz. */
  async function resolveLang() {
    const data = await chrome.storage.local.get('uiLang');
    const pref = data.uiLang || 'auto';
    if (pref === 'tr' || pref === 'en') return pref;
    const ui = (chrome.i18n && chrome.i18n.getUILanguage
      ? chrome.i18n.getUILanguage()
      : (navigator.language || 'en')).toLowerCase();
    return ui.startsWith('tr') ? 'tr' : 'en';
  }

  /** Kısayol: etkin dilin metnini döndür. */
  function t(key) { return STR[LANG][key]; }

  // Dil tercihi değişince buton ve açık paneli güncelle.
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area === 'local' && changes.uiLang) {
      LANG = await resolveLang();
      const btn = document.getElementById(BUTTON_ID);
      if (btn) { btn.textContent = t('btn'); btn.title = t('btnTitle'); }
      if (state) renderPanel();
    }
  });

  // Başlangıç dilini çöz (buton ilk çizilmeden).
  resolveLang().then(l => { LANG = l; addButton(); });

  /* ------------------------- SAYFA TESPİTİ ------------------------- */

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
    btn.title = t('btnTitle');
    btn.textContent = t('btn');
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

  /** Hata kodunu yerelleştirilmiş mesaja çevir.
   *  TOO_BIG için message alanı boyuttur (MB). */
  function errorHtml(err, message) {
    if (err === 'NO_KEY') {
      return `<div class="vt-row">${t('noKey')}
              <a href="https://www.virustotal.com/gui/my-apikey" target="_blank" rel="noopener">${t('getKey')}</a></div>`;
    }
    if (err === 'TOO_BIG') {
      return `<div class="vt-row">${t('tooBig')(message)}</div>
              <div class="vt-row vt-muted">${t('manualHint')}</div>`;
    }
    if (err === 'DOWNLOAD_FAILED') {
      return `<div class="vt-row">${t('downloadFailed')}</div>`;
    }
    if (err === 'BAD_KEY') return `<div class="vt-row vt-bad">${t('errBadKey')}</div>`;
    if (err === 'RATE_LIMIT') return `<div class="vt-row vt-bad">${t('errRate')}</div>`;
    if (typeof err === 'string' && err.startsWith('HTTP_')) {
      return `<div class="vt-row vt-bad">${t('errHttp')(err.slice(4))}</div>`;
    }
    return `<div class="vt-row vt-bad">❌ ${message || err}</div>`;
  }

  /** Panel HTML'ini mevcut duruma göre üret. */
  function renderPanel() {
    let body = '';

    if (state.status === 'pending') {
      body = `<div class="vt-row vt-muted"><span class="vt-spin">⏳</span> ${t('status').checking}</div>`;
    } else if (state.status in STR[LANG].status) {
      body = `<div class="vt-row vt-muted"><span class="vt-spin">⏳</span> ${t('status')[state.status]}</div>
              <div class="vt-row vt-muted">${t('prepHint')}</div>`;
    } else if (state.status === 'error') {
      body = errorHtml(state.error, state.message);
    } else if (state.status === 'started') {
      // ZIP yüklendi; bekleme yok. Kullanıcı VT sayfasında canlı izler.
      body = `
        <div class="vt-row vt-good">${t('started')}</div>
        <div class="vt-row vt-muted">${t('startedHint')}</div>
        <div class="vt-row" style="margin-top:8px">
          <a class="vt-big-link" href="${state.reportUrl}" target="_blank" rel="noopener">${t('watch')}</a>
        </div>`;
    } else if (state.status === 'done') {
      // Önceden taranmış: sonuç anında geldi.
      const r = state.report;
      const harmful = (r.stats.malicious || 0) + (r.stats.suspicious || 0);
      const date = r.lastScanDate
        ? new Date(r.lastScanDate * 1000).toLocaleString(STR[LANG].locale)
        : '—';
      body = `
        <div class="vt-row vt-good">${t('cached')}</div>
        <div class="vt-row">${harmful > 0
          ? `<span class="vt-bad">${t('harmful')(harmful)}</span>`
          : `<span class="vt-good">${t('clean')}</span>`}</div>
        <div class="vt-row vt-muted">${t('lastScan')} ${date}</div>
        <div class="vt-row" style="margin-top:8px">
          <a class="vt-big-link" href="${r.reportUrl}" target="_blank" rel="noopener">${t('openReport')}</a>
        </div>`;
    }

    const links = `
      <div class="vt-links">
        <div class="vt-row"><a href="https://github.com/${location.pathname.split('/').filter(Boolean).slice(0,2).join('/')}/network/dependencies" target="_blank" rel="noopener">${t('depLink')}</a></div>
        <div class="vt-row"><a href="${location.origin + location.pathname}/security/policy" target="_blank" rel="noopener">${t('policyLink')}</a></div>
        <div class="vt-row"><a href="${location.origin + location.pathname}/security/dependabot" target="_blank" rel="noopener">${t('dependabotLink')}</a></div>
      </div>`;

    openPanel(`<h3>${t('panelTitle')}</h3>${body}${links}`);
  }

  /** Paneli aç / güncelle. */
  function openPanel(html) {
    closePanel();
    const panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.innerHTML = html + '<button class="vt-close" title="✕">✕</button>';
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
  // (resolveLang callback'i de addButton çağırır; ikisi birden zararsız.)
  const observer = new MutationObserver(() => addButton());
  observer.observe(document.body, { childList: true, subtree: true });
})();
