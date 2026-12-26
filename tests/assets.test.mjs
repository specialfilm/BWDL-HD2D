import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadManifest } from '../src/asset-manifest.js';

test('portrait videos from the manifest are not hidden by a failed HEAD preflight', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = async (url, options) => {
    fetchCount++;
    assert.equal(url, 'assets/manifest.json');
    assert.equal(options, undefined);
    return { json: async () => ({ portraitVideos: { 289: 'assets/ai/portraits/289.mp4' } }) };
  };
  try {
    const files = await loadManifest();
    assert.deepEqual(files.portraitVideos, { 289: 'assets/ai/portraits/289.mp4' });
    assert.equal(fetchCount, 1, 'video availability is checked by the video element, not a preflight request');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
