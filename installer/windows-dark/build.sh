#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$DIR/../.." && pwd)"
OUT_DIR="$ROOT/releases"
mkdir -p "$OUT_DIR"

VERSION="${VERSION:-1.0.0}"
RELEASE_URL="${RELEASE_URL:-https://github.com/OnyzStudio/onyz-browser/releases/download/v${VERSION}/OnyzBrowser-${VERSION}-win64.zip}"
EXPECTED_SHA256="${EXPECTED_SHA256:-32011702b6a260531ba53b2d549d4152f66293bede85a60fd5825cea2e94a681}"

cd "$DIR"

# Regenerate Windows PE resource if go-winres is installed and .syso is missing
if [[ ! -f rsrc_windows_amd64.syso ]]; then
  if command -v go-winres >/dev/null 2>&1; then
    go-winres make --in winres/winres.json --arch amd64
  elif [[ -x /tmp/gobin/go-winres ]]; then
    /tmp/gobin/go-winres make --in winres/winres.json --arch amd64
  else
    echo "Warning: rsrc_windows_amd64.syso missing and go-winres not found; icon/manifest will be omitted."
  fi
fi

LDFLAGS="-s -w -H=windowsgui -X main.Version=${VERSION} -X main.ReleaseURL=${RELEASE_URL} -X main.ExpectedSHA256=${EXPECTED_SHA256}"

echo "Building OnyzBrowserSetup.exe (windows/amd64, v${VERSION})..."
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="$LDFLAGS" -o "$OUT_DIR/OnyzBrowserSetup.exe" .

sha256sum "$OUT_DIR/OnyzBrowserSetup.exe" | awk '{print $1 "  OnyzBrowserSetup.exe"}' > "$OUT_DIR/OnyzBrowserSetup.exe.sha256"

echo "Built: $OUT_DIR/OnyzBrowserSetup.exe ($(du -h "$OUT_DIR/OnyzBrowserSetup.exe" | cut -f1))"
cat "$OUT_DIR/OnyzBrowserSetup.exe.sha256"
