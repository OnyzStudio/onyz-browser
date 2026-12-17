(() => {
  'use strict'

  const api = window.onyz
  if (!api) return

  const $ = (id) => document.getElementById(id)

  const state = {
    isPrivate: false,
    isMaximized: false,
    isFullScreen: false,
    activeTabId: null,
    activeHost: '',
    activeHostShielded: true,
    activeBlockedHosts: [],
    tabs: [],
    settings: {
      searchEngine: 'duckduckgo',
      showBookmarksBar: false,
      restoreSession: false,
      shieldsEnabled: true,
      httpsUpgrade: true,
      sendGpcDnt: true,
      stripThirdPartyReferer: true,
      blockPopups: true,
    },
    totalBlocked: 0,
    shieldsMode: 'fallback',
    disabledHosts: [],
    speedDials: [],
    bookmarks: [],
    history: [],
    downloads: [],
    searchEngines: [
      { id: 'duckduckgo', name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q=%s' },
      { id: 'brave', name: 'Brave Search', template: 'https://search.brave.com/search?q=%s' },
      { id: 'google', name: 'Google', template: 'https://www.google.com/search?q=%s' },
      { id: 'startpage', name: 'Startpage', template: 'https://www.startpage.com/do/search?q=%s' },
    ],
    version: '1.0.0',
    chromiumVersion: '',
    versionInfo: null,
    panel: null, // null | 'shields' | 'menu'
    historyQuery: '',
    shelfDismissed: false,
    knownDownloadIds: new Set(),
    lastStageKey: '',
    lastFindText: '',
  }

  function esc(str) {
    return String(str ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;')
  }

  function activeTab() {
    return state.tabs.find((t) => t.id === state.activeTabId) || state.tabs[0] || null
  }

  function formatBytes(b) {
    if (!b || b <= 0) return '0 B'
    const units = ['B', 'KB', 'MB', 'GB']
    let i = 0
    let v = b
    while (v >= 1024 && i < units.length - 1) {
      v /= 1024
      i++
    }
    return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`
  }

  function formatSaved(count) {
    const kb = count * 42
    if (kb < 1024) return `${kb} KB`
    const mb = kb / 1024
    if (mb < 1024) return `${mb.toFixed(1)} MB`
    return `${(mb / 1024).toFixed(2)} GB`
  }

  function formatTimeSaved(count) {
    const sec = Math.round(count * 0.05)
    if (sec < 60) return `${sec}s`
    const min = Math.round(sec / 60)
    if (min < 60) return `${min}m`
    return `${(min / 60).toFixed(1)}h`
  }

  function shieldsLabel() {
    return state.shieldsMode === 'easylist+easyprivacy'
      ? 'EasyList + EasyPrivacy active'
      : 'Core tracker domain blocklist'
  }

  function syncInsets() {
    const top = Math.round($('chromeTop').getBoundingClientRect().height)
    const right = $('sidePanel').hidden ? 0 : Math.round($('sidePanel').getBoundingClientRect().width)
    const bottom = $('downloadShelf').hidden ? 0 : Math.round($('downloadShelf').getBoundingClientRect().height)
    api.setInsets({ top, right, bottom })
  }

  function openPanel(kind) {
    state.panel = state.panel === kind ? null : kind
    renderSidePanel()
    requestAnimationFrame(syncInsets)
  }

  function closePanel() {
    if (!state.panel) return
    state.panel = null
    $('sidePanel').hidden = true
    requestAnimationFrame(syncInsets)
  }

  function isBookmarked(url) {
    return Boolean(url) && state.bookmarks.some((b) => b.url === url)
  }

  function safeFavicon(url) {
    if (typeof url !== 'string' || !url) return ''
    if (/^https?:\/\//i.test(url) || /^data:image\/(png|jpeg|jpg|gif|webp|x-icon|vnd\.microsoft\.icon);/i.test(url)) {
      return url
    }
    return ''
  }

  function renderWindowControls() {
    const icon = $('winMaxIcon')
    const btn = $('winMax')
    if (state.isMaximized) {
      btn.title = 'Restore'
      btn.setAttribute('aria-label', 'Restore')
      icon.innerHTML = `<path d="M3.6 3.6V2.2h6.2v6.2H8.4M2.2 3.6h6.2v6.2H2.2Z" fill="none" stroke="currentColor" stroke-width="1.2" />`
    } else {
      btn.title = 'Maximize'
      btn.setAttribute('aria-label', 'Maximize')
      icon.innerHTML = `<rect x="2.2" y="2.2" width="7.6" height="7.6" rx="1" fill="none" stroke="currentColor" stroke-width="1.2" />`
    }
  }

  function renderTabs() {
    const el = $('tabsScroll')
    el.innerHTML = state.tabs
      .map((t) => {
        const active = t.id === state.activeTabId ? 'is-active' : ''
        const fav = safeFavicon(t.favicon)
        let icon = `<img src="./assets/onyz-logo-64.png" alt="" />`
        if (t.isLoading) {
          icon = `<span class="tab-spinner"></span>`
        } else if (fav) {
          icon = `<img src="${esc(fav)}" alt="" data-fallback-icon />`
        }
        return `
          <div class="tab-item ${active}" data-tab-id="${esc(t.id)}" role="tab" aria-selected="${active ? 'true' : 'false'}" title="${esc(t.title || t.url)}">
            <span class="tab-icon">${icon}</span>
            <span class="tab-title">${esc(t.title || 'New Tab')}</span>
            <button class="tab-close" type="button" data-close-id="${esc(t.id)}" aria-label="Close tab">×</button>
          </div>
        `
      })
      .join('')
  }

  function renderToolbar() {
    const tab = activeTab()
    const input = $('omniboxInput')
    const focused = document.activeElement === input

    if (!tab) return

    $('btnBack').disabled = !tab.canGoBack
    $('btnForward').disabled = !tab.canGoForward
    $('loadBar').hidden = !tab.isLoading

    const reloadBtn = $('btnReload')
    reloadBtn.title = tab.isLoading ? 'Stop loading (Esc)' : 'Reload (Ctrl+R)'
    $('reloadIcon').innerHTML = tab.isLoading
      ? `<path d="m4 4 8 8m0-8-8 8" stroke-linecap="round" />`
      : `<path d="M13 8a5 5 0 1 1-1.35-3.42M13 2.8v2.4h-2.4" stroke-linecap="round" stroke-linejoin="round" />`

    if (!focused) {
      input.value = tab.url === 'onyz://newtab' || tab.url === 'onyz://private' ? '' : tab.url
    }

    const lock = $('omniLock')
    lock.className = 'omni-lock'
    if (tab.url.startsWith('https://')) {
      lock.classList.add('is-secure')
      lock.title = 'Connection is encrypted (HTTPS)'
    } else if (tab.url.startsWith('onyz://')) {
      lock.classList.add('is-internal')
      lock.title = 'Onyz Browser internal page'
    } else {
      lock.title = 'Connection is not encrypted'
    }

    const canBm = /^https?:\/\//i.test(tab.url)
    const bmBtn = $('btnBookmark')
    bmBtn.hidden = !canBm
    bmBtn.classList.toggle('is-active', isBookmarked(tab.url))
    bmBtn.title = isBookmarked(tab.url) ? 'Remove bookmark (Ctrl+D)' : 'Bookmark this page (Ctrl+D)'

    const shieldsUp = Boolean(state.settings.shieldsEnabled) && (!state.activeHost || Boolean(state.activeHostShielded))
    const sBtn = $('btnShields')
    sBtn.classList.toggle('is-up', shieldsUp)
    $('shieldsBadge').textContent = String(tab.blockedCount || 0)
  }

  function renderBookmarksBar() {
    const bar = $('bookmarksBar')
    const show = Boolean(state.settings.showBookmarksBar) && state.bookmarks.length > 0
    bar.hidden = !show
    if (!show) return
    bar.innerHTML = state.bookmarks
      .slice(0, 24)
      .map(
        (b) =>
          `<button class="bm-chip" type="button" data-open-url="${esc(b.url)}" title="${esc(b.url)}"><span>${esc(b.title)}</span></button>`
      )
      .join('')
  }

  function renderSidePanel() {
    const panel = $('sidePanel')
    if (!state.panel) {
      panel.hidden = true
      return
    }
    panel.hidden = false
    const tab = activeTab()

    if (state.panel === 'shields') {
      const host = state.activeHost || ''
      const globalOn = Boolean(state.settings.shieldsEnabled)
      const effective = globalOn && (!host || Boolean(state.activeHostShielded))
      const blocked = Array.isArray(state.activeBlockedHosts) ? state.activeBlockedHosts : []

      panel.innerHTML = `
        <div class="sp-header">
          <h2>Onyz Shields</h2>
          <button class="icon-btn icon-xs" type="button" data-close-panel aria-label="Close panel">✕</button>
        </div>
        <div class="sp-card">
          <div class="sp-hero-row">
            <div>
              <div class="sp-host">${esc(host || 'Internal page')}</div>
              <div class="sp-sub">${
                !globalOn
                  ? 'Global Shields are paused'
                  : effective
                    ? 'Shields are UP for this site'
                    : 'Shields are DOWN for this site'
              }</div>
            </div>
            <input type="checkbox" class="toggle" id="spShieldToggle" ${effective ? 'checked' : ''} ${host ? '' : 'data-global="1"'} ${host && !globalOn ? 'disabled' : ''} aria-label="Toggle Shields for site" />
          </div>
          <div class="sp-stat-row">
            <span class="sp-big-num">${tab?.blockedCount || 0}</span>
            <span class="sp-sub">Trackers &amp; ads blocked on tab</span>
          </div>
          ${
            blocked.length
              ? `<div class="blocked-list">${blocked
                  .map(
                    (entry) =>
                      `<div class="blocked-row"><span class="mono">${esc(entry.host)}</span><span class="mono">${entry.count}</span></div>`
                  )
                  .join('')}</div>`
              : `<div class="sp-sub" style="margin-top:10px;">No third-party trackers blocked on this page yet.</div>`
          }
        </div>
        <div class="sp-card">
          <div class="sp-hero-row">
            <div>
              <div class="sp-host">Global Shields</div>
              <div class="sp-sub">${esc(shieldsLabel())}</div>
            </div>
            <input type="checkbox" class="toggle" id="spGlobalToggle" ${globalOn ? 'checked' : ''} aria-label="Toggle Global Shields" />
          </div>
          <div class="sp-sub" style="margin-top:12px;">All-time blocked: <strong style="color:var(--text)">${Number(state.totalBlocked || 0).toLocaleString()}</strong></div>
          <div style="margin-top:12px;">
            <button class="btn btn-ghost" style="width:100%;" type="button" data-act="nav" data-url="onyz://settings">Shields &amp; privacy settings</button>
          </div>
        </div>
      `
    } else if (state.panel === 'menu') {
      const zoomPct = tab?.zoomPercent || 100
      panel.innerHTML = `
        <div class="sp-header">
          <h2>Onyz Browser</h2>
          <button class="icon-btn icon-xs" type="button" data-close-panel aria-label="Close panel">✕</button>
        </div>
        <div class="menu-list">
          <button class="menu-item" type="button" data-act="new-tab"><span>New tab</span><kbd>Ctrl+T</kbd></button>
          <button class="menu-item" type="button" data-act="new-window"><span>New window</span><kbd>Ctrl+N</kbd></button>
          <button class="menu-item" type="button" data-act="new-private"><span>New private window</span><kbd>Ctrl+Shift+N</kbd></button>
          <button class="menu-item" type="button" data-act="reopen-tab"><span>Reopen closed tab</span><kbd>Ctrl+Shift+T</kbd></button>
          <div class="menu-sep"></div>
          <div class="zoom-row">
            <span>Zoom</span>
            <div class="zoom-ctrls">
              <button type="button" data-act="zoom-out" aria-label="Zoom out">−</button>
              <button type="button" data-act="zoom-reset" aria-label="Reset zoom">${zoomPct}%</button>
              <button type="button" data-act="zoom-in" aria-label="Zoom in">+</button>
            </div>
          </div>
          <div class="menu-sep"></div>
          <button class="menu-item" type="button" data-act="nav" data-url="onyz://bookmarks"><span>Bookmarks</span></button>
          <button class="menu-item" type="button" data-act="toggle-bmbar"><span>${state.settings.showBookmarksBar ? 'Hide' : 'Show'} bookmarks bar</span><kbd>Ctrl+Shift+B</kbd></button>
          <button class="menu-item" type="button" data-act="nav" data-url="onyz://history"><span>History</span><kbd>Ctrl+H</kbd></button>
          <button class="menu-item" type="button" data-act="nav" data-url="onyz://downloads"><span>Downloads</span><kbd>Ctrl+J</kbd></button>
          <div class="menu-sep"></div>
          <button class="menu-item" type="button" data-act="find"><span>Find in page</span><kbd>Ctrl+F</kbd></button>
          <button class="menu-item" type="button" data-act="print"><span>Print page</span><kbd>Ctrl+P</kbd></button>
          <button class="menu-item" type="button" data-act="devtools"><span>Developer Tools</span><kbd>F12</kbd></button>
          <div class="menu-sep"></div>
          <button class="menu-item" type="button" data-act="nav" data-url="onyz://settings"><span>Settings</span></button>
          <button class="menu-item" type="button" data-act="nav" data-url="onyz://version"><span>About Onyz Browser</span><kbd>v${esc(state.version)}</kbd></button>
        </div>
      `
    }
  }

  function renderDownloadShelf() {
    const shelf = $('downloadShelf')
    const recent = state.downloads.slice(0, 6)
    const show =
      !state.shelfDismissed &&
      recent.some((d) => d.state === 'progressing' || d.state === 'paused' || Date.now() - (d.startedAt || 0) < 120000)
    shelf.hidden = !show
    if (!show) return
    shelf.innerHTML =
      recent
        .map((d) => {
          const pct = d.totalBytes > 0 ? Math.min(100, Math.round((d.receivedBytes / d.totalBytes) * 100)) : 0
          const status =
            d.state === 'progressing'
              ? d.totalBytes > 0
                ? `${pct}%`
                : formatBytes(d.receivedBytes)
              : d.state === 'completed'
                ? formatBytes(d.totalBytes || d.receivedBytes)
                : d.state
          const actions =
            d.state === 'completed'
              ? `<button class="icon-btn icon-xs" type="button" data-dl-id="${esc(d.id)}" data-dl-act="open" title="Open file">↗</button>
                 <button class="icon-btn icon-xs" type="button" data-dl-id="${esc(d.id)}" data-dl-act="show" title="Show in folder" aria-label="Show in folder"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" style="width:13px;height:13px;"><path d="M2 4.2A1.2 1.2 0 0 1 3.2 3h2.9l1.2 1.4h5.5A1.2 1.2 0 0 1 14 5.6v6.2a1.2 1.2 0 0 1-1.2 1.2H3.2A1.2 1.2 0 0 1 2 11.8V4.2Z" stroke-linejoin="round"/></svg></button>`
              : d.state === 'progressing' || d.state === 'paused'
                ? `<button class="icon-btn icon-xs" type="button" data-dl-id="${esc(d.id)}" data-dl-act="cancel" title="Cancel download">✕</button>`
                : ''
          return `
            <div class="dl-pill">
              <strong title="${esc(d.filename)}">${esc(d.filename)}</strong>
              <span class="mono dl-status">${esc(status)}</span>
              ${actions}
              ${d.state === 'progressing' && d.totalBytes > 0 ? `<div class="dl-bar"><span style="width:${pct}%"></span></div>` : ''}
            </div>
          `
        })
        .join('') +
      `<button class="btn btn-ghost dl-all-btn" type="button" data-open-url="onyz://downloads">Show all</button>
       <button class="icon-btn icon-xs" type="button" id="closeShelf" title="Dismiss">✕</button>`
  }

  function updateClock() {
    const clock = document.querySelector('.ntp-clock')
    const date = document.querySelector('.ntp-date')
    if (!clock) return
    const now = new Date()
    clock.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    date.textContent = now.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })
  }

  function renderHistoryList() {
    const box = $('histList')
    if (!box) return
    const q = state.historyQuery.trim().toLowerCase()
    const items = q
      ? state.history.filter(
          (h) => String(h.title || '').toLowerCase().includes(q) || String(h.url || '').toLowerCase().includes(q)
        )
      : state.history
    if (!items.length) {
      box.innerHTML = `<div class="empty-state">${q ? 'No matching history entries.' : state.isPrivate ? 'History is disabled in private windows.' : 'No browsing history yet.'}</div>`
      return
    }
    box.innerHTML = `<div class="card-group">${items
      .map(
        (h) => `
        <div class="row-card">
          <div class="row-main row-link-inner" data-open-url="${esc(h.url)}">
            <strong>${esc(h.title || h.url)}</strong>
            <span>${esc(h.url)}</span>
          </div>
          <div class="row-right">
            <span class="mono row-time">${esc(new Date(h.visitedAt).toLocaleString())}</span>
            <button class="icon-btn icon-xs" type="button" data-del-hist="${esc(h.id)}" title="Remove entry" aria-label="Remove entry">✕</button>
          </div>
        </div>`
      )
      .join('')}</div>`
  }

  async function renderInternalStage(force = false) {
    const stage = $('internalStage')
    const tab = activeTab()
    if (!tab) return

    const isWeb = !tab.url.startsWith('onyz://') && !tab.error
    if (isWeb) {
      if (state.lastStageKey !== 'web') {
        stage.innerHTML = ''
        state.lastStageKey = 'web'
      }
      return
    }

    const dlSig = state.downloads.map((d) => `${d.id}:${d.state}:${d.receivedBytes}`).join(',')
    const key = tab.error
      ? `err:${tab.error.code}:${tab.error.url}`
      : tab.url === 'onyz://history'
        ? `hist:${state.isPrivate}`
        : `${tab.url}|${state.totalBlocked}|${state.shieldsMode}|${state.speedDials.length}|${state.bookmarks.length}|${dlSig}|${JSON.stringify(state.settings)}|${Boolean(state.versionInfo)}`

    if (!force && key === state.lastStageKey) {
      if (tab.url === 'onyz://history') renderHistoryList()
      return
    }
    state.lastStageKey = key

    if (tab.error) {
      const errUrl = String(tab.error.url || tab.url || '')
      const canTryHttp = errUrl.startsWith('https://')
      const httpUrl = canTryHttp ? 'http://' + errUrl.slice('https://'.length) : ''
      stage.innerHTML = `
        <div class="error-page">
          <div class="error-box">
            <img src="./assets/onyz-logo-64.png" width="44" height="44" alt="" style="border-radius:12px;" />
            <h2>This page can&rsquo;t be reached</h2>
            <p>${esc(errUrl)}</p>
            <p class="mono" style="font-size:11.5px;color:#fca5a5;">${esc(tab.error.description)} (${esc(tab.error.code)})</p>
            <div style="margin-top:20px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
              <button class="btn btn-primary" type="button" data-retry-url="${esc(errUrl)}">Reload</button>
              ${canTryHttp ? `<button class="btn btn-ghost" type="button" data-open-url="${esc(httpUrl)}">Try HTTP</button>` : ''}
              <button class="btn btn-ghost" type="button" data-open-url="${state.isPrivate ? 'onyz://private' : 'onyz://newtab'}">New Tab</button>
            </div>
          </div>
        </div>
      `
      return
    }

    const route = tab.url.replace('onyz://', '')

    if (route === 'newtab' || route === 'private') {
      const engineObj = state.searchEngines.find((e) => e.id === state.settings.searchEngine) || state.searchEngines[0]
      const engineName = engineObj?.name || 'DuckDuckGo'
      const blocked = Number(state.totalBlocked || 0)
      const isPriv = route === 'private' || state.isPrivate
      stage.innerHTML = `
        <div class="ntp-page">
          <div class="ntp-top">
            <div class="ntp-stats">
              <div class="ntp-stat"><strong>${blocked.toLocaleString()}</strong><span>Trackers &amp; ads blocked</span></div>
              <div class="ntp-stat"><strong>${formatSaved(blocked)}</strong><span>Est. bandwidth saved</span></div>
              <div class="ntp-stat"><strong>${formatTimeSaved(blocked)}</strong><span>Est. time saved</span></div>
            </div>
            <div class="ntp-clock-box">
              <div class="ntp-clock">--:--</div>
              <div class="ntp-date"></div>
            </div>
          </div>
          <div class="ntp-center">
            <div class="ntp-brand">
              <img src="./assets/onyz-logo-192.png" width="60" height="60" alt="Onyz" />
              <h1>${isPriv ? 'PRIVATE' : 'ONYZ'}</h1>
            </div>
            <form class="ntp-search" id="ntpSearchForm">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" style="color:var(--text-muted);flex-shrink:0;">
                <circle cx="7" cy="7" r="4.8" /><path d="m10.8 10.8 3 3" stroke-linecap="round" />
              </svg>
              <input type="text" id="ntpSearchInput" placeholder="Search with ${esc(engineName)} or enter address..." autocomplete="off" />
              <span class="ntp-engine-tag">${esc(engineName)}</span>
            </form>
            ${
              isPriv
                ? `<div class="private-note">Private browsing uses an isolated in-memory session. History, cookies, and site cache are discarded automatically when this window closes. Onyz Shields remain active.</div>`
                : `<div class="dials-grid">
                    ${state.speedDials
                      .map((d) => {
                        const glyph = d.glyph || String(d.title || 'OZ').trim().slice(0, 2).toUpperCase()
                        return `
                        <div class="dial" data-open-url="${esc(d.url)}" title="${esc(d.url)}">
                          <button class="dial-del" type="button" data-del-dial="${esc(d.id)}" title="Remove" aria-label="Remove shortcut">×</button>
                          <div class="dial-glyph">${esc(glyph)}</div>
                          <span class="dial-name">${esc(d.title)}</span>
                        </div>`
                      })
                      .join('')}
                    ${
                      state.speedDials.length < 12
                        ? `<div class="dial" id="addDialBtn" title="Add shortcut">
                            <div class="dial-glyph" style="font-size:20px;">+</div>
                            <span class="dial-name">Add</span>
                          </div>`
                        : ''
                    }
                  </div>`
            }
          </div>
          <div class="ntp-foot">
            <span class="ntp-shield-pill ${state.settings.shieldsEnabled ? 'is-on' : ''}">${
              state.settings.shieldsEnabled ? esc(shieldsLabel()) : 'Onyz Shields paused'
            }</span>
            <span class="mono">v${esc(state.version)}</span>
          </div>
        </div>
      `
      updateClock()
      return
    }

    if (route === 'settings') {
      const s = state.settings
      const opts = state.searchEngines
        .map((eng) => `<option value="${esc(eng.id)}" ${s.searchEngine === eng.id ? 'selected' : ''}>${esc(eng.name)}</option>`)
        .join('')
      stage.innerHTML = `
        <div class="subpage">
          <div class="subpage-head"><h1>Settings</h1></div>
          <div class="group-title">Search &amp; Startup</div>
          <div class="card-group">
            <div class="row-card">
              <div><strong>Default search engine</strong><span>Used in the address bar and New Tab search.</span></div>
              <select class="select-input" data-setting="searchEngine">${opts}</select>
            </div>
            <div class="row-card">
              <div><strong>Continue where you left off</strong><span>Restore open web tabs on startup.</span></div>
              <input type="checkbox" class="toggle" data-setting="restoreSession" ${s.restoreSession ? 'checked' : ''} />
            </div>
            <div class="row-card">
              <div><strong>Show bookmarks bar</strong><span>Display saved bookmarks beneath the address bar.</span></div>
              <input type="checkbox" class="toggle" data-setting="showBookmarksBar" ${s.showBookmarksBar ? 'checked' : ''} />
            </div>
          </div>

          <div class="group-title">Onyz Shields &amp; Privacy</div>
          <div class="card-group">
            <div class="row-card">
              <div><strong>Block trackers &amp; ads (Global Shields)</strong><span>${esc(shieldsLabel())}.</span></div>
              <input type="checkbox" class="toggle" data-setting="shieldsEnabled" ${s.shieldsEnabled ? 'checked' : ''} />
            </div>
            <div class="row-card">
              <div><strong>Upgrade connections to HTTPS</strong><span>Automatically switch HTTP page visits to HTTPS when supported.</span></div>
              <input type="checkbox" class="toggle" data-setting="httpsUpgrade" ${s.httpsUpgrade ? 'checked' : ''} />
            </div>
            <div class="row-card">
              <div><strong>Send DNT &amp; Global Privacy Control (Sec-GPC)</strong><span>Tell websites not to track or sell your browsing data.</span></div>
              <input type="checkbox" class="toggle" data-setting="sendGpcDnt" ${s.sendGpcDnt ? 'checked' : ''} />
            </div>
            <div class="row-card">
              <div><strong>Trim third-party Referer header</strong><span>Send only the site origin when loading cross-site resources.</span></div>
              <input type="checkbox" class="toggle" data-setting="stripThirdPartyReferer" ${s.stripThirdPartyReferer ? 'checked' : ''} />
            </div>
            <div class="row-card">
              <div><strong>Keep pop-ups inside tabs</strong><span>Open new-window requests as tabs instead of separate pop-up windows.</span></div>
              <input type="checkbox" class="toggle" data-setting="blockPopups" ${s.blockPopups ? 'checked' : ''} />
            </div>
            <div class="row-card">
              <div><strong>Clear browsing data</strong><span>Removes browsing history, cookies, local storage, and HTTP cache.</span></div>
              <button class="btn btn-danger" type="button" id="btnClearData">Clear data</button>
            </div>
          </div>
          ${
            state.disabledHosts.length
              ? `<div class="group-title">Sites With Shields Down</div>
                 <div class="card-group">${state.disabledHosts
                   .map(
                     (h) => `
                     <div class="row-card">
                       <strong class="mono">${esc(h)}</strong>
                       <button class="btn btn-ghost" type="button" data-reenable-host="${esc(h)}">Re-enable</button>
                     </div>`
                   )
                   .join('')}</div>`
              : ''
          }
        </div>
      `
      return
    }

    if (route === 'history') {
      stage.innerHTML = `
        <div class="subpage">
          <div class="subpage-head">
            <h1>History</h1>
            <div style="display:flex;gap:8px;">
              <input class="search-input" id="histSearch" placeholder="Search history..." value="${esc(state.historyQuery)}" />
              <button class="btn btn-danger" type="button" id="btnClearHist">Clear</button>
            </div>
          </div>
          <div id="histList"></div>
        </div>
      `
      renderHistoryList()
      return
    }

    if (route === 'bookmarks') {
      stage.innerHTML = `
        <div class="subpage">
          <div class="subpage-head"><h1>Bookmarks</h1></div>
          ${
            state.bookmarks.length
              ? `<div class="card-group">${state.bookmarks
                  .map(
                    (b) => `
                  <div class="row-card">
                    <div class="row-main row-link-inner" data-open-url="${esc(b.url)}">
                      <strong>${esc(b.title)}</strong>
                      <span>${esc(b.url)}</span>
                    </div>
                    <button class="btn btn-ghost" type="button" data-del-bm="${esc(b.id)}">Remove</button>
                  </div>`
                  )
                  .join('')}</div>`
              : `<div class="empty-state">Click the star icon in the address bar (or press Ctrl+D) to bookmark a site.</div>`
          }
        </div>
      `
      return
    }

    if (route === 'downloads') {
      stage.innerHTML = `
        <div class="subpage">
          <div class="subpage-head">
            <h1>Downloads</h1>
            ${state.downloads.length ? `<button class="btn btn-ghost" type="button" id="btnClearDl">Clear list</button>` : ''}
          </div>
          ${
            state.downloads.length
              ? `<div class="card-group">${state.downloads
                  .map((d) => {
                    const pct = d.totalBytes > 0 ? Math.min(100, Math.round((d.receivedBytes / d.totalBytes) * 100)) : 0
                    const meta =
                      d.state === 'progressing'
                        ? `${formatBytes(d.receivedBytes)} / ${d.totalBytes > 0 ? formatBytes(d.totalBytes) : '?'} (${pct}%)`
                        : `${d.state} · ${formatBytes(d.totalBytes || d.receivedBytes)}`
                    return `
                    <div class="row-card">
                      <div class="row-main">
                        <strong>${esc(d.filename)}</strong>
                        <span>${esc(meta)}</span>
                        ${d.url ? `<span class="mono" style="font-size:11px;opacity:0.75;">${esc(d.url)}</span>` : ''}
                      </div>
                      <div class="row-right">
                        ${
                          d.state === 'completed'
                            ? `<button class="btn btn-ghost" type="button" data-dl-id="${esc(d.id)}" data-dl-act="open">Open</button>
                               <button class="btn btn-ghost" type="button" data-dl-id="${esc(d.id)}" data-dl-act="show">Show in folder</button>`
                            : d.state === 'progressing' || d.state === 'paused'
                              ? `<button class="btn btn-danger" type="button" data-dl-id="${esc(d.id)}" data-dl-act="cancel">Cancel</button>`
                              : ''
                        }
                      </div>
                    </div>`
                  })
                  .join('')}</div>`
              : `<div class="empty-state">No downloads yet.</div>`
          }
        </div>
      `
      return
    }

    if (route === 'version') {
      if (!state.versionInfo && typeof api.getVersionInfo === 'function') {
        try {
          state.versionInfo = await api.getVersionInfo()
        } catch {
          state.versionInfo = {}
        }
      }
      const v = state.versionInfo || {}
      stage.innerHTML = `
        <div class="subpage">
          <div class="subpage-head">
            <div style="display:flex;align-items:center;gap:14px;">
              <img src="./assets/onyz-logo-192.png" width="48" height="48" alt="" style="border-radius:12px;" />
              <div>
                <h1 style="font-size:24px;">Onyz Browser</h1>
                <span style="color:var(--text-muted);font-size:12.5px;">${esc(v.edition || 'Onyz Desktop (Electron / Chromium)')}</span>
              </div>
            </div>
          </div>
          <div class="card-group">
            <div class="row-card"><strong>Version</strong><span class="mono">${esc(v.version || state.version)}</span></div>
            <div class="row-card"><strong>Chromium Engine</strong><span class="mono">${esc(v.chromium || state.chromiumVersion || '—')}</span></div>
            <div class="row-card"><strong>Electron Shell</strong><span class="mono">${esc(v.electron || '—')}</span></div>
            <div class="row-card"><strong>V8 JavaScript</strong><span class="mono">${esc(v.v8 || '—')}</span></div>
            <div class="row-card"><strong>Node.js</strong><span class="mono">${esc(v.node || '—')}</span></div>
            <div class="row-card"><strong>Operating System</strong><span class="mono">${esc(v.os || '—')}</span></div>
            <div class="row-card"><strong>Onyz Shields Engine</strong><span class="mono">${
              state.shieldsMode === 'easylist+easyprivacy'
                ? 'EasyList + EasyPrivacy (@ghostery/adblocker)'
                : 'Core tracker domain blocklist'
            }</span></div>
            ${v.exePath ? `<div class="row-card"><strong>Executable Path</strong><span class="mono">${esc(v.exePath)}</span></div>` : ''}
            ${v.userData ? `<div class="row-card"><strong>Profile Path</strong><span class="mono">${esc(v.userData)}</span></div>` : ''}
            <div class="row-card"><strong>License &amp; Source</strong><span>MPL-2.0 · github.com/OnyzStudio/onyz-browser</span></div>
          </div>
          <p style="color:var(--text-muted);font-size:12px;line-height:1.6;">
            Onyz Desktop Edition runs on Chromium via Electron with built-in Onyz Shields (EasyList/EasyPrivacy). Chrome Web Store extensions are not supported in the Desktop Edition; the full upstream <code>brave-core</code> C++ fork source kit is included in the same GitHub repository for workstation builds.
          </p>
        </div>
      `
    }
  }

  function applyState(next) {
    if (!next) return
    if (Array.isArray(next.downloads)) {
      for (const d of next.downloads) {
        if (!state.knownDownloadIds.has(d.id)) {
          state.knownDownloadIds.add(d.id)
          state.shelfDismissed = false
        }
      }
    }
    Object.assign(state, next)
    if (state.versionInfo && next.shieldsMode) {
      state.versionInfo.shieldsEngine = next.shieldsMode
    }
  }

  function renderAll(forceStage = false) {
    document.body.classList.toggle('is-private', Boolean(state.isPrivate))
    document.body.classList.toggle('is-maximized', Boolean(state.isMaximized))
    document.body.classList.toggle('is-fullscreen', Boolean(state.isFullScreen))
    $('privatePill').hidden = !state.isPrivate

    renderWindowControls()
    renderTabs()
    renderToolbar()
    renderBookmarksBar()
    renderSidePanel()
    renderDownloadShelf()
    renderInternalStage(forceStage)
    requestAnimationFrame(syncInsets)
  }

  function toggleFind(force) {
    const bar = $('findBar')
    const show = typeof force === 'boolean' ? force : bar.hidden
    bar.hidden = !show
    if (show) {
      $('findInput').focus()
      $('findInput').select()
    } else {
      state.lastFindText = ''
      api.stopFind()
      $('findCount').textContent = '0 / 0'
    }
    requestAnimationFrame(syncInsets)
  }

  function runFind(forward, isNext) {
    const text = $('findInput').value
    if (!text) {
      state.lastFindText = ''
      $('findCount').textContent = '0 / 0'
      api.stopFind()
      return
    }
    const findNext = Boolean(isNext) && text === state.lastFindText
    state.lastFindText = text
    api.findInPage(text, forward, findNext)
  }

  // Fallback for broken remote favicons without inline onerror attribute
  $('tabsScroll').addEventListener(
    'error',
    (e) => {
      if (e.target && e.target.matches('img[data-fallback-icon]')) {
        e.target.removeAttribute('data-fallback-icon')
        e.target.src = './assets/onyz-logo-64.png'
      }
    },
    true
  )

  // Static listeners
  $('newTabBtn').addEventListener('click', () => api.newTab())
  $('btnBack').addEventListener('click', () => api.goBack())
  $('btnForward').addEventListener('click', () => api.goForward())
  $('btnReload').addEventListener('click', (e) => {
    const tab = activeTab()
    if (tab?.isLoading) api.stop()
    else api.reload(Boolean(e.shiftKey))
  })
  $('btnHome').addEventListener('click', () => api.navigate(state.isPrivate ? 'onyz://private' : 'onyz://newtab'))
  $('btnBookmark').addEventListener('click', () => {
    const tab = activeTab()
    if (tab) api.toggleBookmark(tab.url, tab.title)
  })
  $('btnShields').addEventListener('click', () => openPanel('shields'))
  $('btnDownloads').addEventListener('click', () => api.navigate('onyz://downloads'))
  $('btnMenu').addEventListener('click', () => openPanel('menu'))

  $('winMin').addEventListener('click', () => api.minimize())
  $('winMax').addEventListener('click', () => api.maximize())
  $('winClose').addEventListener('click', () => api.close())
  $('tabbarSpacer').addEventListener('dblclick', () => api.maximize())

  $('omniboxForm').addEventListener('submit', (e) => {
    e.preventDefault()
    const val = $('omniboxInput').value.trim()
    if (val) {
      api.navigate(val)
      $('omniboxInput').blur()
    }
  })
  $('omniboxInput').addEventListener('focus', (e) => e.target.select())

  $('tabsScroll').addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-close-id]')
    if (closeBtn) {
      e.stopPropagation()
      api.closeTab(closeBtn.dataset.closeId)
      return
    }
    const tabEl = e.target.closest('[data-tab-id]')
    if (tabEl) api.activateTab(tabEl.dataset.tabId)
  })

  $('tabsScroll').addEventListener('auxclick', (e) => {
    if (e.button === 1) {
      const tabEl = e.target.closest('[data-tab-id]')
      if (tabEl) api.closeTab(tabEl.dataset.tabId)
    }
  })

  $('bookmarksBar').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-open-url]')
    if (chip) api.navigate(chip.dataset.openUrl)
  })

  $('findInput').addEventListener('input', () => runFind(true, false))
  $('findInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runFind(!e.shiftKey, true)
    if (e.key === 'Escape') toggleFind(false)
  })
  $('findNext').addEventListener('click', () => runFind(true, true))
  $('findPrev').addEventListener('click', () => runFind(false, true))
  $('findClose').addEventListener('click', () => toggleFind(false))

  $('sidePanel').addEventListener('click', (e) => {
    if (e.target.closest('[data-close-panel]')) return closePanel()
    const btn = e.target.closest('[data-act]')
    if (!btn) return
    const act = btn.dataset.act
    if (act === 'new-tab') api.newTab()
    if (act === 'new-window') api.newWindow(false)
    if (act === 'new-private') api.newWindow(true)
    if (act === 'reopen-tab') api.reopenTab()
    if (act === 'zoom-in') return api.zoom(0.5)
    if (act === 'zoom-out') return api.zoom(-0.5)
    if (act === 'zoom-reset') return api.zoom(0)
    if (act === 'nav') api.navigate(btn.dataset.url)
    if (act === 'toggle-bmbar') api.updateSettings({ showBookmarksBar: !state.settings.showBookmarksBar })
    if (act === 'find') toggleFind(true)
    if (act === 'print') api.printPage()
    if (act === 'devtools') api.toggleDevTools()
    closePanel()
  })

  $('sidePanel').addEventListener('change', (e) => {
    if (e.target.id === 'spGlobalToggle') {
      api.updateSettings({ shieldsEnabled: e.target.checked })
    } else if (e.target.id === 'spShieldToggle') {
      if (e.target.dataset.global) {
        api.updateSettings({ shieldsEnabled: e.target.checked })
      } else if (state.activeHost) {
        api.toggleSiteShields(state.activeHost)
      }
    }
  })

  $('downloadShelf').addEventListener('click', (e) => {
    if (e.target.closest('#closeShelf')) {
      state.shelfDismissed = true
      renderDownloadShelf()
      requestAnimationFrame(syncInsets)
      return
    }
    const open = e.target.closest('[data-open-url]')
    if (open) return api.navigate(open.dataset.openUrl)
    const dlBtn = e.target.closest('[data-dl-id]')
    if (dlBtn) api.downloadAction(dlBtn.dataset.dlId, dlBtn.dataset.dlAct)
  })

  $('internalStage').addEventListener('submit', (e) => {
    if (e.target.id === 'ntpSearchForm') {
      e.preventDefault()
      const val = $('ntpSearchInput').value.trim()
      if (val) api.navigate(val)
    }
  })

  $('internalStage').addEventListener('click', async (e) => {
    const delDial = e.target.closest('[data-del-dial]')
    if (delDial) {
      e.stopPropagation()
      api.removeSpeedDial(delDial.dataset.delDial)
      return
    }
    if (e.target.closest('#addDialBtn')) {
      $('dialTitle').value = ''
      $('dialUrl').value = ''
      $('dialModal').hidden = false
      $('dialTitle').focus()
      return
    }
    const retry = e.target.closest('[data-retry-url]')
    if (retry) return api.reload(false)
    const open = e.target.closest('[data-open-url]')
    if (open) return api.navigate(open.dataset.openUrl)
    const delBm = e.target.closest('[data-del-bm]')
    if (delBm) return api.removeBookmark(delBm.dataset.delBm)
    const delHist = e.target.closest('[data-del-hist]')
    if (delHist) return api.removeHistory(delHist.dataset.delHist)
    const dlBtn = e.target.closest('[data-dl-id]')
    if (dlBtn) return api.downloadAction(dlBtn.dataset.dlId, dlBtn.dataset.dlAct)
    const reenable = e.target.closest('[data-reenable-host]')
    if (reenable) return api.toggleSiteShields(reenable.dataset.reenableHost)
    if (e.target.closest('#btnClearHist')) return api.clearHistory()
    if (e.target.closest('#btnClearDl')) return api.clearDownloads()
    const clearBtn = e.target.closest('#btnClearData')
    if (clearBtn) {
      await api.clearBrowsingData({ history: true, cache: true, cookies: true })
      clearBtn.textContent = 'Cleared!'
      setTimeout(() => {
        if (clearBtn.isConnected) clearBtn.textContent = 'Clear data'
      }, 1800)
    }
  })

  $('internalStage').addEventListener('change', (e) => {
    const key = e.target.dataset.setting
    if (!key) return
    const val = e.target.type === 'checkbox' ? e.target.checked : e.target.value
    api.updateSettings({ [key]: val })
  })

  $('internalStage').addEventListener('input', (e) => {
    if (e.target.id === 'histSearch') {
      state.historyQuery = e.target.value
      renderHistoryList()
    }
  })

  $('dialCancel').addEventListener('click', () => ($('dialModal').hidden = true))
  $('dialModal').addEventListener('click', (e) => {
    if (e.target === $('dialModal')) $('dialModal').hidden = true
  })
  $('dialForm').addEventListener('submit', (e) => {
    e.preventDefault()
    api.addSpeedDial($('dialTitle').value, $('dialUrl').value)
    $('dialModal').hidden = true
  })

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('dialModal').hidden) $('dialModal').hidden = true
      else if (!$('findBar').hidden) toggleFind(false)
      else closePanel()
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
      e.preventDefault()
      api.printPage()
    }
  })

  // IPC listeners
  api.onState((next) => {
    applyState(next)
    renderAll()
  })
  api.onFocusOmnibox(() => {
    const input = $('omniboxInput')
    input.focus()
    input.select()
  })
  api.onToggleFind((open) => toggleFind(typeof open === 'boolean' ? open : undefined))
  api.onFindResult((res) => {
    $('findCount').textContent = `${res.activeMatchOrdinal || 0} / ${res.matches || 0}`
  })

  // Keep native WebContentsView bounds synced on any chrome resize
  const ro = new ResizeObserver(syncInsets)
  ro.observe($('chromeTop'))
  ro.observe($('sidePanel'))
  ro.observe($('downloadShelf'))
  window.addEventListener('resize', syncInsets)

  setInterval(updateClock, 15000)

  // Initial bootstrap
  api.getInit().then((init) => {
    if (init && Array.isArray(init.downloads)) {
      for (const d of init.downloads) state.knownDownloadIds.add(d.id)
    }
    applyState(init)
    renderAll(true)
  })
})()
