//go:build windows

package main

import (
	"context"
	"fmt"
	"image"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"github.com/onyz-browser/onyz-installer/engine"
	"github.com/onyz-browser/onyz-installer/ui"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

var (
	modUser32   = windows.NewLazySystemDLL("user32.dll")
	modKernel32 = windows.NewLazySystemDLL("kernel32.dll")
	modGdi32    = windows.NewLazySystemDLL("gdi32.dll")
	modDwmApi   = windows.NewLazySystemDLL("dwmapi.dll")
	modShell32  = windows.NewLazySystemDLL("shell32.dll")
	modOle32    = windows.NewLazySystemDLL("ole32.dll")
	modComDlg32 = windows.NewLazySystemDLL("comdlg32.dll")

	procRegisterClassExW            = modUser32.NewProc("RegisterClassExW")
	procCreateWindowExW             = modUser32.NewProc("CreateWindowExW")
	procShowWindow                  = modUser32.NewProc("ShowWindow")
	procUpdateWindow                = modUser32.NewProc("UpdateWindow")
	procDefWindowProcW              = modUser32.NewProc("DefWindowProcW")
	procGetMessageW                 = modUser32.NewProc("GetMessageW")
	procTranslateMessage            = modUser32.NewProc("TranslateMessage")
	procDispatchMessageW            = modUser32.NewProc("DispatchMessageW")
	procPostQuitMessage             = modUser32.NewProc("PostQuitMessage")
	procPostMessageW                = modUser32.NewProc("PostMessageW")
	procSendMessageW                = modUser32.NewProc("SendMessageW")
	procInvalidateRect              = modUser32.NewProc("InvalidateRect")
	procBeginPaint                  = modUser32.NewProc("BeginPaint")
	procEndPaint                    = modUser32.NewProc("EndPaint")
	procLoadCursorW                 = modUser32.NewProc("LoadCursorW")
	procSetCursor                   = modUser32.NewProc("SetCursor")
	procLoadIconW                   = modUser32.NewProc("LoadIconW")
	procGetSystemMetrics            = modUser32.NewProc("GetSystemMetrics")
	procReleaseCapture              = modUser32.NewProc("ReleaseCapture")
	procSetTimer                    = modUser32.NewProc("SetTimer")
	procKillTimer                   = modUser32.NewProc("KillTimer")
	procTrackMouseEvent             = modUser32.NewProc("TrackMouseEvent")
	procGetDpiForWindow             = modUser32.NewProc("GetDpiForWindow")
	procSetProcessDpiAwarenessCtx   = modUser32.NewProc("SetProcessDpiAwarenessContext")
	procGetModuleHandleW            = modKernel32.NewProc("GetModuleHandleW")
	procSetDIBitsToDevice           = modGdi32.NewProc("SetDIBitsToDevice")
	procDwmSetWindowAttribute       = modDwmApi.NewProc("DwmSetWindowAttribute")
	procDwmExtendFrameIntoClient    = modDwmApi.NewProc("DwmExtendFrameIntoClientArea")
	procSHBrowseForFolderW          = modShell32.NewProc("SHBrowseForFolderW")
	procSHGetPathFromIDListW        = modShell32.NewProc("SHGetPathFromIDListW")
	procCoInitializeEx              = modOle32.NewProc("CoInitializeEx")
	procCoUninitialize              = modOle32.NewProc("CoUninitialize")
	procCoTaskMemFree               = modOle32.NewProc("CoTaskMemFree")
	procGetOpenFileNameW            = modComDlg32.NewProc("GetOpenFileNameW")
)

const (
	wsPopup         = 0x80000000
	wsVisible       = 0x10000000
	wsMinimizeBox   = 0x00020000
	wsExAppWindow   = 0x00040000
	csHRedraw       = 0x0002
	csVRedraw       = 0x0001
	swShow          = 5
	swMinimize      = 6
	smCxScreen      = 0
	smCyScreen      = 1
	idcArrow        = 32512
	idcHand         = 32649
	htCaption       = 2
	htClient        = 1
	biRGB           = 0
	dibRGBColors    = 0
	tmeLeave        = 0x00000002
	wmDestroy       = 0x0002
	wmPaint         = 0x000F
	wmEraseBkgnd    = 0x0014
	wmSetCursor     = 0x0020
	wmNCLButtonDown = 0x00A1
	wmTimer         = 0x0113
	wmMouseMove     = 0x0200
	wmLButtonDown   = 0x0201
	wmLButtonUp     = 0x0202
	wmMouseLeave    = 0x02A3
	wmAppRedraw     = 0x8001
	wmAppExit       = 0x8002
	bifReturnDirs   = 0x0001
	bifNewDialog    = 0x0040
	ofnFileMustExist = 0x00001000
	ofnPathMustExist = 0x00000800
	ofnNoChangeDir  = 0x00000008
)

type wndClassExW struct {
	cbSize        uint32
	style         uint32
	lpfnWndProc   uintptr
	cbClsExtra    int32
	cbWndExtra    int32
	hInstance     uintptr
	hIcon         uintptr
	hCursor       uintptr
	hbrBackground uintptr
	lpszMenuName  *uint16
	lpszClassName *uint16
	hIconSm       uintptr
}

type point struct{ x, y int32 }
type rect struct{ left, top, right, bottom int32 }

type msg struct {
	hwnd    uintptr
	message uint32
	wParam  uintptr
	lParam  uintptr
	time    uint32
	pt      point
}

type paintStruct struct {
	hdc         uintptr
	fErase      int32
	rcPaint     rect
	fRestore    int32
	fIncUpdate  int32
	rgbReserved [32]byte
}

type bitmapInfoHeader struct {
	biSize          uint32
	biWidth         int32
	biHeight        int32
	biPlanes        uint16
	biBitCount      uint16
	biCompression   uint32
	biSizeImage     uint32
	biXPelsPerMeter int32
	biYPelsPerMeter int32
	biClrUsed       uint32
	biClrImportant  uint32
}

type dwmMargins struct{ left, right, top, bottom int32 }

type trackMouseEvent struct {
	cbSize      uint32
	dwFlags     uint32
	hwndTrack   uintptr
	dwHoverTime uint32
}

type browseInfoW struct {
	hwndOwner      uintptr
	pidlRoot       uintptr
	pszDisplayName *uint16
	lpszTitle      *uint16
	ulFlags        uint32
	lpfn           uintptr
	lParam         uintptr
	iImage         int32
}

type openFileNameW struct {
	lStructSize       uint32
	hwndOwner         uintptr
	hInstance         uintptr
	lpstrFilter       *uint16
	lpstrCustomFilter *uint16
	nMaxCustFilter    uint32
	nFilterIndex      uint32
	lpstrFile         *uint16
	nMaxFile          uint32
	lpstrFileTitle    *uint16
	nMaxFileTitle     uint32
	lpstrInitialDir   *uint16
	lpstrTitle        *uint16
	flags             uint32
	nFileOffset       uint16
	nFileExtension    uint16
	lpstrDefExt       *uint16
	lCustData         uintptr
	lpfnHook          uintptr
	lpTemplateName    *uint16
	pvReserved        uintptr
	dwReserved        uint32
	flagsEx           uint32
}

const (
	regAppKey    = `Software\OnyzSoftware\Onyz-Browser`
	regUninstKey = `Software\Microsoft\Windows\CurrentVersion\Uninstall\OnyzBrowser`
)

func defaultInstallDir() string {
	if k, err := registry.OpenKey(registry.CURRENT_USER, regAppKey, registry.QUERY_VALUE); err == nil {
		if v, _, err := k.GetStringValue("InstallDir"); err == nil && v != "" {
			_ = k.Close()
			return v
		}
		_ = k.Close()
	}
	local := os.Getenv("LOCALAPPDATA")
	if local == "" {
		home, _ := os.UserHomeDir()
		local = filepath.Join(home, "AppData", "Local")
	}
	return filepath.Join(local, "OnyzSoftware", "Onyz-Browser", "Application")
}

func runSilent(installDir, offlineZip string, uninstall bool) int {
	if uninstall {
		if err := uninstallWindows(installDir); err != nil {
			return 1
		}
		return 0
	}
	st := &ui.State{Version: Version, InstallDir: installDir, OptDesktop: true, OptStartMenu: true, OptRegister: true}
	_, err := engine.Install(context.Background(), engine.Options{
		Version:        Version,
		ReleaseURL:     ReleaseURL,
		ExpectedSHA256: ExpectedSHA256,
		OfflineZip:     offlineZip,
		InstallDir:     installDir,
		ExecutableName: "onyz.exe",
		FinalizeHook: func(dir, exe string) error {
			return finalizeWindows(st, dir, exe)
		},
	})
	if err != nil {
		return 1
	}
	return 0
}

type winHost struct {
	app         *App
	hwnd        uintptr
	scale       float64
	start       time.Time
	tracking    bool
	cursorArrow uintptr
	cursorHand  uintptr
	bgraBuf     []byte
}

var activeHost *winHost

func runGUI(app *App, start time.Time) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	// Enable Per-Monitor V2 DPI awareness on Windows 10/11
	if procSetProcessDpiAwarenessCtx.Find() == nil {
		_, _, _ = procSetProcessDpiAwarenessCtx.Call(^uintptr(3)) // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
	}
	_, _, _ = procCoInitializeEx.Call(0, 0x2) // COINIT_APARTMENTTHREADED
	defer procCoUninitialize.Call()

	hInst, _, _ := procGetModuleHandleW.Call(0)
	curArrow, _, _ := procLoadCursorW.Call(0, idcArrow)
	curHand, _, _ := procLoadCursorW.Call(0, idcHand)
	hIcon, _, _ := procLoadIconW.Call(hInst, 1)

	className, _ := windows.UTF16PtrFromString("OnyzBrowserInstallerWnd")
	winTitle, _ := windows.UTF16PtrFromString("Onyz Browser Installer")

	host := &winHost{
		app:         app,
		scale:       1.0,
		start:       start,
		cursorArrow: curArrow,
		cursorHand:  curHand,
	}
	activeHost = host

	wc := wndClassExW{
		cbSize:        uint32(unsafe.Sizeof(wndClassExW{})),
		style:         csHRedraw | csVRedraw,
		lpfnWndProc:   syscall.NewCallback(wndProc),
		hInstance:     hInst,
		hIcon:         hIcon,
		hIconSm:       hIcon,
		hCursor:       curArrow,
		lpszClassName: className,
	}
	if atom, _, err := procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc))); atom == 0 {
		return fmt.Errorf("RegisterClassExW: %w", err)
	}

	// Probe DPI via desktop DC or temporary sizing; create window then refine with GetDpiForWindow
	scrW, _, _ := procGetSystemMetrics.Call(smCxScreen)
	scrH, _, _ := procGetSystemMetrics.Call(smCyScreen)
	w0 := uintptr(ui.LogicalWidth)
	h0 := uintptr(ui.LogicalHeight)
	x0 := (scrW - w0) / 2
	y0 := (scrH - h0) / 2

	hwnd, _, err := procCreateWindowExW.Call(
		wsExAppWindow,
		uintptr(unsafe.Pointer(className)),
		uintptr(unsafe.Pointer(winTitle)),
		wsPopup|wsMinimizeBox,
		x0, y0, w0, h0,
		0, 0, hInst, 0,
	)
	if hwnd == 0 {
		return fmt.Errorf("CreateWindowExW: %w", err)
	}
	host.hwnd = hwnd

	if procGetDpiForWindow.Find() == nil {
		if dpi, _, _ := procGetDpiForWindow.Call(hwnd); dpi >= 96 {
			host.scale = float64(dpi) / 96.0
		}
	}
	pw := int(math.Round(ui.LogicalWidth * host.scale))
	ph := int(math.Round(ui.LogicalHeight * host.scale))
	px := (int(scrW) - pw) / 2
	py := (int(scrH) - ph) / 2
	procSetWindowPos := modUser32.NewProc("SetWindowPos")
	_, _, _ = procSetWindowPos.Call(hwnd, 0, uintptr(px), uintptr(py), uintptr(pw), uintptr(ph), 0x0040|0x0004) // SWP_SHOWWINDOW | SWP_NOZORDER

	// Native Windows 10/11 dark mode, rounded corners, and subtle drop shadow
	if procDwmSetWindowAttribute.Find() == nil {
		dark := uint32(1)
		_, _, _ = procDwmSetWindowAttribute.Call(hwnd, 20, uintptr(unsafe.Pointer(&dark)), 4)
		round := uint32(2) // DWMWCP_ROUND
		_, _, _ = procDwmSetWindowAttribute.Call(hwnd, 33, uintptr(unsafe.Pointer(&round)), 4)
	}
	if procDwmExtendFrameIntoClient.Find() == nil {
		m := dwmMargins{0, 0, 0, 1}
		_, _, _ = procDwmExtendFrameIntoClient.Call(hwnd, uintptr(unsafe.Pointer(&m)))
	}

	app.onRedraw = func() {
		_, _, _ = procPostMessageW.Call(hwnd, wmAppRedraw, 0, 0)
	}
	app.onExit = func() {
		_, _, _ = procPostMessageW.Call(hwnd, wmAppExit, 0, 0)
	}
	app.onMin = func() {
		_, _, _ = procShowWindow.Call(hwnd, swMinimize)
	}
	app.pickDir = func(cur string) string { return browseFolder(hwnd, cur) }
	app.pickZip = func() string { return browseZipFile(hwnd) }
	app.finalize = finalizeWindows
	app.launch = func(exe string) error {
		cmd := exec.Command(exe)
		return cmd.Start()
	}
	app.uninst = uninstallWindows

	_, _, _ = procSetTimer.Call(hwnd, 1, 33, 0)
	_, _, _ = procShowWindow.Call(hwnd, swShow)
	_, _, _ = procUpdateWindow.Call(hwnd)

	var m msg
	for {
		r, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 {
			break
		}
		_, _, _ = procTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		_, _, _ = procDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
	}
	return nil
}

func lowWord(v uintptr) int16  { return int16(v & 0xFFFF) }
func highWord(v uintptr) int16 { return int16((v >> 16) & 0xFFFF) }

func wndProc(hwnd uintptr, message uint32, wParam, lParam uintptr) uintptr {
	h := activeHost
	if h == nil {
		r, _, _ := procDefWindowProcW.Call(hwnd, uintptr(message), wParam, lParam)
		return r
	}
	switch message {
	case wmEraseBkgnd:
		return 1
	case wmAppRedraw:
		_, _, _ = procInvalidateRect.Call(hwnd, 0, 0)
		return 0
	case wmAppExit:
		_, _, _ = procPostQuitMessage.Call(0)
		return 0
	case wmTimer:
		h.app.mu.Lock()
		isInst := h.app.state.Screen == ui.ScreenInstalling
		if isInst {
			h.app.state.AnimTime = time.Since(h.start).Seconds()
		}
		h.app.mu.Unlock()
		if isInst {
			_, _, _ = procInvalidateRect.Call(hwnd, 0, 0)
		}
		return 0
	case wmPaint:
		var ps paintStruct
		hdc, _, _ := procBeginPaint.Call(hwnd, uintptr(unsafe.Pointer(&ps)))
		h.app.mu.Lock()
		snap := *h.app.state
		h.app.mu.Unlock()
		img, hits := h.app.renderer.Render(&snap, h.scale)
		h.app.mu.Lock()
		h.app.hits = hits
		h.app.mu.Unlock()
		h.blit(hdc, img)
		_, _, _ = procEndPaint.Call(hwnd, uintptr(unsafe.Pointer(&ps)))
		return 0
	case wmMouseMove:
		if !h.tracking {
			tme := trackMouseEvent{
				cbSize:    uint32(unsafe.Sizeof(trackMouseEvent{})),
				dwFlags:   tmeLeave,
				hwndTrack: hwnd,
			}
			_, _, _ = procTrackMouseEvent.Call(uintptr(unsafe.Pointer(&tme)))
			h.tracking = true
		}
		lx := float64(lowWord(lParam)) / h.scale
		ly := float64(highWord(lParam)) / h.scale
		h.app.mu.Lock()
		hit := h.app.hitTest(lx, ly)
		changed := hit != h.app.state.Hover
		h.app.state.Hover = hit
		h.app.mu.Unlock()
		if changed {
			_, _, _ = procInvalidateRect.Call(hwnd, 0, 0)
		}
		return 0
	case wmMouseLeave:
		h.tracking = false
		h.app.mu.Lock()
		changed := h.app.state.Hover != ui.CtrlNone || h.app.state.Pressed != ui.CtrlNone
		h.app.state.Hover = ui.CtrlNone
		h.app.state.Pressed = ui.CtrlNone
		h.app.mu.Unlock()
		if changed {
			_, _, _ = procInvalidateRect.Call(hwnd, 0, 0)
		}
		return 0
	case wmSetCursor:
		if lowWord(lParam) == htClient {
			h.app.mu.Lock()
			hov := h.app.state.Hover
			h.app.mu.Unlock()
			if hov != ui.CtrlNone {
				_, _, _ = procSetCursor.Call(h.cursorHand)
			} else {
				_, _, _ = procSetCursor.Call(h.cursorArrow)
			}
			return 1
		}
	case wmLButtonDown:
		lx := float64(lowWord(lParam)) / h.scale
		ly := float64(highWord(lParam)) / h.scale
		h.app.mu.Lock()
		hit := h.app.hitTest(lx, ly)
		if hit != ui.CtrlNone {
			h.app.state.Pressed = hit
			h.app.mu.Unlock()
			_, _, _ = procInvalidateRect.Call(hwnd, 0, 0)
			return 0
		}
		h.app.mu.Unlock()
		if ly <= ui.TitlebarH {
			_, _, _ = procReleaseCapture.Call()
			_, _, _ = procSendMessageW.Call(hwnd, wmNCLButtonDown, htCaption, 0)
		}
		return 0
	case wmLButtonUp:
		lx := float64(lowWord(lParam)) / h.scale
		ly := float64(highWord(lParam)) / h.scale
		h.app.mu.Lock()
		pressed := h.app.state.Pressed
		h.app.state.Pressed = ui.CtrlNone
		hit := h.app.hitTest(lx, ly)
		h.app.mu.Unlock()
		if pressed != ui.CtrlNone {
			_, _, _ = procInvalidateRect.Call(hwnd, 0, 0)
			if hit == pressed {
				h.app.handleClick(hit)
			}
		}
		return 0
	case wmDestroy:
		_, _, _ = procKillTimer.Call(hwnd, 1)
		_, _, _ = procPostQuitMessage.Call(0)
		return 0
	}
	r, _, _ := procDefWindowProcW.Call(hwnd, uintptr(message), wParam, lParam)
	return r
}

func (h *winHost) blit(hdc uintptr, img *image.RGBA) {
	w, height := img.Bounds().Dx(), img.Bounds().Dy()
	n := w * height * 4
	if len(h.bgraBuf) != n {
		h.bgraBuf = make([]byte, n)
	}
	src := img.Pix
	dst := h.bgraBuf
	for i := 0; i < n; i += 4 {
		dst[i] = src[i+2]
		dst[i+1] = src[i+1]
		dst[i+2] = src[i]
		dst[i+3] = 255
	}
	bmi := bitmapInfoHeader{
		biSize:        40,
		biWidth:       int32(w),
		biHeight:      -int32(height), // top-down DIB
		biPlanes:      1,
		biBitCount:    32,
		biCompression: biRGB,
	}
	_, _, _ = procSetDIBitsToDevice.Call(
		hdc, 0, 0, uintptr(w), uintptr(height),
		0, 0, 0, uintptr(height),
		uintptr(unsafe.Pointer(&dst[0])),
		uintptr(unsafe.Pointer(&bmi)),
		dibRGBColors,
	)
}

func browseFolder(hwnd uintptr, _ string) string {
	title, _ := windows.UTF16PtrFromString("Select installation folder for Onyz Browser")
	disp := make([]uint16, 260)
	bi := browseInfoW{
		hwndOwner:      hwnd,
		pszDisplayName: &disp[0],
		lpszTitle:      title,
		ulFlags:        bifReturnDirs | bifNewDialog,
	}
	pidl, _, _ := procSHBrowseForFolderW.Call(uintptr(unsafe.Pointer(&bi)))
	if pidl == 0 {
		return ""
	}
	defer procCoTaskMemFree.Call(pidl)
	out := make([]uint16, 1024)
	ok, _, _ := procSHGetPathFromIDListW.Call(pidl, uintptr(unsafe.Pointer(&out[0])))
	if ok == 0 {
		return ""
	}
	chosen := windows.UTF16ToString(out)
	if chosen != "" && !strings.HasSuffix(strings.ToLower(chosen), "onyz-browser") && !strings.HasSuffix(strings.ToLower(chosen), "application") {
		return filepath.Join(chosen, "Onyz-Browser", "Application")
	}
	return chosen
}

func browseZipFile(hwnd uintptr) string {
	buf := make([]uint16, 1024)
	// Double-NUL terminated filter string
	filter := []uint16{}
	for _, r := range "Onyz Browser Archive (*.zip)\x00*.zip\x00All Files (*.*)\x00*.*\x00\x00" {
		filter = append(filter, uint16(r))
	}
	title, _ := windows.UTF16PtrFromString("Select OnyzBrowser-win64.zip")
	ofn := openFileNameW{
		lStructSize: uint32(unsafe.Sizeof(openFileNameW{})),
		hwndOwner:   hwnd,
		lpstrFilter: &filter[0],
		lpstrFile:   &buf[0],
		nMaxFile:    uint32(len(buf)),
		lpstrTitle:  title,
		flags:       ofnFileMustExist | ofnPathMustExist | ofnNoChangeDir,
	}
	ok, _, _ := procGetOpenFileNameW.Call(uintptr(unsafe.Pointer(&ofn)))
	if ok == 0 {
		return ""
	}
	return windows.UTF16ToString(buf)
}

func finalizeWindows(st *ui.State, installDir, exePath string) error {
	// Copy installer as uninstaller
	uninstExe := filepath.Join(installDir, "UninstallOnyz.exe")
	if self, err := os.Executable(); err == nil && !strings.EqualFold(self, uninstExe) {
		if data, err := os.ReadFile(self); err == nil {
			_ = os.WriteFile(uninstExe, data, 0o755)
		}
	}

	if st.OptDesktop {
		home, _ := os.UserHomeDir()
		_ = createShortcut(filepath.Join(home, "Desktop", "Onyz Browser.lnk"), exePath, "", "Onyz Browser")
	}
	if st.OptStartMenu {
		appData := os.Getenv("APPDATA")
		if appData != "" {
			smDir := filepath.Join(appData, "Microsoft", "Windows", "Start Menu", "Programs", "Onyz Browser")
			_ = os.MkdirAll(smDir, 0o755)
			_ = createShortcut(filepath.Join(smDir, "Onyz Browser.lnk"), exePath, "", "Onyz Browser")
			_ = createShortcut(filepath.Join(smDir, "Uninstall Onyz Browser.lnk"), uninstExe, "--uninstall", "Uninstall Onyz Browser")
		}
	}
	if st.OptRegister {
		if k, _, err := registry.CreateKey(registry.CURRENT_USER, regAppKey, registry.SET_VALUE); err == nil {
			_ = k.SetStringValue("InstallDir", installDir)
			_ = k.SetStringValue("Version", st.Version)
			_ = k.Close()
		}
		if k, _, err := registry.CreateKey(registry.CURRENT_USER, regUninstKey, registry.SET_VALUE); err == nil {
			_ = k.SetStringValue("DisplayName", "Onyz Browser")
			_ = k.SetStringValue("DisplayVersion", st.Version)
			_ = k.SetStringValue("Publisher", "Onyz Software")
			_ = k.SetStringValue("DisplayIcon", exePath+",0")
			_ = k.SetStringValue("InstallLocation", installDir)
			_ = k.SetStringValue("UninstallString", `"`+uninstExe+`" --uninstall`)
			_ = k.SetDWordValue("NoModify", 1)
			_ = k.SetDWordValue("NoRepair", 1)
			_ = k.Close()
		}
	}
	return nil
}

func createShortcut(lnkPath, target, args, desc string) error {
	script := `$ws = New-Object -ComObject WScript.Shell; ` +
		`$sc = $ws.CreateShortcut($env:ONYZ_LNK); ` +
		`$sc.TargetPath = $env:ONYZ_TGT; ` +
		`$sc.Arguments = $env:ONYZ_ARGS; ` +
		`$sc.Description = $env:ONYZ_DESC; ` +
		`$sc.IconLocation = "$env:ONYZ_TGT,0"; ` +
		`$sc.Save()`
	cmd := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	cmd.Env = append(os.Environ(),
		"ONYZ_LNK="+lnkPath,
		"ONYZ_TGT="+target,
		"ONYZ_ARGS="+args,
		"ONYZ_DESC="+desc,
	)
	return cmd.Run()
}

func uninstallWindows(installDir string) error {
	home, _ := os.UserHomeDir()
	_ = os.Remove(filepath.Join(home, "Desktop", "Onyz Browser.lnk"))
	if appData := os.Getenv("APPDATA"); appData != "" {
		_ = os.RemoveAll(filepath.Join(appData, "Microsoft", "Windows", "Start Menu", "Programs", "Onyz Browser"))
	}
	_ = registry.DeleteKey(registry.CURRENT_USER, regUninstKey)
	_ = registry.DeleteKey(registry.CURRENT_USER, regAppKey)
	// Schedule folder cleanup after process exits (in case running from UninstallOnyz.exe)
	if installDir != "" {
		cmd := exec.Command("cmd.exe", "/c", `ping -n 2 127.0.0.1 >nul & rmdir /s /q "`+installDir+`"`)
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
		_ = cmd.Start()
	}
	return nil
}
