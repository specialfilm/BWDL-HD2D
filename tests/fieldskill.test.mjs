import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from '../src/core/pack.js';
import * as G from '../src/core/game.js';
import { Field, FOREST, MOUNT, PLAIN, RIVER, SAND, CASTLE, STRATS, STRAT_INFO, displayedStrategies } from '../src/core/field.js';
import { setupWar } from '../src/core/warcore.js';
import { realChance, roll100 } from '../src/core/origrng.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const BASE = P.withBaseMap(json('data/game-data.json'), json('data/base-map.json'));
const REGIONS = json('assets/ai/sandtable/regions/index.json');
const VIGNETTES = json('assets/ai/vignettes/index.json');
const readPack = (id) => ({
  meta: json(`mods/${id}/pack.json`), cities: json(`mods/${id}/cities.json`), roads: json(`mods/${id}/roads.json`),
  factions: json(`mods/${id}/factions.json`), officers: json(`mods/${id}/officers.json`), equipment: json(`mods/${id}/equipment.json`),
});
const PACKS = ['three-kingdoms-test', 'unpack-expansion'].map(readPack);
after(() => G.setData(structuredClone(BASE)));

function battle(pack, targetId) {
  const { data, errors } = P.mergePack(BASE, pack, { regions: REGIONS });
  assert.deepEqual(errors, []);
  data.officers[0].gender = 'male';
  G.setData(data);
  const g = G.newGame(0, 1, 1);
  const from = g.cities.find((city) => city.faction === 0 && city.officers.length);
  const to = g.cities.find((city) => city.faction !== G.NONE && city.faction !== 0 && city.officers.length);
  const commander = from.officers[0];
  const war = setupWar(g, { from: from.id, to: to.id, ids: [commander], commander, gold: 0, rice: 0 });
  const f = new Field(g, war, 'att');
  const caster = { id: 359, side: 'att', x: 10, y: 10, role: 0, home: 0, commander: true, gone: false, ap: 0 };
  const target = { id: targetId, side: 'def', x: 12, y: 10, role: 0, home: 0, commander: false, gone: false, ap: 0 };
  f.units = [caster, target];
  f.turn = 'att';
  f.pool.att = 99;
  f.pool.def = 0;
  Object.assign(g.officers[359], { level: 1, war: 90, int: 90, hp: 100, soldiers: 500 });
  g.officers[targetId].hp = G.maxHp(data.officers[targetId], targetId);
  f.r = () => 0;
  f.terr = () => PLAIN;
  return { data, g, f, caster, target };
}

function wallBattle({ int = 90, level = 3, gold = 200, disaster = 99 } = {}) {
  const state = battle(PACKS[0], 0), { g, f, caster, target } = state;
  Object.assign(g.officers[caster.id], { int, level });
  target.commander = true;
  f.terr = (x, y) => x === target.x && y === target.y ? CASTLE : PLAIN;
  f.setWallSiege({ tier: 'county', coefficient: 11, disaster, maxHp: disaster * 11, hp: disaster * 11 });
  f.war.att.gold = gold;
  f.pool.att = 99;
  return state;
}

test('吉安娜的寒冰之环 uses 水计 odds and damage, doubled by 寒冰之杖', () => {
  const jainaBattle = (withStaff) => {
    const state = battle(PACKS[0], 0);
    const { g, f, target } = state;
    const caster = { id: 523, side: 'att', x: 10, y: 10, role: 0, home: 0, commander: true, gone: false, ap: 0 };
    Object.assign(g.officers[523], { level: 8, int: withStaff ? 82 : 92, soldiers: 1000, hp: 54 });
    G.setEquipmentSlots(g.officers[523], withStaff ? [37, 74] : [37, null]);
    Object.assign(target, { side: 'def', x: 12, y: 10, commander: false, gone: false });
    g.officers[target.id].soldiers = 1000;
    f.units = [caster, target];
    f.turn = 'att';
    f.pool.att = 99;
    f.terr = () => PLAIN;
    f.r = () => 0;
    return { g, f, caster, target };
  };
  const plain = jainaBattle(false), equipped = jainaBattle(true);
  for (const { f, caster, target } of [plain, equipped]) {
    assert.ok(f.strategies(caster).some(({ id }) => id === 23));
    assert.equal(f.strategyCost(caster, 23), 7);
    assert.equal(f.strategyChance(caster, 23, target), f.strategyChance(caster, 4, target));
    for (const terrain of [PLAIN, FOREST, MOUNT, RIVER]) {
      f.terr = () => terrain;
      assert.equal(f.legal(caster, 23, target), true);
    }
    f.terr = () => CASTLE;
    assert.equal(f.legal(caster, 23, target), false);
    f.terr = () => PLAIN;
  }
  const plainResult = plain.f.cast(plain.caster, 23, plain.target);
  const equippedResult = equipped.f.cast(equipped.caster, 23, equipped.target);
  assert.equal(plainResult.hit, true);
  assert.equal(equippedResult.hit, true);
  assert.equal(-plainResult.hits[0].soldiers, 198, 'uses the water-strategy formula at 92 effective intelligence');
  assert.equal(-equippedResult.hits[0].soldiers, 396, '寒冰之杖 doubles the same water-strategy damage');
});

function retreatBattle({ ally = false } = {}) {
  const state = battle(PACKS[0], 0), { f, caster, target } = state;
  f.human = 'def';
  target.gone = true;
  caster.role = 7;
  if (ally) f.units.push({ id: 358, side: 'att', x: 8, y: 10, role: 7, home: 7, commander: false, gone: false, ap: 0 });
  return state;
}

test('AI ordinary generals below 200 troops retreat at 80% when at full stamina', () => {
  const roll = (value) => {
    const { g, f, caster } = retreatBattle({ ally: true });
    caster.commander = false;
    g.officers[caster.id].soldiers = 199;
    g.officers[caster.id].hp = G.maxHp(g.officers[caster.id], caster.id);
    f.r = () => value;
    return f.aiDecide(caster);
  };
  assert.equal(roll(79)?.type, 'retreat');
  assert.equal(roll(80), null);
});

test('AI ordinary generals below 200 troops always retreat when stamina is not full', () => {
  const { g, f, caster } = retreatBattle({ ally: true });
  caster.commander = false;
  g.officers[caster.id].soldiers = 199;
  g.officers[caster.id].hp = G.maxHp(g.officers[caster.id], caster.id) - 1;
  const rolls = [];
  f.r = (n) => { rolls.push(n); return 99; };
  assert.equal(f.aiDecide(caster)?.type, 'retreat');
  assert.deepEqual(rolls, []);
});

test('AI ordinary generals at 200 troops do not use the low-troop retreat rule', () => {
  const { g, f, caster } = retreatBattle({ ally: true });
  caster.commander = false;
  g.officers[caster.id].soldiers = 200;
  g.officers[caster.id].hp = G.maxHp(g.officers[caster.id], caster.id) - 1;
  assert.equal(f.aiDecide(caster), null);
});

test('AI commander alone on the field retreats below 200 troops, but not while an ally remains', () => {
  const alone = retreatBattle();
  alone.g.officers[alone.caster.id].soldiers = 199;
  alone.f.r = () => { throw new Error('solo commander retreat must be unconditional'); };
  assert.equal(alone.f.aiDecide(alone.caster)?.type, 'retreat');

  const accompanied = retreatBattle({ ally: true });
  accompanied.g.officers[accompanied.caster.id].soldiers = 199;
  accompanied.g.officers[358].soldiers = 500;
  assert.equal(accompanied.f.aiDecide(accompanied.caster), null);
});

test('AI uses 笼络 against a nearby zero-loyalty target regardless of its movement role', () => {
  const { g, f, caster, target } = battle(PACKS[0], 0);
  Object.assign(g.officers[caster.id], { int: 90 });
  g.officers[target.id].loyalty = 0;
  caster.side = 'def'; caster.role = 1; caster.commander = false;
  target.side = 'att';
  f.pool.att = 0; f.pool.def = 99;

  const action = f.aiDecide(caster);
  assert.equal(action?.type, 'strategy');
  assert.equal(action?.id, 8);
  assert.equal(action?.res?.hit, true);
  assert.equal(target.side, 'def');
});

test('忍寝杀 is exclusive to 胧 and 葵 in both expansion packs', () => {
  assert.equal(STRATS[18].name, '忍寝杀');
  assert.equal(STRAT_INFO[18].where.includes('平地、山地或森林'), true);
  for (const pack of PACKS) {
    const { data, g, f, caster } = battle(pack, 0);
    assert.equal(data.officers[359].name, '胧');
    assert.equal(data.officers[360].name, '葵');
    assert.ok(displayedStrategies(359, g.officers[359]).some((skill) => skill.id === 18));
    assert.ok(displayedStrategies(360, g.officers[360]).some((skill) => skill.id === 18));
    assert.ok(!displayedStrategies(358, g.officers[358]).some((skill) => skill.id === 18));
    assert.ok(f.strategies(caster).some((skill) => skill.id === 18));
    assert.ok(f.strategies({ ...caster, id: 360 }).some((skill) => skill.id === 18));
  }
});

test('忍寝杀 accepts only plain, mountain, and forest targets at half HP or above', () => {
  const { data, f, caster, target } = battle(PACKS[0], 0);
  const max = G.maxHp(data.officers[target.id], target.id);
  for (const terrain of [PLAIN, MOUNT, FOREST]) {
    f.terr = (x, y) => x === target.x && y === target.y ? terrain : PLAIN;
    f.O(target.id).hp = Math.ceil(max / 2);
    assert.equal(f.legal(caster, 18, target), true);
  }
  for (const terrain of [SAND, RIVER, CASTLE]) {
    f.terr = (x, y) => x === target.x && y === target.y ? terrain : PLAIN;
    assert.equal(f.legal(caster, 18, target), false);
  }
  f.terr = (x, y) => x === target.x && y === target.y ? PLAIN : PLAIN;
  f.O(target.id).hp = Math.floor((max - 1) / 2);
  assert.equal(f.legal(caster, 18, target), false);
  assert.match(f.whyNot(caster, 18), /体力低于上限一半/);
  f.O(target.id).hp = Math.ceil(max / 2);
  assert.equal(f.legal(caster, 18, target), true);
});

test('male targets are guaranteed hits and take the same HP damage as 陷阱', () => {
  const { g, f, caster, target } = battle(PACKS[0], 0);
  const state = f.O(caster.id), before = f.O(target.id).hp, calls = [];
  assert.equal(f.odds(caster, 18, target), 100);
  f.r = (n) => { calls.push(n); return 0; };
  const expected = Math.floor((state.level - 1 + Math.floor(((G.warStat(state) + G.intelligence(state)) & 255) / 10)) * 5 / 10);
  const result = f.cast(caster, 18, target);
  assert.equal(result.hit, true);
  assert.equal(f.O(target.id).hp, before - expected);
  assert.deepEqual(calls, [3], 'guaranteed hit skips the hit roll and uses the trap damage roll');
});

test('field strategy damage does not scale with the caster army size', () => {
  const fireLoss = (soldiers) => {
    const { g, f, caster, target } = battle(PACKS[0], 0);
    g.officers[caster.id].soldiers = soldiers;
    f.r = () => 0;
    const result = f.cast(caster, 0, target);
    assert.equal(result.hit, true);
    return result.hits[0].soldiers;
  };
  assert.equal(fireLoss(1000), fireLoss(2000));
});

test('female targets use 陷阱 hit odds', () => {
  const { f, caster, target } = battle(PACKS[0], 360);
  const chance = f.hitChance(caster, target);
  assert.equal(f.odds(caster, 18, target), Math.round(realChance(chance)));
  f.r = () => 0;
  assert.equal(f.cast(caster, 18, target).hit, true);
});

test('八阵图 multiplies field-strategy odds and 羽扇 reduces mobility cost with a floor of one', () => {
  const { g, data, f, caster, target } = battle(PACKS[0], 360);
  target.commander = true;
  f.hitChance = () => 40;
  const roll45 = Array.from({ length: 256 }, (_, i) => i).find((i) => roll100(() => i) === 45);
  assert.ok(Number.isInteger(roll45));
  f.r = (limit) => limit === 256 ? roll45 : 0;
  assert.equal(f.cast(caster, 0, target).hit, false, 'without 八阵图, a 45 roll fails against 40%');

  G.setEquipmentSlots(g.officers[caster.id], [71, 70]);
  assert.equal(G.warStat(g.officers[caster.id]), 95);
  assert.equal(f.odds(caster, 0, target), Math.round(realChance(60)));
  assert.equal(f.strategyChance(caster, 20, target), 60, 'area strategies use the same multiplier');
  g.officers[target.id].loyalty = 30;
  assert.equal(f.strategyChance(caster, 8, target), Math.min(100, f.lureChance(caster, target) * 1.5));
  assert.equal(f.strategyChance(caster, 19, target), Math.min(100, f.wallFireChance(caster, target) * 1.5));
  assert.equal(f.strategies(caster).find((strategy) => strategy.id === 0).cost, 4);
  f.pool.att = 4;
  assert.equal(f.canCast(caster, 0, target), true);
  assert.equal(f.cast(caster, 0, target).hit, true, '八阵图 raises the same roll to a 60% success chance');
  assert.equal(f.pool.att, 0, '羽扇 reduces the six-point base cost by two');

  data.equipment[71].effects.fieldStrategyCostReduction = 99;
  assert.equal(f.strategies(caster).find((strategy) => strategy.id === 0).cost, 1);
  f.pool.att = 1;
  assert.equal(f.canCast(caster, 0, target), true, 'a reduced strategy can never cost zero or less');
  assert.equal(f.cast(caster, 0, target).ok, true);
  assert.equal(f.pool.att, 0);
});

test('焚城 appears only for eligible attackers while a wall siege is active', () => {
  const { g, f, caster } = battle(PACKS[0], 0);
  Object.assign(g.officers[caster.id], { int: 90 });
  assert.equal(f.strategies(caster).some((skill) => skill.id === 19), false);
  assert.equal(f.whyNot(caster, 19), '需开启城墙战');
  f.setWallSiege({ tier: 'county', coefficient: 11, disaster: 99, maxHp: 1089, hp: 1089 });
  g.officers[caster.id].int = 58;
  assert.equal(f.strategies(caster).some((skill) => skill.id === 19), false);
  g.officers[caster.id].int = 59;
  assert.equal(f.strategies(caster).some((skill) => skill.id === 19), true);
  assert.equal(f.strategies({ ...caster, side: 'def' }).some((skill) => skill.id === 19), false);
  f.wallSiege.hp = 0;
  assert.equal(f.strategies(caster).some((skill) => skill.id === 19), false);
});

test('武将技能页在开启城墙战且智力达标时展示焚城', () => {
  const { g, caster } = battle(PACKS[0], 0);
  const officer = { ...g.officers[caster.id], gear: [] };
  const hasBurn = (wallSiege, intel) => displayedStrategies(caster.id, { ...officer, int: intel }, { wallSiege }).some((skill) => skill.id === 19);
  assert.equal(hasBurn(false, 90), false);
  assert.equal(hasBurn(true, 58), false);
  assert.equal(hasBurn(true, 59), true);
});

test('焚城 targets only the city commander within five cells, without caster terrain restrictions', () => {
  const { f, caster, target } = wallBattle();
  f.terr = (x, y) => x === target.x && y === target.y ? CASTLE : RIVER;
  assert.equal(f.legal(caster, 19, target), true);
  target.x = 15;
  assert.equal(f.legal(caster, 19, target), true);
  target.x = 16;
  assert.equal(f.legal(caster, 19, target), false);
  target.x = 12;
  target.commander = false;
  assert.equal(f.legal(caster, 19, target), false);
  target.commander = true;
  f.terr = () => PLAIN;
  assert.equal(f.legal(caster, 19, target), false);
});

test('焚城 uses the specified distance-based chance and reduces only wall defense on a hit', () => {
  const { f, caster, target } = wallBattle({ int: 90, level: 3 });
  assert.equal(f.wallFireChance(caster, target), 76);
  assert.equal(f.odds(caster, 19, target), Math.round(realChance(76)));
  const soldiers = f.O(target.id).soldiers, hp = f.O(target.id).hp;
  f.r = (n) => n === 256 ? 0 : n - 1;
  const res = f.cast(caster, 19, target);
  assert.equal(res.hit, true);
  assert.equal(f.war.att.gold, 100);
  assert.equal(f.pool.att, 91);
  assert.equal(f.wallSiege.disaster, 66);
  assert.equal(f.wallSiege.maxHp, 726);
  assert.equal(f.wallSiege.hp, 726);
  assert.equal(f.O(target.id).soldiers, soldiers);
  assert.equal(f.O(target.id).hp, hp);
  assert.equal(res.hits.length, 0);
  assert.match(res.lines[0], /防灾）值消耗 33，剩余 66/);
});

test('焚城 failure still spends 100 gold and 8 mobility with the specified message', () => {
  const { f, caster, target } = wallBattle();
  const p = f.wallFireChance(caster, target);
  const failIndex = Array.from({ length: 256 }, (_, i) => i).find((i) => roll100(() => i) >= p);
  assert.notEqual(failIndex, undefined);
  f.r = () => failIndex;
  const res = f.cast(caster, 19, target);
  assert.equal(res.hit, false);
  assert.deepEqual(res.lines, ['火攻被守军扑灭']);
  assert.equal(f.war.att.gold, 100);
  assert.equal(f.pool.att, 91);
  assert.equal(f.wallSiege.disaster, 99);
});

test('焚城 cannot be cast without 100 war gold', () => {
  const { f, caster, target } = wallBattle({ gold: 99 });
  assert.equal(f.canCast(caster, 19, target), false);
  assert.match(f.whyNot(caster, 19), /军资金不足/);
  const res = f.cast(caster, 19, target);
  assert.equal(res.ok, false);
  assert.equal(f.war.att.gold, 99);
  assert.equal(f.pool.att, 99);
});

test('忍寝杀 uses its supplied video animation', () => {
  const video = VIGNETTES['st-nijia'].story.video;
  assert.equal(video, 'v2/st-nijia/story.mp4');
  assert.ok(fs.existsSync(path.join(ROOT, 'assets/ai/vignettes', video)));
});

test('焚城 uses its supplied video animation', () => {
  const video = VIGNETTES['st-citybreak'].story.video;
  assert.equal(video, 'v2/st-citybreak/story.mp4');
  assert.ok(fs.existsSync(path.join(ROOT, 'assets/ai/vignettes', video)));
});
