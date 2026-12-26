import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCityLayout, cityLayoutSnapshot, cityPlacementIssue, updatePackCities } from '../src/citylayout.js';

test('city layout snapshot restores coordinates without changing unrelated city data', () => {
  const cities = [{ id: 0, name: '原城', lon: 110, lat: 30 }, { id: 1, name: '新城', lon: 120, lat: 40, mod: true }];
  const saved = cityLayoutSnapshot(cities);
  cities[0].lon = 111;
  assert.equal(applyCityLayout(cities, saved), true);
  assert.equal(cities[0].lon, 110);
  assert.equal(cities[1].lat, 40);
  assert.equal(applyCityLayout(cities, { version: 0 }), false);
});

test('city layout restores legacy version-one snapshots', () => {
  const cities = [{ id: 0, name: '原城', lon: 110, lat: 30 }];
  assert.equal(applyCityLayout(cities, { version: 1, positions: { 0: { lon: 111, lat: 31 } } }), true);
  assert.deepEqual([cities[0].lon, cities[0].lat], [111, 31]);
});

test('export writes moved native and added cities to the pack cities file', () => {
  const cities = [
    { id: 0, name: '原城', lon: 111, lat: 31 },
    { id: 30, name: '新城', lon: 121, lat: 41, mod: true },
  ];
  const baseline = Array(31).fill(null);
  baseline[0] = { lon: 110, lat: 30 };
  baseline[30] = { lon: 120, lat: 40 };
  const result = updatePackCities({ add: [{ name: '新城', lon: 120, lat: 40 }] }, cities, baseline);
  assert.deepEqual(result.add[0], { name: '新城', lon: 121, lat: 41 });
  assert.deepEqual(result.edit, [{ city: '原城', lon: 111, lat: 31 }]);
});

test('export updates the existing row when a pack renamed an original city', () => {
  const result = updatePackCities(
    { add: [], edit: [{ city: '原名', name: '新名' }] },
    [{ id: 0, name: '新名', lon: 111, lat: 31 }],
    [{ lon: 110, lat: 30 }],
  );
  assert.deepEqual(result.edit, [{ city: '原名', name: '新名', lon: 111, lat: 31 }]);
});

test('city placement rejects water, rivers, mountains, and insufficient city spacing', () => {
  const board = {
    meta: {
      box: [0, 20, 0, 20],
      water: [{ kind: 'river', v: [10.1, 0, 10] }],
      pieces: { 'range-a': [5.4, 0, 5, 0, 0, 0] },
      size: { 'range-a': 1 },
    },
    sea: 0,
    heightAt: () => 1,
  };
  const check = (x, z, cities = [], heightAt = board.heightAt) => cityPlacementIssue({
    x, z, radius: 0.5, cityId: 1, cities, boards: [{ ...board, heightAt }],
  });

  assert.equal(check(2, 2), null);
  assert.match(check(10, 10), /河流/);
  assert.match(check(5, 5), /山体/);
  assert.match(check(2, 2, [{ id: 2, name: '邻城', x: 3, z: 2, radius: 0.5 }]), /邻城/);
  assert.match(check(2, 2, [], () => 0.01), /水面/);
  assert.equal(cityPlacementIssue({
    x: 10, z: 10, radius: 0.5, cityId: 1, cities: [], boards: [board],
    ignoreTerrainConflicts: true,
  }), null);
  assert.match(cityPlacementIssue({
    x: 21, z: 10, radius: 0.5, cityId: 1, cities: [], boards: [board],
    ignoreTerrainConflicts: true,
  }), /超出可放置地图范围/);
  assert.match(cityPlacementIssue({
    x: 2, z: 2, radius: 0.5, cityId: 1,
    cities: [{ id: 2, name: '邻城', x: 3, z: 2, radius: 0.5 }], boards: [board],
    ignoreTerrainConflicts: true,
  }), /邻城/);
  assert.equal(cityPlacementIssue({
    x: 21, z: 10, radius: 0.5, cityId: 1,
    cities: [{ id: 2, name: '邻城', x: 21, z: 10, radius: 0.5 }], boards: [board],
    ignorePositionValidation: true,
  }), null);
});
