# Building Onyz Browser for Windows (x64)

Onyz Browser is based on **brave-core `v1.103.48`** and **Chromium `160.0.8195.60`**. Compiling Chromium from source requires a real Windows workstation or large CI runner.

## 1. Hardware & Software Requirements

- **OS:** Windows 10 (21H2+) or Windows 11, 64-bit
- **CPU:** 8+ cores recommended (16+ cores significantly faster)
- **RAM:** 16 GB minimum, **32 GB recommended** for Release/LTO builds
- **Disk:** **120–150 GB free** on an NTFS NVMe SSD
- **Tools:**
  - **Git for Windows** (with `core.longpaths = true` and `core.autocrlf = false`)
  - **Node.js** `26.13.x` and **pnpm** `11.28.x` (matching `brave-core`'s `devEngines`)
  - **Visual Studio 2022** (Community/Pro/Enterprise) with:
    - *Desktop development with C++*
    - *MSVC v143 - VS 2022 C++ x64/x86 build tools*
    - *Windows 11 SDK* (including **Debugging Tools for Windows** via Modify -> Individual components / SDK installer)
  - **Go 1.24+** (optional — only needed to rebuild `OnyzBrowserSetup.exe`)
  - **Python 3.11+ & Pillow/NumPy** (optional — only needed if regenerating icons from a new logo)
  - **NSIS 3** (optional — only needed for a single-file offline `.exe`)

## 2. Configure Git & Clone

```powershell
git config --global core.longpaths true
git config --global core.autocrlf false
```

Enable Windows **Developer Mode** (Settings -> System -> For developers) so symlinks work without elevation.

## 3. Sync `brave-core` & Chromium

From the root of `onyz-browser`:

```powershell
npm run onyz:init
```

This downloads `brave-core` `v1.103.48`, installs `depot_tools`, and syncs Chromium `160.0.8195.60`. Expect **30–60 GB** of network transfer depending on history/artifacts.

## 4. Apply the Onyz Browser Rebrand

```powershell
# Preview changes without writing:
npm run onyz:rebrand:dry-run

# Apply branding (English strings + all 74 icons/BRANDING files + Windows GUIDs + args.gn):
npm run onyz:rebrand

# Or also update localized .xtb translation files:
npm run onyz:rebrand:all-locales
```

### Customizing Feature Flags

Edit `branding/args.onyz.gn` before building (e.g., flip `enable_brave_wallet = true` or `enable_ai_chat = false`).

## 5. Compile Release Build

```powershell
cd workspace\src\brave
pnpm run build -- Release --target_arch=x64
```

First compile takes roughly **1.5–4 hours** on a 16-core machine (incremental builds take minutes). Output appears in `workspace\src\out\Release\`.

## 6. Package & Build the Dark Windows Installer

Return to the repository root and run:

```powershell
.\scripts\package-release.ps1 `
  -OutDir .\workspace\src\out\Release `
  -DownloadBaseUrl "https://github.com/OnyzStudio/onyz-browser/releases/download/v1.0.0"
```

This outputs into `.\releases\`:
- `OnyzBrowser-1.0.0-win64.zip` — upload to your GitHub Release or CDN
- `OnyzBrowserSetup.exe` — dark native Windows installer stamped with your release URL and SHA-256
- `SHA256SUMS.txt` — verification checksums

### Optional: Single-File Offline NSIS Installer

Extract `OnyzBrowser-1.0.0-win64.zip` to `releases\stage-win64`, then run:

```powershell
makensis /DPAYLOAD_DIR=..\..\releases\stage-win64 /DAPP_VERSION=1.0.0 installer\nsis\onyz-setup.nsi
```

## 7. Code Signing (Recommended for Production)

Unsigned `.exe` files trigger Windows SmartScreen ("Windows protected your PC"). For public distribution, sign `onyz.exe`, `chrome.dll`, and `OnyzBrowserSetup.exe` with an EV or Azure Trusted Signing certificate using `signtool.exe`.
