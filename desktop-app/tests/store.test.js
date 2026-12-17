'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Store } = require('../store')

function makeTempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onyz-store-'))
  const file = path.join(dir, 'state.json')
  return { dir, file, store: new Store(file) }
}

test('Store defaults, updates, persistence, and corrupt JSON recovery', () => {
  const { dir, file, store } = makeTempStore()
  try {
    assert.equal(store.data.settings.shieldsEnabled, true)
    assert.equal(store.data.settings.searchEngine, 'duckduckgo')
    store.updateSettings({ searchEngine: 'brave', showBookmarksBar: true })
    store.incrementBlocked(7)
    store.saveNow()

    const reloaded = new Store(file)
    assert.equal(reloaded.data.settings.searchEngine, 'brave')
    assert.equal(reloaded.data.settings.showBookmarksBar, true)
    assert.equal(reloaded.data.shields.totalBlocked, 7)

    fs.writeFileSync(file, '{broken json', 'utf8')
    const recovered = new Store(file)
    assert.equal(recovered.data.settings.searchEngine, 'duckduckgo')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Store per-site shields, bookmarks, history dedup, speed dials, and downloads', () => {
  const { dir, store } = makeTempStore()
  try {
    assert.equal(store.isHostShielded('Example.com'), true)
    assert.equal(store.toggleHostShields('Example.com'), false)
    assert.equal(store.isHostShielded('example.com'), false)
    assert.equal(store.toggleHostShields('example.com'), true)
    assert.equal(store.isHostShielded('example.com'), true)

    store.updateSettings({ shieldsEnabled: false })
    assert.equal(store.isHostShielded('example.com'), false)

    // Bookmarks
    const r1 = store.toggleBookmark('https://example.org', 'Example')
    assert.equal(r1.bookmarked, true)
    const r2 = store.toggleBookmark('https://example.org', 'Example')
    assert.equal(r2.bookmarked, false)
    assert.equal(store.toggleBookmark('javascript:alert(1)', 'XSS').bookmarked, false)

    // History dedup within 10s
    store.addHistory('https://a.test', 'Initial')
    store.addHistory('https://a.test', 'Updated Title')
    assert.equal(store.data.history.length, 1)
    assert.equal(store.data.history[0].title, 'Updated Title')
    store.addHistory('onyz://settings', 'Settings')
    assert.equal(store.data.history.length, 1)
    store.clearHistory()
    assert.equal(store.data.history.length, 0)

    // Speed dials reject unsafe schemes
    const before = store.data.speedDials.length
    store.addSpeedDial('Bad', 'javascript:alert(1)')
    store.addSpeedDial('Bad2', 'data:text/html,hi')
    assert.equal(store.data.speedDials.length, before)
    store.addSpeedDial('Docs', 'developer.mozilla.org')
    assert.equal(store.data.speedDials.length, before + 1)
    assert.equal(store.data.speedDials.at(-1).url, 'https://developer.mozilla.org')
    store.removeSpeedDial(store.data.speedDials.at(-1).id)
    assert.equal(store.data.speedDials.length, before)

    // Downloads upsert & clear keeps progressing
    store.upsertDownload({ id: 'd1', filename: 'a.zip', state: 'progressing', receivedBytes: 10, totalBytes: 100 })
    store.upsertDownload({ id: 'd2', filename: 'b.zip', state: 'completed', receivedBytes: 50, totalBytes: 50 })
    store.upsertDownload({ id: 'd1', receivedBytes: 50 })
    assert.equal(store.data.downloads.find((d) => d.id === 'd1').receivedBytes, 50)
    store.clearDownloads()
    assert.equal(store.data.downloads.length, 1)
    assert.equal(store.data.downloads[0].id, 'd1')
    store.saveNow()
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
