// Data packs in the rules core (core/pack.js, docs/战略地图数据包扩展设计_2026-11-17.md): the merge, its errors, and whole
// AI campaigns on a pack's map. Node only, no browser. The no-pack side (every record unchanged) is tools/pack_parity.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as P from '../src/core/pack.js';
import * as G from '../src/core/game.js';
import * as A from '../src/core/ai.js';
import * as W from '../src/core/warcore.js';
import * as F from '../src/core/field.js';
import { checkRecord } from '../src/core/saveedit.js';
import { TIERS, tier } from '../src/core/warliketiers.js';
import { createStrategyShell } from '../src/strategyshell.js';
import {
  DISPLACED_TOWN_SITES, displacedGroundFills, addRuntimeGroundFill, restoreRuntimeGroundFills, undoRuntimeGroundFill,
  getRuntimeGroundFills, getRuntimeGroundFillVersion, MAX_RUNTIME_GROUND_FILLS,
  fitFlatProjection, worldFillAtPixel,
} from '../src/displacedtowns.js';

const MVP = fileURLToPath(new URL('..', import.meta.url));
const json = (f) => JSON.parse(fs.readFileSync(MVP + f, 'utf8').replace(/^\uFEFF/, ''));
const BASE = P.withBaseMap(json('data/game-data.json'), json('data/base-map.json'));
const REGIONS = json('assets/ai/sandtable/regions/index.json');
const readDir = (dir) => {
  const rd = (f) => (fs.existsSync(MVP + dir + f) ? json(dir + f) : undefined);
  return { meta: rd('pack.json'), cities: rd('cities.json'), roads: rd('roads.json'), factions: rd('factions.json'), officers: rd('officers.json'), equipment: rd('equipment.json'),
    'terrain-layout': rd('terrain-layout.json') };
};
const FIX = readDir('tools/fixtures/packs/test-faction/'), SAMPLE = readDir('tools/fixtures/packs/legacy-sample-map/'), EXPANSION = readDir('mods/unpack-expansion/'), MAP_PACK = readDir('mods/three-kingdoms-test/');
const merge = (pack) => P.mergePack(BASE, pack, { regions: REGIONS });
const edit = (fn) => { const p = structuredClone(FIX); fn(p); return merge(p); };
const FIELD_KIND = { market: '米店', weapons: '武器店', hospital: '病院' };
const assertFieldFacilities = (city, villages) => assert.deepEqual(
  villages.map((v) => v.kind).sort(),
  Object.entries(FIELD_KIND).filter(([facility]) => city.facilities[facility]).map(([, kind]) => kind).sort(),
  `${city.name} battlefield facilities match its city`,
);

test('terrain layout is read and accepted only by the city-layout test pack', async () => {
  const layout = { version: 1, items: [{ kind: 'tree-broad', lon: 110, lat: 32, rotation: 0.5, scale: 1.4 }] };
  const testPack = { meta: { id: 'three-kingdoms-test', name: '地图测试', version: '1.0', game: P.PACK_FORMAT }, 'terrain-layout': layout };
  const loaded = await P.readPack(testPack.meta.id, async (url) => {
    if (url.endsWith('pack.json')) return testPack.meta;
    if (url.endsWith('terrain-layout.json')) return layout;
    return undefined;
  });
  assert.deepEqual(loaded.pack['terrain-layout'], layout);
  const { data, errors } = merge(loaded.pack);
  assert.deepEqual(errors, []);
  assert.deepEqual(data.pack.terrainLayout, layout);

  const invalid = merge({ ...testPack, 'terrain-layout': { version: 1, items: [{ kind: 'bridge', lon: 110, lat: 32 }] } });
  assert.equal(invalid.data, null);
  assert.ok(invalid.errors.some((error) => error.includes('地物类型无效')));

  const unsupported = merge({ ...testPack, meta: { ...testPack.meta, id: 'test-faction' } });
  assert.equal(unsupported.data, null);
  assert.ok(unsupported.errors.some((error) => error.includes('仅「three-kingdoms-test」支持地物布置')));
});

test('the legacy map fixture and the test-faction fixture merge cleanly', () => {
  for (const p of [SAMPLE, FIX]) assert.deepEqual(merge(p).errors, []);
  const { data: sample } = merge(SAMPLE);
  assert.equal(sample.cities.length, 42);
  assert.deepEqual(sample.cities.slice(0, 5).map((c) => c.name), ['襄平', '蓟', '晋阳', '北海', '邺']);
  assert.equal(sample.cities[17].name, '会稽');
  assert.equal(sample.cities[17].mapEdited, true);
  assert.deepEqual(sample.cities[17].roads.map((id) => sample.cities[id].name), ['吴', '夷州']);
  assert.deepEqual(sample.cities[30].facilities, { weapons: true, school: true, market: true, hospital: true });
  assert.ok(sample.cities[30].roads.includes(17) && sample.cities[30].roads.includes(39));
  const templates = { 吴: '寿春', 庐江: '会稽', 柴桑: '江夏', 江陵: '长沙', 桂阳: '零陵' };
  const facilities = {
    吴: { weapons: true, school: true, market: true, hospital: true },
    庐江: { weapons: false, school: true, market: false, hospital: true },
    柴桑: { weapons: true, school: false, market: false, hospital: true },
    江陵: { weapons: true, school: true, market: false, hospital: true },
    桂阳: { weapons: true, school: false, market: false, hospital: true },
  };
  for (const [name, template] of Object.entries(templates)) {
    const city = sample.cities.find((c) => c.name === name), source = sample.cities.find((c) => c.name === template);
    assert.equal(city.like, source.id, `${name} uses the requested template city`);
    assert.deepEqual(city.facilities, facilities[name], `${name} has its requested facilities`);
    assert.deepEqual(sample.maps[city.id], BASE.maps[source.id], `${name} uses the requested battle map`);
    assertFieldFacilities(city, sample.villages[String(city.id)]);
  }
  assert.equal(BASE.cities[17].name, '建安', 'pack city renames never modify base data');
  assert.equal(BASE.cities[17].lon, 118.32, 'pack city moves never modify base data');
  const { data: D } = merge(FIX);
  assert.equal(D.factions.length, 9);
  assert.deepEqual(D.factions[7], { id: 7, name: '', ruler: null, placeholder: true });
  assert.equal(D.cities.length, 33);
  assert.deepEqual(D.cities[30].roads, [15, 17]);
  assert.ok(D.cities[15].roads.includes(30), 'roads go both ways');
  assert.equal(D.cities[17].faction, 8, '建安 edited to 越');
  assert.equal(D.officers[37 + 200].name, '勾践');
  assert.equal(D.cities[30].officers[0], 237, 'the ruler leads his city');
  assert.equal(D.officers[237].art, 237, 'a new officer uses their own art id by default');
  assert.deepEqual(D.maps[30], BASE.maps[17], 'a new city borrows its like city\'s field');
  assert.ok(D.rules.turn_orders.every((row) => row.length === 8 && row[7] === 8));
  assert.ok(D.rules.flood_cities.includes(30) && D.rules.drought_cities.includes(32));
  assert.deepEqual(BASE.rules.turn_orders[0], [0, 1, 2, 3, 6, 5, 4], 'the base data is never touched');
  assert.equal(BASE.cities.length, 30);
});

test('the map-pack additions receive the final IDs and remain compatible with older saves', () => {
  const { data: map, errors } = merge(MAP_PACK);
  assert.deepEqual(errors, []);
  assert.deepEqual(map.officers.slice(536).map((officer) => officer.name), ['夜魅', '豆包', '豆饼', '袁耀', '伏寿', '蔡琰', '甘夫人', '糜夫人', '邹氏', '夏侯令女', '王异', '马云禄', '步练师']);
  G.setData(map);

  const [yuanYao, fuShou, caiYan] = map.officers.slice(539);
  const [ganFuren, miFuren] = map.officers.slice(542);
  assert.equal(yuanYao.appear, 'automatic_faction');
  assert.equal(yuanYao.faction, 24);
  assert.equal(yuanYao.year, 195);
  assert.equal(fuShou.appear, 'search_city');
  assert.equal(caiYan.appear, 'search_city');
  assert.equal(map.cities[fuShou.city].name, '长安');
  assert.equal(map.cities[caiYan.city].name, '长安');
  assert.ok(map.factions.every((faction) => ![fuShou.id, caiYan.id].includes(faction.ruler)));
  for (const [id, officer, hp, war, int, virtue, loyalty, death] of [
    [542, ganFuren, 41, 11, 68, 82, 92, 209],
    [543, miFuren, 38, 21, 67, 81, 93, 208],
  ]) {
    assert.equal(officer.id, id);
    assert.deepEqual(
      [officer.hp, officer.war, officer.int, officer.virtue, officer.loyalty, officer.year, officer.gender, officer.army, officer.weapon, officer.armor, officer.death, officer.appear],
      [hp, war, int, virtue, loyalty, 190, 'female', '平', 0, 0, death, 'automatic_faction'],
    );
    assert.deepEqual(G.equipmentSlots(officer).map((id) => map.equipment[id]?.name), ['短剑', '纶巾']);
    assert.equal(officer.faction, 4);
    assert.ok(map.join_table['4'].includes(id));
  }
  for (const [id, name, city, stats, faction] of [
    [544, '邹氏', '宛', [55, 18, 55, 55, 50, 196, 'female', '平', 1, 26, 234], null],
    [545, '夏侯令女', '汝南', [52, 35, 60, 82, 85, 200, 'female', '平', 1, 26, 236], null],
    [546, '王异', '天水', [70, 68, 78, 84, 90, 210, 'female', '山', 20, 29, 242], null],
    [547, '马云禄', null, [82, 82, 55, 72, 90, 214, 'female', '山', 20, 29, 255], 6],
    [548, '步练师', null, [55, 12, 70, 88, 90, 200, 'female', '水', 1, 26, 238], 3],
  ]) {
    const officer = map.officers[id];
    assert.equal(officer.name, name);
    assert.deepEqual(
      [officer.hp, officer.war, officer.int, officer.virtue, officer.loyalty, officer.year, officer.gender, officer.army, officer.weapon, officer.armor, officer.death],
      stats,
    );
    assert.equal(officer.appear, faction == null ? 'search_city' : 'automatic_faction');
    assert.equal(officer.faction, faction);
    if (city) assert.equal(map.cities[officer.city].name, city);
    if (faction != null) assert.ok(map.join_table[String(faction)].includes(id));
    assert.equal(Object.hasOwn(officer, 'note'), false);
  }

  const oldSave = G.newGame(0, 1, 123);
  oldSave.officers.length = 539;
  oldSave.pack.version = '1.12';
  const upgraded = G.upgrade(oldSave);
  assert.ok(upgraded, '1.12 saves remain loadable');
  assert.equal(upgraded.officers.length, map.officers.length);
  assert.equal(upgraded.pack.version, '1.14');
  assert.ok(upgraded.officers.slice(539).every((officer) => officer.status === G.UNAPPEARED));

  const previousSave = G.newGame(0, 1, 456);
  previousSave.officers.length = 542;
  previousSave.pack.version = '1.13';
  const previousUpgraded = G.upgrade(previousSave);
  assert.ok(previousUpgraded, '1.13 saves remain loadable');
  assert.equal(previousUpgraded.officers.length, map.officers.length);
  assert.ok(previousUpgraded.officers.slice(542).every((officer) => officer.status === G.UNAPPEARED));
});

test('the three kingdoms map pack applies names, user-positioned seats, templates, roads, and disasters', () => {
  const { data: map, errors } = merge(MAP_PACK);
  assert.deepEqual(errors, []);
  assert.equal(map.pack.name, '三国地图测试');
  assert.equal(map.pack.version, '1.14');
  assert.equal(map.cities.length, 68);
  const city = (name) => map.cities.find((item) => item.name === name);
  assert.deepEqual(map.cities.slice(0, 30).map((item) => item.name), [
    '襄平', '蓟', '晋阳', '北海', '邺', '西凉', '武都', '安定', '长安', '天水',
    '下邳', '濮阳', '洛阳', '新野', '汝南', '建业', '寿春', '会稽', '南海', '交趾',
    '江夏', '襄阳', '武陵', '长沙', '零陵', '汉中', '成都', '永安', '建宁', '永昌',
  ]);
  const seats = new Map([...MAP_PACK.cities.add, ...MAP_PACK.cities.edit]
    .filter((entry) => Number.isFinite(entry.lon) && Number.isFinite(entry.lat))
    .map((entry) => [entry.name ?? entry.city, [entry.lon, entry.lat]]));
  for (const [label, position] of seats) assert.deepEqual([city(label).lon, city(label).lat], position, `${label} seat`);
  const facilities = (weapons, school, market, hospital) => ({ weapons, school, market, hospital });
  const added = {
    '丸都山': { tier: 'major', like: 5, calamity: 'snow', facilities: facilities(true, true, true, true) },
    '沃沮': { tier: 'county', like: 0, calamity: 'snow', facilities: facilities(true, false, true, true) },
    '那霸': { tier: 'county', like: 18, calamity: 'flood', ignoreTerrainConflicts: true, facilities: facilities(false, false, true, true) },
    '投马': { tier: 'major', like: 0, calamity: 'snow', ignoreTerrainConflicts: true, facilities: facilities(true, true, true, true) },
    '伊都': { tier: 'county', like: 17, calamity: 'flood', ignoreTerrainConflicts: true, facilities: facilities(true, false, true, true) },
    '银月城': { tier: 'major', like: 15, ignoreTerrainConflicts: true, stats: [500, 500, 500, 70], facilities: facilities(true, true, true, true) },
    '幽暗城': { tier: 'major', like: 15, ignoreTerrainConflicts: true, stats: [500, 500, 500, 70], facilities: facilities(true, true, true, true) },
  };
  for (const [name, expected] of Object.entries(added)) {
    const c = city(name);
    if (name === '那霸') assert.equal(map.factions[c.faction].name, '琉球');
    else if (name === '银月城') assert.equal(map.factions[c.faction].name, '暗夜精灵');
    else if (name === '幽暗城') assert.equal(map.factions[c.faction].name, '遗忘者');
    else assert.equal(c.faction, G.NONE, `${name} starts unowned`);
    assert.equal(c.tier, expected.tier);
    assert.equal(c.ignoreTerrainConflicts ?? false, expected.ignoreTerrainConflicts ?? false);
    assert.deepEqual(c.facilities, expected.facilities);
    if (expected.ambience) assert.deepEqual(c.ambience, expected.ambience);
    if (expected.stats) assert.deepEqual([c.pop, c.land, c.industry, c.gov], expected.stats);
    if (['银月城', '幽暗城'].includes(name)) assert.equal(c.officer_limit, 20);
    assert.deepEqual(map.maps[c.id], BASE.maps[expected.like], `${name} battlefield layout`);
    assert.deepEqual(map.deploy[String(c.id)], BASE.deploy[String(expected.like)], `${name} formation`);
    for (const kind of ['drought', 'flood', 'snow']) {
      assert.equal(map.rules[`${kind}_cities`]?.includes(c.id) ?? false, expected.calamity === kind, `${name} ${kind} pool`);
    }
  }
  const stormwind = city('暴风城');
  assert.equal(stormwind.like, 15, 'the battlefield borrows the snowline map');
  assert.equal(stormwind.ignoreTerrainConflicts, true);
  for (const name of ['单于庭', '晋阳', '乌丸山']) {
    assert.ok(stormwind.roads.includes(city(name).id), `暴风城 connects to ${name}`);
  }
  for (const [from, to] of [
    ['丸都山', '沃沮'], ['丸都山', '国内城'], ['沃沮', '国内城'], ['那霸', '夷州'], ['那霸', '筑紫'],
    ['投马', '伊都'], ['伊都', '狗奴'], ['吕宋', '南海'], ['银月城', '河湟'], ['银月城', '单于庭'], ['银月城', '西凉'],
    ['幽暗城', '滇池'], ['幽暗城', '交趾'],
  ]) {
    assert.ok(city(from).roads.includes(city(to).id), `${from} connects to ${to}`);
    assert.ok(city(to).roads.includes(city(from).id), `${to} connects to ${from}`);
  }
  const groundFillCities = [
    '梓潼', '永安', '零陵', '南海', '桂阳', '长沙', '江夏', '吴', '柴桑',
    '庐江', '会稽', '下邳', '新野', '小沛', '濮阳', '北海', '陈留',
    '长安', '洛阳', '许昌', '邺', '武陵', '交趾', '建宁', '安定', '晋阳',
  ];
  for (const name of groundFillCities) {
    assert.deepEqual(city(name).terrain, { flat_radius: 0.42, blend_radius: 0.8, ground_fill: 'seasonal' }, `${name} gets seasonal ground fill`);
  }
  assert.ok(city('吕宋').roads.includes(city('交趾').id), '吕宋 is connected to 交趾');

  const templates = {
    北平: 0, 南皮: 1, 江州: 28, 梓潼: 27, 平原: 3, 小沛: 10, 谯: 16, 陈留: 11,
    宛: 25, 河内: 2, 许昌: 8, 庐江: 23, 柴桑: 24, 吴: 15, 江陵: 20, 桂阳: 24,
  };
  for (const [name, like] of Object.entries(templates)) {
    const added = city(name);
    assert.equal(added.like, like, `${name} uses the requested original-city template`);
    assert.deepEqual(map.maps[added.id], BASE.maps[like], `${name} uses the requested battle map`);
    assertFieldFacilities(added, map.villages[String(added.id)]);
  }
  const tiers = { 北平: 'county', 南皮: 'major', 宛: 'major', 许昌: 'capital', 江陵: 'major', 吴: 'county' };
  for (const [name, tier] of Object.entries(tiers)) assert.equal(city(name).tier, tier, name);
  const disasters = {
    北平: ['drought', 'snow'], 南皮: ['flood'], 江州: ['flood'], 梓潼: ['drought'],
    平原: ['drought', 'snow'], 小沛: ['flood'], 谯: ['flood'], 陈留: ['flood'],
    宛: ['drought'], 河内: ['flood'], 许昌: ['drought'], 庐江: ['flood'],
    柴桑: ['flood'], 吴: ['flood'], 江陵: ['flood'], 桂阳: ['flood'],
  };
  for (const [name, kinds] of Object.entries(disasters)) for (const kind of ['drought', 'flood', 'snow']) {
    assert.equal(map.rules[`${kind}_cities`]?.includes(city(name).id) ?? false, kinds.includes(kind), `${name} ${kind} pool`);
  }
  const jiangling = city('江陵');
  assert.deepEqual(jiangling.facilities, { weapons: true, school: true, market: true, hospital: true });
  assert.deepEqual(map.maps[jiangling.id], BASE.maps[20]);
  assertFieldFacilities(jiangling, map.villages[String(jiangling.id)]);
  for (const name of ['筑紫', '邪马台', '狗奴']) assert.equal(city(name).style, 'japan');
  for (const name of ['国内城', '乐浪', '带方']) assert.equal(city(name).style, 'korea');
  assert.ok(city('襄平').roads.includes(city('乐浪').id), 'the copied Korea/Japan route remains connected');
  for (const current of map.cities) for (const next of current.roads) assert.ok(map.cities[next].roads.includes(current.id), `${current.name}–${map.cities[next].name} is bidirectional`);
  G.setData(structuredClone(map));
  try { assert.deepEqual(G.startingRulers(), [2, 4, 3, 34, 6, 5, 0, 1, 22, 24, 31, 19, 30, 23, 27, 25, 29, 28, 26, 18, 8, 20, 21, 15, 16, 17, 32, 33]); }
  finally { G.setData(structuredClone(BASE)); }
});

test('all three hidden factions, their officers, equipment, and city capacity are gated together', () => {
  const { data: map, errors } = merge(MAP_PACK);
  assert.deepEqual(errors, []);
  const silvermoon = map.cities.find((c) => c.name === '银月城');
  const undercity = map.cities.find((c) => c.name === '幽暗城');
  const stormwind = map.cities.find((c) => c.name === '暴风城');
  assert.equal(silvermoon.id, 65);
  assert.deepEqual([...silvermoon.officers].sort((a, b) => a - b),
    [341, 514, 521, 524, 525, 526, 527, 529, 531, 532, 535]);
  assert.equal(undercity.id, 66);
  assert.deepEqual([...undercity.officers].sort((a, b) => a - b),
    [355, 356, 498, 518, 519, 520, 522, 528, 530, 533, 536]);
  assert.equal(stormwind.id, 67);
  assert.deepEqual([...stormwind.officers].sort((a, b) => a - b),
    [333, 478, 479, 489, 496, 516, 517, 523, 534, 537, 538]);
  assert.equal(map.factions[35].ruler, 525);
  assert.equal(map.factions[36].ruler, 520);
  assert.equal(map.factions[37].ruler, 523);
  assert.deepEqual([514, 516, 517, 518, 519].map((id) => [map.officers[id].appear, map.cities[map.officers[id].city].name]), [
    ['initial', '银月城'], ['initial', '暴风城'], ['initial', '暴风城'], ['initial', '幽暗城'], ['initial', '幽暗城'],
  ]);
  assert.equal(map.officers[530].name, '幽影');
  assert.deepEqual(map.equipment.slice(70).map((e) => [e.id, e.name]), [
    [70, '八阵图'], [71, '羽扇'], [72, '漆黑之弓'], [73, '月之弓'], [74, '寒冰之杖'],
  ]);
  assert.equal(map.equipment[72].kind, 'armor');
  assert.equal(map.equipment[73].cat, '法器');
  assert.equal(map.equipment[73].exclusive, 525);
  assert.equal(map.equipment.filter((e) => e.kind !== 'weapon')[35].id, 73);
  assert.equal(map.equipment.filter((e) => e.kind !== 'weapon')[36].id, 74);
  assert.equal(map.equipment[72].exclusive, 520);
  assert.equal(map.equipment[74].exclusive, 523);
  assert.equal(map.equipment[74].kind, 'armor');
  assert.deepEqual(map.equipment[74].effects, { intelligence: 10, iceRingDoubleDamage: true });
  assert.equal(map.officers[525].war, 75);
  assert.deepEqual(map.officers[525].gear, [38, 73], '泰兰德 starts with her exclusive 月之弓');
  assert.deepEqual(map.officers[520].gear, [37, 72]);
  assert.deepEqual(map.officers[523].gear, [37, 74]);

  G.setData(structuredClone(map));
  try {
    assert.equal(G.startingRulers().includes(35), false, 'the hidden ruler is absent until the code is entered');
    assert.equal(G.startingRulers().includes(36), false, 'the second hidden ruler is gated by the same code');
    assert.equal(G.startingRulers().includes(37), false, '暴风城 is gated by the same code');
    const locked = G.newGame(0, 1, 21);
    assert.equal(locked.cities[65].faction, G.NONE);
    assert.deepEqual(locked.cities[65].officers, []);
    assert.equal(locked.cities[66].faction, G.NONE);
    assert.deepEqual(locked.cities[66].officers, []);
    assert.equal(locked.cities[67].faction, G.NONE);
    assert.deepEqual(locked.cities[67].officers, []);
    assert.equal(locked.factions[35].ruler, null);
    assert.equal(locked.factions[36].ruler, null);
    assert.equal(locked.factions[37].ruler, null);
    const hiddenIds = [341, 355, 356, 478, 479, 489, 496, 498, 514, 516, 517, 518, 519,
      520, 521, 522, 523, 524, 525, 526, 527, 528, 529, 530, 531, 532, 533, 534, 535, 536, 537, 538];
    for (const id of hiddenIds) assert.equal(locked.officers[id].status, G.UNAPPEARED);

    assert.equal(G.setHiddenFactionUnlocked(true), true);
    assert.equal(G.startingRulers().includes(35), true);
    assert.equal(G.startingRulers().includes(36), true);
    assert.equal(G.startingRulers().includes(37), true);
    const game = G.newGame(35, 2, 22), home = game.cities[65], sylvanas = game.officers[520];
    assert.equal(home.officers.length, 11);
    assert.deepEqual([...home.officers].sort((a, b) => a - b),
      [341, 514, 521, 524, 525, 526, 527, 529, 531, 532, 535]);
    assert.deepEqual([...game.cities[66].officers].sort((a, b) => a - b),
      [355, 356, 498, 518, 519, 520, 522, 528, 530, 533, 536]);
    assert.deepEqual([...game.cities[67].officers].sort((a, b) => a - b),
      [333, 478, 479, 489, 496, 516, 517, 523, 534, 537, 538]);
    for (const id of [...home.officers, ...game.cities[66].officers, ...game.cities[67].officers]) {
      assert.deepEqual([game.officers[id].virtue, game.officers[id].loyalty],
        [map.officers[id].virtue, map.officers[id].loyalty], `officer ${id} virtue and loyalty in new game`);
    }
    assert.equal(G.cityOfficerLimit(65), 20);
    assert.equal(G.cityOfficerLimit(66), 20);
    assert.equal(G.cityOfficerLimit(67), 20);
    assert.deepEqual([home.gold, home.rice, home.treasure], [5000, 5000, 9]);
    assert.deepEqual([home.pop, home.land, home.industry], [500, 500, 500]);
    assert.deepEqual([game.cities[66].gold, game.cities[66].rice, game.cities[66].treasure], [5000, 5000, 9]);
    assert.deepEqual([game.cities[66].pop, game.cities[66].land, game.cities[66].industry], [500, 500, 500]);
    assert.deepEqual([game.cities[67].gold, game.cities[67].rice, game.cities[67].treasure], [5000, 5000, 9]);
    assert.deepEqual([game.cities[67].pop, game.cities[67].land, game.cities[67].industry], [500, 500, 500]);
    assert.deepEqual(game.officers[525].gear, [38, 73]);
    assert.equal(G.warStat(game.officers[525]), 85);
    assert.deepEqual(sylvanas.gear, [37, 72]);
    assert.equal(G.warStat(sylvanas), 102);
    assert.deepEqual(game.officers[523].gear, [37, 74]);
    assert.equal(G.intelligence(game.officers[523]), 102);
    assert.equal(G.capturedLoyaltyFor(game, 35, 20), 21);
    assert.equal(tier(game, 35), TIERS[2]);
    assert.equal(tier(game, 36), TIERS[2]);
    assert.equal(tier(game, 37), TIERS[2]);

    const undercityGame = G.newGame(36, 2, 23);
    assert.equal(undercityGame.cities[66].officers.length, 11);
    assert.equal(undercityGame.cities[66].faction, 36);
    assert.equal(undercityGame.factions[36].ruler, 520);
    assert.deepEqual([undercityGame.cities[66].gold, undercityGame.cities[66].rice, undercityGame.cities[66].treasure], [5000, 5000, 9]);
    assert.deepEqual([undercityGame.cities[66].pop, undercityGame.cities[66].land, undercityGame.cities[66].industry], [500, 500, 500]);
    const easyGame = G.newGame(0, 0, 24);
    for (const id of [35, 36, 37]) assert.equal(tier(easyGame, id), TIERS[0]);

    const source = map.cities.find((c) => c.name === '那霸').id;
    game.cities[source].faction = 35;
    const reserve = game.officers.filter((officer) => !hiddenIds.includes(officer.id)
      && officer.status !== G.DEAD && officer.status !== G.UNAPPEARED).slice(0, 10).map((officer) => officer.id);
    assert.equal(reserve.length, 10);
    for (const city of game.cities) city.officers = city.officers.filter((id) => !reserve.includes(id));
    game.cities[source].officers = reserve;
    for (const id of reserve) {
      game.officers[id].status = G.SERVING;
      game.officers[id].loc = source;
    }
    assert.equal(G.moveOfficers(game, source, 65, reserve.slice(0, 9)).ok, true);
    assert.equal(home.officers.length, 20);
    assert.equal(G.moveOfficers(game, source, 65, [reserve[6]]).ok, false, 'the city rejects a twenty-first officer');
  } finally { G.setData(structuredClone(BASE)); }
});

test('hidden opening rosters remain intact until the player gets the first turn', async () => {
  const { data: map, errors } = merge(MAP_PACK);
  assert.deepEqual(errors, []);
  G.setData(structuredClone(map));
  G.setHiddenFactionUnlocked(true);
  try {
    const game = G.newGame(37, 1, 1), aiTurns = [], firstPlayerTurn = new Error('first player turn');
    const io = {
      event: async () => {},
      aiTurn: async (f) => { aiTurns.push(f); await A.aiTurn(game, f, io); },
      playerTurn: async (f) => { assert.equal(f, game.player); throw firstPlayerTurn; },
      afterPlayerTurn: async () => {},
      war: async () => assert.fail('an AI war should not interrupt this opening'),
      afterWar: async () => {},
      allianceOffer: async () => false,
      chooseHeir: async (f) => G.autoHeir(game, f),
    };
    await assert.rejects(G.run(game, io), (error) => error === firstPlayerTurn);
    assert.ok(!aiTurns.includes(35), 'Silvermoon must not take its AI turn before the first player turn');
    assert.ok(!aiTurns.includes(36), 'Undercity must not take its AI turn before the first player turn');
    for (const cityId of [65, 66, 67]) assert.equal(game.cities[cityId].officers.length, 11);
  } finally { G.setHiddenFactionUnlocked(false); G.setData(structuredClone(BASE)); }
});

test('field setup supports expanded rosters in all three hidden cities', () => {
  const { data: map, errors } = merge(MAP_PACK);
  assert.deepEqual(errors, []);
  G.setData(structuredClone(map));
  G.setHiddenFactionUnlocked(true);
  try {
    for (const target of [65, 66, 67]) {
      const game = G.newGame(35, 1, 29);
      const source = game.cities.find((city) => ![65, 66, 67].includes(city.id) && city.faction !== G.NONE && city.officers.length);
      assert.ok(source);
      const commander = source.officers[0];
      const reinforcements = game.officers.filter((officer) => officer.status === G.SERVING
        && officer.id !== commander && ![65, 66, 67].includes(officer.loc)).slice(0, 10).map((officer) => officer.id);
      assert.equal(reinforcements.length, 10);
      for (const city of game.cities) city.officers = city.officers.filter((id) => !reinforcements.includes(id));
      game.cities[target].officers.push(...reinforcements);
      for (const id of reinforcements) game.officers[id].loc = target;
      assert.equal(game.cities[target].officers.length, 21);

      const war = W.setupWar(game, {
        from: source.id, to: target, ids: [commander], commander, gold: 0, rice: 0,
      });
      assert.equal(war.def.ids.length, 21);
      const field = new F.Field(game, war, 'att');
      const defenders = field.units.filter((unit) => unit.side === 'def');
      const [x0, x1, y0, y1] = field.dep.defender_rect;
      assert.equal(defenders.length, 21);
      assert.equal(new Set(defenders.map(({ x, y }) => `${x},${y}`)).size, 21);
      assert.ok(defenders.every(({ x, y }) => x >= x0 && x <= x1 && y >= y0 && y <= y1));
    }
  } finally {
    G.setHiddenFactionUnlocked(false);
    G.setData(structuredClone(BASE));
  }
});

test('the three hidden rosters use the requested officer stats, cities, and equipment', () => {
  const { data: map, errors } = merge(MAP_PACK);
  assert.deepEqual(errors, []);
  const expected = [
    [333, '王婉', '暴风城', 58, 44, 74, 80, 88, '平', 64, 4],
    [341, '凌波', '银月城', 71, 92, 66, 87, 90, '水', 40, 5],
    [355, '幻音', '幽暗城', 67, 84, 68, 65, 90, '水', 44, 4],
    [356, '七七', '幽暗城', 99, 88, 1, 1, 99, '山', 40, 5],
    [478, '刃影', '暴风城', 77, 91, 47, 38, 82, '山', 44, 4],
    [479, '罗莎', '暴风城', 51, 50, 79, 89, 90, '平', 64, 4],
    [489, '卡依', '暴风城', 76, 80, 62, 61, 90, '平', 44, 4],
    [496, '律子', '暴风城', 42, 41, 82, 90, 82, '平', 64, 4],
    [498, '虚空', '幽暗城', 79, 85, 79, 57, 75, '山', 37, 4],
    [514, '凌华', '银月城', 80, 82, 73, 79, 81, '山', 39, 4],
    [516, '药指', '暴风城', 74, 68, 86, 87, 85, '平', 37, 4],
    [517, '药馨', '暴风城', 71, 69, 89, 87, 85, '平', 38, 4],
    [518, '鹿鸣', '幽暗城', 65, 43, 85, 82, 90, '水', 65, 4],
    [519, '惠', '幽暗城', 66, 41, 78, 76, 90, '水', 44, 4],
    [520, '希尔瓦娜斯', '幽暗城', 74, 92, 85, 80, 100, '山', 37, 2],
    [521, '安吉尔', '银月城', 74, 86, 62, 91, 90, '山', 39, 4],
    [522, '怀特迈恩', '幽暗城', 74, 65, 89, 75, 90, '平', 39, 4],
    [523, '吉安娜', '暴风城', 54, 52, 92, 87, 100, '水', 37, 2],
    [524, '蕾芳', '银月城', 88, 96, 32, 65, 90, '山', 45, 4],
    [525, '泰兰德', '银月城', 78, 75, 93, 95, 100, '山', 38, 4],
    [526, '瓦莉拉', '银月城', 78, 88, 68, 75, 90, '山', 44, 4],
    [527, '行云', '银月城', 76, 82, 70, 75, 90, '山', 44, 4],
    [528, '雅儿贝德', '幽暗城', 98, 82, 58, 35, 90, '山', 40, 4],
    [529, '夜莺', '银月城', 76, 81, 70, 85, 90, '山', 40, 4],
    [530, '幽影', '幽暗城', 65, 55, 86, 86, 90, '水', 64, 4],
    [531, '枪火', '银月城', 76, 89, 68, 56, 90, '山', 45, 4],
    [532, '夕', '银月城', 77, 79, 66, 86, 90, '平', 64, 4],
    [533, '镇海', '幽暗城', 78, 76, 72, 78, 90, '水', 64, 4],
    [534, '斩魄', '暴风城', 78, 91, 12, 14, 90, '山', 63, 4],
    [535, '日耀', '银月城', 55, 60, 90, 87, 90, '平', 65, 4],
    [536, '夜魅', '幽暗城', 75, 78, 60, 37, 90, '山', 63, 4],
    [537, '豆包', '暴风城', 78, 78, 67, 84, 90, '山', 65, 4],
    [538, '豆饼', '暴风城', 58, 71, 88, 84, 90, '山', 38, 4],
  ];
  for (const [id, name, cityName, hp, war, int, virtue, loyalty, army, weapon, armor] of expected) {
    const officer = map.officers[id];
    assert.deepEqual(
      [officer.name, map.cities[officer.city].name, officer.hp, officer.war, officer.int, officer.virtue,
        officer.loyalty, officer.army, officer.weapon],
      [name, cityName, hp, war, int, virtue, loyalty, army, weapon],
      `officer ${id}`,
    );
    if (id === 520) assert.deepEqual(officer.gear, [37, 72]);
    else if (id === 523) assert.deepEqual(officer.gear, [37, 74]);
    else if (id === 525) assert.deepEqual(officer.gear, [38, 28]);
    else assert.equal(officer.armor, armor, `officer ${id} armor`);
    assert.deepEqual([officer.appear, officer.year, officer.level, officer.soldiers, officer.gender],
      ['initial', id === 333 ? 190 : 189, 8, 1000, 'female'], `officer ${id} starts in the roster`);
  }
});

test('test-pack city edits preserve all eight placements and their regional rules', () => {
  const { data: map, errors } = merge(MAP_PACK);
  assert.deepEqual(errors, []);
  assert.equal(map.cities.length, 68);
  const expected = {
    '丸都山': { position: [127.0486, 45.1634], calamity: 'snow' },
    '沃沮': { position: [132.8664, 43.9035], calamity: 'snow' },
    '那霸': { position: [127.8815, 26.4752], calamity: 'flood', forced: true },
    '投马': { position: [143.98, 43.383], calamity: 'snow', forced: true },
    '伊都': { position: [139.8342, 36.6958], calamity: 'flood', forced: true },
    '银月城': { position: [102.39, 42.8326], forced: true },
    '幽暗城': { position: [101.5659, 20.5], forced: true },
  };
  for (const [name, rule] of Object.entries(expected)) {
    const c = map.cities.find((item) => item.name === name);
    assert.deepEqual([c.lon, c.lat], rule.position, `${name} position`);
    assert.equal(c.ignoreTerrainConflicts ?? false, rule.forced ?? false, `${name} terrain policy`);
    for (const kind of ['drought', 'flood', 'snow']) {
      assert.equal(map.rules[`${kind}_cities`]?.includes(c.id) ?? false, rule.calamity === kind, `${name} ${kind} pool`);
    }
  }
});

test('loading a save puts the new ruler ahead of the former ruler in his city', () => {
  const { data: map, errors } = merge(MAP_PACK);
  assert.deepEqual(errors, []);
  G.setData(structuredClone(map));
  try {
    const faction = map.factions.find((item) => item.name === '孙坚');
    const formerRuler = map.officers.find((item) => item.name === '孙策').id;
    const game = G.newGame(faction.id, 1, 73);
    const city = game.cities.find((item) => item.faction === faction.id && item.officers.includes(faction.ruler));
    assert.equal(city.officers[0], faction.ruler, 'fresh starts already place the ruler first');

    city.officers = [formerRuler, ...city.officers.filter((id) => id !== formerRuler)];
    assert.equal(city.officers[0], formerRuler, 'reproduces a saved roster from before the ruler changed');
    const upgraded = G.upgrade(game);
    assert.equal(upgraded?.cities[city.id].officers[0], faction.ruler);
  } finally { G.setData(structuredClone(BASE)); }
});

test('the 1.1 map-test save with 500 officers upgrades to the 1.2 officer roster', () => {
  const { data: map, errors } = merge(MAP_PACK);
  assert.deepEqual(errors, []);
  G.setData(structuredClone(map));
  try {
    const current = G.newGame(0, 1, 73);
    const old = structuredClone(current);
    const oldCount = 500;
    const oldFactionCount = 34;
    assert.ok(current.officers.length > oldCount);
    assert.equal(current.factions.length, oldFactionCount + 3);
    old.pack.version = '1.1';
    old.officers = old.officers.slice(0, oldCount);
    old.factions = old.factions.slice(0, oldFactionCount);
    old.aiCursor = old.aiCursor.slice(0, oldFactionCount);
    for (const faction of old.factions) faction.alliance = faction.alliance.slice(0, oldFactionCount);
    for (const city of old.cities) {
      city.officers = city.officers.filter((id) => id < oldCount);
      if (city.faction >= oldFactionCount) city.faction = G.NONE;
    }

    const migrated = G.upgrade(old);
    assert.ok(migrated);
    assert.equal(migrated.officers.length, current.officers.length);
    assert.deepEqual(migrated.officers.slice(oldCount).map((officer) => officer.id), current.officers.slice(oldCount).map((officer) => officer.id));
    assert.equal(migrated.factions.length, current.factions.length);
    assert.equal(migrated.aiCursor.length, current.aiCursor.length);
    assert.ok(migrated.factions.every((f) => f.alliance.length === migrated.factions.length));
    assert.ok(migrated.cities.every((city) => city.faction === G.NONE || !!migrated.factions[city.faction]));
    for (const city of migrated.cities) G.factionName(migrated, city.faction);
    assert.equal(migrated.pack.version, map.pack.version);

    const truncated = structuredClone(current);
    truncated.officers = truncated.officers.slice(0, oldCount);
    assert.equal(G.upgrade(truncated), null, 'a truncated record from the current pack version is still rejected');
  } finally { G.setData(structuredClone(BASE)); }
});

test('a 1.10 save keeps its existing officers and does not duplicate them into the new city', () => {
  const { data: map, errors } = merge(MAP_PACK);
  assert.deepEqual(errors, []);
  G.setData(structuredClone(map));
  try {
    G.setHiddenFactionUnlocked(true);
    const old = G.newGame(35, 1, 74);
    old.pack.version = '1.10';
    old.cities.pop();
    for (const key of ['last', 'flood', 'snow']) old.disasterHistory[key].pop();
    old.disasterHistory.lastKind.pop();
    old.factions.pop();
    old.aiCursor.pop();
    for (const faction of old.factions) faction.alliance.pop();
    old.factions[35].ruler = 520;
    old.factions[35].city = 65;
    old.cities[65].officers = Array.from({ length: 17 }, (_, i) => 520 + i);
    for (const id of old.cities[65].officers) {
      old.officers[id].status = G.SERVING;
      old.officers[id].loc = 65;
    }
    const officersBefore = structuredClone(old.officers);

    const migrated = G.upgrade(old);
    assert.ok(migrated);
    assert.deepEqual(migrated.officers, officersBefore);
    assert.deepEqual(migrated.cities[65].officers, Array.from({ length: 17 }, (_, i) => 520 + i));
    assert.equal(migrated.cities[66].faction, G.NONE);
    assert.deepEqual(migrated.cities[66].officers, []);
    assert.equal(migrated.factions[35].ruler, 520);
    assert.equal(migrated.factions[36].ruler, null);
    const placed = migrated.cities.flatMap((city) => city.officers);
    assert.equal(new Set(placed).size, placed.length, 'no officer is listed in two cities');
  } finally { G.setData(structuredClone(BASE)); }
});

test('the frontier pack syncs its new cities, roads, disasters, and battle facilities', () => {
  const { data: map, errors } = merge(EXPANSION);
  assert.deepEqual(errors, []);
  assert.equal(map.cities.length, 50);
  const city = (name) => map.cities.find((item) => item.name === name);
  const facilities = (weapons, school, market, hospital) => ({ weapons, school, market, hospital });
  const added = {
    '丸都山': { like: '西安阳', tier: 'major', position: [127.0486, 45.1634], calamity: 'snow', facilities: facilities(true, true, true, true) },
    '沃沮': { like: '辽东', tier: 'county', position: [133.0358, 43.6537], calamity: 'snow', facilities: facilities(true, false, true, true) },
    '那霸': { like: '建安', tier: 'county', position: [127.8815, 26.4752], calamity: 'flood', forced: true, facilities: facilities(false, false, true, true) },
    '投马': { like: '建安', tier: 'major', position: [143.98, 43.383], calamity: 'snow', forced: true, facilities: facilities(true, true, true, true) },
    '伊都': { like: '建安', tier: 'county', position: [139.8342, 36.6958], calamity: 'flood', forced: true, facilities: facilities(true, false, true, true) },
    '银月城': { like: '建业', tier: 'major', position: [140.5, 25.34], forced: true, stats: [500, 500, 500, 70], facilities: facilities(true, true, true, true) },
  };
  for (const [name, expected] of Object.entries(added)) {
    const c = city(name), templateId = BASE.cities.find((baseCity) => baseCity.name === expected.like).id;
    assert.ok(c, `${name} exists`);
    assert.deepEqual([c.lon, c.lat], expected.position, `${name} keeps the edited position`);
    if (name === '那霸') assert.equal(map.factions[c.faction].name, '琉球');
    else if (name === '银月城') assert.equal(map.factions[c.faction].name, '暗夜精灵');
    else if (name === '幽暗城') assert.equal(map.factions[c.faction].name, '遗忘者');
    else assert.equal(c.faction, G.NONE, `${name} starts unowned`);
    assert.equal(c.tier, expected.tier);
    assert.equal(c.ignoreTerrainConflicts ?? false, expected.forced ?? false);
    assert.deepEqual(c.facilities, expected.facilities);
    if (expected.ambience) assert.deepEqual(c.ambience, expected.ambience);
    if (expected.stats) assert.deepEqual([c.pop, c.land, c.industry, c.gov], expected.stats);
    assert.deepEqual(map.maps[c.id], BASE.maps[templateId], `${name} battlefield layout`);
    assert.deepEqual(map.deploy[String(c.id)], BASE.deploy[String(templateId)], `${name} formation`);
    assertFieldFacilities(c, map.villages[String(c.id)]);
    for (const kind of ['drought', 'flood', 'snow']) {
      assert.equal(map.rules[`${kind}_cities`]?.includes(c.id) ?? false, expected.calamity === kind, `${name} ${kind} pool`);
    }
  }
  for (const [from, to] of [
    ['丸都山', '沃沮'], ['丸都山', '国内城'], ['沃沮', '国内城'], ['那霸', '夷州'], ['那霸', '筑紫'],
    ['投马', '伊都'], ['伊都', '狗奴'], ['吕宋', '南海'], ['银月城', '河湟'], ['银月城', '单于庭'], ['银月城', '西凉'],
    ['幽暗城', '滇池'], ['幽暗城', '交趾'],
  ]) {
    assert.ok(city(from).roads.includes(city(to).id), `${from} connects to ${to}`);
    assert.ok(city(to).roads.includes(city(from).id), `${to} connects to ${from}`);
  }
  assert.deepEqual([city('南海').lon, city('南海').lat], [113.3067, 23.3771]);
});

test('all added factions remain selectable and in turn order beyond sixteen', async () => {
  const pack = structuredClone(MAP_PACK);
  delete pack['terrain-layout'];
  pack.meta.id = 'dynamic-test-pack';
  const extraCities = pack.cities.add.filter((city) => city.faction == null).slice(0, 3).map((city) => city.name);
  const colors = [['#112233', '#223344'], ['#334455', '#445566'], ['#556677', '#667788']];
  extraCities.forEach((cityName, i) => {
    const name = `扩展势力${i + 1}`, ruler = `扩展君主${i + 1}`;
    pack.cities.add.find((city) => city.name === cityName).faction = name;
    pack.factions.add.push({ name, ruler, like: '曹操', colors: { flag: colors[i][0], land: colors[i][1] } });
    pack.officers.add.push({ name: ruler, like: '曹操', city: cityName });
  });
  const { data: D, errors } = merge(pack);
  assert.deepEqual(errors, []);
  G.setData(structuredClone(D));
  try {
    const added = D.factions.slice(8);
    assert.equal(added.length, D.factions.length - 8);
    assert.deepEqual(G.startingRulers().slice(7), added.map((f) => f.id));
    assert.ok(D.rules.turn_orders.every((row) => row.length === D.factions.length - 1 && row.includes(added.at(-1).id)));
    const g = G.newGame(added.at(-1).id, 0, 31);
    assert.equal(g.aiCursor.length, D.factions.length);
    const playerGame = G.newGame(8, 0, 32), polled = [];
    const io = {
      event: async () => {},
      chooseHeir: async (f) => G.autoHeir(playerGame, f),
      playerTurn: async () => { playerGame.endTurn = true; },
      aiTurn: async (f) => { polled.push(f); if (f === added.at(-1).id) throw playerGame; },
    };
    try { await G.run(playerGame, io); } catch (error) { if (error !== playerGame) throw error; }
    assert.ok(polled.includes(added.at(-1).id), 'the post-player AI rotation reaches the last added faction');
  } finally { G.setData(structuredClone(BASE)); }
});

test('friendly officers can move to any owned city, but empty cities still require a road', () => {
  G.setData(structuredClone(BASE));
  try {
    const g = G.newGame(4, 1, 1), ruler = g.factions[g.player].ruler;
    for (const city of g.cities) city.officers = city.officers.filter((id) => id !== ruler);
    g.cities[0].faction = g.player; g.cities[0].officers = [ruler];
    g.cities[29].faction = g.player; g.cities[29].officers = [];
    assert.ok(!BASE.cities[0].roads.includes(29), 'the destination is not adjacent');
    assert.equal(G.moveOfficers(g, 0, 29, [ruler]).ok, true);
    assert.deepEqual(g.cities[29].officers, [ruler]);
    assert.equal(g.factions[g.player].city, 29);

    g.cities[0].faction = G.NONE;
    assert.equal(G.moveOfficers(g, 29, 0, [ruler]).ok, false, 'a distant empty city is not a valid target');
  } finally { G.setData(structuredClone(BASE)); }
});

test('omitted new-officer debut, equipment, and troop type use the standard defaults', () => {
  const { data: D, errors } = merge(FIX);
  assert.deepEqual(errors, []);
  const officer = D.officers[BASE.officers.length];
  const like = BASE.officers.find((o) => o.name === '孙策');
  assert.equal(officer.year, 189);
  assert.equal(D.equipment[officer.weapon].name, '飞剑');
  assert.equal(D.equipment[24 + officer.armor].name, '兜');
  assert.equal(officer.army, '平');
  assert.notEqual(like.weapon, officer.weapon);
  assert.notEqual(like.armor, officer.armor);
  assert.notEqual(like.army, officer.army);
});

test('new officers without legacy like templates must provide their own stats', () => {
  const { errors } = merge(EXPANSION);
  assert.deepEqual(errors, []);
  const incomplete = structuredClone(EXPANSION);
  delete incomplete.officers.add[0].hp;
  const result = merge(incomplete);
  assert.equal(result.data, null);
  assert.ok(result.errors.some((error) => error.includes('hp 必填：未使用 like 属性模板时需显式提供')));
});

test('hidden officers keep their IDs without entering any appearance queue', () => {
  const pack = structuredClone(FIX);
  const hiddenIndex = pack.officers.add.length;
  pack.officers.add.push({ name: '隐藏测试武将', like: '孙策', appear: 'hidden' });
  const { data, errors } = merge(pack);
  assert.deepEqual(errors, []);
  const id = BASE.officers.length + hiddenIndex;
  assert.equal(data.officers[id].appear, 'hidden');
  assert.equal(data.officers[id].city, null);
  assert.equal(data.officers[id].faction, null);
  assert.ok(Object.values(data.search_table).every((ids) => !ids.includes(id)));
  assert.ok(Object.values(data.join_table).every((ids) => !ids.includes(id)));
  try {
    G.setData(structuredClone(data));
    const game = G.newGame(0, 1, 1);
    assert.equal(game.officers[id].status, G.UNAPPEARED);
    assert.equal(game.officers[id].loc, null);
    assert.deepEqual(G.debutInfo(id), { year: data.officers[id].year, prefer: null, kind: 'hidden' });
  } finally { G.setData(structuredClone(BASE)); }
});

test('officer additions accept canonical search and automatic_faction appearances with numeric factions', () => {
  const pack = structuredClone(FIX);
  const firstId = BASE.officers.length + pack.officers.add.length;
  pack.officers.add.push(
    {
      name: '搜索测试武将', hp: 50, war: 40, int: 60, loyalty: 70, virtue: 80, exp: 0, level: 1, soldiers: 0,
      death: 255, gender: 'female', weapon: 1, armor: 2, army: '平', year: 190, city: 0, appear: 'search',
    },
    {
      name: '自动出仕测试武将', hp: 50, war: 40, int: 60, loyalty: 70, virtue: 80, exp: 0, level: 1, soldiers: 0,
      death: 255, gender: 'female', weapon: 1, armor: 2, army: '平', year: 190, appear: 'automatic_faction', faction: 4,
    },
  );
  const { data, errors } = merge(pack);
  assert.deepEqual(errors, []);
  const searchOfficer = data.officers[firstId], joinOfficer = data.officers[firstId + 1];
  assert.equal(searchOfficer.appear, 'search_city');
  assert.ok(data.search_table[String(searchOfficer.city)].includes(searchOfficer.id));
  assert.equal(joinOfficer.appear, 'automatic_faction');
  assert.equal(joinOfficer.faction, 4);
  assert.ok(data.join_table['4'].includes(joinOfficer.id));
});

test('the unpack expansion merges with battlefield facilities matching each city', () => {
  const { data: D, errors } = merge(EXPANSION);
  assert.deepEqual(errors, []);
  assert.ok(EXPANSION.officers.add.every((o) => !Object.hasOwn(o, 'like')), 'expansion officers store their stats directly');
  const sample = EXPANSION.officers.add.find((o) => o.exp > 0);
  assert.ok(sample);
  assert.equal(D.officers[BASE.officers.length + EXPANSION.officers.add.indexOf(sample)].exp, sample.exp);
  assert.equal(D.cities.length, 50);
  assert.deepEqual(D.cities.slice(37).map((c) => c.name), ['筑紫', '邪马台', '乐浪', '带方', '狗奴', '吕宋', '国内城', '丸都山', '沃沮', '那霸', '投马', '伊都', '银月城']);
  for (const c of D.cities.slice(37)) {
    assert.deepEqual(D.maps[c.id], BASE.maps[c.like], `${c.name} borrows its template battle layout`);
    assert.deepEqual(D.deploy[String(c.id)], BASE.deploy[String(c.like)], `${c.name} borrows its template formations`);
    assertFieldFacilities(c, D.villages[String(c.id)]);
  }
  const yamatai = D.cities.find((c) => c.name === '邪马台'), dogu = D.cities.find((c) => c.name === '狗奴');
  assert.deepEqual(D.maps[dogu.id], D.maps[yamatai.id]);
  assert.deepEqual(D.deploy[String(dogu.id)], D.deploy[String(yamatai.id)]);
  assert.ok(dogu.roads.includes(yamatai.id));
  const domestic = D.cities.find((c) => c.name === '国内城');
  assert.ok(domestic.roads.includes(D.cities.find((c) => c.name === '乐浪').id));
  assert.ok(D.rules.snow_cities.includes(domestic.id));
  const tsukushi = D.cities.find((c) => c.name === '筑紫');
  assert.deepEqual([tsukushi.lon, tsukushi.lat], [130.6, 33.4]);
  assert.deepEqual(tsukushi.terrain, { flat_radius: 0.42, blend_radius: 0.2, ground_fill: 'seasonal' });
  assert.equal(tsukushi.style, 'japan');
  const bandang = D.cities.find((c) => c.name === '带方');
  assert.deepEqual([bandang.lon, bandang.lat], [126.86, 34.92]);
  assert.deepEqual(bandang.terrain, { flat_radius: 0.42, blend_radius: 0.2, ground_fill: 'seasonal' });
  assert.equal(bandang.style, 'korea');
  assert.deepEqual([D.cities.find((c) => c.name === '邪马台').lon, D.cities.find((c) => c.name === '邪马台').lat], [135.66, 34.02]);
  assert.equal(D.cities.find((c) => c.name === '邪马台').tier, 'major');
  assert.deepEqual([dogu.lon, dogu.lat], [137.5, 35.5]);
  assert.equal(dogu.style, 'japan');
  assert.equal(dogu.terrain.ground_fill, 'seasonal');
  for (const name of ['仇池']) {
    const city = D.cities.find((c) => c.name === name);
    assert.equal(city.terrain.ground_fill, 'seasonal', `${name} fills its black shadow with seasonal land`);
  }
  for (const name of ['邪马台', '狗奴', '带方', '筑紫']) {
    const city = D.cities.find((c) => c.name === name);
    assert.equal(city.terrain.clear_mountains, undefined, `${name} keeps restored mountain pieces`);
  }
  for (const [from, to] of [['狗奴', '邪马台'], ['邪马台', '筑紫'], ['筑紫', '带方'], ['带方', '乐浪'], ['乐浪', '辽东']]) {
    const a = D.cities.find((c) => c.name === from), b = D.cities.find((c) => c.name === to);
    assert.ok(a.roads.includes(b.id), `${from} can attack ${to}`);
    assert.ok(b.roads.includes(a.id), `${to} can attack ${from}`);
  }
  assert.ok(D.rules.flood_cities.includes(dogu.id));
  const fullyEquipped = ['筑紫', '邪马台', '狗奴', '国内城', '乐浪', '带方'];
  for (const name of fullyEquipped) {
    const city = D.cities.find((c) => c.name === name);
    assert.deepEqual(city.facilities, { weapons: true, school: true, market: true, hospital: true }, `${name} city facilities`);
    assert.ok(city.rice_rate[0] > 0 && city.rice_rate[1] > 0, `${name} market has working rates`);
    assert.deepEqual(D.villages[String(city.id)].map((v) => v.kind).sort(), ['病院', '武器店', '米店'].sort(), `${name} battlefield facilities`);
  }
  assert.equal(D.cities.find((c) => c.name === '邪马台').style, 'japan');
  for (const name of ['国内城', '乐浪']) assert.equal(D.cities.find((c) => c.name === name).style, 'korea');
  assert.equal(D.factions.length, 22);
  assert.equal(D.officers.length, 516);
  for (const name of ['辽东', '筑紫', '邪马台', '乐浪', '带方', '狗奴', '吕宋']) {
    const city = D.cities.find((c) => c.name === name);
    const house = EXPANSION.factions.find((f) => f.name === D.factions[city.faction].name);
    const ruler = D.officers.find((o) => o.name === house.ruler).id;
    const initial = EXPANSION.officers.add.flatMap((o, i) =>
      (o.appear ?? 'initial') === 'initial' && o.city === name ? [BASE.officers.length + i] : []);
    const expected = initial.includes(ruler) ? [ruler, ...initial.filter((id) => id !== ruler)] : initial;
    assert.deepEqual(city.officers, expected, `${name} starting officers`);
  }
  assert.deepEqual(D.factions.slice(15).map((f) => [f.id, f.name, D.officers[f.ruler].name]), [
    [15, '狗奴', '卑弥弓呼'], [16, '邪马台', '卑弥彦'], [17, '筑紫', '难升米'], [18, '公孙氏', '公孙度'],
    [19, '吕宋', '吉吉'], [20, '高句丽', '高句丽王故国川'], [21, '琉球', '尚巴津'],
  ]);
  assert.deepEqual([D.officers[290].hp, D.officers[290].war, D.officers[290].int, D.officers[290].virtue, D.officers[290].loyalty], [58, 42, 66, 74, 78]);
  assert.deepEqual([D.officers[295].hp, D.officers[295].war, D.officers[295].int, D.officers[295].virtue, D.officers[295].loyalty], [72, 88, 58, 36, 72]);
  assert.deepEqual([D.officers[297].hp, D.officers[297].war, D.officers[297].int, D.officers[297].virtue, D.officers[297].loyalty], [70, 62, 88, 42, 76]);
  assert.deepEqual(D.pack.boards, ['north', 'japan']);
  assert.deepEqual(D.cities[0].ambience, ['ocean'], 'Liaodong has the coastal sound');
  for (const name of ['筑紫', '邪马台', '乐浪', '带方', '狗奴']) {
    assert.deepEqual(D.cities.find((c) => c.name === name).ambience, ['ocean'], `${name} uses the coastal sound`);
  }
  assert.deepEqual(D.cities.find((c) => c.name === '乌丸山').ambience, ['wind']);
  assert.equal(D.cities.find((c) => c.name === '乌丸山').seasonalLatitude, 41.27);
  assert.deepEqual(D.cities.find((c) => c.name === '仇池').terrain, { flat_radius: 0.42, blend_radius: 0.2, ground_fill: 'seasonal' });
  assert.ok(D.officers.slice(237).some((o) => o.gender === 'female'));
  assert.ok(D.officers.slice(237).some((o) => o.fictional));
  assert.ok(D.officers.slice(237).some((o) => o.level === 9));
  assert.deepEqual(D.officers.slice(237, 287).map((o) => o.art), Array.from({ length: 50 }, (_, i) => i + 237));
  const additions = D.officers.slice(287, 301);
  assert.deepEqual(additions.map((o) => o.name), [
    '曹节', '大乔', '貂蝉', '董白', '关银屏', '吕玲绮', '孙尚香', '小乔', '张楚', '张春华', '张宁', '张星彩', '甄宓', '黄月英',
  ]);
  assert.ok(additions.every((o, i) => o.id === i + 287 && o.gender === 'female'));
  assert.deepEqual(additions.map((o) => o.art), Array.from({ length: 14 }, (_, i) => i + 287));
  for (const [name, faction] of Object.entries({
    曹节: 2, 大乔: 3, 貂蝉: 0, 董白: 0, 关银屏: 4, 吕玲绮: 0, 孙尚香: 3, 小乔: 3, 张春华: 2, 张星彩: 4, 甄宓: 1, 黄月英: 4,
  })) {
    const officer = additions.find((o) => o.name === name);
    assert.equal(officer.appear, 'automatic_faction', `${name} joins their associated faction`);
    assert.equal(officer.faction, faction, `${name}'s faction`);
  }
  for (const name of ['张楚', '张宁']) {
    const officer = additions.find((o) => o.name === name);
    assert.equal(officer.appear, 'search_city');
    assert.equal(officer.city, 3, `${name} appears in 青州`);
  }
  for (const f of D.factions.filter((f) => f.id >= 9 && f.id <= 14)) {
    assert.equal(D.officers[f.ruler].faction, f.id, `${f.name}'s initial ruler inherits the city's faction`);
  }
  const newOfficers = D.officers.slice(301, 345);
  assert.deepEqual(newOfficers.map((o) => o.name), [
    '卑弥弓呼', '狗古智卑狗', '古支', '智奴', '卑斯', '弓支', '狗弥', '支古', '卑弥琉',
    '卑弥彦', '伊邪', '弥奴', '佐支', '都弥', '斯奴', '与弥', '卑弥奈',
    '难升米', '都市牛利', '载斯', '乌越', '伊奴', '伊都', '多利', '支弥', '壹与',
    '公孙度', '柳毅', '王遵', '张敞', '崔朔', '鲜于嗣', '王婉', '优婵', '俊英', '苏婳', '臣智',
    '吉吉', '达古', '卡扬', '凌波', '苏洛', '马努', '伊洛',
  ]);
  assert.ok(newOfficers.every((o, i) => o.id === i + 301 && o.art === o.id));
  assert.deepEqual([newOfficers[0].birth, newOfficers[8].birth, newOfficers[9].birth], [166, 184, 172]);
  const goguryeo = D.officers.slice(345, 355);
  assert.deepEqual(goguryeo.map((o) => [o.id, o.name]), [
    [345, '高句丽王故国川'], [346, '伊夷模'], [347, '罽须'], [348, '优居'], [349, '于氏'],
    [350, '于罗'], [351, '乙巴素'], [352, '拔奇'], [353, '然人'], [354, '召娘'],
  ]);
  assert.deepEqual([goguryeo[0].hp, goguryeo[0].war, goguryeo[0].int, goguryeo[0].virtue, goguryeo[0].loyalty], [84, 78, 72, 76, 95]);
  assert.deepEqual([goguryeo[1].hp, goguryeo[1].war, goguryeo[1].int, goguryeo[1].virtue, goguryeo[1].loyalty], [88, 82, 65, 64, 94]);
  assert.ok(goguryeo.slice(0, 5).every((o) => o.appear === 'initial' && o.city === domestic.id));
  assert.deepEqual(goguryeo.slice(5).map((o) => [o.year, o.appear]), [[190, 'search_city'], [191, 'search_city'], [192, 'search_city'], [193, 'search_city'], [191, 'search_city']]);
  assert.deepEqual(D.succession['20'], [346]);
  assert.equal(D.officers[345].death, 197);
  assert.deepEqual(D.officers.slice(355).map((o) => [o.id, o.name]), MAP_PACK.officers.add.slice(118).map((o, i) => [BASE.officers.length + 118 + i, o.name]));
  assert.equal(D.cities[domestic.id].faction, 20);
  assert.ok(D.rules.turn_orders.every((row) => row.includes(20)));
});

test('city ambience and climate fields are validated and copied from pack data', () => {
  const tagged = edit((p) => {
    p.cities.add[0].ambience = ['ocean', 'stream'];
    p.cities.add[0].seasonal_latitude = 42.5;
  });
  assert.deepEqual(tagged.errors, []);
  assert.deepEqual(tagged.data.cities[30].ambience, ['ocean', 'stream']);
  assert.equal(tagged.data.cities[30].seasonalLatitude, 42.5);
  assert.ok(edit((p) => { p.cities.add[0].ambience = ['unknown']; }).errors.some((e) => e.includes('ambience 应为')));
  assert.ok(edit((p) => { p.cities.add[0].seasonal_latitude = 91; }).errors.some((e) => e.includes('seasonal_latitude 应为')));
});

test('city BGM tracks are validated and copied from added and edited city data', () => {
  const tuned = edit((p) => {
    p.cities.add[0].bgm = 34;
    p.cities.edit.push({ city: '洛阳', bgm: 27 });
  });
  assert.deepEqual(tuned.errors, []);
  assert.equal(tuned.data.cities[30].bgm, 34);
  assert.equal(tuned.data.cities[BASE.cities.find((city) => city.name === '洛阳').id].bgm, 27);
  assert.ok(edit((p) => { p.cities.add[0].bgm = 0; }).errors.some((e) => e.includes('bgm 应为')));
});

test('city terrain settings are validated and copied for added and edited cities', () => {
  const terrain = { flat_radius: 0.42, blend_radius: 0.8, ground_fill: 'seasonal' };
  const merged = edit((p) => {
    p.cities.add[0].terrain = terrain;
    p.cities.edit.push({ city: '洛阳', terrain });
  });
  assert.deepEqual(merged.errors, []);
  assert.deepEqual(merged.data.cities[30].terrain, terrain);
  assert.deepEqual(merged.data.cities[BASE.cities.find((city) => city.name === '洛阳').id].terrain, terrain);
  const missingRadii = edit((p) => {
    p.cities.edit.push({ city: '洛阳', terrain: { ground_fill: 'seasonal' } });
  });
  assert.ok(missingRadii.errors.some((e) => e.includes('flat_radius 和 blend_radius')));
  const unsupportedFill = edit((p) => {
    p.cities.edit.push({ city: '洛阳', terrain: { flat_radius: 0.42, blend_radius: 0.8, ground_fill: 'solid' } });
  });
  assert.ok(unsupportedFill.errors.some((e) => e.includes('ground_fill 只能是 seasonal')));
  assert.ok(edit((p) => {
    p.cities.edit.push({ city: '洛阳', terrain: { flat_radius: 0.02, blend_radius: 0.8 } });
  }).errors.some((e) => e.includes('terrain.flat_radius')));
});

test('moved cities have seasonal ground fill at their current seats', () => {
  const data = merge(MAP_PACK).data;
  const fillCities = ['长安', '洛阳', '许昌', '邺', '武陵', '长沙', '交趾', '建宁', '安定', '晋阳', '小沛'];
  const terrain = { flat_radius: 0.42, blend_radius: 0.8, ground_fill: 'seasonal' };
  for (const name of fillCities) {
    assert.deepEqual(data.cities.find((c) => c.name === name)?.terrain, terrain, `${name} gets seasonal ground fill`);
  }
  assert.equal(data.cities.find((c) => c.name === '永昌')?.terrain, undefined, 'Yongchang terrain override is rolled back');
  const henei = data.cities.find((c) => c.name === '河内');
  assert.deepEqual(henei.terrain, terrain);
  const ye = data.cities.find((c) => c.name === '邺');
  assert.deepEqual(ye.terrain, terrain);
  const ground = fs.readFileSync(`${MVP}src/sandtable.js`, 'utf8');
  assert.match(ground, /const groundFillCities = \(opts\.cities \?\? \[\]\)\.filter/);
  assert.match(ground, /float coverage = 1\. - smoothstep\(fillRadius \* \.55, fillRadius, cityDistance\)/);
  const fullCoreCities = ground.match(/const FULL_CORE_GROUND_FILL_CITIES = new Set\(\[([\s\S]*?)\]\);/);
  assert.ok(fullCoreCities, 'full-core ground-fill cities are explicitly scoped');
  assert.deepEqual([...fullCoreCities[1].matchAll(/'([^']+)'/g)].map(([, name]) => name).sort(), fillCities.slice().sort());
  assert.match(ground, /const GROUND_FILL_RADIUS_SCALES = new Map\(\[\['长沙', 1\.35\], \['邺', 1\.8\]\]\)/);
  assert.match(ground, /GROUND_FILL_RADIUS_SCALES\.get\(c\.name\) \?\? 1/);
  assert.match(ground, /float fillRadius = fill\.z \* max\(fill\.w, 1\.\)/);
  assert.match(ground, /fullCoreCoverage = step\(\.5, fill\.w\) \* \(1\. - smoothstep\(fillRadius \* \.55, fillRadius \* \.75, cityDistance\)\)/);
  assert.match(ground, /clearMeadow \*= mix\(irregularFill, 1\., fullCoreCoverage\)/);
  assert.match(ground, /candidateMask = texture2D\(uMask/);
  assert.match(ground, /fillTexture = texture2D\(map, donorUv\)\.rgb/);
  assert.match(ground, /msk = mix\(msk, vec4\(1\., 0\., 0\., msk\.a\), clearMeadow\)/);
  assert.match(ground, /L\.r = max\(L\.r, clearMeadow \* \.45\)/);
  assert.doesNotMatch(ground, /groundFillRadius|formerSeat|darkShadow/);
});

test('displaced baked city shadows are filled at their original 3D seats', () => {
  const flat = json('assets/ai/sandtable/flat/board.json'), baked = json('assets/ai/sandtable/board/board.json');
  for (const site of DISPLACED_TOWN_SITES) {
    const pictureCity = flat.cities[site.cityId];
    assert.ok(Math.hypot(pictureCity.cx - site.x, pictureCity.cy - site.y) < 12, `site ${site.cityId} matches its flat-map pixel`);
  }
  assert.deepEqual(displacedGroundFills(baked), DISPLACED_TOWN_SITES.map(({ cityId, worldRadius, maxElevationDelta }) => {
    const city = baked.cities[cityId];
    const fill = [city.x, city.z, worldRadius, 1];
    if (maxElevationDelta) fill.push(city.y, maxElevationDelta);
    return fill;
  }));
  const ground = fs.readFileSync(`${MVP}src/sandtable.js`, 'utf8');
  assert.match(ground, /if \(S\.dir\) groundFillCities\.push\(\.\.\.displacedGroundFills\(meta\)\)/);
});

test('custom ground fills are bounded, reversible, and map to the baked ground', () => {
  const flat = json('assets/ai/sandtable/flat/board.json'), baked = json('assets/ai/sandtable/board/board.json');
  const projection = fitFlatProjection(baked, flat, () => 0, 0);
  const seat = flat.cities[26], mapped = projection.groundAt(seat.cx, seat.cy);
  const back = projection.project(mapped.x, mapped.y, mapped.z);
  assert.ok(Math.hypot(back[0] - seat.cx, back[1] - seat.cy) < 0.01);
  const fill = worldFillAtPixel(projection.groundAt, seat.cx, seat.cy, 120);
  assert.ok(fill.radius > 0 && Number.isFinite(fill.y));

  const startVersion = getRuntimeGroundFillVersion();
  try {
    for (let i = 0; i < MAX_RUNTIME_GROUND_FILLS; i++) {
      addRuntimeGroundFill({ x: 100 + i, y: 100, radius: 120, world: { x: 1, y: 0, z: 2, radius: 0.5 } });
    }
    assert.equal(getRuntimeGroundFills().length, MAX_RUNTIME_GROUND_FILLS);
    assert.throws(() => addRuntimeGroundFill({ x: 100, y: 100, radius: 120, world: { x: 1, y: 0, z: 2, radius: 0.5 } }), /At most/);
    assert.equal(undoRuntimeGroundFill().x, 107);
    assert.equal(undoRuntimeGroundFill().x, 106);
  } finally {
    while (undoRuntimeGroundFill()) {}
  }
  assert.equal(getRuntimeGroundFills().length, 0);
  assert.equal(getRuntimeGroundFillVersion(), startVersion + MAX_RUNTIME_GROUND_FILLS * 2);
});

test('saved ground fills restore atomically and can be cleared', () => {
  const initial = getRuntimeGroundFills();
  const fill = { x: 200, y: 300, radius: 40, world: { x: 2, y: 0, z: 3, radius: 0.4 } };
  try {
    restoreRuntimeGroundFills([fill]);
    assert.deepEqual(getRuntimeGroundFills(), [fill]);
    assert.throws(() => restoreRuntimeGroundFills([fill, { x: -1 }]), /Invalid custom ground fill/);
    assert.deepEqual(getRuntimeGroundFills(), [fill]);
    restoreRuntimeGroundFills([]);
    assert.deepEqual(getRuntimeGroundFills(), []);
  } finally { restoreRuntimeGroundFills(initial); }
});

test('strategy shell refreshes current maps when a custom fill is applied or undone', async () => {
  const refreshed = [];
  let failNextRefresh = false;
  const map = {
    flat: false, month: 2,
    mapPixelToWorld: async (x, y, radius) => ({ x: x / 100, y: 1, z: y / 100, radius: radius / 100, maxElevationDelta: 0.12 }),
    refreshGroundFills: () => {
      if (failNextRefresh) { failNextRefresh = false; throw new Error('refresh failed'); }
      refreshed.push('3d');
    },
  };
  const strategy = await createStrategyShell({ flat: async () => ({}), load3d: async () => map, ctx: {}, start: '3d' });
  try {
    const fill = await strategy.addRegionFill(500, 600, 120);
    assert.equal(getRuntimeGroundFills().length, 1);
    assert.deepEqual(refreshed, ['3d']);
    assert.equal(strategy.undoRegionFill(), fill);
    assert.equal(getRuntimeGroundFills().length, 0);
    assert.deepEqual(refreshed, ['3d', '3d']);
    failNextRefresh = true;
    await assert.rejects(strategy.addRegionFill(500, 600, 120), /refresh failed/);
    assert.equal(getRuntimeGroundFills().length, 0);
    assert.deepEqual(refreshed, ['3d', '3d', '3d']);
  } finally {
    while (undoRuntimeGroundFill()) {}
  }
});

test('the mountain-adjacent displaced fill expands while masking steep 3D terrain', () => {
  const site = DISPLACED_TOWN_SITES.find(({ cityId }) => cityId === 26);
  assert.ok(site);
  assert.equal(site.radius, 120);
  assert.equal(json('assets/ai/sandtable/board/board.json').cities[site.cityId].tier, 'major');
  assert.ok(site.worldRadius > 0.42);
  assert.ok(site.maxElevationDelta);
  const baked = json('assets/ai/sandtable/board/board.json');
  const [GW, GH] = baked.grid, [X0, , Z0] = baked.box, [dx, dz] = baked.step, [h0, h1] = baked.h;
  const heights = fs.readFileSync(`${MVP}assets/ai/sandtable/board/height.bin`);
  const city = baked.cities[site.cityId], samples = [];
  let outerMax = -Infinity;
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const x = X0 + i * dx, z = Z0 + j * dz;
    const distance = Math.hypot(x - city.x, z - city.z);
    if (distance > site.worldRadius) continue;
    const value = heights.readUInt16LE((j * GW + i) * 2);
    const height = h0 + value / 65535 * (h1 - h0);
    if (distance <= 0.42) samples.push(height);
    outerMax = Math.max(outerMax, height);
  }
  assert.ok(Math.max(...samples) - Math.min(...samples) < 0.02, 'the unmasked core must stay on the flat ground');
  assert.ok(outerMax > city.y + site.maxElevationDelta, 'the expanded radius reaches the nearby mountain');
  const ground = fs.readFileSync(`${MVP}src/sandtable.js`, 'utf8');
  assert.match(ground, /uGroundFillElevation/);
  assert.match(ground, /smoothstep\(\.7, \.9, wn\.y\)/);
});

test('the new starting ruler is selectable and can inherit from his recorded successor', () => {
  const expansion = merge(EXPANSION).data;
  const mapPack = merge(MAP_PACK).data;
  const genericPack = merge(FIX).data;
  try {
    G.setData(structuredClone(expansion));
    const ryukyu = expansion.factions.find((faction) => faction.name === '琉球');
    assert.ok(ryukyu);
    assert.deepEqual(G.startingRulers(), [2, 4, 3, 6, 5, 0, 1, 8, 18, 19, 20, 15, 16, 17, ryukyu.id]);
    const targetCities = new Set(['丸都山', '沃沮', '伊都', '投马', '那霸']);
    const transferred = MAP_PACK.officers.add.filter((officer) => targetCities.has(officer.city));
    assert.equal(transferred.length, 26);
    for (const source of transferred) {
      const officer = expansion.officers.find((entry) => entry.name === source.name);
      assert.ok(officer, `${source.name} is present in the expansion`);
      assert.equal(officer.id, mapPack.officers.find((entry) => entry.name === source.name).id, `${source.name} keeps its test-pack ID`);
      assert.equal(expansion.cities[officer.city].name, source.city, `${source.name} starts in ${source.city}`);
    }
    const naha = expansion.cities.find((city) => city.name === '那霸');
    assert.equal(naha.faction, ryukyu.id);
    const ryukyuGame = G.newGame(ryukyu.id, 1, 33);
    assert.equal(ryukyuGame.factions[ryukyu.id].ruler, expansion.officers.find((officer) => officer.name === '尚巴津').id);
    assert.deepEqual(ryukyuGame.cities[naha.id].officers.map((id) => expansion.officers[id].name), ['尚巴津', '摩那巴', '琉戈']);
    const g = G.newGame(20, 1, 32);
    g.officers[345].status = G.DEAD;
    assert.equal(G.autoHeir(g, 20), 346);
    G.setData(structuredClone(genericPack));
    assert.deepEqual(G.startingRulers(), [2, 4, 3, 6, 5, 0, 1, 8]);
  } finally { G.setData(structuredClone(BASE)); }
});

test('the unpack expansion preserves test-pack officer IDs and hides unrelated additions', () => {
  const source = merge(MAP_PACK).data, expansion = merge(EXPANSION).data;
  assert.equal(EXPANSION.officers.add.length, MAP_PACK.officers.add.length);
  assert.deepEqual(EXPANSION.officers.add.map((officer) => officer.name), MAP_PACK.officers.add.map((officer) => officer.name));
  assert.equal(expansion.officers.length, source.officers.length);
  for (let i = 0; i < MAP_PACK.officers.add.length; i++) {
    const id = BASE.officers.length + i;
    assert.equal(expansion.officers[id].id, source.officers[id].id);
  }
  const hidden = EXPANSION.officers.add.flatMap((officer, i) => officer.appear === 'hidden'
    ? [{ officer, id: BASE.officers.length + i }] : []);
  assert.equal(hidden.length, 132);
  try {
    G.setData(structuredClone(expansion));
    const game = G.newGame(0, 1, 2);
    for (const { officer, id } of hidden) {
      assert.equal(expansion.officers[id].city, null, `${officer.name} has no starting city`);
      assert.equal(game.officers[id].status, G.UNAPPEARED, `${officer.name} does not spawn`);
      assert.equal(game.officers[id].loc, null, `${officer.name} has no location`);
      assert.equal(G.debutInfo(id).kind, 'hidden', `${officer.name} has no debut city`);
    }
  } finally { G.setData(structuredClone(BASE)); }
});

test('each kind of mistake is named', () => {
  const has = (r, s) => assert.ok(r.errors.some((e) => e.includes(s)), `${s} in ${r.errors.join(' | ')}`);
  assert.equal(edit(() => {}).data != null, true);
  has(edit((p) => { p.meta.id = 'Bad Id'; }), 'id 只能用');
  has(edit((p) => { p.meta.game = 2; }), 'game 应为 1');
  has(edit((p) => { p.cities.add[0].name = '<b>x</b>'; }), 'name 必填');
  has(edit((p) => { p.cities.add[0].name = '洛阳'; }), '城名「洛阳」重复');
  has(edit((p) => { p.cities.add[0].like = '会稽'; }), '城「会稽」不存在于原版');
  has(edit((p) => { p.cities.add[0].lon = 140; }), '落在原版沙盘之外');
  has(edit((p) => { p.cities.add[1].lon = 120.6; p.cities.add[1].lat = 29.6; }), '离会稽太近');
  has(edit((p) => { p.cities.add[0].tier = 'huge'; }), 'tier 只能是');
  assert.deepEqual(edit((p) => { p.cities.add[0].gold = 20000; }).errors, []);
  assert.deepEqual(edit((p) => { p.cities.add[0].terrain = { flat_radius: 0.4, blend_radius: 0.7, clear_mountains: true }; }).errors, []);
  has(edit((p) => { p.cities.add[0].terrain = { flat_radius: 0.02, blend_radius: 0.7 }; }), 'terrain.flat_radius');
  has(edit((p) => { p.cities.edit.push({ city: '洛阳', lon: 112 }); }), 'lon、lat 必须同时填写');
  has(edit((p) => { p.roads.push(['会稽', '会稽']); }), '同一座城');
  has(edit((p) => { p.roads.push(['会稽', '建业']); }), '已经有路');
  has(edit((p) => { p.roads.push(['会稽', '长沙城']); }), '城「长沙城」不存在');
  has(edit((p) => { p.roads = p.roads.filter((r) => !r.includes('合浦')); }), '没有道路相连：合浦');
  has(edit((p) => { p.factions[0].colors.flag = 'red'; }), 'colors 应为');
  has(edit((p) => { p.factions[0].ruler = '刘备'; }), '已是别的势力的君主');
  has(edit((p) => { p.factions[0].like = '越'; }), '不存在于原版');
  has(edit((p) => { p.officers.add[0].like = '貂蝉'; }), '武将「貂蝉」不存在');
  assert.deepEqual(edit((p) => { p.officers.add[0].art = 287; }).errors, [], 'custom art ids may include newly added officers');
  has(edit((p) => { p.officers.add[0].art = 10000; }), 'art 应为 0–9999');
  has(edit((p) => { p.officers.add[0].birth = 99; }), 'birth 应为');
  has(edit((p) => { p.officers.add[0].name = '关羽'; }), '与已有武将重复');
  has(edit((p) => { p.officers.add[2].city = '会稽'; }), '有归属却没有武将');
  has(edit((p) => { p.cities.edit.push({ city: '并州', faction: '越' }); }), '原版势力 刘备');
  has(edit((p) => { p.officers.add[0].city = '合浦'; }), '所在的合浦不属于本势力');
  has(edit((p) => { p.officers.edit.push({ officer: '曹操', year: 200 }); }), '不能改原版武将的登场年');
  has(edit((p) => { p.officers.add[4].faction = null; }), 'faction 必填');
  has(edit((p) => { p.officers.add.push(...Array.from({ length: 9 }, (_, i) => ({ name: `兵${i}`, like: '程普', city: '会稽' }))); }), '开局武将 11 人');
  has(edit((p) => { p.cities.oops = []; }), '不认识 oops');
  has(edit((p) => { p.meta.regions = ['unknown']; }), '不是已开放的官方扩展地块');
});

// A whole campaign on a pack's map, every house by the AI: no throw, and the record stays sound.
async function campaign(D, seed, player, months, observe = () => {}) {
  G.setData(structuredClone(D));
  const g = G.newGame(player, seed % 3, seed);
  const io = {
    event: async (event) => observe(event), chooseHeir: async (f) => G.autoHeir(g, f), allianceOffer: async () => true,
    war: async (war, turn) => { observe({ type: 'war', war, ...turn }); const field = new F.Field(g, war, null); while (!field.over) { for (const _ of field.aiActions(field.turn)); field.endTurn(); } W.resolveWar(g, war, field.result()); await G.checkFactions(g, io); },
    afterWar: async () => G.checkFactions(g, io),
    aiTurn: async (f) => { await A.aiTurn(g, f, io); if ((g.year - 189) * 12 + g.month >= months) throw g; },
    playerTurn: async () => { g.endTurn = true; if ((g.year - 189) * 12 + g.month >= months) throw g; },
  };
  try { await G.run(g, io); } catch (x) { if (x !== g) throw x; }
  return g;
}
test('a new city\'s building style is looks only: kept on the record when not han, and nothing else changes', () => {
  // docs/城池风格模型_方案_2026-11-22.md: the sand table and the 2D map draw it; no rule reads it, so the save format is as before.
  const plain = merge(FIX).data, styled = edit((p) => { p.cities.add[0].style = 'japan'; p.cities.add[1].style = 'han'; });
  assert.deepEqual(styled.errors, []);
  assert.equal(styled.data.cities[30].style, 'japan');
  assert.ok(!('style' in styled.data.cities[31]) && !('style' in plain.cities[30]), 'han, written or not, leaves the record as it was');
  const { style, ...rest } = styled.data.cities[30];
  assert.deepEqual(rest, plain.cities[30]);
  assert.equal(P.PACK_FORMAT, 1);
});

test("a new officer's woman-general look is a look only: kept on his record, legacy stats still come from like", () => {
  // tools/heroine_prompts.mjs: the 白兵 sprite, 单挑 and march strips app.js battleArt loads; painted art uses the officer ID.
  const plain = merge(FIX).data, n = BASE.officers.length;
  const dressed = edit((p) => { p.officers.add[0].look = 'f-spear'; });
  assert.deepEqual(dressed.errors, []);
  const o = dressed.data.officers[n];
  assert.equal(o.look, 'f-spear');
  const { look, ...rest } = o;
  assert.deepEqual(rest, plain.officers[n]);
  assert.ok(plain.officers.every((x) => !('look' in x)), 'no look written, none on the record');
  G.setData(dressed.data); assert.equal(G.lookOf(n), 'f-spear'); assert.equal(G.lookOf(0), null); assert.equal(G.artOf(n), plain.officers[n].art);
  const bad = edit((p) => { p.officers.add[0].look = 'f-axe'; });
  assert.ok(bad.errors.some((e) => e.includes('look "f-axe" 不认识')), bad.errors.join(' | '));
  // Every look has its whole set, listed for the game, with the 单挑 moves of its weapon class.
  assert.deepEqual(json('assets/ai/sprites/heroines.json').sort(), Object.keys(P.HEROINE_LOOKS).sort());
  const extra = json('assets/ai/sprites/duel/extra.json'), spin = json('assets/ai/sprites/duel/spin.json'), leap = json('assets/ai/sprites/duel/leap.json');
  for (const [k, cls] of Object.entries(P.HEROINE_LOOKS)) {
    for (const f of [`officers/${k}.png`, `duel/${k}.png`, `march/${k}.png`, ...['', '-turn', '-wheel', '-c', '-spin', '-leap'].map((v) => `duel/${k}${v}.json`)]) assert.ok(fs.existsSync(`${MVP}assets/ai/sprites/${f}`), f);
    assert.equal(json(`assets/ai/sprites/duel/${k}.json`).weapon, cls, k);
    assert.ok(extra.includes(k) && spin.includes(k) && leap.includes(k), k);
    for (const l of ['officers', 'duel', 'march']) assert.ok(!json(`assets/ai/sprites/${l}/index.json`).includes(k), `${k} kept out of ${l}/index.json`);
  }
});

test("an officer's troop looks persist independently of faction and are checked against the kinds they dress", () => {
  const wear = { soldier: 'ashigaru', cavalry: 'steppe' };
  const plain = merge(FIX).data, dressed = edit((p) => {
    p.factions[0].troops = wear;
    p.officers.add[0].troops = wear;
    p.officers.edit[0].troops = { soldier: 'hillman' };
  });
  assert.deepEqual(dressed.errors, []);
  const officerId = BASE.officers.length;
  assert.deepEqual(dressed.data.officers[officerId].troops, wear);
  const editedId = BASE.officers.find((o) => o.name === '关羽').id;
  assert.deepEqual(dressed.data.officers[editedId].troops, { soldier: 'hillman' });
  const yue = dressed.data.factions.find((f) => f.name === '越').id;
  assert.deepEqual(dressed.data.factions[yue].troops, wear);
  G.setData(dressed.data);
  G.data().officers[officerId].faction = 0; // a change of allegiance must not change the officer's look
  assert.deepEqual(G.officerTroops(officerId), wear);
  assert.deepEqual(G.officerTroops(editedId, yue), { soldier: 'hillman', cavalry: 'steppe' });
  assert.deepEqual(G.officerTroops(officerId, yue), wear);
  const has = (r, s) => assert.ok(r.errors.some((e) => e.includes(s)), `${s} in ${r.errors.join(' | ')}`);
  has(edit((p) => { p.officers.add[0].troops = {}; }), 'troops 应为');
  has(edit((p) => { p.officers.add[0].troops = ['ashigaru']; }), 'troops 应为');
  has(edit((p) => { p.officers.add[0].troops = { archer: 'ashigaru' }; }), 'troops 的 "archer"');
  has(edit((p) => { p.officers.add[0].troops = { soldier: 'elephant' }; }), 'troops 的 "soldier": "elephant"'); // an elephant is cavalry
  has(edit((p) => { p.factions[0].troops = { soldier: 'elephant' }; }), 'troops 的 "soldier": "elephant"');
  // Every strip of a look keeps its borrowed kind's pixel scale (ref, tacticalview.js card), or the elephant shrinks to a horse.
  const idle = (k) => json(`assets/ai/sprites/troops/attacker-${k}.json`).figH;
  for (const [kind, looks] of Object.entries(P.TROOP_LOOKS)) for (const l of looks) for (const side of ['attacker', 'defender']) for (const v of ['', '-v2', '-turn', '-v2-turn']) {
    const f = `assets/ai/sprites/troops/${side}-${l}${v}`;
    assert.ok(fs.existsSync(`${MVP}${f}.png`), f);
    assert.equal(json(`${f}.json`).ref, idle(kind), f);
  }
});

test('troop looks on an officer, new or original, go with him whatever house he serves', () => {
  // officers.json troops: his squads' looks, kind by kind over his faction's (G.officerTroops), so not bound to a house.
  const r = edit((p) => {
    p.factions[0].troops = { soldier: 'ashigaru', cavalry: 'steppe' };
    p.officers.add.find((o) => o.name === '范蠡').troops = { soldier: 'hillman' };
    p.officers.edit.find((o) => o.officer === '关羽').troops = { cavalry: 'elephant' };
  });
  assert.deepEqual(r.errors, []);
  const D = r.data, id = (n) => D.officers.findIndex((o) => o.name === n), yue = D.factions.find((f) => f.name === '越').id;
  assert.deepEqual(D.officers[id('范蠡')].troops, { soldier: 'hillman' });
  assert.deepEqual(D.officers[id('关羽')].troops, { cavalry: 'elephant' });
  assert.ok(!('troops' in D.officers[id('勾践')]) && !('troops' in D.officers[id('张飞')]), 'no troops written, none on the record');
  G.setData(D);
  assert.deepEqual(G.officerTroops(id('范蠡'), yue), { soldier: 'hillman', cavalry: 'steppe' }); // his own over his house's
  assert.deepEqual(G.officerTroops(id('勾践'), yue), { soldier: 'ashigaru', cavalry: 'steppe' }); // his house's
  for (const f of [1, 3, yue]) assert.deepEqual(G.officerTroops(id('关羽'), f), { cavalry: 'elephant', ...(f === yue ? { soldier: 'ashigaru' } : {}) });
  assert.equal(G.officerTroops(id('张飞'), 1), null);
  assert.deepEqual(merge(FIX).data.officers.map(({ troops, ...o }) => o), D.officers.map(({ troops, ...o }) => o), 'looks only');
  const has = (x, s) => assert.ok(x.errors.some((e) => e.includes(s)), `${s} in ${x.errors.join(' | ')}`);
  has(edit((p) => { p.officers.add[0].troops = {}; }), 'troops 应为');
  has(edit((p) => { p.officers.add[0].troops = { soldier: 'elephant' }; }), 'troops 的 "soldier": "elephant"');
  has(edit((p) => { p.officers.edit[0].troops = { archer: 'ashigaru' }; }), 'troops 的 "archer"');
});

test('both distributed expansions assign troop looks to every officer in the original styled houses', () => {
  const expectedTroops = {
    夷州: { soldier: 'hillman' }, 山越墟: { soldier: 'hillman' }, 吕宋: { soldier: 'hillman' }, 仇池: { soldier: 'hillman' },
    滇池: { soldier: 'hillman', cavalry: 'elephant' }, 狗奴: { soldier: 'ashigaru' }, 邪马台: { soldier: 'ashigaru' },
    筑紫: { soldier: 'ashigaru' }, 乌丸山: { cavalry: 'steppe' }, 单于庭: { cavalry: 'steppe' }, 河湟: { cavalry: 'steppe' },
  };
  const expectedOfficerTroops = { 凌波: { soldier: 'hillman' }, 律子: { soldier: 'ashigaru' } };
  for (const pack of [MAP_PACK, EXPANSION]) {
    const merged = merge(pack);
    assert.deepEqual(merged.errors, []);
    const factions = Array.isArray(pack.factions) ? pack.factions : pack.factions.add;
    const officers = Array.isArray(pack.officers) ? pack.officers : pack.officers.add;
    assert.ok(factions.every((f) => !('troops' in f)), `${pack.meta.id}: troop appearances belong on officers`);
    for (const officer of officers) {
      const cityFaction = officer.appear === 'join'
        ? factions.find((f) => f.name === officer.faction)
        : merged.data.cities.find((c) => c.name === officer.city)?.faction != null
          ? merged.data.factions[merged.data.cities.find((c) => c.name === officer.city).faction]?.name
          : null;
      const expected = expectedTroops[cityFaction]
        ?? expectedOfficerTroops[officer.name]
        ?? (officer.city === '那霸' ? { soldier: 'hillman' }
            : ['伊都', '投马'].includes(officer.city) ? { soldier: 'ashigaru' } : null);
      if (expected) assert.deepEqual(officer.troops, expected, `${pack.meta.id}: ${officer.name} (${cityFaction})`);
      else assert.equal(officer.troops, undefined, `${pack.meta.id}: ${officer.name} has no custom look`);
    }
    if (pack === MAP_PACK) {
      for (const name of ['兀突骨', '董荼奴', '孟获', '孟优']) {
        const edit = pack.officers.edit.find((o) => o.officer === name);
        assert.deepEqual(edit?.troops, { soldier: 'hillman', cavalry: 'elephant' }, `${pack.meta.id}: ${name}`);
      }
    }
    const newTestPackOfficers = new Set([
      '药指', '药馨', '鹿鸣', '惠', '希尔瓦娜斯', '安吉尔', '怀特迈恩', '吉安娜', '蕾芳',
      '泰兰德', '瓦莉拉', '行云', '雅儿贝德', '夜莺', '芳', '枪火', '夕', '镇海', '斩魄', '日耀', '夜魅',
    ]);
    for (const officer of officers.filter((o) => o.gender === 'female' && newTestPackOfficers.has(o.name))) {
      const look = officer.weapon < 8 ? 'f-sword' : officer.weapon < 16 ? 'f-blade' : 'f-spear';
      assert.equal(officer.look, look, `${pack.meta.id}: ${officer.name}`);
    }
  }
});

test('the AI plays twenty years on a pack with a new house', async () => {
  const { data: D } = merge(FIX);
  let houseWon = 0;
  for (let s = 1; s <= 8; s++) {
    const g = await campaign(D, 1000 + s, s % 2 ? -1 : 8, 240);
    const seat = g.cities.flatMap((c) => c.officers);
    assert.equal(seat.length, new Set(seat).size, 'an officer in two cities');
    assert.ok(g.cities.every((c) => c.officers.length <= 10 && (c.faction === G.NONE) === !c.officers.length));
    assert.ok(g.cities.every((c) => Number.isSafeInteger(c.gold) && c.gold >= 0));
    assert.equal(g.factions[7].ruler, null, 'the placeholder never rules');
    assert.ok(g.aiCursor.every((i) => i >= 0 && i <= g.cities.length));
    assert.ok(g.cities.every((c) => c.faction === G.NONE || g.factions[c.faction]));
    if (g.cities.some((c) => c.faction === 8)) houseWon++;
    assert.equal(G.upgrade(JSON.parse(JSON.stringify(g))) != null, true, 'the record reloads');
  }
  assert.ok(houseWon > 0, 'the new house held a city somewhere');
});

test('the AI runs a campaign on the unpack expansion', async () => {
  const { data: D } = merge(EXPANSION);
  const g = await campaign(D, 2086, 8, 240);
  const seated = g.cities.flatMap((c) => c.officers);
  assert.equal(g.cities.length, 50);
  assert.equal(g.factions.length, 22);
  assert.ok(D.rules.turn_orders.every((row) => row.includes(20)));
  assert.ok(D.rules.turn_orders.every((row) => row.includes(21)));
  assert.equal(seated.length, new Set(seated).size, 'an officer in two cities');
  assert.ok(g.cities.every((c) => c.officers.length <= 10 && (c.faction === G.NONE) === !c.officers.length));
  assert.equal(G.upgrade(JSON.parse(JSON.stringify(g))) != null, true, 'the record reloads');
});

test('the high-goguryeo AI completes domestic work in its connected starting city', async () => {
  const { data: D } = merge(EXPANSION);
  G.setData(structuredClone(D));
  try {
    const g = G.newGame(8, 1, 71), domesticId = D.cities.find((c) => c.name === '国内城').id;
    const domestic = g.cities[domesticId], before = domestic.gold;
    assert.ok(D.cities[domesticId].roads.includes(D.cities.find((c) => c.name === '乐浪').id));
    await A.aiTurn(g, 20, { war: async () => {}, allianceOffer: async () => true, event: async () => {} });
    assert.equal(g.factions[20].city, domesticId);
    assert.ok(domestic.officers.includes(345));
    assert.notEqual(domestic.gold, before, 'the AI carries out city administration');
    assert.ok(g.aiCursor[20] >= domesticId, 'the faction is included in the AI domestic cursor');
  } finally { G.setData(structuredClone(BASE)); }
});

test('high-goguryeo AI can conduct military operations over the new road network', async () => {
  const { data: D } = merge(EXPANSION);
  const attacks = [];
  const g = await campaign(D, 2086, -1, 240, (event) => {
    if (event.type === 'autobattle' && event.war.attacker === 20) attacks.push(event.war.city);
  });
  assert.ok(attacks.length > 0, 'the high-goguryeo AI reaches an enemy city');
  assert.equal(g.cities.length, 50);
  assert.ok(g.cities.every((city) => city.faction === G.NONE || g.factions[city.faction]));
});

test('a record knows its pack', async () => {
  const { data: D } = merge(FIX);
  G.setData(structuredClone(D));
  const g = G.newGame(8, 0, 7);
  assert.deepEqual(g.pack, { id: 'test-faction', version: '1.2.0' });
  assert.equal(g.factions.length, 9); assert.equal(g.factions[8].alliance.length, 9);
  assert.equal(G.packMismatch(g), null);
  assert.equal(checkRecord(g), null);
  const later = { ...structuredClone(g), pack: { id: 'test-faction', version: '2.0.0' } };
  assert.match(G.packMismatch(later), /主版本号不同/);
  assert.equal(G.upgrade(later), null);
  assert.equal(G.upgrade({ ...structuredClone(g), pack: { id: 'test-faction', version: '1.9' } }) != null, true, 'a minor version loads');
  G.setData(structuredClone(BASE));
  assert.match(G.packMismatch(g), /数据包「test-faction」/);
  assert.equal(G.upgrade(structuredClone(g)), null);
  const plain = G.newGame(4, 0, 7);
  assert.equal('pack' in plain, false, 'no pack, no field: the record is as before');
  assert.equal(plain.factions.length, 7);
  G.setData(structuredClone(D));
  assert.match(G.packMismatch(plain), /本体/);
});

test('a realm past 30 cities keeps the last command-book entry', () => {
  const { data: D } = merge(FIX);
  G.setData(structuredClone(D));
  const g = G.newGame(8, 0, 1);
  for (const c of g.cities) c.faction = 8;
  assert.equal(G.books(g, 8), D.rules.books.at(-1));
});

test('the author\'s checker: the shipped packs pass, a seat in the sea or on a river does not', async () => {
  const { checkPack } = await import('../tools/check_pack.mjs');
  const os = await import('node:os'), path = await import('node:path');
  assert.deepEqual(checkPack(MVP + 'tools/fixtures/packs/legacy-sample-map').errors, []);
  assert.deepEqual(checkPack(MVP + 'tools/fixtures/packs/test-faction').errors, []);
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pack-')), 'wet-town');
  fs.mkdirSync(dir);
  const write = (f, v) => fs.writeFileSync(path.join(dir, f), JSON.stringify(v));
  write('pack.json', { ...SAMPLE.meta, id: 'wet-town' });
  write('roads.json', [['吴', '建业'], ['庐江', '江夏']]);
  const wetCities = { edit: structuredClone(SAMPLE.cities.edit), add: structuredClone(SAMPLE.cities.add.slice(0, 2)) };
  wetCities.add[0].lon = 122.5; wetCities.add[0].lat = 29.0;
  wetCities.add[1].lon = 115.89; wetCities.add[1].lat = 28.68;
  write('cities.json', wetCities);
  const { errors } = checkPack(dir);
  assert.ok(errors.some((e) => e.includes('吴') && e.includes('在水里')), errors.join(' | '));
  assert.ok(errors.some((e) => e.includes('庐江') && /压在(河|湖)上/.test(e)), errors.join(' | '));
  wetCities.add[0].ignore_terrain_conflicts = true;
  write('cities.json', wetCities);
  const forced = checkPack(dir);
  assert.ok(!forced.errors.some((e) => e.includes('吴') && /在水里|压到水面|压在(河|湖)上/.test(e)), forced.errors.join(' | '));
  assert.ok(forced.errors.some((e) => e.includes('庐江') && /压在(河|湖)上/.test(e)), forced.errors.join(' | '));
  // A town in the sand table's mountains is allowed, with a warning (its walls would show through the range).
  assert.deepEqual(checkPack(MVP + 'tools/fixtures/packs/legacy-sample-map').warnings, []);
  assert.deepEqual(checkPack(MVP + 'mods/unpack-expansion').errors, []);
  const hillCities = structuredClone(wetCities);
  hillCities.add[0].lon = SAMPLE.cities.add[0].lon; hillCities.add[0].lat = SAMPLE.cities.add[0].lat;
  hillCities.add[1].lon = 116.17; hillCities.add[1].lat = 27.8;
  write('cities.json', hillCities);
  const hill = checkPack(dir);
  assert.deepEqual(hill.errors, []);
  assert.ok(hill.warnings.some((w) => w.includes('庐江') && w.includes('山脉')), hill.warnings.join(' | '));
});