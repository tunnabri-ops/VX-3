# VX-3 — analogue video/photo filter studio

![tests](https://github.com/tunnabri-ops/VX-3/actions/workflows/test.yml/badge.svg)

VHS tracking bands, CRT phosphor grilles, Super 8 grain, halftone print —
**23 analogue effects and 10 presets** as pure pixel math in one
zero-dependency JavaScript file that runs identically in Node and in the
browser. A look is just a JSON **chain** of filters, so it can be copied,
pasted, versioned, and reproduced exactly (grain and glitch are seeded).

Inspired by [dmitrykurash/vhs-productions](https://github.com/dmitrykurash/vhs-productions);
all code here is original.

## Quick start

No install step — Node ≥ 18 is enough:

```sh
git clone https://github.com/tunnabri-ops/VX-3.git
cd VX-3
node src/cli.js serve            # web studio at http://localhost:2323
node --test                      # 21 tests
```

In the studio: open a photo (or take a webcam snapshot, or use the built-in
demo scene), click a preset, fine-tune 23 sliders, edit the date-stamp text,
hold the picture to compare with the original, then download a PNG. The
chain JSON under the presets updates live — paste it anywhere to recreate
the exact look.

## CLI

The CLI interchange format is PPM (P6/P3), the one image format that needs
no decoder library. Convert with any tool (`magick in.jpg out.ppm`), or use
the web studio for PNG/JPEG directly.

```sh
node src/cli.js presets
node src/cli.js filters
node src/cli.js demo out.ppm --preset vhs-1984
node src/cli.js apply in.ppm out.ppm --preset crt-arcade
node src/cli.js apply in.ppm out.ppm --filters grain=0.4,scanlines=0.3,chromatic=0.2
node src/cli.js apply in.ppm out.ppm --chain '[{"filter":"sepia","value":0.9}]' --seed 42
node src/cli.js validate --filters grain=0.4
node src/cli.js info in.ppm
```

Options: `--seed N` (grain/glitch/tracking randomness, default 1984),
`--time 0..1` (tracking-band position), `--stamp "TEXT"` (date-stamp text).

## Presets

| Preset | Look |
|---|---|
| `vhs-1984` | Worn rental tape: tracking band, colour bleed, date stamp |
| `crt-arcade` | Curved tube, phosphor grille, glow |
| `super-8` | Warm home-movie film, heavy grain |
| `polaroid-fade` | Washed instant-print colours |
| `newsprint` | Halftone dots on paper white |
| `noir` | Hard black and white, deep corners |
| `cyber-glitch` | Datamosh slices and channel split |
| `broadcast` | Over-sharpened studio camera, cool cast |
| `sepia-archive` | Century-old photograph |
| `gameboy` | Chunky pixels, posterised duotone |

## Filters

Every filter takes a value in `0..1`; `0` is always a no-op, so sliders can
rest at zero and chains compose safely.

`fade` · `contrast` · `saturation` · `warmth` · `cool` · `sepia` · `mono` ·
`duotone` · `posterize` · `pixelate` · `scanlines` · `grille` (aperture
grille) · `chromatic` (channel misregistration) · `grain` · `colorNoise` ·
`vignette` · `glitch` (slice displacement) · `tracking` (VHS band) ·
`barrel` (CRT curve) · `bloom` · `blur` · `halftone` · `stamp` (camcorder
date stamp with a built-in 3×5 bitmap font)

## Library use

```js
const VX3 = require('./src/vx3');
const img = VX3.decodePPM(require('fs').readFileSync('in.ppm'));
const out = VX3.applyPreset(img, 'super-8', { seed: 7 });
require('fs').writeFileSync('out.ppm', VX3.encodePPM(out));

// or build your own chain — array, pairs, or object map all work:
VX3.applyChain(img, { grain: 0.4, scanlines: 0.3 });
VX3.validateChain([{ filter: 'grain', value: 2 }]); // { ok:false, errors:[...] }
```

Images are plain `{ width, height, data }` RGBA buffers — the same shape as
the browser's `ImageData`, so the engine drops into canvas code unchanged.

## MCP server

For AI agents: `node src/mcp.js` speaks MCP over stdio with four tools —
`vx3_presets`, `vx3_filters`, `vx3_validate_chain`, and `vx3_apply_ppm`
(base64 PPM in/out, max 512×512). See `SKILL.md` for agent guidance.

## Honest limits

- The CLI reads/writes **PPM only** (no JPEG/PNG codec in zero
  dependencies); the web studio handles PNG/JPEG via the browser and
  exports PNG.
- Effects are still-image filters. The studio can animate grain/tracking
  over a still or webcam snapshot, but VX-3 does not process video files.
- The studio downscales photos to 960px on the long edge so sliders stay
  responsive; use the CLI/library for full-resolution batch work.
- The date-stamp font covers A–Z, 0–9 and `: . - /` (other characters
  render as spaces).

## Layout

```
src/vx3.js     the engine (Node + browser, UMD)
src/cli.js     CLI + web-studio server
src/mcp.js     MCP stdio server (4 tools)
web/index.html the studio (served by `vx3 serve`)
test/          node --test suite (21 tests)
examples/      sample chain JSON files
```

MIT licensed. Zero dependencies.
