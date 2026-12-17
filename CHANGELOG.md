# Changelog

## 1.0.0 — 2026-12-17
- Initial fork and rebrand from upstream `brave/brave-browser` / `brave/brave-core` `v1.103.48` (Chromium `160.0.8195.60`).
- Added full Onyz Browser branding asset suite (`74` files): `BRANDING*` metadata, multi-resolution Windows `.ico` icons (Stable, Beta, Dev, Nightly, Development, Incognito, HTML/PDF document icons), Windows Start Menu VisualElements tiles, Linux PNGs, macOS `.icns`, SVG logo, and 1x/2x wordmarks.
- Added safe, idempotent `scripts/rebrand-to-onyz.mjs` engine targeting `brave-core` strings (`.grd`/`.grdp`/`.xtb`), `package.json`, `build/config.gni`, and Windows `install_static` (`OnyzSoftware\Onyz-Browser`, fresh unique App GUIDs, ProgIDs `OnyzHTML`/`OnyzPDF`, and sandbox SID prefix for side-by-side install alongside Brave).
- Added verified `branding/args.onyz.gn` build configuration (clean defaults: Rewards, Wallet, VPN, News, Talk disabled; Shields, AI Chat, Tor, Widevine enabled; `brave_product_name = "onyz"`).
- Built native Win64 frameless dark-mode Windows installer (`installer/windows-dark/` -> `releases/OnyzBrowserSetup.exe`) in pure Go + Win32/DWMAPI, supporting online release download with SHA-256 verification, offline `.zip` installation, silent CLI flags, custom install directory picker, shortcut creation, and clean uninstallation.
- Added dark-themed NSIS offline installer script (`installer/nsis/onyz-setup.nsi`) and custom wizard/header BMPs.
- Added GitHub Actions Windows build workflow (`.github/workflows/build-windows.yml`) and release packaging script (`scripts/package-release.ps1`).
