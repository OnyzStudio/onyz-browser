package ui

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"math"
	"path/filepath"

	"github.com/onyz-browser/onyz-installer/assets"
	xdraw "golang.org/x/image/draw"
)

type Renderer struct {
	fonts      *fontBank
	logoSrc    *image.NRGBA
	logoCache  map[int]*image.NRGBA
	bgCache    *image.RGBA
	bgScale    float64
	frame      *image.RGBA
	frameScale float64
}

func NewRenderer() (*Renderer, error) {
	fb, err := newFontBank()
	if err != nil {
		return nil, err
	}
	decoded, err := png.Decode(bytes.NewReader(assets.LogoPNG))
	if err != nil {
		return nil, err
	}
	b := decoded.Bounds()
	nrgba := image.NewNRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	for y := 0; y < b.Dy(); y++ {
		for x := 0; x < b.Dx(); x++ {
			nrgba.Set(x, y, color.NRGBAModel.Convert(decoded.At(b.Min.X+x, b.Min.Y+y)))
		}
	}
	return &Renderer{
		fonts:     fb,
		logoSrc:   nrgba,
		logoCache: make(map[int]*image.NRGBA),
	}, nil
}

func (r *Renderer) logoAt(px int) *image.NRGBA {
	if px < 8 {
		px = 8
	}
	if im, ok := r.logoCache[px]; ok {
		return im
	}
	// Resize in premultiplied RGBA to avoid edge fringes, then unpremultiply.
	sb := r.logoSrc.Bounds()
	pm := image.NewRGBA(image.Rect(0, 0, sb.Dx(), sb.Dy()))
	for y := 0; y < sb.Dy(); y++ {
		for x := 0; x < sb.Dx(); x++ {
			si := r.logoSrc.PixOffset(x, y)
			a := uint32(r.logoSrc.Pix[si+3])
			pm.Pix[si] = uint8((uint32(r.logoSrc.Pix[si]) * a) / 255)
			pm.Pix[si+1] = uint8((uint32(r.logoSrc.Pix[si+1]) * a) / 255)
			pm.Pix[si+2] = uint8((uint32(r.logoSrc.Pix[si+2]) * a) / 255)
			pm.Pix[si+3] = uint8(a)
		}
	}
	dstPM := image.NewRGBA(image.Rect(0, 0, px, px))
	xdraw.CatmullRom.Scale(dstPM, dstPM.Bounds(), pm, pm.Bounds(), xdraw.Src, nil)
	out := image.NewNRGBA(image.Rect(0, 0, px, px))
	for i := 0; i < len(dstPM.Pix); i += 4 {
		a := uint32(dstPM.Pix[i+3])
		if a == 0 {
			continue
		}
		out.Pix[i] = uint8(min(255, uint32(dstPM.Pix[i])*255/a))
		out.Pix[i+1] = uint8(min(255, uint32(dstPM.Pix[i+1])*255/a))
		out.Pix[i+2] = uint8(min(255, uint32(dstPM.Pix[i+2])*255/a))
		out.Pix[i+3] = uint8(a)
	}
	r.logoCache[px] = out
	return out
}

func (r *Renderer) ensureBg(scale float64) *image.RGBA {
	if r.bgCache != nil && math.Abs(r.bgScale-scale) < 0.001 {
		return r.bgCache
	}
	w := int(math.Round(LogicalWidth * scale))
	h := int(math.Round(LogicalHeight * scale))
	bg := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		vy := float64(y) / float64(h)
		cr := uint8(9 + vy*4)
		cg := uint8(10 + vy*4)
		cb := uint8(15 + vy*5)
		row := bg.PixOffset(0, y)
		for x := 0; x < w; x++ {
			bg.Pix[row] = cr
			bg.Pix[row+1] = cg
			bg.Pix[row+2] = cb
			bg.Pix[row+3] = 255
			row += 4
		}
	}
	// Ambient refined ember & violet radial aura
	addGlow(bg, 115*scale, 130*scale, 230*scale, 190*scale, colEmber, 0.13)
	addGlow(bg, 610*scale, 85*scale, 250*scale, 200*scale, colViolet, 0.14)
	addGlow(bg, 360*scale, 440*scale, 280*scale, 120*scale, colMagenta, 0.06)

	// Ultra-faint subtle dot grid across body for crafted precision feel
	step := int(math.Round(24 * scale))
	if step < 12 {
		step = 12
	}
	topPx := int(math.Round(TitlebarH * scale))
	botPx := h - int(math.Round(FooterH*scale))
	for y := topPx + step/2; y < botPx; y += step {
		for x := step / 2; x < w; x += step {
			blendPixel(bg, x, y, color.NRGBA{255, 255, 255, 11}, 1)
		}
	}

	r.bgCache = bg
	r.bgScale = scale
	return bg
}

// Render paints the installer window at the requested DPI scale and returns the
// RGBA buffer along with logical-coordinate hitboxes for pointer interaction.
func (r *Renderer) Render(st *State, scale float64) (*image.RGBA, []Hitbox) {
	if scale < 1.0 {
		scale = 1.0
	}
	if scale > 3.0 {
		scale = 3.0
	}
	w := int(math.Round(LogicalWidth * scale))
	h := int(math.Round(LogicalHeight * scale))
	if r.frame == nil || r.frame.Bounds().Dx() != w || r.frame.Bounds().Dy() != h {
		r.frame = image.NewRGBA(image.Rect(0, 0, w, h))
		r.frameScale = scale
	}
	bg := r.ensureBg(scale)
	copy(r.frame.Pix, bg.Pix)

	var hits []Hitbox
	addHit := func(id ControlID, x, y, rw, rh float64) {
		hits = append(hits, Hitbox{ID: id, Rect: Rect{x, y, rw, rh}})
	}

	r.drawTitlebar(r.frame, st, scale, addHit)

	switch st.Screen {
	case ScreenWelcome:
		r.drawWelcome(r.frame, st, scale, addHit)
	case ScreenCustomize:
		r.drawCustomize(r.frame, st, scale, addHit)
	case ScreenInstalling:
		r.drawInstalling(r.frame, st, scale, addHit)
	case ScreenComplete:
		r.drawComplete(r.frame, st, scale, addHit)
	case ScreenError:
		r.drawError(r.frame, st, scale, addHit)
	case ScreenUninstall:
		r.drawUninstall(r.frame, st, scale, addHit)
	}

	r.drawFooter(r.frame, st, scale)

	// Top gradient hairline accent (2px)
	accentH := max(1, int(math.Round(2*scale)))
	for x := 0; x < w; x++ {
		t := float64(x) / float64(max(1, w-1))
		gc := brandGrad(t)
		gc.A = 200
		for y := 0; y < accentH; y++ {
			blendPixel(r.frame, x, y, gc, 1)
		}
	}

	// Crisp 1px outer frame hairline
	if st.ShowWindowFrame {
		strokeRoundRect(r.frame, 0, 0, float64(w), float64(h), 12*scale, max(1, scale), colBorder)
	} else {
		strokeRoundRect(r.frame, 0, 0, float64(w), float64(h), 0, max(1, scale), colBorder)
	}

	return r.frame, hits
}

func (r *Renderer) drawTitlebar(dst *image.RGBA, st *State, s float64, addHit func(ControlID, float64, float64, float64, float64)) {
	// Subtle titlebar tint
	fillRoundRect(dst, 0, 0, LogicalWidth*s, TitlebarH*s, 0, color.NRGBA{12, 13, 19, 175})
	hLine(dst, 0, int(math.Round(TitlebarH*s))-1, dst.Bounds().Dx(), max(1, int(math.Round(s))), color.NRGBA{32, 35, 48, 220})

	// Left logo + title + version pill
	logoSz := int(math.Round(22 * s))
	compositeNRGBA(dst, r.logoAt(logoSz), int(math.Round(16*s)), int(math.Round(11*s)))
	fTitle := r.fonts.face(FontSemiBold, 11.5*s)
	drawText(dst, fTitle, 46*s, 15*s, colTextSoft, "ONYZ INSTALLER")

	ver := st.Version
	if ver == "" {
		ver = "1.0.0"
	}
	pillText := fmt.Sprintf("v%s · x64", ver)
	fPill := r.fonts.face(FontMedium, 10*s)
	pw := measureText(fPill, pillText)/s + 14
	fillRoundRect(dst, 156*s, 13*s, pw*s, 18*s, 9*s, color.NRGBA{28, 31, 44, 230})
	strokeRoundRect(dst, 156*s, 13*s, pw*s, 18*s, 9*s, max(1, s), color.NRGBA{48, 53, 72, 220})
	drawTextCentered(dst, fPill, (156+pw/2)*s, 22*s, colTextMuted, pillText)

	// Right minimize & close buttons
	minRect := Rect{LogicalWidth - 84, 8, 34, 28}
	clsRect := Rect{LogicalWidth - 44, 8, 34, 28}
	addHit(CtrlMinimize, minRect.X, minRect.Y, minRect.W, minRect.H)
	addHit(CtrlClose, clsRect.X, clsRect.Y, clsRect.W, clsRect.H)

	if st.Hover == CtrlMinimize {
		fillRoundRect(dst, minRect.X*s, minRect.Y*s, minRect.W*s, minRect.H*s, 6*s, color.NRGBA{34, 38, 52, 240})
	}
	strokeSegment(dst, (minRect.X+12)*s, (minRect.Y+14)*s, (minRect.X+22)*s, (minRect.Y+14)*s, 1.5*s, colTextSoft)

	clsColor := colTextSoft
	if st.Hover == CtrlClose {
		fillRoundRect(dst, clsRect.X*s, clsRect.Y*s, clsRect.W*s, clsRect.H*s, 6*s, color.NRGBA{185, 42, 58, 235})
		clsColor = colText
	}
	cx, cy := (clsRect.X+17)*s, (clsRect.Y+14)*s
	d := 4.5 * s
	strokeSegment(dst, cx-d, cy-d, cx+d, cy+d, 1.5*s, clsColor)
	strokeSegment(dst, cx+d, cy-d, cx-d, cy+d, 1.5*s, clsColor)
}

func (r *Renderer) drawFooter(dst *image.RGBA, st *State, s float64) {
	y := float64(LogicalHeight - FooterH)
	pad := int(math.Round(24 * s))
	hLine(dst, pad, int(math.Round(y*s)), dst.Bounds().Dx()-2*pad, max(1, int(math.Round(s))), color.NRGBA{32, 36, 48, 180})

	f := r.fonts.face(FontRegular, 10.5*s)
	drawText(dst, f, 26*s, (y+12)*s, colTextMuted, "Brave Core 1.103 · Chromium 160 · MPL-2.0 Open Source")

	// Step dots (0=Welcome, 1=Customize, 2=Installing/Complete)
	active := 0
	switch st.Screen {
	case ScreenCustomize:
		active = 1
	case ScreenInstalling, ScreenComplete, ScreenError:
		active = 2
	case ScreenUninstall:
		return
	}
	dotY := (y + 18) * s
	curX := float64(LogicalWidth - 78)
	for i := 0; i < 3; i++ {
		if i == active {
			fillRoundRectGrad(dst, curX*s, dotY-3*s, 22*s, 6*s, 3*s, 0, false)
			curX += 28
		} else if i < active {
			fillCircle(dst, (curX+3)*s, dotY, 3*s, colEmber)
			curX += 12
		} else {
			fillCircle(dst, (curX+3)*s, dotY, 3*s, color.NRGBA{52, 57, 76, 255})
			curX += 12
		}
	}
}

func (r *Renderer) drawPrimaryBtn(dst *image.RGBA, st *State, s float64, id ControlID, x, y, w, h float64, label string, danger bool) {
	boost := 0.0
	if st.Pressed == id {
		boost = -0.06
	} else if st.Hover == id {
		boost = 0.09
	}
	if danger {
		c := brighten(colDanger, boost)
		fillRoundRect(dst, x*s, y*s, w*s, h*s, 9*s, c)
		strokeRoundRect(dst, x*s, y*s, w*s, h*s, 9*s, max(1, s), color.NRGBA{255, 160, 160, 80})
	} else {
		// Soft ambient drop glow behind primary CTA
		addGlow(dst, (x+w*0.3)*s, (y+h*0.8)*s, w*0.42*s, h*0.55*s, colEmber, 0.14+boost*0.4)
		addGlow(dst, (x+w*0.75)*s, (y+h*0.8)*s, w*0.42*s, h*0.55*s, colViolet, 0.14+boost*0.4)
		fillRoundRectGrad(dst, x*s, y*s, w*s, h*s, 9*s, boost, true)
		strokeRoundRect(dst, x*s, y*s, w*s, h*s, 9*s, max(1, s), color.NRGBA{255, 255, 255, 48})
	}
	f := r.fonts.face(FontSemiBold, 13*s)
	drawTextCentered(dst, f, (x+w/2)*s, (y+h/2)*s, colText, label)
}

func (r *Renderer) drawSecondaryBtn(dst *image.RGBA, st *State, s float64, id ControlID, x, y, w, h float64, label string) {
	fill := colSurface
	border := colBorder
	txt := colTextSoft
	if st.Hover == id {
		fill = colSurface2
		border = colBorderHi
		txt = colText
	}
	if st.Pressed == id {
		fill = color.NRGBA{14, 16, 23, 255}
	}
	fillRoundRect(dst, x*s, y*s, w*s, h*s, 9*s, fill)
	strokeRoundRect(dst, x*s, y*s, w*s, h*s, 9*s, max(1, s), border)
	f := r.fonts.face(FontMedium, 12.5*s)
	drawTextCentered(dst, f, (x+w/2)*s, (y+h/2)*s, txt, label)
}

func (r *Renderer) drawWelcome(dst *image.RGBA, st *State, s float64, addHit func(ControlID, float64, float64, float64, float64)) {
	// Left obsidian showcase card
	lx, ly, lw, lh := 26.0, 68.0, 248.0, 334.0
	fillRoundRect(dst, lx*s, ly*s, lw*s, lh*s, 14*s, color.NRGBA{15, 17, 24, 225})
	strokeRoundRect(dst, lx*s, ly*s, lw*s, lh*s, 14*s, max(1, s), colBorder)

	// Dual glow behind emblem
	addGlow(dst, (lx+lw/2-28)*s, (ly+104)*s, 68*s, 68*s, colEmber, 0.24)
	addGlow(dst, (lx+lw/2+28)*s, (ly+112)*s, 68*s, 68*s, colViolet, 0.24)
	logoPx := int(math.Round(118 * s))
	compositeNRGBA(dst, r.logoAt(logoPx), int(math.Round((lx+lw/2)*s))-logoPx/2, int(math.Round((ly+48)*s)))

	fTag := r.fonts.face(FontSemiBold, 9.5*s)
	tag := "WINDOWS 10 / 11 · 64-BIT"
	tw := measureText(fTag, tag)/s + 18
	fillRoundRect(dst, (lx+(lw-tw)/2)*s, (ly+182)*s, tw*s, 20*s, 10*s, color.NRGBA{24, 27, 39, 240})
	strokeRoundRect(dst, (lx+(lw-tw)/2)*s, (ly+182)*s, tw*s, 20*s, 10*s, max(1, s), colBorderHi)
	drawTextCentered(dst, fTag, (lx+lw/2)*s, (ly+192)*s, colTextSoft, tag)

	hLine(dst, int((lx+22)*s), int((ly+218)*s), int((lw-44)*s), max(1, int(s)), color.NRGBA{34, 38, 52, 200})

	perks := []string{
		"Onyz Shields built-in blocking",
		"Obsidian-dark native interface",
		"Side-by-side · no admin needed",
	}
	fPerk := r.fonts.face(FontRegular, 11.5*s)
	for i, p := range perks {
		py := ly + 236 + float64(i)*28
		fillCircle(dst, (lx+30)*s, (py+7)*s, 7.5*s, color.NRGBA{32, 36, 52, 255})
		drawCheckmark(dst, (lx+30)*s, (py+7)*s, 9.5*s, 1.5*s, colEmber)
		drawText(dst, fPerk, (lx+46)*s, py*s, colTextSoft, p)
	}

	// Right column content
	rx, rw := 302.0, 390.0
	eyebrow := "READY TO INSTALL"
	eyeDot := colEmber
	if st.OfflineZip != "" {
		eyebrow = "OFFLINE PACKAGE DETECTED"
		eyeDot = colEmerald
	}
	fEye := r.fonts.face(FontSemiBold, 10*s)
	fillCircle(dst, (rx+4)*s, 84*s, 3.5*s, eyeDot)
	drawText(dst, fEye, (rx+14)*s, 78*s, eyeDot, eyebrow)

	fH1 := r.fonts.face(FontDisplay, 31*s)
	drawText(dst, fH1, rx*s, 99*s, colText, "Install Onyz Browser")

	fBody := r.fonts.face(FontRegular, 13*s)
	lines := wrapText(fBody, "Fast, private browsing engineered for focus and dark clarity. Installs cleanly to your Windows user profile without modifying Brave or Chrome.", rw*s)
	for i, ln := range lines {
		drawText(dst, fBody, rx*s, (143+float64(i)*19)*s, colTextMuted, ln)
	}

	// Spec summary card
	sy := 214.0
	fillRoundRect(dst, rx*s, sy*s, rw*s, 116*s, 12*s, color.NRGBA{15, 17, 24, 225})
	strokeRoundRect(dst, rx*s, sy*s, rw*s, 116*s, 12*s, max(1, s), colBorder)

	pkgLabel := fmt.Sprintf("OnyzBrowser-%s-win64.zip (Online)", st.Version)
	if st.OfflineZip != "" {
		pkgLabel = filepath.Base(st.OfflineZip) + " (Offline)"
	}
	fKey := r.fonts.face(FontMedium, 11*s)
	fVal := r.fonts.face(FontRegular, 11.5*s)
	rows := [][2]string{
		{"Destination", truncateMiddle(fVal, st.InstallDir, (rw-126)*s)},
		{"Package", truncateEnd(fVal, pkgLabel, (rw-126)*s)},
		{"Integrity", "SHA-256 verified · Clean uninstall"},
	}
	for i, kv := range rows {
		ry := sy + 14 + float64(i)*32
		if i > 0 {
			hLine(dst, int((rx+16)*s), int((ry-7)*s), int((rw-32)*s), max(1, int(s)), color.NRGBA{29, 32, 44, 200})
		}
		drawText(dst, fKey, (rx+16)*s, ry*s, colTextMuted, kv[0])
		drawText(dst, fVal, (rx+108)*s, ry*s, colTextSoft, kv[1])
	}

	// Buttons (aligned cleanly with summary card width rw=390)
	by := 356.0
	addHit(CtrlInstallNow, rx, by, 236, 44)
	addHit(CtrlCustomize, rx+250, by, 140, 44)
	r.drawPrimaryBtn(dst, st, s, CtrlInstallNow, rx, by, 236, 44, "Install Now", false)
	r.drawSecondaryBtn(dst, st, s, CtrlCustomize, rx+250, by, 140, 44, "Customize")
}

func (r *Renderer) drawCustomize(dst *image.RGBA, st *State, s float64, addHit func(ControlID, float64, float64, float64, float64)) {
	px, pw := 34.0, LogicalWidth-68.0
	fH1 := r.fonts.face(FontDisplay, 24*s)
	drawText(dst, fH1, px*s, 68*s, colText, "Customize Installation")
	fSub := r.fonts.face(FontRegular, 12.5*s)
	drawText(dst, fSub, px*s, 100*s, colTextMuted, "Choose the install folder, optional offline archive, and Windows integration.")

	fLbl := r.fonts.face(FontSemiBold, 11*s)
	fIn := r.fonts.face(FontRegular, 12*s)

	// Install location
	drawText(dst, fLbl, px*s, 134*s, colTextSoft, "INSTALL LOCATION")
	fillRoundRect(dst, px*s, 152*s, (pw-118)*s, 36*s, 8*s, color.NRGBA{13, 15, 21, 245})
	strokeRoundRect(dst, px*s, 152*s, (pw-118)*s, 36*s, 8*s, max(1, s), colBorder)
	drawText(dst, fIn, (px+12)*s, 163*s, colText, truncateMiddle(fIn, st.InstallDir, (pw-142)*s))
	addHit(CtrlBrowseDir, px+pw-106, 152, 106, 36)
	r.drawSecondaryBtn(dst, st, s, CtrlBrowseDir, px+pw-106, 152, 106, 36, "Browse...")

	// Package source
	drawText(dst, fLbl, px*s, 200*s, colTextSoft, "PACKAGE SOURCE (ONLINE RELEASE OR LOCAL ZIP)")
	fillRoundRect(dst, px*s, 218*s, (pw-118)*s, 36*s, 8*s, color.NRGBA{13, 15, 21, 245})
	strokeRoundRect(dst, px*s, 218*s, (pw-118)*s, 36*s, 8*s, max(1, s), colBorder)
	srcText := "Online · " + st.ReleaseURL
	srcCol := colTextSoft
	if st.OfflineZip != "" {
		srcText = "Offline · " + st.OfflineZip
		srcCol = colEmerald
	}
	drawText(dst, fIn, (px+12)*s, 229*s, srcCol, truncateMiddle(fIn, srcText, (pw-142)*s))
	addHit(CtrlBrowseZip, px+pw-106, 218, 106, 36)
	r.drawSecondaryBtn(dst, st, s, CtrlBrowseZip, px+pw-106, 218, 106, 36, "Select ZIP...")

	// 2x2 Options checkboxes
	type optItem struct {
		id      ControlID
		label   string
		checked bool
	}
	items := []optItem{
		{CtrlOptDesktop, "Create Desktop shortcut", st.OptDesktop},
		{CtrlOptStartMenu, "Add to Start Menu", st.OptStartMenu},
		{CtrlOptRegister, "Register uninstaller in Settings", st.OptRegister},
		{CtrlOptLaunch, "Launch Onyz when finished", st.OptLaunch},
	}
	fOpt := r.fonts.face(FontRegular, 12.5*s)
	colW := (pw - 20) / 2
	for i, it := range items {
		col := i % 2
		row := i / 2
		ox := px + float64(col)*(colW+20)
		oy := 274.0 + float64(row)*36
		addHit(it.id, ox, oy, colW, 28)

		bx, by, bsz := ox, oy+4, 18.0
		if it.checked {
			fillRoundRectGrad(dst, bx*s, by*s, bsz*s, bsz*s, 5*s, 0, true)
			drawCheckmark(dst, (bx+bsz/2)*s, (by+bsz/2)*s, 11*s, 1.9*s, colText)
		} else {
			bc := colBorder
			if st.Hover == it.id {
				bc = colBorderHi
			}
			fillRoundRect(dst, bx*s, by*s, bsz*s, bsz*s, 5*s, color.NRGBA{15, 17, 24, 255})
			strokeRoundRect(dst, bx*s, by*s, bsz*s, bsz*s, 5*s, max(1, s), bc)
		}
		drawText(dst, fOpt, (bx+28)*s, (oy+6)*s, colTextSoft, it.label)
	}

	// Bottom bar
	addHit(CtrlBack, px, 358, 104, 42)
	addHit(CtrlInstallNow, px+pw-190, 358, 190, 42)
	r.drawSecondaryBtn(dst, st, s, CtrlBack, px, 358, 104, 42, "Back")
	r.drawPrimaryBtn(dst, st, s, CtrlInstallNow, px+pw-190, 358, 190, 42, "Install Onyz", false)
}

func (r *Renderer) drawInstalling(dst *image.RGBA, st *State, s float64, addHit func(ControlID, float64, float64, float64, float64)) {
	cx := LogicalWidth / 2.0
	cy := 152.0
	addGlow(dst, (cx-18)*s, cy*s, 72*s, 72*s, colEmber, 0.22)
	addGlow(dst, (cx+18)*s, cy*s, 72*s, 72*s, colViolet, 0.22)

	drawSpinnerArc(dst, cx*s, cy*s, 61*s, 3.2*s, st.AnimTime*3.2-math.Pi/2)
	logoPx := int(math.Round(78 * s))
	compositeNRGBA(dst, r.logoAt(logoPx), int(math.Round(cx*s))-logoPx/2, int(math.Round(cy*s))-logoPx/2)

	title := st.StatusTitle
	if title == "" {
		title = "Installing Onyz Browser..."
	}
	fH1 := r.fonts.face(FontDisplay, 23*s)
	drawTextCentered(dst, fH1, cx*s, 238*s, colText, title)

	fDet := r.fonts.face(FontRegular, 12*s)
	det := truncateEnd(fDet, st.StatusDetail, 540*s)
	drawTextCentered(dst, fDet, cx*s, 266*s, colTextMuted, det)

	// Progress bar
	bx, by, bw, bh := 96.0, 294.0, LogicalWidth-192.0, 12.0
	fillRoundRect(dst, bx*s, by*s, bw*s, bh*s, 6*s, color.NRGBA{22, 25, 36, 255})
	strokeRoundRect(dst, bx*s, by*s, bw*s, bh*s, 6*s, max(1, s), colBorder)

	pct := clamp01(st.Progress)
	fw := math.Max(12, bw*pct)
	if pct > 0.005 {
		addGlow(dst, (bx+fw)*s, (by+bh/2)*s, 26*s, 14*s, colViolet, 0.28)
		fillRoundRectGrad(dst, bx*s, by*s, fw*s, bh*s, 6*s, 0.04, true)
	}

	// Milestones + percent
	steps := []string{"Fetch", "Verify", "Extract", "Finish"}
	fStep := r.fonts.face(FontMedium, 11*s)
	sx := bx
	for i, lbl := range steps {
		dotCol := color.NRGBA{56, 61, 82, 255}
		txtCol := colTextMuted
		if i < st.Phase {
			dotCol = colEmerald
			txtCol = colTextSoft
		} else if i == st.Phase {
			dotCol = colEmber
			txtCol = colText
		}
		fillCircle(dst, (sx+4)*s, (by+27)*s, 3.5*s, dotCol)
		drawText(dst, fStep, (sx+13)*s, (by+21)*s, txtCol, lbl)
		sx += 88
	}
	fPct := r.fonts.face(FontSemiBold, 12*s)
	drawTextRight(dst, fPct, (bx+bw)*s, (by+20)*s, colText, fmt.Sprintf("%d%%", int(math.Round(pct*100))))

	addHit(CtrlCancel, cx-58, 358, 116, 38)
	r.drawSecondaryBtn(dst, st, s, CtrlCancel, cx-58, 358, 116, 38, "Cancel")
}

func (r *Renderer) drawComplete(dst *image.RGBA, st *State, s float64, addHit func(ControlID, float64, float64, float64, float64)) {
	cx := LogicalWidth / 2.0
	addGlow(dst, cx*s, 140*s, 96*s, 72*s, colEmerald, 0.22)
	addGlow(dst, (cx-36)*s, 140*s, 64*s, 64*s, colEmber, 0.14)

	logoPx := int(math.Round(86 * s))
	compositeNRGBA(dst, r.logoAt(logoPx), int(math.Round(cx*s))-logoPx/2, int(math.Round(96*s)))
	// Emerald check badge
	fillCircle(dst, (cx+34)*s, 174*s, 15*s, colVoid)
	fillCircle(dst, (cx+34)*s, 174*s, 12.5*s, colEmerald)
	drawCheckmark(dst, (cx+34)*s, 174*s, 14*s, 2.2*s, colVoid)

	fH1 := r.fonts.face(FontDisplay, 27*s)
	drawTextCentered(dst, fH1, cx*s, 218*s, colText, "Onyz Browser is ready")
	fSub := r.fonts.face(FontRegular, 13*s)
	drawTextCentered(dst, fSub, cx*s, 248*s, colTextMuted, fmt.Sprintf("Version %s was installed cleanly to your Windows user profile.", st.Version))

	// Summary pill box
	bx, bw := 112.0, LogicalWidth-224.0
	fillRoundRect(dst, bx*s, 274*s, bw*s, 54*s, 10*s, color.NRGBA{15, 17, 24, 230})
	strokeRoundRect(dst, bx*s, 274*s, bw*s, 54*s, 10*s, max(1, s), color.NRGBA{40, 74, 62, 180})
	fLbl := r.fonts.face(FontMedium, 10.5*s)
	fVal := r.fonts.face(FontRegular, 11.5*s)
	drawTextCentered(dst, fLbl, cx*s, 290*s, colEmerald, "INSTALLED LOCATION")
	drawTextCentered(dst, fVal, cx*s, 310*s, colTextSoft, truncateMiddle(fVal, st.InstallDir, (bw-36)*s))

	addHit(CtrlLaunch, cx-176, 354, 212, 44)
	addHit(CtrlFinishClose, cx+50, 354, 126, 44)
	r.drawPrimaryBtn(dst, st, s, CtrlLaunch, cx-176, 354, 212, 44, "Launch Onyz", false)
	r.drawSecondaryBtn(dst, st, s, CtrlFinishClose, cx+50, 354, 126, 44, "Close")
}

func (r *Renderer) drawError(dst *image.RGBA, st *State, s float64, addHit func(ControlID, float64, float64, float64, float64)) {
	cx := LogicalWidth / 2.0
	addGlow(dst, cx*s, 128*s, 92*s, 64*s, colDanger, 0.18)

	fillCircle(dst, cx*s, 126*s, 30*s, colDangerDark)
	strokeRoundRect(dst, (cx-30)*s, 96*s, 60*s, 60*s, 30*s, 1.5*s, colDanger)
	strokeSegment(dst, cx*s, 112*s, cx*s, 129*s, 3.2*s, colDanger)
	fillCircle(dst, cx*s, 138*s, 2.2*s, colDanger)

	fH1 := r.fonts.face(FontDisplay, 24*s)
	drawTextCentered(dst, fH1, cx*s, 182*s, colText, "Package couldn't be retrieved")

	bx, bw := 72.0, LogicalWidth-144.0
	fillRoundRect(dst, bx*s, 208*s, bw*s, 118*s, 12*s, color.NRGBA{17, 16, 22, 235})
	strokeRoundRect(dst, bx*s, 208*s, bw*s, 118*s, 12*s, max(1, s), color.NRGBA{110, 42, 52, 190})

	fErr := r.fonts.face(FontMedium, 12*s)
	errLines := wrapText(fErr, st.ErrorMessage, (bw-40)*s)
	for i, ln := range errLines {
		if i >= 2 {
			break
		}
		drawTextCentered(dst, fErr, cx*s, (232+float64(i)*18)*s, color.NRGBA{252, 165, 165, 255}, ln)
	}
	hint := st.ErrorHint
	if hint == "" {
		hint = "Build OnyzBrowser-1.0.0-win64.zip following BUILD_WINDOWS.md, publish it to your GitHub Release, or pick a local ZIP below."
	}
	fHint := r.fonts.face(FontRegular, 11.5*s)
	hLines := wrapText(fHint, hint, (bw-48)*s)
	for i, ln := range hLines {
		if i >= 3 {
			break
		}
		drawTextCentered(dst, fHint, cx*s, (276+float64(i)*17)*s, colTextMuted, ln)
	}

	addHit(CtrlPickZipErr, cx-214, 354, 184, 42)
	addHit(CtrlRetry, cx-16, 354, 112, 42)
	addHit(CtrlFinishClose, cx+110, 354, 104, 42)
	r.drawPrimaryBtn(dst, st, s, CtrlPickZipErr, cx-214, 354, 184, 42, "Select Local ZIP...", false)
	r.drawSecondaryBtn(dst, st, s, CtrlRetry, cx-16, 354, 112, 42, "Retry")
	r.drawSecondaryBtn(dst, st, s, CtrlFinishClose, cx+110, 354, 104, 42, "Close")
}

func (r *Renderer) drawUninstall(dst *image.RGBA, st *State, s float64, addHit func(ControlID, float64, float64, float64, float64)) {
	cx := LogicalWidth / 2.0
	logoPx := int(math.Round(78 * s))
	compositeNRGBA(dst, r.logoAt(logoPx), int(math.Round(cx*s))-logoPx/2, int(math.Round(96*s)))

	if st.UninstallDone {
		fH1 := r.fonts.face(FontDisplay, 25*s)
		drawTextCentered(dst, fH1, cx*s, 210*s, colText, "Onyz Browser removed")
		fSub := r.fonts.face(FontRegular, 13*s)
		drawTextCentered(dst, fSub, cx*s, 242*s, colTextMuted, "Application files, shortcuts, and Windows registry entries were cleaned up.")
		addHit(CtrlFinishClose, cx-74, 344, 148, 42)
		r.drawSecondaryBtn(dst, st, s, CtrlFinishClose, cx-74, 344, 148, 42, "Close")
		return
	}

	fH1 := r.fonts.face(FontDisplay, 25*s)
	drawTextCentered(dst, fH1, cx*s, 208*s, colText, "Uninstall Onyz Browser?")
	fSub := r.fonts.face(FontRegular, 12.5*s)
	drawTextCentered(dst, fSub, cx*s, 238*s, colTextMuted, "Removes the browser application, shortcuts, and Settings entry. Your User Data stays intact.")

	bx, bw := 112.0, LogicalWidth-224.0
	fillRoundRect(dst, bx*s, 266*s, bw*s, 46*s, 10*s, color.NRGBA{16, 18, 25, 235})
	strokeRoundRect(dst, bx*s, 266*s, bw*s, 46*s, 10*s, max(1, s), colBorder)
	fVal := r.fonts.face(FontRegular, 11.5*s)
	drawTextCentered(dst, fVal, cx*s, 289*s, colTextSoft, truncateMiddle(fVal, st.InstallDir, (bw-32)*s))

	addHit(CtrlConfirmUninst, cx-160, 346, 178, 42)
	addHit(CtrlFinishClose, cx+32, 346, 128, 42)
	r.drawPrimaryBtn(dst, st, s, CtrlConfirmUninst, cx-160, 346, 178, 42, "Uninstall", true)
	r.drawSecondaryBtn(dst, st, s, CtrlFinishClose, cx+32, 346, 128, 42, "Cancel")
}
