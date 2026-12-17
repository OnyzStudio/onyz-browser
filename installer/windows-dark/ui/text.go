package ui

import (
	"fmt"
	"image"
	"image/color"
	"strings"

	"github.com/onyz-browser/onyz-installer/assets"
	"golang.org/x/image/font"
	"golang.org/x/image/font/opentype"
	"golang.org/x/image/math/fixed"
)

type FontWeight int

const (
	FontRegular FontWeight = iota
	FontMedium
	FontSemiBold
	FontBold
	FontDisplay
)

type fontBank struct {
	parsed map[FontWeight]*opentype.Font
	cache  map[string]font.Face
}

func newFontBank() (*fontBank, error) {
	load := func(data []byte) (*opentype.Font, error) {
		return opentype.Parse(data)
	}
	reg, err := load(assets.InterRegularTTF)
	if err != nil {
		return nil, err
	}
	med, err := load(assets.InterMediumTTF)
	if err != nil {
		return nil, err
	}
	semi, err := load(assets.InterSemiBoldTTF)
	if err != nil {
		return nil, err
	}
	bold, err := load(assets.InterBoldTTF)
	if err != nil {
		return nil, err
	}
	disp, err := load(assets.SpaceGroteskBoldTTF)
	if err != nil {
		return nil, err
	}
	return &fontBank{
		parsed: map[FontWeight]*opentype.Font{
			FontRegular:  reg,
			FontMedium:   med,
			FontSemiBold: semi,
			FontBold:     bold,
			FontDisplay:  disp,
		},
		cache: make(map[string]font.Face),
	}, nil
}

func (fb *fontBank) face(w FontWeight, sizePx float64) font.Face {
	key := fmt.Sprintf("%d:%.2f", w, sizePx)
	if f, ok := fb.cache[key]; ok {
		return f
	}
	hint := font.HintingNone
	if sizePx <= 15 {
		hint = font.HintingFull
	}
	f, err := opentype.NewFace(fb.parsed[w], &opentype.FaceOptions{
		Size:    sizePx,
		DPI:     72,
		Hinting: hint,
	})
	if err != nil {
		panic(err)
	}
	fb.cache[key] = f
	return f
}

func measureText(face font.Face, s string) float64 {
	return float64(font.MeasureString(face, s)) / 64.0
}

// drawText draws left-aligned text whose visual cap-top sits near yTop (using ascent).
func drawText(dst *image.RGBA, face font.Face, x, yTop float64, c color.NRGBA, s string) {
	m := face.Metrics()
	ascent := float64(m.Ascent) / 64.0
	d := &font.Drawer{
		Dst:  dst,
		Src:  image.NewUniform(color.RGBA{c.R, c.G, c.B, 255}),
		Face: face,
		Dot:  fixed.P(int(x+0.5), int(yTop+ascent+0.5)),
	}
	d.DrawString(s)
}

func drawTextCentered(dst *image.RGBA, face font.Face, cx, cy float64, c color.NRGBA, s string) {
	tw := measureText(face, s)
	m := face.Metrics()
	capH := float64(m.CapHeight) / 64.0
	if capH <= 0 {
		capH = float64(m.Ascent) / 64.0 * 0.72
	}
	d := &font.Drawer{
		Dst:  dst,
		Src:  image.NewUniform(color.RGBA{c.R, c.G, c.B, 255}),
		Face: face,
		Dot:  fixed.P(int(cx-tw/2+0.5), int(cy+capH/2+0.5)),
	}
	d.DrawString(s)
}

func drawTextRight(dst *image.RGBA, face font.Face, xRight, yTop float64, c color.NRGBA, s string) {
	tw := measureText(face, s)
	drawText(dst, face, xRight-tw, yTop, c, s)
}

func wrapText(face font.Face, s string, maxW float64) []string {
	words := strings.Fields(s)
	if len(words) == 0 {
		return nil
	}
	var lines []string
	cur := words[0]
	for _, w := range words[1:] {
		cand := cur + " " + w
		if measureText(face, cand) <= maxW {
			cur = cand
		} else {
			lines = append(lines, cur)
			cur = w
		}
	}
	lines = append(lines, cur)
	return lines
}

func truncateEnd(face font.Face, s string, maxW float64) string {
	if measureText(face, s) <= maxW {
		return s
	}
	runes := []rune(s)
	for len(runes) > 3 {
		runes = runes[:len(runes)-1]
		cand := string(runes) + "..."
		if measureText(face, cand) <= maxW {
			return cand
		}
	}
	return "..."
}

func truncateMiddle(face font.Face, s string, maxW float64) string {
	if measureText(face, s) <= maxW {
		return s
	}
	runes := []rune(s)
	if len(runes) < 8 {
		return truncateEnd(face, s, maxW)
	}
	left := len(runes)/2 - 1
	right := len(runes)/2 + 1
	for left > 3 && right < len(runes)-3 {
		cand := string(runes[:left]) + "..." + string(runes[right:])
		if measureText(face, cand) <= maxW {
			return cand
		}
		if left >= len(runes)-right {
			left--
		} else {
			right++
		}
	}
	return truncateEnd(face, s, maxW)
}
