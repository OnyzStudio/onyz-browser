//go:build !windows

package main

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/onyz-browser/onyz-installer/engine"
)

func defaultInstallDir() string {
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".local", "share", "OnyzSoftware", "Onyz-Browser", "Application")
}

func runSilent(installDir, offlineZip string, uninstall bool) int {
	if uninstall {
		if err := os.RemoveAll(installDir); err != nil {
			fmt.Fprintf(os.Stderr, "uninstall failed: %v\n", err)
			return 1
		}
		fmt.Println("Uninstalled from", installDir)
		return 0
	}
	res, err := engine.Install(context.Background(), engine.Options{
		Version:        Version,
		ReleaseURL:     ReleaseURL,
		ExpectedSHA256: ExpectedSHA256,
		OfflineZip:     offlineZip,
		InstallDir:     installDir,
		OnProgress: func(p engine.Progress) {
			fmt.Printf("[%3d%%] %s — %s\n", int(p.Fraction*100), p.Title, p.Detail)
		},
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "install failed: %v\n", err)
		return 1
	}
	fmt.Printf("Installed %d files to %s (exe: %s)\n", res.FilesWritten, res.InstallDir, res.ExePath)
	return 0
}

func runGUI(_ *App, _ time.Time) error {
	return fmt.Errorf("native dark GUI requires Windows; on Linux/macOS use --preview-dir <dir> or --silent --offline <zip>")
}
