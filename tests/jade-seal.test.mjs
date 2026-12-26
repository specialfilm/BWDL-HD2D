import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../src/core/game.js';
import * as P from '../src/core/pack.js';
import { setEditorEquipment } from '../src/core/saveedit.js';
import { equipmentDescription } from '../src/core/equipment-catalog.js';

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const BASE = P.withBaseMap(json('../data/game-data.json'), json('../data/base-map.json'));
const REGIONS = json('../assets/ai/sandtable/regions/index.json');
const files = ['pack.json', 'cities.json', 'roads.json', 'factions.json', 'officers.json', 'equipment.json'];
const pack = Object.fromEntries(files.map((file) => [
  file === 'pack.json' ? 'meta' : file.slice(0, -5),
  json(`../mods/three-kingdoms-test/${file}`),
]));
const { data: PACK_DATA, errors } = P.mergePack(BASE, pack, { regions: REGIONS });
assert.deepEqual(errors, []);

const YUAN_FACTION = PACK_DATA.factions.find((f) => PACK_DATA.officers[f.ruler]?.name === '袁术')?.id;
const YUAN_SHU = PACK_DATA.officers.findIndex((o) => o.name === '袁术');
const SUN_JIAN = PACK_DATA.officers.findIndex((o) => o.name === '孙坚');
const CAO_CAO = PACK_DATA.officers.findIndex((o) => o.name === '曹操');
const JADE_SEAL = PACK_DATA.equipment.find((e) => e.name === '玉玺');

beforeEach(() => G.setData(PACK_DATA));

function recruitmentGame({ available = false } = {}) {
  const data = structuredClone(PACK_DATA);
  data.search_table = {};
  data.join_table = {};
  for (const def of data.officers) def.death = 400;
  G.setData(data);

  const g = G.newGame(YUAN_FACTION, 1, 21), ruler = g.factions[YUAN_FACTION].ruler;
  const city = g.cities[g.factions[YUAN_FACTION].city];
  const elsewhere = g.cities.find((c) => c.faction !== YUAN_FACTION);
  const rulers = new Set(g.factions.map((f) => f.ruler).filter((id) => id != null));
  const choices = data.officers.filter((o) => o.id !== ruler && !rulers.has(o.id) && !o.fictional && (o.year ?? 189) <= g.year);
  const roninId = choices[0]?.id, availableId = available ? choices.find((o) => o.id !== roninId)?.id : null;
  assert.ok(city && elsewhere && roninId != null && (!available || availableId != null));

  for (const c of g.cities) c.officers = c.officers.filter((id) => id !== roninId && id !== availableId);
  for (const officer of g.officers) if (officer.status === G.RONIN) officer.loc = elsewhere.id;
  city.officers = [ruler];
  g.officers[ruler].loc = city.id;
  g.officers[roninId].status = G.RONIN;
  g.officers[roninId].loc = city.id;
  if (availableId != null) {
    g.officers[availableId].status = G.UNAPPEARED;
    g.officers[availableId].loc = city.id;
    data.search_table[String(city.id)] = [availableId];
  }
  return { data, g, city, roninId, availableId };
}

function seedForRolls(count, predicate) {
  for (let seed = 0; seed < 100000; seed++) {
    const r = G.rng({ seed });
    if (Array.from({ length: count }, () => r(100)).every(predicate)) return seed;
  }
  throw new Error('No deterministic seed found');
}

async function advanceMonth(g) {
  const events = [];
  g.turnIdx = G.data().rules.turn_orders[g.order].length - 1;
  g.current = null;
  g.books = 0;
  g.endTurn = true;
  await G.run(g, {
    event: async (event) => events.push(event),
    chooseHeir: async (_f, candidates) => candidates[0],
    aiTurn: async () => {},
    playerTurn: async () => { g.over = { type: 'test-stop' }; },
  });
  return events;
}

test('the test pack equips Sun Jian with 古锭刀, Cao Cao with 孟德之书, and Yuan Shu with 玉玺', () => {
  assert.equal(SUN_JIAN, 386);
  assert.equal(JADE_SEAL.id, 60);
  assert.equal(PACK_DATA.officers[SUN_JIAN].weapon, 47);

  const g = G.newGame(YUAN_FACTION, 1, 7);
  assert.equal(G.equipmentOfKind(g.officers[SUN_JIAN], 'weapon'), 47);
  assert.equal(G.equipmentOfKind(g.officers[CAO_CAO], 'armor'), 48);
  assert.equal(G.equipmentOfKind(g.officers[YUAN_SHU], 'armor'), 60);

  const description = equipmentDescription(JADE_SEAL);
  assert.match(description, /人德设为100/);
  assert.match(description, /每月初有50%几率使在野\/可登用武将自动出仕/);
  assert.match(description, /仅限君主装备/);
});

test('玉玺 can only be equipped by the current ruler, including from the faction inventory', () => {
  const g = G.newGame(YUAN_FACTION, 1, 11), ruler = g.factions[YUAN_FACTION].ruler;
  const other = g.officers.find((o) => o.id !== ruler && !g.factions.some((f) => f.ruler === o.id));
  assert.ok(other);
  assert.equal(G.equipBlock(g, other.id, JADE_SEAL.id), '玉玺仅限君主装备');
  assert.deepEqual(G.exchangeEquipment(g, other.id, 1, JADE_SEAL.id), { ok: false, msg: '玉玺仅限君主装备' });

  assert.equal(G.addSpecialInventory(g, YUAN_FACTION, JADE_SEAL.id), true);
  assert.deepEqual(G.exchangeEquipment(g, other.id, 1, JADE_SEAL.id, { faction: YUAN_FACTION, fromInventory: true }),
    { ok: false, msg: '玉玺仅限君主装备' });
  assert.equal(G.specialInventoryCount(g, YUAN_FACTION, JADE_SEAL.id), 1);

  setEditorEquipment(g, ruler, 29);
  assert.equal(G.exchangeEquipment(g, ruler, 1, JADE_SEAL.id, { faction: YUAN_FACTION, fromInventory: true }).ok, true);
  assert.equal(G.specialInventoryCount(g, YUAN_FACTION, JADE_SEAL.id), 0);
});

test('玉玺 independently recruits ronin and available officers at 50% on month start', async () => {
  const { g, city, roninId, availableId } = recruitmentGame({ available: true });
  g.seed = seedForRolls(2, (draw) => draw < 50);

  const events = await advanceMonth(g);
  assert.equal(g.officers[roninId].status, G.SERVING);
  assert.equal(g.officers[availableId].status, G.SERVING);
  assert.ok(city.officers.includes(roninId));
  assert.ok(city.officers.includes(availableId));
  assert.deepEqual(events.filter((e) => e.type === 'join' && [roninId, availableId].includes(e.id)).map((e) => e.id).sort((a, b) => a - b),
    [roninId, availableId].sort((a, b) => a - b));
});

test('玉玺 does not recruit when its candidate city is full or the 50% roll fails', async () => {
  const full = recruitmentGame();
  const fillers = full.g.officers.filter((o) => o.id !== full.g.factions[YUAN_FACTION].ruler && o.id !== full.roninId
    && !full.g.factions.some((f) => f.ruler === o.id)).slice(0, 9);
  assert.equal(fillers.length, 9);
  for (const c of full.g.cities) c.officers = c.officers.filter((id) => !fillers.some((o) => o.id === id));
  for (const o of fillers) { o.status = G.SERVING; o.loc = full.city.id; }
  full.city.officers = [full.g.factions[YUAN_FACTION].ruler, ...fillers.map((o) => o.id)];
  await advanceMonth(full.g);
  assert.equal(full.g.officers[full.roninId].status, G.RONIN);
  assert.equal(full.city.officers.length, 10);

  const missed = recruitmentGame();
  missed.g.seed = seedForRolls(1, (draw) => draw >= 50);
  await advanceMonth(missed.g);
  assert.equal(missed.g.officers[missed.roninId].status, G.RONIN);
  assert.ok(!missed.city.officers.includes(missed.roninId));
});

test('a faction member natural death returns special equipment to its faction inventory', () => {
  const data = structuredClone(PACK_DATA);
  for (const def of data.officers) def.death = 400;
  G.setData(data);
  const g = G.newGame(YUAN_FACTION, 1, 17), ruler = g.factions[YUAN_FACTION].ruler;
  const holder = data.officers.find((o) => o.id !== ruler && !o.fictional && !g.factions.some((f) => f.ruler === o.id)).id;
  const city = g.cities[g.factions[YUAN_FACTION].city];
  const item = data.equipment.find((e) => e.special && e.unique && e.id !== JADE_SEAL.id && !G.uniqueEquipmentOwned(g, e.id));
  const weapon = data.equipment.find((e) => e.kind === 'weapon' && !e.special).id;
  assert.ok(item);

  for (const c of g.cities) c.officers = c.officers.filter((id) => id !== holder);
  city.officers = [ruler, holder];
  g.officers[holder].status = G.SERVING;
  g.officers[holder].loc = city.id;
  data.officers[holder].death = 189;
  g.year = 195;
  for (const [eq, owner] of Object.entries(g.specialItemOwners)) if (owner === holder) delete g.specialItemOwners[eq];
  G.setEquipmentSlots(g.officers[holder], [weapon, item.id]);
  G.setSpecialEquipmentOwner(g, item.id, holder);

  assert.deepEqual(G.naturalDeaths(g, YUAN_FACTION), [holder]);
  assert.equal(G.specialInventoryCount(g, YUAN_FACTION, item.id), 1);
  assert.equal(g.searchableAfterLoss[item.id], true);
  assert.deepEqual(G.equipmentSlots(g.officers[holder]), [weapon, null]);
});

test('a ronin natural death leaves its special equipment searchable', async () => {
  const data = structuredClone(PACK_DATA);
  for (const def of data.officers) def.death = 400;
  data.search_table = {};
  data.join_table = {};
  G.setData(data);
  const g = G.newGame(YUAN_FACTION, 1, 23), ruler = g.factions[YUAN_FACTION].ruler;
  setEditorEquipment(g, ruler, 29);
  const holder = data.officers.find((o) => o.id !== ruler && !o.fictional && !g.factions.some((f) => f.ruler === o.id)).id;
  const elsewhere = g.cities.find((c) => c.faction !== YUAN_FACTION);
  const item = data.equipment.find((e) => e.special && e.unique && e.id !== JADE_SEAL.id && !G.uniqueEquipmentOwned(g, e.id));
  assert.ok(elsewhere && item);

  for (const c of g.cities) c.officers = c.officers.filter((id) => id !== holder);
  g.officers[holder].status = G.RONIN;
  g.officers[holder].loc = elsewhere.id;
  data.officers[holder].death = 189;
  g.year = 195;
  G.setEquipmentSlots(g.officers[holder], [item.id, null]);
  G.setSpecialEquipmentOwner(g, item.id, holder);

  const events = await advanceMonth(g);
  assert.equal(g.officers[holder].status, G.DEAD);
  assert.ok(events.some((e) => e.type === 'death' && e.faction === G.NONE && e.list.includes(holder)));
  assert.equal(g.specialItemOwners[item.id], undefined);
  assert.equal(G.uniqueEquipmentOwned(g, item.id), false);
  assert.equal(g.searchableAfterLoss[item.id], true);

  const pool = G.data().equipment.filter((e) => ((e.searchable && e.searchRarity === 'S') || g.searchableAfterLoss[e.id])
    && (!e.unique || !G.uniqueEquipmentOwned(g, e.id)));
  const index = pool.findIndex((e) => e.id === item.id), draws = [0, 92, index];
  const faction = 0, searcher = g.officers[g.factions[faction].ruler];
  assert.ok(index >= 0);
  assert.equal(G.searchEquipment(g, faction, searcher, () => draws.shift()), item.id);
});
