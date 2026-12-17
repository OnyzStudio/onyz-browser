# Packages a compiled brave-core Windows Release build into OnyzBrowser-<version>-win64.zip,
# generates SHA256SUMS.txt, and stamps OnyzBrowserSetup.exe with the version + SHA-256 + URL.
#
# Usage (from onyz-browser root on Windows):
#   .\scripts\package-release.ps1 -OutDir .\workspace\src\out\Release

param(
  [string]$OutDir = ".\workspace\src\out\Release",
  [string]$ReleaseDir = ".\releases",
  [string]$DownloadBaseUrl = ""
)

$ErrorActionPreference = "Stop"
$Root = Resolve-Path (Join-Path $PSScriptRoot "..")
$Cfg = Get-Content (Join-Path $Root "brand.config.json") -Raw | ConvertFrom-Json
$Version = $Cfg.brand.version

if (-not (Test-Path $OutDir)) {
  throw "Build output directory not found: $OutDir"
}

$ExePath = Join-Path $OutDir "onyz.exe"
if (-not (Test-Path $ExePath)) {
  $Fallback = Join-Path $OutDir "brave.exe"
  if (Test-Path $Fallback) {
    Copy-Item $Fallback $ExePath -Force
    Write-Host "Copied brave.exe -> onyz.exe"
  } else {
    throw "Neither onyz.exe nor brave.exe was found in $OutDir"
  }
}

$Stage = Join-Path $ReleaseDir "stage-win64"
if (Test-Path $Stage) { Remove-Item $Stage -Recurse -Force }
New-Item -ItemType Directory -Path $Stage -Force | Out-Null

# Collect essential runtime payload (exclude giant .pdb / obj / gen / test binaries)
$IncludePatterns = @(
  "onyz.exe",
  "chrome_elf.dll",
  "chrome.dll",
  "chrome_pwa_launcher.exe",
  "chrome_proxy.exe",
  "notification_helper.exe",
  "d3dcompiler_47.dll",
  "dxcompiler.dll",
  "dxil.dll",
  "libEGL.dll",
  "libGLESv2.dll",
  "vk_swiftshader.dll",
  "vk_swiftshader_icd.json",
  "vulkan-1.dll",
  "*.pak",
  "*.dat",
  "*.bin",
  "*.manifest",
  "VisualElementsManifest.xml"
)

foreach ($pat in $IncludePatterns) {
  Get-ChildItem -Path $OutDir -Filter $pat -File -ErrorAction SilentlyContinue | ForEach-Object {
    Copy-Item $_.FullName $Stage -Force
  }
}

foreach ($dir in @("locales", "MEIPreload", "WidevineCdm", "VisualElements", "resources")) {
  $srcDir = Join-Path $OutDir $dir
  if (Test-Path $srcDir) {
    Copy-Item $srcDir (Join-Path $Stage $dir) -Recurse -Force
  }
}

# Copy VisualElements tiles from branding if missing
$VeDir = Join-Path $Stage "VisualElements"
New-Item -ItemType Directory -Path $VeDir -Force | Out-Null
Copy-Item (Join-Path $Root "branding\app\theme\brave\win\tiles\Logo.png") (Join-Path $VeDir "Logo.png") -Force
Copy-Item (Join-Path $Root "branding\app\theme\brave\win\tiles\SmallLogo.png") (Join-Path $VeDir "SmallLogo.png") -Force

$ZipName = "OnyzBrowser-$Version-win64.zip"
$ZipPath = Join-Path $ReleaseDir $ZipName
if (Test-Path $ZipPath) { Remove-Item $ZipPath -Force }

Write-Host "Compressing $ZipName ..."
Compress-Archive -Path "$Stage\*" -DestinationPath $ZipPath -CompressionLevel Optimal
Remove-Item $Stage -Recurse -Force

$ZipHash = (Get-FileHash $ZipPath -Algorithm SHA256).Hash.ToLower()
Write-Host "Archive SHA-256: $ZipHash"

# Rebuild dark native Windows installer stamped with this archive's exact SHA-256 and URL
$ArchiveUrl = if ($DownloadBaseUrl) { "$DownloadBaseUrl/$ZipName" } else { $Cfg.brand.windowsArchiveUrl }
$InstallerSrc = Join-Path $Root "installer\windows-dark"
$SetupOut = Join-Path $ReleaseDir "OnyzBrowserSetup.exe"

if (Get-Command go -ErrorAction SilentlyContinue) {
  Push-Location $InstallerSrc
  try {
    $env:GOOS = "windows"
    $env:GOARCH = "amd64"
    $env:CGO_ENABLED = "0"
    $ld = "-s -w -H=windowsgui -X main.Version=$Version -X main.ReleaseURL=$ArchiveUrl -X main.ExpectedSHA256=$ZipHash"
    go build -trimpath -ldflags="$ld" -o (Resolve-Path $ReleaseDir | ForEach-Object { Join-Path $_ "OnyzBrowserSetup.exe" }) .
    Write-Host "Built stamped OnyzBrowserSetup.exe -> $SetupOut"
  } finally {
    Pop-Location
  }
} else {
  Write-Warning "Go not installed; skipping OnyzBrowserSetup.exe rebuild."
}

# Write SHA256SUMS.txt
$Sums = @("$ZipHash  $ZipName")
if (Test-Path $SetupOut) {
  $SetupHash = (Get-FileHash $SetupOut -Algorithm SHA256).Hash.ToLower()
  $Sums += "$SetupHash  OnyzBrowserSetup.exe"
}
$Sums | Set-Content (Join-Path $ReleaseDir "SHA256SUMS.txt") -Encoding ascii
Write-Host "Done! Release artifacts ready in $ReleaseDir"
