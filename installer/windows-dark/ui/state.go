package ui

const (
	LogicalWidth  = 720
	LogicalHeight = 460
	TitlebarH     = 44
	FooterH       = 36
)

type Screen int

const (
	ScreenWelcome Screen = iota
	ScreenCustomize
	ScreenInstalling
	ScreenComplete
	ScreenError
	ScreenUninstall
)

type ControlID string

const (
	CtrlNone          ControlID = ""
	CtrlMinimize      ControlID = "minimize"
	CtrlClose         ControlID = "close"
	CtrlInstallNow    ControlID = "install_now"
	CtrlCustomize     ControlID = "customize"
	CtrlBack          ControlID = "back"
	CtrlBrowseDir     ControlID = "browse_dir"
	CtrlBrowseZip     ControlID = "browse_zip"
	CtrlOptDesktop    ControlID = "opt_desktop"
	CtrlOptStartMenu  ControlID = "opt_startmenu"
	CtrlOptRegister   ControlID = "opt_register"
	CtrlOptLaunch     ControlID = "opt_launch"
	CtrlCancel        ControlID = "cancel"
	CtrlLaunch        ControlID = "launch"
	CtrlFinishClose   ControlID = "finish_close"
	CtrlRetry         ControlID = "retry"
	CtrlPickZipErr    ControlID = "pick_zip_err"
	CtrlConfirmUninst ControlID = "confirm_uninstall"
)

type Rect struct {
	X, Y, W, H float64
}

func (r Rect) Contains(px, py float64) bool {
	return px >= r.X && px <= r.X+r.W && py >= r.Y && py <= r.Y+r.H
}

type Hitbox struct {
	ID   ControlID
	Rect Rect
}

type State struct {
	Screen          Screen
	Version         string
	InstallDir      string
	ReleaseURL      string
	OfflineZip      string
	OptDesktop      bool
	OptStartMenu    bool
	OptRegister     bool
	OptLaunch       bool
	Phase           int     // 0=Fetch, 1=Verify, 2=Extract, 3=Finish
	Progress        float64 // 0..1
	StatusTitle     string
	StatusDetail    string
	InstalledExe    string
	FilesWritten    int
	ErrorMessage    string
	ErrorHint       string
	UninstallDone   bool
	AnimTime        float64 // seconds for subtle ring animation
	Hover           ControlID
	Pressed         ControlID
	ShowWindowFrame bool // true for screenshot mockups with soft rounded corners on dark backdrop
}
