import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEAM_OVERLAP, overlapSeamEdges } from '../src/regionseam.js';

test('joined board edges overlap their neighbours at sampled heights', () => {
  const meta = { box: [0, 1, 0, 1], grid: [2, 2], step: [1, 1] };
  const pos = Float32Array.of(0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1);
  const seams = {
    west: { x: 0, at: (x, z) => 100 + x + z },
    south: { z: 1, at: (x, z) => 200 + x + z },
  };

  assert.equal(overlapSeamEdges(pos, meta, seams), pos);
  assert.ok(Math.abs(pos[0] + SEAM_OVERLAP) < 1e-5);
  assert.ok(Math.abs(pos[1] - (100 - SEAM_OVERLAP)) < 1e-5);
  assert.ok(Math.abs(pos[8] - (1 + SEAM_OVERLAP)) < 1e-5);
  assert.ok(Math.abs(pos[7] - 201) < 1e-5);
  assert.ok(Math.abs(pos[11] - (1 + SEAM_OVERLAP)) < 1e-5);
  assert.ok(Math.abs(pos[10] - (202 + SEAM_OVERLAP)) < 1e-5);
});
