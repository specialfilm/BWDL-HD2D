import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as P from '../src/core/pack.js';
import * as G from '../src/core/game.js';
import { Field, CASTLE, FOREST, PLAIN, STRATS, displayedStrategies, stratCount } from '../src/core/field.js';
import { hpText, setEditorEquipment, setOfficer } from '../src/core/saveedit.js';
import { equipmentDescription } from '../src/core/equipment-catalog.js';
import { setupWar } from '../src/core/warcore.js';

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
const TEST_PACK = {
  meta: json('mods/three-kingdoms-test/pack.json'),
  cities: json('mods/three-kingdoms-test/cities.json'),
  roads: json('mods/three-kingdoms-test/roads.json'),
  factions: json('mods/three-kingdoms-test/factions.json'),
  officers: json('mods/three-kingdoms-test/officers.json'),
  equipment: json('mods/three-kingdoms-test/equipment.json'),
};
const { data: TEST_DATA, errors: testPackErrors } = P.mergePack(BASE, TEST_PACK, { regions: REGIONS });
assert.deepEqual(testPackErrors, []);

function station(g, cid, id) {
  for (const city of g.cities) city.officers = city.officers.filter((x) => x !== id);
  g.cities[cid].officers.push(id);
  g.officers[id].status = G.SERVING; g.officers[id].loc = cid;
}

test('equipment search does not draw when no item is searchable', () => {
  const noSearch = structuredClone(D);
  G.setData(noSearch);
  for (const e of G.data().equipment) e.searchable = false;
  try {
    const g = G.newGame(0, 0, 1);
    g.searchableAfterLoss = {};
    let draws = 0;
    assert.equal(G.searchEquipment(g, 0, g.officers[0], () => { draws++; return 0; }), null);
    assert.equal(draws, 0);
  } finally {
    G.setData(D);
  }
});

test('legacy unique equipment is marked S-rank but stays out of treasure search', () => {
  for (const id of [5, 6, 7, 14, 15, 22, 23, 30, 31, 32, 33, 34, 35, 36]) {
    assert.equal(D.equipment[id].rarity, 'S', D.equipment[id].name);
    assert.equal(D.equipment[id].searchable, false, D.equipment[id].name);
  }
  for (const id of [32, 33, 34, 35, 36]) assert.equal(D.equipment[id].cat, '法器');
  assert.deepEqual(D.equipment[33].effects, { intelligence: 10 });
  const holder = G.newGame(0, 0, 11).officers[93];
  G.setEquipmentSlots(holder, [33, null]);
  assert.equal(G.intelligence(holder), holder.int + 10);
});

test('the expansion sells each new book only in its designated city', () => {
  for (const [city, item] of [[30, 32], [34, 33], [36, 34], [35, 35]]) {
    assert.ok(D.cities[city].shop.includes(item), `${D.cities[city].name} sells item ${item}`);
    assert.ok(!D.cities[city].field_shop.includes(item), 'special books are not sold at field shops');
  }
});

test('equipment descriptions combine base stats, zero weight and data-driven special effects', () => {
  const item = (name) => G.data().equipment.find((e) => e.name === name);
  assert.equal(equipmentDescription(item('赤兔')), '防御12 · 重量10 · 战场武将机动力+4 · 骑兵伤害+20%');
  assert.equal(equipmentDescription(item('青囊书')), '重量0 · 装备者下个月体力恢复满');
  assert.equal(equipmentDescription(item('荀子')), '重量0 · 智力+10 · 内政开发、防灾、施舍效果×2');
  assert.equal(equipmentDescription(item('孟子')), '重量0 · 智力+10 · 内政开发、防灾、施舍效果×2');
  assert.equal(equipmentDescription(item('道德经')), '重量0 · 人德+10 · 成功执行内政后经验+2');
  assert.equal(equipmentDescription(item('春秋')), '重量0 · 智力+10 · 成功执行内政后经验+2');
  assert.equal(equipmentDescription(item('火神书')), '重量0 · 智力+10 · 火计、劫火、火箭效果翻倍');
  assert.equal(equipmentDescription(item('遁甲天书')), '重量0 · 智力+10；张楚专属书籍，可在战场3×3范围释放十六天魔舞');
  assert.equal(equipmentDescription(item('长弓')), '攻击11 · 重量9 · 弓兵自动远箭');
  assert.equal(equipmentDescription(item('火矢')), '攻击11 · 重量9 · 弓兵自动火矢');
  for (const id of [32, 33, 36]) assert.equal(D.equipment[id].cat, '法器');
  assert.equal(equipmentDescription({ kind: 'weapon', atk: 17, weight: 7, effects: { archerFire: true, mobility: 3 } }),
    '攻击17 · 重量7 · 弓兵自动火矢 · 战场武将机动力+3');
});

test('new equipment IDs, attributes, starting gear, experience and repeatability match the catalog', () => {
  const items = G.data().equipment;
  assert.deepEqual([67, 68, 69].map((id) => items[id].name), ['史记', '大学', '诗经']);
  assert.deepEqual([items[67].rarity, items[67].cat, items[67].weight, items[67].effects],
    ['S', '书籍', 0, { intelligence: 5, experienceMultiplier: 2 }]);
  assert.equal(items[67].unique, true);
  assert.deepEqual([items[68].effects, items[69].effects],
    [{ virtue: 2, intelligence: 5 }, { virtue: 5, intelligence: 2 }]);
  for (const id of [68, 69]) {
    assert.equal(items[id].rarity, 'B');
    assert.equal(items[id].searchable, true);
    assert.notEqual(items[id].unique, true);
  }
  assert.deepEqual([48, 53, 54, 55, 56, 57, 58].map((id) => items[id].name),
    ['孟德之书', '道德经', '春秋', '绝影', '爪黄飞电', '的卢', '赤兔']);
  assert.deepEqual([items[48].rarity, items[48].weight, items[48].effects],
    ['S', 0, { intelligence: 10, troopDamageMultiplier: 1.2 }]);
  assert.deepEqual([items[53].rarity, items[53].weight, items[53].effects],
    ['A', 0, { virtue: 10, domesticExperience: true }]);
  assert.deepEqual([items[54].rarity, items[54].weight, items[54].effects],
    ['S', 0, { intelligence: 10, domesticExperience: true }]);
  assert.equal(items[48].effects.troopDamageMultiplier, 1.2);
  assert.equal(items[53].effects.domesticExperience, true);
  assert.equal(items[54].effects.domesticExperience, true);
  for (const id of [55, 56, 57, 58]) {
    assert.deepEqual([items[id].rarity, items[id].cat, items[id].dfn, items[id].weight],
      ['S', '名马', 12, 10]);
    assert.equal(items[id].effects.cavalryDamageMultiplier, 1.2);
    assert.equal(items[id].effects.mobility, id === 58 ? 4 : 3);
  }
  const effectPack = structuredClone(PACK);
  effectPack.equipment.edit[0].effects = {
    domesticExperience: true, experienceMultiplier: 2, troopDamageMultiplier: 1.2, cavalryDamageMultiplier: 1.2,
  };
  const { data: packedData, errors: packedErrors } = P.mergePack(BASE, effectPack, { regions: REGIONS });
  assert.deepEqual(packedErrors, []);
  assert.deepEqual(packedData.equipment[21].effects, effectPack.equipment.edit[0].effects);

  const g = G.newGame(0, 0, 29);
  const cao = g.officers.find((o) => D.officers[o.id].name === '曹操');
  const luBu = g.officers.find((o) => D.officers[o.id].name === '吕布');
  assert.equal(items[G.equipmentOfKind(cao, 'armor')].name, '孟德之书');
  assert.equal(G.equipmentOfKind(cao, 'weapon'), D.officers[cao.id].weapon);
  assert.equal(g.specialItemOwners[48], cao.id);
  assert.equal(items[G.equipmentOfKind(luBu, 'armor')].name, '赤兔');
  assert.equal(items[G.equipmentOfKind(luBu, 'weapon')].name, '方天画戟');

  const officer = g.officers.find((o) => o.status === G.SERVING && o.id !== cao.id);
  officer.level = 8; officer.exp = 0;
  G.setEquipmentSlots(officer, [67, null]);
  G.addExp(g, officer.id, 11);
  assert.equal(officer.exp, 22, '史记 doubles experience from the shared addExp path');

  G.setEquipmentSlots(officer, [53, null]);
  const city = g.cities[officer.loc];
  city.land = 0; city.gold = 1000;
  officer.exp = 0;
  assert.equal(G.develop(g, city.id, officer.id, 'land', 10).ok, true);
  assert.equal(officer.exp, 2, 'a successful domestic action grants two experience');
});

test('三国志地图测试 equips 张角 with the shared S-rank items in new games', () => {
  const previous = G.data();
  G.setData(TEST_DATA);
  try {
    const zhang = TEST_DATA.officers.find((o) => o.name === '张角');
    const yuanShu = TEST_DATA.officers.find((o) => o.name === '袁术');
    const zhuge = TEST_DATA.officers.find((o) => o.name === '诸葛亮');
    const nanna = TEST_DATA.officers.find((o) => o.name === '奈奈');
    const g = G.newGame(TEST_DATA.cities[0].faction, 1, 37), o = g.officers[zhang.id];
    assert.equal(TEST_DATA.pack.version, '1.10');
    assert.equal(json('mods/index.json').find((pack) => pack.id === 'three-kingdoms-test').version, TEST_DATA.pack.version);
    assert.equal(TEST_DATA.equipment[61].name, '太平要术');
    assert.equal(TEST_DATA.equipment[61].rarity, 'S');
    assert.equal(TEST_DATA.equipment[61].cat, '法器');
    assert.equal(TEST_DATA.equipment[61].effects.intelligence, 10);
    assert.equal(TEST_DATA.equipment[62].name, '青藤杖');
    assert.equal(TEST_DATA.equipment[62].rarity, 'S');
    assert.equal(TEST_DATA.equipment[62].cat, '剑');
    assert.equal(TEST_DATA.equipment[62].atk, 13);
    assert.equal(TEST_DATA.equipment[62].weight, 7);
    assert.equal(G.equipmentOfKind(o, 'weapon'), 62);
    assert.equal(G.equipmentOfKind(o, 'armor'), 61);
    assert.equal(G.equipmentOfKind(g.officers[yuanShu.id], 'armor'), 60, '袁术 starts with 玉玺 #60');
    assert.equal(g.specialItemOwners[61], zhang.id);
    assert.equal(g.specialItemOwners[62], zhang.id);
    assert.equal(G.intelligence(o), o.int + 10);
    assert.match(equipmentDescription(TEST_DATA.equipment[61]), /召雷/);
    assert.match(equipmentDescription(TEST_DATA.equipment[62]), /永久士气向上/);
    G.setEquipmentSlots(o, [62, null]);
    assert.equal(G.intelligence(o), o.int, 'removing 太平要术 restores the officer’s base intelligence');
    assert.equal(TEST_DATA.equipment[70].name, '八阵图');
    assert.deepEqual([TEST_DATA.equipment[70].rarity, TEST_DATA.equipment[70].kind, TEST_DATA.equipment[70].weight, TEST_DATA.equipment[70].unique],
      ['S', 'armor', 0, true]);
    assert.deepEqual(TEST_DATA.equipment[70].effects, { intelligence: 10, fieldStrategySuccessMultiplier: 1.5 });
    assert.equal(equipmentDescription(TEST_DATA.equipment[70]), '重量0 · 智力+10 · 战场计策成功率×1.5');
    assert.equal(TEST_DATA.equipment[71].name, '羽扇');
    assert.equal(TEST_DATA.equipment[71].rarity, 'S');
    assert.equal(TEST_DATA.equipment[71].exclusive, zhuge.id);
    assert.equal(TEST_DATA.equipment[71].unique, true);
    assert.deepEqual(TEST_DATA.equipment[71].effects, { war: 5, fieldStrategyCostReduction: 2 });
    assert.equal(equipmentDescription(TEST_DATA.equipment[71]), '重量1 · 武力+5 · 战场计策机动力消耗−2（最低1）');
    const zhugeState = g.officers[zhuge.id];
    assert.deepEqual(G.equipmentSlots(zhugeState), [71, 70]);
    assert.equal(G.intelligence(zhugeState), zhugeState.int + 10);
    assert.equal(G.warStat(zhugeState), zhugeState.war + 5);
    assert.equal(g.specialItemOwners[70], zhuge.id);
    assert.equal(g.specialItemOwners[71], zhuge.id);
    assert.equal(g.officers.filter((officer) => G.hasEquipment(officer, 70)).length, 1);
    assert.equal(g.officers.filter((officer) => G.hasEquipment(officer, 71)).length, 1);
    assert.equal(nanna.armor, 4);
    assert.equal(TEST_DATA.equipment[G.equipmentOfKind(g.officers[nanna.id], 'armor')].name, '鹤氅');
    assert.equal(G.equipBlock(g, 0, 71, { fromInventory: true }), '羽扇只能由诸葛亮装备');
    zhugeState.status = G.DEAD;
    assert.equal(G.equipBlock(g, 0, 71, { fromInventory: true }), null, 'the exclusive restriction ends when Zhuge Liang dies');
  } finally {
    G.setData(previous);
  }
});

test('三国志地图测试 adds 陈到 at officer and portrait ID 513', () => {
  const chen = TEST_DATA.officers[513];
  assert.equal(chen.name, '陈到');
  assert.equal(chen.art, 513);
  assert.deepEqual(
    [chen.hp, chen.war, chen.int, chen.virtue, chen.loyalty, chen.army, chen.weapon, chen.armor, chen.gender, chen.year, chen.appear],
    [86, 81, 63, 69, 81, '山', 20, 3, 'male', 192, 'search_city'],
  );
  assert.equal(chen.city, TEST_DATA.cities.find((city) => city.name === '下邳').id);
  const previous = G.data();
  G.setData(TEST_DATA);
  try {
    const game = G.newGame(TEST_DATA.cities[0].faction, 1, 53), officer = game.officers[513];
    assert.equal(TEST_DATA.equipment[G.equipmentOfKind(officer, 'weapon')].name, '双钩枪');
    assert.equal(TEST_DATA.equipment[G.equipmentOfKind(officer, 'armor')].name, '硬皮');
  } finally {
    G.setData(previous);
  }
});

test('a captured Sun Jian keeps the test-pack base cap despite a stale lower record cap', () => {
  const previous = G.data();
  G.setData(TEST_DATA);
  try {
    const id = TEST_DATA.officers.findIndex((o) => o.name === '孙坚'), g = G.newGame(TEST_DATA.cities[0].faction, 1, 7), o = g.officers[id];
    assert.equal(TEST_DATA.officers[id].hp, 98);
    o.hp = 30;
    o.maxHp = 74;
    assert.equal(hpText(o), '30/98');
    assert.equal(setOfficer(g, id, 'hp', 31), 31);
    assert.equal(hpText(o), '31/98', 'editing current HP does not replace the base cap');
  } finally {
    G.setData(previous);
  }
});

test('三国志地图测试 adds 凌华 at officer and portrait ID 514', () => {
  const ling = TEST_DATA.officers[514], chen = TEST_DATA.officers[513];
  assert.equal(ling.name, '凌华');
  assert.equal(ling.art, 514);
  assert.equal(chen.name, '陈到');
  assert.equal(chen.art, 513);
  assert.deepEqual(
    [ling.hp, ling.war, ling.int, ling.loyalty, ling.virtue, ling.army, ling.weapon, ling.armor, ling.gender, ling.year, ling.appear],
    [80, 82, 73, 79, 81, '山', 16, 3, 'female', 189, 'search_city'],
  );
  assert.equal(ling.city, TEST_DATA.cities.find((city) => city.name === '带方').id);
  const previous = G.data();
  G.setData(TEST_DATA);
  try {
    const game = G.newGame(TEST_DATA.cities[0].faction, 1, 53), officer = game.officers[514];
    assert.equal(TEST_DATA.equipment[G.equipmentOfKind(officer, 'weapon')].name, '矛');
    assert.equal(TEST_DATA.equipment[G.equipmentOfKind(officer, 'armor')].name, '硬皮');
  } finally {
    G.setData(previous);
  }
});

test('三国志地图测试 adds 奈奈 at officer and portrait ID 515 and keeps expansion IDs aligned', () => {
  const nana = TEST_DATA.officers[515], hidden = D.officers[515];
  assert.equal(nana.name, '奈奈');
  assert.equal(nana.art, 515);
  assert.deepEqual(
    [nana.hp, nana.war, nana.int, nana.virtue, nana.loyalty, nana.army, nana.weapon, nana.armor, nana.gender, nana.year, nana.appear],
    [88, 86, 53, 82, 78, '山', 13, 4, 'female', 189, 'search_city'],
  );
  assert.equal(nana.city, TEST_DATA.cities.find((city) => city.name === '带方').id);
  assert.equal(TEST_DATA.equipment[13].name, '凤嘴刀');
  assert.equal(TEST_DATA.equipment[28].name, '鹤氅');
  assert.equal(hidden.name, nana.name);
  assert.equal(hidden.art, nana.art);
  assert.equal(hidden.appear, 'hidden');
});

test('三国志地图测试 starts 张楚 with 遁甲天书 and does not sell it in 乌丸山', () => {
  const zhang = TEST_DATA.officers.find((o) => o.name === '张楚');
  const wuwanshan = TEST_DATA.cities.find((city) => city.name === '乌丸山');
  assert.equal(zhang.armor, 12);
  assert.ok(!wuwanshan.shop.includes(G.DEMON_DANCE_ID));
  const previous = G.data();
  G.setData(TEST_DATA);
  try {
    const game = G.newGame(TEST_DATA.cities[0].faction, 1, 53), officer = game.officers[zhang.id];
    assert.equal(TEST_DATA.equipment[G.equipmentOfKind(officer, 'armor')].name, '遁甲天书');
  } finally {
    G.setData(previous);
  }
});

test('三国志地图测试 1.5 saves migrate to both appended officers in 1.10', () => {
  const previous = G.data();
  G.setData(TEST_DATA);
  try {
    const old = G.newGame(TEST_DATA.cities[0].faction, 1, 53);
    old.officers.splice(-2);
    old.pack.version = '1.5';
    const migrated = G.upgrade(old);
    assert.ok(migrated);
    assert.equal(migrated.pack.version, '1.10');
    assert.equal(migrated.officers.length, TEST_DATA.officers.length);
    assert.equal(migrated.officers[514].id, 514);
    assert.equal(TEST_DATA.officers[migrated.officers[514].id].name, '凌华');
    assert.equal(migrated.officers[515].id, 515);
    assert.equal(TEST_DATA.officers[migrated.officers[515].id].name, '奈奈');
  } finally {
    G.setData(previous);
  }
});

test('太平要术召雷 hits the area, spares castle units and applies three half-damage ticks', () => {
  const previous = G.data();
  G.setData(TEST_DATA);
  try {
    const zhangId = TEST_DATA.officers.findIndex((o) => o.name === '张角');
    const g = G.newGame(TEST_DATA.cities[0].faction, 1, 41);
    const first = 0, second = 1, sheltered = 2;
    for (const id of [first, second, sheltered]) Object.assign(g.officers[id], { soldiers: 500, level: 1, int: 80 });
    const from = Number(Object.keys(TEST_DATA.deploy[0])[0]);
    let field = new Field(g, {
      city: 0, from, attacker: 0, defender: 1,
      att: { ids: [zhangId], gold: 9999, rice: 9999 },
      def: { ids: [first], gold: 9999, rice: 9999 },
    }, 'att');
    const caster = { id: zhangId, side: 'att', x: 3, y: 9, commander: true, gone: false, ap: 0 };
    const target = { id: first, side: 'def', x: 7, y: 9, commander: true, gone: false, ap: 0 };
    const other = { id: second, side: 'def', x: 8, y: 8, commander: false, gone: false, ap: 0 };
    const inCastle = { id: sheltered, side: 'def', x: 6, y: 8, commander: false, gone: false, ap: 0 };
    field.units = [caster, target, other, inCastle];
    field.map = Array.from({ length: 19 }, () => Array(32).fill(PLAIN));
    field.map[8][6] = CASTLE;
    field.pool = { att: 100, def: 100 };
    field.turn = 'att';
    field.r = () => 0;
    const center = { x: 7, y: 9, area: true };
    assert.equal(STRATS[20].cost, 10);
    assert.equal(field.legal(caster, 20, center), true);
    assert.equal(field.legal(caster, 20, { x: 9, y: 9, area: true }), false, 'the selected center must be within five cells');
    assert.ok(field.strategies(caster).some((strategy) => strategy.id === 20));
    assert.equal(field.odds(caster, 20, target), field.odds(caster, 0, target), '召雷 uses 火计 hit chance');
    const before = [g.officers[first].soldiers, g.officers[second].soldiers, g.officers[sheltered].soldiers];
    const expBefore = g.officers[zhangId].exp;
    const damage = Math.floor(G.intelligence(g.officers[zhangId]) * 9 / 10) + 30;
    const result = field.cast(caster, 20, center);
    assert.equal(result.ok, true);
    assert.deepEqual(result.hits.map(({ u }) => u.id), [first, second]);
    assert.equal(field.pool.att, 90, '召雷 consumes ten action points');
    assert.equal(g.officers[first].soldiers, before[0] - damage);
    assert.equal(g.officers[second].soldiers, before[1] - damage);
    assert.equal(g.officers[sheltered].soldiers, before[2], 'castle units are immune');
    assert.equal(g.officers[zhangId].exp - expBefore, damage + Math.floor(damage / 2), 'experience uses the accumulated hit loss');
    assert.equal(field.thunderEffects.length, 2);
    assert.match(result.lines.join(''), /之后3回合/);
    field = Field.restore(g, field.war, field.snapshot());
    assert.ok(field.thunderEffects.every((effect) => field.units.includes(effect.u)), 'suspended effects reconnect to their restored target units');
    for (let i = 0; i < 3; i++) {
      field.endTurn();
      const tick = field.endTurn();
      assert.deepEqual(tick.thunder.map(({ loss }) => loss), [Math.floor(damage / 2), Math.floor(damage / 2)]);
    }
    assert.equal(field.thunderEffects.length, 0);
    assert.equal(g.officers[first].soldiers, before[0] - damage - 3 * Math.floor(damage / 2));
    assert.equal(g.officers[zhangId].exp - expBefore, damage + Math.floor(damage / 2) + 6 * Math.floor(Math.floor(damage / 2) / 2));
    field.endTurn();
    assert.equal(field.endTurn().thunder, undefined, 'the delayed damage ends after three turns');
  } finally {
    G.setData(previous);
  }
});

test('希尔瓦娜斯女妖之嚎 uses fire odds, damages its 3×3 area and persists three half-damage ticks', () => {
  const previous = G.data();
  G.setData(TEST_DATA);
  try {
    const casterId = TEST_DATA.officers.findIndex((o) => o.name === '希尔瓦娜斯');
    assert.ok(casterId >= 0);
    const g = G.newGame(TEST_DATA.cities[0].faction, 1, 42);
    const [targetId, secondId, shelteredId] = [0, 1, 2];
    for (const id of [casterId, targetId, secondId, shelteredId]) Object.assign(g.officers[id], { soldiers: 500, level: 1, int: 80 });
    const from = Number(Object.keys(TEST_DATA.deploy[0])[0]);
    let field = new Field(g, {
      city: 0, from, attacker: 0, defender: 1,
      att: { ids: [casterId], gold: 9999, rice: 9999 },
      def: { ids: [targetId], gold: 9999, rice: 9999 },
    }, 'att');
    const caster = { id: casterId, side: 'att', x: 3, y: 9, commander: true, gone: false, ap: 0 };
    const target = { id: targetId, side: 'def', x: 7, y: 9, commander: true, gone: false, ap: 0 };
    const other = { id: secondId, side: 'def', x: 8, y: 8, commander: false, gone: false, ap: 0 };
    const inCastle = { id: shelteredId, side: 'def', x: 6, y: 8, commander: false, gone: false, ap: 0 };
    field.units = [caster, target, other, inCastle];
    field.map = Array.from({ length: 19 }, () => Array(32).fill(PLAIN));
    field.map[8][6] = CASTLE;
    field.pool = { att: 100, def: 100 };
    field.turn = 'att';
    field.r = () => 0;
    const center = { x: 7, y: 9, area: true };
    assert.equal(STRATS[21].name, '女妖之嚎');
    assert.equal(STRATS[21].cost, 10);
    assert.ok(displayedStrategies(casterId, g.officers[casterId]).some((skill) => skill.id === 21));
    assert.ok(!displayedStrategies(targetId, g.officers[targetId]).some((skill) => skill.id === 21));
    assert.equal(field.legal(caster, 21, center), true);
    assert.equal(field.legal(caster, 21, { x: 8, y: 9, area: true }), true, 'the center may be five cells away');
    assert.equal(field.legal(caster, 21, { x: 9, y: 9, area: true }), false, 'the center may not be six cells away');
    assert.equal(field.odds(caster, 21, target), field.odds(caster, 0, target), '女妖之嚎 uses 火计 hit chance');
    const before = [g.officers[targetId].soldiers, g.officers[secondId].soldiers, g.officers[shelteredId].soldiers];
    const expBefore = g.officers[casterId].exp;
    const damage = Math.floor(G.intelligence(g.officers[casterId]) * 9 / 10) + 30;
    const result = field.cast(caster, 21, center);
    assert.equal(result.ok, true);
    assert.deepEqual(result.hits.map(({ u }) => u.id), [targetId, secondId]);
    assert.equal(field.pool.att, 90);
    assert.equal(g.officers[targetId].soldiers, before[0] - damage);
    assert.equal(g.officers[secondId].soldiers, before[1] - damage);
    assert.equal(g.officers[shelteredId].soldiers, before[2], 'castle units are immune');
    assert.equal(g.officers[casterId].exp - expBefore, damage + Math.floor(damage / 2));
    assert.equal(field.bansheeEffects.length, 2);
    assert.match(result.lines.join(''), /之后3回合/);
    field = Field.restore(g, field.war, field.snapshot());
    assert.ok(field.bansheeEffects.every((effect) => field.units.includes(effect.u)), 'suspended effects reconnect to their target units');
    for (let i = 0; i < 3; i++) {
      field.endTurn();
      const tick = field.endTurn();
      assert.deepEqual(tick.banshee.map(({ loss }) => loss), [Math.floor(damage / 2), Math.floor(damage / 2)]);
    }
    assert.equal(field.bansheeEffects.length, 0);
    assert.equal(g.officers[targetId].soldiers, before[0] - damage - 3 * Math.floor(damage / 2));
    assert.equal(g.officers[casterId].exp - expBefore, damage + Math.floor(damage / 2) + 6 * Math.floor(Math.floor(damage / 2) / 2));
  } finally {
    G.setData(previous);
  }
});

test('泰兰德光之箭 can hit castle units and 月之弓 restores soldiers after a strategy defeat', () => {
  const previous = G.data();
  G.setData(TEST_DATA);
  G.setHiddenFactionUnlocked(true);
  try {
    const casterId = TEST_DATA.officers.findIndex((o) => o.name === '泰兰德');
    const cityId = TEST_DATA.cities.findIndex((city) => city.name === '银月城');
    assert.ok(casterId >= 0 && cityId >= 0);
    const g = G.newGame(TEST_DATA.cities[0].faction, 1, 42);
    const targetId = 0;
    Object.assign(g.officers[casterId], { soldiers: 1000 });
    Object.assign(g.officers[targetId], { soldiers: 80, level: 1 });
    assert.deepEqual(G.equipmentSlots(g.officers[casterId]), [38, 73]);
    assert.equal(G.warStat(g.officers[casterId]), 85, 'base war remains 75 and 月之弓 adds 10');
    const from = Number(Object.keys(TEST_DATA.deploy[cityId])[0]);
    const field = new Field(g, {
      city: cityId, from, attacker: 0, defender: 1,
      att: { ids: [casterId], gold: 9999, rice: 9999 },
      def: { ids: [targetId], gold: 9999, rice: 9999 },
    }, 'att');
    const caster = { id: casterId, side: 'att', x: 3, y: 9, commander: true, gone: false, ap: 0 };
    const target = { id: targetId, side: 'def', x: 7, y: 9, commander: true, gone: false, ap: 0 };
    field.units = [caster, target];
    field.map = Array.from({ length: 19 }, () => Array(32).fill(PLAIN));
    field.map[9][7] = CASTLE;
    field.pool = { att: 100, def: 100 };
    field.turn = 'att';
    field.r = () => 0;
    const center = { x: 7, y: 9, area: true };
    assert.equal(STRATS[22].name, '光之箭');
    assert.equal(STRATS[22].cost, 10);
    assert.ok(displayedStrategies(casterId, g.officers[casterId]).some((skill) => skill.id === 22));
    assert.ok(!displayedStrategies(targetId, g.officers[targetId]).some((skill) => skill.id === 22));
    assert.equal(field.legal(caster, 22, center), true, 'the 3×3 target may include castle units');
    assert.equal(field.legal(caster, 22, { x: 8, y: 9, area: true }), true, 'the center may be five cells away');
    assert.equal(field.canCast(caster, 22, center), true);
    assert.equal(field.legal(caster, 22, { x: 9, y: 9, area: true }), false, 'the target center cannot be six cells away');
    assert.equal(field.odds(caster, 22, target), field.odds(caster, 0, target), '光之箭 uses 火计 hit chance');
    const result = field.cast(caster, 22, center);
    assert.equal(result.ok, true);
    assert.deepEqual(result.hits.map(({ u }) => u.id), [targetId]);
    assert.equal(g.officers[targetId].soldiers, 0);
    assert.equal(g.officers[casterId].soldiers, 1200, 'a defeat restores 10% of the 2000-soldier cap');
    assert.match(result.lines.join(''), /月神的恩赐恢复兵力 200/);
    assert.equal(field.pool.att, 90);
    assert.equal(field.thunderEffects.length, 0);
    assert.equal(field.bansheeEffects.length, 0);
  } finally {
    G.setHiddenFactionUnlocked(false);
    G.setData(previous);
  }
});

test('光之箭 points to the supplied st-arrowrain video', () => {
  const index = json('assets/ai/vignettes/index.json');
  assert.equal(index['st-arrowrain'].story.video, 'v2/st-arrowrain/story.mp4');
});

test('召雷 uses the supplied st-thunder MP4 in the registered vignette scene', () => {
  const index = json('assets/ai/vignettes/index.json');
  assert.equal(index['st-thunder'].story.video, 'v2/st-thunder/story.mp4');
  assert.ok(fs.existsSync(`${MVP}assets/ai/vignettes/v2/st-thunder/story.mp4`));
});

test('女妖之嚎 uses Sylvanas’s supplied vignette video', () => {
  const index = json('assets/ai/vignettes/index.json');
  assert.equal(index['st-Banshee'].story.video, 'v2/st-Banshee/story.mp4');
  assert.ok(fs.existsSync(`${MVP}assets/ai/vignettes/v2/st-Banshee/story.mp4`));
});

test('equipment stats and IDs stay aligned across base and both data packs', () => {
  const expected = new Map([
    [37, '火矢'], [38, '长弓'], [39, '枣红马槊'], [40, '金背刀'], [41, '骏马'], [42, '汗血宝马'],
    [43, '流光铠'], [44, '流星锤'], [45, '狼牙棒'], [46, '养由基弓'], [48, '孟德之书'],
    [49, '伤寒杂病论'], [50, '青囊书'],
    [51, '荀子'], [52, '孟子'], [53, '道德经'], [54, '春秋'], [55, '绝影'], [56, '爪黄飞电'], [57, '的卢'], [58, '赤兔'],
    [59, '方天画戟'], [60, '玉玺'], [61, '太平要术'], [62, '青藤杖'], [63, '斩马刀'], [64, '精钢剑'], [65, '破甲枪'], [66, '锁子甲'],
    [67, '史记'], [68, '大学'], [69, '诗经'],
  ]);
  const checkCatalog = (data) => {
    for (const [id, name] of expected) assert.equal(data.equipment[id]?.name, name, `equipment #${id}`);
    for (const id of [5, 6, 7, 14, 15, 22, 23, ...Array.from({ length: 37 }, (_, i) => i + 30)]) {
      assert.equal(data.equipment[id]?.special, true, `equipment #${id} is not sellable`);
    }
    for (const id of [63, 64, 65, 66]) {
      const item = data.equipment[id];
      assert.equal(item.rarity, 'B');
      assert.equal(item.searchable, true);
      assert.notEqual(item.unique, true, `${item.name} can be found more than once`);
    }
  };
  checkCatalog(D);
  checkCatalog(TEST_DATA);
  assert.equal(TEST_DATA.equipment[73]?.name, '月之弓');
  assert.equal(TEST_DATA.equipment[73]?.cat, '法器');
  assert.equal(TEST_DATA.equipment[73]?.effects?.war, 10);
  assert.equal(TEST_DATA.equipment[73]?.effects?.strategyDefeatHeal, true);
  const previous = G.data(), base = structuredClone(BASE);
  G.setData(base);
  try { checkCatalog(base); } finally { G.setData(previous); }
  assert.deepEqual(
    [[6, 17, 7], [5, 17, 6], [22, 19, 6], [31, 13, 7], [46, 16, 7], [43, 12, 7], [44, 15, 7], [45, 15, 9], [39, 18, 9], [40, 16, 8]]
      .map(([id]) => [D.equipment[id].atk || D.equipment[id].dfn, D.equipment[id].weight]),
    [[17, 7], [17, 6], [19, 6], [13, 7], [16, 7], [12, 7], [15, 7], [15, 9], [18, 9], [16, 8]],
  );
  assert.equal(D.equipment[31].cat, '防具');
  assert.equal(D.equipment[43].cat, '防具');
  for (const id of [37, 38, 39, 40]) {
    assert.equal(D.equipment[id].rarity, 'A');
    assert.equal(D.equipment[id].price, 0);
    assert.equal(D.equipment[id].special, true);
  }
});

test('大戟 remains a regular shop weapon in both packs', () => {
  for (const data of [D, TEST_DATA]) {
    const halberd = data.equipment[21];
    assert.equal(halberd.name, '大戟');
    assert.equal(halberd.price, 300);
    assert.equal(halberd.special, false);
    assert.equal(halberd.unique, false);
    assert.equal(halberd.searchable, false);
    assert.ok(data.cities.some((city) => city.shop.includes(21)), 'it remains in ordinary city shops');
  }
});

test('records from when 大戟 was special still load after its reclassification', () => {
  const previous = G.data();
  for (const data of [D, TEST_DATA]) {
    G.setData(data);
    const g = G.newGame(0, 1, 23), city = g.cities.find((entry) => entry.faction === g.player);
    city.gold = 100;
    g.specialItemOwners[21] = g.factions[g.player].ruler;
    g.searchableAfterLoss[21] = true;
    g.factions[g.player].specialInventory[21] = 2;
    g.treasureShopBought[g.player] = { 21: true };
    g.treasureShopUniqueBought[21] = true;

    const loaded = G.upgrade(JSON.parse(JSON.stringify(g)));
    assert.ok(loaded, `${data.pack.id} legacy record should load`);
    assert.equal(loaded.cities[city.id].gold, 400, 'old special stock converts to its resale value');
    assert.equal(loaded.factions[g.player].specialInventory[21], undefined);
    assert.equal(loaded.treasureShopBought[g.player][21], undefined);
    assert.equal(loaded.treasureShopUniqueBought[21], undefined);
    assert.equal(loaded.searchableAfterLoss[21], undefined);
    assert.equal(loaded.specialItemOwners[21], undefined);
  }
  G.setData(previous);
});

test('malformed records missing faction or city arrays fail validation without throwing during equipment migration', () => {
  const previous = G.data();
  G.setData(TEST_DATA);
  try {
    const game = G.newGame(0, 1, 23);
    for (const key of ['factions', 'cities']) {
      const malformed = JSON.parse(JSON.stringify(game));
      delete malformed[key];
      let upgraded;
      assert.doesNotThrow(() => { upgraded = G.upgrade(malformed); });
      assert.equal(upgraded, null);
    }
  } finally {
    G.setData(previous);
  }
});

test('武将341 displays its exclusive 凌波踢 skill', () => {
  const o = { id: 341, int: 10, level: 1, gear: [] };
  assert.ok(displayedStrategies(341, o).some((skill) => skill.id === 17 && skill.name === '凌波踢'));
  assert.ok(!displayedStrategies(340, { ...o, id: 340 }).some((skill) => skill.id === 17));
});

test('new-game 吕布 starts with 方天画戟 and 赤兔, not his previous equipment', () => {
  const g = G.newGame(D.cities[0].faction, 1, 7), id = D.officers.find((o) => o.name === '吕布').id, o = g.officers[id];
  const halberd = D.equipment.find((e) => e.name === '方天画戟' && e.exclusive === '吕布'), redHare = D.equipment.find((e) => e.name === '赤兔');
  assert.equal(halberd.rarity, 'S');
  assert.equal(D.equipment[G.equipmentOfKind(o, 'weapon')].id, halberd.id);
  assert.equal(D.equipment[G.equipmentOfKind(o, 'armor')].id, redHare.id);
  assert.equal(g.specialItemOwners[halberd.id], id);
  assert.equal(g.specialItemOwners[redHare.id], id);
});

test('new-game special ruler equipment starts on Cao, Dong, Ma and Liu', () => {
  const g = G.newGame(D.cities[0].faction, 1, 7);
  for (const [name, kind, eqName] of [
    ['曹操', 'weapon', '倚天剑'],
    ['董卓', 'weapon', '七星宝剑'],
    ['马腾', 'weapon', '青釭剑'],
    ['刘备', 'armor', '龙鳞之铠'],
  ]) {
    const id = D.officers.find((o) => o.name === name).id;
    const eq = D.equipment.find((e) => e.name === eqName);
    assert.equal(D.equipment[G.equipmentOfKind(g.officers[id], kind)].id, eq.id);
  }
});

test('new-game Sun Ce starts with 金背刀 while 七星宝剑 stays with Dong Zhuo', () => {
  const g = G.newGame(D.cities[0].faction, 1, 7);
  const sunCe = D.officers.find((o) => o.name === '孙策').id;
  const dongZhuo = D.officers.find((o) => o.name === '董卓').id;
  const goldenBackBlade = D.equipment.find((e) => e.name === '金背刀').id;
  const sevenStarSword = D.equipment.find((e) => e.name === '七星宝剑').id;
  assert.equal(G.equipmentOfKind(g.officers[sunCe], 'weapon'), goldenBackBlade);
  assert.equal(G.equipmentOfKind(g.officers[dongZhuo], 'weapon'), sevenStarSword);
  assert.deepEqual(g.officers.flatMap((o, id) => G.equipmentOfKind(o, 'weapon') === sevenStarSword ? [id] : []), [dongZhuo]);
});

test('the new domestic books double development, disaster prevention and charity gains', () => {
  const multiplier = D.equipment.find((e) => e.name === '荀子').id;
  const setup = (withBook) => {
    const g = G.newGame(D.cities[0].faction, 1, 23), c = g.cities[0], id = c.officers[0], o = g.officers[id];
    if (withBook) G.setEquipmentSlots(o, [G.equipmentOfKind(o, 'weapon'), multiplier]);
    c.gold = 9999; c.rice = 9999; c.land = 100; c.disaster = 0; c.gov = 0;
    return { g, c, id };
  };
  const compareGain = (run) => {
    const plain = run(setup(false)), doubled = run(setup(true));
    assert.equal(doubled, plain * 2);
  };
  compareGain(({ g, c, id }) => G.develop(g, c.id, id, 'land', 20).gain);
  compareGain(({ g, c, id }) => G.prevent(g, c.id, id, 20).gain);
  compareGain(({ g, c }) => G.charity(g, c.id, 500, 500).gain);
});

test('道德经 and 春秋 each grant 2 experience after a successful domestic command', () => {
  const books = ['道德经', '春秋'].map((name) => D.equipment.find((e) => e.name === name).id);
  for (const book of books) {
    const g = G.newGame(D.cities[0].faction, 1, 23), c = g.cities[0], id = c.officers[0], o = g.officers[id];
    G.setEquipmentSlots(o, [G.equipmentOfKind(o, 'weapon'), book]);
    c.gold = 9999; c.land = 100;
    const before = o.exp;
    assert.equal(G.develop(g, c.id, id, 'land', 20).ok, true);
    assert.equal(o.exp - before, 2);
  }
});

test('city intelligence and virtue scale domestic commands and cap at 1.5', () => {
  const setup = (boost) => {
    const g = G.newGame(D.cities[0].faction, 1, 67), c = g.cities[g.factions[g.player].city];
    const [executor, aide] = c.officers;
    assert.notEqual(aide, undefined);
    c.officers = [executor, ...(boost ? [aide] : [])];
    for (const id of [executor, aide]) {
      G.setEquipmentSlots(g.officers[id], []);
      Object.assign(g.officers[id], { int: id === executor ? 60 : 100, virtue: id === executor ? 60 : 100 });
    }
    c.gold = c.rice = 9999; c.land = c.industry = c.pop = c.gov = c.disaster = 0;
    g.factions[c.faction].ruler = executor;
    return { g, c, executor, aide };
  };
  const actions = [
    ({ g, c, executor }) => G.develop(g, c.id, executor, 'land', 100).gain,
    ({ g, c, executor }) => G.prevent(g, c.id, executor, 100).gain,
    ({ g, c }) => G.charity(g, c.id, 1000, 1000).gain,
  ];
  for (const action of actions) {
    assert.ok(action(setup(true)) > action(setup(false)));
  }

  const { g, c, executor, aide } = setup(false);
  assert.equal(G.cityDomesticMultiplier(g, c.id), 1.12);
  c.officers.push(aide);
  assert.equal(G.cityDomesticMultiplier(g, c.id), 1.32);
  const other = g.officers.find((officer) => officer.id !== executor && officer.id !== aide);
  G.setEquipmentSlots(other, []);
  Object.assign(other, { int: 100, virtue: 100 });
  c.officers.push(other.id);
  assert.equal(G.cityDomesticMultiplier(g, c.id), 1.5);
  c.officers = [];
  assert.equal(G.cityDomesticMultiplier(g, c.id), 1);
});

test('equipment intelligence and virtue bonuses contribute to city domestic results', () => {
  const book = D.equipment.find((item) => item.name === '大学');
  const setup = (equipped) => {
    const g = G.newGame(D.cities[0].faction, 1, 73), c = g.cities[g.factions[g.player].city], id = c.officers[0], o = g.officers[id];
    c.officers = [id];
    Object.assign(o, { int: 60, virtue: 60 });
    G.setEquipmentSlots(o, equipped ? [null, book.id] : []);
    Object.assign(c, { gold: 9999, rice: 9999, land: 100, industry: 100, pop: 0, disaster: 0, gov: 0 });
    return { g, c, id };
  };
  const base = setup(false), equipped = setup(true);
  assert.equal(G.cityDomesticMultiplier(base.g, base.c.id), 1.12);
  assert.equal(G.cityDomesticMultiplier(equipped.g, equipped.c.id), 1.127);
  const actions = [
    ({ g, c, id }) => G.develop(g, c.id, id, 'land', 100).gain,
  ];
  for (const action of actions) assert.ok(action(setup(true)) > action(setup(false)));
});

test('martial training cap uses raw war despite equipment bonuses', () => {
  const school = D.cities.find((city) => city.facilities.school);
  const g = G.newGame(school.faction, 1, 79), c = g.cities[school.id], id = c.officers[0], o = g.officers[id];
  o.war = 75;
  G.setEquipmentSlots(o, [G.NUCLEAR_MANUAL_ID, null]);
  c.gold = 9999;
  assert.ok(G.warStat(o) >= 80);
  assert.equal(G.gongfu(g, c.id, id).ok, true);
});

test('equipping intelligence and virtue books changes the effective officer stats immediately', () => {
  const g = G.newGame(D.cities[0].faction, 1, 71), o = g.officers[0], weapon = G.equipmentOfKind(o, 'weapon');
  const int = D.equipment.find((e) => e.name === '孟德之书'), virtue = D.equipment.find((e) => e.name === '道德经');
  const baseInt = G.intelligence(o), baseVirtue = G.effectiveVirtue(o);
  G.setEquipmentSlots(o, [weapon, int.id]);
  assert.equal(G.intelligence(o), baseInt + 10);
  for (const name of ['荀子', '孟子']) {
    const book = D.equipment.find((item) => item.name === name);
    G.setEquipmentSlots(o, [weapon, book.id]);
    assert.equal(G.intelligence(o), baseInt + 10, `${name} adds 10 intelligence`);
    assert.equal(book.effects.domesticMultiplier, 2, `${name} keeps its domestic bonus`);
  }
  G.setEquipmentSlots(o, [weapon, virtue.id]);
  assert.equal(G.effectiveVirtue(o), baseVirtue + 10);
});

test('道德经 bonus affects ruler-led rewards', () => {
  const rewardGain = (withBook) => {
    const g = G.newGame(D.cities[0].faction, 1, 83), c = g.cities[0], ruler = g.factions[c.faction].ruler;
    const target = c.officers.find((id) => id !== ruler);
    if (withBook) G.setEquipmentSlots(g.officers[ruler], [G.equipmentOfKind(g.officers[ruler], 'weapon'), D.equipment.find((e) => e.name === '道德经').id]);
    c.treasure = 1; g.officers[target].loyalty = 0;
    return G.reward(g, c.id, target, 0, true).gain;
  };
  assert.ok(rewardGain(true) > rewardGain(false));
});

test('青囊书 restores its equipped officer at the next month boundary', async () => {
  const g = G.newGame(D.cities[0].faction, 1, 9), item = D.equipment.find((e) => e.name === '青囊书').id;
  const holder = g.cities[0].officers[0], untouched = g.officers.find((o) => o.id !== holder && o.status === G.SERVING).id;
  assert.equal(G.exchangeEquipment(g, holder, 1, item).ok, true);
  G.setEquipmentSlots(g.officers[untouched], [G.equipmentOfKind(g.officers[untouched], 'weapon'), null]);
  g.officers[holder].hp = 1;
  g.officers[untouched].hp = 1;
  g.turnIdx = D.rules.turn_orders[g.order].length - 1;
  g.monthDone = true;
  await G.run(g, {
    event: async () => {},
    aiTurn: async () => {},
    playerTurn: async () => { g.over = { type: 'test' }; },
  });
  assert.equal(g.month, 1);
  assert.equal(g.officers[holder].hp, G.maxHp(g.officers[holder]));
  assert.equal(g.officers[untouched].hp, 1);
  g.over = null; g.current = null; g.books = 0; g.turnIdx = D.rules.turn_orders[g.order].length - 1; g.monthDone = true;
  g.officers[holder].hp = 1;
  await G.run(g, {
    event: async () => {},
    aiTurn: async () => {},
    playerTurn: async () => { g.over = { type: 'test' }; },
  });
  assert.equal(g.month, 2);
  assert.equal(g.officers[holder].hp, 1, 'the next-month restoration is one-time while the book stays equipped');
});

test('the four books apply their bonuses when bought by their named owner', () => {
  const cases = [
    { city: 30, item: 32, owner: 247, check: (g, o) => { assert.equal(G.intelligence(o), o.int + 10); assert.equal(stratCount(o.id, o), 16); } },
    { city: 34, item: 33, owner: 93, check: (g, o, hp, item) => assert.equal(G.hasEquipment(o, item), true) },
    { city: 36, item: 34, owner: 2, check: (g, o, hp) => { assert.equal(G.intelligence(o), 255); assert.equal(G.maxHp(o), hp + 10); assert.equal(o.hp, D.officers[o.id].hp + 10); } },
    { city: 35, item: 35, owner: 0, check: (g, o) => { assert.equal(G.intelligence(o), 255); assert.equal(G.warStat(o), o.war + 10); } },
  ];
  for (const { city, item, owner, check } of cases) {
    const g = G.newGame(D.cities[city].faction, 1, 7), o = g.officers[owner], hp = G.maxHp(o);
    station(g, city, owner);
    g.cities[city].gold = 9999;
    assert.equal(G.buyEquip(g, city, owner, item).ok, true, D.equipment[item].name);
    assert.equal(G.equipmentOfKind(o, 'armor'), item);
    check(g, o, hp, item);
    assert.equal(G.equipBlock(g, owner, item), '已售出');
  }
});

test('金装金瓶梅 only raises current HP when its wearer was already full', () => {
  const run = (full) => {
    const g = G.newGame(D.cities[34].faction, 1, 71), id = 2, o = g.officers[id], slots = G.equipmentSlots(o);
    const armorSlot = slots.findIndex((eq) => eq != null && D.equipment[eq].kind !== 'weapon');
    const slot = armorSlot >= 0 ? armorSlot : slots.findIndex((eq) => eq == null);
    assert.notEqual(slot, -1);
    const baseCap = G.maxHp(o), oldItem = slots[slot];
    o.hp = full ? baseCap : baseCap - 20;

    assert.equal(G.exchangeEquipment(g, id, slot, G.GOLDEN_PLUM_ID).ok, true);
    assert.equal(G.maxHp(o), baseCap + 10);
    assert.equal(o.hp, full ? baseCap + 10 : baseCap - 20);
    assert.equal(G.exchangeEquipment(g, id, slot, oldItem).ok, true);
    assert.equal(o.hp, full ? baseCap : baseCap - 20);
  };
  run(true);
  run(false);
});

test('record-edited books apply holder-based effects and restore the holder base stats when removed', () => {
  const id = 0;
  for (const item of [G.SECRET_BOOK_ID, G.FIRE_GOD_BOOK_ID, G.GOLDEN_PLUM_ID, G.NUCLEAR_MANUAL_ID, G.DEMON_DANCE_ID]) {
    const g = G.newGame(D.cities[34].faction, 1, 71), o = g.officers[id], slots = G.equipmentSlots(o);
    const baseInt = o.int, baseWar = G.warStat(o), baseHp = o.hp, baseHpCap = G.maxHp(o);
    const armorSlot = slots.findIndex((eq) => eq != null && D.equipment[eq].kind !== 'weapon');
    const slot = armorSlot >= 0 ? armorSlot : slots.findIndex((eq) => eq == null);
    assert.equal(G.exchangeEquipment(g, id, slot, item).ok, true);
    assert.equal(G.equipmentOfKind(o, 'armor'), item);
    if (item === G.SECRET_BOOK_ID || item === G.DEMON_DANCE_ID) assert.equal(G.intelligence(o), baseInt + 10);
    if (item === G.SECRET_BOOK_ID) assert.equal(stratCount(id, o), 16);
    if (item === G.GOLDEN_PLUM_ID) {
      assert.equal(G.intelligence(o), 255);
      assert.equal(G.maxHp(o), baseHpCap + 10);
      assert.equal(o.hp, baseHp + 10);
    }
    if (item === G.NUCLEAR_MANUAL_ID) {
      assert.equal(G.intelligence(o), 255);
      assert.equal(G.warStat(o), baseWar + 10);
    }
    assert.equal(G.exchangeEquipment(g, id, slot, slots[slot]).ok, true);
    assert.equal(G.intelligence(o), baseInt);
    assert.equal(G.warStat(o), baseWar);
    assert.equal(G.maxHp(o), baseHpCap);
    assert.equal(o.hp, baseHp);
  }
});

test('save upgrades resolve duplicate armor slots after books became armor equipment', () => {
  const g = G.newGame(D.cities[0].faction, 1, 7), officer = g.officers[0];
  const armor = D.equipment.find((item) => item?.kind === 'armor' && !item.special && item.price > 0);
  assert.ok(armor);
  const cityId = 0;
  station(g, cityId, officer.id);
  const gold = g.cities[cityId].gold;
  officer.gear = [G.SECRET_BOOK_ID, armor.id];
  officer.weapon = G.SECRET_BOOK_ID;
  officer.armor = armor.id;

  const upgraded = G.upgrade(g);
  assert.ok(upgraded);
  assert.equal(G.equipmentOfKind(upgraded.officers[0], 'armor'), G.SECRET_BOOK_ID);
  assert.equal(upgraded.specialItemOwners[G.SECRET_BOOK_ID], officer.id);
  assert.equal(upgraded.cities[cityId].gold, gold + Math.floor(armor.price * 0.6));
});

test('exclusive equipment in faction inventory unlocks for others after its named officer dies', () => {
  const g = G.newGame(0, 1, 7), item = D.equipment.find((e) => e.name === '方天画戟');
  const owner = D.officers.findIndex((o) => o.name === '吕布'), other = 0, faction = g.player;
  assert.ok(item && owner >= 0);
  const oldExclusive = item.exclusive;
  item.exclusive = owner;
  try {
    assert.equal(G.addSpecialInventory(g, faction, item.id), true);
    const result = G.exchangeEquipment(g, other, 0, item.id, { faction, fromInventory: true });
    assert.deepEqual(result, { ok: false, msg: '方天画戟只能由吕布装备' });
    assert.equal(G.specialInventoryCount(g, faction, item.id), 1);
    g.officers[owner].status = G.DEAD;
    assert.equal(G.equipBlock(g, other, item.id, { fromInventory: true }), null, 'exclusive equipment is unrestricted once its named officer dies');
    assert.equal(G.exchangeEquipment(g, other, 0, item.id, { faction, fromInventory: true }).ok, true);
    assert.ok(G.equipmentSlots(g.officers[other]).includes(item.id));
  } finally {
    if (oldExclusive == null) delete item.exclusive;
    else item.exclusive = oldExclusive;
  }
});

test('owner-bound shop and special equipment unlock after the owner dies', () => {
  const fireBookGame = G.newGame(D.cities[G.FIRE_GOD_BOOK_CITY].faction, 1, 7);
  const fireBookOwner = G.FIRE_GOD_BOOK_OWNER;
  const fireBookBuyer = fireBookGame.factions[fireBookGame.player].ruler;
  assert.notEqual(fireBookBuyer, fireBookOwner);
  fireBookGame.officers[fireBookOwner].status = G.DEAD;
  station(fireBookGame, G.FIRE_GOD_BOOK_CITY, fireBookBuyer);
  fireBookGame.cities[G.FIRE_GOD_BOOK_CITY].gold = 9999;
  assert.equal(G.buyEquip(fireBookGame, G.FIRE_GOD_BOOK_CITY, fireBookBuyer, G.FIRE_GOD_BOOK_ID).ok, true);
  assert.ok(G.equipmentSlots(fireBookGame.officers[fireBookBuyer]).includes(G.FIRE_GOD_BOOK_ID));

  const specialGame = G.newGame(0, 1, 7), item = D.equipment[15], owner = 38;
  const buyer = specialGame.officers.findIndex((officer) =>
    officer.status === G.SERVING && officer.id !== owner && G.factionOf(specialGame, officer.id) === specialGame.player);
  assert.ok(item && buyer >= 0);
  specialGame.officers[owner].status = G.DEAD;
  assert.equal(G.addSpecialInventory(specialGame, specialGame.player, item.id), true);
  const kind = item.kind === 'weapon' ? 'weapon' : 'armor';
  const slots = G.equipmentSlots(specialGame.officers[buyer]);
  const slot = slots.findIndex((id) => id != null && (D.equipment[id].kind === 'weapon' ? 'weapon' : 'armor') === kind);
  assert.notEqual(slot, -1);
  assert.equal(G.exchangeEquipment(specialGame, buyer, slot, item.id, {
    faction: specialGame.player, fromInventory: true,
  }).ok, true);
});

test('editor-created equipment stays visible in inventory when another officer wears the same item', () => {
  const faction = 2, g = G.newGame(faction, 1, 7), item = D.equipment.find((e) => e.name === '龙鳞之铠');
  const caoCao = D.officers.findIndex((o) => o.name === '曹操');
  const other = g.officers.findIndex((o, id) => id !== caoCao && o.status === G.SERVING && G.factionOf(g, id) === faction);
  assert.ok(item && caoCao >= 0 && other >= 0);

  assert.equal(setEditorEquipment(g, other, item.id), item.id);
  assert.equal(setEditorEquipment(g, caoCao, item.id), item.id);
  const slot = G.equipmentSlots(g.officers[caoCao]).findIndex((eq) => eq === item.id);
  const removed = G.exchangeEquipment(g, caoCao, slot, null);

  assert.equal(removed.ok, true);
  assert.equal(G.equipmentSlots(g.officers[other]).includes(item.id), true);
  assert.deepEqual(G.specialInventoryItems(g, faction), [[item.id, 1]]);
});

test('removing protected or ruler-drop equipment stores it in the faction inventory', () => {
  for (const id of [5, 6, 7, 14, 15, 22, 23, 30, 31, 37, 43, 59, 63, 66]) {
    const g = G.newGame(0, 1, 7), officerId = g.factions[g.player].ruler, officer = g.officers[officerId];
    const slot = D.equipment[id].kind === 'weapon' ? 0 : 1, gear = [null, null], cityId = G.officerCity(g, officerId).id;
    gear[slot] = id; G.setEquipmentSlots(officer, gear);
    const gold = g.cities[cityId].gold;
    const result = G.exchangeEquipment(g, officerId, slot, null, { faction: g.player, cityId });
    assert.ok(result.ok, `equipment #${id}: ${result.msg}`);
    assert.equal(G.specialInventoryCount(g, g.player, id), 1, `equipment #${id} enters the faction inventory`);
    assert.equal(g.cities[cityId].gold, gold, `equipment #${id} is not sold`);
    assert.match(result.msg, /存入特殊装备库/);
  }
});

test('player special equipment can be bought but is not auto-equipped; AI auto-equip remains enabled', () => {
  const item = D.equipment.find((entry) => entry?.name === '斩马刀');
  assert.ok(item?.special);

  const playerGame = G.newGame(0, 1, 17), playerCity = G.citiesOf(playerGame, playerGame.player)[0];
  const playerOfficer = playerGame.officers[playerCity.officers[0]];
  playerCity.gold = 9999;
  G.setEquipmentSlots(playerOfficer, [null, null]);
  assert.equal(G.buyTreasureShopItem(playerGame, playerCity.id, item.id).ok, true);
  const inventory = G.specialInventoryCount(playerGame, playerGame.player, item.id);
  assert.equal(G.autoEquipSearchResult(playerGame, playerCity.id, item.id), null);
  assert.deepEqual(G.equipmentSlots(playerOfficer), [null, null]);
  assert.equal(G.specialInventoryCount(playerGame, playerGame.player, item.id), inventory);

  const aiGame = G.newGame(0, 1, 19);
  const aiCity = aiGame.cities.find((city) => city.faction !== aiGame.player && city.faction !== G.NONE && city.officers.length);
  assert.ok(aiCity);
  const aiOfficerId = aiCity.officers.find((id) =>
    D.equipment[D.officers[id]?.weapon]?.cat === item.cat);
  const aiOfficer = aiOfficerId == null ? null : aiGame.officers[aiOfficerId];
  assert.ok(aiOfficer, 'AI city has an officer starting with the searched weapon category');
  G.setEquipmentSlots(aiOfficer, [null, null]);
  assert.equal(G.addSpecialInventory(aiGame, aiCity.faction, item.id), true);
  assert.equal(G.autoEquipSearchResult(aiGame, aiCity.id, item.id)?.ok, true);
  assert.ok(G.equipmentSlots(aiOfficer).includes(item.id));
  assert.equal(G.specialInventoryCount(aiGame, aiCity.faction, item.id), 0);
});

test('AI search auto-equip keeps weapons within the officer initial weapon category', () => {
  const sword = D.equipment.find((entry) => entry?.name === '精钢剑');
  const spear = D.equipment.find((entry) => entry?.name === '破甲枪');
  assert.equal(sword.cat, '剑');
  assert.equal(spear.cat, '枪');

  const g = G.newGame(0, 1, 23);
  const aiCity = g.cities.find((city) => city.faction !== g.player && city.faction !== G.NONE && city.officers.length);
  assert.ok(aiCity);
  const swordOfficer = g.officers.find((officer) => D.officers[officer.id]?.weapon != null
    && D.equipment[D.officers[officer.id].weapon]?.cat === '剑');
  const spearOfficer = g.officers.find((officer) => D.officers[officer.id]?.weapon != null
    && D.equipment[D.officers[officer.id].weapon]?.cat === '枪');
  assert.ok(swordOfficer);
  assert.ok(spearOfficer);
  aiCity.officers = [spearOfficer.id, swordOfficer.id];
  G.setEquipmentSlots(spearOfficer, [null, null]);
  G.setEquipmentSlots(swordOfficer, [null, null]);

  assert.equal(G.addSpecialInventory(g, aiCity.faction, sword.id), true);
  assert.equal(G.autoEquipSearchResult(g, aiCity.id, sword.id)?.ok, true);
  assert.equal(G.equipmentSlots(swordOfficer).includes(sword.id), true);
  assert.equal(G.equipmentSlots(spearOfficer).includes(sword.id), false);
  assert.equal(G.specialInventoryCount(g, aiCity.faction, sword.id), 0);

  G.setEquipmentSlots(swordOfficer, [null, null]);
  G.setEquipmentSlots(spearOfficer, [null, null]);
  assert.equal(G.addSpecialInventory(g, aiCity.faction, spear.id), true);
  assert.equal(G.autoEquipSearchResult(g, aiCity.id, spear.id)?.ok, true);
  assert.equal(G.equipmentSlots(spearOfficer).includes(spear.id), true);
  assert.equal(G.equipmentSlots(swordOfficer).includes(spear.id), false);
  assert.equal(G.specialInventoryCount(g, aiCity.faction, spear.id), 0);
});

test('treasure shop prices by rank, allows repeat purchases, and sells inventory at half price', () => {
  const g = G.newGame(0, 1, 17), cid = g.cities.findIndex((city) => city.faction === g.player);
  const b = D.equipment.find((item) => item?.name === '斩马刀');
  const a = D.equipment.find((item) => item?.name === '火矢');
  const s = D.equipment.find((item) => item?.name === '春秋');
  assert.ok(b && a && s);
  assert.equal(G.treasureShopPrice(b.id), 600);
  assert.equal(G.treasureShopPrice(a.id), 1200);
  assert.equal(G.treasureShopPrice(s.id), 2400);
  g.cities[cid].gold = 9999;
  assert.ok(G.treasureShopItems(g, g.player).some((item) => item.id === s.id));
  g.cities[cid].gold = 0;
  assert.ok(G.treasureShopItems(g, g.player, cid).some((item) => item.id === s.id), 'low funds do not hide buyable stock');
  assert.equal(G.treasureShopBuyBlock(g, cid, s.id), '城中金钱不足');
  g.cities[cid].gold = 9999;

  (g.treasureShopBought[g.player] ||= {})[a.id] = true;
  assert.ok(G.treasureShopItems(g, g.player, cid).some((item) => item.id === a.id), 'legacy A-rank purchase flags do not deplete repeatable stock');
  assert.equal(G.buyTreasureShopItem(g, cid, b.id).ok, true);
  assert.equal(g.cities[cid].gold, 9399);
  assert.equal(G.specialInventoryCount(g, g.player, b.id), 1);
  assert.equal(G.treasureShopBuyBlock(g, cid, b.id), null);
  assert.equal(G.sellTreasureShopItem(g, cid, b.id).ok, true);
  assert.equal(g.cities[cid].gold, 9699);
  assert.equal(G.specialInventoryCount(g, g.player, b.id), 0);
  assert.equal(G.treasureShopBuyBlock(g, cid, b.id), null);
  assert.equal(G.buyTreasureShopItem(g, cid, a.id).ok, true);
  assert.equal(G.buyTreasureShopItem(g, cid, a.id).ok, true, 'non-unique A-rank stock remains purchasable');
  assert.equal(G.specialInventoryCount(g, g.player, a.id), 2);

  assert.equal(G.buyTreasureShopItem(g, cid, s.id).ok, true);
  assert.ok(!G.treasureShopItems(g, g.player).some((item) => item.id === s.id));
  assert.equal(G.sellTreasureShopItem(g, cid, s.id).ok, true);
  assert.ok(!G.treasureShopItems(g, g.player).some((item) => item.id === s.id), 'unique S stock stays hidden after resale');
  const loaded = G.upgrade(g);
  assert.ok(loaded);
  assert.equal(loaded.treasureShopUniqueBought[s.id], true);
  assert.equal(loaded.treasureShopBought[g.player][a.id], true, 'legacy purchase history remains loadable');
});

test('treasure shop buys and sells multiple A-rank copies and allows later purchases', () => {
  const g = G.newGame(0, 1, 18), cid = g.cities.findIndex((city) => city.faction === g.player);
  const item = D.equipment.find((entry) => entry?.name === '火矢');
  const unique = D.equipment.find((entry) => entry?.name === '春秋');
  assert.ok(item && unique);
  const unitBuy = G.treasureShopPrice(item.id), unitSell = G.treasureShopSellPrice(item.id);
  g.cities[cid].gold = 9999;

  assert.equal(G.buyTreasureShopItem(g, cid, item.id, g.player, 3).ok, true);
  assert.equal(g.cities[cid].gold, 9999 - unitBuy * 3);
  assert.equal(G.specialInventoryCount(g, g.player, item.id), 3);
  assert.ok(G.treasureShopItems(g, g.player, cid).some((entry) => entry.id === item.id), 'non-unique A-rank equipment remains listed');

  assert.equal(G.sellTreasureShopItem(g, cid, item.id, 2).ok, true);
  assert.equal(g.cities[cid].gold, 9999 - unitBuy * 3 + unitSell * 2);
  assert.equal(G.specialInventoryCount(g, g.player, item.id), 1);
  assert.equal(G.sellTreasureShopItem(g, cid, item.id, 2).ok, false, 'selling more than the remaining stock is rejected');
  assert.equal(G.buyTreasureShopItem(g, cid, item.id, g.player, 2).ok, true, 'it can be bought again after reselling');
  assert.equal(G.specialInventoryCount(g, g.player, item.id), 3);
  assert.equal(G.buyTreasureShopItem(g, cid, item.id, g.player, 0).ok, false, 'zero quantity is rejected');

  assert.equal(G.treasureShopBuyBlock(g, cid, unique.id, g.player, 2), '唯一宝物最多购买一件');
});

test('treasure shop hides unique S-rank equipment once an officer owns it', () => {
  const g = G.newGame(0, 1, 21), cid = g.cities.findIndex((city) => city.faction === g.player);
  const item = D.equipment.find((entry) => entry?.name === '春秋');
  const owner = g.officers.find((officer) => officer.id !== g.factions[g.player].ruler);
  assert.ok(item && owner);
  assert.ok(G.treasureShopItems(g, g.player, cid).some((entry) => entry.id === item.id));
  assert.equal(setEditorEquipment(g, owner.id, item.id), item.id);
  assert.equal(G.uniqueEquipmentOwned(g, item.id), true);
  assert.ok(!G.treasureShopItems(g, g.player, cid).some((entry) => entry.id === item.id));
});

test('B-rank treasure equipment is stronger than standard shop equipment apart from the legacy 大戟', () => {
  const g = G.newGame(0, 1, 19);
  const ordinary = [...new Set(D.cities.flatMap((city) => city.shop || []))]
    .map((id) => D.equipment[id]).filter((item) => item && !item.special && item.id !== 21);
  const maxAttack = Math.max(...ordinary.filter((item) => item.kind === 'weapon').map((item) => item.atk));
  const maxDefense = Math.max(...ordinary.filter((item) => item.kind === 'armor').map((item) => item.dfn));
  for (const item of G.treasureShopItems(g, g.player).filter((entry) => entry.rarity === 'B')) {
    if (item.kind === 'weapon') assert.ok(item.atk > maxAttack, `${item.name} beats ordinary shop weapons`);
    else if (item.cat === '书籍') continue;
    else if (item.effects?.mobility) assert.ok(item.dfn >= maxDefense, `${item.name} also grants mobility`);
    else assert.ok(item.dfn > maxDefense, `${item.name} beats ordinary shop armor`);
  }
});

test('treasure sales can exceed the old city-gold limit and old saves gain shop state', () => {
  const g = G.newGame(0, 1, 23), cid = g.cities.findIndex((city) => city.faction === g.player), item = 15;
  assert.equal(G.addSpecialInventory(g, g.player, item), true);
  g.cities[cid].gold = 9800;
  assert.equal(G.treasureShopSellPrice(item), 200);
  assert.equal(G.treasureShopSellBlock(g, cid, item), null);
  assert.equal(G.sellTreasureShopItem(g, cid, item).ok, true);
  assert.equal(G.specialInventoryCount(g, g.player, item), 0);
  assert.equal(g.cities[cid].gold, 10000);

  const old = G.newGame(0, 1, 29);
  delete old.treasureShopBought;
  delete old.treasureShopUniqueBought;
  const upgraded = G.upgrade(old);
  assert.ok(upgraded);
  assert.deepEqual(upgraded.treasureShopBought, {});
  assert.deepEqual(upgraded.treasureShopUniqueBought, {});
});

test('special books cannot be purchased outside their assigned player city', () => {
  const g = G.newGame(0, 1, 7);
  g.cities[30].gold = 9999;
  assert.equal(G.buyEquip(g, 30, 247, 32).ok, false);
  assert.equal(G.buyEquip(g, 0, 247, 32).ok, false);
});

test('遁甲天书 is sold only to Zhang Chu in 乌丸山 and only once', () => {
  const city = D.cities.findIndex((c) => c.name === '乌丸山'), item = G.DEMON_DANCE_ID;
  assert.ok(D.cities[city].shop.includes(item));
  assert.ok(!D.cities[city].ai_shop.includes(item));
  assert.ok(!D.cities[city].field_shop.includes(item));
  const g = G.newGame(D.cities[city].faction, 1, 7);
  station(g, city, 294); station(g, city, 295);
  g.cities[city].gold = 9999;
  assert.equal(G.buyEquip(g, city, 294, item).ok, false, 'another officer cannot buy it');
  assert.equal(G.equipBlock(g, 295, item, { field: true }), '此处不卖');
  assert.equal(G.buyEquip(g, city, 295, item).ok, true);
  assert.equal(G.equipmentOfKind(g.officers[295], 'armor'), item);
  assert.equal(G.equipBlock(g, 295, item), '已售出');
  assert.equal(G.buyEquip(g, city, 295, item).ok, false, 'it cannot be bought again');
  assert.equal(g.cities[city].gold, 9999 - 350);
});

test('遁甲天书 adds temporary intelligence and does not block study above base 80', () => {
  const g = G.newGame(1, 1, 7), o = g.officers[295], cid = D.cities.findIndex((c) => c.facilities.school);
  g.cities[cid].faction = g.player; g.cities[cid].gold = 9999;
  for (const [id, item] of [[0, G.SECRET_BOOK_ID], [295, G.DEMON_DANCE_ID]]) {
    const officer = g.officers[id];
    officer.int = 79; setEditorEquipment(g, id, item);
    assert.equal(G.intelligence(officer), 89);
    assert.equal(G.study(g, cid, id).ok, true);
    assert.ok(officer.int > 80, `base intelligence reached ${officer.int}`);
    assert.equal(G.intelligence(officer), officer.int + 10);
    assert.equal(G.hasEquipment(officer, item), true);
  }
  o.int = 40; setEditorEquipment(g, o.id, G.GOLDEN_PLUM_ID);
  assert.equal(G.study(g, cid, o.id).ok, false, 'a fixed-255 intelligence book keeps its existing study limit');
});

function danceField() {
  const g = G.newGame(10, 1, 7), from = 31, to = 1, female = D.officers.findIndex((o, id) => id !== 295 && o.gender === 'female');
  g.cities[from].faction = 10; g.cities[from].officers = [295]; g.cities[from].gold = 9999; g.cities[from].rice = 9999;
  g.cities[to].faction = 1; g.cities[to].officers = [0]; g.cities[to].gold = 9999; g.cities[to].rice = 9999;
  setEditorEquipment(g, 295, G.DEMON_DANCE_ID);
  g.officers[295].soldiers = 1000; g.officers[295].war = 88; g.officers[295].level = 3;
  g.officers[0].soldiers = 1000; g.officers[female].soldiers = 1000;
  const war = setupWar(g, { from, to, ids: [295], commander: 295, gold: 0, rice: 0 });
  war.def.ids.push(female);
  const field = new Field(g, war, 'att');
  const caster = field.units.find((u) => u.id === 295);
  field.units = field.units.filter((u) => u.side !== 'def');
  field.units.push(
    { id: 0, side: 'def', x: 8, y: 4, gone: false, commander: true },
    { id: female, side: 'def', x: 9, y: 5, gone: false, commander: false },
  );
  caster.x = 4; caster.y = 4;
  field.pool.att = 10;
  return { g, field, caster, female };
}

test('十六天魔舞 is separate from the 秘法书 spell list and only Zhang Chu can learn it', () => {
  const { g, field, caster } = danceField();
  assert.equal(STRATS[16].name, '十六天魔舞');
  assert.equal(STRATS[16].cost, 10);
  setEditorEquipment(g, 295, G.SECRET_BOOK_ID);
  assert.equal(field.strategies(caster).length, 16);
  assert.ok(!field.strategies(caster).some((s) => s.id === 16));
  setEditorEquipment(g, 295, G.DEMON_DANCE_ID);
  assert.ok(field.strategies(caster).some((s) => s.id === 16));
  const otherInt = g.officers[0].int;
  assert.equal(setEditorEquipment(g, 0, G.DEMON_DANCE_ID), G.DEMON_DANCE_ID);
  assert.equal(G.intelligence(g.officers[0]), otherInt + 10, 'the intelligence bonus applies to another holder');
  assert.ok(!field.strategies({ ...caster, id: 0 }).some((s) => s.id === 16), 'the special skill remains Zhang Chu-only');
});

test('十六天魔舞 hits the specified 3×3 enemy area within five cells with the stated damage', () => {
  const { g, field, caster, female } = danceField();
  field.r = () => 0;
  const aim = { x: 8, y: 4, area: true };
  assert.equal(field.legal(caster, 16, aim), true);
  assert.equal(field.legal(caster, 16, { ...aim, x: 10 }), false, 'the center is six cells away');
  const result = field.cast(caster, 16, aim);
  assert.equal(result.hit, true);
  assert.deepEqual(result.hits.map((h) => h.u.id).sort((a, b) => a - b), [0, female].sort((a, b) => a - b));
  assert.equal(g.officers[0].soldiers, 1000 - 135);
  assert.equal(g.officers[female].soldiers, 1000 - 135);
  assert.ok(result.lines.every((line) => line.includes('遭雷击')));
});

test('十六天魔舞 cannot target city-only enemies and excludes city units from a mixed area', () => {
  const { g, field, caster, female } = danceField();
  field.map = field.map.map((row) => row.slice());
  field.r = () => 0;
  field.map[4][8] = CASTLE;
  field.map[5][9] = CASTLE;
  const aim = { x: 8, y: 4, area: true };
  assert.equal(field.legal(caster, 16, aim), false);
  assert.equal(field.targetCells(caster, 16).length, 0);
  assert.match(field.whyNot(caster, 16), /城内敌军/);

  field.map[4][8] = PLAIN;
  assert.equal(field.legal(caster, 16, aim), true);
  const result = field.cast(caster, 16, aim);
  assert.deepEqual(result.hits.map((h) => h.u.id), [0]);
  assert.equal(g.officers[female].soldiers, 1000);
});

test('female targets use 火计 hit chance for 十六天魔舞', () => {
  const { field, caster, female } = danceField();
  field.units = field.units.filter((u) => u.id !== 0);
  field.r = () => 255;
  const result = field.cast(caster, 16, { x: 9, y: 5, area: true });
  assert.equal(result.hit, false);
  assert.equal(result.hits.length, 0);
  assert.equal(field.O(female).soldiers, 1000);
});

test('an ownerless treasure becomes searchable after its holder dies, but a battle death passes it to the killer', () => {
  const eq = D.equipment.find((e) => e.name === '龙牙刀').id;
  const zhou = D.officers.findIndex((o) => o.name === '周瑜'), sun = D.officers.findIndex((o) => o.name === '孙策');
  const g = G.newGame(0, 1, 17), holderFaction = 1;
  G.setEquipmentSlots(g.officers[sun], [eq, null]);
  assert.ok(G.transferSpecialEquipmentOnDeath(g, sun, holderFaction, zhou).includes(eq));
  assert.equal(G.specialInventoryCount(g, holderFaction, eq), 1);
  assert.equal(g.specialItemOwners[eq], zhou);

  G.kill(g, zhou);
  assert.equal(G.specialInventoryCount(g, holderFaction, eq), 0);
  assert.equal(g.specialItemOwners[eq], undefined);
  assert.equal(G.uniqueEquipmentOwned(g, eq), false);
  const pool = D.equipment.filter((e) => ((e.searchable && e.searchRarity === 'S') || g.searchableAfterLoss[e.id])
    && (!e.unique || !G.uniqueEquipmentOwned(g, e.id)));
  const targetIndex = pool.findIndex((e) => e.id === eq);
  assert.ok(targetIndex >= 0, 'the ownerless treasure joins the S-rarity pool');
  const searcherFaction = 0, searcher = g.officers[g.factions[searcherFaction].ruler], draws = [0, 92, targetIndex];
  assert.equal(G.searchEquipment(g, searcherFaction, searcher, () => draws.shift()), eq);
  assert.equal(G.specialInventoryCount(g, searcherFaction, eq), 1);

  const next = G.newGame(0, 1, 23), holder = 1, killerFaction = 0;
  G.setEquipmentSlots(next.officers[sun], [eq, null]);
  G.transferSpecialEquipmentOnDeath(next, sun, holder, zhou);
  assert.ok(G.transferSpecialEquipmentOnDeath(next, zhou, killerFaction, 0).includes(eq));
  assert.equal(G.specialInventoryCount(next, holder, eq), 0);
  assert.equal(G.specialInventoryCount(next, killerFaction, eq), 1);
  assert.equal(next.specialItemOwners[eq], 0);
});

test('male targets are guaranteed to be hit by 十六天魔舞', () => {
  const { field, caster, female } = danceField();
  field.units = field.units.filter((u) => u.id !== female);
  field.r = (n) => n === 256 ? 255 : 0;
  const result = field.cast(caster, 16, { x: 8, y: 4, area: true });
  assert.equal(result.hit, true);
  assert.deepEqual(result.hits.map((h) => h.u.id), [0]);
});

test('火神书 doubles 火计 and 劫火 only, not 伪击转杀 or 共杀', () => {
  const fireLoss = (withBook, wearer = 93, strategy = 0, extraIntelligence = 0) => {
    const g = G.newGame(D.cities[34].faction, 1, 7), city = g.cities[34];
    const to = G.roads(city.id).map((id) => g.cities[id]).find((c) => c.faction !== city.faction && c.faction !== G.NONE && c.officers.length);
    assert.ok(to, '山越墟 has a connected enemy city');
    for (const c of g.cities) c.officers = c.officers.filter((id) => id !== wearer);
    city.officers.push(wearer); city.gold = 9999; g.officers[wearer].soldiers = 1000;
    g.officers[wearer].int += extraIntelligence;
    if (withBook) {
      if (wearer === 93) { station(g, city.id, wearer); assert.equal(G.buyEquip(g, city.id, wearer, G.FIRE_GOD_BOOK_ID).ok, true); }
      else assert.equal(setEditorEquipment(g, wearer, G.FIRE_GOD_BOOK_ID), G.FIRE_GOD_BOOK_ID);
    }
    const war = setupWar(g, { from: city.id, to: to.id, ids: [wearer], commander: wearer, gold: 100, rice: 500 });
    const field = new Field(g, war, 'att');
    field.r = () => 0; field.terr = () => FOREST;
    const caster = field.units.find((u) => u.id === wearer), target = field.units.find((u) => u.side === 'def');
    assert.ok(caster && target);
    caster.x = 10; caster.y = 10; target.x = 12; target.y = 10;
    field.O(target.id).soldiers = 1000;
    if (strategy === 6) {
      target.x = 11;
      field.terr = (x, y) => x === target.x && y === target.y ? CASTLE : FOREST;
    }
    if (strategy === 7 || strategy === 14) {
      const adjacent = field.units.find((u) => u.side === 'def' && u !== target);
      assert.ok(adjacent, '劫火 needs a second adjacent enemy');
      adjacent.x = 13; adjacent.y = 10;
      field.O(adjacent.id).soldiers = 1000;
    }
    return -field.cast(caster, strategy, target, true).hits.reduce((loss, hit) => loss + hit.soldiers, 0);
  };
  for (const strategy of [0, 14]) {
    assert.equal(fireLoss(true, 93, strategy), fireLoss(false, 93, strategy, 10) * 2);
    assert.equal(fireLoss(true, 0, strategy), fireLoss(false, 0, strategy, 10) * 2);
  }
  for (const strategy of [6, 7]) {
    assert.equal(fireLoss(true, 93, strategy), fireLoss(false, 93, strategy, 10), `${STRATS[strategy].name} is not doubled`);
    assert.equal(fireLoss(true, 0, strategy), fireLoss(false, 0, strategy, 10), `${STRATS[strategy].name} is not doubled`);
  }
});
