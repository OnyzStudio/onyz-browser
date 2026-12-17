'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('onyz', {
  // Bootstrap & state events
  getInit: () => ipcRenderer.invoke('onyz:get-init'),
  onState: (cb) => {
    const fn = (_e, payload) => cb(payload)
    ipcRenderer.on('onyz:state', fn)
    return () => ipcRenderer.removeListener('onyz:state', fn)
  },
  onFocusOmnibox: (cb) => {
    const fn = () => cb()
    ipcRenderer.on('onyz:focus-omnibox', fn)
    return () => ipcRenderer.removeListener('onyz:focus-omnibox', fn)
  },
  onToggleFind: (cb) => {
    const fn = (_e, open) => cb(open)
    ipcRenderer.on('onyz:toggle-find', fn)
    return () => ipcRenderer.removeListener('onyz:toggle-find', fn)
  },
  onFindResult: (cb) => {
    const fn = (_e, res) => cb(res)
    ipcRenderer.on('onyz:find-result', fn)
    return () => ipcRenderer.removeListener('onyz:find-result', fn)
  },

  // Layout handshake (tells main exact top/right/bottom chrome insets in DIP px)
  setInsets: (insets) => ipcRenderer.send('onyz:set-insets', insets),

  // Tabs
  newTab: (url, activate = true) => ipcRenderer.invoke('onyz:tab-new', { url, activate }),
  activateTab: (id) => ipcRenderer.invoke('onyz:tab-activate', id),
  closeTab: (id) => ipcRenderer.invoke('onyz:tab-close', id),
  reopenTab: () => ipcRenderer.invoke('onyz:tab-reopen'),
  navigate: (input, tabId) => ipcRenderer.invoke('onyz:navigate', { input, tabId }),
  goBack: () => ipcRenderer.send('onyz:nav-back'),
  goForward: () => ipcRenderer.send('onyz:nav-forward'),
  reload: (hard = false) => ipcRenderer.send('onyz:nav-reload', hard),
  stop: () => ipcRenderer.send('onyz:nav-stop'),
  zoom: (delta) => ipcRenderer.send('onyz:zoom', delta),
  toggleDevTools: () => ipcRenderer.send('onyz:devtools'),
  printPage: () => ipcRenderer.send('onyz:print'),

  // Find in page
  findInPage: (text, forward = true, findNext = false) =>
    ipcRenderer.send('onyz:find', { text, forward, findNext }),
  stopFind: () => ipcRenderer.send('onyz:find-stop'),

  // Window controls
  minimize: () => ipcRenderer.send('onyz:win-min'),
  maximize: () => ipcRenderer.send('onyz:win-max'),
  close: () => ipcRenderer.send('onyz:win-close'),
  newWindow: (isPrivate = false) => ipcRenderer.send('onyz:win-new', isPrivate),

  // Shields & settings
  updateSettings: (patch) => ipcRenderer.invoke('onyz:settings-update', patch),
  toggleSiteShields: (host) => ipcRenderer.invoke('onyz:shields-toggle-host', host),
  clearBrowsingData: (opts) => ipcRenderer.invoke('onyz:clear-data', opts),

  // Bookmarks, speed dials, history, downloads
  toggleBookmark: (url, title) => ipcRenderer.invoke('onyz:bookmark-toggle', { url, title }),
  removeBookmark: (id) => ipcRenderer.invoke('onyz:bookmark-remove', id),
  addSpeedDial: (title, url) => ipcRenderer.invoke('onyz:speeddial-add', { title, url }),
  removeSpeedDial: (id) => ipcRenderer.invoke('onyz:speeddial-remove', id),
  removeHistory: (id) => ipcRenderer.invoke('onyz:history-remove', id),
  clearHistory: () => ipcRenderer.invoke('onyz:history-clear'),
  downloadAction: (id, action) => ipcRenderer.invoke('onyz:download-action', { id, action }),
  clearDownloads: () => ipcRenderer.invoke('onyz:downloads-clear'),
  getVersionInfo: () => ipcRenderer.invoke('onyz:version-info'),
})
