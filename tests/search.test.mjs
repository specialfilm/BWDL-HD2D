// AI and player talent search, 三顾 visits and affinity-aware queue selection. Rules only, in Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../src/core/game.js';
import * as B from '../src/core/batch.js';
import { housekeeping } from '../src/core/ai.js';
const D = JSON.parse(readFileSync(new URL('../data/game-data.json', import.meta.url)));
G.setData(D);

const id = (n) => D.officers.findIndex((o) => o.name === n);
// 荆州 in 194; 伊籍 and 周仓 already out, so the queue reads 徐庶 192, 诸葛亮 194.
function search(draws, year = 194, sangu = false) {
  const g = G.newGame(4, 1, 1), jing = D.cities.find((c) => c.name === '荆州').id;
  const f = g.factions.findIndex((x, i) => i !== g.player && x && !(D.rules.search_preference[String(i)] || []).includes(id('徐庶')));
  for (const c of g.cities) if (c.faction === f) c.faction = G.NONE;
  const c = g.cities[jing]; c.faction = f; c.officers = c.officers.slice(0, 3);
  g.year = year; g.sangu = sangu;
  for (const n of ['伊籍', '周仓']) g.officers[id(n)].status = G.SERVING;
  for (const n of ['徐庶', '诸葛亮']) g.officers[id(n)].status = G.UNAPPEARED;
  const r = () => (draws.length ? draws.shift() : 99);
  housekeeping(g, f, r, () => true);
  return ['徐庶', '诸葛亮'].filter((n) => c.officers.includes(id(n)));
}

test('the queue in 荆州 reads 伊籍, 周仓, 徐庶 192, 诸葛亮 194', () => {
  const q = G.searchQueue(D.cities.find((c) => c.name === '荆州').id).map((i) => D.officers[i].name);
  assert.deepEqual(q.slice(0, 4), ['伊籍', '周仓', '徐庶', '诸葛亮']);
});
test('三顾关闭时玩家会跳过敌对心向的队列头并寻访后续武将', () => {
  const original = G.data(), data = structuredClone(D);
  G.setData(data);
  for (const item of G.data().equipment) item.searchable = false;
  G.data().search_outcomes = Object.fromEntries(Object.keys(G.data().search_outcomes).map((key) => [key, Array(8).fill(5)]));
  try {
    const xu = id('徐庶'), jing = data.cities.find((c) => c.name === '荆州').id;
    const later = data.officers.length;
    data.officers.push({ ...data.officers[0], id: later, name: '测试后续中立武将', year: 195, city: jing, appear: 'search_city' });
    data.search_table[String(jing)].push(later);
    const g = G.newGame(2, 1, 1), queue = G.searchQueue(jing);
    g.searchableAfterLoss = {};
    const faction = 2;
    const c = g.cities[jing], actor = g.factions[faction].ruler;
    for (const city of g.cities) { city.faction = G.NONE; city.officers = []; }
    for (const officer of g.officers) officer.status = G.RONIN;
    for (const candidate of queue) g.officers[candidate].status = G.RONIN;
    g.officers[actor].status = G.SERVING; g.officers[actor].loc = jing;
    g.officers[xu].status = G.UNAPPEARED; g.officers[later].status = G.UNAPPEARED;
    g.year = 195; g.factions[faction].city = jing;
    c.faction = faction; c.officers = [actor]; c.gold = 1000;

    assert.equal(G.searchCandidate(g, jing), later);
    const found = G.search(g, jing, actor, (n) => n === 8 ? 4 : 0);
    assert.equal(found.joined, later);
    assert.equal(G.searchCandidate(g, jing), xu, 'when no non-enemy remains, the enemy-affinity candidate is a fallback');
  } finally {
    G.setData(original);
  }
});
test('电脑在三顾关闭时仅在其他候选都失败后回退尝试敌对心向武将', () => {
  const original = G.data(), data = structuredClone(D);
  G.setData(data);
  for (const item of G.data().equipment) item.searchable = false;
  try {
    const xu = id('徐庶'), jing = data.cities.find((c) => c.name === '荆州').id;
    const later = data.officers.length;
    data.officers.push({ ...data.officers[0], id: later, name: '测试后续中立武将', year: 195, city: jing, appear: 'search_city' });
    data.search_table[String(jing)].push(later);
    const faction = 2, g = G.newGame(faction, 0, 71), actor = g.factions[faction].ruler, c = g.cities[jing];
    g.searchableAfterLoss = {};
    const far = data.cities.find((city) => city.id !== jing && !G.roads(jing).includes(city.id)).id;
    for (const city of g.cities) { city.faction = G.NONE; city.officers = []; }
    for (const officer of g.officers) { officer.status = G.RONIN; officer.loc = far; }
    g.officers[actor].status = G.SERVING; g.officers[actor].loc = jing;
    g.officers[xu].status = G.UNAPPEARED; g.officers[later].status = G.UNAPPEARED;
    g.year = 195; g.factions[faction].city = jing;
    c.faction = faction; c.officers = [actor]; c.gold = 1000;
    const draws = [0, 99, 0, 99];
    housekeeping(g, faction, (n) => n === 100 ? (draws.shift() ?? 99) : 0, () => true);
    assert.ok(c.officers.includes(xu));
    assert.ok(!c.officers.includes(later), 'the later neutral candidate fails before the enemy fallback is tried');
  } finally {
    G.setData(original);
  }
});
test('电脑搜索在三顾模式下累计三次拜访并招募心向其他势力的队列头', () => {
  const original = G.data(), data = structuredClone(D);
  G.setData(data);
  for (const item of G.data().equipment) item.searchable = false;
  try {
    const xu = id('徐庶'), pref = Number(Object.entries(data.rules.search_preference).find(([, ids]) => ids.includes(xu))[0]);
    const faction = data.factions.findIndex((f, index) => f.ruler != null && index !== pref);
    const g = G.newGame(faction, 0, 71), jing = data.cities.find((c) => c.name === '荆州').id;
    g.searchableAfterLoss = {};
    const actor = g.factions[faction].ruler, c = g.cities[jing];
    const near = [jing, ...G.roads(jing)];
    const far = data.cities.find((city) => !near.includes(city.id)).id;
    for (const city of g.cities) { city.faction = G.NONE; city.officers = []; }
    for (const officer of g.officers) { officer.status = G.RONIN; officer.loc = far; }
    g.officers[actor].status = G.SERVING; g.officers[actor].loc = jing;
    g.officers[xu].status = G.UNAPPEARED;
    g.year = Math.max(194, data.officers[xu].year); g.sangu = true;
    g.factions[faction].city = jing;
    c.faction = faction; c.officers = [actor]; c.gold = 1000;
    const failedSearch = () => {
      const draws = [0, 99, 99];
      housekeeping(g, faction, (n) => n === 100 ? (draws.shift() ?? 99) : 0, () => true);
    };

    failedSearch();
    assert.equal(g.visits[xu], 1);
    failedSearch();
    assert.equal(g.visits[xu], 2);
    failedSearch();
    assert.equal(g.officers[xu].status, G.SERVING);
    assert.ok(c.officers.includes(xu));
    assert.equal(g.visits?.[xu], undefined);
  } finally {
    G.setData(original);
  }
});
test('new search officers are inserted by debut year without changing the existing order', () => {
  const originalData = G.data(), data = structuredClone(D), city = data.cities.find((c) => c.name === '青州').id;
  const before = [...data.search_table[String(city)]], first = data.officers.length;
  data.officers.push(
    { ...data.officers[0], id: first, name: '新增早年武将', year: 189, city, appear: 'search_city' },
    { ...data.officers[0], id: first + 1, name: '新增同年武将', year: 192, city, appear: 'search_city' },
  );
  data.search_table[String(city)].push(first, first + 1);
  try {
    G.setData(data);
    const queue = G.searchQueue(city);
    assert.deepEqual(queue, [before[0], first, ...before.slice(1, 4), first + 1, ...before.slice(4)]);
    assert.equal(G.debutInfo(first).order, 2);
    assert.equal(G.debutInfo(first + 1).order, 6);
  } finally {
    G.setData(originalData);
  }
});
test('when 徐庶\'s 三顾 draw fails, 诸葛亮 behind him gets his own draw', () => {
  assert.deepEqual(search([0, 50, 0], 194, true), ['诸葛亮']);
});
test('both draws failing, nobody comes out', () => {
  assert.deepEqual(search([0, 50, 50], 194, true), []);
});
test('an entry whose year has not come ends the scan', () => {
  assert.deepEqual(search([0, 50, 0], 193), []);
});
test('甘宁, favouring 孙策, is not held back in 江夏 by 吕范 ahead of him, who does not', () => {
  const g = G.newGame(4, 1, 1), f = g.factions.findIndex((x) => x && x.ruler === id('孙策')), jx = D.cities.find((c) => c.name === '江夏').id;
  assert.ok(D.rules.search_preference[String(f)].includes(id('甘宁')));
  assert.ok(!D.rules.search_preference[String(f)].includes(id('吕范')));
  for (const c of g.cities) if (c.faction === f) c.faction = G.NONE;
  const c = g.cities[jx]; c.faction = f; c.officers = [id('孙策')]; g.officers[id('孙策')].city = jx; g.factions[f].city = jx; g.year = 191;
  const draws = [0, 50, 50]; // into the search; 吕范 at 50 fails his 10%; 甘宁 at 50 passes his 90%
  housekeeping(g, f, (n) => (draws.length ? draws.shift() : 99) % n, () => true);
  assert.ok(c.officers.includes(id('甘宁'))); assert.ok(!c.officers.includes(id('吕范')));
});
test('when 徐庶\'s 三顾 draw passes, 徐庶 comes out and 诸葛亮 waits', () => {
  assert.deepEqual(search([0, 0, 0], 194, true), ['徐庶']);
});

test('equipment search can draw the requested B, A and S rarity pools', () => {
  for (const [name, tierRoll] of [['骏马', 64], ['流光铠', 65], ['养由基弓', 85]]) {
    const item = D.equipment.find((e) => e.name === name), g = G.newGame(0, 1, 11);
    const faction = 0, officer = g.officers[g.factions[faction].ruler];
    const pool = D.equipment.filter((e) => e.searchable && e.searchRarity === item.searchRarity
      && (!e.unique || !G.uniqueEquipmentOwned(g, e.id)));
    const itemIndex = pool.findIndex((e) => e.id === item.id);
    assert.ok(itemIndex >= 0, `${name} is in its search pool`);
    const draws = [0, tierRoll, itemIndex];
    assert.equal(G.searchEquipment(g, faction, officer, () => draws.shift()), item.id);
    assert.equal(G.specialInventoryCount(g, faction, item.id), 1);
  }
});

test('the new B-rank equipment can be found repeatedly', () => {
  for (const name of ['斩马刀', '精钢剑', '破甲枪', '锁子甲']) {
    const item = D.equipment.find((e) => e.name === name), g = G.newGame(0, 1, 17);
    const faction = 0, officer = g.officers[g.factions[faction].ruler];
    const pool = D.equipment.filter((e) => e.searchable && e.searchRarity === 'B'
      && (!e.unique || !G.uniqueEquipmentOwned(g, e.id)));
    const index = pool.findIndex((e) => e.id === item.id);
    assert.ok(index >= 0, `${name} is in the B search pool`);
    const draw = (n) => n === 500 ? 0 : n === 100 ? 0 : index;
    assert.equal(G.searchEquipment(g, faction, officer, draw), item.id);
    assert.equal(G.searchEquipment(g, faction, officer, draw), item.id);
    assert.equal(G.specialInventoryCount(g, faction, item.id), 2);
  }
});

test('equipment uses the exact intelligence/virtue chance before normal search results', () => {
  const original = G.data(), extension = structuredClone(D);
  extension.search_table = Object.fromEntries(extension.cities.map((c) => [c.id, []]));
  extension.search_outcomes = Object.fromEntries(Object.keys(extension.search_outcomes).map((key) => [key, Array(8).fill(1)]));
  G.setData(extension);
  try {
    const g = G.newGame(0, 1, 31), c = g.cities.find((city) => city.faction === g.player && city.officers.length);
    assert.ok(c);
    for (const officer of g.officers) officer.status = G.DEAD;
    c.officers = [g.factions[g.player].ruler];
    const searcher = g.officers[c.officers[0]];
    searcher.int = 100; searcher.virtue = 80; searcher.gear = [null, null];
    assert.ok(Math.abs(G.equipmentSearchProbability(searcher) - 0.23) < 1e-12);
    searcher.virtue = 100;
    assert.ok(Math.abs(G.equipmentSearchProbability(searcher) - 0.25) < 1e-12, 'equipment search chance is capped at 25%');

    const found = G.search(g, c.id, searcher.id, (n) => n === 500 ? 0 : 0);
    assert.ok(Number.isInteger(found.equipment), `equipment gets its own search result: ${found.msg}`);

    const missed = G.search(g, c.id, searcher.id, (n) => n === 500 ? 499 : 0);
    assert.equal(missed.equipment, undefined);
    assert.match(missed.msg, /发现了金/);
  } finally {
    G.setData(original);
  }
});

test('S-rank pity guarantees an S item after eight non-S finds per faction and resets', () => {
  const g = G.newGame(0, 1, 73), faction = 0, officer = g.officers[g.factions[faction].ruler];
  const bPool = D.equipment.filter((e) => e.searchable && e.searchRarity === 'B'
    && (!e.unique || !G.uniqueEquipmentOwned(g, e.id)));
  const bIndex = bPool.findIndex((e) => e.name === '骏马');
  assert.ok(bIndex >= 0);
  for (let i = 0; i < 8; i++) {
    const draws = [0, 0, bIndex];
    assert.equal(G.searchEquipment(g, faction, officer, () => draws.shift()), bPool[bIndex].id);
  }
  assert.equal(g.equipmentSearchPity[faction], 8);

  const otherFaction = 1, otherOfficer = g.officers[g.factions[otherFaction].ruler], otherDraws = [0, 0, bIndex];
  assert.equal(G.searchEquipment(g, otherFaction, otherOfficer, () => otherDraws.shift()), bPool[bIndex].id);
  assert.equal(g.equipmentSearchPity[otherFaction], 1, 'pity is tracked separately for each faction');

  const sPool = D.equipment.filter((e) => (e.searchable && e.searchRarity === 'S' || g.searchableAfterLoss[e.id])
    && (!e.unique || !G.uniqueEquipmentOwned(g, e.id)));
  const sIndex = 0;
  assert.ok(sPool.length > 0);
  const draws = [0, 0, sIndex];
  const found = G.searchEquipment(g, faction, officer, () => draws.shift());
  assert.equal(D.equipment[found].searchRarity, 'S');
  assert.equal(g.equipmentSearchPity[faction], 0);

  const legacySave = structuredClone(G.newGame(0, 1, 79));
  delete legacySave.equipmentSearchPity;
  assert.ok(G.upgrade(legacySave));
  assert.deepEqual(legacySave.equipmentSearchPity, {}, 'older saves initialize the pity state');
});

test('a missing S-rank pool downgrades normal and pity S results to A without clearing pity', () => {
  const original = G.data(), data = structuredClone(D);
  G.setData(data);
  try {
    for (const e of G.data().equipment) if (e.rarity === 'S' || e.searchRarity === 'S') e.searchable = false;
    const g = G.newGame(0, 1, 81), faction = 0, officer = g.officers[g.factions[faction].ruler];
    const aPool = G.data().equipment.filter((e) => e.searchable && e.searchRarity === 'A'
      && (!e.unique || !G.uniqueEquipmentOwned(g, e.id)));
    assert.ok(aPool.length > 0);
    const aIndex = 0;

    const ordinaryDraws = [0, 85, aIndex];
    const ordinaryFound = G.searchEquipment(g, faction, officer, () => ordinaryDraws.shift());
    assert.equal(G.data().equipment[ordinaryFound].searchRarity, 'A', 'a rolled S result falls back to A');
    assert.equal(g.equipmentSearchPity[faction], undefined);

    g.equipmentSearchPity[faction] = 8;
    const pityDraws = [0, 0, aIndex];
    const pityFound = G.searchEquipment(g, faction, officer, () => pityDraws.shift());
    assert.equal(G.data().equipment[pityFound].searchRarity, 'A', 'an S pity result falls back to A');
    assert.equal(g.equipmentSearchPity[faction], 8, 'pity remains until an S item becomes available');
  } finally {
    G.setData(original);
  }
});

test('search falls back to the base result table when an extension omits a row', () => {
  const original = G.data(), extension = structuredClone(D);
  extension.search_outcomes = {};
  G.setData(extension);
  try {
    const g = G.newGame(0, 1, 19), c = g.cities.find((city) => city.faction === g.player && city.officers.length);
    assert.ok(c);
    assert.equal(G.search(g, c.id, c.officers[0]).ok, true);
  } finally {
    G.setData(original);
  }
});

test('search outcome 7 handles an unpreferred ronin without throwing', () => {
  const original = G.data(), extension = structuredClone(D);
  extension.search_table = Object.fromEntries(extension.cities.map((c) => [c.id, []]));
  extension.search_outcomes = Object.fromEntries(Object.keys(extension.search_outcomes).map((key) => [key, Array(8).fill(7)]));
  G.setData(extension);
  try {
    const faction = 2, g = G.newGame(faction, 1, 41);
    const c = g.cities.find((city) => city.faction === faction && city.officers.length > 0);
    const preferences = Object.values(extension.rules.search_preference).flat();
    const candidate = c && g.officers.find((o) => !preferences.includes(o.id) && o.status !== G.DEAD && !c.officers.includes(o.id));
    assert.ok(c && candidate);
    for (const city of g.cities) city.officers = city.officers.filter((id) => id !== candidate.id);
    candidate.status = G.RONIN; candidate.loc = c.id;

    const result = G.search(g, c.id, c.officers[0]);
    assert.equal(result.ok, true);
    assert.match(result.msg, /愿意出仕|拒绝了出仕/);
  } finally {
    G.setData(original);
  }
});

test('search outcome 8 with no recruit candidate is a normal empty search', () => {
  const original = G.data(), extension = structuredClone(D);
  extension.search_table = Object.fromEntries(extension.cities.map((c) => [c.id, []]));
  extension.search_outcomes = Object.fromEntries(Object.keys(extension.search_outcomes).map((key) => [key, Array(8).fill(8)]));
  extension.equipment.forEach((item) => { item.searchable = false; });
  G.setData(extension);
  try {
    const g = G.newGame(0, 1, 23), c = g.cities.find((city) => city.faction === g.player && city.officers.length > 0);
    assert.ok(c);
    for (const officer of g.officers) officer.status = G.DEAD;
    c.officers = [g.factions[g.player].ruler];
    g.officers[c.officers[0]].status = G.SERVING;

    const result = B.searchRun(g, c.id, c.officers[0], 10);
    assert.equal(result.books, 10);
    assert.equal(result.steps.length, 10);
    assert.ok(result.steps.every((step) => !('joined' in step) && !('refused' in step) && !('offer' in step)));
  } finally {
    G.setData(original);
  }
});

test('repeated searches ignore a saved ronin whose ID has no current static officer', () => {
  const original = G.data(), extension = structuredClone(D);
  extension.search_table = Object.fromEntries(extension.cities.map((c) => [c.id, []]));
  extension.search_outcomes = Object.fromEntries(Object.keys(extension.search_outcomes).map((key) => [key, Array(8).fill(7)]));
  G.setData(extension);
  try {
    const g = G.newGame(0, 1, 23), c = g.cities.find((city) => city.faction === g.player && city.officers.length > 0);
    assert.ok(c);
    for (const officer of g.officers) officer.status = G.DEAD;
    c.officers = [g.factions[g.player].ruler];
    g.officers[c.officers[0]].status = G.SERVING;
    const missing = g.officers.length;
    g.officers.push({ ...g.officers[0], id: missing, status: G.RONIN, loc: c.id });
    const misaligned = 1;
    delete g.officers[misaligned];
    g.officers.push({ ...g.officers[0], id: misaligned, status: G.RONIN, loc: c.id });
    extension.search_table[c.id] = [missing];
    assert.deepEqual(G.searchQueue(c.id), []);
    assert.equal(G.queueHead(g, [missing]), null);
    assert.equal(G.queueHead(g, [misaligned]), null);

    const result = B.searchRun(g, c.id, c.officers[0], 10);
    assert.equal(result.books, 10);
    assert.equal(result.steps.length, 10);
    assert.ok(result.steps.every((step) => !('joined' in step) && !('refused' in step) && !('offer' in step)));
  } finally {
    G.setData(original);
  }
});

// 三顾模式 (g.sangu, a new-game / 系统 option): the player's 搜索 in a city whose queue head is ready counts one visit
// for him (g.visits, kept in the record), whatever the search turns up; the third brings him in, whatever faction
// he favours. Here 徐庶 heads the queue and favours 刘备; the player is 曹操, and the fixture forces gold.
function visits({ sangu = true, n = 3, full = false } = {}) {
  const g = G.newGame(2, 1, 1), jing = D.cities.find((c) => c.name === '荆州').id, c = g.cities[jing];
  const pf = Number(Object.entries(D.rules.search_preference).find(([, ids]) => ids.includes(id('徐庶')))[0]);
  assert.notEqual(g.player, pf, '徐庶 favours someone else');
  c.faction = g.player; c.officers = g.officers.filter((o) => o.status === G.SERVING).slice(0, full ? 10 : 3).map((o) => o.id);
  g.year = 194; if (sangu) g.sangu = true;
  for (const n of ['伊籍', '周仓']) g.officers[id(n)].status = G.SERVING;
  for (const n of ['徐庶', '诸葛亮']) g.officers[id(n)].status = G.UNAPPEARED;
  // every outcome row reads 发现了金 for these searches, so the draws never reach him (a full city redraws anything ≥ 5)
  const rows = D.search_outcomes; D.search_outcomes = Object.fromEntries(Object.keys(rows).map((k) => [k, Array(8).fill(1)]));
  const out = [];
  try {
    const noEquipment = (size) => size === 500 ? 499 : 0;
    for (let i = 0; i < n; i++) out.push(G.search(g, jing, c.officers[0], noEquipment));
  } finally { D.search_outcomes = rows; }
  return { g, c, out, xu: id('徐庶') };
}
test('三顾: the third search in his city brings the queue head in, even one who favours another ruler', () => {
  const { g, c, out, xu } = visits();
  assert.equal(out[0].joined, undefined); assert.equal(out[1].joined, undefined);
  assert.equal(out[2].joined, xu); assert.match(out[2].msg, /三顾/);
  assert.ok(c.officers.includes(xu)); assert.equal(g.officers[xu].status, G.SERVING);
  assert.equal(g.visits[xu], undefined, 'the count is cleared once he joins');
});
test('三顾: the guaranteed third visit returns the talent before the equipment roll', () => {
  const { g, c, xu } = visits({ n: 2 });
  let draws = 0;
  const out = G.search(g, c.id, c.officers[0], () => { draws++; return 0; });
  assert.equal(out.joined, xu);
  assert.equal(draws, 0);
});
test('三顾: the count is kept per officer in the game, so it survives a save', () => {
  const { g, xu } = visits({ n: 2 });
  assert.equal(JSON.parse(JSON.stringify(g)).visits[xu], 2);
});
test('三顾 off: three searches that find only gold bring nobody', () => {
  const { c, out, xu } = visits({ sangu: false });
  assert.ok(out.every((r) => r.joined == null)); assert.ok(!c.officers.includes(xu));
});
test('三顾: a full city does not count a visit', () => {
  const { g, out, xu } = visits({ full: true });
  assert.ok(out.every((r) => r.joined == null)); assert.equal(g.visits?.[xu], undefined);
});

// The 16 (officer, faction) pairs of the original's preference table, file 0x33A60 (research/player-search-evidence.md
// §3). 0.3.x had 曹操's list one short: 程昱 (161) was dropped when the table was copied out, so he joined 曹操 at the
// stranger's odds.
test('search_preference holds the original table, 程昱 with 曹操 among them', () => {
  const rom = [[109, 4], [112, 4], [86, 2], [55, 4], [183, 4], [99, 2], [107, 3], [47, 3], [161, 2], [234, 3], [235, 3],
    [213, 3], [144, 4], [57, 2], [165, 2], [156, 2]];
  const got = Object.entries(D.rules.search_preference).flatMap(([f, ids]) => ids.map((i) => [i, Number(f)]));
  const key = ([i, f]) => `${i}:${f}`;
  assert.deepEqual(got.map(key).sort(), rom.map(key).sort());
  assert.ok(D.rules.search_preference['2'].includes(id('程昱')));
  assert.ok(!D.rules.search_preference['2'].includes(id('郭嘉')));
});

// D50 (捕风的喵@devblog): the original sends a 下野 officer found nearby down the ronin scan ($B9EA), which returns him
// with the drawn result 5 or 6 kept and never compares him with the preference table, so a 下野 徐庶 joins free or asks
// his price like anyone else; only a 未登场 entry from the city's table can become result 7 and refuse
// (research/player-search-evidence.md §3). 0.4.3 ran every candidate through the table. Here the player is 曹操 and
// 徐庶 favours 刘备; every outcome row is forced to `res`.
function ronin(res, { status = G.RONIN, year = 190, seed = 1, lapse = false } = {}) {
  const g = G.newGame(2, 1, seed), jing = D.cities.find((c) => c.name === '荆州').id, c = g.cities[jing], xu = id('徐庶');
  c.faction = g.player; c.officers = g.officers.filter((o) => o.status === G.SERVING).slice(0, 3).map((o) => o.id);
  g.year = year;
  for (const n of ['伊籍', '周仓']) g.officers[id(n)].status = G.SERVING;
  g.officers[id('诸葛亮')].status = G.UNAPPEARED; // 194: not ready in 190, so the queue gives nobody and the ronin scan runs
  const near = [jing, ...G.roads(jing)], far = D.cities.findIndex((x, i) => !near.includes(i));
  for (const o of g.officers) if (o.status === G.RONIN) o.loc = far;
  Object.assign(g.officers[xu], { status, loc: jing, loyalty: 60 });
  if (lapse) { g.noWarDeath = true; g.preferLost = [Number(Object.entries(D.rules.search_preference).find(([, ids]) => ids.includes(xu))[0])]; }
  const rows = D.search_outcomes; D.search_outcomes = Object.fromEntries(Object.keys(rows).map((k) => [k, Array(8).fill(res)]));
  try {
    const noEquipment = (n) => n === 500 ? 499 : 0;
    return { g, c, xu, out: G.search(g, jing, c.officers[0], noEquipment) };
  } finally { D.search_outcomes = rows; }
}
test('D50: a 下野 徐庶 found nearby joins free, his loyalty set by the ruler\'s 人德, whoever he favours', () => {
  for (let seed = 0; seed < 40; seed++) {
    const { g, c, xu, out } = ronin(5, { seed });
    assert.equal(out.joined, xu, `seed ${seed}: ${out.msg}`); assert.match(out.msg, /愿意出仕/); assert.doesNotMatch(out.msg, /仁德/);
    assert.ok(c.officers.includes(xu)); assert.equal(g.officers[xu].status, G.SERVING);
    assert.equal(g.officers[xu].loyalty, G.recruitLoyalty(g.officers[g.factions[c.faction].ruler].virtue, 60));
  }
});
test('D50: a 下野 徐庶 drawn as result 6 asks his price instead of refusing', () => {
  const { g, xu, out } = ronin(6), t = g.officers[xu];
  assert.equal(out.offer, xu); assert.equal(out.price, Math.floor((t.hp + t.war + t.int) / 3)); assert.equal(out.refused, undefined);
});
test('D50: a 未登场 徐庶 at the head of the queue still goes by his preference', () => {
  const { out } = ronin(5, { status: G.UNAPPEARED, year: 194 });
  assert.match(out.msg, /仁德|拒绝/); assert.equal(out.offer, undefined);
});

// 武将不战死 (2026-11-26): once a house's ruler has been taken (g.preferLost) or the house has fallen, those who favoured
// it are found like anyone else: a 未登场 徐庶 drawn as 5 joins free, as 6 asks his price, and never refuses. Off, or
// with 刘备's house standing and untaken, he goes by his preference as before.
test('不战死: 徐庶 no longer favours 刘备 once 刘备 was taken: result 5 joins free', () => {
  for (let seed = 0; seed < 40; seed++) {
    const { c, xu, out } = ronin(5, { status: G.UNAPPEARED, year: 194, seed, lapse: true });
    assert.equal(out.joined, xu, `seed ${seed}: ${out.msg}`); assert.doesNotMatch(out.msg, /仁德|拒绝/); assert.ok(c.officers.includes(xu));
  }
});
test('不战死: once lapsed, result 6 asks his price', () => {
  const { g, xu, out } = ronin(6, { status: G.UNAPPEARED, year: 194, lapse: true }), t = g.officers[xu];
  assert.equal(out.offer, xu); assert.equal(out.price, Math.floor((t.hp + t.war + t.int) / 3));
});
test('不战死: preferOf lapses with a taken ruler or a fallen house, and only in the mode', () => {
  const g = G.newGame(2, 1, 1), xu = id('徐庶'), liu = G.preferOf(g, xu);
  assert.equal(liu, Number(Object.entries(D.rules.search_preference).find(([, ids]) => ids.includes(xu))[0]));
  g.preferLost = [liu];
  assert.equal(G.preferOf(g, xu), liu, 'off: the preference stands');
  g.noWarDeath = true;
  assert.equal(G.preferOf(g, xu), null, 'his ruler was taken');
  const h = G.newGame(2, 1, 1); h.noWarDeath = true;
  assert.equal(G.preferOf(h, xu), liu, 'the house stands, its ruler untaken');
  G.destroyFaction(h, liu);
  assert.equal(G.preferOf(h, xu), null, 'the house fell');
});
test('不战死: an AI house whose ruler was taken loses its 90% on those who favoured it (甘宁)', () => {
  const g = G.newGame(4, 1, 1), f = g.factions.findIndex((x) => x && x.ruler === id('孙策')), jx = D.cities.find((c) => c.name === '江夏').id;
  for (const c of g.cities) if (c.faction === f) c.faction = G.NONE;
  const c = g.cities[jx]; c.faction = f; c.officers = [id('孙策')]; g.officers[id('孙策')].city = jx; g.factions[f].city = jx; g.year = 191;
  g.noWarDeath = true; g.preferLost = [f];
  const draws = [0, 50, 50]; // as above: 甘宁 at 50 now fails the plain 10%
  housekeeping(g, f, (n) => (draws.length ? draws.shift() : 99) % n, () => true);
  assert.ok(!c.officers.includes(id('甘宁')));
});
