<p align="center">
  <img src="./branding/app/theme/brave/product_logo_128.png" alt="Onyz Browser" width="96" />
</p>

<h1 align="center">Onyz Browser</h1>

<p align="center">
  Fast, private, obsidian-dark Chromium desktop browser for Windows — ships with a ready-to-install <strong>Onyz Desktop Edition</strong> (Electron <code>45.8.1</code> / Chromium <code>156.0.8078.157</code> + real EasyList &amp; EasyPrivacy Shields), a native dark-mode Windows installer, and the full <strong>Brave Core</strong> (<code>v1.103.48</code> / Chromium <code>160.0.8195.60</code>) C++ rebrand fork for workstation builds.
</p>

<p align="center">
  <a href="https://onyzstudio.github.io/onyz-browser/"><strong>Website</strong></a> ·
  <a href="https://github.com/OnyzStudio/onyz-browser/releases/latest"><strong>Latest Release (v1.0.0)</strong></a> ·
  <a href="./BUILD_WINDOWS.md"><strong>Build Guide</strong></a> ·
  <a href="https://github.com/OnyzStudio/onyz-browser/issues"><strong>Issues</strong></a>
</p>

<p align="center">
  <a href="https://github.com/OnyzStudio/onyz-browser/actions/workflows/build-desktop-windows.yml"><img src="https://github.com/OnyzStudio/onyz-browser/actions/workflows/build-desktop-windows.yml/badge.svg" alt="Build Onyz Desktop (Windows x64)" /></a>
  <a href="https://github.com/OnyzStudio/onyz-browser/actions/workflows/verify-rebrand.yml"><img src="https://github.com/OnyzStudio/onyz-browser/actions/workflows/verify-rebrand.yml/badge.svg" alt="Verify Branding & Dark Installer" /></a>
  <a href="https://github.com/OnyzStudio/onyz-browser/releases/latest"><img src="https://img.shields.io/github/v/release/OnyzStudio/onyz-browser?color=ff683b&label=release" alt="Release" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MPL--2.0-7b3fe4" alt="MPL-2.0 License" /></a>
</p>

## Two Editions in One Repository

| Edition | Engine | Chrome Web Store Extensions | How to Get It |
| --- | --- | --- | --- |
| **Onyz Desktop Edition** (`desktop-app/`) — *ready now* | Chromium `156.0.8078.157` via Electron `45.8.1` + `@ghostery/adblocker` (EasyList & EasyPrivacy) | Not supported | Download [`OnyzBrowserSetup.exe`](https://github.com/OnyzStudio/onyz-browser/releases/download/v1.0.0/OnyzBrowserSetup.exe) (installs `OnyzBrowser-1.0.0-win64.zip` automatically) or built via `.github/workflows/build-desktop-windows.yml`. |
| **Full `brave-core` Fork** (`branding/`, `scripts/`) | Brave Core `v1.103.48` / Chromium `160.0.8195.60` (C++ native + Rust Shields + Tor) | Supported | Compile on a Windows workstation (16–32 GB RAM, ~120 GB disk, VS 2022) — see [BUILD_WINDOWS.md](./BUILD_WINDOWS.md) — then pass the ZIP to `OnyzBrowserSetup.exe --offline`. |

> **Why both?** Compiling full `brave-core` + Chromium 160 exceeds free GitHub-hosted runner disk/time limits, so Release `v1.0.0` ships the verified **Onyz Desktop Edition** (`OnyzBrowser-1.0.0-win64.zip`) for immediate one-click installation, while preserving the complete `brave-core` `v1.103.48` rebrand pipeline in this repo.

## What's Included

| Path | Description |
| --- | --- |
| `desktop-app/` | Ready-to-run obsidian-dark Chromium desktop browser (`onyz.exe`) using Electron `45.8.1` + `WebContentsView`, pre-baked EasyList + EasyPrivacy Shields (`shields-engine.bin`), HTTPS upgrade, `DNT`/`Sec-GPC`, bookmarks, history, downloads, find-in-page, isolated private windows, DevTools, and `onyz://*` internal pages. |
| `brand.config.json` | Single source of truth for brand name, company, domain, release URL, colors, feature flags, and unique Windows GUIDs. |
| `branding/` | Complete `brave-core` v1.103.48 overlay (`74` files): `BRANDING*`, `.ico`, `.icns`, `.png`, `.svg`, Windows tiles, wordmarks, and `args.onyz.gn`. |
| `scripts/generate-assets.py` | Regenerates every icon, channel variant, `.ico`, `.icns`, tile, wordmark, and NSIS bitmap from `branding/source/onyz-logo-original.png`. |
| `scripts/init-core.mjs` | Clones pinned `brave/brave-core` (`v1.103.48`) and initializes Chromium + `depot_tools`. |
| `scripts/rebrand-to-onyz.mjs` | Safe, idempotent rebrand script: copies overlay, updates `package.json`, `build/config.gni`, Windows `install_static` identifiers, and `.grd`/`.grdp`/`.xtb` visible UI text without breaking C++ includes or XML IDs. |
| `scripts/package-release.ps1` | Packages compiled Windows `Release` output into `OnyzBrowser-<ver>-win64.zip`, generates `SHA256SUMS.txt`, and stamps `OnyzBrowserSetup.exe`. |
| `installer/windows-dark/` | Native Win64 frameless dark-mode GUI installer (`OnyzBrowserSetup.exe`) written in pure Go + Win32/DWMAPI (supports online download + SHA-256 verification, offline ZIP auto-detect/picker, silent CLI install, and built-in uninstaller). |
| `installer/nsis/` | Dark-themed NSIS 3 script + custom sidebar/header BMPs for single-file offline bundling. |
| `.github/workflows/build-desktop-windows.yml` | Builds, tests, bundles EasyList+EasyPrivacy, zips `onyz.exe` at root, and attaches `OnyzBrowser-1.0.0-win64.zip` on `windows-latest`. |
| `.github/workflows/build-windows.yml` | Self-hosted Windows x64 workflow for full `brave-core` C++ builds. |

## Quick Start (Full `brave-core` C++ Build on Windows)

See **[BUILD_WINDOWS.md](./BUILD_WINDOWS.md)** for full prerequisites (Windows 10/11 x64, VS 2022, 120 GB disk, 16–32 GB RAM) and step-by-step instructions.

```powershell
# 1. Clone brave-core v1.103.48 & sync Chromium 160
npm run onyz:init

# 2. Apply Onyz Browser branding, icons, strings, Windows GUIDs & args.gn
npm run onyz:rebrand:all-locales

# 3. Compile Windows x64 Release build
cd workspace\src\brave
pnpm run build -- Release --target_arch=x64

# 4. Package OnyzBrowser-1.0.0-win64.zip + stamped dark OnyzBrowserSetup.exe
cd ..\..\..
.\scripts\package-release.ps1
```

## Installing with `OnyzBrowserSetup.exe`

- **Online mode (default):** Downloads `OnyzBrowser-1.0.0-win64.zip` from the configured GitHub Release URL, verifies SHA-256 (when stamped), extracts to `%LOCALAPPDATA%\OnyzSoftware\Onyz-Browser\Application`, and registers shortcuts + Windows Uninstall entry.
- **Offline mode:** Place `OnyzBrowser-1.0.0-win64.zip` next to `OnyzBrowserSetup.exe` (or browse to it in the installer UI / pass `--offline path\to\archive.zip`).
- **Silent mode:** `OnyzBrowserSetup.exe --silent --offline OnyzBrowser-1.0.0-win64.zip`
- **Uninstall:** Run `OnyzBrowserSetup.exe --uninstall` or remove **Onyz Browser** from Windows Settings -> Apps.

## Updating Your Release URL / Domain

Edit `brand.config.json` (`websiteUrl`, `repositoryUrl`, `windowsArchiveUrl`), then rebuild the installer:

```bash
RELEASE_URL="https://github.com/OnyzStudio/onyz-browser/releases/download/v1.0.0/OnyzBrowser-1.0.0-win64.zip" \
EXPECTED_SHA256="<sha256-of-zip>" \
npm run onyz:installer
```

## License

MPL-2.0 — see [LICENSE](./LICENSE) and [NOTICE](./NOTICE).
