'use strict'

const fs = require('node:fs')
const { getHostname, isLocalHost } = require('./url-utils')

let adblocker = null
try {
  adblocker = require('@ghostery/adblocker')
} catch {
  adblocker = null
}

const RESOURCE_TYPE_MAP = {
  mainFrame: 'mainFrame',
  subFrame: 'subFrame',
  stylesheet: 'stylesheet',
  script: 'script',
  image: 'image',
  font: 'font',
  object: 'object',
  xhr: 'xhr',
  ping: 'ping',
  cspReport: 'cspReport',
  media: 'media',
  webSocket: 'websocket',
  other: 'other',
}

class ShieldsEngine {
  constructor(fallbackDomainsPath) {
    this.engine = null
    this.mode = 'fallback'
    this.fallbackDomains = new Set()
    this.httpsFailedHosts = new Set()
    this.httpsAttempted = new Map() // url -> timestamp
    this._loadFallback(fallbackDomainsPath)
  }

  _loadFallback(filePath) {
    try {
      const list = JSON.parse(fs.readFileSync(filePath, 'utf8'))
      if (Array.isArray(list)) {
        for (const d of list) this.fallbackDomains.add(String(d).toLowerCase())
      }
    } catch {
      // Minimal built-in fallback
      for (const d of ['doubleclick.net', 'googlesyndication.com', 'googletagmanager.com', 'google-analytics.com', 'facebook.net']) {
        this.fallbackDomains.add(d)
      }
    }
  }

  async init(bundledBinPath, userCacheBinPath) {
    if (!adblocker) return
    const { FiltersEngine } = adblocker

    for (const candidate of [userCacheBinPath, bundledBinPath]) {
      if (candidate && fs.existsSync(candidate)) {
        try {
          const buf = fs.readFileSync(candidate)
          if (buf.length > 1024) {
            this.engine = FiltersEngine.deserialize(new Uint8Array(buf))
            this.mode = 'easylist+easyprivacy'
            return
          }
        } catch {
          // Try next candidate
        }
      }
    }

    // Background fetch if neither cached nor bundled engine exists
    if (typeof globalThis.fetch === 'function') {
      try {
        const eng = await FiltersEngine.fromPrebuiltAdsAndTracking(globalThis.fetch)
        this.engine = eng
        this.mode = 'easylist+easyprivacy'
        if (userCacheBinPath) {
          fs.writeFileSync(userCacheBinPath, Buffer.from(eng.serialize()))
        }
      } catch {
        // Keep fast fallback domain list
      }
    }
  }

  _matchesFallback(host) {
    if (!host) return false
    if (this.fallbackDomains.has(host)) return true
    const parts = host.split('.')
    for (let i = 1; i < parts.length - 1; i++) {
      if (this.fallbackDomains.has(parts.slice(i).join('.'))) return true
    }
    return false
  }

  shouldBlock(url, sourceUrl, resourceType) {
    if (!url || !/^https?:\/\//i.test(url)) return false
    if (resourceType === 'mainFrame') return false

    const reqHost = getHostname(url)
    const srcHost = getHostname(sourceUrl)
    if (isLocalHost(reqHost)) return false

    if (this.engine && adblocker) {
      try {
        const { Request } = adblocker
        const req = Request.fromRawDetails({
          url,
          sourceUrl: sourceUrl || url,
          type: RESOURCE_TYPE_MAP[resourceType] || 'other',
        })
        const { match } = this.engine.match(req)
        return Boolean(match)
      } catch {
        // Fall through to domain list
      }
    }

    // Fallback: only block third-party requests to known ad/tracker hosts
    if (srcHost && (reqHost === srcHost || reqHost.endsWith(`.${srcHost}`))) return false
    return this._matchesFallback(reqHost)
  }

  maybeUpgradeHttps(url) {
    if (!url || !url.startsWith('http://')) return null
    const host = getHostname(url)
    if (!host || isLocalHost(host) || this.httpsFailedHosts.has(host)) return null
    const now = Date.now()
    const prev = this.httpsAttempted.get(url)
    if (prev && now - prev < 5000) return null
    this.httpsAttempted.set(url, now)
    if (this.httpsAttempted.size > 400) {
      const oldest = this.httpsAttempted.keys().next().value
      this.httpsAttempted.delete(oldest)
    }
    return 'https://' + url.slice('http://'.length)
  }

  markHttpsFailed(url) {
    const host = getHostname(url)
    if (host) this.httpsFailedHosts.add(host)
  }
}

module.exports = { ShieldsEngine }
