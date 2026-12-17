package main

import (
	"fmt"
	"image/png"
	"os"
	"path/filepath"

	"github.com/onyz-browser/onyz-installer/ui"
)

func renderPreviews(outDir string, scale float64) error {
	if err := os.MkdirAll(outDir, 0o755); err != nil {
		return err
	}
	r, err := ui.NewRenderer()
	if err != nil {
		return err
	}
	baseDir := `C:\Users\Alex\AppData\Local\OnyzSoftware\Onyz-Browser\Application`
	baseURL := "https://github.com/OnyzStudio/onyz-browser/releases/download/v1.0.0/OnyzBrowser-1.0.0-win64.zip"

	screens := []struct {
		name string
		st   ui.State
	}{
		{
			name: "installer-welcome.png",
			st: ui.State{
				Screen:          ui.ScreenWelcome,
				Version:         Version,
				InstallDir:      baseDir,
				ReleaseURL:      baseURL,
				ShowWindowFrame: true,
			},
		},
		{
			name: "installer-customize.png",
			st: ui.State{
				Screen:          ui.ScreenCustomize,
				Version:         Version,
				InstallDir:      baseDir,
				ReleaseURL:      baseURL,
				OptDesktop:      true,
				OptStartMenu:    true,
				OptRegister:     true,
				OptLaunch:       true,
				ShowWindowFrame: true,
			},
		},
		{
			name: "installer-installing.png",
			st: ui.State{
				Screen:          ui.ScreenInstalling,
				Version:         Version,
				InstallDir:      baseDir,
				Phase:           2,
				Progress:        0.74,
				StatusTitle:     "Extracting browser runtime...",
				StatusDetail:    "236 / 318 files · chrome.dll",
				AnimTime:        1.1,
				ShowWindowFrame: true,
			},
		},
		{
			name: "installer-complete.png",
			st: ui.State{
				Screen:          ui.ScreenComplete,
				Version:         Version,
				InstallDir:      baseDir,
				FilesWritten:    318,
				ShowWindowFrame: true,
			},
		},
		{
			name: "installer-error.png",
			st: ui.State{
				Screen:          ui.ScreenError,
				Version:         Version,
				InstallDir:      baseDir,
				ErrorMessage:    "release archive returned HTTP 404 (Not Found)",
				ShowWindowFrame: true,
			},
		},
		{
			name: "installer-uninstall.png",
			st: ui.State{
				Screen:          ui.ScreenUninstall,
				Version:         Version,
				InstallDir:      baseDir,
				ShowWindowFrame: true,
			},
		},
	}

	for _, sc := range screens {
		img, _ := r.Render(&sc.st, scale)
		dest := filepath.Join(outDir, sc.name)
		f, err := os.Create(dest)
		if err != nil {
			return err
		}
		if err := png.Encode(f, img); err != nil {
			_ = f.Close()
			return err
		}
		if err := f.Close(); err != nil {
			return err
		}
		fmt.Printf("Rendered %s (%dx%d)\n", dest, img.Bounds().Dx(), img.Bounds().Dy())
	}
	return nil
}
