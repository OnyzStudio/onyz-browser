package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/onyz-browser/onyz-installer/engine"
	"github.com/onyz-browser/onyz-installer/ui"
)

// Build-time injectable metadata via -ldflags "-X main.Version=..."
var (
	Version        = "1.0.0"
	ReleaseURL     = "https://github.com/OnyzStudio/onyz-browser/releases/download/v1.0.0/OnyzBrowser-1.0.0-win64.zip"
	ExpectedSHA256 = "32011702b6a260531ba53b2d549d4152f66293bede85a60fd5825cea2e94a681"
)

type App struct {
	mu       sync.Mutex
	state    *ui.State
	hits     []ui.Hitbox
	renderer *ui.Renderer
	cancel   context.CancelFunc
	onRedraw func()
	onExit   func()
	onMin    func()
	pickDir  func(current string) string
	pickZip  func() string
	finalize func(st *ui.State, installDir, exePath string) error
	launch   func(exePath string) error
	uninst   func(installDir string) error
}

func newApp(installDir, offlineZip string, uninstallMode bool) (*App, error) {
	rend, err := ui.NewRenderer()
	if err != nil {
		return nil, err
	}
	screen := ui.ScreenWelcome
	if uninstallMode {
		screen = ui.ScreenUninstall
	}
	return &App{
		renderer: rend,
		state: &ui.State{
			Screen:       screen,
			Version:      Version,
			InstallDir:   installDir,
			ReleaseURL:   ReleaseURL,
			OfflineZip:   offlineZip,
			OptDesktop:   true,
			OptStartMenu: true,
			OptRegister:  true,
			OptLaunch:    true,
		},
	}, nil
}

func (a *App) hitTest(lx, ly float64) ui.ControlID {
	for i := len(a.hits) - 1; i >= 0; i-- {
		if a.hits[i].Rect.Contains(lx, ly) {
			return a.hits[i].ID
		}
	}
	return ui.CtrlNone
}

func (a *App) startInstall() {
	a.mu.Lock()
	if a.state.Screen == ui.ScreenInstalling {
		a.mu.Unlock()
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	a.cancel = cancel
	a.state.Screen = ui.ScreenInstalling
	a.state.Phase = 0
	a.state.Progress = 0.02
	a.state.StatusTitle = "Preparing installation..."
	a.state.StatusDetail = a.state.InstallDir
	a.state.ErrorMessage = ""
	opts := engine.Options{
		Version:        a.state.Version,
		ReleaseURL:     a.state.ReleaseURL,
		ExpectedSHA256: ExpectedSHA256,
		OfflineZip:     a.state.OfflineZip,
		InstallDir:     a.state.InstallDir,
		ExecutableName: "onyz.exe",
		OnProgress: func(p engine.Progress) {
			a.mu.Lock()
			a.state.Phase = int(p.Phase)
			a.state.Progress = p.Fraction
			a.state.StatusTitle = p.Title
			a.state.StatusDetail = p.Detail
			a.mu.Unlock()
			a.redraw()
		},
		FinalizeHook: func(dir, exe string) error {
			if a.finalize == nil {
				return nil
			}
			a.mu.Lock()
			snap := *a.state
			a.mu.Unlock()
			return a.finalize(&snap, dir, exe)
		},
	}
	a.mu.Unlock()
	a.redraw()

	go func() {
		res, err := engine.Install(ctx, opts)
		a.mu.Lock()
		a.cancel = nil
		if err != nil {
			if ctx.Err() != nil {
				a.state.Screen = ui.ScreenWelcome
			} else {
				a.state.Screen = ui.ScreenError
				a.state.ErrorMessage = err.Error()
				a.state.ErrorHint = "Build OnyzBrowser-" + Version + "-win64.zip using BUILD_WINDOWS.md, publish it to your GitHub Release, or select a local ZIP package below."
			}
		} else {
			a.state.Screen = ui.ScreenComplete
			a.state.Progress = 1.0
			a.state.Phase = 3
			a.state.InstalledExe = res.ExePath
			a.state.FilesWritten = res.FilesWritten
		}
		autoLaunch := err == nil && a.state.OptLaunch
		exe := a.state.InstalledExe
		a.mu.Unlock()
		a.redraw()
		if autoLaunch && a.launch != nil && exe != "" {
			_ = a.launch(exe)
		}
	}()
}

func (a *App) handleClick(id ui.ControlID) {
	switch id {
	case ui.CtrlMinimize:
		if a.onMin != nil {
			a.onMin()
		}
	case ui.CtrlClose, ui.CtrlFinishClose:
		a.mu.Lock()
		c := a.cancel
		a.mu.Unlock()
		if c != nil {
			c()
		}
		if a.onExit != nil {
			a.onExit()
		}
	case ui.CtrlCustomize:
		a.mu.Lock()
		a.state.Screen = ui.ScreenCustomize
		a.mu.Unlock()
		a.redraw()
	case ui.CtrlBack:
		a.mu.Lock()
		a.state.Screen = ui.ScreenWelcome
		a.mu.Unlock()
		a.redraw()
	case ui.CtrlOptDesktop:
		a.mu.Lock()
		a.state.OptDesktop = !a.state.OptDesktop
		a.mu.Unlock()
		a.redraw()
	case ui.CtrlOptStartMenu:
		a.mu.Lock()
		a.state.OptStartMenu = !a.state.OptStartMenu
		a.mu.Unlock()
		a.redraw()
	case ui.CtrlOptRegister:
		a.mu.Lock()
		a.state.OptRegister = !a.state.OptRegister
		a.mu.Unlock()
		a.redraw()
	case ui.CtrlOptLaunch:
		a.mu.Lock()
		a.state.OptLaunch = !a.state.OptLaunch
		a.mu.Unlock()
		a.redraw()
	case ui.CtrlBrowseDir:
		if a.pickDir != nil {
			a.mu.Lock()
			cur := a.state.InstallDir
			a.mu.Unlock()
			if chosen := a.pickDir(cur); chosen != "" {
				a.mu.Lock()
				a.state.InstallDir = chosen
				a.mu.Unlock()
				a.redraw()
			}
		}
	case ui.CtrlBrowseZip:
		if a.pickZip != nil {
			if chosen := a.pickZip(); chosen != "" {
				a.mu.Lock()
				a.state.OfflineZip = chosen
				a.mu.Unlock()
				a.redraw()
			}
		}
	case ui.CtrlPickZipErr:
		if a.pickZip != nil {
			if chosen := a.pickZip(); chosen != "" {
				a.mu.Lock()
				a.state.OfflineZip = chosen
				a.mu.Unlock()
				a.startInstall()
			}
		}
	case ui.CtrlInstallNow, ui.CtrlRetry:
		a.startInstall()
	case ui.CtrlCancel:
		a.mu.Lock()
		c := a.cancel
		a.mu.Unlock()
		if c != nil {
			c()
		}
	case ui.CtrlLaunch:
		a.mu.Lock()
		exe := a.state.InstalledExe
		a.mu.Unlock()
		if a.launch != nil && exe != "" {
			_ = a.launch(exe)
		}
		if a.onExit != nil {
			a.onExit()
		}
	case ui.CtrlConfirmUninst:
		a.mu.Lock()
		dir := a.state.InstallDir
		a.mu.Unlock()
		if a.uninst != nil {
			_ = a.uninst(dir)
		}
		a.mu.Lock()
		a.state.UninstallDone = true
		a.mu.Unlock()
		a.redraw()
	}
}

func (a *App) redraw() {
	if a.onRedraw != nil {
		a.onRedraw()
	}
}

func main() {
	var (
		silent      = flag.Bool("silent", false, "Run headless installation without GUI")
		offlineZip  = flag.String("offline", "", "Path to local OnyzBrowser-win64.zip package")
		installDir  = flag.String("install-dir", "", "Custom installation directory")
		releaseURL  = flag.String("url", "", "Override release archive download URL")
		uninstall   = flag.Bool("uninstall", false, "Uninstall Onyz Browser")
		previewDir  = flag.String("preview-dir", "", "Render all installer UI screens as PNGs into this folder and exit")
		previewDPI  = flag.Float64("preview-scale", 2.0, "Scale factor for --preview-dir renders")
	)
	flag.Parse()

	if *releaseURL != "" {
		ReleaseURL = *releaseURL
	}
	dir := *installDir
	if dir == "" {
		dir = defaultInstallDir()
	}
	zipPath := *offlineZip
	if zipPath == "" {
		if exe, err := os.Executable(); err == nil {
			zipPath = engine.FindLocalArchive(filepath.Dir(exe))
		}
	}

	if *previewDir != "" {
		if err := renderPreviews(*previewDir, *previewDPI); err != nil {
			fmt.Fprintf(os.Stderr, "preview render failed: %v\n", err)
			os.Exit(1)
		}
		return
	}

	if *silent {
		os.Exit(runSilent(dir, zipPath, *uninstall))
	}

	app, err := newApp(dir, zipPath, *uninstall)
	if err != nil {
		fmt.Fprintf(os.Stderr, "init failed: %v\n", err)
		os.Exit(1)
	}
	start := time.Now()
	if err := runGUI(app, start); err != nil {
		fmt.Fprintf(os.Stderr, "gui failed: %v\n", err)
		os.Exit(1)
	}
}
