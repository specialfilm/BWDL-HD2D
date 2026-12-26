// Records (core/game.js save/load): a slot that no longer reads loads the record it held before, an empty slot
// stays empty, and a record from a newer release is refused. Rules only, in Node, over an in-memory localStorage.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../src/core/game.js';
import * as P from '../src/core/pack.js';
import { checkRecord } from '../src/core/saveedit.js';
const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const BASE_DATA = json('../data/game-data.json');
const expansionPack = Object.fromEntries(['pack.json', 'cities.json', 'roads.json', 'factions.json', 'officers.json']
  .map((file) => [file === 'pack.json' ? 'meta' : file.slice(0, -5), json(`../mods/unpack-expansion/${file}`)]));
const { data: EXPANSION_DATA, errors: expansionErrors } = P.mergePack(
  P.withBaseMap(BASE_DATA, json('../data/base-map.json')),
  expansionPack,
  { regions: json('../assets/ai/sandtable/regions/index.json') },
);
assert.deepEqual(expansionErrors, []);
const EXPANSION_OFFICER_COUNT = EXPANSION_DATA.officers.length;
const threeKingdomsPack = Object.fromEntries(['pack.json', 'cities.json', 'roads.json', 'factions.json', 'officers.json', 'equipment.json']
  .map((file) => [file === 'pack.json' ? 'meta' : file.slice(0, -5), json(`../mods/three-kingdoms-test/${file}`)]));
const { data: THREE_KINGDOMS_DATA, errors: threeKingdomsErrors } = P.mergePack(
  P.withBaseMap(BASE_DATA, json('../data/base-map.json')),
  threeKingdomsPack,
  { regions: json('../assets/ai/sandtable/regions/index.json') },
);
assert.deepEqual(threeKingdomsErrors, []);
G.setData(BASE_DATA);

const store = new Map();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); },
} });
beforeEach(() => { store.clear(); delete globalThis.window; G.setData(BASE_DATA); });
const KEY = 'haou-hd2d-save';
function integratedSave(g, cityCount = 37, version = 23) {
  const legacy = structuredClone(g);
  legacy.officers = legacy.officers.slice(0, 287);
  legacy.cities = legacy.cities.slice(0, cityCount);
  for (const city of legacy.cities) city.officers = city.officers.filter((id) => id < 287);
  if (legacy.cities[0]) legacy.cities[0].faction = G.NONE;
  for (const id of [37, 38, 39, 40, 41]) if (legacy.cities[id]) {
    legacy.cities[id].faction = G.NONE;
    legacy.cities[id].officers = [];
  }
  for (const key of ['last', 'flood', 'snow', 'lastKind']) legacy.disasterHistory[key] = legacy.disasterHistory[key].slice(0, cityCount);
  delete legacy.pack;
  legacy.version = version;
  legacy.player = legacy.player >= 7 ? legacy.player - 1 : legacy.player;
  if (legacy.current != null) legacy.current = legacy.current >= 7 ? legacy.current - 1 : legacy.current;
  legacy.factions = legacy.factions.filter((f) => f.id !== 7 && f.id <= 14).map((f) => ({
    ...f,
    id: f.id >= 8 ? f.id - 1 : f.id,
    alliance: f.alliance.filter((_, i) => i <= 6 || (i >= 8 && i <= 14)),
  }));
  legacy.aiCursor = legacy.aiCursor.filter((_, i) => i <= 6 || (i >= 8 && i <= 14));
  for (const city of legacy.cities) city.faction = city.faction === 7 ? 14 : city.faction >= 8 ? city.faction - 1 : city.faction;
  return legacy;
}
function oldUnpackGame(g, version, cityCount, officerCount) {
  const old = structuredClone(g);
  old.officers = old.officers.slice(0, officerCount);
  old.cities = old.cities.slice(0, cityCount);
  for (const key of ['last', 'flood', 'snow', 'lastKind']) old.disasterHistory[key] = old.disasterHistory[key].slice(0, cityCount);
  for (const city of old.cities) city.officers = city.officers.filter((id) => id < officerCount);
  for (const id of [0, 37, 38, 39, 40, 41]) if (old.cities[id]) {
    old.cities[id].faction = G.NONE;
    if (id >= 37) old.cities[id].officers = [];
  }
  old.factions = old.factions.slice(0, 15).map((f) => ({ ...f, alliance: f.alliance.slice(0, 15) }));
  old.aiCursor = old.aiCursor.slice(0, 15);
  old.pack.version = version;
  return old;
}

test('a record saves and loads, stamped with the current layout version', () => {
  const g = G.newGame(4, 1, 1); g.year = 195;
  assert.ok(G.save(g, 3));
  const r = G.load(3);
  assert.equal(r.year, 195); assert.equal(r.slot, 3); assert.equal(r.version, G.SAVE_VERSION);
  assert.equal(r.packName, '标准存档');
  assert.equal(G.restored(r), false);
});

test('a save that fails read validation is rejected without replacing the existing record', () => {
  const g = G.newGame(4, 1, 1);
  assert.ok(G.save(g, 2));
  const original = store.get(`${KEY}:2`);
  g.disasterHistory.lastKind[0] = 'unsupported';

  assert.equal(G.save(g, 2), false);
  assert.match(G.saveFailure(), /存档校验失败/);
  assert.equal(store.get(`${KEY}:2`), original);
  assert.equal(G.load(2)?.year, g.year);
});

test('a pack record with riot history loads instead of restoring its backup', () => {
  G.setData(EXPANSION_DATA);
  try {
    const g = G.newGame(8, 1, 2);
    g.year = 189;
    g.month = 8;
    g.disasterHistory.lastKind[37] = 'riot';
    assert.ok(G.save(g, 1));

    const loaded = G.load(1);
    assert.equal(loaded?.month, 8);
    assert.equal(loaded?.disasterHistory.lastKind[37], 'riot');
    assert.equal(G.restored(loaded), false);
  } finally { G.setData(BASE_DATA); }
});

test('a three kingdoms save from before Silvermoon was added migrates and remains visible', () => {
  G.setData(THREE_KINGDOMS_DATA);
  try {
    const old = G.newGame(1, 1, 39);
    old.cities[0].gold = 4321;
    old.cities.pop();
    for (const key of ['last', 'flood', 'snow', 'lastKind']) old.disasterHistory[key].pop();
    old.pack.version = '1.8';
    store.set(`${KEY}@three-kingdoms-test:1`, JSON.stringify(old));
    store.set(`${KEY}@three-kingdoms-test:quick`, JSON.stringify({ ...old, quickId: 'legacy-silvermoon', savedAt: 1 }));

    const loaded = G.saves()[0];
    assert.ok(loaded);
    assert.equal(loaded.cities.length, THREE_KINGDOMS_DATA.cities.length);
    assert.equal(loaded.cities[0].gold, 4321);
    assert.equal(loaded.cities[65].id, THREE_KINGDOMS_DATA.cities[65].id);
    assert.equal(loaded.cities[65].faction, THREE_KINGDOMS_DATA.cities[65].faction);
    assert.equal(loaded.disasterHistory.last.length, THREE_KINGDOMS_DATA.cities.length);
    assert.equal(loaded.disasterHistory.lastKind[65], null);
    assert.equal(G.unreadable(1), null);
    assert.equal(G.loadQuick()?.cities.length, THREE_KINGDOMS_DATA.cities.length);
  } finally { G.setData(BASE_DATA); }
});

test('a 1.11 three kingdoms save loads after new cities, factions, and officers are added', () => {
  G.setData(THREE_KINGDOMS_DATA);
  try {
    const old = G.newGame(1, 1, 40);
    old.pack.version = '1.11';
    old.officers = old.officers.slice(0, -2);
    old.factions = old.factions.slice(0, -1).map((faction) => ({
      ...faction,
      alliance: faction.alliance.slice(0, -1),
    }));
    old.aiCursor = old.aiCursor.slice(0, -1);
    old.cities.pop();
    for (const key of ['last', 'flood', 'snow', 'lastKind']) old.disasterHistory[key].pop();
    for (const city of old.cities) city.officers = city.officers.filter((id) => id < old.officers.length);
    store.set(`${KEY}@three-kingdoms-test:1`, JSON.stringify(old));

    const loaded = G.load(1);
    assert.ok(loaded);
    assert.equal(loaded.cities.length, THREE_KINGDOMS_DATA.cities.length);
    assert.equal(loaded.factions.length, THREE_KINGDOMS_DATA.factions.length);
    assert.equal(loaded.officers.length, THREE_KINGDOMS_DATA.officers.filter((o) => o && !o.clone).length);
    assert.equal(loaded.pack.version, '1.12');
    assert.equal(G.unreadable(1), null);
  } finally { G.setData(BASE_DATA); }
});

test('new records save the active pack name, while old records keep it absent', () => {
  const standard = G.newGame(4, 1, 1);
  assert.ok(G.save(standard, 1));
  assert.equal(G.load(1).packName, '标准存档');

  G.setData(EXPANSION_DATA);
  try {
    const expanded = G.newGame(8, 1, 2);
    assert.ok(G.save(expanded, 2));
    assert.equal(G.load(2).packName, '边疆扩展');
    assert.ok(G.saveQuick(expanded));
    assert.equal(G.loadQuick().packName, '边疆扩展');
  } finally { G.setData(BASE_DATA); }

  delete standard.version;
  delete standard.packName;
  store.set(`${KEY}:3`, JSON.stringify(standard));
  assert.equal(G.load(3).packName, undefined);
});

test('a slot cut off mid-write loads the record it held before, and says so', () => {
  const g = G.newGame(4, 1, 1); g.year = 190; G.save(g, 2);
  g.year = 191; G.save(g, 2);
  store.set(`${KEY}:2`, store.get(`${KEY}:2`).slice(0, 5000)); // the newest write, truncated
  const r = G.load(2);
  assert.equal(r?.year, 190, 'the record before the last write');
  assert.equal(G.restored(r), true);
  assert.match(G.restoredReason(r), /读取校验/);
});

test('a record that parses but is not a game falls back too; one with no backup reads as empty', () => {
  const g = G.newGame(4, 1, 1); G.save(g, 4); G.save(g, 4);
  store.set(`${KEY}:4`, JSON.stringify({ version: 1, cities: [] }));
  assert.ok(G.load(4), 'the backup');
  store.set(`${KEY}:5`, '{');
  assert.equal(G.load(5), null);
});

test('a broken record never becomes the backup', () => {
  const g = G.newGame(4, 1, 1); g.year = 192; G.save(g, 6);
  g.year = 193; G.save(g, 6);
  store.set(`${KEY}:6`, 'garbage');
  g.year = 194; G.save(g, 6); // writing over the broken 193 keeps 192 as the backup
  store.set(`${KEY}:6`, 'garbage');
  assert.equal(G.load(6).year, 192);
});

test('an empty slot is not brought back from its backup', () => {
  store.set(`${KEY}:7:bak`, JSON.stringify(G.newGame(4, 1, 1)));
  assert.equal(G.load(7), null);
});

test('a record from a newer release is refused, not misread', () => {
  const g = G.newGame(4, 1, 1);
  store.set(`${KEY}:1`, JSON.stringify({ ...g, version: G.SAVE_VERSION + 1 }));
  assert.equal(G.load(1), null);
});

test('a record from before version stamps loads as version 1', () => {
  const g = G.newGame(4, 1, 1); delete g.version;
  store.set(`${KEY}:1`, JSON.stringify(g));
  const loaded = G.load(1);
  assert.equal(loaded?.version, G.SAVE_VERSION);
  assert.equal(loaded?.packName, undefined);
});

test('a 37-city unpack save migrates to current cities, officers, and factions', () => {
  G.setData(EXPANSION_DATA);
  try {
    const current = G.newGame(8, 1, 19), legacy = oldUnpackGame(current, '1.0.0', 37, 287);
    for (const key of ['last', 'flood', 'snow', 'lastKind']) legacy.disasterHistory[key] = legacy.disasterHistory[key].slice(0, 37);
    legacy.cities[0].gold = 4321;
    legacy.disasterHistory.flood[0] = 12345;
    legacy.disasterHistory.lastKind[0] = 'flood';
    store.set(`${KEY}@unpack-expansion:2`, JSON.stringify(legacy));

    const migrated = G.load(2);
    assert.equal(migrated?.cities.length, 50);
    assert.equal(migrated?.cities[0].gold, 4321);
    assert.equal(migrated?.disasterHistory.flood[0], 12345);
    assert.equal(migrated?.disasterHistory.lastKind[0], 'flood');
    assert.deepEqual(migrated?.cities.slice(37), current.cities.slice(37));
    assert.equal(migrated?.cities[37].faction, 17);
    assert.equal(migrated?.cities[40].faction, 18);
    assert.equal(migrated?.cities[41].faction, 15);
    assert.equal(migrated?.cities[0].faction, 18);
    assert.equal(migrated?.factions.length, 22);
    assert.equal(migrated?.officers.length, 516);
    assert.ok(migrated?.disasterHistory.last.slice(37).every((month) => month === -1000000));
    assert.deepEqual(migrated?.pack, { id: 'unpack-expansion', version: '1.11.0' });
  } finally { G.setData(BASE_DATA); }
});

test('a 41-city 1.1.0 unpack save migrates by appending Dogu', () => {
  G.setData(EXPANSION_DATA);
  try {
    const current = G.newGame(8, 1, 21), old = oldUnpackGame(current, '1.1.0', 41, 287);
    for (const key of ['last', 'flood', 'snow', 'lastKind']) old.disasterHistory[key] = old.disasterHistory[key].slice(0, 41);
    old.cities[0].gold = 4321;
    store.set(`${KEY}@unpack-expansion:3`, JSON.stringify(old));

    const migrated = G.load(3);
    assert.equal(migrated?.cities.length, 50);
    assert.equal(migrated?.cities[0].gold, 4321);
    for (let id = 1; id < 37; id++) assert.deepEqual(migrated?.cities[id], old.cities[id]);
    assert.deepEqual(migrated?.cities[41], current.cities[41]);
    assert.equal(migrated?.cities[0].faction, 18);
    assert.equal(migrated?.disasterHistory.last.length, 50);
    assert.equal(migrated?.pack.version, '1.11.0');
  } finally { G.setData(BASE_DATA); }
});

test('a 1.2.0 save appends new officers and shifts pre-existing clones', () => {
  G.setData(EXPANSION_DATA);
  try {
    const old = oldUnpackGame(G.newGame(8, 1, 22), '1.2.0', 42, 287);
    const empty = old.cities.find((city) => !city.officers.length);
    old.officers.push({ ...old.officers[0], id: 287, status: G.SERVING, loc: empty.id, debut: old.year });
    old.clones = [287];
    empty.officers.push(287);
    store.set(`${KEY}@unpack-expansion:4`, JSON.stringify(old));

    const migrated = G.load(4);
    assert.equal(migrated?.officers.length, 517);
    assert.deepEqual(migrated?.clones, [516]);
    assert.equal(migrated?.officers[287].id, 287);
    assert.equal(migrated?.officers[287].status, G.UNAPPEARED);
    assert.equal(migrated?.officers[516].id, 516);
    assert.ok(migrated?.cities[empty.id].officers.includes(516));
    assert.equal(G.data().officers[287].name, '曹节');
    assert.deepEqual(migrated?.pack, { id: 'unpack-expansion', version: '1.11.0' });
  } finally { G.setData(BASE_DATA); }
});

test('a 1.3.0 save seats new faction rulers away from captured starting cities', () => {
  G.setData(EXPANSION_DATA);
  try {
    const old = oldUnpackGame(G.newGame(8, 1, 23), '1.3.0', 42, 301);
    for (const city of old.cities) city.officers = city.officers.filter((id) => id !== 0);
    old.cities[0].faction = 0;
    old.cities[0].officers = [0];
    old.officers[0].status = G.SERVING;
    old.officers[0].loc = 0;
    old.cities[39].faction = G.NONE;
    old.cities[39].officers = [];
    old.officers.push({ ...old.officers[0], id: 301, status: G.SERVING, loc: 5, debut: old.year });
    old.clones = [301];
    old.cities[5].officers.push(301);
    store.set(`${KEY}@unpack-expansion:5`, JSON.stringify(old));

    const migrated = G.load(5);
    assert.equal(migrated?.officers.length, 517);
    assert.deepEqual(migrated?.clones, [516]);
    assert.equal(migrated?.factions.length, 22);
    assert.ok(migrated?.factions.every((f) => f.alliance.length === 22));
    assert.equal(migrated?.cities[0].faction, 0);
    assert.deepEqual(migrated?.cities[0].officers, [0]);
    assert.equal(migrated?.cities[37].faction, 17);
    assert.equal(migrated?.cities[38].faction, 16);
    assert.equal(migrated?.cities[39].faction, 18);
    assert.equal(migrated?.cities[40].faction, 18);
    assert.equal(migrated?.cities[41].faction, 15);
    assert.equal(migrated?.factions[18].ruler, 327);
    assert.equal(migrated?.factions[18].city, 39);
    assert.equal(migrated?.officers[327].status, G.SERVING);
    assert.ok(migrated?.cities[39].officers.includes(327));
    assert.equal(migrated?.officers[328].status, G.SERVING);
    assert.ok(migrated?.cities[39].officers.includes(328));
    assert.equal(migrated?.factions[17].ruler, 318);
    assert.deepEqual(migrated?.pack, { id: 'unpack-expansion', version: '1.11.0' });
  } finally { G.setData(BASE_DATA); }
});

test('a 1.4.0 expansion save migrates the new city, officers, and faction', () => {
  G.setData(EXPANSION_DATA);
  try {
    const old = G.newGame(8, 1, 24);
    old.cities = old.cities.slice(0, 43);
    for (const city of old.cities) city.officers = city.officers.filter((id) => id < 345);
    old.officers = old.officers.slice(0, 345);
    old.factions = old.factions.slice(0, 20).map((faction) => ({
      ...faction,
      alliance: faction.alliance.slice(0, 20),
    }));
    old.aiCursor = old.aiCursor.slice(0, 20);
    for (const key of ['last', 'flood', 'snow', 'lastKind']) old.disasterHistory[key] = old.disasterHistory[key].slice(0, 43);
    old.pack.version = '1.4.0';

    const migrated = G.upgrade(old);
    assert.ok(migrated);
    assert.equal(migrated.cities.length, 50);
    assert.equal(migrated.factions.length, 22);
    assert.equal(migrated.officers.length, 516);
    assert.deepEqual(migrated.pack, { id: 'unpack-expansion', version: '1.11.0' });
    assert.equal(migrated.factions[20].ruler, 345);
    assert.equal(migrated.factions[20].city, 43);
    assert.deepEqual(migrated.cities[43].officers, [345, 346, 347, 348, 349]);
    assert.ok([345, 346, 347, 348, 349].every((id) => migrated.officers[id].status === G.SERVING));
    assert.equal(migrated.disasterHistory.snow.length, 50);
  } finally { G.setData(BASE_DATA); }
});

test('intermediate expansion slot layouts 2, 6 and 7 migrate without damage', () => {
  G.setData(EXPANSION_DATA);
  try {
    for (const [slot, cityCount, officerCount, factionCount] of [
      [2, 42, 345, 20],
      [6, 43, 345, 20],
      [7, 42, 301, 15],
    ]) {
      const g = G.newGame(8, 1, 100 + slot);
      g.pack = { id: 'unpack-expansion', version: '1.4.0' };
      g.cities = g.cities.slice(0, cityCount);
      for (const city of g.cities) city.officers = city.officers.filter((id) => id < officerCount);
      g.officers = g.officers.slice(0, officerCount);
      g.factions = g.factions.slice(0, factionCount).map((faction) => ({
        ...faction,
        alliance: faction.alliance.slice(0, factionCount),
      }));
      g.aiCursor = g.aiCursor.slice(0, factionCount);
      for (const key of ['last', 'flood', 'snow', 'lastKind']) g.disasterHistory[key] = g.disasterHistory[key].slice(0, cityCount);
      store.set(`${KEY}@unpack-expansion:${slot}`, JSON.stringify(g));
      const loaded = G.load(slot);
      assert.ok(loaded, `slot ${slot} loads`);
      assert.equal(loaded.cities.length, EXPANSION_DATA.cities.length);
      assert.equal(loaded.factions.length, EXPANSION_DATA.factions.length);
      assert.equal(loaded.officers.length, EXPANSION_DATA.officers.filter((o) => o && !o.clone).length);
      assert.equal(G.unreadable(slot), null);
    }
  } finally { G.setData(BASE_DATA); }
});

test('numbered expansion slots 2, 6 and 7 read current and backup layouts', () => {
  G.setData(EXPANSION_DATA);
  try {
    for (const slot of [2, 6, 7]) {
      const g = G.newGame(8, 1, 100 + slot);
      g.pack = { id: 'unpack-expansion', version: '1.4.0' };
      g.cities = g.cities.slice(0, 43);
      g.officers = g.officers.slice(0, 345);
      g.factions = g.factions.slice(0, 20).map((f) => ({ ...f, alliance: f.alliance.slice(0, 20) }));
      g.aiCursor = g.aiCursor.slice(0, 20);
      for (const key of ['last', 'flood', 'snow', 'lastKind']) g.disasterHistory[key] = g.disasterHistory[key].slice(0, 43);
      store.set(`${KEY}@unpack-expansion:${slot}`, JSON.stringify(g));
      assert.ok(G.load(slot), `current slot ${slot}`);
      assert.equal(G.unreadable(slot), null);
      store.set(`${KEY}@unpack-expansion:${slot}:bak`, JSON.stringify(g));
      store.delete(`${KEY}@unpack-expansion:${slot}`);
      assert.ok(G.load(slot), `backup slot ${slot}`);
      assert.equal(G.unreadable(slot), null);
    }
  } finally { G.setData(BASE_DATA); }
});

test('a current save re-seats an unowned mod ruler when the faction still owns a city', () => {
  G.setData(EXPANSION_DATA);
  try {
    const old = G.newGame(8, 1, 24);
    old.cities[0].faction = 0;
    old.cities[0].officers = [];
    old.officers[327].status = G.RONIN;
    old.officers[327].loc = 0;
    old.officers[328].status = G.RONIN;
    old.officers[328].loc = 0;
    old.factions[18].city = 0;
    store.set(`${KEY}@unpack-expansion:6`, JSON.stringify(old));

    const loaded = G.load(6);
    assert.equal(loaded?.cities[0].faction, 0);
    assert.equal(loaded?.cities[39].faction, 18);
    assert.equal(loaded?.factions[18].ruler, 327);
    assert.equal(loaded?.factions[18].city, 39);
    assert.equal(loaded?.officers[327].status, G.SERVING);
    assert.equal(loaded?.officers[327].loc, 39);
    assert.ok(loaded?.cities[39].officers.includes(327));
    assert.equal(loaded?.officers[328].status, G.SERVING);
    assert.equal(loaded?.officers[328].loc, 39);
    assert.ok(loaded?.cities[39].officers.includes(328));
  } finally { G.setData(BASE_DATA); }
});

test('a mod faction with no cities keeps its initial officers as ronin', () => {
  G.setData(EXPANSION_DATA);
  try {
    const old = G.newGame(8, 1, 25);
    old.cities[0].faction = 0;
    old.cities[0].officers = [];
    old.cities[39].faction = 0;
    old.cities[39].officers = [];
    old.cities[40].faction = 0;
    old.factions[18].city = 0;
    for (const id of [327, 328, 329, 330]) {
      old.officers[id].status = G.RONIN;
      old.officers[id].loc = id < 329 ? 0 : 39;
    }
    store.set(`${KEY}@unpack-expansion:7`, JSON.stringify(old));

    const loaded = G.load(7);
    assert.ok(loaded);
    assert.equal(loaded.cities.some((city) => city.faction === 18), false);
    for (const id of [327, 328, 329, 330]) assert.equal(loaded.officers[id].status, G.RONIN);
  } finally { G.setData(BASE_DATA); }
});

test('a legacy integrated save selects its expansion and appears in the save list', async () => {
  G.setData(EXPANSION_DATA);
  const legacy = integratedSave(G.newGame(8, 1, 23), 41);
  legacy.cities[0].gold = 4321;
  G.setData(BASE_DATA);
  store.set(`${KEY}:1`, JSON.stringify(legacy));
  const resources = new Map([
    ['data/game-data.json', BASE_DATA],
    ['data/base-map.json', json('../data/base-map.json')],
    ['assets/ai/sandtable/regions/index.json', json('../assets/ai/sandtable/regions/index.json')],
    ...['pack.json', 'cities.json', 'roads.json', 'factions.json', 'officers.json']
      .map((file) => [`mods/unpack-expansion/${file}`, json(`../mods/unpack-expansion/${file}`)]),
  ]);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const value = resources.get(String(url));
    return value === undefined
      ? { ok: false, status: 404, json: async () => null }
      : { ok: true, status: 200, json: async () => structuredClone(value) };
  };
  try {
    const loaded = await G.loadWithPack('');
    assert.deepEqual(loaded, { pack: 'unpack-expansion', errors: [] });
    assert.equal(G.saves()[0]?.cities.length, 50);
    assert.equal(G.saves()[0]?.cities[0].gold, 4321);
  } finally {
    globalThis.fetch = originalFetch;
    G.setData(BASE_DATA);
  }
});

test('a 42-city legacy integrated save imports with its city state intact', () => {
  G.setData(EXPANSION_DATA);
  try {
    const legacy = integratedSave(G.newGame(8, 1, 24), 42);
    legacy.cities[41].gold = 9876;
    store.set(`${KEY}:5`, JSON.stringify(legacy));

    const imported = G.load(5);
    assert.equal(imported?.cities.length, 50);
    assert.equal(imported?.cities[41].gold, 9876);
    assert.deepEqual(imported?.pack, { id: 'unpack-expansion', version: '1.11.0' });
    assert.equal(G.unreadable(5), null);
  } finally { G.setData(BASE_DATA); }
});

test('a version 21 integrated save applies the skipped Yizhou and weapon migrations', () => {
  G.setData(EXPANSION_DATA);
  try {
    const legacy = integratedSave(G.newGame(0, 1, 25), 42, 21);
    const yizhou = legacy.factions[7], yizhouCity = legacy.cities[30];
    yizhou.ruler = null; delete yizhou.fallen;
    yizhouCity.faction = 14; yizhouCity.officers = [];
    legacy.officers[0].weapon = G.NUCLEAR_MANUAL_ID;
    legacy.officers[0].war = EXPANSION_DATA.officers[0].war + 15;
    legacy.officers[0].int = EXPANSION_DATA.officers[0].int - 3;
    store.set(`${KEY}:6`, JSON.stringify(legacy));

    const imported = G.load(6);
    assert.ok(imported);
    assert.equal(imported.factions[8].ruler, EXPANSION_DATA.factions[8].ruler);
    assert.equal(imported.cities[30].faction, 8);
    assert.deepEqual(imported.cities[30].officers, EXPANSION_DATA.cities[30].officers);
    assert.equal(imported.officers[0].war, EXPANSION_DATA.officers[0].war + 5);
    assert.equal(imported.officers[0].int, EXPANSION_DATA.officers[0].int);
    assert.equal(G.unreadable(6), null);
  } finally { G.setData(BASE_DATA); }
});

test('a version 22 integrated save applies the skipped weapon migration', () => {
  G.setData(EXPANSION_DATA);
  try {
    const legacy = integratedSave(G.newGame(0, 1, 25), 42, 22);
    legacy.officers[0].weapon = G.NUCLEAR_MANUAL_ID;
    legacy.officers[0].war = EXPANSION_DATA.officers[0].war + 15;
    legacy.officers[0].int = EXPANSION_DATA.officers[0].int - 3;
    store.set(`${KEY}:8`, JSON.stringify(legacy));

    const imported = G.load(8);
    assert.ok(imported);
    assert.equal(imported.officers[0].war, EXPANSION_DATA.officers[0].war + 5);
    assert.equal(imported.officers[0].int, EXPANSION_DATA.officers[0].int);
    assert.equal(G.unreadable(8), null);
  } finally { G.setData(BASE_DATA); }
});

test('the integrated unpack expansion save imports into its data pack without changing the original', () => {
  G.setData(EXPANSION_DATA);
  try {
    const g = G.newGame(8, 1, 1);
    g.current = 14;
    g.turnIdx = 13;
    const legacy = integratedSave(g);
    const fileImport = G.importIntegratedExpansionRecord(legacy);
    assert.ok(fileImport);
    assert.equal(checkRecord(fileImport), null);
    const original = JSON.stringify(legacy);
    store.set(`${KEY}:3`, original);

    const imported = G.load(3);
    assert.equal(imported?.version, G.SAVE_VERSION);
    assert.deepEqual(imported?.pack, { id: 'unpack-expansion', version: '1.11.0' });
    assert.equal(imported?.player, 8);
    assert.equal(imported?.current, 14);
    assert.equal(imported?.factions.length, 22);
    assert.equal(imported?.factions[7].ruler, null);
    assert.equal(imported?.cities[30].faction, 8);
    assert.equal(imported?.cities.length, 50);
    assert.equal(imported?.cities[37].faction, 17);
    assert.equal(imported?.cities[38].faction, 16);
    assert.equal(imported?.cities[39].faction, 18);
    assert.equal(imported?.cities[40].faction, 18);
    assert.equal(imported?.cities[41].faction, 15);
    assert.equal(imported?.cities[0].faction, 18);
    assert.equal(store.get(`${KEY}:3`), original);
  } finally { G.setData(BASE_DATA); }
});

test('the integrated unpack save preserves legacy cloned officers', () => {
  G.setData(EXPANSION_DATA);
  try {
    const legacy = integratedSave(G.newGame(8, 1, 2));
    legacy.officers.push({ ...legacy.officers[0], id: legacy.officers.length, debut: legacy.year });
    legacy.clones = [legacy.officers.length - 1];
    store.set(`${KEY}:4`, JSON.stringify(legacy));

    const imported = G.load(4);
    assert.ok(imported);
    assert.equal(imported.officers.length, EXPANSION_OFFICER_COUNT + 1);
    assert.deepEqual(imported.clones, [EXPANSION_OFFICER_COUNT]);
    assert.equal(G.unreadable(4), null);
  } finally { G.setData(BASE_DATA); }
});

test('the integrated unpack quick save imports into its data pack without changing the original', () => {
  G.setData(EXPANSION_DATA);
  try {
    const g = G.newGame(8, 1, 1);
    g.current = 14;
    g.turnIdx = 13;
    const original = JSON.stringify(integratedSave(g));
    store.set(`${KEY}:quick`, original);

    assert.equal(G.quickToken(), original);
    assert.deepEqual(G.loadQuick()?.pack, { id: 'unpack-expansion', version: '1.11.0' });
    assert.equal(store.get(`${KEY}:quick`), original);
  } finally { G.setData(BASE_DATA); }
});

test('an incompatible integrated record is identified, not offered as an empty slot', () => {
  G.setData(EXPANSION_DATA);
  try {
    const legacy = { version: 23, cities: Array(30).fill({}), factions: [], officers: [] };
    store.set(`${KEY}:1`, JSON.stringify(legacy));
    assert.equal(G.load(1), null);
    assert.match(G.unreadable(1), /旧版内置扩展存档/);
  } finally { G.setData(BASE_DATA); }
});

test('a legacy base-game record stays with the base game', () => {
  const legacy = G.newGame(4, 1, 1);
  legacy.version = 1;
  delete legacy.pack;
  store.set(`${KEY}:2`, JSON.stringify(legacy));

  G.setData(EXPANSION_DATA);
  assert.equal(G.load(2), null);
  assert.equal(store.get(`${KEY}:2`), JSON.stringify(legacy));

  G.setData(BASE_DATA);
  const loaded = G.load(2);
  assert.ok(loaded);
  assert.equal(loaded.version, G.SAVE_VERSION);
  assert.equal(loaded.cities.length, BASE_DATA.cities.length);
});

test('numbered and quick saves remain in the base game instead of appearing in an expansion', () => {
  const g = G.newGame(1, 2, 31); g.year = 194;
  assert.ok(G.save(g, 3));
  assert.ok(G.saveQuick({ ...g, year: 195 }));
  const baseRaw = store.get(`${KEY}:3`);
  const quickRaw = store.get(`${KEY}:quick`);
  assert.equal(JSON.parse(baseRaw).pack, null);

  G.setData(EXPANSION_DATA);
  assert.equal(G.load(3), null);
  assert.equal(G.loadQuick(), null);
  assert.equal(store.get(`${KEY}:3`), baseRaw);
  assert.equal(store.get(`${KEY}:quick`), quickRaw);
  G.setData(BASE_DATA);
  assert.equal(G.load(3)?.year, 194);
  assert.equal(G.loadQuick()?.year, 195);
});

test('all eight slots and quick saves return with the data pack they were saved under', () => {
  const writeRecords = (firstYear) => {
    for (let slot = 1; slot <= G.SLOTS; slot++) {
      const g = G.newGame(1, 1, slot); g.year = firstYear + slot;
      assert.ok(G.save(g, slot));
    }
    const quick = G.newGame(1, 1, 9); quick.year = firstYear + 20;
    assert.ok(G.saveQuick(quick));
  };
  const years = (firstYear) => G.saves().map((g) => g?.year ?? null);

  G.setData(BASE_DATA);
  writeRecords(180);
  const baseYears = Array.from({ length: 8 }, (_, i) => 181 + i);
  assert.deepEqual(years(), baseYears);
  assert.equal(G.loadQuick()?.year, 200);

  G.setData(EXPANSION_DATA);
  assert.deepEqual(years(), Array(8).fill(null));
  assert.equal(G.loadQuick(), null);
  writeRecords(200);
  const expansionYears = Array.from({ length: 8 }, (_, i) => 201 + i);
  assert.deepEqual(years(), expansionYears);
  assert.equal(G.loadQuick()?.year, 220);

  G.setData(BASE_DATA);
  assert.deepEqual(years(), baseYears);
  assert.equal(G.loadQuick()?.year, 200);
  G.setData(EXPANSION_DATA);
  assert.deepEqual(years(), expansionYears);
  assert.equal(G.loadQuick()?.year, 220);
});

test('desktop save storage uses the pack ID and migrates existing browser records', () => {
  const disk = new Map();
  globalThis.window = { desktop: { saveStorage: {
    getItem: (id, key) => disk.get(`${id}\0${key}`) ?? null,
    setItem: (id, key, value) => disk.set(`${id}\0${key}`, String(value)),
    removeItem: (id, key) => disk.delete(`${id}\0${key}`),
  } } };

  const legacy = G.newGame(1, 1, 41); legacy.year = 193;
  store.set(`${KEY}:2`, JSON.stringify(legacy));
  assert.equal(G.load(2)?.year, 193);
  assert.equal(store.has(`${KEY}:2`), false);
  assert.ok(disk.has(`@base\0${KEY}:2`));

  const base = G.newGame(1, 1, 42); base.year = 194;
  assert.ok(G.save(base, 1));
  assert.ok(G.saveQuick({ ...base, year: 195 }));
  G.setData(EXPANSION_DATA);
  assert.equal(G.load(1), null);
  assert.equal(G.load(2), null);
  assert.equal(G.loadQuick(), null);

  const expansion = G.newGame(1, 1, 43); expansion.year = 196;
  assert.ok(G.save(expansion, 1));
  G.setData(BASE_DATA);
  assert.equal(G.load(1)?.year, 194);
  assert.equal(G.load(2)?.year, 193);
  assert.equal(G.loadQuick()?.year, 195);
  G.setData(EXPANSION_DATA);
  assert.equal(G.load(1)?.year, 196);
});

test('each expansion reads only its own numbered and quick saves', () => {
  const { data: otherPack, errors } = P.mergePack(P.withBaseMap(BASE_DATA, json('../data/base-map.json')),
    Object.fromEntries(['pack.json', 'cities.json', 'roads.json', 'factions.json', 'officers.json']
      .map((file) => [file === 'pack.json' ? 'meta' : file.slice(0, -5), json(`../tools/fixtures/packs/test-faction/${file}`)])),
    { regions: json('../assets/ai/sandtable/regions/index.json') });
  assert.deepEqual(errors, []);
  G.setData(otherPack);
  const otherGame = G.newGame(8, 1, 32); otherGame.year = 197;
  assert.ok(G.save(otherGame, 4));
  assert.ok(G.saveQuick({ ...otherGame, year: 198 }));
  const otherRaw = store.get(`${KEY}@three-kingdoms-test:4`);
  const otherQuick = store.get(`${KEY}@three-kingdoms-test:quick`);

  G.setData(EXPANSION_DATA);
  assert.equal(G.load(4), null, 'another extension package is not imported');
  assert.equal(G.loadQuick(), null, 'another extension quick save is not imported');

  G.setData(otherPack);
  assert.equal(G.load(4)?.year, 197);
  assert.equal(G.loadQuick()?.year, 198);
  assert.equal(store.get(`${KEY}@three-kingdoms-test:4`), otherRaw);
  assert.equal(store.get(`${KEY}@three-kingdoms-test:quick`), otherQuick);
});
