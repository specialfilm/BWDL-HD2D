import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { setPortraits, portrait, setFaces, faceSrc, portraitOrFace, setHalfbody, halfbodySrc, portraitPoster } from '../src/ui.js';
import { portraitAsset } from '../src/asset-manifest.js';
import { artOf, setData } from '../src/core/game.js';

const baseEquipment = JSON.parse(readFileSync(new URL('../data/game-data.json', import.meta.url), 'utf8')).equipment;
const testData = (officers) => ({ officers, cities: [], equipment: structuredClone(baseEquipment) });

test('painted art uses only the officer ID, not the pack combat-art ID', () => {
  const officers = Array.from({ length: 329 }, (_, id) => ({ id }));
  officers[328].art = 237;
  setData(testData(officers));
  setPortraits({ 237: 'borrowed-portrait', 328: 'portrait-328' });
  setFaces({ 237: { calm: 'borrowed-face' }, 328: { calm: 'face-328-calm', angry: 'face-328-angry' } });
  setHalfbody({ 237: 'borrowed-halfbody', 328: 'halfbody-328' });

  assert.equal(artOf(328), 237);
  assert.equal(portrait(328), 'portrait-328');
  assert.equal(faceSrc(328, 'angry'), 'face-328-angry');
  assert.equal(halfbodySrc(328), 'halfbody-328');
});

test('missing painted art stays empty instead of borrowing another officer or a shared default', () => {
  setData(testData(Array.from({ length: 303 }, (_, id) => ({ id }))));
  setPortraits({ 0: 'default-portrait', 237: 'borrowed-portrait' });
  setFaces({ 237: { calm: 'borrowed-face' } });
  setHalfbody({ 237: 'borrowed-halfbody' });

  assert.equal(halfbodySrc(0), 'default-portrait');
  assert.equal(portrait(302), null);
  assert.equal(faceSrc(302, 'angry'), null);
  assert.equal(faceSrc(302, 'calm'), null);
  assert.equal(halfbodySrc(302), null);
});

test('portrait MP4s and the halfbody switch use their own WebP fallback order', () => {
  const dir = new URL('../assets/ai/', import.meta.url);
  assert.ok(existsSync(new URL('portraits/543.mp4', dir)));
  assert.equal(existsSync(new URL('portraits/543.webp', dir)), false);
  assert.ok(existsSync(new URL('halfbody/543.webp', dir)));

  setPortraits({ 508: 'assets/ai/portraits/508.webp' });
  setHalfbody({ 543: 'assets/ai/halfbody/543.webp' });
  assert.equal(portraitPoster(543, true), 'assets/ai/halfbody/543.webp');
  assert.equal(portraitPoster(543, false), null);
  assert.equal(portraitPoster(508, false), 'assets/ai/portraits/508.webp');
  assert.equal(halfbodySrc(543), 'assets/ai/halfbody/543.webp');
  assert.equal(halfbodySrc(508), 'assets/ai/portraits/508.webp');
});

test('an officer with no static portrait falls back to that officer’s calm face', () => {
  setPortraits({ 508: 'portrait-508' });
  setFaces({ 289: { calm: 'assets/ai/faces/289-calm.webp' }, 508: { calm: 'face-508-calm' } });

  assert.equal(portraitOrFace(289), 'assets/ai/faces/289-calm.webp');
  assert.equal(portraitOrFace(508), 'portrait-508');
  assert.equal(portraitOrFace(302), null);
});

test('clone and art metadata never cause painted art to be borrowed', () => {
  const officers = Array.from({ length: 319 }, (_, id) => ({ id }));
  officers[237].clone = true;
  officers[317].clone = true;
  officers[317].art = 0;
  setData(testData(officers));
  setPortraits({ 0: 'default-portrait', 317: 'portrait-317' });
  setFaces({ 0: { calm: 'face-0-calm', angry: 'face-0-angry' }, 317: { calm: 'face-317-calm', angry: 'face-317-angry' } });
  setHalfbody({ 0: 'halfbody-0', 317: 'halfbody-317' });

  assert.equal(artOf(237), 0);
  assert.equal(artOf(317), 0);
  assert.equal(portrait(237), null);
  assert.equal(faceSrc(237, 'angry'), null);
  assert.equal(halfbodySrc(237), null);
  assert.equal(portrait(317), 'portrait-317');
  assert.equal(faceSrc(317, 'angry'), 'face-317-angry');
  assert.equal(faceSrc(317, 'joy'), null);
  assert.equal(halfbodySrc(317), 'halfbody-317');
  assert.equal(faceSrc(318, 'angry'), null);
});

test('317 expression images are indexed and present', () => {
  const dir = new URL('../assets/ai/faces/', import.meta.url);
  const index = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8').replace(/^\uFEFF/, ''));
  for (const mood of ['calm', 'angry', 'joy', 'grief']) {
    const key = `317-${mood}`;
    assert.ok(index.includes(key), `${key} is indexed`);
    assert.ok(existsSync(new URL(`${key}.webp`, dir)), `${key}.webp exists`);
  }
});

test('new officer portraits and expressions are indexed and present', () => {
  const dir = new URL('../assets/ai/', import.meta.url);
  const readIndex = (group) => JSON.parse(readFileSync(new URL(`${group}/index.json`, dir), 'utf8').replace(/^\uFEFF/, '')).map(String);
  const portraits = new Set(readIndex('portraits'));
  const faces = new Set(readIndex('faces'));
  for (const id of ['485', '503']) {
    assert.ok(portraits.has(id), `${id} portrait is indexed`);
    assert.ok(existsSync(new URL(`portraits/${id}.webp`, dir)), `${id}.webp exists`);
    for (const mood of ['calm', 'angry', 'joy', 'grief']) {
      const key = `${id}-${mood}`;
      assert.ok(faces.has(key), `${key} is indexed`);
      assert.ok(existsSync(new URL(`faces/${key}.webp`, dir)), `${key}.webp exists`);
    }
  }
});

test('Diaochan calm face is available as a portrait fallback', () => {
  const dir = new URL('../assets/ai/faces/', import.meta.url);
  const index = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8').replace(/^\uFEFF/, ''));
  assert.ok(index.includes('289-calm'));
  assert.ok(existsSync(new URL('289-calm.webp', dir)));
});

test('portrait media indexes list only files that exist', () => {
  const manifest = JSON.parse(readFileSync(new URL('../assets/manifest.json', import.meta.url), 'utf8'));
  const portraitDir = new URL('../assets/ai/portraits/', import.meta.url);
  const actualIds = readdirSync(portraitDir).filter((file) => /^\d+\.mp4$/.test(file)).map((file) => file.slice(0, -4)).sort();
  assert.ok(Object.keys(manifest.portraitVideos).every((id) => actualIds.includes(id)));
  assert.ok(actualIds.includes('333'));
  assert.equal(manifest.portraitVideos['333'], 'assets/ai/portraits/333.mp4');
  assert.equal(manifest.portraitVideos['508'], undefined);
  assert.equal(manifest.portraitVideos['515'], 'assets/ai/portraits/515.mp4');
  assert.equal(existsSync(new URL('../assets/ai/portraits/508.webp', import.meta.url)), true);

  const index = JSON.parse(readFileSync(new URL('../assets/ai/portraits/index.json', import.meta.url), 'utf8'));
  const webpIds = readdirSync(portraitDir).filter((file) => /^\d+\.webp$/.test(file)).map((file) => Number(file.slice(0, -5))).sort((a, b) => a - b);
  assert.deepEqual(index, webpIds);

  const aiDir = new URL('../assets/ai/', import.meta.url);
  const halfbody = JSON.parse(readFileSync(new URL('halfbody/index.json', aiDir), 'utf8'));
  const halfbodyIds = readdirSync(new URL('halfbody/', aiDir)).filter((file) => /^\d+\.webp$/.test(file)).map((file) => Number(file.slice(0, -5))).sort((a, b) => a - b);
  assert.deepEqual(halfbody, halfbodyIds);
  const faces = JSON.parse(readFileSync(new URL('faces/index.json', aiDir), 'utf8'));
  const faceIds = readdirSync(new URL('faces/', aiDir)).filter((file) => /^\d+-(?:calm|angry|joy|grief)\.webp$/.test(file)).map((file) => file.slice(0, -5)).sort();
  assert.deepEqual(faces, faceIds);
});

test('portrait art prefers an available MP4 and otherwise falls back to WebP', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => ({ ok: url.endsWith('/333.mp4') || url.endsWith('/334.webp') });
  try {
    assert.deepEqual(await portraitAsset('333'), { type: 'video', src: 'assets/ai/portraits/333.mp4' });
    assert.deepEqual(await portraitAsset('334'), { type: 'image', src: 'assets/ai/portraits/334.webp' });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('portrait MP4 discovery does not require a manifest entry', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => ({ ok: url.endsWith('/unlisted-avatar.mp4') });
  try {
    const manifest = JSON.parse(readFileSync(new URL('../assets/manifest.json', import.meta.url), 'utf8'));
    assert.equal(manifest.portraitVideos['unlisted-avatar'], undefined);
    assert.deepEqual(await portraitAsset('unlisted-avatar'), {
      type: 'video',
      src: 'assets/ai/portraits/unlisted-avatar.mp4',
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('奈奈 halfbody and expression art are indexed and present', () => {
  const dir = new URL('../assets/ai/', import.meta.url);
  const faces = JSON.parse(readFileSync(new URL('faces/index.json', dir), 'utf8').replace(/^\uFEFF/, ''));
  const halfbody = JSON.parse(readFileSync(new URL('halfbody/index.json', dir), 'utf8').replace(/^\uFEFF/, ''));
  assert.ok(halfbody.includes(515));
  assert.ok(halfbody.includes(543));
  assert.ok(existsSync(new URL('halfbody/515.webp', dir)));
  for (const mood of ['calm', 'joy', 'grief', 'angry']) {
    const key = `515-${mood}`;
    assert.ok(faces.includes(key), `${key} is indexed`);
    assert.ok(existsSync(new URL(`faces/${key}.webp`, dir)), `${key}.webp exists`);
  }
});

test('officer portrait videos preserve their proportions inside the expanded frame with a still fallback', () => {
  const css = readFileSync(new URL('../src/ui.css', import.meta.url), 'utf8');
  assert.match(css, /\.ocard-art-media \{ position: relative; width: 300px; aspect-ratio: 2 \/ 3; border: 16px solid transparent;/);
  assert.match(css, /\.ocard-art-media > img, \.ocard-art-media > video, \.ocard-art-media > \.ocard-art-empty \{ position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain;/);
  assert.match(css, /\.ocard-art-media > img\.loaded \{ z-index: 1; opacity: 1; \}/);
  assert.match(css, /\.ocard-art-media\.ready > \.ocard-art-still \{ opacity: 0; \}/);
  assert.match(css, /\.ocard-art-media\.ready > video \{ opacity: 1; \}/);
  assert.match(css, /\.ocard-art-media\.halfbody > video \{ opacity: 0; \}/);
  assert.doesNotMatch(css, /\.ocard > video \{ object-fit: fill; \}/);
  assert.doesNotMatch(css, /\.ocard:has\(\.ocard-tab-panel\[data-view="skills"\]\) > video \{ object-fit: fill; \}/);
});
