import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { terraceHeightGrid } from '../src/core/terrain.js';

test('a city terrace is level under its footprint and leaves the outer terrain unchanged', () => {
  const meta = { box: [-2, 2, -2, 2], grid: [5, 5], step: [1, 1] };
  const source = Uint16Array.from({ length: 25 }, (_, i) => i * 1000);
  const leveled = terraceHeightGrid(source, meta, 0, 0, { flatRadius: 1.1, blendRadius: 1 });
  assert.equal(leveled[12], source[12]);
  assert.notEqual(leveled[7], source[7]);
  assert.equal(leveled[12], leveled[7]);
  assert.equal(leveled[12], leveled[11]);
  assert.equal(leveled[12], leveled[13]);
  assert.equal(leveled[12], leveled[17]);
  assert.equal(leveled[0], source[0]);
  assert.deepEqual(source, Uint16Array.from({ length: 25 }, (_, i) => i * 1000));
});

test('a city terrace leaves protected water heights unchanged', () => {
  const meta = { box: [-2, 2, -2, 2], grid: [5, 5], step: [1, 1] };
  const source = Uint16Array.from({ length: 25 }, (_, i) => i * 1000);
  const leveled = terraceHeightGrid(source, meta, 0, 0, {
    flatRadius: 1.1, blendRadius: 1,
    preserveAt: (x, z) => x === 0 && z === 0,
  });
  assert.equal(leveled[12], source[12]);
  assert.notEqual(leveled[7], source[7]);
});

test('the unpack QiuChi pad is level across the county-city footprint on the shipped board', () => {
  const meta = JSON.parse(readFileSync(new URL('../assets/ai/sandtable/board/board.json', import.meta.url)));
  const pack = JSON.parse(readFileSync(new URL('../mods/unpack-expansion/cities.json', import.meta.url)));
  const city = pack.add.find((c) => c.name === '仇池');
  const raw = readFileSync(new URL('../assets/ai/sandtable/board/height.bin', import.meta.url));
  const source = new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2).slice(0, meta.grid[0] * meta.grid[1]);
  const x = (city.lon - 111.5) * 0.9, z = 31.5 - city.lat;
  const height = terraceHeightGrid(source, meta, x, z, { flatRadius: city.terrain.flat_radius, blendRadius: city.terrain.blend_radius });
  const [x0, , z0] = meta.box, [width, depth] = meta.grid, [dx, dz] = meta.step, half = meta.size['city-county'] / 2;
  const at = (px, pz) => {
    const fk = (px - x0) / dx, fj = (pz - z0) / dz, k = Math.floor(fk), j = Math.floor(fj), a = fk - k, b = fj - j;
    const h = (i, q) => meta.h[0] + height[Math.min(depth - 1, Math.max(0, q)) * width + Math.min(width - 1, Math.max(0, i))] / 65535 * (meta.h[1] - meta.h[0]);
    return (h(k, j) * (1 - a) + h(k + 1, j) * a) * (1 - b) + (h(k, j + 1) * (1 - a) + h(k + 1, j + 1) * a) * b;
  };
  const footprint = [at(x, z), ...Array.from({ length: 16 }, (_, k) => at(x + Math.cos(k * Math.PI / 8) * half, z + Math.sin(k * Math.PI / 8) * half))];
  assert.equal(Math.max(...footprint), Math.min(...footprint));
});
