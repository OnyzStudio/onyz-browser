'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  session,
  Menu,
  clipboard,
  shell,
  nativeTheme,
} = require('electron')

const pkg = require('./package.json')
const { Store } = require('./store')
const { ShieldsEngine } = require('./shields')
const {
  SEARCH_ENGINES,
  isInternalUrl,
  normalizeInternal,
  getInternalTitle,
  resolveInput,
  getHostname,
  isSafeExternalUrl,
} = require('./url-utils')

// Align Windows AppUserModelID and userData path with OnyzBrowserSetup.exe
if (process.platform === 'win32') {
  app.setAppUserModelId('OnyzSoftware.OnyzBrowser')
  const localAppData = process.env.LOCALAPPDATA || app.getPath('appData')
  app.setPath('userData', path.join(localAppData, 'OnyzSoftware', 'Onyz-Browser', 'User Data'))
} else {
  app.setPath('userData', path.join(app.getPath('appData'), 'OnyzBrowser'))
}

app.setName('Onyz Browser')

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
  process.exit(0)
}

let store
let shields
const windows = new Map() // BrowserWindow.id -> winState
const tabByWcId = new Map() // webContents.id -> { winState, tab }
const activeDownloads = new Map() // id -> Electron.DownloadItem
let nextTabSeq = 1
let nextWinSeq = 1

function getIconPath() {
  if (app.isPackaged) {
    const p = path.join(process.resourcesPath, 'icon.ico')
    if (fs.existsSync(p)) return p
  }
  const local = path.join(__dirname, 'resources', 'icon.ico')
  return fs.existsSync(local) ? local : undefined
}

function getCleanUserAgent(ses) {
  return ses
    .getUserAgent()
    .replace(/\sElectron\/[\d.]+/g, '')
    .replace(/\sonyz-browser-desktop\/[\d.]+/gi, '')
    .replace(/\sOnyz Browser\/[\d.]+/gi, '')
}

function configureSession(ses, isPrivate) {
  if (ses.__onyzConfigured) return
  ses.__onyzConfigured = true
  ses.setUserAgent(getCleanUserAgent(ses))

  // Real ad/tracker blocking + HTTPS upgrade
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    try {
      const settings = store.data.settings
      if (!settings.shieldsEnabled) {
        return callback({})
      }

      const ref = tabByWcId.get(details.webContentsId)
      const tab = ref ? ref.tab : null
      const pageUrl = (tab && tab.url && !isInternalUrl(tab.url) ? tab.url : details.referrer) || details.url
      const pageHost = getHostname(pageUrl)

      // Respect per-site Shields bypass
      if (pageHost && !store.isHostShielded(pageHost)) {
        return callback({})
      }

      // Main-frame HTTPS upgrade
      if (details.resourceType === 'mainFrame' && settings.httpsUpgrade && details.url.startsWith('http://')) {
        const upgraded = shields.maybeUpgradeHttps(details.url)
        if (upgraded) {
          return callback({ redirectURL: upgraded })
        }
        return callback({})
      }

      // Subresource ad & tracker blocking
      if (details.resourceType !== 'mainFrame' && shields.shouldBlock(details.url, pageUrl, details.resourceType)) {
        if (tab) {
          tab.blockedCount += 1
          const bh = getHostname(details.url)
          if (bh) {
            tab.blockedHosts.set(bh, (tab.blockedHosts.get(bh) || 0) + 1)
          }
          schedulePushState(ref.winState)
        }
        if (!isPrivate) {
          store.incrementBlocked(1)
        }
        return callback({ cancel: true })
      }
    } catch {
      // Never break page loads on filter error
    }
    return callback({})
  })

  // Privacy headers: GPC / DNT + third-party Referer trim
  ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    try {
      const headers = { ...details.requestHeaders }
      const settings = store.data.settings
      if (settings.sendGpcDnt) {
        headers['DNT'] = '1'
        headers['Sec-GPC'] = '1'
      }
      if (settings.stripThirdPartyReferer && headers['Referer']) {
        const reqHost = getHostname(details.url)
        const refHost = getHostname(headers['Referer'])
        if (reqHost && refHost && reqHost !== refHost && !reqHost.endsWith(`.${refHost}`)) {
          try {
            headers['Referer'] = `${new URL(headers['Referer']).origin}/`
          } catch {
            delete headers['Referer']
          }
        }
      }
      return callback({ requestHeaders: headers })
    } catch {
      return callback({ requestHeaders: details.requestHeaders })
    }
  })

  // Download manager hook
  ses.on('will-download', (_event, item) => {
    const id = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    activeDownloads.set(id, item)
    const entry = {
      id,
      filename: item.getFilename(),
      url: item.getURL(),
      savePath: item.getSavePath() || '',
      totalBytes: item.getTotalBytes(),
      receivedBytes: 0,
      state: 'progressing',
      startedAt: Date.now(),
    }
    if (!isPrivate) store.upsertDownload(entry)
    broadcastAll(isPrivate ? { ephemeralDownload: entry } : null)

    item.on('updated', (_e, state) => {
      entry.savePath = item.getSavePath() || entry.savePath
      entry.receivedBytes = item.getReceivedBytes()
      entry.totalBytes = item.getTotalBytes()
      entry.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing'
      if (!isPrivate) store.upsertDownload(entry)
      broadcastAll(isPrivate ? { ephemeralDownload: entry } : null)
    })

    item.once('done', (_e, state) => {
      activeDownloads.delete(id)
      entry.savePath = item.getSavePath() || entry.savePath
      entry.receivedBytes = item.getReceivedBytes()
      entry.totalBytes = item.getTotalBytes() || entry.receivedBytes
      entry.state = state // 'completed' | 'cancelled' | 'interrupted'
      if (!isPrivate) store.upsertDownload(entry)
      broadcastAll(isPrivate ? { ephemeralDownload: entry } : null)
    })
  })
}

function createWindow(options = {}) {
  const isPrivate = Boolean(options.isPrivate)
  const partition = isPrivate ? `onyz-private-${nextWinSeq++}-${Date.now()}` : 'persist:onyz-main'
  const ses = session.fromPartition(partition)
  configureSession(ses, isPrivate)

  const bounds = store.data.windowBounds || { width: 1320, height: 840, isMaximized: false }
  const win = new BrowserWindow({
    width: Math.max(820, bounds.width || 1320),
    height: Math.max(540, bounds.height || 840),
    minWidth: 720,
    minHeight: 480,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#08090e',
    title: isPrivate ? 'Onyz Browser (Private)' : 'Onyz Browser',
    icon: getIconPath(),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  if (bounds.isMaximized && !isPrivate) {
    win.maximize()
  }

  const winState = {
    id: win.id,
    win,
    ses,
    isPrivate,
    tabs: [],
    activeTabId: null,
    closedTabs: [],
    insets: { top: 82, right: 0, bottom: 0 },
    htmlFullscreen: false,
    ephemeralDownloads: [],
    pushTimer: null,
  }
  windows.set(win.id, winState)

  win.setMenuBarVisibility(false)
  win.loadFile(path.join(__dirname, 'ui', 'shell.html'))

  attachShortcuts(win.webContents, winState)

  win.once('ready-to-show', () => {
    win.show()
    layoutActiveView(winState)
  })

  const onResize = () => {
    layoutActiveView(winState)
    schedulePushState(winState)
    if (!isPrivate && !win.isDestroyed()) {
      const isMax = win.isMaximized()
      store.data.windowBounds.isMaximized = isMax
      if (!isMax) {
        const b = win.getBounds()
        store.data.windowBounds.width = b.width
        store.data.windowBounds.height = b.height
      }
      store.scheduleSave()
    }
  }
  win.on('resize', onResize)
  win.on('maximize', onResize)
  win.on('unmaximize', onResize)
  win.on('enter-full-screen', onResize)
  win.on('leave-full-screen', () => {
    winState.htmlFullscreen = false
    onResize()
  })

  win.on('close', () => {
    if (!isPrivate && store.data.settings.restoreSession) {
      store.data.lastSessionUrls = winState.tabs
        .map((t) => t.url)
        .filter((u) => isSafeExternalUrl(u))
        .slice(0, 20)
      store.saveNow()
    }
  })

  win.on('closed', () => {
    if (winState.pushTimer) clearTimeout(winState.pushTimer)
    for (const tab of winState.tabs) {
      destroyTabView(winState, tab)
    }
    windows.delete(win.id)
    if (isPrivate) {
      ses.clearStorageData().catch(() => {})
    }
  })

  // Open initial tab(s)
  const initialUrls =
    Array.isArray(options.urls) && options.urls.length > 0
      ? options.urls
      : !isPrivate && store.data.settings.restoreSession && store.data.lastSessionUrls.length > 0
        ? store.data.lastSessionUrls
        : [isPrivate ? 'onyz://private' : 'onyz://newtab']

  initialUrls.forEach((u, idx) => createTab(winState, u, idx === 0))
  return winState
}

function ensureTabView(winState, tab) {
  if (tab.view && !tab.view.webContents.isDestroyed()) return tab.view

  const view = new WebContentsView({
    webPreferences: {
      session: winState.ses,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      plugins: false,
      spellcheck: true,
      backgroundThrottling: true,
    },
  })
  view.setBackgroundColor('#08090e')
  const wc = view.webContents
  tab.view = view
  tabByWcId.set(wc.id, { winState, tab })
  winState.win.contentView.addChildView(view)
  view.setVisible(false)

  attachShortcuts(wc, winState)
  attachContextMenu(wc, winState, tab)

  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (!isSafeExternalUrl(url)) return { action: 'deny' }
    if (store.data.settings.blockPopups && disposition === 'new-window') {
      createTab(winState, url, true)
      return { action: 'deny' }
    }
    const activate = disposition !== 'background-tab'
    createTab(winState, url, activate)
    return { action: 'deny' }
  })

  wc.on('did-start-loading', () => {
    tab.isLoading = true
    tab.error = null
    schedulePushState(winState)
  })

  wc.on('did-finish-load', () => {
    try {
      view.setBackgroundColor('#ffffff')
    } catch {}
  })

  wc.on('did-stop-loading', () => {
    tab.isLoading = false
    syncNavFlags(tab)
    schedulePushState(winState)
  })

  wc.on('did-start-navigation', (_e, url, isInPlace, isMainFrame) => {
    if (!isMainFrame || isInPlace) return
    if (isSafeExternalUrl(url) && getHostname(url) !== getHostname(tab.url)) {
      tab.blockedCount = 0
      tab.blockedHosts.clear()
      try {
        view.setBackgroundColor('#08090e')
      } catch {}
    }
    tab.url = url
    tab.error = null
    syncNavFlags(tab)
    schedulePushState(winState)
  })

  const onNavigated = (_e, url) => {
    tab.url = url
    tab.error = null
    syncNavFlags(tab)
    if (!winState.isPrivate && isSafeExternalUrl(url)) {
      store.addHistory(url, tab.title || url)
    }
    layoutActiveView(winState)
    schedulePushState(winState)
  }
  wc.on('did-navigate', onNavigated)
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (isMainFrame) onNavigated(_e, url)
  })

  wc.on('page-title-updated', (_e, title) => {
    tab.title = title || tab.url
    if (!winState.isPrivate && isSafeExternalUrl(tab.url)) {
      store.addHistory(tab.url, tab.title)
    }
    schedulePushState(winState)
  })

  wc.on('page-favicon-updated', (_e, favicons) => {
    if (Array.isArray(favicons) && favicons.length > 0) {
      tab.favicon = favicons[0]
      schedulePushState(winState)
    }
  })

  wc.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return // Ignore ERR_ABORTED
    // If HTTPS upgrade failed with cert/connection error, record host and allow plain HTTP retry
    if (
      validatedURL &&
      validatedURL.startsWith('https://') &&
      [-102, -105, -107, -113, -118, -200, -201, -202, -203].includes(errorCode)
    ) {
      shields.markHttpsFailed(validatedURL)
    }
    tab.isLoading = false
    tab.error = {
      code: errorCode,
      description: errorDescription || 'ERR_FAILED',
      url: validatedURL || tab.url,
    }
    layoutActiveView(winState)
    schedulePushState(winState)
  })

  wc.on('render-process-gone', (_e, details) => {
    tab.isLoading = false
    tab.error = {
      code: -1,
      description: `Renderer process exited (${details.reason})`,
      url: tab.url,
    }
    layoutActiveView(winState)
    schedulePushState(winState)
  })

  wc.on('found-in-page', (_e, result) => {
    if (!winState.win.isDestroyed() && winState.activeTabId === tab.id) {
      winState.win.webContents.send('onyz:find-result', {
        activeMatchOrdinal: result.activeMatchOrdinal,
        matches: result.matches,
      })
    }
  })

  wc.on('enter-html-full-screen', () => {
    winState.htmlFullscreen = true
    if (!winState.win.isFullScreen()) winState.win.setFullScreen(true)
    layoutActiveView(winState)
    schedulePushState(winState)
  })

  wc.on('leave-html-full-screen', () => {
    winState.htmlFullscreen = false
    if (winState.win.isFullScreen()) winState.win.setFullScreen(false)
    layoutActiveView(winState)
    schedulePushState(winState)
  })

  return view
}

function destroyTabView(winState, tab) {
  if (!tab.view) return
  const wc = tab.view.webContents
  if (wc && !wc.isDestroyed()) {
    tabByWcId.delete(wc.id)
    try {
      if (!winState.win.isDestroyed()) {
        winState.win.contentView.removeChildView(tab.view)
      }
    } catch {
      // Ignore if already removed
    }
    try {
      wc.close({ waitForBeforeUnload: false })
    } catch {
      // Ignore
    }
  }
  tab.view = null
}

function syncNavFlags(tab) {
  if (tab.view && !tab.view.webContents.isDestroyed() && !isInternalUrl(tab.url)) {
    const nav = tab.view.webContents.navigationHistory
    tab.canGoBack = nav ? nav.canGoBack() : tab.view.webContents.canGoBack()
    tab.canGoForward = nav ? nav.canGoForward() : tab.view.webContents.canGoForward()
  } else {
    tab.canGoBack = false
    tab.canGoForward = false
  }
}

function createTab(winState, rawUrl, activate = true) {
  const defaultPage = winState.isPrivate ? 'onyz://private' : 'onyz://newtab'
  const url = rawUrl ? resolveInput(rawUrl, store.data.settings.searchEngine) : defaultPage
  const tab = {
    id: `tab-${nextTabSeq++}`,
    url,
    title: isInternalUrl(url) ? getInternalTitle(url) : url,
    favicon: '',
    isLoading: false,
    canGoBack: false,
    canGoForward: false,
    blockedCount: 0,
    blockedHosts: new Map(),
    error: null,
    view: null,
    zoomLevel: 0,
  }
  winState.tabs.push(tab)
  if (activate || !winState.activeTabId) {
    winState.activeTabId = tab.id
  }
  if (!isInternalUrl(url)) {
    const view = ensureTabView(winState, tab)
    view.webContents.loadURL(url).catch(() => {})
  }
  layoutActiveView(winState)
  schedulePushState(winState)
  if (activate && isInternalUrl(url) && !winState.win.isDestroyed()) {
    winState.win.webContents.focus()
  }
  return tab
}

function navigateTab(winState, tab, rawInput) {
  if (!tab) return
  const target = resolveInput(rawInput, store.data.settings.searchEngine)
  tab.error = null
  tab.blockedCount = 0
  tab.blockedHosts.clear()

  if (isInternalUrl(target)) {
    tab.url = normalizeInternal(target)
    tab.title = getInternalTitle(tab.url)
    tab.favicon = ''
    tab.isLoading = false
    tab.canGoBack = false
    tab.canGoForward = false
    destroyTabView(winState, tab)
    layoutActiveView(winState)
    schedulePushState(winState)
    return
  }

  tab.url = target
  tab.title = getHostname(target) || target
  tab.favicon = ''
  tab.isLoading = true
  const view = ensureTabView(winState, tab)
  layoutActiveView(winState)
  view.webContents.loadURL(target).catch(() => {})
  schedulePushState(winState)
}

function closeTab(winState, tabId) {
  const idx = winState.tabs.findIndex((t) => t.id === tabId)
  if (idx < 0) return
  const [removed] = winState.tabs.splice(idx, 1)
  if (!winState.isPrivate && isSafeExternalUrl(removed.url)) {
    winState.closedTabs.unshift({ url: removed.url, title: removed.title })
    if (winState.closedTabs.length > 20) winState.closedTabs.length = 20
  }
  destroyTabView(winState, removed)

  if (winState.tabs.length === 0) {
    if (!winState.win.isDestroyed()) winState.win.close()
    return
  }
  if (winState.activeTabId === tabId) {
    const next = winState.tabs[Math.min(idx, winState.tabs.length - 1)]
    winState.activeTabId = next.id
  }
  layoutActiveView(winState)
  schedulePushState(winState)
}

function getActiveTab(winState) {
  return winState.tabs.find((t) => t.id === winState.activeTabId) || winState.tabs[0] || null
}

function layoutActiveView(winState) {
  if (!winState || winState.win.isDestroyed()) return
  const [cw, ch] = winState.win.getContentSize()
  const active = getActiveTab(winState)

  for (const tab of winState.tabs) {
    if (!tab.view || tab.view.webContents.isDestroyed()) continue
    const shouldShow =
      active &&
      tab.id === active.id &&
      !isInternalUrl(tab.url) &&
      !tab.error

    if (!shouldShow) {
      tab.view.setVisible(false)
      continue
    }
    if (winState.htmlFullscreen) {
      tab.view.setBounds({ x: 0, y: 0, width: cw, height: ch })
    } else {
      const top = Math.max(0, Math.round(winState.insets.top || 82))
      const right = Math.max(0, Math.round(winState.insets.right || 0))
      const bottom = Math.max(0, Math.round(winState.insets.bottom || 0))
      tab.view.setBounds({
        x: 0,
        y: top,
        width: Math.max(100, cw - right),
        height: Math.max(80, ch - top - bottom),
      })
    }
    tab.view.setVisible(true)
  }
}

function serializeState(winState) {
  const active = getActiveTab(winState)
  const activeHost = active ? getHostname(active.url) : ''
  const topBlocked = active
    ? [...active.blockedHosts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([host, count]) => ({ host, count }))
    : []

  return {
    isPrivate: winState.isPrivate,
    isMaximized: !winState.win.isDestroyed() && winState.win.isMaximized(),
    isFullScreen: !winState.win.isDestroyed() && (winState.win.isFullScreen() || winState.htmlFullscreen),
    activeTabId: active ? active.id : null,
    activeHost,
    activeHostShielded: store.isHostShielded(activeHost),
    activeBlockedHosts: topBlocked,
    tabs: winState.tabs.map((t) => ({
      id: t.id,
      url: t.url,
      title: t.title,
      favicon: t.favicon,
      isLoading: t.isLoading,
      canGoBack: t.canGoBack,
      canGoForward: t.canGoForward,
      blockedCount: t.blockedCount,
      isInternal: isInternalUrl(t.url),
      error: t.error,
      zoomPercent: Math.round(Math.pow(1.2, t.zoomLevel || 0) * 100),
    })),
    settings: store.data.settings,
    totalBlocked: store.data.shields.totalBlocked,
    shieldsMode: shields.mode,
    disabledHosts: store.data.shields.disabledHosts,
    speedDials: store.data.speedDials,
    bookmarks: store.data.bookmarks,
    history: winState.isPrivate ? [] : store.data.history.slice(0, 300),
    downloads: winState.isPrivate ? winState.ephemeralDownloads : store.data.downloads.slice(0, 60),
    searchEngines: Object.values(SEARCH_ENGINES),
    version: pkg.version,
    chromiumVersion: process.versions.chrome,
  }
}

function schedulePushState(winState) {
  if (!winState || winState.win.isDestroyed() || winState.pushTimer) return
  winState.pushTimer = setTimeout(() => {
    winState.pushTimer = null
    if (!winState.win.isDestroyed()) {
      winState.win.webContents.send('onyz:state', serializeState(winState))
    }
  }, 32)
}

function broadcastAll(extra) {
  for (const winState of windows.values()) {
    if (extra && extra.ephemeralDownload && winState.isPrivate) {
      const idx = winState.ephemeralDownloads.findIndex((d) => d.id === extra.ephemeralDownload.id)
      if (idx >= 0) winState.ephemeralDownloads[idx] = { ...extra.ephemeralDownload }
      else winState.ephemeralDownloads.unshift({ ...extra.ephemeralDownload })
    }
    schedulePushState(winState)
  }
}

function attachShortcuts(wc, winState) {
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    const ctrl = input.control || input.meta
    const key = input.key.toLowerCase()
    const active = getActiveTab(winState)

    if (ctrl && !input.shift && key === 't') {
      event.preventDefault()
      createTab(winState, null, true)
      winState.win.webContents.send('onyz:focus-omnibox')
    } else if (ctrl && input.shift && key === 't') {
      event.preventDefault()
      const last = winState.closedTabs.shift()
      if (last) createTab(winState, last.url, true)
    } else if (ctrl && !input.shift && key === 'w') {
      event.preventDefault()
      if (active) closeTab(winState, active.id)
    } else if (ctrl && !input.shift && key === 'l') {
      event.preventDefault()
      winState.win.webContents.focus()
      winState.win.webContents.send('onyz:focus-omnibox')
    } else if ((ctrl && key === 'r') || key === 'f5') {
      event.preventDefault()
      if (active && active.view && !active.view.webContents.isDestroyed()) {
        if (input.shift) active.view.webContents.reloadIgnoringCache()
        else active.view.webContents.reload()
      }
    } else if (ctrl && key === 'tab') {
      event.preventDefault()
      if (winState.tabs.length > 1 && active) {
        const idx = winState.tabs.indexOf(active)
        const nextIdx = (idx + (input.shift ? -1 : 1) + winState.tabs.length) % winState.tabs.length
        winState.activeTabId = winState.tabs[nextIdx].id
        layoutActiveView(winState)
        schedulePushState(winState)
      }
    } else if (ctrl && key === 'f') {
      event.preventDefault()
      winState.win.webContents.focus()
      winState.win.webContents.send('onyz:toggle-find', true)
    } else if (ctrl && !input.shift && key === 'p') {
      event.preventDefault()
      if (active && active.view && !active.view.webContents.isDestroyed()) {
        active.view.webContents.print({})
      }
    } else if (ctrl && !input.shift && key === 'h') {
      event.preventDefault()
      createTab(winState, 'onyz://history', true)
    } else if (ctrl && !input.shift && key === 'j') {
      event.preventDefault()
      createTab(winState, 'onyz://downloads', true)
    } else if (ctrl && input.shift && key === 'b') {
      event.preventDefault()
      store.updateSettings({ showBookmarksBar: !store.data.settings.showBookmarksBar })
      broadcastAll()
    } else if (ctrl && !input.shift && key === 'n') {
      event.preventDefault()
      createWindow({ isPrivate: false })
    } else if (ctrl && input.shift && key === 'n') {
      event.preventDefault()
      createWindow({ isPrivate: true })
    } else if (ctrl && !input.shift && key === 'd') {
      event.preventDefault()
      if (active && isSafeExternalUrl(active.url)) {
        store.toggleBookmark(active.url, active.title)
        broadcastAll()
      }
    } else if (ctrl && (key === '=' || key === '+')) {
      event.preventDefault()
      adjustZoom(winState, 0.5)
    } else if (ctrl && key === '-') {
      event.preventDefault()
      adjustZoom(winState, -0.5)
    } else if (ctrl && key === '0') {
      event.preventDefault()
      adjustZoom(winState, 0)
    } else if (key === 'f12' || (ctrl && input.shift && key === 'i')) {
      event.preventDefault()
      toggleDevToolsFor(winState)
    } else if (key === 'f11') {
      event.preventDefault()
      winState.win.setFullScreen(!winState.win.isFullScreen())
    } else if (input.alt && key === 'arrowleft') {
      event.preventDefault()
      if (active && active.view && active.canGoBack) active.view.webContents.navigationHistory.goBack()
    } else if (input.alt && key === 'arrowright') {
      event.preventDefault()
      if (active && active.view && active.canGoForward) active.view.webContents.navigationHistory.goForward()
    } else if (ctrl && /^[1-9]$/.test(key)) {
      const n = Number(key)
      const target = n === 9 ? winState.tabs[winState.tabs.length - 1] : winState.tabs[n - 1]
      if (target) {
        event.preventDefault()
        winState.activeTabId = target.id
        layoutActiveView(winState)
        schedulePushState(winState)
      }
    }
  })
}

function adjustZoom(winState, delta) {
  const active = getActiveTab(winState)
  if (!active || !active.view || active.view.webContents.isDestroyed()) return
  active.zoomLevel = delta === 0 ? 0 : Math.max(-3, Math.min(5, (active.zoomLevel || 0) + delta))
  active.view.webContents.setZoomLevel(active.zoomLevel)
  schedulePushState(winState)
}

function toggleDevToolsFor(winState) {
  const active = getActiveTab(winState)
  if (active && active.view && !active.view.webContents.isDestroyed() && !isInternalUrl(active.url)) {
    const wc = active.view.webContents
    if (wc.isDevToolsOpened()) wc.closeDevTools()
    else wc.openDevTools({ mode: 'detach' })
  }
}

function attachContextMenu(wc, winState, tab) {
  wc.on('context-menu', (_e, params) => {
    const items = []
    if (params.linkURL && isSafeExternalUrl(params.linkURL)) {
      items.push(
        { label: 'Open link in new tab', click: () => createTab(winState, params.linkURL, false) },
        { label: 'Copy link address', click: () => clipboard.writeText(params.linkURL) },
        { type: 'separator' },
      )
    }
    if (params.hasImageContents && params.srcURL) {
      items.push(
        { label: 'Open image in new tab', click: () => createTab(winState, params.srcURL, true) },
        { label: 'Copy image', click: () => wc.copyImageAt(params.x, params.y) },
        { label: 'Copy image address', click: () => clipboard.writeText(params.srcURL) },
        { label: 'Save image as...', click: () => wc.downloadURL(params.srcURL) },
        { type: 'separator' },
      )
    }
    items.push(
      { label: 'Back', enabled: tab.canGoBack, click: () => wc.navigationHistory.goBack() },
      { label: 'Forward', enabled: tab.canGoForward, click: () => wc.navigationHistory.goForward() },
      { label: 'Reload', click: () => wc.reload() },
      { type: 'separator' },
    )
    if (params.selectionText) {
      items.push(
        { label: 'Copy', role: 'copy' },
        {
          label: `Search for "${params.selectionText.slice(0, 28)}"`,
          click: () => createTab(winState, params.selectionText, true),
        },
        { type: 'separator' },
      )
    }
    if (params.isEditable) {
      items.push({ label: 'Cut', role: 'cut' }, { label: 'Copy', role: 'copy' }, { label: 'Paste', role: 'paste' }, { type: 'separator' })
    }
    items.push({ label: 'Inspect Element', click: () => wc.inspectElement(params.x, params.y) })
    Menu.buildFromTemplate(items).popup({ window: winState.win })
  })
}

function getWinStateFromEvent(event) {
  const win = BrowserWindow.fromWebContents(event.sender)
  return win ? windows.get(win.id) : null
}

function registerIPC() {
  ipcMain.handle('onyz:get-init', (e) => {
    const ws = getWinStateFromEvent(e)
    return ws ? serializeState(ws) : null
  })

  ipcMain.on('onyz:set-insets', (e, insets) => {
    const ws = getWinStateFromEvent(e)
    if (!ws || !insets) return
    ws.insets = {
      top: Number(insets.top) || 82,
      right: Number(insets.right) || 0,
      bottom: Number(insets.bottom) || 0,
    }
    layoutActiveView(ws)
  })

  ipcMain.handle('onyz:tab-new', (e, { url, activate }) => {
    const ws = getWinStateFromEvent(e)
    if (!ws) return null
    return createTab(ws, url, activate !== false).id
  })

  ipcMain.handle('onyz:tab-activate', (e, id) => {
    const ws = getWinStateFromEvent(e)
    if (!ws) return
    if (ws.tabs.some((t) => t.id === id)) {
      ws.activeTabId = id
      layoutActiveView(ws)
      schedulePushState(ws)
    }
  })

  ipcMain.handle('onyz:tab-close', (e, id) => {
    const ws = getWinStateFromEvent(e)
    if (ws) closeTab(ws, id)
  })

  ipcMain.handle('onyz:tab-reopen', (e) => {
    const ws = getWinStateFromEvent(e)
    if (!ws) return
    const last = ws.closedTabs.shift()
    if (last) createTab(ws, last.url, true)
  })

  ipcMain.handle('onyz:navigate', (e, { input, tabId }) => {
    const ws = getWinStateFromEvent(e)
    if (!ws) return
    const tab = tabId ? ws.tabs.find((t) => t.id === tabId) : getActiveTab(ws)
    if (tab) navigateTab(ws, tab, input)
  })

  ipcMain.on('onyz:nav-back', (e) => {
    const ws = getWinStateFromEvent(e)
    const tab = ws && getActiveTab(ws)
    if (tab && tab.view && tab.canGoBack) tab.view.webContents.navigationHistory.goBack()
  })

  ipcMain.on('onyz:nav-forward', (e) => {
    const ws = getWinStateFromEvent(e)
    const tab = ws && getActiveTab(ws)
    if (tab && tab.view && tab.canGoForward) tab.view.webContents.navigationHistory.goForward()
  })

  ipcMain.on('onyz:nav-reload', (e, hard) => {
    const ws = getWinStateFromEvent(e)
    const tab = ws && getActiveTab(ws)
    if (!tab) return
    if (tab.error && isSafeExternalUrl(tab.error.url)) {
      navigateTab(ws, tab, tab.error.url)
    } else if (tab.view && !tab.view.webContents.isDestroyed()) {
      if (hard) tab.view.webContents.reloadIgnoringCache()
      else tab.view.webContents.reload()
    }
  })

  ipcMain.on('onyz:nav-stop', (e) => {
    const ws = getWinStateFromEvent(e)
    const tab = ws && getActiveTab(ws)
    if (tab && tab.view && !tab.view.webContents.isDestroyed()) tab.view.webContents.stop()
  })

  ipcMain.on('onyz:zoom', (e, delta) => {
    const ws = getWinStateFromEvent(e)
    if (ws) adjustZoom(ws, Number(delta) || 0)
  })

  ipcMain.on('onyz:devtools', (e) => {
    const ws = getWinStateFromEvent(e)
    if (ws) toggleDevToolsFor(ws)
  })

  ipcMain.on('onyz:print', (e) => {
    const ws = getWinStateFromEvent(e)
    const tab = ws && getActiveTab(ws)
    if (tab && tab.view && !tab.view.webContents.isDestroyed()) tab.view.webContents.print({})
  })

  ipcMain.on('onyz:find', (e, { text, forward, findNext }) => {
    const ws = getWinStateFromEvent(e)
    const tab = ws && getActiveTab(ws)
    if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return
    if (!text) {
      tab.view.webContents.stopFindInPage('clearSelection')
      return
    }
    tab.view.webContents.findInPage(text, { forward: forward !== false, findNext: Boolean(findNext) })
  })

  ipcMain.on('onyz:find-stop', (e) => {
    const ws = getWinStateFromEvent(e)
    const tab = ws && getActiveTab(ws)
    if (tab && tab.view && !tab.view.webContents.isDestroyed()) {
      tab.view.webContents.stopFindInPage('clearSelection')
    }
  })

  ipcMain.on('onyz:win-min', (e) => getWinStateFromEvent(e)?.win.minimize())
  ipcMain.on('onyz:win-max', (e) => {
    const win = getWinStateFromEvent(e)?.win
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.on('onyz:win-close', (e) => getWinStateFromEvent(e)?.win.close())
  ipcMain.on('onyz:win-new', (_e, isPrivate) => createWindow({ isPrivate: Boolean(isPrivate) }))

  ipcMain.handle('onyz:settings-update', (_e, patch) => {
    const allowed = [
      'searchEngine',
      'showBookmarksBar',
      'restoreSession',
      'shieldsEnabled',
      'httpsUpgrade',
      'sendGpcDnt',
      'stripThirdPartyReferer',
      'blockPopups',
    ]
    const clean = {}
    for (const k of allowed) {
      if (Object.hasOwn(patch || {}, k)) clean[k] = patch[k]
    }
    const next = store.updateSettings(clean)
    broadcastAll()
    return next
  })

  ipcMain.handle('onyz:shields-toggle-host', (e, host) => {
    const ws = getWinStateFromEvent(e)
    const enabled = store.toggleHostShields(host)
    broadcastAll()
    const tab = ws && getActiveTab(ws)
    if (tab && tab.view && getHostname(tab.url) === String(host || '').toLowerCase()) {
      tab.blockedCount = 0
      tab.blockedHosts.clear()
      tab.view.webContents.reload()
    }
    return enabled
  })

  ipcMain.handle('onyz:clear-data', async (_e, opts = {}) => {
    const mainSes = session.fromPartition('persist:onyz-main')
    if (opts.history !== false) store.clearHistory()
    if (opts.cache) await mainSes.clearCache()
    if (opts.cookies) await mainSes.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb'] })
    broadcastAll()
    return true
  })

  ipcMain.handle('onyz:bookmark-toggle', (_e, { url, title }) => {
    const res = store.toggleBookmark(url, title)
    broadcastAll()
    return res
  })

  ipcMain.handle('onyz:bookmark-remove', (_e, id) => {
    store.removeBookmark(id)
    broadcastAll()
  })

  ipcMain.handle('onyz:speeddial-add', (_e, { title, url }) => {
    const list = store.addSpeedDial(title, url)
    broadcastAll()
    return list
  })

  ipcMain.handle('onyz:speeddial-remove', (_e, id) => {
    const list = store.removeSpeedDial(id)
    broadcastAll()
    return list
  })

  ipcMain.handle('onyz:history-remove', (_e, id) => {
    store.removeHistory(id)
    broadcastAll()
  })

  ipcMain.handle('onyz:history-clear', () => {
    store.clearHistory()
    broadcastAll()
  })

  ipcMain.handle('onyz:download-action', (e, { id, action }) => {
    const ws = getWinStateFromEvent(e)
    const item = activeDownloads.get(id)
    if (action === 'cancel' && item) {
      item.cancel()
      return
    }
    const list = ws?.isPrivate ? ws.ephemeralDownloads : store.data.downloads
    const entry = list.find((d) => d.id === id)
    if (!entry || !entry.savePath) return
    if (action === 'open') shell.openPath(entry.savePath)
    else if (action === 'show') shell.showItemInFolder(entry.savePath)
  })

  ipcMain.handle('onyz:downloads-clear', (e) => {
    const ws = getWinStateFromEvent(e)
    if (ws?.isPrivate) ws.ephemeralDownloads = ws.ephemeralDownloads.filter((d) => d.state === 'progressing')
    else store.clearDownloads()
    broadcastAll()
  })

  ipcMain.handle('onyz:version-info', () => ({
    version: pkg.version,
    edition: 'Onyz Desktop (Electron / Chromium)',
    chromium: process.versions.chrome,
    electron: process.versions.electron,
    v8: process.versions.v8,
    node: process.versions.node,
    os: `${os.type()} ${os.release()} (${os.arch()})`,
    exePath: app.getPath('exe'),
    userData: app.getPath('userData'),
    shieldsEngine: shields.mode,
    repository: 'https://github.com/OnyzStudio/onyz-browser',
  }))
}

function extractUrlArg(argv) {
  for (const arg of argv.slice(1)) {
    if (isSafeExternalUrl(arg)) return arg
  }
  return null
}

app.on('second-instance', (_e, argv) => {
  const first = [...windows.values()][0]
  if (!first || first.win.isDestroyed()) return
  if (first.win.isMinimized()) first.win.restore()
  first.win.focus()
  const url = extractUrlArg(argv)
  if (url) createTab(first, url, true)
})

app.whenReady().then(async () => {
  nativeTheme.themeSource = 'dark'
  store = new Store(path.join(app.getPath('userData'), 'onyz-state.json'))
  shields = new ShieldsEngine(path.join(__dirname, 'resources', 'fallback-domains.json'))

  registerIPC()

  const startUrl = extractUrlArg(process.argv)
  createWindow({ urls: startUrl ? [startUrl] : undefined })

  // Load EasyList + EasyPrivacy binary asynchronously so first paint is instant
  const bundledBin = app.isPackaged
    ? path.join(process.resourcesPath, 'shields-engine.bin')
    : path.join(__dirname, 'resources', 'shields-engine.bin')
  const cachedBin = path.join(app.getPath('userData'), 'shields-engine.bin')
  shields
    .init(bundledBin, cachedBin)
    .then(() => broadcastAll())
    .catch(() => {})

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  if (store) store.saveNow()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
