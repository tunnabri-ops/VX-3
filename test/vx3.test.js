'use strict';
const test = require('node:test');
const assert = require('node:assert');
const VX3 = require('../src/vx3');
const { handle } = require('../src/mcp');

const px = (img, x, y) => {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
};
const solid = (r, g, b, w = 40, h = 30) => VX3.createImage(w, h, [r, g, b, 255]);

test('demo scene has sky, sun and colour bars', () => {
  const img = VX3.demoScene(200, 120);
  assert.strictEqual(img.width, 200);
  const [, , skyB] = px(img, 100, 5);
  assert.ok(skyB > 120, 'sky is blue');
  const [sunR, sunG] = px(img, 144, 36);
  assert.ok(sunR > 240 && sunG > 190, 'sun is warm');
});

test('zero values and empty chain are a no-op, input untouched', () => {
  const img = VX3.demoScene(60, 40);
  const before = Buffer.from(img.data);
  const out = VX3.applyChain(img, [{ filter: 'grain', value: 0 }, { filter: 'sepia', value: 0 }]);
  assert.deepStrictEqual(Buffer.from(out.data), before);
  assert.deepStrictEqual(Buffer.from(img.data), before, 'source not mutated');
});

test('every filter runs at full strength without throwing', () => {
  const img = VX3.demoScene(80, 50);
  for (const f of VX3.FILTERS) {
    const out = VX3.applyChain(img, [{ filter: f.name, value: 1 }]);
    assert.strictEqual(out.data.length, img.data.length, f.name);
  }
  assert.strictEqual(VX3.FILTERS.length, 23);
});

test('fade lifts blacks', () => {
  const out = VX3.applyChain(solid(0, 0, 0), [{ filter: 'fade', value: 1 }]);
  assert.ok(px(out, 5, 5)[0] >= 65);
});

test('mono makes channels equal', () => {
  const out = VX3.applyChain(solid(200, 40, 90), [{ filter: 'mono', value: 1 }]);
  const [r, g, b] = px(out, 5, 5);
  assert.strictEqual(r, g); assert.strictEqual(g, b);
});

test('sepia warms a grey', () => {
  const out = VX3.applyChain(solid(128, 128, 128), [{ filter: 'sepia', value: 1 }]);
  const [r, , b] = px(out, 5, 5);
  assert.ok(r > b + 30, `r=${r} b=${b}`);
});

test('scanlines darken odd rows only', () => {
  const out = VX3.applyChain(solid(200, 200, 200), [{ filter: 'scanlines', value: 1 }]);
  assert.strictEqual(px(out, 5, 4)[0], 200);
  assert.ok(px(out, 5, 5)[0] < 110);
});

test('chromatic shift separates red and blue at an edge', () => {
  const img = solid(0, 0, 0, 60, 20);
  for (let y = 0; y < 20; y++) for (let x = 30; x < 60; x++) {
    const i = (y * 60 + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
  }
  const out = VX3.applyChain(img, [{ filter: 'chromatic', value: 1 }]);
  const [r, , b] = px(out, 34, 10);
  assert.notStrictEqual(r, b, 'channels misregistered near the edge');
});

test('grain is deterministic per seed and changes with seed', () => {
  const img = solid(128, 128, 128, 50, 50);
  const a = VX3.applyChain(img, [{ filter: 'grain', value: 0.8 }], { seed: 7 });
  const b = VX3.applyChain(img, [{ filter: 'grain', value: 0.8 }], { seed: 7 });
  const c = VX3.applyChain(img, [{ filter: 'grain', value: 0.8 }], { seed: 8 });
  assert.deepStrictEqual(Buffer.from(a.data), Buffer.from(b.data));
  assert.notDeepStrictEqual(Buffer.from(a.data), Buffer.from(c.data));
});

test('vignette darkens corners more than centre', () => {
  const out = VX3.applyChain(solid(200, 200, 200, 100, 100), [{ filter: 'vignette', value: 1 }]);
  assert.ok(px(out, 1, 1)[0] < px(out, 50, 50)[0] - 40);
});

test('pixelate makes uniform blocks', () => {
  const img = VX3.demoScene(96, 64);
  const out = VX3.applyChain(img, [{ filter: 'pixelate', value: 0.5 }]);
  assert.deepStrictEqual(px(out, 2, 2), px(out, 9, 9));
});

test('posterize limits distinct values', () => {
  const img = VX3.demoScene(120, 80);
  const out = VX3.applyChain(img, [{ filter: 'posterize', value: 1 }]);
  const reds = new Set();
  for (let i = 0; i < out.data.length; i += 4) reds.add(out.data[i]);
  assert.ok(reds.size <= 4, `distinct reds: ${reds.size}`);
});

test('barrel blacks out the extreme corners', () => {
  const out = VX3.applyChain(solid(200, 200, 200, 100, 100), [{ filter: 'barrel', value: 1 }]);
  assert.deepStrictEqual(px(out, 0, 0), [0, 0, 0]);
  assert.ok(px(out, 50, 50)[0] > 150);
});

test('stamp draws bright pixels bottom-right', () => {
  const out = VX3.applyChain(solid(10, 10, 10, 240, 150), [{ filter: 'stamp', value: 1 }]);
  let bright = 0;
  for (let y = 110; y < 150; y++) for (let x = 100; x < 240; x++) {
    if (px(out, x, y)[0] > 180) bright++;
  }
  assert.ok(bright > 40, `bright stamp pixels: ${bright}`);
});

test('halftone produces near-black and near-white dots', () => {
  const out = VX3.applyChain(solid(128, 128, 128, 90, 90), [{ filter: 'halftone', value: 0.6 }]);
  const values = new Set();
  for (let i = 0; i < out.data.length; i += 4) values.add(out.data[i]);
  assert.ok(Math.min(...values) < 60 && Math.max(...values) > 200);
});

test('all presets validate and apply', () => {
  const img = VX3.demoScene(90, 60);
  const presets = VX3.listPresets();
  assert.strictEqual(presets.length, 10);
  for (const p of presets) {
    assert.ok(VX3.validateChain(p.chain).ok, p.id);
    const out = VX3.applyPreset(img, p.id);
    assert.strictEqual(out.width, 90, p.id);
  }
  assert.throws(() => VX3.presetChain('nope'), /unknown preset/);
});

test('validateChain reports unknown filters and bad values', () => {
  const v = VX3.validateChain([
    { filter: 'grain', value: 2 }, { filter: 'sparkle', value: 0.5 },
    { filter: 'fade', value: 'lots' }, { filter: 'fade', value: 0.2 },
  ]);
  assert.strictEqual(v.ok, false);
  assert.strictEqual(v.errors.length, 3);
  assert.ok(v.warnings.some((w) => w.includes('twice')));
  assert.throws(() => VX3.applyChain(solid(1, 2, 3), [{ filter: 'grain', value: 2 }]), /invalid chain/);
});

test('chain accepts array pairs and object maps', () => {
  const img = solid(100, 100, 100);
  const a = VX3.applyChain(img, [['fade', 0.5]]);
  const b = VX3.applyChain(img, { fade: 0.5 });
  assert.deepStrictEqual(Buffer.from(a.data), Buffer.from(b.data));
});

test('PPM round-trip preserves pixels (P6) and parses P3', () => {
  const img = VX3.demoScene(37, 23);
  const back = VX3.decodePPM(VX3.encodePPM(img));
  assert.deepStrictEqual(Buffer.from(back.data), Buffer.from(img.data));
  const p3 = VX3.decodePPM(Buffer.from('P3\n# comment\n2 1\n255\n255 0 0  0 255 0\n'));
  assert.deepStrictEqual(px(p3, 0, 0), [255, 0, 0]);
  assert.deepStrictEqual(px(p3, 1, 0), [0, 255, 0]);
  assert.throws(() => VX3.decodePPM(Buffer.from('PNG....')), /not a PPM/);
  assert.throws(() => VX3.decodePPM(Buffer.from('P6\n4 4\n255\nabc')), /truncated/);
});

test('stats reports size and mean colour', () => {
  const s = VX3.stats(solid(100, 150, 200, 10, 10));
  assert.deepStrictEqual(s.mean, { r: 100, g: 150, b: 200 });
  assert.strictEqual(s.pixels, 100);
});

test('MCP tools list and call work', () => {
  const list = handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.strictEqual(list.result.tools.length, 4);
  const call = handle({ jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: { name: 'vx3_validate_chain', arguments: { chain: [{ filter: 'grain', value: 0.4 }] } } });
  assert.strictEqual(JSON.parse(call.result.content[0].text).ok, true);
  const ppm = Buffer.from(VX3.encodePPM(VX3.demoScene(20, 12))).toString('base64');
  const applied = handle({ jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: { name: 'vx3_apply_ppm', arguments: { ppm_base64: ppm, preset: 'noir' } } });
  const out = JSON.parse(applied.result.content[0].text);
  assert.strictEqual(out.width, 20);
  assert.ok(out.ppm_base64.length > 100);
});
