#!/usr/bin/env node
'use strict';
/* VX-3 MCP stdio server — newline-delimited JSON-RPC, zero dependencies.
 * Tools: vx3_presets, vx3_filters, vx3_validate_chain, vx3_apply_ppm. */
const VX3 = require('./vx3');

const TOOLS = [
  { name: 'vx3_presets', description: 'List VX-3 analogue filter presets with their filter chains.',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'vx3_filters', description: 'List every VX-3 filter (name, label, description). Values are 0..1.',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'vx3_validate_chain', description: 'Validate a filter chain: [{filter, value}] with values in 0..1.',
    inputSchema: { type: 'object', properties: {
      chain: { type: 'array', items: { type: 'object', properties: {
        filter: { type: 'string' }, value: { type: 'number' } }, required: ['filter', 'value'] } },
    }, required: ['chain'] } },
  { name: 'vx3_apply_ppm', description: 'Apply a preset or chain to a base64 PPM (P6/P3) image; returns base64 PPM. Keep images small (<= 512x512).',
    inputSchema: { type: 'object', properties: {
      ppm_base64: { type: 'string' },
      preset: { type: 'string' },
      chain: { type: 'array' },
      seed: { type: 'number' },
      stamp: { type: 'string' },
    }, required: ['ppm_base64'] } },
];

function callTool(name, args) {
  args = args || {};
  if (name === 'vx3_presets') return VX3.listPresets();
  if (name === 'vx3_filters') return VX3.FILTERS;
  if (name === 'vx3_validate_chain') return VX3.validateChain(args.chain);
  if (name === 'vx3_apply_ppm') {
    const img = VX3.decodePPM(Buffer.from(args.ppm_base64, 'base64'));
    if (img.width * img.height > 512 * 512) throw new Error('image too large for MCP (max 512x512)');
    const chain = args.preset ? VX3.presetChain(args.preset) : args.chain;
    if (!chain) throw new Error('give either preset or chain');
    const out = VX3.applyChain(img, chain, { seed: args.seed, stamp: args.stamp });
    return { ppm_base64: Buffer.from(VX3.encodePPM(out)).toString('base64'),
      width: out.width, height: out.height };
  }
  throw new Error(`unknown tool "${name}"`);
}

function handle(msg) {
  const { id, method, params } = msg;
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  try {
    if (method === 'initialize') {
      return reply({ protocolVersion: '2024-11-05', capabilities: { tools: {} },
        serverInfo: { name: 'vx-3', version: VX3.VERSION } });
    }
    if (method === 'notifications/initialized') return null;
    if (method === 'ping') return reply({});
    if (method === 'tools/list') return reply({ tools: TOOLS });
    if (method === 'tools/call') {
      const result = callTool(params.name, params.arguments);
      return reply({ content: [{ type: 'text', text: JSON.stringify(result) }] });
    }
    return fail(-32601, `method not found: ${method}`);
  } catch (e) {
    return fail(-32000, String(e.message || e));
  }
}

if (require.main === module) {
  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      const out = handle(msg);
      if (out) process.stdout.write(JSON.stringify(out) + '\n');
    }
  });
}
module.exports = { handle, TOOLS };
