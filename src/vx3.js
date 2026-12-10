'use strict';
/*
 * VX-3 — analogue video/photo filter engine.
 * Pure pixel math on RGBA buffers: the same file runs in Node and in the
 * browser (UMD). Zero dependencies. Every effect is deterministic for a
 * given seed, so a chain JSON always reproduces the same frame.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VX3 = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const VERSION = '1.0.0';

  /* ---------- small utilities ---------- */
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

  // mulberry32: tiny deterministic PRNG, same sequence on every platform.
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createImage(width, height, fill) {
    const w = Math.max(1, Math.floor(width)), h = Math.max(1, Math.floor(height));
    const data = new Uint8ClampedArray(w * h * 4);
    const [r, g, b, a] = fill || [0, 0, 0, 255];
    for (let i = 0; i < data.length; i += 4) {
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a;
    }
    return { width: w, height: h, data };
  }

  function cloneImage(img) {
    return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
  }

  function assertImage(img) {
    if (!img || !Number.isInteger(img.width) || !Number.isInteger(img.height) ||
        !img.data || img.data.length !== img.width * img.height * 4) {
      throw new Error('expected an image {width, height, data: RGBA bytes}');
    }
  }

  /* A procedural test scene (sky, sun, hills, colour bars) so every preset
   * can be tried and tested without shipping a photo. */
  function demoScene(width, height) {
    const w = width || 480, h = height || 300;
    const img = createImage(w, h);
    const d = img.data;
    const bars = [[192,192,192],[192,192,0],[0,192,192],[0,192,0],[192,0,192],[192,0,0],[0,0,192]];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const t = y / h;
        let r = 40 + 120 * (1 - t), g = 90 + 110 * (1 - t), b = 180 - 60 * t; // sky
        const sunD = Math.hypot(x - w * 0.72, y - h * 0.3);
        if (sunD < h * 0.13) { r = 255; g = 214; b = 90; }                    // sun
        const hill = h * (0.68 + 0.08 * Math.sin(x / w * Math.PI * 2.2));
        if (y > hill) { const s = (y - hill) / (h - hill); r = 34 + 30 * s; g = 110 - 40 * s; b = 52; }
        if (y > h * 0.86) { const c = bars[Math.min(6, Math.floor(x / w * 7))]; [r, g, b] = c; } // colour bars
        if (x > w * 0.08 && x < w * 0.3 && y > h * 0.12 && y < h * 0.42) { r = 238; g = 238; b = 244; } // white card
        d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
      }
    }
    return img;
  }

  /* ---------- per-pixel helpers ---------- */
  function eachPixel(img, fn) {
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) fn(d, i);
  }
  const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

  function boxBlur(img, radius) {
    const { width: w, height: h } = img;
    const src = img.data, tmp = new Uint8ClampedArray(src.length), out = new Uint8ClampedArray(src.length);
    const r = Math.max(1, Math.round(radius));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sr = 0, sg = 0, sb = 0, n = 0;
      for (let k = -r; k <= r; k++) {
        const xx = clamp(x + k, 0, w - 1), i = (y * w + xx) * 4;
        sr += src[i]; sg += src[i + 1]; sb += src[i + 2]; n++;
      }
      const o = (y * w + x) * 4; tmp[o] = sr / n; tmp[o + 1] = sg / n; tmp[o + 2] = sb / n; tmp[o + 3] = 255;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sr = 0, sg = 0, sb = 0, n = 0;
      for (let k = -r; k <= r; k++) {
        const yy = clamp(y + k, 0, h - 1), i = (yy * w + x) * 4;
        sr += tmp[i]; sg += tmp[i + 1]; sb += tmp[i + 2]; n++;
      }
      const o = (y * w + x) * 4; out[o] = sr / n; out[o + 1] = sg / n; out[o + 2] = sb / n; out[o + 3] = 255;
    }
    return { width: w, height: h, data: out };
  }

  /* 3x5 bitmap font for the camcorder date stamp (A-Z, 0-9, : . - / space). */
  const FONT = {
    A:'010101111101101',B:'110101110101110',C:'011100100100011',D:'110101101101110',
    E:'111100110100111',F:'111100110100100',G:'011100101101011',H:'101101111101101',
    I:'111010010010111',J:'001001001101010',K:'101101110101101',L:'100100100100111',
    M:'101111111101101',N:'101111111111101',O:'010101101101010',P:'110101110100100',
    Q:'010101101110011',R:'110101110101101',S:'011100010001110',T:'111010010010010',
    U:'101101101101111',V:'101101101101010',W:'101101111111101',X:'101101010101101',
    Y:'101101010010010',Z:'111001010100111',
    '0':'111101101101111','1':'010110010010111','2':'110001010100111','3':'110001010001110',
    '4':'101101111001001','5':'111100110001110','6':'011100110101010','7':'111001010010010',
    '8':'010101010101010','9':'010101011001110',
    ':':'000010000010000','.':'000000000000010','-':'000000111000000','/':'001001010100100',
    ' ':'000000000000000',
  };
  function drawStamp(img, text, opacity) {
    const scale = Math.max(1, Math.round(img.height / 90));
    const tw = text.length * 4 * scale - scale;
    const x0 = img.width - tw - 4 * scale, y0 = img.height - 5 * scale - 4 * scale;
    const d = img.data;
    const put = (x, y, r, g, b) => {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
      const i = (y * img.width + x) * 4;
      d[i] = d[i] + (r - d[i]) * opacity;
      d[i + 1] = d[i + 1] + (g - d[i + 1]) * opacity;
      d[i + 2] = d[i + 2] + (b - d[i + 2]) * opacity;
    };
    [...text.toUpperCase()].forEach((ch, ci) => {
      const glyph = FONT[ch] || FONT[' '];
      for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 3; gx++) {
        if (glyph[gy * 3 + gx] !== '1') continue;
        for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) {
          const px = x0 + (ci * 4 + gx) * scale + sx, py = y0 + gy * scale + sy;
          put(px + scale, py + scale, 0, 0, 0);       // drop shadow
          put(px, py, 255, 240, 200);                   // warm white
        }
      }
    });
  }

  /* ---------- the filters ----------
   * Each filter: (img, value 0..1, opts) mutates img in place.
   * value 0 is always a no-op so sliders can rest at zero. */
  const FILTER_IMPL = {
    fade(img, v) { // lift blacks, compress whites: aged tape / print
      const lift = 70 * v, scale = 1 - 0.35 * v;
      eachPixel(img, (d, i) => {
        d[i] = lift + d[i] * scale; d[i + 1] = lift + d[i + 1] * scale; d[i + 2] = lift + d[i + 2] * scale;
      });
    },
    contrast(img, v) {
      const f = 1 + 1.6 * v;
      eachPixel(img, (d, i) => {
        d[i] = (d[i] - 128) * f + 128; d[i + 1] = (d[i + 1] - 128) * f + 128; d[i + 2] = (d[i + 2] - 128) * f + 128;
      });
    },
    saturation(img, v, opts) { // opts.boost=false desaturates (used via negative chains is not allowed; see 'mono')
      const f = 1 + 1.8 * v;
      eachPixel(img, (d, i) => {
        const l = luma(d[i], d[i + 1], d[i + 2]);
        d[i] = l + (d[i] - l) * f; d[i + 1] = l + (d[i + 1] - l) * f; d[i + 2] = l + (d[i + 2] - l) * f;
      });
    },
    warmth(img, v) { // tungsten cast
      eachPixel(img, (d, i) => { d[i] += 42 * v; d[i + 1] += 12 * v; d[i + 2] -= 46 * v; });
    },
    cool(img, v) { // fluorescent / night cast
      eachPixel(img, (d, i) => { d[i] -= 30 * v; d[i + 1] += 8 * v; d[i + 2] += 44 * v; });
    },
    sepia(img, v) {
      eachPixel(img, (d, i) => {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        d[i] = r + (clamp255(0.393 * r + 0.769 * g + 0.189 * b) - r) * v;
        d[i + 1] = g + (clamp255(0.349 * r + 0.686 * g + 0.168 * b) - g) * v;
        d[i + 2] = b + (clamp255(0.272 * r + 0.534 * g + 0.131 * b) - b) * v;
      });
    },
    mono(img, v) {
      eachPixel(img, (d, i) => {
        const l = luma(d[i], d[i + 1], d[i + 2]);
        d[i] += (l - d[i]) * v; d[i + 1] += (l - d[i + 1]) * v; d[i + 2] += (l - d[i + 2]) * v;
      });
    },
    duotone(img, v) { // shadows -> deep teal, highlights -> warm paper
      const lo = [16, 42, 54], hi = [246, 231, 199];
      eachPixel(img, (d, i) => {
        const t = luma(d[i], d[i + 1], d[i + 2]) / 255;
        for (let c = 0; c < 3; c++) d[i + c] += (lo[c] + (hi[c] - lo[c]) * t - d[i + c]) * v;
      });
    },
    posterize(img, v) {
      const levels = Math.max(2, Math.round(24 - 21 * v));
      const step = 255 / (levels - 1);
      eachPixel(img, (d, i) => {
        for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c] / step) * step;
      });
    },
    pixelate(img, v) {
      const block = Math.max(1, Math.round(1 + 23 * v));
      if (block === 1) return;
      const { width: w, height: h, data: d } = img;
      for (let by = 0; by < h; by += block) for (let bx = 0; bx < w; bx += block) {
        let sr = 0, sg = 0, sb = 0, n = 0;
        for (let y = by; y < Math.min(h, by + block); y++)
          for (let x = bx; x < Math.min(w, bx + block); x++) {
            const i = (y * w + x) * 4; sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; n++;
          }
        for (let y = by; y < Math.min(h, by + block); y++)
          for (let x = bx; x < Math.min(w, bx + block); x++) {
            const i = (y * w + x) * 4; d[i] = sr / n; d[i + 1] = sg / n; d[i + 2] = sb / n;
          }
      }
    },
    scanlines(img, v) {
      const { width: w, height: h, data: d } = img;
      for (let y = 0; y < h; y++) {
        const f = y % 2 === 0 ? 1 : 1 - 0.55 * v;
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4; d[i] *= f; d[i + 1] *= f; d[i + 2] *= f;
        }
      }
    },
    grille(img, v) { // aperture-grille RGB phosphor stripes
      const { width: w, height: h, data: d } = img;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4, keep = x % 3;
        for (let c = 0; c < 3; c++) if (c !== keep) d[i + c] *= 1 - 0.6 * v;
      }
    },
    chromatic(img, v) { // red/blue channel misregistration
      const shift = Math.round(1 + 11 * v);
      const { width: w, height: h, data: d } = img;
      const src = new Uint8ClampedArray(d);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const xr = clamp(x - shift, 0, w - 1), xb = clamp(x + shift, 0, w - 1);
        d[i] = src[(y * w + xr) * 4];
        d[i + 2] = src[(y * w + xb) * 4 + 2];
      }
    },
    grain(img, v, opts) {
      const rand = rng(opts.seed);
      const amp = 90 * v;
      eachPixel(img, (d, i) => {
        const n = (rand() - 0.5) * 2 * amp;
        d[i] += n; d[i + 1] += n; d[i + 2] += n;
      });
    },
    colorNoise(img, v, opts) {
      const rand = rng(opts.seed + 7919);
      const amp = 110 * v;
      eachPixel(img, (d, i) => {
        d[i] += (rand() - 0.5) * 2 * amp;
        d[i + 1] += (rand() - 0.5) * 2 * amp;
        d[i + 2] += (rand() - 0.5) * 2 * amp;
      });
    },
    vignette(img, v) {
      const { width: w, height: h, data: d } = img;
      const cx = w / 2, cy = h / 2, maxD = Math.hypot(cx, cy);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const t = Math.hypot(x - cx, y - cy) / maxD;
        const f = 1 - v * Math.max(0, t - 0.45) * 1.5;
        const i = (y * w + x) * 4; d[i] *= f; d[i + 1] *= f; d[i + 2] *= f;
      }
    },
    glitch(img, v, opts) { // horizontal slice displacement
      const rand = rng(opts.seed + 104729);
      const { width: w, height: h, data: d } = img;
      const src = new Uint8ClampedArray(d);
      const slices = Math.round(2 + 14 * v);
      for (let s = 0; s < slices; s++) {
        const y0 = Math.floor(rand() * h), sh = 1 + Math.floor(rand() * h * 0.06);
        const dx = Math.round((rand() - 0.5) * 2 * w * 0.18 * v);
        for (let y = y0; y < Math.min(h, y0 + sh); y++)
          for (let x = 0; x < w; x++) {
            const sx = ((x - dx) % w + w) % w;
            const i = (y * w + x) * 4, j = (y * w + sx) * 4;
            d[i] = src[j]; d[i + 1] = src[j + 1]; d[i + 2] = src[j + 2];
          }
      }
    },
    tracking(img, v, opts) { // VHS tracking band: bright noisy strip + row jitter
      const rand = rng(opts.seed + 31);
      const { width: w, height: h, data: d } = img;
      const src = new Uint8ClampedArray(d);
      const bandH = Math.max(2, Math.round(h * 0.1 * v));
      const y0 = Math.floor(((opts.time || 0) % 1) * h);
      for (let y = 0; y < h; y++) {
        const inBand = ((y - y0) % h + h) % h < bandH;
        const dx = inBand ? Math.round((rand() - 0.5) * 14 * v) : 0;
        for (let x = 0; x < w; x++) {
          const sx = clamp(x - dx, 0, w - 1);
          const i = (y * w + x) * 4, j = (y * w + sx) * 4;
          d[i] = src[j]; d[i + 1] = src[j + 1]; d[i + 2] = src[j + 2];
          if (inBand) {
            const n = (rand() - 0.5) * 160 * v + 40 * v;
            d[i] += n; d[i + 1] += n; d[i + 2] += n;
          }
        }
      }
    },
    barrel(img, v) { // CRT tube curvature with darkened corners
      const { width: w, height: h, data: d } = img;
      const src = new Uint8ClampedArray(d);
      const k = 0.32 * v;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const nx = (x / w) * 2 - 1, ny = (y / h) * 2 - 1;
        const r2 = nx * nx + ny * ny;
        const f = 1 + k * r2;
        const sx = Math.round(((nx / f) + 1) / 2 * (w - 1));
        const sy = Math.round(((ny / f) + 1) / 2 * (h - 1));
        const i = (y * w + x) * 4;
        if (sx < 0 || sy < 0 || sx >= w || sy >= h || r2 > 1.9) { d[i] = d[i + 1] = d[i + 2] = 0; continue; }
        const j = (sy * w + sx) * 4;
        d[i] = src[j]; d[i + 1] = src[j + 1]; d[i + 2] = src[j + 2];
      }
    },
    bloom(img, v) { // phosphor glow: blurred screen-blend
      const blurred = boxBlur(img, 2 + 6 * v);
      const d = img.data, b = blurred.data;
      for (let i = 0; i < d.length; i += 4) {
        for (let c = 0; c < 3; c++) {
          const screen = 255 - (255 - d[i + c]) * (255 - b[i + c]) / 255;
          d[i + c] += (screen - d[i + c]) * v;
        }
      }
    },
    blur(img, v) {
      const blurred = boxBlur(img, 1 + 5 * v);
      img.data.set(blurred.data);
    },
    halftone(img, v) { // newspaper dot screen (monochrome)
      const cell = Math.max(3, Math.round(3 + 7 * v));
      const { width: w, height: h, data: d } = img;
      const src = new Uint8ClampedArray(d);
      for (let by = 0; by < h; by += cell) for (let bx = 0; bx < w; bx += cell) {
        let sum = 0, n = 0;
        for (let y = by; y < Math.min(h, by + cell); y++)
          for (let x = bx; x < Math.min(w, bx + cell); x++) {
            const i = (y * w + x) * 4; sum += luma(src[i], src[i + 1], src[i + 2]); n++;
          }
        const radius = (1 - (sum / n) / 255) * cell * 0.72;
        for (let y = by; y < Math.min(h, by + cell); y++)
          for (let x = bx; x < Math.min(w, bx + cell); x++) {
            const dist = Math.hypot(x - (bx + cell / 2), y - (by + cell / 2));
            const val = dist <= radius ? 20 : 242;
            const i = (y * w + x) * 4;
            d[i] += (val - d[i]) * Math.min(1, v * 1.6);
            d[i + 1] += (val - d[i + 1]) * Math.min(1, v * 1.6);
            d[i + 2] += (val - d[i + 2]) * Math.min(1, v * 1.6);
          }
      }
    },
    stamp(img, v, opts) { // camcorder date stamp, bottom-right
      drawStamp(img, opts.stamp || 'PLAY 1984-06-12', clamp(v, 0, 1));
    },
  };

  const FILTERS = [
    ['fade', 'Fade', 'Lifted blacks and compressed whites, like aged tape or print.'],
    ['contrast', 'Contrast', 'Punchier blacks and whites.'],
    ['saturation', 'Saturation', 'Colour intensity boost.'],
    ['warmth', 'Warmth', 'Tungsten orange cast.'],
    ['cool', 'Cool', 'Fluorescent blue-green cast.'],
    ['sepia', 'Sepia', 'Brown photographic toning.'],
    ['mono', 'Mono', 'Blend toward black and white.'],
    ['duotone', 'Duotone', 'Teal shadows, warm-paper highlights.'],
    ['posterize', 'Posterize', 'Fewer colour levels, screen-print look.'],
    ['pixelate', 'Pixelate', 'Chunky mosaic blocks.'],
    ['scanlines', 'Scanlines', 'Dark line between every row.'],
    ['grille', 'Aperture grille', 'Vertical RGB phosphor stripes.'],
    ['chromatic', 'Chromatic shift', 'Red/blue channel misregistration.'],
    ['grain', 'Film grain', 'Seeded monochrome grain.'],
    ['colorNoise', 'Colour noise', 'Seeded per-channel static.'],
    ['vignette', 'Vignette', 'Darkened corners.'],
    ['glitch', 'Glitch slices', 'Seeded horizontal slice displacement.'],
    ['tracking', 'Tracking band', 'Noisy VHS tracking strip with row jitter.'],
    ['barrel', 'CRT curve', 'Tube curvature with dark corners.'],
    ['bloom', 'Bloom', 'Phosphor glow around bright areas.'],
    ['blur', 'Soft focus', 'Box-blur softness.'],
    ['halftone', 'Halftone', 'Newspaper dot screen.'],
    ['stamp', 'Date stamp', 'Camcorder date stamp, bottom-right.'],
  ].map(([name, label, description]) => ({ name, label, description, min: 0, max: 1 }));

  const FILTER_NAMES = new Set(FILTERS.map((f) => f.name));

  /* ---------- presets ---------- */
  const PRESETS = {
    'vhs-1984': { label: 'VHS 1984', description: 'Worn rental tape: tracking band, colour bleed, date stamp.',
      chain: [['fade', .45], ['saturation', .25], ['chromatic', .35], ['scanlines', .3], ['grain', .35], ['tracking', .6], ['vignette', .35], ['stamp', .95]] },
    'crt-arcade': { label: 'CRT Arcade', description: 'Curved tube, phosphor grille and glow.',
      chain: [['contrast', .35], ['saturation', .45], ['grille', .55], ['scanlines', .45], ['barrel', .55], ['bloom', .4], ['vignette', .3]] },
    'super-8': { label: 'Super 8', description: 'Warm home-movie film with heavy grain.',
      chain: [['warmth', .55], ['fade', .35], ['contrast', .15], ['grain', .6], ['blur', .2], ['vignette', .55]] },
    'polaroid-fade': { label: 'Polaroid Fade', description: 'Washed instant-print colours.',
      chain: [['fade', .65], ['warmth', .3], ['saturation', .1], ['blur', .12], ['vignette', .2]] },
    'newsprint': { label: 'Newsprint', description: 'Halftone dots on paper white.',
      chain: [['mono', 1], ['contrast', .3], ['halftone', .55]] },
    'noir': { label: 'Noir', description: 'Hard black and white with deep corners.',
      chain: [['mono', 1], ['contrast', .55], ['grain', .3], ['vignette', .65]] },
    'cyber-glitch': { label: 'Cyber Glitch', description: 'Datamosh slices and channel split.',
      chain: [['saturation', .6], ['contrast', .3], ['chromatic', .7], ['glitch', .65], ['colorNoise', .25], ['scanlines', .25]] },
    'broadcast': { label: 'Broadcast News', description: 'Over-sharpened studio camera, slight cool cast.',
      chain: [['cool', .3], ['contrast', .25], ['saturation', .35], ['scanlines', .18], ['bloom', .15]] },
    'sepia-archive': { label: 'Sepia Archive', description: 'Century-old photograph.',
      chain: [['sepia', .9], ['fade', .4], ['grain', .4], ['blur', .15], ['vignette', .6]] },
    'gameboy': { label: 'Handheld LCD', description: 'Chunky pixels, posterised greens via duotone.',
      chain: [['pixelate', .55], ['posterize', .8], ['duotone', .45], ['contrast', .2]] },
  };

  function listPresets() {
    return Object.entries(PRESETS).map(([id, p]) => ({
      id, label: p.label, description: p.description,
      chain: p.chain.map(([filter, value]) => ({ filter, value })),
    }));
  }
  function presetChain(id) {
    const p = PRESETS[id];
    if (!p) throw new Error(`unknown preset "${id}" (have: ${Object.keys(PRESETS).join(', ')})`);
    return p.chain.map(([filter, value]) => ({ filter, value }));
  }

  /* ---------- chains ---------- */
  // Accepts [{filter, value}], [[filter, value], ...] or {filter: value}.
  function normalizeChain(chain) {
    if (!chain) return [];
    if (Array.isArray(chain)) {
      return chain.map((step) => {
        if (Array.isArray(step)) return { filter: step[0], value: step[1] };
        return { filter: step.filter || step.name, value: step.value };
      });
    }
    if (typeof chain === 'object') {
      return Object.entries(chain).map(([filter, value]) => ({ filter, value }));
    }
    throw new Error('chain must be an array of steps or an object map');
  }

  function validateChain(chain) {
    const errors = [], warnings = [];
    let steps;
    try { steps = normalizeChain(chain); } catch (e) { return { ok: false, errors: [e.message], warnings, chain: [] }; }
    const seen = new Set();
    for (const step of steps) {
      if (!FILTER_NAMES.has(step.filter)) errors.push(`unknown filter "${step.filter}"`);
      if (typeof step.value !== 'number' || Number.isNaN(step.value)) {
        errors.push(`filter "${step.filter}" needs a numeric value`);
      } else if (step.value < 0 || step.value > 1) {
        errors.push(`filter "${step.filter}" value ${step.value} is outside 0..1`);
      }
      if (seen.has(step.filter)) warnings.push(`filter "${step.filter}" appears twice; both steps will run`);
      seen.add(step.filter);
    }
    if (steps.length === 0) warnings.push('empty chain: image passes through unchanged');
    return { ok: errors.length === 0, errors, warnings, chain: steps };
  }

  function applyChain(img, chain, opts) {
    assertImage(img);
    const options = Object.assign({ seed: 1984, time: 0.35 }, opts || {});
    const { ok, errors, chain: steps } = validateChain(chain);
    if (!ok) throw new Error(`invalid chain: ${errors.join('; ')}`);
    const out = cloneImage(img);
    for (const step of steps) {
      if (step.value > 0) FILTER_IMPL[step.filter](out, step.value, options);
    }
    return out;
  }

  function applyPreset(img, id, opts) {
    return applyChain(img, presetChain(id), opts);
  }

  /* ---------- PPM (P6/P3) — the zero-dependency interchange format ---------- */
  function encodePPM(img) {
    assertImage(img);
    const header = `P6\n${img.width} ${img.height}\n255\n`;
    const bytes = new Uint8Array(header.length + img.width * img.height * 3);
    for (let i = 0; i < header.length; i++) bytes[i] = header.charCodeAt(i);
    let o = header.length;
    for (let i = 0; i < img.data.length; i += 4) {
      bytes[o++] = img.data[i]; bytes[o++] = img.data[i + 1]; bytes[o++] = img.data[i + 2];
    }
    return bytes;
  }

  function decodePPM(bytes) {
    const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let pos = 0;
    const token = () => {
      while (pos < buf.length) {
        const c = buf[pos];
        if (c === 35) { while (pos < buf.length && buf[pos] !== 10) pos++; } // # comment
        else if (c === 32 || c === 9 || c === 10 || c === 13) pos++;
        else break;
      }
      const start = pos;
      while (pos < buf.length && ![32, 9, 10, 13].includes(buf[pos])) pos++;
      return String.fromCharCode(...buf.slice(start, pos));
    };
    const magic = token();
    if (magic !== 'P6' && magic !== 'P3') throw new Error(`not a PPM file (magic "${magic}")`);
    const width = Number(token()), height = Number(token()), max = Number(token());
    if (!width || !height || max !== 255) throw new Error('unsupported PPM header (need width height 255)');
    const img = createImage(width, height);
    if (magic === 'P6') {
      pos++; // single whitespace after maxval
      if (buf.length - pos < width * height * 3) throw new Error('truncated PPM pixel data');
      let o = 0;
      for (let i = 0; i < width * height * 3; i += 3) {
        img.data[o++] = buf[pos + i]; img.data[o++] = buf[pos + i + 1];
        img.data[o++] = buf[pos + i + 2]; img.data[o++] = 255;
      }
    } else {
      let o = 0;
      for (let i = 0; i < width * height * 3; i++) {
        img.data[o++] = Number(token());
        if (i % 3 === 2) img.data[o++] = 255;
      }
    }
    return img;
  }

  function stats(img) {
    assertImage(img);
    let r = 0, g = 0, b = 0;
    const n = img.width * img.height;
    for (let i = 0; i < img.data.length; i += 4) { r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; }
    return { width: img.width, height: img.height, pixels: n,
      mean: { r: +(r / n).toFixed(1), g: +(g / n).toFixed(1), b: +(b / n).toFixed(1) } };
  }

  return {
    VERSION, FILTERS, PRESETS,
    createImage, cloneImage, demoScene,
    listPresets, presetChain, normalizeChain, validateChain,
    applyChain, applyPreset, encodePPM, decodePPM, stats, rng,
  };
});
