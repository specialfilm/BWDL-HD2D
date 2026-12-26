import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTerrainLayout, terrainLayoutSnapshot, terrainLayoutKey } from '../src/terrainlayout.js';

test('terrain layouts normalize optional transforms and snapshot serializable placement data', () => {
  const input = { version: 1, items: [{ kind: 'tree-broad', lon: 120, lat: 34 }] };
  assert.deepEqual(normalizeTerrainLayout(input), {
    version: 1, items: [{ kind: 'tree-broad', lon: 120, lat: 34, rotation: 0, scale: 1 }],
  });
  assert.deepEqual(terrainLayoutSnapshot(input.items), normalizeTerrainLayout(input));
  assert.equal(terrainLayoutKey('three-kingdoms-test'), 'hd2d-terrain-layout:three-kingdoms-test');
});

test('terrain layouts reject unsupported kinds, out-of-range coordinates, and invalid scales', () => {
  for (const item of [
    { kind: 'bridge', lon: 120, lat: 34 },
    { kind: 'tree-broad', lon: 181, lat: 34 },
    { kind: 'range-a', lon: 120, lat: 34, scale: 11 },
  ]) assert.throws(() => normalizeTerrainLayout({ version: 1, items: [item] }));
});
