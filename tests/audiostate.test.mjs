// The sound's own state, in Node with a stand-in AudioContext (nothing plays):
// - 声音 关 outlives a reload, as the volume and the music set do: 读取记录 reloads the page (WeaselHuang@bilibili).
// - ?mute (tools, tests) silences this page only and never writes the player's choice.
// - A context the system took away is started again by the next touch, whatever it calls the state: iOS Safari leaves a page
//   that comes back from the background 'interrupted', not 'suspended' (我还在线@bilibili).
// - Each scene's BGM has its own track in each music set: the 原版 set had no 君主选择 track, so choosing a ruler fell back to
//   the title's (2026-11-17).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.fetch = async () => ({ ok: true, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) });
class FakeCtx {
  constructor() { this.state = 'running'; this.resumes = 0; this.currentTime = 0; this.destination = {}; FakeCtx.last = this; }
  createGain() { return { gain: { value: 1, setTargetAtTime() {} }, connect: (x) => x }; }
  resume() { this.resumes++; this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
}
globalThis.AudioContext = FakeCtx;
const { Audio, citySceneTrack, san6SceneTrack } = await import('../src/audio.js');

test('声音 关 is kept for the next page, and 开 again too', () => {
  mem.clear();
  const a = new Audio({}, {}); a.setMuted(true);
  assert.equal(new Audio({}, {}).muted, true, 'after a reload');
  new Audio({}, {}).setMuted(false);
  assert.equal(new Audio({}, {}).muted, false);
});

test('a muted page starts its context silent', () => {
  mem.clear();
  new Audio({}, {}).setMuted(true);
  const a = new Audio({}, {}); a.unlock();
  assert.equal(a.master.gain.value, 0);
});

test('?mute silences this page without writing the choice', () => {
  mem.clear();
  const a = new Audio({}, {}); a.setMuted(true, { keep: false });
  assert.equal(a.muted, true);
  assert.equal(new Audio({}, {}).muted, false, 'the next page without ?mute has its sound');
});

test('a touch starts again a context the system interrupted', () => {
  mem.clear();
  const a = new Audio({}, {}); a.unlock();
  const c = FakeCtx.last; c.state = 'interrupted'; const n = c.resumes;
  a.unlock();
  assert.equal(c.resumes, n + 1);
  assert.equal(c.state, 'running');
});

test('a running context is left alone', () => {
  mem.clear();
  const a = new Audio({}, {}); a.unlock();
  const c = FakeCtx.last, n = c.resumes; a.unlock();
  assert.equal(c.resumes, n);
});

test('a waitable cue resolves when playback ends, not when it starts', async () => {
  const a = new Audio({ 'cue-capture': 'capture.mp3' }, {});
  a.ensureCtx();
  let source;
  a.ctx.createBufferSource = () => (source = { connect() {}, start() { this.started = true; }, stop() {} });
  a.cache['capture.mp3'] = Promise.resolve({});
  const finished = a.cue('cue-capture', { resume: false, wait: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(source.started, true);
  let resolved = false;
  finished.then(() => { resolved = true; });
  await Promise.resolve();
  assert.equal(resolved, false);
  source.onended();
  assert.equal(await finished, true);
});

test('San6 city BGM mappings use 江夏 on the map and configured battle and duel themes', () => {
  for (const [scene, city, track] of [
    ['map', '洛阳', 7], ['map', '建业', 8], ['map', '荆州', 8], ['map', '江陵', 23], ['map', '成都', 9],
    ['map', '长沙', 32], ['map', '襄阳', 32], ['map', '江夏', 46], ['map', '吕宋', 33], ['map', '夷州', 34],
    ['map', '滇池', 35], ['map', '永昌', 35], ['map', '建宁', 35], ['map', '云南', 35],
    ['map', '北平', 36], ['map', '幽州', 36], ['map', '长安', 37], ['map', '冀州', 58], ['map', '邺', 58],
    ['map', '狗奴', 27], ['map', '邪马台', 27], ['map', '筑紫', 57], ['map', '投马', 14], ['map', '伊都', 14],
    ['map', '乐浪', 30], ['map', '带方', 30], ['map', '辽东', 30], ['map', '丸都山', 56], ['map', '沃沮', 56],
    ['map', '国内城', 56], ['map', '国内', 56], ['map', '襄平', 30],
    ['map', '凉州', 31], ['map', '武都', 31], ['map', '西凉', 31], ['map', '天水', 31], ['map', '西安阳', 31],
    ['map', '银月城', 62], ['map', '幽暗城', 65],
    ['battle', '银月城', 60], ['battle', '幽暗城', 61],
    ['wallSiege', '银月城', 64], ['wallSiege', '幽暗城', 67],
    ['skirmish', '银月城', 63], ['skirmish', '幽暗城', 66],
    ['duel', '银月城', 63], ['duel', '幽暗城', 66],
    ['map', '单于庭', 39], ['map', '乌丸山', 54], ['map', '河湟', 40],
    ['map', '仇池', 41], ['map', '许昌', 42], ['map', '山越墟', 43], ['map', '山越虚', 43], ['map', '那霸', 44],
    ['battle', '狗奴', 28], ['battle', '投马', 55], ['battle', '伊都', 55],
    ['battle', '丸都山', 22], ['battle', '沃沮', 22],
    ['battle', '国内城', 22], ['battle', '国内', 22], ['duel', '伊都', 29],
    ['skirmish', '狗奴', 29], ['skirmish', '邪马台', 29], ['skirmish', '筑紫', 29],
    ['battle', '山越墟', 45], ['battle', '山越虚', 45], ['battle', '滇池', 47], ['battle', '仇池', 48],
    ['battle', '河湟', 49], ['battle', '夷州', 50], ['battle', '乌丸山', 51], ['battle', '单于庭', 52],
    ['battle', '那霸', 53],
  ]) assert.equal(san6SceneTrack(scene, city), track, `${scene} ${city}`);
  for (const city of ['徐州', '汝南', '未知城']) {
    assert.equal(san6SceneTrack('map', city), null, `${city} uses the seasonal map track`);
  }
  assert.equal(san6SceneTrack('map', '河煌'), null);
  assert.equal(san6SceneTrack('battle', '河煌'), null);
  assert.equal(san6SceneTrack('battle', 'unknown'), null);
});

test('city music falls back to its configured track unless the scene has a dedicated track', () => {
  assert.equal(citySceneTrack({ name: '冀州' }, 'map'), 58);
  assert.equal(citySceneTrack({ name: '邺', mod: true }, 'map'), 58, 'an expansion-pack city with this name gets the same dedicated track');
  assert.equal(citySceneTrack({ name: '江夏' }, 'map'), 46);
  assert.equal(citySceneTrack({ name: '许昌' }, 'map'), 42);
  assert.equal(citySceneTrack({ name: '长沙' }, 'map'), 32);
  assert.equal(citySceneTrack({ name: '洛阳' }, 'map'), 7);
  assert.equal(citySceneTrack({ name: '未知城', bgm: 32 }, 'map'), 32);
  assert.equal(citySceneTrack({ name: '未知城', bgm: 32 }, 'battle'), 32);
  assert.equal(citySceneTrack({ name: '未知城', bgm: 32 }, 'skirmish'), 32);
  assert.equal(citySceneTrack({ name: '未知城', bgm: 32 }, 'duel'), 32);
  assert.equal(citySceneTrack({ name: '江夏' }, 'battle'), null);
  assert.equal(citySceneTrack({ name: '江夏' }, 'duel'), null);
  assert.equal(citySceneTrack({ name: '狗奴', bgm: 32 }, 'battle'), 28);
  assert.equal(citySceneTrack({ name: '伊都', bgm: 32 }, 'duel'), 29);
  assert.equal(citySceneTrack({ name: '狗奴' }, 'battle'), 28);
  assert.equal(citySceneTrack({ name: '伊都' }, 'duel'), 29);
});

test('every BGM plays its own track in each music set', () => {
  mem.clear();
  const m = JSON.parse(readFileSync(new URL('../assets/manifest.json', import.meta.url))).audio;
  const music = Object.fromEntries(Object.entries(m).filter(([k]) => k.startsWith('bgm-')).map(([k, v]) => [k, [].concat(v)]));
  const a = new Audio({ 'bgm-userlist': 'assets/audio/original/userlist.mp3' }, music);
  assert.deepEqual(a.sets.map((t) => t.id), ['remix', 'original', 'san6']);
  for (const { id } of a.sets.filter((t) => t.id !== 'san6')) {
    a.setMusicSet(id);
    const selected = id === 'remix' ? /\/audio\/remix\// : /\/audio\/original\//;
    for (const k of Object.keys(music)) {
      const tracks = music[k];
      const expected = tracks.find((url) => selected.test(url))
        || tracks.find((url) => /\/audio\/original\//.test(url))
        || (k === 'bgm-userlist' ? 'assets/audio/original/userlist.mp3' : undefined);
      assert.equal(a.url(k), expected, `${id} ${k}`);
    }
  }
  a.setMusicSet('remix');
  assert.equal(a.url('bgm-roster'), 'assets/audio/original/userlist2.mp3', 'missing Remix tracks fall back to the original');
  a.setMusicSet('san6');
  assert.equal(a.url('bgm-userlist'), 'assets/audio/original/userlist.mp3');
  for (const [key, track] of [
    ['bgm-title', 1], ['bgm-select', 2], ['bgm-strategy', 7], ['bgm-strategy', 54],
    ['bgm-battle', 20], ['bgm-battle', 19], ['bgm-battle', 45], ['bgm-battle', 46], ['bgm-battle', 47],
    ['bgm-battle', 48], ['bgm-battle', 49], ['bgm-battle', 50], ['bgm-battle', 51], ['bgm-battle', 52], ['bgm-battle', 53],
    ['bgm-skirmish', 16], ['bgm-skirmish', 21],
    ['bgm-skirmish', 18], ['bgm-skirmish', 17], ['bgm-duel', 15],
    ['bgm-result', 12], ['bgm-result', 11], ['bgm-ending', 26], ['bgm-gameover', 25],
  ]) {
    assert.equal(a.url(key, track), `assets/audio/san6/${String(track).padStart(2, '0')}.mp3`, `${key} ${track}`);
  }
  assert.equal(a.url('bgm-strategy'), 'assets/audio/san6/03.mp3', 'strategy fallback activates the San6 set');
  for (const track of [27, 28, 29, 30, 31, 34]) {
    assert.equal(a.url('bgm-strategy', track), `assets/audio/san6/${track}.mp3`);
  }
});

test('San6 uses its category track when present and falls back for battle scenes', () => {
  const m = JSON.parse(readFileSync(new URL('../assets/manifest.json', import.meta.url))).audio;
  const music = Object.fromEntries(Object.entries(m).filter(([k]) => k.startsWith('bgm-')).map(([k, v]) => [k, [].concat(v)]));
  const a = new Audio({}, music);
  a.set = 'san6';
  assert.equal(a.url('bgm-strategy'), 'assets/audio/san6/03.mp3');
  for (const key of ['bgm-battle', 'bgm-skirmish', 'bgm-duel']) {
    assert.ok(a.url(key).startsWith('assets/audio/original/'), `${key} falls back to the original`);
  }
});

test('a city BGM overrides every music set and the selected-set track returns when cleared', () => {
  const m = JSON.parse(readFileSync(new URL('../assets/manifest.json', import.meta.url))).audio;
  const music = Object.fromEntries(Object.entries(m).filter(([k]) => k.startsWith('bgm-')).map(([k, v]) => [k, [].concat(v)]));
  const a = new Audio({}, music);
  a.setCityBgmTrack(31);
  for (const { id } of a.sets) {
    a.setMusicSet(id);
    for (const key of ['bgm-strategy', 'bgm-battle', 'bgm-skirmish', 'bgm-duel']) {
      assert.equal(a.url(key), 'assets/audio/san6/31.mp3', `${id} ${key}`);
    }
  }
  a.setCityBgmTrack(null);
  a.setMusicSet('san6');
  assert.equal(a.url('bgm-strategy'), 'assets/audio/san6/03.mp3');
  assert.ok(a.url('bgm-battle').startsWith('assets/audio/original/'));
  a.setCityBgmTrack(45);
  assert.equal(a.url('bgm-battle'), 'assets/audio/san6/45.mp3');
  a.setCityBgmTrack(null);
  assert.equal(a.url('bgm-strategy', 6), 'assets/audio/san6/06.mp3', 'leaving battle restores the seasonal map track');
  assert.throws(() => a.setCityBgmTrack(0), RangeError);
});

test('battle scene overrides take precedence, otherwise the selected music set supplies the generic track', () => {
  const m = JSON.parse(readFileSync(new URL('../assets/manifest.json', import.meta.url))).audio;
  const music = Object.fromEntries(Object.entries(m).filter(([k]) => k.startsWith('bgm-')).map(([k, v]) => [k, [].concat(v)]));
  const a = new Audio({}, music);
  const defaultCityTrack = citySceneTrack({ name: '江夏' }, 'battle');
  assert.equal(defaultCityTrack, null);
  assert.equal(a.url('bgm-battle', 20, 'san6', defaultCityTrack), 'assets/audio/san6/20.mp3');
  assert.equal(a.url('bgm-skirmish', 18, 'san6', defaultCityTrack), 'assets/audio/san6/18.mp3');
  assert.equal(a.url('bgm-duel', 15, 'san6', defaultCityTrack), 'assets/audio/san6/15.mp3');
  for (const set of ['remix', 'original']) {
    assert.equal(a.url('bgm-battle', null, set, defaultCityTrack), `assets/audio/${set}/bgm-battle.mp3`);
    assert.equal(a.url('bgm-skirmish', null, set, defaultCityTrack), `assets/audio/${set}/bgm-skirmish.mp3`);
    assert.equal(a.url('bgm-duel', null, set, defaultCityTrack), `assets/audio/${set}/bgm-duel.mp3`);
  }
  const cityBattleTrack = citySceneTrack({ name: '狗奴' }, 'battle');
  assert.equal(cityBattleTrack, 28);
  assert.equal(a.url('bgm-battle', 20, 'san6', cityBattleTrack), 'assets/audio/san6/28.mp3');
  assert.equal(a.url('bgm-battle', null, 'remix', cityBattleTrack), 'assets/audio/san6/28.mp3');
});
