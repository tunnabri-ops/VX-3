#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const VX3 = require('./vx3');

function flag(args, name, fallback) {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
}
function has(args, name) { return args.includes('--' + name); }

function chainFromArgs(args) {
  const preset = flag(args, 'preset', null);
  const chainJson = flag(args, 'chain', null);
  const filters = flag(args, 'filters', null); // e.g. grain=0.4,scanlines=0.3
  if (preset) return VX3.presetChain(preset);
  if (chainJson) return JSON.parse(chainJson);
  if (filters) {
    return filters.split(',').map((pair) => {
      const [filter, value] = pair.split('=');
      return { filter: filter.trim(), value: Number(value) };
    });
  }
  return null;
}
function optsFromArgs(args) {
  return {
    seed: Number(flag(args, 'seed', 1984)),
    time: Number(flag(args, 'time', 0.35)),
    stamp: flag(args, 'stamp', undefined),
  };
}

const HELP = `VX-3 ${VX3.VERSION} — analogue video/photo filters, zero dependencies

Usage:
  vx3 presets                      list the built-in presets
  vx3 filters                      list every filter
  vx3 demo <out.ppm> [--preset id] render the procedural demo scene (filtered)
  vx3 apply <in.ppm> <out.ppm> (--preset id | --filters a=0.4,b=0.3 | --chain '[...]')
  vx3 validate (--preset id | --filters ... | --chain '[...]')
  vx3 info <in.ppm>                size and mean colour of a PPM
  vx3 serve [--port 2323]          web studio (upload a photo, sliders, PNG export)

Options: --seed N (grain/glitch seed, default 1984), --time 0..1 (tracking
band position), --stamp "TEXT" (date-stamp text), --width/--height for demo.
PPM is the CLI interchange format; the web studio reads PNG/JPEG in-browser.`;

function main(argv) {
  const [cmd, ...args] = argv;
  try {
    if (!cmd || cmd === 'help' || cmd === '--help') { console.log(HELP); return; }

    if (cmd === 'presets') {
      for (const p of VX3.listPresets()) {
        console.log(`${p.id.padEnd(16)} ${p.label} — ${p.description}`);
        console.log(`                 ${p.chain.map((s) => `${s.filter}=${s.value}`).join(', ')}`);
      }
      return;
    }
    if (cmd === 'filters') {
      for (const f of VX3.FILTERS) console.log(`${f.name.padEnd(14)} ${f.label} — ${f.description}`);
      return;
    }
    if (cmd === 'demo') {
      const out = args.find((a) => !a.startsWith('--'));
      if (!out) throw new Error('usage: vx3 demo <out.ppm> [--preset id]');
      const img = VX3.demoScene(Number(flag(args, 'width', 480)), Number(flag(args, 'height', 300)));
      const chain = chainFromArgs(args);
      const result = chain ? VX3.applyChain(img, chain, optsFromArgs(args)) : img;
      fs.writeFileSync(out, VX3.encodePPM(result));
      console.log(`wrote ${out} (${result.width}x${result.height}${chain ? ', filtered' : ''})`);
      return;
    }
    if (cmd === 'apply') {
      const [input, output] = args.filter((a) => !a.startsWith('--'));
      const chain = chainFromArgs(args);
      if (!input || !output || !chain) {
        throw new Error('usage: vx3 apply <in.ppm> <out.ppm> (--preset id | --filters a=0.4 | --chain \'[...]\')');
      }
      const img = VX3.decodePPM(fs.readFileSync(input));
      const result = VX3.applyChain(img, chain, optsFromArgs(args));
      fs.writeFileSync(output, VX3.encodePPM(result));
      console.log(`wrote ${output} (${result.width}x${result.height}, ${chain.length} filter steps)`);
      return;
    }
    if (cmd === 'validate') {
      const chain = chainFromArgs(args);
      if (!chain) throw new Error('usage: vx3 validate (--preset id | --filters a=0.4 | --chain \'[...]\')');
      const v = VX3.validateChain(chain);
      console.log(JSON.stringify(v, null, 2));
      if (!v.ok) process.exitCode = 1;
      return;
    }
    if (cmd === 'info') {
      const input = args.find((a) => !a.startsWith('--'));
      if (!input) throw new Error('usage: vx3 info <in.ppm>');
      console.log(JSON.stringify(VX3.stats(VX3.decodePPM(fs.readFileSync(input))), null, 2));
      return;
    }
    if (cmd === 'serve') {
      const port = Number(flag(args, 'port', process.env.PORT || 2323));
      const webDir = path.join(__dirname, '..', 'web');
      const send = (res, code, body, type) => {
        res.writeHead(code, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' });
        res.end(body);
      };
      const server = http.createServer((req, res) => {
        const u = new URL(req.url, 'http://localhost');
        try {
          if (u.pathname === '/health') {
            return send(res, 200, JSON.stringify({ ok: true, version: VX3.VERSION,
              filters: VX3.FILTERS.length, presets: VX3.listPresets().length }), 'application/json');
          }
          if (u.pathname === '/api/presets') {
            return send(res, 200, JSON.stringify(VX3.listPresets()), 'application/json');
          }
          if (u.pathname === '/api/filters') {
            return send(res, 200, JSON.stringify(VX3.FILTERS), 'application/json');
          }
          if (u.pathname === '/vx3.js') {
            return send(res, 200, fs.readFileSync(path.join(__dirname, 'vx3.js')), 'text/javascript');
          }
          if (u.pathname === '/' || u.pathname === '/index.html') {
            return send(res, 200, fs.readFileSync(path.join(webDir, 'index.html')), 'text/html');
          }
          return send(res, 404, 'not found', 'text/plain');
        } catch (e) {
          return send(res, 500, String(e.message || e), 'text/plain');
        }
      });
      server.listen(port, () => {
        console.log(`VX-3 studio at http://localhost:${port}`);
        console.log(`  presets: http://localhost:${port}/api/presets`);
      });
      return;
    }
    console.error(`unknown command "${cmd}"\n\n${HELP}`);
    process.exitCode = 1;
  } catch (e) {
    console.error(`vx3: ${e.message}`);
    process.exitCode = 1;
  }
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { main };
