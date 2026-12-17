'use strict'

const fs = require('node:fs')
const path = require('node:path')

const DEFAULT_STATE = () => ({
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
  shields: {
    totalBlocked: 0,
    disabledHosts: [],
  },
  speedDials: [
    { id: 'sd-gh', title: 'GitHub', url: 'https://github.com' },
    { id: 'sd-yt', title: 'YouTube', url: 'https://www.youtube.com' },
    { id: 'sd-wk', title: 'Wikipedia', url: 'https://www.wikipedia.org' },
    { id: 'sd-oz', title: 'Onyz Site', url: 'https://onyzstudio.github.io/onyz-browser/' },
  ],
  bookmarks: [
    { id: 'bm-1', title: 'Onyz Browser', url: 'https://onyzstudio.github.io/onyz-browser/', createdAt: 1765929600000 },
    { id: 'bm-2', title: 'Onyz GitHub', url: 'https://github.com/OnyzStudio/onyz-browser', createdAt: 1765929600000 },
  ],
  history: [],
  downloads: [],
  windowBounds: { width: 1320, height: 840, isMaximized: false },
  lastSessionUrls: [],
})

class Store {
  constructor(filePath) {
    this.filePath = filePath
    this.data = this._load()
    this._saveTimer = null
  }

  _load() {
    const def = DEFAULT_STATE()
    try {
      if (!fs.existsSync(this.filePath)) return def
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'))
      return {
        ...def,
        ...raw,
        settings: { ...def.settings, ...(raw.settings || {}) },
        shields: {
          ...def.shields,
          ...(raw.shields || {}),
          disabledHosts: Array.isArray(raw.shields?.disabledHosts) ? raw.shields.disabledHosts : [],
        },
        speedDials: Array.isArray(raw.speedDials) ? raw.speedDials : def.speedDials,
        bookmarks: Array.isArray(raw.bookmarks) ? raw.bookmarks : def.bookmarks,
        history: Array.isArray(raw.history) ? raw.history.slice(0, 1000) : [],
        downloads: Array.isArray(raw.downloads) ? raw.downloads.slice(0, 200) : [],
        windowBounds: { ...def.windowBounds, ...(raw.windowBounds || {}) },
        lastSessionUrls: Array.isArray(raw.lastSessionUrls) ? raw.lastSessionUrls.slice(0, 25) : [],
      }
    } catch {
      return def
    }
  }

  scheduleSave() {
    if (this._saveTimer) return
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null
      this.saveNow()
    }, 350)
  }

  saveNow() {
    if (this._saveTimer) {
      clearTimeout(this._saveTimer)
      this._saveTimer = null
    }
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      const tmp = `${this.filePath}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8')
      fs.renameSync(tmp, this.filePath)
    } catch {
      // Ignore transient filesystem errors during shutdown
    }
  }

  updateSettings(patch) {
    this.data.settings = { ...this.data.settings, ...patch }
    this.scheduleSave()
    return this.data.settings
  }

  incrementBlocked(by = 1) {
    this.data.shields.totalBlocked += by
    this.scheduleSave()
    return this.data.shields.totalBlocked
  }

  toggleHostShields(host) {
    if (!host) return false
    const low = host.toLowerCase()
    const set = new Set(this.data.shields.disabledHosts)
    let enabledForHost
    if (set.has(low)) {
      set.delete(low)
      enabledForHost = true
    } else {
      set.add(low)
      enabledForHost = false
    }
    this.data.shields.disabledHosts = [...set].slice(0, 500)
    this.scheduleSave()
    return enabledForHost
  }

  isHostShielded(host) {
    if (!this.data.settings.shieldsEnabled) return false
    if (!host) return true
    return !this.data.shields.disabledHosts.includes(host.toLowerCase())
  }

  addHistory(url, title) {
    if (!url || !/^https?:\/\//i.test(url)) return
    const now = Date.now()
    const top = this.data.history[0]
    if (top && top.url === url && now - top.visitedAt < 10_000) {
      if (title) top.title = title
      this.scheduleSave()
      return
    }
    this.data.history.unshift({
      id: `h-${now}-${Math.random().toString(36).slice(2, 6)}`,
      url,
      title: title || url,
      visitedAt: now,
    })
    if (this.data.history.length > 1000) {
      this.data.history.length = 1000
    }
    this.scheduleSave()
  }

  removeHistory(id) {
    this.data.history = this.data.history.filter((h) => h.id !== id)
    this.scheduleSave()
  }

  clearHistory() {
    this.data.history = []
    this.saveNow()
  }

  toggleBookmark(url, title) {
    if (!url || !/^https?:\/\//i.test(url)) return { bookmarked: false }
    const idx = this.data.bookmarks.findIndex((b) => b.url === url)
    if (idx >= 0) {
      this.data.bookmarks.splice(idx, 1)
      this.scheduleSave()
      return { bookmarked: false }
    }
    this.data.bookmarks.unshift({
      id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: (title || url).slice(0, 120),
      url,
      createdAt: Date.now(),
    })
    this.scheduleSave()
    return { bookmarked: true }
  }

  removeBookmark(id) {
    this.data.bookmarks = this.data.bookmarks.filter((b) => b.id !== id)
    this.scheduleSave()
  }

  addSpeedDial(title, url) {
    const raw = String(url || '').trim()
    if (!raw || /^(javascript|data|vbscript|file):/i.test(raw)) return this.data.speedDials
    const cleanUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
    this.data.speedDials.push({
      id: `sd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: (String(title || '').trim() || cleanUrl).slice(0, 32),
      url: cleanUrl,
    })
    this.data.speedDials = this.data.speedDials.slice(0, 12)
    this.scheduleSave()
    return this.data.speedDials
  }

  removeSpeedDial(id) {
    this.data.speedDials = this.data.speedDials.filter((s) => s.id !== id)
    this.scheduleSave()
    return this.data.speedDials
  }

  upsertDownload(entry) {
    const idx = this.data.downloads.findIndex((d) => d.id === entry.id)
    if (idx >= 0) {
      this.data.downloads[idx] = { ...this.data.downloads[idx], ...entry }
    } else {
      this.data.downloads.unshift(entry)
      if (this.data.downloads.length > 200) this.data.downloads.length = 200
    }
    this.scheduleSave()
  }

  clearDownloads() {
    this.data.downloads = this.data.downloads.filter((d) => d.state === 'progressing')
    this.scheduleSave()
  }
}

module.exports = { Store, DEFAULT_STATE }
