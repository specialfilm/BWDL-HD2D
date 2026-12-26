// Save editor rules (save-editor.html): edits stay inside the game's own ranges, alliances change on both sides,
// and an edited record still runs a strategic month. Rules only, in Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../src/core/game.js';
import { OFFICER_FIELDS, equipmentGroups, weaponGroups, setEditorEquipment, setOfficer, setCity, setBooks, setDate, setAlliance, checkRecord, hpText, officerFields } from '../src/core/saveedit.js';
import { mergePack, withBaseMap } from '../src/core/pack.js';
import { aiTurn } from '../src/core/ai.js';
const D = JSON.parse(readFileSync(new URL('../data/game-data.json', import.meta.url)));
G.setData(D);

test('officer and city values are clamped to the game ranges', () => {
  const g = G.newGame(4, 1, 1);
  assert.equal(setOfficer(g, 0, 'war', 250), 99);
  assert.equal(setOfficer(g, 0, 'loyalty', -5), 0);
  assert.equal(setOfficer(g, 0, 'soldiers', 5000), 2000);
  assert.equal(setOfficer(g, 0, 'armor', 7), 7);
  assert.equal(setOfficer(g, 0, 'status', 2), null, 'status is not editable');
  assert.equal(setOfficer(g, 0, 'war', 'abc'), null);
  assert.equal(setCity(g, 2, 'gold', 123456), 123456);
  assert.equal(setCity(g, 2, 'industry', 5000), 999);
  assert.equal(g.officers[0].war, 99); assert.equal(g.cities[2].gold, 123456); assert.equal(g.edited, true);
});

test('record command books accept only integers from 0 to 100', () => {
  const g = G.newGame(4, 1, 1);
  for (const value of [-1, 101, 1.5, '', 'not a number', NaN, Infinity, null, true, undefined]) assert.equal(setBooks(g, value), null, `${value}`);
  assert.equal(g.books, 0, 'invalid values leave the record unchanged');
  assert.equal(setBooks(g, '0'), 0);
  assert.equal(setBooks(g, '100'), 100);
  assert.equal(JSON.parse(JSON.stringify(g)).books, 100, 'the edited amount survives serialization');
});

test('record year and month accept valid dates and keep the game month zero-based', () => {
  const g = G.newGame(4, 1, 1);
  for (const [year, month] of [[188, 1], [189.5, 1], [189, 0], [189, 13], ['', 1], [189, '']])
    assert.equal(setDate(g, year, month), null, `${year}年${month}月`);
  assert.deepEqual(setDate(g, '220', '12'), { year: 220, month: 12 });
  assert.deepEqual([g.year, g.month], [220, 11]);
  assert.deepEqual([JSON.parse(JSON.stringify(g)).year, JSON.parse(JSON.stringify(g)).month], [220, 11], 'the edited date survives serialization');
});

test('the editor keeps books in the armor slot and rejects them as weapons', () => {
  const g = G.newGame(4, 1, 1);
  const maxWeaponId = Math.max(...G.SPECIAL_WEAPON_IDS);
  assert.equal(OFFICER_FIELDS.find(([key]) => key === 'weapon')[3], maxWeaponId);
  assert.equal(setOfficer(g, 0, 'int', 255), 255);
  assert.equal(setOfficer(g, 0, 'weapon', G.NUCLEAR_MANUAL_ID), null);
  assert.equal(setEditorEquipment(g, 0, G.NUCLEAR_MANUAL_ID), G.NUCLEAR_MANUAL_ID);
  assert.equal(G.equipmentOfKind(g.officers[0], 'armor'), G.NUCLEAR_MANUAL_ID);
  assert.equal(G.intelligence(g.officers[0]), 255);
  assert.equal(setOfficer(g, 0, 'weapon', 24), null, 'armour equipment ids are not valid weapons');
});

test('a pack-added weapon beyond the special list stays a weapon and can be selected', () => {
  const id = D.equipment.length, custom = { id, kind: 'weapon', name: '大戟', atk: 22, dfn: 0, weight: 8, price: 0 };
  const packData = { ...D, equipment: [...D.equipment, custom] };
  G.setData(packData);
  try {
    const groups = weaponGroups(packData.equipment);
    assert.equal(groups.find(({ items }) => items.some((e) => e.id === id))?.kind, 'weapon');
    assert.ok(!groups.find(({ label }) => label === '书籍类')?.items.some((e) => e.id === id));
    const g = G.newGame(4, 1, 1);
    assert.equal(setOfficer(g, 0, 'weapon', id), id);
    assert.equal(g.officers[0].weapon, id);
  } finally {
    G.setData(D);
  }
});

test('equipment groups follow the specified categories and editing either slot preserves the other', () => {
  const groups = equipmentGroups(D.equipment);
  for (const [name, category] of [
    ['火矢', '剑类'], ['金背刀', '刀类'], ['枣红马槊', '枪类'], ['流光铠', '防具类'],
    ['孟德之书', '书籍类'], ['骏马', '名马类'],
  ]) {
    assert.ok(groups.find(({ label }) => label === category)?.items.some((e) => e.name === name), `${name} belongs to ${category}`);
  }
  const spears = groups.find(({ label }) => label === '枪类').items;
  const specialHalberd = spears.find((e) => e.id === 59);
  assert.equal(specialHalberd.rarity, 'S');
  assert.equal(spears.at(-1).id, specialHalberd.id, 'S-rank 方天画戟 follows standard, B, and A weapons');
  const g = G.newGame(4, 1, 1), id = 0;
  const spear = D.equipment.find((e) => e.name === '枣红马槊'), book = D.equipment.find((e) => e.name === '孟德之书');
  assert.equal(setEditorEquipment(g, id, spear.id), spear.id);
  assert.equal(setEditorEquipment(g, id, book.id), book.id);
  assert.equal(G.equipmentOfKind(g.officers[id], 'weapon'), spear.id);
  assert.equal(G.equipmentOfKind(g.officers[id], 'armor'), book.id);
});

test('a dead officer keeps hp 0', () => {
  const g = G.newGame(4, 1, 1); g.officers[0].status = G.DEAD; g.officers[0].hp = 0;
  assert.equal(setOfficer(g, 0, 'hp', 80), null); assert.equal(g.officers[0].hp, 0);
});

test('editing current 体力 preserves the cap and the 病院 heals toward it', () => {
  const g = G.newGame(4, 1, 1), cid = g.cities.findIndex((c) => D.cities[c.id].facilities.hospital && c.officers.length);
  const id = g.cities[cid].officers[0], o = g.officers[id];
  assert.equal(G.maxHp(o), D.officers[id].hp, 'no edit: the ROM template');
  assert.equal(setOfficer(g, id, 'hp', 99), 99); assert.equal(G.maxHp(o), 99); assert.equal(hpText(o), '99/99');
  assert.equal(setOfficer(g, id, 'hp', 40), 40); assert.equal(G.maxHp(o), 99, 'lower current HP does not lower the cap');
  assert.equal(hpText(o), '40/99');
  assert.equal(G.maxHp(JSON.parse(JSON.stringify(g)).officers[id]), 99, 'kept in the record');
  g.cities[cid].gold = 999;
  assert.ok(G.heal(g, cid, id).ok); assert.ok(o.hp > 40 && o.hp <= 99, '病院 heals toward the cap');
  o.hp = 99;
  assert.equal(G.heal(g, cid, id).ok, false, 'full at the cap');
});

test('editing 体力 with 金装金瓶梅 keeps its +10 cap bonus exactly once', () => {
  const g = G.newGame(4, 1, 1), o = g.officers[0], baseCap = G.maxHp(o);
  assert.equal(setEditorEquipment(g, o.id, G.GOLDEN_PLUM_ID), G.GOLDEN_PLUM_ID);
  assert.equal(G.maxHp(o), baseCap + 10);
  assert.equal(setOfficer(g, o.id, 'hp', 80), 80);
  assert.equal(G.maxHp(o), baseCap + 10);
  assert.equal(setOfficer(g, o.id, 'hp', 81), 81);
  assert.equal(G.maxHp(o), baseCap + 10, 're-editing current HP does not lower or stack the cap');
  assert.equal(hpText(JSON.parse(JSON.stringify(o))), `81/${baseCap + 10}`);
});

test('alliances are set on both sides and capped at 12 months', () => {
  const g = G.newGame(4, 1, 1);
  assert.equal(setAlliance(g, 4, 1, 30), 12);
  assert.equal(g.factions[4].alliance[1], 12); assert.equal(g.factions[1].alliance[4], 12);
  assert.equal(setAlliance(g, 4, 4, 5), null);
});

test('records are checked before import', () => {
  assert.ok(checkRecord(null)); assert.ok(checkRecord({ officers: [], cities: [], factions: [] }));
  assert.equal(checkRecord(JSON.parse(JSON.stringify(G.newGame(4, 1, 1)))), null);
});

test('a maxed-out record survives a JSON round trip and a month of AI turns', async () => {
  const g = G.newGame(4, 2, 3);
  for (const o of g.officers) for (const [k, v] of [['war', 99], ['int', 99], ['virtue', 99], ['soldiers', 1000]]) setOfficer(g, o.id, k, v);
  for (const c of g.cities) { setCity(g, c.id, 'gold', 20000); setCity(g, c.id, 'rice', 20000); }
  const back = JSON.parse(JSON.stringify(g)); back.year = 191;
  assert.ok(back.cities.every((c) => c.gold === 20000 && c.rice === 20000));
  const io = new Proxy({}, { get: () => async () => true });
  for (const f of back.factions) if (f.id !== back.player && f.ruler != null) await aiTurn(back, f.id, io);
  for (const c of back.cities) assert.ok(Number.isSafeInteger(c.gold) && c.gold >= 0
    && Number.isSafeInteger(c.rice) && c.rice >= 0 && c.officers.every((id) => back.officers[id]), `city ${c.id}`);
});

// A pack may set 武力、人德、体力 to 100 for new officers. 智力 remains editable to 255 in every record.
test('on a pack, the editor preserves its 100-point stats and the 255 intelligence limit', () => {
  const MVP = new URL('..', import.meta.url), json = (f) => JSON.parse(readFileSync(new URL(f, MVP)));
  const rd = (f) => { try { return json(`tools/fixtures/packs/test-faction/${f}`); } catch { return undefined; } };
  const pack = { meta: rd('pack.json'), cities: rd('cities.json'), roads: rd('roads.json'), factions: rd('factions.json'), officers: rd('officers.json') };
  const { data: PD, errors } = mergePack(withBaseMap(json('data/game-data.json'), json('data/base-map.json')), pack);
  assert.deepEqual(errors, []);
  G.setData(PD);
  try {
    const g = G.newGame(4, 1, 1), guan = PD.officers.findIndex((o) => o.name === '关羽'), o = g.officers[guan];
    assert.equal(o.war, 100, 'the pack\'s 100 comes through a new game');
    assert.deepEqual(officerFields().filter(([k]) => ['war', 'int', 'virtue', 'hp'].includes(k)).map(([, , , hi]) => hi), [100, 255, 100, 100]);
    assert.equal(setOfficer(g, guan, 'war', 100), 100, 'restoring his own value keeps it');
    assert.equal(setOfficer(g, guan, 'int', 250), 250);
    assert.equal(setOfficer(g, guan, 'virtue', 100), 100);
    assert.equal(setOfficer(g, guan, 'hp', 100), 100); assert.equal(G.maxHp(o), 100); assert.equal(hpText(o), '100/100');
    const back = JSON.parse(JSON.stringify(g)).officers[guan];
    assert.deepEqual([back.war, back.int, back.virtue, back.hp, G.maxHp(back)], [100, 250, 100, 100, 100], 'kept in the record');
  } finally { G.setData(D); }
  assert.equal(setOfficer(G.newGame(4, 1, 1), 0, 'war', 100), 99, 'the base scenario stays at 99');
});
