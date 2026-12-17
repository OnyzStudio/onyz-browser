'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { ShieldsEngine } = require('../shields')

const fallbackPath = path.join(__dirname, '..', 'resources', 'fallback-domains.json')

test('ShieldsEngine fallback blocks third-party ads/trackers and preserves first-party/mainFrame/localhost', () => {
  const s = new ShieldsEngine(fallbackPath)
  assert.ok(s.fallbackDomains.size >= 20)

  // Blocks third-party ad & subdomain tracker
  assert.equal(s.shouldBlock('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js', 'https://news.example.com/', 'script'), true)
  assert.equal(s.shouldBlock('https://www.google-analytics.com/g/collect', 'https://news.example.com/', 'xhr'), true)
  assert.equal(s.shouldBlock('https://ad.doubleclick.net/pixel', 'https://news.example.com/', 'image'), true)

  // Never blocks mainFrame, first-party, localhost, or normal sites
  assert.equal(s.shouldBlock('https://doubleclick.net/', 'https://doubleclick.net/', 'mainFrame'), false)
  assert.equal(s.shouldBlock('https://sub.doubleclick.net/app.js', 'https://doubleclick.net/', 'script'), false)
  assert.equal(s.shouldBlock('http://localhost:3000/main.js', 'http://localhost:3000/', 'script'), false)
  assert.equal(s.shouldBlock('https://cdn.jsdelivr.net/npm/app.js', 'https://example.com/', 'script'), false)
})

test('ShieldsEngine HTTPS upgrade, loop guard, and failed-host opt-out', () => {
  const s = new ShieldsEngine(fallbackPath)
  assert.equal(s.maybeUpgradeHttps('https://example.com/'), null)
  assert.equal(s.maybeUpgradeHttps('http://localhost:8000/'), null)
  assert.equal(s.maybeUpgradeHttps('http://192.168.1.1/'), null)
  assert.equal(s.maybeUpgradeHttps('http://example.com/page'), 'https://example.com/page')
  // Immediate repeat is suppressed to avoid redirect loops
  assert.equal(s.maybeUpgradeHttps('http://example.com/page'), null)

  s.markHttpsFailed('https://legacy.example.org/test')
  assert.equal(s.maybeUpgradeHttps('http://legacy.example.org/other'), null)
})

test('shell.js window.onyz API calls match preload.js exports', () => {
  const preloadSrc = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8')
  const shellSrc = fs.readFileSync(path.join(__dirname, '..', 'ui', 'shell.js'), 'utf8')
  const exposed = new Set([...preloadSrc.matchAll(/^\s{2}([a-zA-Z0-9_]+)\s*:/gm)].map((m) => m[1]))
  const used = new Set([...shellSrc.matchAll(/\bapi\.([a-zA-Z0-9_]+)\b/g)].map((m) => m[1]))
  assert.ok(exposed.size >= 25, `Expected >=25 exposed preload methods, got ${exposed.size}`)
  assert.ok(used.size >= 20, `Expected >=20 used preload methods, got ${used.size}`)
  const missing = [...used].filter((name) => !exposed.has(name))
  assert.deepEqual(missing, [], `shell.js calls methods missing from preload.js: ${missing.join(', ')}`)
})
