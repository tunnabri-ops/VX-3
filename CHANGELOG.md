# Changelog

## 1.0.0 — 2026-12-10

- First release: 23 analogue filters (fade, scanlines, aperture grille,
  chromatic shift, seeded grain/glitch, VHS tracking band, CRT barrel curve,
  halftone, camcorder date stamp, and more) as pure RGBA pixel math shared
  between Node and the browser.
- 10 presets (VHS 1984, CRT Arcade, Super 8, Polaroid Fade, Newsprint,
  Noir, Cyber Glitch, Broadcast News, Sepia Archive, Handheld LCD).
- Reproducible JSON filter chains with validation; seeded randomness.
- CLI (presets/filters/demo/apply/validate/info/serve) over PPM,
  web studio with photo upload, webcam snapshot, sliders, PNG export,
  and an MCP stdio server with 4 tools.
- 21 automated tests, zero dependencies.
