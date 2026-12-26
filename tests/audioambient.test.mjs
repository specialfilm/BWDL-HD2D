import test from 'node:test';
import assert from 'node:assert/strict';

const stored = new Map();
globalThis.localStorage = {
  getItem: (key) => stored.get(key) ?? null,
  setItem: (key, value) => stored.set(key, String(value)),
};
globalThis.fetch = async () => ({ json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) });

class FakeContext {
  constructor() {
    this.currentTime = 0;
    this.state = 'running';
    this.destination = {};
  }
  createGain() {
    return { gain: { value: 1, setTargetAtTime() {} }, connect() {} };
  }
  createBufferSource() {
    const source = { start() { source.started = true; }, stop() { source.stopped = true; }, connect() {} };
    return source;
  }
  resume() { return Promise.resolve(); }
}
globalThis.AudioContext = FakeContext;
const { Audio } = await import('../src/audio.js');

test('ambient volume persists independently and zero stops the active loop', async () => {
  stored.clear();
  const audio = new Audio({ 'ambient-rain': 'rain.mp3' });
  assert.equal(audio.ambientVolume, 0.5);
  audio.ensureCtx();
  audio.preload = async () => ({});
  audio.playAmbient('ambient-rain');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(audio.ambient.src.started, true);
  audio.setAmbientVolume(0);
  assert.equal(stored.get('hd2d-ambient-volume'), '0');
  assert.equal(audio.ambient, null);
  assert.equal(audio.ambientKey, null);
});

test('an optional missing ambient asset is a no-op', () => {
  const audio = new Audio({});
  audio.playAmbient('ambient-stream');
  assert.equal(audio.ctx, null);
  assert.equal(audio.ambientKey, null);
});

test('stopping while an ambient buffer is loading prevents a late start', async () => {
  stored.clear();
  const audio = new Audio({ 'ambient-wind': 'wind.mp3' });
  let resolveBuffer;
  audio.preload = () => new Promise((resolve) => { resolveBuffer = resolve; });
  audio.playAmbient('ambient-wind');
  audio.stopAmbient();
  resolveBuffer({});
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(audio.ambient, null);
});
