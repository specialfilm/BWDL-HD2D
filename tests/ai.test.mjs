// Both AI modes use the delegated domestic priorities; strategic tests exercise the public AI turn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../src/core/game.js';
import { aiDomestic, aiTurn, vacant } from '../src/core/ai.js';
import { Tactical } from '../src/core/tactical.js';

const original = JSON.parse(readFileSync(new URL('../data/game-data.json', import.meta.url)));
const io = { event: async () => {}, war: async () => assert.fail('this fixture must not launch a war'), afterWar: async () => {} };

function fixture(owned, { seed = 0, cursor = 0, weights = [0, 0, 1] } = {}) {
  const D = structuredClone(original);
  for (const row of D.rules.ai_dispatch) row.weights = weights;
  D.rules.ai_domestic.faction_development_threshold_out_of_80.fill(0);
  for (const c of D.cities) c.facilities = { weapons: false, school: false, market: false, hospital: false };
  G.setData(D);
  for (const e of G.data().equipment) e.searchable = false;
  const g = G.newGame(0, 0, seed);
  g.searchableAfterLoss = {};
  // No search or medical side effects; each own city holds one distinct, fully equipped officer.
  for (const o of g.officers) Object.assign(o, { status: G.SERVING, int: 80, loyalty: 100, weapon: 23, armor: 7 });
  for (const c of g.cities) Object.assign(c, { faction: G.NONE, officers: [], gold: 0, rice: 0 });
  for (const cid of owned) Object.assign(g.cities[cid], { faction: 4, officers: [cid], gold: 1000 });
  g.factions[4].ruler = owned[0] ?? 20;
  g.aiCursor[4] = cursor;
  return { g, D };
}

test('AI searches an available officer before spending its domestic action', () => {
  const { g, D } = fixture([2]);
  const data = G.data(), cid = 2, candidate = data.officers.length;
  data.rules.ai_domestic.faction_development_threshold_out_of_80[4] = 80;
  data.search_outcomes = Object.fromEntries(Object.keys(data.search_outcomes).map((key) => [key, Array(8).fill(5)]));
  const jing = data.cities[cid].id;
  data.officers.push({ ...data.officers[0], id: candidate, name: '测试可招武将', year: 190, city: jing, appear: 'search_city' });
  data.search_table[String(cid)].push(candidate);
  g.officers.push({ ...g.officers[2], id: candidate, status: G.UNAPPEARED, loc: jing });
  g.searchableAfterLoss = {};
  g.year = 195;
  for (const id of G.searchQueue(cid)) if (id !== candidate) g.officers[id].status = G.RONIN;
  const city = g.cities[cid], industry = city.industry;
  city.officers = [2]; city.gold = 499; city.rice = 0;
  g.aiCursor[4] = cid - 1;

  aiDomestic(g, 4, 5, (n) => n === 8 ? 4 : 0);

  assert.ok(city.officers.includes(candidate));
  assert.equal(city.industry, industry, 'the available search takes priority over development');
});

for (const warlike of [false, true]) {
  test(`AI ${warlike ? '好战' : '普通'} domestic work develops the lowest normalized field`, () => {
    const { g } = fixture([2]);
    g.warlike = warlike;
    g.learningMode = 1;
    const city = g.cities[2], mayor = g.officers[city.officers[0]];
    Object.assign(city, { gold: 9999, rice: 9999, reserve: 10000, gov: 100, disaster: 99, land: 900, industry: 500, pop: 9999 });
    Object.assign(mayor, { int: 90, loyalty: 100, soldiers: 2000, hp: G.maxHp(mayor) });

    aiDomestic(g, 4, 0, () => 0);

    assert.equal(city.delegated, true);
    assert.ok(city.industry > 500, 'industry is the lowest normalized field');
    assert.equal(city.land, 900);
  });
}

test('after redeployment the turn stays domestic instead of reinforcing again', async () => {
  const { g } = fixture([2], { weights: [0, 16, 0] });
  g.cities[2].officers = [20, 21, 22];
  g.cities[2].gold = 9999;
  g.factions[4].ruler = 20;
  for (const id of [20, 21, 22]) g.officers[id].soldiers = 0;
  await aiTurn(g, 4, io);
  assert.equal(G.troopsOf(g, g.cities[2]), 2000, 'BD7A is run once, before the continuous domestic phase');
});

test('A00F runs the prelude twice, reading the dispatch weights between the two passes', async () => {
  const { g, D } = fixture([2]);
  D.cities[2].facilities.market = true;
  D.cities[2].rice_rate = [1, 1]; // gold stays under 50 after the first sale, so the second pass sells too
  Object.assign(g.cities[2], { gold: 0, rice: 2000 });
  g.officers[2].soldiers = 0;
  const riceAtWeights = [], find = D.rules.ai_dispatch.find;
  D.rules.ai_dispatch.find = function (...args) { riceAtWeights.push(g.cities[2].rice); return find.apply(this, args); };
  await aiTurn(g, 4, io);
  assert.deepEqual(riceAtWeights, [1700], 'weights are read once, after the first 300 sale');
  assert.equal(g.cities[2].rice, 300, 'the second pass reaches the lower rice reserve');
});

function warFixture(blockVacant = false) {
  const { g, D } = fixture([2], { weights: [16, 0, 0] });
  const target = G.roads(2)[0], source = g.cities[2];
  g.year = 190;
  source.officers = [20, 21, 22, 23, 24];
  Object.assign(source, { gold: 5000, rice: 5000 });
  for (const id of source.officers) Object.assign(g.officers[id], { int: 60, loyalty: 90, soldiers: 1000 });
  g.factions[4].ruler = 20;
  Object.assign(g.cities[target], { faction: 0, officers: [100], gold: 100, rice: 100 });
  Object.assign(g.officers[100], { soldiers: 1000, loyalty: 90 });
  if (blockVacant) {
    g.factions[4].alliance[2] = 1;
    for (const id of G.roads(2)) if (id !== target && g.cities[id].faction === G.NONE) g.cities[id].faction = 2;
  }
  return { g, D, source };
}

// A8D7 settles the war and ends through CA19 in JMP $BEC7: one expedition, then domestic work on the rest.
for (const defender of ['player', 'ai']) {
  test(`after a war against the ${defender} the turn goes on to domestic work`, async () => {
    let fought = 0;
    for (let seed = 0; seed < 40 && !fought; seed++) {
      const { g, source } = warFixture(true);
      g.seed = seed;
      g.factions[0].ai = defender === 'ai';
      let goldAfterWar = null;
      await aiTurn(g, 4, {
        event: async () => {},
        war: async () => { goldAfterWar = source.gold; },
        afterWar: async () => { goldAfterWar = source.gold; },
      });
      if (goldAfterWar == null) continue; // this seed drew the vacant-city branch instead
      fought++;
      assert.ok(source.gold < goldAfterWar, `spent ${goldAfterWar - source.gold} gold after the war`);
    }
    assert.equal(fought, 1, 'one of the seeds launches the war');
  });
}

// 电脑好战 prioritizes a funded attack on a weak neighboring city before its ordinary dispatch.
async function march(g) {
  let war = null;
  await aiTurn(g, 4, { event: async () => {}, war: async (w) => { war = w; }, afterWar: async () => {} });
  return war;
}
function warlikeFixture(seed, warlike, { source = 5, defenders = 3, blockVacant = true } = {}) {
  const { g, source: src } = warFixture(blockVacant);
  g.seed = seed; g.factions[0].ai = false; if (warlike) g.warlike = true;
  src.reserve = 10000; // 在没有可征兵、可搜人的夹具里，抽取顺序不变 (no conscription or search spends points here)
  src.officers = [20, 21, 22, 23, 24, 25, 26, 27, 28].slice(0, source);
  for (const id of src.officers) Object.assign(g.officers[id], { int: 60, loyalty: 90, soldiers: 1000 });
  const target = g.cities[G.roads(2)[0]];
  target.officers = [100, 101, 102, 103, 104].slice(0, defenders);
  for (const id of target.officers) Object.assign(g.officers[id], { soldiers: 1000, loyalty: 90 });
  return { g, src, target };
}

test('电脑好战 is off in a new game and the original needs defenders+3 at the source', async () => {
  for (let seed = 0; seed < 40; seed++) {
    const { g } = warlikeFixture(seed, false);
    assert.equal(g.warlike, undefined);
    assert.equal(await march(g), null, `seed ${seed}: five officers do not march on three`);
  }
});

test('电脑好战 中级: defenders+2 at the source is enough to march; 初级 keeps the original +3', async () => {
  let wars = 0;
  for (let seed = 0; seed < 40; seed++) { const { g } = warlikeFixture(seed, true); g.level = 1; if (await march(g)) wars++; }
  assert.ok(wars > 20, `most seeds march (the rest draw the empty-city branch), got ${wars}`);
  for (let seed = 0; seed < 40; seed++) { const { g } = warlikeFixture(seed, true, { source: 4 }); g.level = 1; assert.equal(await march(g), null, 'defenders+1 is still not enough'); }
  for (let seed = 0; seed < 40; seed++) { const { g } = warlikeFixture(seed, true); assert.equal(await march(g), null, `seed ${seed}: 初级 five on three do not march (+3, as the original)`); }
});

test('电脑好战 attacks a weak adjacent city first when the source meets the funds floor', async () => {
  const { g, target } = warlikeFixture(1, true, { source: 5, defenders: 1 });
  g.level = 1;
  const war = await march(g);
  assert.ok(war);
  assert.equal(war.defender, target.faction);
});

for (const warlike of [false, true]) {
  test(`${warlike ? '好战' : '普通'} AI prefers a nearby empty city when its officers and supplies allow`, async () => {
    const { g } = fixture([2], { weights: [16, 0, 0] });
    g.warlike = warlike;
    const source = g.cities[2], before = G.citiesOf(g, 4).length;
    const enemy = g.cities[G.roads(source.id)[0]];
    Object.assign(enemy, { faction: 0, officers: [100], gold: 100, rice: 100 });
    Object.assign(g.officers[100], { loyalty: 90, soldiers: 1000 });
    source.officers = [20, 21, 22, 23];
    Object.assign(source, { gold: 9999, rice: 9999, reserve: 10000 });
    g.factions[4].ruler = 20;
    for (const id of source.officers) Object.assign(g.officers[id], { loyalty: 90, soldiers: 2000, hp: G.maxHp(g.officers[id]) });

    await aiTurn(g, 4, io);

    assert.equal(G.citiesOf(g, 4).length, before + 1);
  });
}

test('好战 AI raises low captured-officer loyalty before attacking', async () => {
  const { g, src } = warlikeFixture(1, true, { source: 5, defenders: 1 });
  g.level = 1;
  Object.assign(src, { gold: 9999, rice: 9999 });
  const captured = src.officers[4];
  g.officers[captured].loyalty = 60;
  let loyaltyAtWar = null;
  await aiTurn(g, 4, {
    event: async () => {},
    war: async () => { loyaltyAtWar = g.officers[captured].loyalty; },
    afterWar: async () => {},
  });
  assert.ok(loyaltyAtWar > 60, 'the below-70 officer is rewarded before the expedition');
});

for (const warlike of [false, true]) {
  test(`${warlike ? '好战' : '普通'} AI will not attack below local gold and rice reserves`, async () => {
    const { g, src } = warlikeFixture(1, warlike, { source: 5, defenders: 1 });
    g.level = 1;
    Object.assign(src, { gold: 500, rice: 3000 });
    assert.equal(await march(g), null);
    assert.equal(src.officers.length, 5);
  });
}

// A303 for 刘备: a rear city gives while it holds 3 (original) or 2 (好战); the last officer never leaves.
function gatherFixture(seed, warlike, rear) {
  const { g, src, target } = warlikeFixture(seed, warlike, { source: 2, defenders: 1, blockVacant: false });
  const front = new Set(G.roads(target.id)), givers = [];
  g.factions[4].ruler = 39; // in no city: C50E would otherwise walk the ruler out of the frontier source first
  let id = 40;
  for (const a of G.roads(2)) for (const b of [a, ...G.roads(a)]) {
    const c = g.cities[b];
    if (c === src || c === target || c.faction === 2 || c.faction === 4 || front.has(b)) continue;
    c.faction = 4; c.officers = []; c.gold = 1000;
    for (let k = 0; k < rear; k++, id++) { c.officers.push(id); Object.assign(g.officers[id], { int: 60, loyalty: 90, soldiers: 1000 }); }
    givers.push(c);
  }
  assert.ok(givers.length >= 2, 'the fixture has rear cities to draw on');
  return { g, src, givers };
}

test('电脑好战: rear cities give down to one officer, the original keeps them at two', async () => {
  let wars = 0;
  for (let seed = 0; seed < 40; seed++) {
    const off = gatherFixture(seed, false, 2);
    assert.equal(await march(off.g), null, 'original: no city holds its threshold of three, so nobody gathers');
    assert.ok(off.givers.every((c) => c.officers.length === 2));
    const on = gatherFixture(seed, true, 2);
    if (await march(on.g)) wars++;
    assert.ok(on.givers.every((c) => c.officers.length >= 1 && c.faction === 4), 'no city is emptied');
    const last = gatherFixture(seed, true, 1);
    assert.equal(await march(last.g), null, 'a last officer is never taken');
    assert.ok(last.givers.every((c) => c.officers.length === 1));
  }
  assert.ok(wars > 20, `gathered and marched on most seeds, got ${wars}`);
});

test('a faction without a city terminates its scan', async () => {
  const { g } = fixture([]);
  await aiTurn(g, 4, io);
  assert.equal(g.cities.some((c) => c.faction === 4), false);
});

// D3C7/D594: counts 2/3/4..11 use thresholds 40/70/100. The four-threat layout
// was checked against all 256 original RNG cursors in the preceding investigation.
for (const side of ['a', 'd']) for (const [count, draw, fires] of [[2, 39, true], [2, 40, false], [3, 69, true], [3, 70, false], [4, 90, true], [6, 99, true]]) {
  test(`side ${side}: ${count} fire threats, draw ${draw} ${fires ? 'uses' : 'skips'} fire arrows`, () => {
    G.setData(structuredClone(original));
    const g = G.newGame(4, 0, 0), t = new Tactical(g, 20, 21, 2, () => 0);
    const foe = side === 'a' ? 'd' : 'a';
    t.units = [
      { side, kind: 'gen', idx: 0, x: 0, y: 0, hp: 99, id: 20 },
      { side, kind: 'arc', idx: 1, x: 6, y: 5, hp: 100, id: 20 },
      { side: foe, kind: 'gen', idx: 0, x: 15, y: 9, hp: 99, id: 21 },
      ...[[6, 3], [6, 7], [6, 2], [6, 8], [3, 5], [4, 5]].slice(0, count).map(([x, y], i) => ({ side: foe, kind: 'inf', idx: i + 1, x, y, hp: 100, id: 21 })),
    ];
    t.side[side].tp = 10; // blast cannot precede fire
    t.r = (n) => Math.min(draw, n - 1);
    t.aiTactic(side);
    assert.equal(!!t.side[side].fx.fire, fires);
    if (fires) assert.equal(t.side[side].tp, 0);
  });
}

// 电脑好战 strength checks precede a local-only funds check for the source city's march.
function strengthFixture(seed, level, { defence, defenders = 2 }) {
  const { g, src, target } = warlikeFixture(seed, true, { source: 5, defenders });
  g.level = level;
  Object.assign(src, { reserve: 10000, gold: 5000, rice: 5000 }); // Reserves cover the troop fill; city funds cover supplies.
  for (const id of src.officers) g.officers[id].soldiers = 100; // the prelude refills them from the reserve
  for (const id of target.officers) g.officers[id].soldiers = defence;
  return { g, src };
}
test('中级 drops an attack below 50% strength', async () => {
  let control = 0;
  for (let seed = 0; seed < 40; seed++) {
    // 2 × 10000 × 0.5 = 10000 defending; at most 4 of the 5 march (8000).
    const weak = strengthFixture(seed, 1, { defence: 10000 });
    assert.equal(await march(weak.g), null, `seed ${seed}: too weak to march`);
    if (await march(strengthFixture(seed, 1, { defence: 1000 }).g)) control++;
  }
  assert.ok(control > 20, `the same source marches on 2 × 1000, got ${control}`);
});
test('上级 attacks when strong enough', async () => {
  let wars = 0;
  for (let seed = 0; seed < 40; seed++) {
    // 3 defenders: 上级 needs 3 + 2 at the source, so 2–4 march; 3 × 500 is beaten by any of them.
    const strong = strengthFixture(seed, 2, { defenders: 3, defence: 500 }), war = await march(strong.g);
    if (war) { wars++; assert.ok(war.att.ids.length * 2000 >= 1500); }
    assert.equal(await march(strengthFixture(seed, 2, { defenders: 3, defence: 3000 }).g), null, `seed ${seed}: 9000 > 4 × 2000`);
  }
  assert.ok(wars > 20, `most seeds march (30% draw the empty-city branch), got ${wars}`);
});

// ---- Empty cities and the AI's vacant expansion (123@devblog, 0.3.7: 辽东、西安阳 and others stayed empty for years) ----
// The original collects tax and rice in every city, owner or not (bank25 $A429 / $A5EE); B1FD then takes the empty
// city's gold off what the expedition must bring. Gold of the empty cities at 189-04, from the original's idle-player
// run analysis/runtime/year-run/years-5p-snapshots.json (months 3 → 4).
test('empty cities collect tax like any other, as the original', () => {
  G.setData(original);
  const g = G.newGame(4, 0, 1), got = new Map(G.income(g, 'gold'));
  const want = { 辽东: 104, 西安阳: 65, 徐州: 183, 新野: 125, 交州: 72, 郁林: 65, 荆州: 205, 衡阳: 121, 长沙: 132, 零陵: 112, 永昌: 99 };
  for (const [n, v] of Object.entries(want)) {
    const cid = original.cities.findIndex((c) => c.name === n);
    assert.equal(g.cities[cid].faction, G.NONE, `${n} starts empty`);
    assert.equal(got.get(cid), v, `${n} tax`);
  }
});

test('empty expansion needs troops and local funds above the delegated reserves', () => {
  G.setData(structuredClone(original));
  const { g } = fixture([2]), source = g.cities[2];
  assert.ok(G.roads(source.id).some((id) => g.cities[id].faction === G.NONE && !g.cities[id].officers.length));
  source.officers = [20, 21, 22, 23];
  for (const id of source.officers) Object.assign(g.officers[id], { loyalty: 90, soldiers: 2000 });
  source.gold = 9999; source.rice = 9999;
  for (const id of source.officers) g.officers[id].soldiers = 0;
  assert.equal(vacant(g, 4, () => 0, () => true), false);
  assert.equal(g.cities.filter((city) => city.faction === 4).length, 1);
  for (const id of source.officers) g.officers[id].soldiers = 2000;
  source.gold = 899; source.rice = 3480;
  assert.equal(vacant(g, 4, () => 0, () => true), false);
  assert.equal(g.cities.filter((city) => city.faction === 4).length, 1);

  source.gold = 900;
  assert.equal(vacant(g, 4, () => 0, () => true), true);
  assert.equal(g.cities.filter((city) => city.faction === 4).length, 2);
});
