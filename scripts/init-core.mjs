#!/usr/bin/env node
/**
 * Initializes the upstream brave-core repository (pinned to brand.config.json's
 * upstreamBraveVersion) inside ./src/brave and syncs Chromium + depot_tools.
 *
 * Note: brave/brave-browser now holds issues/releases/wiki only; all browser
 * source code lives in https://github.com/brave/brave-core.
 *
 * Requirements:
 *   - Windows 10/11 x64 (or macOS/Linux for host builds)
 *   - 120 GB+ free disk space (NVMe SSD strongly recommended)
 *   - 16 GB+ RAM (32 GB recommended for Release LTO)
 *   - Node >= 26.13.1 & pnpm >= 11.28.11 (or brave-core's devEngines)
 *   - Visual Studio 2022 with Desktop C++ + Windows 11 SDK + Debugging Tools
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const cfg = JSON.parse(fs.readFileSync(path.join(rootDir, 'brand.config.json'), 'utf8'))

const args = new Set(process.argv.slice(2))
const skipSync = args.has('--skip-sync')
const tag = `v${cfg.brand.upstreamBraveVersion}`
const braveCoreDir = path.join(rootDir, 'workspace', 'src', 'brave')

function run(cmd, cmdArgs, cwd) {
  console.log(`\n> ${cmd} ${cmdArgs.join(' ')}`)
  execFileSync(cmd, cmdArgs, { cwd, stdio: 'inherit' })
}

console.log(`=== Onyz Browser Core Init (brave-core ${tag} / Chromium ${cfg.brand.upstreamChromiumVersion}) ===`)

if (!fs.existsSync(braveCoreDir)) {
  fs.mkdirSync(path.dirname(braveCoreDir), { recursive: true })
  try {
    run(
      'git',
      ['clone', '--depth', '1', '--branch', tag, 'https://github.com/brave/brave-core.git', braveCoreDir],
      rootDir,
    )
  } catch {
    console.warn(`Tag ${tag} not found yet; cloning master instead...`)
    run(
      'git',
      ['clone', '--depth', '1', 'https://github.com/brave/brave-core.git', braveCoreDir],
      rootDir,
    )
  }
} else {
  console.log(`brave-core already exists at ${braveCoreDir}`)
}

if (skipSync) {
  console.log('Skipping Chromium sync (--skip-sync).')
  process.exit(0)
}

const pm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
run(pm, ['run', 'init'], braveCoreDir)

console.log('\nCore initialized! Next step: node scripts/rebrand-to-onyz.mjs')
