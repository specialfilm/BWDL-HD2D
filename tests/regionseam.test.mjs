import { test } from 'node:test';
import assert from 'node:assert/strict';
import { easeSeams } from '../src/regionseam.js';

test('joined board heights meet the neighbour at the west and south edges', () => {
  const meta = { box: [0, 2, 0, 2], grid: [3, 3], step: [1, 1] };
  const heights = new Float32Array(9).fill(10);

  easeSeams(heights, meta, {
    west: { x: -1, at: (_x, z) => 3 + z },
    south: { z: 3, at: (x) => 5 + x },
  });

  assert.equal(heights[0], 3);
  assert.equal(heights[6], 4);
  assert.equal(heights[8], 7);
});
