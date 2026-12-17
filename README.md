<p align="center">
  <img src="./branding/app/theme/brave/product_logo_128.png" alt="Onyz Browser" width="96" />
</p>

<h1 align="center">Onyz Browser</h1>

<p align="center">
  Fast, private, obsidian-dark desktop browser forked from <strong>Brave</strong> (<code>v1.103.48</code> / Chromium <code>160.0.8195.60</code>), featuring a complete rebrand pipeline, custom visual identity, and a native dark-mode Windows installer.
</p>

<p align="center">
  <a href="https://onyzstudio.github.io/onyz-browser/"><strong>Website</strong></a> ·
  <a href="https://github.com/OnyzStudio/onyz-browser/releases/latest"><strong>Latest Release (v1.0.0)</strong></a> ·
  <a href="./BUILD_WINDOWS.md"><strong>Build Guide</strong></a> ·
  <a href="https://github.com/OnyzStudio/onyz-browser/issues"><strong>Issues</strong></a>
</p>

<p align="center">
  <a href="https://github.com/OnyzStudio/onyz-browser/actions/workflows/verify-rebrand.yml"><img src="https://github.com/OnyzStudio/onyz-browser/actions/workflows/verify-rebrand.yml/badge.svg" alt="Verify Branding & Dark Installer" /></a>
  <a href="https://github.com/OnyzStudio/onyz-browser/releases/latest"><img src="https://img.shields.io/github/v/release/OnyzStudio/onyz-browser?color=ff683b&label=release" alt="Release" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MPL--2.0-7b3fe4" alt="MPL-2.0 License" /></a>
</p>

> **Upstream note:** `brave/brave-browser` only holds issues, releases, and wiki pages; the actual browser source code resides in `brave/brave-core`. This repository contains the rebranded fork wrapper, verified `brave-core` overlay assets, automated rebrand engine, Windows dark installer source & binary, and CI workflows.

## What's Included

| Path | Description |
| --- | --- |
| `brand.config.json` | Single source of truth for brand name, company, domain, release URL, colors, feature flags, and unique Windows GUIDs. |
| `branding/` | Complete `brave-core` v1.103.48 overlay (`74` files): `BRANDING*`, `.ico`, `.icns`, `.png`, `.svg`, Windows tiles, wordmarks, and `args.onyz.gn`. |
| `scripts/generate-assets.py` | Regenerates every icon, channel variant, `.ico`, `.icns`, tile, wordmark, and NSIS bitmap from `branding/source/onyz-logo-original.png`. |
| `scripts/init-core.mjs` | Clones pinned `brave/brave-core` (`v1.103.48`) and initializes Chromium + `depot_tools`. |
| `scripts/rebrand-to-onyz.mjs` | Safe, idempotent rebrand script: copies overlay, updates `package.json`, `build/config.gni`, Windows `install_static` identifiers, and `.grd`/`.grdp`/`.xtb` visible UI text without breaking C++ includes or XML IDs. |
| `scripts/package-release.ps1` | Packages compiled Windows `Release` output into `OnyzBrowser-<ver>-win64.zip`, generates `SHA256SUMS.txt`, and stamps `OnyzBrowserSetup.exe`. |
| `installer/windows-dark/` | Native Win64 frameless dark-mode GUI installer (`OnyzBrowserSetup.exe`) written in pure Go + Win32/DWMAPI (supports online download + SHA-256 verification, offline ZIP auto-detect/picker, silent CLI install, and built-in uninstaller). |
| `installer/nsis/` | Dark-themed NSIS 3 script + custom sidebar/header BMPs for single-file offline bundling. |
| `releases/OnyzBrowserSetup.exe` | Pre-compiled standalone 64-bit Windows dark installer (with embedded Onyz icon & PerMonitorV2 DPI manifest). |
| `.github/workflows/build-windows.yml` | Automated GitHub Actions workflow to build, package, and publish Windows releases. |

## Quick Start (Building Onyz Browser on Windows)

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
