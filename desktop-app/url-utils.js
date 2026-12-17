'use strict'

const SEARCH_ENGINES = {
  duckduckgo: {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    template: 'https://duckduckgo.com/?q=%s',
  },
  brave: {
    id: 'brave',
    name: 'Brave Search',
    template: 'https://search.brave.com/search?q=%s',
  },
  google: {
    id: 'google',
    name: 'Google',
    template: 'https://www.google.com/search?q=%s',
  },
  startpage: {
    id: 'startpage',
    name: 'Startpage',
    template: 'https://www.startpage.com/do/search?q=%s',
  },
}

const INTERNAL_PAGES = new Set([
  'onyz://newtab',
  'onyz://settings',
  'onyz://history',
  'onyz://bookmarks',
  'onyz://downloads',
  'onyz://version',
  'onyz://private',
])

const INTERNAL_TITLES = {
  'onyz://newtab': 'New Tab',
  'onyz://private': 'Private Tab',
  'onyz://settings': 'Settings',
  'onyz://history': 'History',
  'onyz://bookmarks': 'Bookmarks',
  'onyz://downloads': 'Downloads',
  'onyz://version': 'About Onyz',
}

function isInternalUrl(url) {
  if (!url || typeof url !== 'string') return false
  return url.startsWith('onyz://')
}

function normalizeInternal(url) {
  const clean = String(url || '')
    .trim()
    .toLowerCase()
    .replace(/\/+$/, '')
  if (INTERNAL_PAGES.has(clean)) return clean
  if (clean === 'onyz://about' || clean === 'chrome://version' || clean === 'brave://version') {
    return 'onyz://version'
  }
  if (clean === 'onyz://shields' || clean === 'onyz://settings/shields') return 'onyz://settings'
  if (clean === 'onyz://' || clean === 'about:blank') return 'onyz://newtab'
  return 'onyz://newtab'
}

function getInternalTitle(url) {
  return INTERNAL_TITLES[normalizeInternal(url)] || 'Onyz Browser'
}

function resolveInput(raw, searchEngineId = 'duckduckgo') {
  const input = String(raw || '').trim()
  if (!input) return 'onyz://newtab'

  if (/^(onyz|about):/i.test(input)) {
    return normalizeInternal(input)
  }

  if (/^https?:\/\//i.test(input) || /^file:\/\//i.test(input)) {
    return input
  }

  // localhost or IPv4 with optional port/path (no spaces)
  if (!/\s/.test(input)) {
    if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/.*)?$/i.test(input)) {
      return `http://${input}`
    }
    if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/.*)?$/.test(input)) {
      return `http://${input}`
    }
    // Domain-like: example.com, sub.domain.co.uk/path
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([:/?#].*)?$/i.test(input)) {
      return `https://${input}`
    }
  }

  const engine = SEARCH_ENGINES[searchEngineId] || SEARCH_ENGINES.duckduckgo
  return engine.template.replace('%s', encodeURIComponent(input))
}

function getHostname(url) {
  if (!url || isInternalUrl(url)) return ''
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ''
  }
}

function isLocalHost(host) {
  if (!host) return false
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.endsWith('.local') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  )
}

function isSafeExternalUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url)
}

module.exports = {
  SEARCH_ENGINES,
  INTERNAL_PAGES,
  isInternalUrl,
  normalizeInternal,
  getInternalTitle,
  resolveInput,
  getHostname,
  isLocalHost,
  isSafeExternalUrl,
}
