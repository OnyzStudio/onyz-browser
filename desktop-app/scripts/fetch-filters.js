'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { FiltersEngine } = require('@ghostery/adblocker')

async function main() {
  const outPath = path.join(__dirname, '..', 'resources', 'shields-engine.bin')
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  console.log('Fetching prebuilt EasyList + EasyPrivacy filter engine...')
  try {
    const engine = await FiltersEngine.fromPrebuiltAdsAndTracking(globalThis.fetch)
    const serialized = Buffer.from(engine.serialize())
    fs.writeFileSync(outPath, serialized)
    console.log(`Saved ${outPath} (${(serialized.length / 1024 / 1024).toFixed(2)} MB)`)
  } catch (err) {
    console.warn('Warning: could not fetch prebuilt EasyList engine:', err.message)
    console.warn('Writing empty placeholder — app will use fallback-domains.json and fetch on first launch.')
    fs.writeFileSync(outPath, Buffer.alloc(0))
  }
}

main()
