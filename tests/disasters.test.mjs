import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as G from '../src/core/game.js';
import * as P from '../src/core/pack.js';

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const REGIONS = json('../assets/ai/sandtable/regions/index.json');
const pack = Object.fromEntries(['pack', 'cities', 'roads', 'factions', 'officers'].map((f) => [f === 'pack' ? 'meta' : f, json(`../mods/unpack-expansion/${f}.json`)]));
const { data, errors } = P.mergePack(P.withBaseMap(json('../data/game-data.json'), json('../data/base-map.json')), pack, { regions: REGIONS });
assert.deepEqual(errors, []);
G.setData(data);
const NEVER = -1000000;

function isolate(g, cid) {
  for (const city of g.cities) { city.faction = G.NONE; city.officers = []; }
  const city = g.cities[cid];
  city.faction = 0; city.pop = 10000; city.rice = 10000; city.industry = 10000; city.land = 10000; city.gov = 80; city.disaster = 0;
  return city;
}

function resetHistory(g) {
  g.disasterHistory = {
    ...Object.fromEntries(['last', 'flood', 'snow'].map((key) => [key, Array(g.cities.length).fill(NEVER)])),
    lastKind: Array(g.cities.length).fill(null),
  };
}

function findHit(g, kind, cid) {
  for (let seed = 1; seed <= 1000; seed++) {
    g.seed = seed;
    const event = G.disasters(g).find((item) => item.kind === kind && item.list.some(([id]) => id === cid));
    if (event) return event;
  }
  assert.fail(`No ${kind} hit for city ${cid} in 1000 deterministic seeds`);
}

function measure(g, mode, kind, cid, trials = 1200) {
  g.disasterMode = mode;
  let hits = 0;
  for (let seed = 1; seed <= trials; seed++) {
    g.seed = seed; resetHistory(g);
    g.cities[cid].disaster = 0;
    if (G.disasters(g).some((item) => item.kind === kind && item.list.some(([id]) => id === cid))) hits++;
  }
  return hits;
}

function observedPool(kind, month) {
  const g = G.newGame(0, 1, 8), observed = new Set();
  g.year = 200; g.month = month; g.disasterMode = 'inevitable';
  for (const city of g.cities) city.faction = 0;
  for (let seed = 1; seed <= 600; seed++) {
    g.seed = seed; resetHistory(g);
    for (const city of g.cities) city.disaster = 0;
    for (const event of G.disasters(g)) if (event.kind === kind) for (const [cid] of event.list) observed.add(cid);
  }
  return [...observed].sort((a, b) => a - b).map((id) => data.cities[id].name);
}

test('disaster modes use the high and low probability pools', () => {
  const g = G.newGame(0, 1, 1);
  g.year = 200; g.month = 9; isolate(g, 4);
  const standardHigh = measure(g, 'standard', 'locust', 4);
  const frequentHigh = measure(g, 'inevitable', 'locust', 4);
  assert.ok(standardHigh > 150 && standardHigh < 250, `standard high pool: ${standardHigh}/1200`);
  assert.ok(frequentHigh > 950 && frequentHigh < 1050, `frequent high pool: ${frequentHigh}/1200`);

  isolate(g, 2);
  const standardLow = measure(g, 'standard', 'locust', 2);
  const frequentLow = measure(g, 'inevitable', 'locust', 2);
  assert.ok(standardLow > 15 && standardLow < 55, `standard low pool: ${standardLow}/1200`);
  assert.ok(frequentLow > 150 && frequentLow < 250, `frequent low pool: ${frequentLow}/1200`);
});

test('one city cannot suffer another disaster within twelve months in standard mode', () => {
  const g = G.newGame(0, 1, 2), city = isolate(g, 7);
  g.year = 200; g.month = 9;
  findHit(g, 'locust', city.id);
  const last = g.disasterHistory.last[city.id];
  g.year = 201; g.month = 8; g.seed = 7;
  assert.deepEqual(G.disasters(g), []);
  assert.equal(g.disasterHistory.last[city.id], last);
  g.month = 9;
  findHit(g, 'locust', city.id);
  assert.equal(g.disasterHistory.last[city.id], 201 * 12 + 9);
});

test('a flood may cause plague two months later despite cooldown', () => {
  const g = G.newGame(0, 1, 3), city = isolate(g, 37);
  g.year = 200; g.month = 4; g.disasterMode = 'inevitable';
  findHit(g, 'flood', city.id);
  const floodMonth = g.disasterHistory.flood[city.id];
  g.month = 6; g.disasterMode = 'standard';
  assert.equal(findHit(g, 'plague', city.id).kind, 'plague');
  assert.equal(g.disasterHistory.last[city.id], floodMonth + 2);
});

test('snow in the prior month blocks a flood-related plague', () => {
  const g = G.newGame(0, 1, 4), city = isolate(g, 38);
  g.year = 200; g.month = 6;
  const now = g.year * 12 + g.month;
  g.disasterHistory.flood[city.id] = now - 2;
  g.disasterHistory.snow[city.id] = now - 1;
  assert.deepEqual(G.disasters(g), []);
});

test('expansion cities join matching drought, flood, and snow pools', () => {
  assert.deepEqual(data.rules.drought_cities.filter((id) => id >= 30).map((id) => data.cities[id].name), ['乌丸山', '河湟', '仇池', '滇池', '单于庭']);
  assert.deepEqual(data.rules.flood_cities.filter((id) => id >= 30).map((id) => data.cities[id].name), ['夷州', '山越墟', '筑紫', '邪马台', '狗奴', '那霸', '伊都']);
  assert.deepEqual(data.rules.snow_cities.map((id) => data.cities[id].name), ['国内城', '丸都山', '沃沮', '投马']);
  const g = G.newGame(0, 1, 5), city = isolate(g, data.cities.find((c) => c.name === '国内城').id);
  g.year = 200; g.month = 11; g.disasterMode = 'inevitable';
  assert.equal(findHit(g, 'snow', city.id).kind, 'snow');
});

test('locust and snow pools match the specified city lists exactly', () => {
  assert.deepEqual(observedPool('locust', 9), ['并州', '青州', '冀州', '安定', '长安', '徐州', '兖州', '洛阳', '豫州', '汉中']);
  assert.deepEqual(observedPool('snow', 11), [
    '幽州', '并州', '冀州', '西安阳', '凉州', '安定', '长安', '西平关',
    '乌丸山', '河湟', '单于庭', '国内城', '丸都山', '沃沮', '投马',
  ]);
});

test('snow high and low pools use their configured probabilities; other expansion cities are excluded', () => {
  const g = G.newGame(0, 1, 6);
  g.year = 200; g.month = 11;
  const high = isolate(g, 36);
  const standardHigh = measure(g, 'standard', 'snow', high.id);
  const frequentHigh = measure(g, 'inevitable', 'snow', high.id);
  assert.ok(standardHigh > 150 && standardHigh < 250, `standard snow high pool: ${standardHigh}/1200`);
  assert.ok(frequentHigh > 950 && frequentHigh < 1050, `frequent snow high pool: ${frequentHigh}/1200`);
  const low = isolate(g, 4);
  const standardLow = measure(g, 'standard', 'snow', low.id);
  const frequentLow = measure(g, 'inevitable', 'snow', low.id);
  assert.ok(standardLow > 15 && standardLow < 55, `standard snow low pool: ${standardLow}/1200`);
  assert.ok(frequentLow > 150 && frequentLow < 250, `frequent snow low pool: ${frequentLow}/1200`);
  for (const cid of [37, 38, 39, 40, 41, 42, 46, 48]) {
    isolate(g, cid);
    assert.equal(measure(g, 'inevitable', 'snow', cid), 0, `${data.cities[cid].name} is outside both snow pools`);
  }
});

test('every disaster scales damage by each prevention tier, including half loss in the low snow pool', () => {
  const cases = [
    { kind: 'drought', month: 7, cid: data.rules.drought_cities[0] },
    { kind: 'flood', month: 4, cid: data.rules.flood_cities[0] },
    { kind: 'locust', month: 9, cid: 4 },
    { kind: 'snow', month: 11, cid: 4 },
    { kind: 'plague', month: 6, cid: 37 },
  ];
  const qLoss = (v, k) => k === 0 ? Math.floor(v / 4) : Math.floor((Math.floor(v / 4) * k) / 10);
  const hLoss = (v, k) => k === 0 ? Math.floor(v / 2) : Math.floor((Math.floor(v / 2) * k) / 10);
  for (const { kind, month, cid } of cases) for (const level of [0, 1, 19, 20, 49, 50, 79, 80, 98]) {
    const g = G.newGame(0, 1, 9), city = isolate(g, cid);
    g.year = 200; g.month = month; g.disasterMode = 'inevitable';
    city.officers = [0]; g.officers[0].soldiers = 200; city.disaster = level;
    if (kind === 'plague') g.disasterHistory.flood[cid] = g.year * 12 + month - 2;
    const before = { pop: city.pop, land: city.land, industry: city.industry, rice: city.rice, gov: city.gov, soldiers: g.officers[0].soldiers };
    const event = findHit(g, kind, cid), k = level === 0 ? 0 : level < 20 ? 2 : level < 50 ? 4 : level < 80 ? 6 : 8;
    assert.equal(event.list.find(([id]) => id === cid)[1], k, `${kind} 防灾 ${level}`);
    const half = kind === 'snow' && cid === 4;
    const q = (value) => Math.floor(qLoss(value, k) / (half ? 2 : 1));
    const h = (value) => Math.floor(hLoss(value, k) / (half ? 2 : 1));
    const expected = { ...before };
    if (kind === 'drought') Object.assign(expected, { pop: before.pop - q(before.pop), land: before.land - q(before.land), soldiers: before.soldiers - q(before.soldiers) });
    if (kind === 'flood') Object.assign(expected, { pop: before.pop - q(before.pop), industry: before.industry - q(before.industry), rice: before.rice - h(before.rice) });
    if (kind === 'locust') Object.assign(expected, { gov: before.gov - q(before.gov), rice: before.rice - h(before.rice) });
    if (kind === 'snow') Object.assign(expected, { soldiers: before.soldiers - q(before.soldiers), rice: before.rice - h(before.rice) });
    if (kind === 'plague') Object.assign(expected, { pop: before.pop - q(before.pop), gov: before.gov - h(before.gov), soldiers: before.soldiers - q(before.soldiers) });
    assert.deepEqual({ pop: city.pop, land: city.land, industry: city.industry, rice: city.rice, gov: city.gov, soldiers: g.officers[0].soldiers }, expected, `${kind} 防灾 ${level}`);
  }
});

test('disaster value 99 prevents losses for every disaster type', () => {
  const cases = [
    { kind: 'drought', month: 7, cid: data.rules.drought_cities[0] },
    { kind: 'flood', month: 4, cid: data.rules.flood_cities[0] },
    { kind: 'locust', month: 9, cid: 4 },
    { kind: 'snow', month: 11, cid: 4 },
    { kind: 'plague', month: 6, cid: 37 },
  ];
  for (const { kind, month, cid } of cases) {
    const g = G.newGame(0, 1, 10), city = isolate(g, cid);
    g.year = 200; g.month = month; g.disasterMode = 'inevitable';
    city.officers = [0]; g.officers[0].soldiers = 200; city.disaster = 99;
    if (kind === 'plague') g.disasterHistory.flood[cid] = g.year * 12 + month - 2;
    const before = { pop: city.pop, rice: city.rice, land: city.land, industry: city.industry, gov: city.gov, soldiers: g.officers[0].soldiers };
    const event = findHit(g, kind, cid);
    assert.equal(event.list.find(([id]) => id === cid)[1], 10);
    assert.deepEqual({ pop: city.pop, rice: city.rice, land: city.land, industry: city.industry, gov: city.gov, soldiers: g.officers[0].soldiers }, before, kind);
  }
});

test('a city can only be hit by one disaster in the same month', () => {
  const g = G.newGame(0, 1, 11), cid = data.rules.drought_cities[0], city = isolate(g, cid);
  g.year = 200; g.month = 7; g.disasterMode = 'inevitable';
  const now = g.year * 12 + g.month;
  for (let seed = 1; seed <= 100; seed++) {
    resetHistory(g); g.disasterHistory.flood[cid] = now - 2; city.disaster = 0; g.seed = seed;
    const hits = G.disasters(g).flatMap((event) => event.list.filter(([id]) => id === cid));
    assert.ok(hits.length <= 1, `seed ${seed} hit the city ${hits.length} times`);
  }
});

test('older records migrate to standard mode with fresh per-city history', () => {
  const g = G.newGame(0, 1, 7);
  g.version = 1;
  delete g.disasterMode; delete g.disasterHistory;
  assert.equal(G.upgrade(g), g);
  assert.equal(g.disasterMode, 'standard');
  assert.equal(g.disasterHistory.last.length, data.cities.length);
  assert.ok(g.disasterHistory.last.every((month) => month === NEVER));
});
