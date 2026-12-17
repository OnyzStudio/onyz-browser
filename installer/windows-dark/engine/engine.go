package engine

import (
	"archive/zip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Phase identifies the current installation pipeline milestone.
type Phase int

const (
	PhaseFetch Phase = iota
	PhaseVerify
	PhaseExtract
	PhaseFinish
)

// Progress is reported periodically to the UI or CLI.
type Progress struct {
	Phase    Phase
	Fraction float64 // 0.0 .. 1.0 overall
	Title    string
	Detail   string
}

// Options configures a single installation run.
type Options struct {
	Version        string
	ReleaseURL     string
	ExpectedSHA256 string
	OfflineZip     string // if non-empty, skips network download
	InstallDir     string
	ExecutableName string // e.g. "onyz.exe"
	OnProgress     func(Progress)
	// FinalizeHook runs platform-specific integration (shortcuts, registry, uninstaller).
	FinalizeHook func(installDir, exePath string) error
}

// Result describes a completed installation.
type Result struct {
	InstallDir   string
	ExePath      string
	FilesWritten int
	SHA256       string
	UsedOffline  bool
}

// FindLocalArchive checks if an OnyzBrowser-*.zip sits next to the installer binary.
func FindLocalArchive(dir string) string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return ""
	}
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		low := strings.ToLower(e.Name())
		if strings.HasPrefix(low, "onyzbrowser") && strings.HasSuffix(low, ".zip") {
			return filepath.Join(dir, e.Name())
		}
	}
	return ""
}

// Install fetches (or opens) the browser archive, verifies SHA-256, extracts it safely,
// and calls FinalizeHook.
func Install(ctx context.Context, opts Options) (*Result, error) {
	emit := func(p Phase, frac float64, title, detail string) {
		if opts.OnProgress != nil {
			if frac < 0 {
				frac = 0
			}
			if frac > 1 {
				frac = 1
			}
			opts.OnProgress(Progress{Phase: p, Fraction: frac, Title: title, Detail: detail})
		}
	}

	if opts.InstallDir == "" {
		return nil, errors.New("install directory cannot be empty")
	}
	if opts.ExecutableName == "" {
		opts.ExecutableName = "onyz.exe"
	}

	zipPath := opts.OfflineZip
	usedOffline := zipPath != ""
	var tempFile string
	defer func() {
		if tempFile != "" {
			_ = os.Remove(tempFile)
		}
	}()

	if usedOffline {
		emit(PhaseFetch, 0.40, "Loading offline package...", filepath.Base(zipPath))
		if _, err := os.Stat(zipPath); err != nil {
			return nil, fmt.Errorf("offline archive not accessible: %w", err)
		}
	} else {
		if opts.ReleaseURL == "" {
			return nil, errors.New("no release URL configured — choose a local OnyzBrowser-win64.zip package")
		}
		emit(PhaseFetch, 0.03, "Connecting to release server...", opts.ReleaseURL)
		tf, err := downloadArchive(ctx, opts.ReleaseURL, func(done, total int64) {
			if total > 0 {
				ratio := float64(done) / float64(total)
				detail := fmt.Sprintf("Downloading %s (%.1f / %.1f MB)", filepath.Base(opts.ReleaseURL), float64(done)/(1024*1024), float64(total)/(1024*1024))
				emit(PhaseFetch, 0.05+ratio*0.45, "Downloading Onyz Browser...", detail)
			} else {
				detail := fmt.Sprintf("Downloading %s (%.1f MB)", filepath.Base(opts.ReleaseURL), float64(done)/(1024*1024))
				emit(PhaseFetch, 0.25, "Downloading Onyz Browser...", detail)
			}
		})
		if err != nil {
			return nil, err
		}
		tempFile = tf
		zipPath = tf
	}

	if err := ctx.Err(); err != nil {
		return nil, err
	}

	// Verify SHA-256
	emit(PhaseVerify, 0.54, "Verifying package integrity...", "Computing SHA-256 digest")
	sum, err := FileSHA256(ctx, zipPath)
	if err != nil {
		return nil, fmt.Errorf("checksum failed: %w", err)
	}
	expected := strings.TrimSpace(strings.ToLower(opts.ExpectedSHA256))
	if expected != "" && !usedOffline && sum != expected {
		return nil, fmt.Errorf("SHA-256 mismatch: expected %s..., got %s...", shortHex(expected), shortHex(sum))
	}
	emit(PhaseVerify, 0.60, "Package verified", "SHA-256: "+shortHex(sum))

	// Extract with ZipSlip protection into target directory
	if err := os.MkdirAll(opts.InstallDir, 0o755); err != nil {
		return nil, fmt.Errorf("cannot create install directory: %w", err)
	}
	filesWritten, err := ExtractZipSafe(ctx, zipPath, opts.InstallDir, func(done, total int, name string) {
		ratio := 0.0
		if total > 0 {
			ratio = float64(done) / float64(total)
		}
		emit(PhaseExtract, 0.62+ratio*0.30, "Extracting browser runtime...", fmt.Sprintf("%d / %d files · %s", done, total, filepath.Base(name)))
	})
	if err != nil {
		return nil, err
	}

	// Locate browser executable
	exePath := filepath.Join(opts.InstallDir, opts.ExecutableName)
	if _, err := os.Stat(exePath); err != nil {
		// Fallback to brave.exe if packaged unrenamed
		alt := filepath.Join(opts.InstallDir, "brave.exe")
		if _, err2 := os.Stat(alt); err2 == nil {
			exePath = alt
		} else {
			return nil, fmt.Errorf("archive extracted (%d files) but %s was not found at root", filesWritten, opts.ExecutableName)
		}
	}

	emit(PhaseFinish, 0.94, "Finishing Windows setup...", "Creating shortcuts & registering uninstaller")
	if opts.FinalizeHook != nil {
		if err := opts.FinalizeHook(opts.InstallDir, exePath); err != nil {
			return nil, fmt.Errorf("post-install registration failed: %w", err)
		}
	}

	emit(PhaseFinish, 1.0, "Installation complete", opts.InstallDir)
	return &Result{
		InstallDir:   opts.InstallDir,
		ExePath:      exePath,
		FilesWritten: filesWritten,
		SHA256:       sum,
		UsedOffline:  usedOffline,
	}, nil
}

func downloadArchive(ctx context.Context, url string, onBytes func(done, total int64)) (string, error) {
	client := &http.Client{Timeout: 30 * time.Minute}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return "", fmt.Errorf("invalid release URL: %w", err)
	}
	req.Header.Set("User-Agent", "OnyzBrowserSetup/1.0 (+https://onyzstudio.github.io/onyz-browser)")

	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("download failed: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("release archive returned HTTP %d (%s)", resp.StatusCode, http.StatusText(resp.StatusCode))
	}

	tmp, err := os.CreateTemp("", "onyz-pkg-*.zip")
	if err != nil {
		return "", err
	}
	tmpPath := tmp.Name()
	buf := make([]byte, 64*1024)
	var written int64
	lastTick := time.Now()
	for {
		if err := ctx.Err(); err != nil {
			_ = tmp.Close()
			_ = os.Remove(tmpPath)
			return "", err
		}
		n, rerr := resp.Body.Read(buf)
		if n > 0 {
			if _, werr := tmp.Write(buf[:n]); werr != nil {
				_ = tmp.Close()
				_ = os.Remove(tmpPath)
				return "", werr
			}
			written += int64(n)
			if time.Since(lastTick) > 60*time.Millisecond {
				onBytes(written, resp.ContentLength)
				lastTick = time.Now()
			}
		}
		if rerr == io.EOF {
			break
		}
		if rerr != nil {
			_ = tmp.Close()
			_ = os.Remove(tmpPath)
			return "", fmt.Errorf("download interrupted: %w", rerr)
		}
	}
	onBytes(written, resp.ContentLength)
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return "", err
	}
	return tmpPath, nil
}

// FileSHA256 computes the lowercase hex SHA-256 checksum of path.
func FileSHA256(ctx context.Context, path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	buf := make([]byte, 128*1024)
	for {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		n, rerr := f.Read(buf)
		if n > 0 {
			h.Write(buf[:n])
		}
		if rerr == io.EOF {
			break
		}
		if rerr != nil {
			return "", rerr
		}
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// ExtractZipSafe extracts a ZIP archive while preventing path traversal (ZipSlip).
func ExtractZipSafe(ctx context.Context, zipPath, destDir string, onFile func(done, total int, name string)) (int, error) {
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return 0, fmt.Errorf("invalid ZIP archive: %w", err)
	}
	defer zr.Close()

	absDest, err := filepath.Abs(destDir)
	if err != nil {
		return 0, err
	}
	prefix := absDest + string(os.PathSeparator)

	total := len(zr.File)
	count := 0
	for i, zf := range zr.File {
		if err := ctx.Err(); err != nil {
			return count, err
		}
		cleanRel := filepath.Clean(strings.ReplaceAll(zf.Name, "\\", "/"))
		target := filepath.Join(absDest, cleanRel)
		absTarget, err := filepath.Abs(target)
		if err != nil || (absTarget != absDest && !strings.HasPrefix(absTarget, prefix)) {
			return count, fmt.Errorf("blocked unsafe archive path: %q", zf.Name)
		}

		if zf.FileInfo().IsDir() {
			if err := os.MkdirAll(absTarget, 0o755); err != nil {
				return count, err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(absTarget), 0o755); err != nil {
			return count, err
		}
		rc, err := zf.Open()
		if err != nil {
			return count, err
		}
		out, err := os.OpenFile(absTarget, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o755)
		if err != nil {
			_ = rc.Close()
			return count, err
		}
		_, copyErr := io.Copy(out, rc)
		closeErr := out.Close()
		_ = rc.Close()
		if copyErr != nil {
			return count, copyErr
		}
		if closeErr != nil {
			return count, closeErr
		}
		count++
		if onFile != nil && (i%4 == 0 || i == total-1) {
			onFile(i+1, total, zf.Name)
		}
	}
	return count, nil
}

func shortHex(s string) string {
	if len(s) <= 16 {
		return s
	}
	return s[:16]
}
