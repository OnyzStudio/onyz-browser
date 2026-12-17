package ui

import (
	"image"
	"image/color"
	"math"
)

// Palette drawn directly from the Onyz Browser emblem.
var (
	colVoid        = color.NRGBA{10, 11, 16, 255}
	colSurface     = color.NRGBA{18, 20, 28, 255}
	colSurface2    = color.NRGBA{23, 26, 36, 255}
	colBorder      = color.NRGBA{37, 41, 56, 255}
	colBorderHi    = color.NRGBA{58, 64, 86, 255}
	colText        = color.NRGBA{244, 246, 252, 255}
	colTextSoft    = color.NRGBA{184, 190, 208, 255}
	colTextMuted   = color.NRGBA{128, 136, 160, 255}
	colEmber       = color.NRGBA{255, 104, 59, 255}
	colMagenta     = color.NRGBA{224, 62, 125, 255}
	colViolet      = color.NRGBA{123, 63, 228, 255}
	colEmerald     = color.NRGBA{52, 211, 153, 255}
	colEmeraldDark = color.NRGBA{18, 52, 42, 255}
	colDanger      = color.NRGBA{239, 68, 68, 255}
	colDangerDark  = color.NRGBA{64, 20, 26, 255}
)

func clamp01(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 1 {
		return 1
	}
	return v
}

func lerpU8(a, b uint8, t float64) uint8 {
	return uint8(math.Round(float64(a)*(1-t) + float64(b)*t))
}

func brandGrad(t float64) color.NRGBA {
	t = clamp01(t)
	if t < 0.5 {
		k := t * 2
		return color.NRGBA{
			R: lerpU8(colEmber.R, colMagenta.R, k),
			G: lerpU8(colEmber.G, colMagenta.G, k),
			B: lerpU8(colEmber.B, colMagenta.B, k),
			A: 255,
		}
	}
	k := (t - 0.5) * 2
	return color.NRGBA{
		R: lerpU8(colMagenta.R, colViolet.R, k),
		G: lerpU8(colMagenta.G, colViolet.G, k),
		B: lerpU8(colMagenta.B, colViolet.B, k),
		A: 255,
	}
}

func brighten(c color.NRGBA, delta float64) color.NRGBA {
	adj := func(v uint8) uint8 {
		n := float64(v) + delta*255
		if n < 0 {
			n = 0
		}
		if n > 255 {
			n = 255
		}
		return uint8(n)
	}
	return color.NRGBA{adj(c.R), adj(c.G), adj(c.B), c.A}
}

// blendPixel blends straight-alpha src over opaque/straight dst stored in *image.RGBA.
func blendPixel(dst *image.RGBA, x, y int, c color.NRGBA, cov float64) {
	if cov <= 0 || c.A == 0 {
		return
	}
	if x < 0 || y < 0 || x >= dst.Bounds().Dx() || y >= dst.Bounds().Dy() {
		return
	}
	a := (float64(c.A) / 255.0) * clamp01(cov)
	if a <= 0 {
		return
	}
	i := dst.PixOffset(x, y)
	if a >= 0.999 {
		dst.Pix[i] = c.R
		dst.Pix[i+1] = c.G
		dst.Pix[i+2] = c.B
		dst.Pix[i+3] = 255
		return
	}
	inv := 1.0 - a
	dst.Pix[i] = uint8(float64(c.R)*a + float64(dst.Pix[i])*inv)
	dst.Pix[i+1] = uint8(float64(c.G)*a + float64(dst.Pix[i+1])*inv)
	dst.Pix[i+2] = uint8(float64(c.B)*a + float64(dst.Pix[i+2])*inv)
	dst.Pix[i+3] = 255
}

func addGlow(dst *image.RGBA, cx, cy, rx, ry float64, c color.NRGBA, strength float64) {
	w, h := dst.Bounds().Dx(), dst.Bounds().Dy()
	x0 := max(0, int(cx-rx*2.2))
	x1 := min(w-1, int(cx+rx*2.2))
	y0 := max(0, int(cy-ry*2.2))
	y1 := min(h-1, int(cy+ry*2.2))
	invRx := 1.0 / rx
	invRy := 1.0 / ry
	for y := y0; y <= y1; y++ {
		dy := (float64(y) + 0.5 - cy) * invRy
		dy2 := dy * dy
		row := dst.PixOffset(x0, y)
		for x := x0; x <= x1; x++ {
			dx := (float64(x) + 0.5 - cx) * invRx
			d2 := dx*dx + dy2
			if d2 > 4.8 {
				row += 4
				continue
			}
			g := math.Exp(-d2) * strength
			if g < 0.002 {
				row += 4
				continue
			}
			nr := float64(dst.Pix[row]) + float64(c.R)*g
			ng := float64(dst.Pix[row+1]) + float64(c.G)*g
			nb := float64(dst.Pix[row+2]) + float64(c.B)*g
			if nr > 255 {
				nr = 255
			}
			if ng > 255 {
				ng = 255
			}
			if nb > 255 {
				nb = 255
			}
			dst.Pix[row] = uint8(nr)
			dst.Pix[row+1] = uint8(ng)
			dst.Pix[row+2] = uint8(nb)
			row += 4
		}
	}
}

func sdRoundBox(px, py, cx, cy, hx, hy, r float64) float64 {
	qx := math.Abs(px-cx) - hx + r
	qy := math.Abs(py-cy) - hy + r
	out := math.Hypot(math.Max(qx, 0), math.Max(qy, 0))
	in := math.Min(math.Max(qx, qy), 0)
	return out + in - r
}

func fillRoundRect(dst *image.RGBA, x, y, w, h, r float64, fill color.NRGBA) {
	if w <= 0 || h <= 0 {
		return
	}
	if r > math.Min(w, h)/2 {
		r = math.Min(w, h) / 2
	}
	cx, cy := x+w/2, y+h/2
	hx, hy := w/2, h/2
	x0 := max(0, int(math.Floor(x-1)))
	x1 := min(dst.Bounds().Dx()-1, int(math.Ceil(x+w+1)))
	y0 := max(0, int(math.Floor(y-1)))
	y1 := min(dst.Bounds().Dy()-1, int(math.Ceil(y+h+1)))
	for py := y0; py <= y1; py++ {
		for px := x0; px <= x1; px++ {
			d := sdRoundBox(float64(px)+0.5, float64(py)+0.5, cx, cy, hx, hy, r)
			if d < 0.65 {
				cov := clamp01(0.5 - d)
				blendPixel(dst, px, py, fill, cov)
			}
		}
	}
}

func strokeRoundRect(dst *image.RGBA, x, y, w, h, r, thick float64, stroke color.NRGBA) {
	if w <= 0 || h <= 0 || thick <= 0 {
		return
	}
	if r > math.Min(w, h)/2 {
		r = math.Min(w, h) / 2
	}
	cx, cy := x+w/2, y+h/2
	hx, hy := w/2-thick/2, h/2-thick/2
	ir := math.Max(0, r-thick/2)
	half := thick / 2
	x0 := max(0, int(math.Floor(x-1)))
	x1 := min(dst.Bounds().Dx()-1, int(math.Ceil(x+w+1)))
	y0 := max(0, int(math.Floor(y-1)))
	y1 := min(dst.Bounds().Dy()-1, int(math.Ceil(y+h+1)))
	for py := y0; py <= y1; py++ {
		for px := x0; px <= x1; px++ {
			d := math.Abs(sdRoundBox(float64(px)+0.5, float64(py)+0.5, cx, cy, hx, hy, ir)) - half
			if d < 0.65 {
				cov := clamp01(0.5 - d)
				blendPixel(dst, px, py, stroke, cov)
			}
		}
	}
}

func fillRoundRectGrad(dst *image.RGBA, x, y, w, h, r float64, boost float64, sheen bool) {
	if w <= 0 || h <= 0 {
		return
	}
	if r > math.Min(w, h)/2 {
		r = math.Min(w, h) / 2
	}
	cx, cy := x+w/2, y+h/2
	hx, hy := w/2, h/2
	x0 := max(0, int(math.Floor(x-1)))
	x1 := min(dst.Bounds().Dx()-1, int(math.Ceil(x+w+1)))
	y0 := max(0, int(math.Floor(y-1)))
	y1 := min(dst.Bounds().Dy()-1, int(math.Ceil(y+h+1)))
	for py := y0; py <= y1; py++ {
		fy := float64(py) + 0.5
		vFrac := clamp01((fy - y) / h)
		for px := x0; px <= x1; px++ {
			fx := float64(px) + 0.5
			d := sdRoundBox(fx, fy, cx, cy, hx, hy, r)
			if d >= 0.65 {
				continue
			}
			cov := clamp01(0.5 - d)
			t := clamp01((fx - x) / w)
			c := brandGrad(t)
			if sheen {
				// Subtle glossy top edge highlight + tiny vertical depth
				top := math.Exp(-vFrac*6.0) * 0.14
				c = brighten(c, boost+top-vFrac*0.06)
			} else if boost != 0 {
				c = brighten(c, boost)
			}
			blendPixel(dst, px, py, c, cov)
		}
	}
}

func fillCircle(dst *image.RGBA, cx, cy, r float64, c color.NRGBA) {
	x0 := max(0, int(math.Floor(cx-r-1)))
	x1 := min(dst.Bounds().Dx()-1, int(math.Ceil(cx+r+1)))
	y0 := max(0, int(math.Floor(cy-r-1)))
	y1 := min(dst.Bounds().Dy()-1, int(math.Ceil(cy+r+1)))
	for py := y0; py <= y1; py++ {
		dy := float64(py) + 0.5 - cy
		for px := x0; px <= x1; px++ {
			dx := float64(px) + 0.5 - cx
			d := math.Hypot(dx, dy) - r
			if d < 0.65 {
				blendPixel(dst, px, py, c, clamp01(0.5-d))
			}
		}
	}
}

func strokeSegment(dst *image.RGBA, x1, y1, x2, y2, thick float64, c color.NRGBA) {
	half := thick / 2
	minX := max(0, int(math.Floor(math.Min(x1, x2)-half-1)))
	maxX := min(dst.Bounds().Dx()-1, int(math.Ceil(math.Max(x1, x2)+half+1)))
	minY := max(0, int(math.Floor(math.Min(y1, y2)-half-1)))
	maxY := min(dst.Bounds().Dy()-1, int(math.Ceil(math.Max(y1, y2)+half+1)))
	dx, dy := x2-x1, y2-y1
	l2 := dx*dx + dy*dy
	if l2 < 1e-6 {
		fillCircle(dst, x1, y1, half, c)
		return
	}
	for py := minY; py <= maxY; py++ {
		fy := float64(py) + 0.5
		for px := minX; px <= maxX; px++ {
			fx := float64(px) + 0.5
			t := clamp01(((fx-x1)*dx + (fy-y1)*dy) / l2)
			projX, projY := x1+t*dx, y1+t*dy
			d := math.Hypot(fx-projX, fy-projY) - half
			if d < 0.65 {
				blendPixel(dst, px, py, c, clamp01(0.5-d))
			}
		}
	}
}

func drawCheckmark(dst *image.RGBA, cx, cy, sz, thick float64, c color.NRGBA) {
	strokeSegment(dst, cx-sz*0.36, cy+sz*0.02, cx-sz*0.08, cy+sz*0.30, thick, c)
	strokeSegment(dst, cx-sz*0.08, cy+sz*0.30, cx+sz*0.38, cy-sz*0.26, thick, c)
}

func drawSpinnerArc(dst *image.RGBA, cx, cy, r, thick, angleRad float64) {
	// Subtle static track
	half := thick / 2
	x0 := max(0, int(math.Floor(cx-r-half-2)))
	x1 := min(dst.Bounds().Dx()-1, int(math.Ceil(cx+r+half+2)))
	y0 := max(0, int(math.Floor(cy-r-half-2)))
	y1 := min(dst.Bounds().Dy()-1, int(math.Ceil(cy+r+half+2)))
	sweep := math.Pi * 1.15
	for py := y0; py <= y1; py++ {
		dy := float64(py) + 0.5 - cy
		for px := x0; px <= x1; px++ {
			dx := float64(px) + 0.5 - cx
			dist := math.Hypot(dx, dy)
			dr := math.Abs(dist-r) - half
			if dr >= 0.7 {
				continue
			}
			cov := clamp01(0.5 - dr)
			// Base ring track
			blendPixel(dst, px, py, color.NRGBA{34, 38, 52, 220}, cov)
			ang := math.Atan2(dy, dx)
			rel := math.Mod(ang-angleRad+4*math.Pi, 2*math.Pi)
			if rel < sweep {
				t := rel / sweep
				gc := brandGrad(t)
				gc.A = uint8(255 * clamp01(t*1.25))
				blendPixel(dst, px, py, gc, cov)
			}
		}
	}
}

func hLine(dst *image.RGBA, x, y, w, h int, c color.NRGBA) {
	for py := y; py < y+h; py++ {
		for px := x; px < x+w; px++ {
			blendPixel(dst, px, py, c, 1)
		}
	}
}

func compositeNRGBA(dst *image.RGBA, src *image.NRGBA, dx, dy int) {
	sw, sh := src.Bounds().Dx(), src.Bounds().Dy()
	for y := 0; y < sh; y++ {
		for x := 0; x < sw; x++ {
			si := src.PixOffset(x, y)
			a := src.Pix[si+3]
			if a == 0 {
				continue
			}
			blendPixel(dst, dx+x, dy+y, color.NRGBA{src.Pix[si], src.Pix[si+1], src.Pix[si+2], a}, 1)
		}
	}
}
