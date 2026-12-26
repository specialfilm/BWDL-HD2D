import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as P from '../src/core/pack.js';
import * as G from '../src/core/game.js';
import { vacant } from '../src/core/ai.js';
import { Field } from '../src/core/field.js';
import { Tactical } from '../src/core/tactical.js';
import { ALWAYS_WARLIKE_FACTIONS, TIERS, adjustWeights, pickTarget, tier, warlikePrelude } from '../src/core/warlike.js';
import { fight, resolveWar, setupWar } from '../src/core/warcore.js';

const MVP = fileURLToPath(new URL('..', import.meta.url));
const json = (f) => JSON.parse(fs.readFileSync(MVP + f));
const BASE = P.withBaseMap(json('data/game-data.json'), json('data/base-map.json'));
const REGIONS = json('assets/ai/sandtable/regions/index.json');
const PACK = {
  meta: json('mods/unpack-expansion/pack.json'),
  cities: json('mods/unpack-expansion/cities.json'),
  roads: json('mods/unpack-expansion/roads.json'),
  factions: json('mods/unpack-expansion/factions.json'),
  officers: json('mods/unpack-expansion/officers.json'),
  equipment: json('mods/unpack-expansion/equipment.json'),
};
const { data: D, errors } = P.mergePack(BASE, PACK, { regions: REGIONS });
assert.deepEqual(errors, []);
G.setData(D);

const result = (war, loser) => ({
  loser,
  survivors: { att: [...war.att.ids], def: [...war.def.ids] },
  dead: [],
  captured: { byAtt: [], byDef: [] },
  retreated: [],
  chests: { att: { gold: war.att.gold, rice: war.att.rice }, def: { gold: war.def.gold, rice: war.def.rice } },
});

test('all six foreign factions return after winning an attack and leave the target neutral', () => {
  assert.deepEqual([...G.FOREIGN_FACTIONS].map((id) => D.factions[id].name).sort(),
    ['乌丸山', '仇池', '单于庭', '山越墟', '滇池', '河湟'].sort());
  for (const name of ['单于庭', '乌丸山', '河湟', '仇池', '山越墟', '滇池']) {
    const faction = D.factions.find((f) => f.name === name).id;
    const homeId = D.cities.find((c) => c.faction === faction).id, g = G.newGame(faction, 1, 1);
    const home = g.cities[homeId], targetId = G.roads(homeId).map((id) => g.cities[id])
      .find((city) => city.faction !== faction && city.faction !== G.NONE && city.officers.length)?.id;
    const id = home.officers.find((x) => !G.isRuler(g, x));
    assert.ok(targetId != null && id != null, `${name} needs an enemy city and a non-ruler attacker`);
    const war = setupWar(g, { from: homeId, to: targetId, ids: [id], commander: id, gold: 100, rice: 500 });
    resolveWar(g, war, result(war, 'def'));
    assert.equal(g.cities[targetId].faction, G.NONE, name);
    assert.equal(home.faction, faction, name);
    assert.ok(home.officers.includes(id), name);
    assert.equal(g.officers[id].loc, homeId, name);
  }
});

test('foreign raiders do not permanently expand into neutral cities', () => {
  for (const faction of [9, 10, 11, 12, 13, 14]) {
    assert.equal(G.startingRulers().includes(faction), false, `${D.factions[faction].name} is not selectable`);
    const g = G.newGame(faction, 1, 1), home = g.cities.find((city) => city.faction === faction);
    const target = g.cities[G.roads(home.id)[0]];
    assert.ok(home.officers.length >= 4, `${D.factions[faction].name} needs enough officers to expand`);
    target.faction = G.NONE; target.officers = []; target.gold = 0;
    home.gold = 9999; home.rice = 9999;
    assert.equal(vacant(g, faction, () => 0, () => true), false, D.factions[faction].name);
    assert.equal(target.faction, G.NONE, D.factions[faction].name);
  }
});

test('a defeated foreign faction releases officers with their initial gear and stops refreshing them', () => {
  const faction = 9, g = G.newGame(0, 1, 7), homeId = g.factions[faction].city;
  const id = D.officers.find((o) => o.faction === faction && o.fictional && o.appear === 'initial' && o.weapon === 21)?.id;
  assert.ok(Number.isInteger(id), 'the foreign roster includes an officer with the renamed shop weapon');
  const officer = g.officers[id], initialGear = G.equipmentSlots(officer);
  assert.deepEqual(initialGear, [21, 29]);
  G.setEquipmentSlots(officer, [null, null]);
  officer.hp = 1; officer.soldiers = 1;

  const outpost = g.cities.find((city) => city.id !== homeId && city.faction !== G.NONE);
  assert.ok(outpost);
  outpost.faction = faction;
  outpost.officers = [id];
  officer.status = G.SERVING;
  officer.loc = outpost.id;
  g.cities[homeId].faction = 0;
  G.refreshFictionals(g, faction);
  assert.deepEqual([officer.hp, officer.soldiers], [1, 1], 'losing the foreign capital disables the refresh immediately');

  G.destroyFaction(g, faction);
  assert.equal(officer.status, G.RONIN);
  assert.equal(officer.loc, homeId);
  assert.deepEqual(G.equipmentSlots(officer), initialGear, 'fallen officers recover their original loadout');
});

test('foreign raiders, Dogu, Yamatai, Tsukushi and Luzon use the medium warlike baseline', () => {
  const names = ['单于庭', '乌丸山', '河湟', '仇池', '山越墟', '滇池', '狗奴', '邪马台', '筑紫', '吕宋'];
  const ids = names.map((name) => D.factions.find((f) => f.name === name).id);
  assert.deepEqual([...ALWAYS_WARLIKE_FACTIONS].sort((a, b) => a - b), [...ids].sort((a, b) => a - b));
  for (const id of ids) {
    assert.equal(tier({ level: 0 }, id), TIERS[1], `${D.factions[id].name}: default is medium`);
    assert.equal(tier({ level: 2 }, id), TIERS[1], `${D.factions[id].name}: switch off stays medium on advanced`);
    assert.equal(tier({ warlike: true, level: 0 }, id), TIERS[1], `${D.factions[id].name}: beginner with switch is medium`);
    assert.equal(tier({ warlike: true, level: 1 }, id), TIERS[1], `${D.factions[id].name}: medium stays medium`);
    assert.equal(tier({ warlike: true, level: 2 }, id), TIERS[2], `${D.factions[id].name}: advanced uses upper`);
  }
  assert.equal(tier({ level: 2 }, 1), null, 'other factions keep the global switch behavior');
  assert.deepEqual(adjustWeights({ level: 0 }, [6, 4, 6], ids[0]), [10, 4, 6]);
  assert.deepEqual(adjustWeights({ level: 0 }, [6, 4, 6], 1), [6, 4, 6]);
});

test('foreign factions keep medium warlike conscription with the global option off', () => {
  const faction = 9, g = G.newGame(0, 0, 1), city = G.citiesOf(g, faction)[0];
  assert.ok(city?.officers.length);
  g.warlike = false; city.gold = 9999; city.reserve = 0;
  for (const id of city.officers) g.officers[id].soldiers = 0;
  warlikePrelude(g, faction, () => true);
  assert.ok(city.officers.some((id) => g.officers[id].soldiers > 0));
});

test('foreign raiders only target factions with at least five cities', () => {
  const faction = 9, g = G.newGame(faction, 1, 1);
  const home = g.cities.find((city) => city.faction === faction), targetId = G.roads(home.id)[0];
  for (const city of g.cities) if (city.id !== home.id) { city.faction = G.NONE; city.officers = []; }
  const others = g.cities.filter((city) => city.id !== home.id && city.id !== targetId && !G.roads(home.id).includes(city.id)).map((city) => city.id);
  const owned = [targetId, ...others.slice(0, 3)];
  assert.ok(others.length >= 4);
  for (const id of owned) g.cities[id].faction = 1;
  const eligible = (owner) => G.citiesOf(g, owner).length >= 5;
  assert.equal(pickTarget(g, faction, eligible), null);
  g.cities[others[3]].faction = 1;
  assert.deepEqual(pickTarget(g, faction, eligible), { target: targetId, source: home.id });
});

test('protected foreign officers resist strategic and battle capture or persuasion', () => {
  const faction = 9, g = G.newGame(0, 1, 1);
  const homeId = D.cities.find((c) => c.faction === faction).id, home = g.cities[homeId];
  const foreignId = home.officers.find((id) => !G.isRuler(g, id));
  const source = G.roads(homeId).map((id) => g.cities[id]).find((city) => city.faction !== faction && city.faction !== G.NONE && city.officers.length);
  assert.ok(foreignId != null && source);
  const attacker = source.officers[0], officer = g.officers[foreignId];
  officer.loyalty = 0;
  const before = { loyalty: officer.loyalty, status: officer.status, loc: officer.loc };
  assert.equal(G.lure(g, source.id, attacker, foreignId).ok, false);
  assert.equal(G.sow(g, attacker, foreignId).ok, false);
  assert.deepEqual({ loyalty: officer.loyalty, status: officer.status, loc: officer.loc }, before);

  const war = setupWar(g, { from: source.id, to: homeId, ids: [attacker], commander: attacker, gold: 100, rice: 500 });
  const field = new Field(g, war, 'att');
  const targetUnit = field.units.find((unit) => unit.id === foreignId);
  assert.ok(targetUnit);
  assert.equal(field.lureChance(field.units.find((unit) => unit.id === attacker), targetUnit), 0);
  field.defect(targetUnit, 'att');
  assert.equal(targetUnit.side, 'def');
  assert.equal(officer.loyalty, before.loyalty);

  const tactical = new Tactical(g, attacker, foreignId, 2, () => 0, { human: 'a' });
  assert.equal(tactical.captureGate('d'), null);
  const duel = tactical.startDuel('a').duel;
  assert.equal(duel.canSurrender('d'), false);
  assert.equal(duel.surrenderBlockReason('d'), '异族武将不降');
  assert.throws(() => duel.act('d', 'surrender'));
  assert.deepEqual(duel.persuadeTable('a'), Array(8).fill(1));
  assert.equal(duel.act('a', 'persuade').out, 1);
  assert.equal(duel.result, null);
});

test('AI strategic battle cannot capture a protected foreign officer, even at zero loyalty', () => {
  const faction = 9, g = G.newGame(0, 1, 1);
  const homeId = D.cities.find((c) => c.faction === faction).id, home = g.cities[homeId];
  const foreignId = home.officers.find((id) => !G.isRuler(g, id));
  const source = G.roads(homeId).map((id) => g.cities[id]).find((city) => city.faction !== faction && city.faction !== G.NONE && city.officers.length);
  assert.ok(foreignId != null && source);
  g.officers[foreignId].loyalty = 0;
  const attacker = source.officers[0], war = setupWar(g, { from: source.id, to: homeId, ids: [attacker], commander: attacker, gold: 100, rice: 500 });
  war.def.rice = 0;
  const outcome = fight(g, war);
  assert.equal(outcome.attWins, true);
  assert.ok(outcome.surv.def.includes(foreignId));
  assert.equal(outcome.captured.byAtt.includes(foreignId), false);
});

test('Dogu, Yamatai and Tsukushi are selectable regular factions, not foreign-protected', () => {
  for (const name of ['狗奴', '邪马台', '筑紫']) {
    const faction = D.factions.find((f) => f.name === name).id, g = G.newGame(faction, 1, 1);
    assert.ok(G.startingRulers().includes(faction), `${name} is selectable`);
    assert.equal(G.FOREIGN_FACTIONS.has(faction), false, name);
    assert.equal(G.SKIP_BANNER_FACTIONS.has(faction), false, name);
    for (const def of D.officers.filter((officer) => officer.faction === faction && officer.fictional)) {
      assert.equal(G.isFictional(def.id, g), false, `${name}: ${def.name} is not foreign-protected`);
    }
  }
});

test('a foreign faction falls after losing its home city, even if the war leaves survivors', async () => {
  const faction = D.factions.find((f) => f.name === '单于庭').id;
  const homeId = D.cities.find((c) => c.faction === faction).id, g = G.newGame(0, 1, 1);
  const item = D.equipment.find((e) => e?.special && !e.unique);
  assert.ok(item, 'the equipment catalog includes non-unique special equipment');
  g.factions[g.player].specialInventory[item.id] = 3;
  g.factions[faction].specialInventory[item.id] = 2;
  const from = G.roads(homeId).map((id) => g.cities[id]).find((c) => c.faction !== faction && c.faction !== G.NONE && c.officers.length);
  assert.ok(from);
  const ids = from.officers.slice(0, 1), war = setupWar(g, { from: from.id, to: homeId, ids, commander: ids[0], gold: 100, rice: 500 });
  resolveWar(g, war, result(war, 'def'));
  const events = [];
  await G.checkFactions(g, { event: async (e) => events.push(e) });
  assert.equal(g.factions[faction].ruler, null);
  assert.equal(G.specialInventoryCount(g, g.player, item.id), 5);
  assert.equal(G.specialInventoryCount(g, faction, item.id), 0);
  assert.ok(events.some((e) => e.type === 'fall' && e.faction === faction && e.equipment?.some(([id, count]) => id === item.id && count === 2)));
  assert.ok(D.officers.filter((o) => o.faction === faction && o.fictional).every((o) => g.officers[o.id].fictionalReleased));
});

test('Dogu is a selectable regular faction and elects an heir after losing its home city', async () => {
  const faction = D.factions.find((f) => f.name === '狗奴').id;
  const homeId = D.cities.find((c) => c.faction === faction).id, g = G.newGame(0, 1, 1);
  assert.equal(G.FOREIGN_FACTIONS.has(faction), false);
  assert.ok(G.startingRulers().includes(faction));
  const ruler = g.factions[faction].ruler;
  const from = G.roads(homeId).map((id) => g.cities[id]).find((c) => c.faction !== faction && c.faction !== G.NONE && c.officers.length);
  assert.ok(from);
  const ids = from.officers.slice(0, 1), war = setupWar(g, { from: from.id, to: homeId, ids, commander: ids[0], gold: 100, rice: 500 });
  const res = result(war, 'def');
  res.survivors.def = res.survivors.def.filter((id) => id !== ruler);
  res.dead.push(ruler);
  resolveWar(g, war, res);
  const events = [];
  await G.checkFactions(g, { event: async (e) => events.push(e) });
  assert.notEqual(g.factions[faction].ruler, ruler);
  assert.ok(events.some((e) => e.type === 'heir' && e.faction === faction));
});

for (const noWarDeath of [false, true]) test(`a special foreign ruler survives battle death with the death switch ${noWarDeath ? 'on' : 'off'}`, () => {
  const faction = D.factions.find((f) => f.name === '单于庭').id, ruler = D.factions[faction].ruler;
  const homeId = D.cities.find((c) => c.faction === faction).id, g = G.newGame(faction, 2, 3);
  g.noWarDeath = noWarDeath;
  const targetId = G.roads(homeId).find((id) => g.cities[id].faction !== faction && g.cities[id].faction !== G.NONE && g.cities[id].officers.length);
  assert.ok(targetId != null);
  const war = setupWar(g, { from: homeId, to: targetId, ids: [ruler], commander: ruler, gold: 100, rice: 500 });
  const res = result(war, 'att');
  res.survivors.att = res.survivors.att.filter((id) => id !== ruler);
  res.dead.push(ruler);
  resolveWar(g, war, res);
  assert.equal(g.officers[ruler].status, G.SERVING);
  assert.equal(g.factions[faction].ruler, ruler);
  assert.equal(g.officers[ruler].hp, D.officers[ruler].hp);
  assert.equal(g.officers[ruler].soldiers, 2000);
  assert.equal(g.officers[ruler].loc, homeId);
  assert.ok(g.cities[homeId].officers.includes(ruler));
});

test('a fallen foreign house releases its ruler and the captured, dead and surviving officers at its city', async () => {
  const faction = D.factions.find((f) => f.name === '单于庭').id, ruler = D.factions[faction].ruler;
  const homeId = D.cities.find((c) => c.faction === faction).id, g = G.newGame(0, 1, 1);
  const from = G.roads(homeId).map((id) => g.cities[id]).find((c) => c.faction !== faction && c.faction !== G.NONE && c.officers.length);
  assert.ok(from);
  const ids = from.officers.slice(0, 1), war = setupWar(g, { from: from.id, to: homeId, ids, commander: ids[0], gold: 100, rice: 500 });
  const res = result(war, 'def');
  const captured = res.survivors.def.find((id) => id !== ruler);
  res.survivors.def = res.survivors.def.filter((id) => id !== ruler && id !== captured);
  res.dead.push(ruler);
  if (captured != null) res.captured.byAtt.push(captured);
  resolveWar(g, war, res);
  const events = [];
  await G.checkFactions(g, { event: async (e) => events.push(e) });
  assert.ok(events.some((e) => e.type === 'fall' && e.faction === faction));
  const house = D.officers.filter((o) => o.faction === faction && o.fictional);
  assert.ok(house.length > 1);
  for (const def of house) {
    const o = g.officers[def.id];
    assert.equal(o.status, G.RONIN, `${def.name} is released as a ronin`);
    assert.equal(o.loc, homeId, `${def.name} remains at the fallen house's city`);
    assert.equal(o.fictionalReleased, true);
    assert.ok(!g.cities.some((c) => c.officers.includes(def.id)), `${def.name} is not captured into the victor's roster`);
  }
});
