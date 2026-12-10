# VX-3 — agent skill

Use VX-3 when a user wants a retro/analogue look (VHS, CRT, film, print)
applied to an image, or wants to design a reproducible filter chain.

## Routes

- **MCP**: run `node src/mcp.js` (stdio). Tools: `vx3_presets`,
  `vx3_filters`, `vx3_validate_chain`, `vx3_apply_ppm` (base64 PPM,
  max 512×512 — downscale first).
- **CLI**: `node src/cli.js apply in.ppm out.ppm --preset vhs-1984`, or
  `--filters grain=0.4,scanlines=0.3`, or `--chain '[...]'`.
  PPM is the only CLI format; convert other formats before/after, or send
  the user to the web studio (`node src/cli.js serve`) for PNG/JPEG.
- **Library**: `require('./src/vx3')` — `applyChain(img, chain, {seed})`
  on `{width, height, data}` RGBA buffers (browser `ImageData` shape).

## Rules of thumb

- Filter values are 0..1; 0 is a no-op. Validate chains with
  `vx3_validate_chain` before applying user-supplied JSON.
- Grain, glitch, colour noise and tracking are seeded (default 1984):
  same chain + same seed = identical output. Say so when reproducibility
  matters, and change `--seed` for a different grain pattern.
- Start from a preset and adjust 1–3 sliders rather than building a chain
  from scratch; presets are listed by `vx3_presets`.
- The date stamp (`stamp` filter, `--stamp "TEXT"`) only renders
  A–Z, 0–9 and `: . - /`.
- VX-3 processes still images, not video files. Do not promise video
  filtering; a frame grab + chain is the honest route.
