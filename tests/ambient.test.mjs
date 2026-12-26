import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ambientSeasonLatitude, ambientSoundFor, ambientSoundsForCity, ambientWeatherForMap } from '../src/ambient.js';

test('rain ambience follows the map weather category', () => {
  assert.equal(ambientWeatherForMap('小雨'), 'ambient-rain');
  assert.equal(ambientWeatherForMap('雨'), 'ambient-rain');
  assert.equal(ambientWeatherForMap('雷雨'), 'ambient-thunderstorm');
  assert.equal(ambientWeatherForMap('晴'), null);
  assert.equal(ambientWeatherForMap('雪'), null);
});

test('city disaster ambience outranks weather, which outranks city ambience', () => {
  assert.equal(ambientSoundFor({ weather: 'ambient-rain', city: null, ready: false, citySounds: ['ambient-ocean'] }), 'ambient-rain');
  assert.equal(ambientSoundFor({ weather: 'ambient-thunderstorm', city: 3, ready: true, citySounds: ['ambient-ocean'] }), 'ambient-thunderstorm');
  assert.equal(ambientSoundFor({ weather: 'ambient-rain', city: 3, ready: true, citySounds: ['ambient-north-wind'] }), 'ambient-rain');
  assert.equal(ambientSoundFor({ weather: 'ambient-rain', city: 3, ready: true, citySounds: ['ambient-ocean', 'ambient-cicada'] }), 'ambient-cicada');
  assert.equal(ambientSoundFor({ weather: 'ambient-thunderstorm', city: 3, ready: true, citySounds: ['ambient-flood'] }), 'ambient-flood');
  assert.equal(ambientSoundFor({ weather: null, city: 3, ready: false, citySounds: ['ambient-flood'] }), null);
  assert.equal(ambientSoundFor({ weather: null, city: 3, ready: false, citySounds: ['ambient-ocean'] }), null);
  assert.equal(ambientSoundFor({ weather: null, city: 3, ready: true, citySounds: ['ambient-ocean'] }), 'ambient-ocean');
  assert.equal(ambientSoundFor({ weather: null, city: null, ready: true, citySounds: ['ambient-ocean'] }), null);
});

test('city ambience combines seasonal, snow, and recent-disaster sounds in priority order', () => {
  assert.deepEqual(ambientSoundsForCity({ cityName: '襄平', month: 3, snowing: true, disasterKind: 'drought' }), [
    'ambient-north-wind', 'ambient-cicada',
  ]);
  assert.deepEqual(ambientSoundsForCity({ ambience: ['stream'], month: 6, snowing: false, disasterKind: 'flood' }), [
    'ambient-flood', 'ambient-stream',
  ]);
});

test('snowline wind takes precedence at every city, including coastal cities', () => {
  assert.deepEqual(ambientSoundsForCity({ cityName: '乐浪', month: 3, snowing: true }), ['ambient-north-wind']);
});

test('regional valley and stream sounds retain their city ambience tags', () => {
  assert.deepEqual(ambientSoundsForCity({ ambience: [], month: 0, snowing: false }), []);
  assert.deepEqual(ambientSoundsForCity({ ambience: ['wind', 'valley', 'stream'], month: 0, snowing: false }), [
    'ambient-valley', 'ambient-stream',
  ]);
});

test('coastal ambience follows ocean tags during the specified spring and autumn months', () => {
  for (const cityName of ['辽东', '建安', '筑紫', '银月城']) for (const month of [2, 3, 4, 8, 9, 10]) {
    assert.equal(ambientSoundsForCity({ cityName, ambience: ['ocean'], month, snowing: false })[0], 'ambient-ocean', `${cityName}, month ${month + 1}`);
  }
  assert.deepEqual(ambientSoundsForCity({ cityName: '下邳', ambience: ['ocean'], month: 5, snowing: false }), []);
  assert.deepEqual(ambientSoundsForCity({ cityName: '建安', month: 3, snowing: false }), []);
});

test('Silvermoon keeps its coastal rule only in the expansion pack', () => {
  const expansion = JSON.parse(readFileSync(new URL('../mods/unpack-expansion/cities.json', import.meta.url), 'utf8'));
  const threeKingdoms = JSON.parse(readFileSync(new URL('../mods/three-kingdoms-test/cities.json', import.meta.url), 'utf8'));
  const expanded = expansion.add.find((item) => item.name === '银月城');
  const moved = threeKingdoms.add.find((item) => item.name === '银月城');
  assert.deepEqual(expanded.ambience, ['ocean']);
  assert.equal(moved.ambience, undefined);
  assert.equal(moved.lat, 42.8326);
});

test('Naha has ocean ambience in November and is south of the snowline', () => {
  const cities = JSON.parse(readFileSync(new URL('../mods/unpack-expansion/cities.json', import.meta.url), 'utf8')).add;
  const naha = cities.find((city) => city.name === '那霸');
  const latitude = ambientSeasonLatitude(naha);

  assert.ok(latitude < 35.6 - 0.6, 'Naha is below November snowline');
  assert.deepEqual(ambientSoundsForCity({
    cityName: naha.name, ambience: naha.ambience, month: 10, snowing: false,
  }), ['ambient-ocean']);
});

test('selecting another city stops the city-specific ocean loop unless weather takes over', () => {
  const ocean = ambientSoundsForCity({ cityName: '建业', ambience: ['ocean'], month: 2, snowing: false });
  assert.equal(ambientSoundFor({ weather: null, city: 1, ready: true, citySounds: ocean }), 'ambient-ocean');
  const other = ambientSoundsForCity({ cityName: '建安', month: 2, snowing: false });
  assert.equal(ambientSoundFor({ weather: null, city: 2, ready: true, citySounds: other }), null);
  assert.equal(ambientSoundFor({ weather: 'ambient-rain', city: 1, ready: true, citySounds: ocean }), 'ambient-rain');
});

test('wind ambience is limited to the three dry, snow-free cities', () => {
  for (const cityName of ['单于庭', '乌丸山', '河湟']) {
    assert.deepEqual(ambientSoundsForCity({ cityName, month: 6, snowing: false, rainy: false }), ['ambient-wind']);
    assert.deepEqual(ambientSoundsForCity({ cityName, month: 6, snowing: false, rainy: true }), []);
    assert.deepEqual(ambientSoundsForCity({ cityName, month: 6, snowing: true, rainy: false }), ['ambient-north-wind']);
  }
  assert.deepEqual(ambientSoundsForCity({ cityName: '洛阳', month: 6, snowing: false, rainy: false }), []);
});

test('snowline uses a city seasonal latitude override or its own latitude', () => {
  assert.equal(ambientSeasonLatitude({ lat: 43.87, seasonalLatitude: 41.27 }), 41.27);
  assert.equal(ambientSeasonLatitude({ lat: 22.47, seasonalLatitude: 25.12 }), 25.12);
  assert.equal(ambientSeasonLatitude({ lat: 23.6 }), 23.6);
});