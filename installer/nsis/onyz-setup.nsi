; Onyz Browser — Offline Dark-Themed Windows Installer (NSIS 3 + MUI2)
; Use this script when you want a single standalone offline installer that embeds
; the entire compiled Onyz Browser payload (~110-140 MB).
;
; For the sleek frameless dark online/stub + offline-ZIP installer, see:
;   ../windows-dark/ (compiled to releases/OnyzBrowserSetup.exe)
;
; Build on Windows:
;   makensis /DPAYLOAD_DIR=..\..\releases\stage-win64 /DAPP_VERSION=1.0.0 onyz-setup.nsi

Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"
!include "nsDialogs.nsh"

!ifndef APP_VERSION
  !define APP_VERSION "1.0.0"
!endif
!ifndef PAYLOAD_DIR
  !define PAYLOAD_DIR "..\..\releases\stage-win64"
!endif

!define APP_NAME "Onyz Browser"
!define APP_SHORT "Onyz"
!define APP_COMPANY "Onyz Software"
!define APP_EXE "onyz.exe"
!define APP_REG_KEY "Software\OnyzSoftware\Onyz-Browser"
!define APP_UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\OnyzBrowser"
!define APP_ICON "..\..\branding\app\theme\brave\win\brave.ico"

Name "${APP_NAME} ${APP_VERSION}"
OutFile "..\..\releases\OnyzBrowserOfflineSetup-${APP_VERSION}-x64.exe"
InstallDir "$LOCALAPPDATA\OnyzSoftware\Onyz-Browser\Application"
InstallDirRegKey HKCU "${APP_REG_KEY}" "InstallDir"
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor /SOLID lzma
SetCompressorDictSize 64

; Version metadata
VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "CompanyName" "${APP_COMPANY}"
VIAddVersionKey "FileDescription" "${APP_NAME} Offline Installer"
VIAddVersionKey "FileVersion" "${APP_VERSION}"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"
VIAddVersionKey "LegalCopyright" "Copyright 2026 Onyz Software (MPL-2.0)"

; Dark palette & branding assets
!define MUI_ICON "${APP_ICON}"
!define MUI_UNICON "${APP_ICON}"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "header-dark.bmp"
!define MUI_HEADERIMAGE_UNBITMAP "header-dark.bmp"
!define MUI_WELCOMEFINISHPAGE_BITMAP "wizard-dark.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "wizard-dark.bmp"
!define MUI_BGCOLOR "0B0C10"
!define MUI_TEXTCOLOR "F4F6FB"
!define MUI_INSTFILESPAGE_COLORS "F4F6FB 0B0C10"
!define MUI_LICENSEPAGE_BGCOLOR "12141B"
!define MUI_ABORTWARNING

!define MUI_WELCOMEPAGE_TITLE "Welcome to ${APP_NAME}"
!define MUI_WELCOMEPAGE_TEXT "Fast, private, obsidian-dark browsing built on Brave Core (Chromium 160) with zero trackers by default.$\r$\n$\r$\nThis setup will install ${APP_NAME} ${APP_VERSION} for the current Windows user without requiring administrator privileges."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Launch ${APP_NAME}"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "..\..\LICENSE"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

; Enable Windows 10/11 dark title bar via DwmSetWindowAttribute
Function .onGUIInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "${APP_NAME} requires 64-bit Windows 10 or Windows 11."
    Abort
  ${EndIf}
  System::Call "dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)"
  SetCtlColors $HWNDPARENT 0xF4F6FB 0x0B0C10
FunctionEnd

Section "Install ${APP_NAME}" SecMain
  SectionIn RO
  SetOutPath "$INSTDIR"
  File /r "${PAYLOAD_DIR}\*.*"

  ; Start Menu & Desktop shortcuts
  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  CreateShortCut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
  CreateShortCut "$SMPROGRAMS\${APP_NAME}\Uninstall ${APP_NAME}.lnk" "$INSTDIR\uninstall.exe"
  CreateShortCut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0

  ; Write uninstaller & Add/Remove Programs metadata
  WriteUninstaller "$INSTDIR\uninstall.exe"
  WriteRegStr HKCU "${APP_REG_KEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${APP_UNINST_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${APP_UNINST_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${APP_UNINST_KEY}" "Publisher" "${APP_COMPANY}"
  WriteRegStr HKCU "${APP_UNINST_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKCU "${APP_UNINST_KEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKCU "${APP_UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegDWORD HKCU "${APP_UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${APP_UNINST_KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\${APP_NAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APP_NAME}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${APP_UNINST_KEY}"
  DeleteRegKey HKCU "${APP_REG_KEY}"
SectionEnd
