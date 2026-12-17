package engine

import (
	"archive/zip"
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func createTestZip(t *testing.T, dir, name string, files map[string]string) string {
	t.Helper()
	p := filepath.Join(dir, name)
	f, err := os.Create(p)
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	for k, v := range files {
		w, err := zw.Create(k)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write([]byte(v)); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestInstallOfflineAndOnline(t *testing.T) {
	tmp := t.TempDir()
	zipPath := createTestZip(t, tmp, "OnyzBrowser-1.0.0-win64.zip", map[string]string{
		"onyz.exe":          "MZ-fake-binary",
		"locales/en-US.pak": "pakdata",
	})
	sum, err := FileSHA256(context.Background(), zipPath)
	if err != nil {
		t.Fatal(err)
	}
	if found := FindLocalArchive(tmp); found != zipPath {
		t.Fatalf("FindLocalArchive = %q, want %q", found, zipPath)
	}

	// Offline install
	dst1 := filepath.Join(tmp, "install-offline")
	var finalized bool
	res, err := Install(context.Background(), Options{
		Version:        "1.0.0",
		OfflineZip:     zipPath,
		InstallDir:     dst1,
		ExecutableName: "onyz.exe",
		FinalizeHook: func(dir, exe string) error {
			finalized = true
			return nil
		},
	})
	if err != nil {
		t.Fatalf("offline install failed: %v", err)
	}
	if !finalized || !res.UsedOffline || res.FilesWritten != 2 {
		t.Fatalf("unexpected offline result: %+v finalized=%v", res, finalized)
	}

	// Online install with matching SHA-256
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeFile(w, r, zipPath)
	}))
	defer srv.Close()

	dst2 := filepath.Join(tmp, "install-online")
	res2, err := Install(context.Background(), Options{
		Version:        "1.0.0",
		ReleaseURL:     srv.URL + "/OnyzBrowser-1.0.0-win64.zip",
		ExpectedSHA256: sum,
		InstallDir:     dst2,
	})
	if err != nil {
		t.Fatalf("online install failed: %v", err)
	}
	if res2.UsedOffline || res2.SHA256 != sum {
		t.Fatalf("unexpected online result: %+v", res2)
	}

	// Mismatched SHA-256 must fail
	_, err = Install(context.Background(), Options{
		Version:        "1.0.0",
		ReleaseURL:     srv.URL + "/OnyzBrowser-1.0.0-win64.zip",
		ExpectedSHA256: strings.Repeat("0", 64),
		InstallDir:     filepath.Join(tmp, "install-bad"),
	})
	if err == nil || !strings.Contains(err.Error(), "SHA-256 mismatch") {
		t.Fatalf("expected SHA-256 mismatch error, got %v", err)
	}
}

func TestExtractZipSlipBlocked(t *testing.T) {
	tmp := t.TempDir()
	evil := createTestZip(t, tmp, "evil.zip", map[string]string{
		"../../escape.txt": "pwn",
	})
	_, err := ExtractZipSafe(context.Background(), evil, filepath.Join(tmp, "out"), nil)
	if err == nil || !strings.Contains(err.Error(), "unsafe archive path") {
		t.Fatalf("expected ZipSlip error, got %v", err)
	}
}
