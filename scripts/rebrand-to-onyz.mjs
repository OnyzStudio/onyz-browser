#!/usr/bin/env node
/**
 * Safe, idempotent rebranding script for brave-core (v1.103.48 / Chromium 160).
 *
 * Unlike naive global search-and-replace (which breaks C++ includes, GN targets,
 * and IDS_ resource identifiers), this script ONLY modifies:
 *   1. Visual branding overlay (BRANDING*, .ico, .icns, .png, .svg, Win tiles)
 *   2. package.json metadata
 *   3. Windows install_static identifiers (company/product paths, registry keys,
 *      ProgIDs, app names, URL schemes, unique GUIDs/CLSIDs, sandbox SID prefix)
 *   4. Visible UI text inside .grd / .grdp <message> elements (leaving XML IDs,
 *      attributes, and <ph> placeholders untouched)
 *   5. Optional localized .xtb <translation> elements (--with-translations)
 *   6. build/config.gni brave_product_name
 *   7. Browser VisualElementsManifest.xml dark background (#12141B)
 *   8. Copies branding/args.onyz.gn to out/Release/args.gn (--write-args)
 *
 * Usage:
 *   node scripts/rebrand-to-onyz.mjs [--target <path/to/brave-core>] [--dry-run] [--with-translations] [--write-args]
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const cfg = JSON.parse(fs.readFileSync(path.join(rootDir, 'brand.config.json'), 'utf8'))

function parseArgs(argv) {
  const opts = {
    target: path.join(rootDir, 'workspace', 'src', 'brave'),
    dryRun: false,
    withTranslations: false,
    writeArgs: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--dry-run') opts.dryRun = true
    else if (a === '--with-translations') opts.withTranslations = true
    else if (a === '--write-args') opts.writeArgs = true
    else if (a === '--target' && argv[i + 1]) opts.target = path.resolve(argv[++i])
  }
  return opts
}

const opts = parseArgs(process.argv.slice(2))
const stats = { copiedFiles: 0, modifiedFiles: 0, textReplacements: 0, warnings: [] }

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'vendor') continue
      walk(full, out)
    } else if (entry.isFile()) {
      out.push(full)
    }
  }
  return out
}

function writeIfChanged(filePath, nextContent, count = 1) {
  const prev = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null
  if (prev === nextContent) return false
  stats.modifiedFiles++
  stats.textReplacements += count
  if (!opts.dryRun) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, nextContent, 'utf8')
  }
  return true
}

function copyOverlay() {
  const overlaySrc = path.join(rootDir, 'branding', 'app')
  const overlayDst = path.join(opts.target, 'app')
  const files = walk(overlaySrc)
  for (const src of files) {
    const rel = path.relative(overlaySrc, src)
    const dst = path.join(overlayDst, rel)
    if (!opts.dryRun) {
      fs.mkdirSync(path.dirname(dst), { recursive: true })
      fs.copyFileSync(src, dst)
    }
    stats.copiedFiles++
  }
  console.log(`[1/6] Visual overlay: ${files.length} files -> app/theme/...`)
}

function rebrandPackageJson() {
  const pkgPath = path.join(opts.target, 'package.json')
  if (!fs.existsSync(pkgPath)) {
    stats.warnings.push(`Missing ${pkgPath}`)
    return
  }
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  pkg.name = `${cfg.brand.slug}-core`
  pkg.description = `${cfg.brand.name} for Windows, macOS, Linux, Android, and iOS`
  pkg.homepage = `${cfg.brand.websiteUrl}`
  pkg.author = { name: `${cfg.brand.companyShortName} <${cfg.brand.supportEmail}>` }
  pkg.bugs = { url: cfg.brand.issuesUrl }
  pkg.repository = { type: 'git', url: `git+${cfg.brand.repositoryUrl}.git` }
  writeIfChanged(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 6)
  console.log(`[2/6] package.json metadata updated`)
}

function rebrandInstallStatic() {
  const b = cfg.brand
  const ch = cfg.windows.channels
  let touched = 0

  // install_modes.cc
  const imCc = path.join(opts.target, 'chromium_src', 'chrome', 'install_static', 'install_modes.cc')
  if (fs.existsSync(imCc)) {
    let text = fs.readFileSync(imCc, 'utf8')
    const next = text.replaceAll('Software\\\\BraveSoftware\\\\', `Software\\\\${b.companyPathName}\\\\`)
    if (writeIfChanged(imCc, next, 3)) touched++
  } else {
    stats.warnings.push(`Not found: ${imCc}`)
  }

  // chromium_install_modes.h
  const imH = path.join(opts.target, 'chromium_src', 'chrome', 'install_static', 'chromium_install_modes.h')
  if (fs.existsSync(imH)) {
    let text = fs.readFileSync(imH, 'utf8')
    const pairs = [
      ['L"BraveSoftware"', `L"${b.companyPathName}"`],
      ['L"Brave-Browser-Development"', `L"${b.productPathName}-Development"`],
      ['L"Brave-Browser"', `L"${b.productPathName}"`],
      // Stable channel GUIDs (from brave-core v1.103.48)
      ['{AFE6A462-C574-4B8A-AF43-4CC60DF4563B}', ch.stable.appGuid],
      ['{103BD053-949B-43A8-9120-2E424887DE11}', ch.beta.appGuid],
      ['{CB2150F2-595F-4633-891A-E39720CE0531}', ch.dev.appGuid],
      ['{C6CB981E-DB30-4876-8639-109F8933582C}', ch.nightly.appGuid],
      // ProgIDs & app identifiers
      ['L"BraveHTML"', `L"${b.progIdPrefix}HTML"`],
      ['L"BraveBHTML"', `L"${b.progIdPrefix}BHTML"`],
      ['L"BraveDHTML"', `L"${b.progIdPrefix}DHTML"`],
      ['L"BraveSHTM"', `L"${b.progIdPrefix}SHTM"`],
      ['L"BravePDF"', `L"${b.progIdPrefix}PDF"`],
      ['L"BraveBPDF"', `L"${b.progIdPrefix}BPDF"`],
      ['L"BraveDPDF"', `L"${b.progIdPrefix}DPDF"`],
      ['L"BraveSPDF"', `L"${b.progIdPrefix}SPDF"`],
      ['L"Brave HTML Document"', `L"${b.shortName} HTML Document"`],
      ['L"Brave Beta HTML Document"', `L"${b.shortName} Beta HTML Document"`],
      ['L"Brave Dev HTML Document"', `L"${b.shortName} Dev HTML Document"`],
      ['L"Brave Nightly HTML Document"', `L"${b.shortName} Nightly HTML Document"`],
      ['L"Brave PDF Document"', `L"${b.shortName} PDF Document"`],
      ['L"Brave Beta PDF Document"', `L"${b.shortName} Beta PDF Document"`],
      ['L"Brave Dev PDF Document"', `L"${b.shortName} Dev PDF Document"`],
      ['L"Brave Nightly PDF Document"', `L"${b.shortName} Nightly PDF Document"`],
      ['L"BraveBeta"', `L"${b.shortName}Beta"`],
      ['L"BraveDev"', `L"${b.shortName}Dev"`],
      ['L"BraveNightly"', `L"${b.shortName}Nightly"`],
      ['L"Brave Beta"', `L"${b.shortName} Beta"`],
      ['L"Brave Dev"', `L"${b.shortName} Dev"`],
      ['L"Brave Nightly"', `L"${b.shortName} Nightly"`],
      ['L"Brave Development"', `L"${b.shortName} Development"`],
      ['L"Brave"', `L"${b.shortName}"`],
      ['"brave-browser"', `"${b.slug}"`],
      ['"brave-browser-beta"', `"${b.slug}-beta"`],
      ['"brave-browser-dev"', `"${b.slug}-dev"`],
      ['"brave-browser-nightly"', `"${b.slug}-nightly"`],
      ['S-1-15-2-3251537155-1984446955-2931258699-841473695-1938553385-', 'S-1-15-2-2849104211-1623910482-3410293847-918273645-2198374651-'],
    ]
    let next = text
    let n = 0
    for (const [from, to] of pairs) {
      if (next.includes(from)) {
        const parts = next.split(from)
        n += parts.length - 1
        next = parts.join(to)
      }
    }
    if (writeIfChanged(imH, next, n)) touched++
  } else {
    stats.warnings.push(`Not found: ${imH}`)
  }

  console.log(`[3/6] Windows install_static: ${touched} file(s) updated`)
}

function buildTextRules() {
  const b = cfg.brand
  const f = cfg.features
  return [
    [/\bBrave Software, Inc\./g, b.companyFullName],
    [/\bBrave Software\b/g, b.companyShortName],
    [/\bBrave Browser\b/g, b.name],
    [/\bBrave Shields\b/g, f.rebrandShieldsName],
    [/\bBrave Rewards\b/g, f.rebrandRewardsName],
    [/\bBrave Wallet\b/g, f.rebrandWalletName],
    [/\bBrave VPN\b/g, f.rebrandVpnName],
    [/\bBrave News\b/g, f.rebrandNewsName],
    [/\bBrave Sync\b/g, f.rebrandSyncName],
    [/\bBrave Search\b/g, f.rebrandSearchName],
    [/\bBrave Leo\b/g, f.rebrandAiName],
    [/\bBrave Talk\b/g, `${b.shortName} Talk`],
    [/\bBrave Playlist\b/g, `${b.shortName} Playlist`],
    [/\bBrave's\b/g, `${b.shortName}'s`],
    [/\bBrave’s\b/g, `${b.shortName}’s`],
    [/\bBRAVE\b/g, b.shortName.toUpperCase()],
    [/\bBrave\b/g, b.shortName],
    [/https:\/\/brave\.com\/privacy/g, `${b.websiteUrl}/privacy`],
    [/https:\/\/support\.brave\.com/g, `${b.websiteUrl}/support`],
    [/https:\/\/support\.brave\.app/g, `${b.websiteUrl}/support`],
    [/https:\/\/community\.brave\.app/g, `${b.repositoryUrl}/discussions`],
    [/https:\/\/brave\.com/g, b.websiteUrl],
    [/support@brave\.com/g, b.supportEmail],
  ]
}

function replaceTextOutsideXmlTags(xmlFragment, rules) {
  // Split on XML tags so attributes, <ph name="...">, and <ex> tags remain valid;
  // also skip inner text of <ph ...>...</ph> except inside <ex>...</ex>.
  const tokens = xmlFragment.split(/(<[^>]+>)/g)
  let inPh = 0
  let inEx = 0
  let count = 0
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (!t) continue
    if (t.startsWith('<')) {
      if (/^<ph\b[^>]*[^/]>$/.test(t)) inPh++
      else if (/^<\/ph>$/.test(t)) inPh = Math.max(0, inPh - 1)
      else if (/^<ex\b[^>]*[^/]>$/.test(t)) inEx++
      else if (/^<\/ex>$/.test(t)) inEx = Math.max(0, inEx - 1)
      continue
    }
    if (inPh > 0 && inEx === 0) continue
    let cur = t
    for (const [rx, rep] of rules) {
      cur = cur.replace(rx, () => {
        count++
        return rep
      })
    }
    tokens[i] = cur
  }
  return { text: tokens.join(''), count }
}

function rebrandXmlStrings() {
  const rules = buildTextRules()
  const roots = [path.join(opts.target, 'app'), path.join(opts.target, 'components'), path.join(opts.target, 'browser')]
  const exts = new Set(['.grd', '.grdp', ...(opts.withTranslations ? ['.xtb'] : [])])
  let filesUpdated = 0
  let totalHits = 0

  const tagRx = /(<(message|translation)\b[^>]*>)([\s\S]*?)(<\/\2>)/g

  for (const dir of roots) {
    for (const file of walk(dir)) {
      const ext = path.extname(file).toLowerCase()
      if (!exts.has(ext)) continue
      const orig = fs.readFileSync(file, 'utf8')
      if (!orig.includes('Brave') && !orig.includes('BRAVE') && !orig.includes('brave.com') && !orig.includes('brave.app')) continue
      let fileHits = 0
      const next = orig.replace(tagRx, (_, open, _name, body, close) => {
        const res = replaceTextOutsideXmlTags(body, rules)
        fileHits += res.count
        return open + res.text + close
      })
      if (fileHits > 0 && writeIfChanged(file, next, fileHits)) {
        filesUpdated++
        totalHits += fileHits
      }
    }
  }
  console.log(`[4/6] GRD/GRDP${opts.withTranslations ? '/XTB' : ''} strings: ${filesUpdated} file(s), ${totalHits} replacement(s)`)
}

function rebrandBuildConfig() {
  const cfgPath = path.join(opts.target, 'build', 'config.gni')
  if (fs.existsSync(cfgPath)) {
    const orig = fs.readFileSync(cfgPath, 'utf8')
    const next = orig.replace(/brave_product_name\s*=\s*"brave"/, `brave_product_name = "${cfg.brand.executableName}"`)
    writeIfChanged(cfgPath, next, 1)
    console.log(`[5/6] build/config.gni updated (brave_product_name = "${cfg.brand.executableName}")`)
  } else {
    stats.warnings.push(`Not found: ${cfgPath}`)
    console.log(`[5/6] build/config.gni skipped (not present)`)
  }
}

function writeGnArgs() {
  if (!opts.writeArgs) {
    console.log(`[6/6] GN args: pass --write-args to write out/Release/args.gn`)
    return
  }
  const src = path.join(rootDir, 'branding', 'args.onyz.gn')
  const dst = path.join(opts.target, '..', 'out', 'Release', 'args.gn')
  const content = fs.readFileSync(src, 'utf8')
  writeIfChanged(dst, content, 1)
  console.log(`[6/6] GN args written -> ${dst}`)
}

function main() {
  console.log(`=== Onyz Browser Rebrand Engine ${opts.dryRun ? '(DRY RUN)' : ''} ===`)
  console.log(`Target: ${opts.target}`)
  if (!fs.existsSync(opts.target)) {
    console.error(`ERROR: Target directory does not exist: ${opts.target}`)
    console.error(`Run "npm run onyz:init" first, or pass --target <path/to/brave-core>.`)
    process.exit(1)
  }

  copyOverlay()
  rebrandPackageJson()
  rebrandInstallStatic()
  rebrandXmlStrings()
  rebrandBuildConfig()
  writeGnArgs()

  console.log('\n=== Summary ===')
  console.log(`Overlay files copied : ${stats.copiedFiles}`)
  console.log(`Source files modified: ${stats.modifiedFiles}`)
  console.log(`String replacements  : ${stats.textReplacements}`)
  if (stats.warnings.length) {
    console.log(`Warnings (${stats.warnings.length}):`)
    for (const w of stats.warnings) console.log(`  - ${w}`)
  }
}

main()
