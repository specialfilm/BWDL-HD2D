// 白兵 rules in Node (no browser): the archers' four rays (T08 of the 2026-10-30 playtest: the original's left-ray
// quirk left the attacker's archers, who face right, walking past foes in range).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../src/core/game.js';
import { Tactical, TACTICS, hpSkillFor, GW, GH, PERMANENT_MORALE, troopComposition } from '../src/core/tactical.js';
import { Field, CASTLE } from '../src/core/field.js';
import { setupWar, resolveWar } from '../src/core/warcore.js';
import { BATTLE_ROSTER_UNITS, withBaseMap, mergePack } from '../src/core/pack.js';
G.setData(JSON.parse(readFileSync(new URL('../data/game-data.json', import.meta.url))));
const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const baseData = withBaseMap(readJson('../data/game-data.json'), readJson('../data/base-map.json'));
const testPack = Object.fromEntries(['pack', 'cities', 'roads', 'factions', 'officers', 'equipment']
  .map((file) => [file === 'pack' ? 'meta' : file, readJson(`../mods/three-kingdoms-test/${file}.json`)]));
const { data: testData, errors: testPackErrors } = mergePack(baseData, testPack, { regions: readJson('../assets/ai/sandtable/regions/index.json') });
assert.deepEqual(testPackErrors, []);

// An empty plain (terrain 2 is open ground) with one archer of `side` at (7,4) and the given foes.
function board(side, foes, { xbow = false, walls = [] } = {}) {
  const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === 2).map((o) => o.id);
  const t = new Tactical(g, ids[0], ids[1], 2, () => 0);
  t.map = Array.from({ length: GH }, (_, y) => Array.from({ length: GW }, (_, x) => (walls.some(([wx, wy]) => wx === x && wy === y) ? 1 : 0)));
  const foe = side === 'a' ? 'd' : 'a';
  const arc = { side, kind: 'arc', idx: 1, x: 7, y: 4, hp: 100 };
  t.units = [arc, ...foes.map(([x, y], i) => ({ side: foe, kind: 'inf', idx: i + 1, x, y, hp: 100 }))];
  if (xbow) t.side[side].fx.xbow = 1;
  return { t, arc };
}

function hpSkillBattle(id, wgrp, enabled = true) {
  const g = G.newGame(4, 1, 1);
  g.hpSkillsEnabled = enabled;
  const t = new Tactical(g, id, id === 1 ? 2 : 1, 2, () => 0);
  t.side.a.eq.wgrp = wgrp;
  return t;
}

test('武器与专属武将各自只展示并允许一个体力技能', () => {
  const cases = [
    [0, 0, 'swordStorm'], [0, 1, 'bladeSpin'], [0, 2, 'spearSweep'],
    [38, 1, 'guandao'], [153, 0, 'zhangfeiRoar'], [218, 1, 'lvbuAoe'], [144, 0, 'zhaoyunPierce'], [109, 2, 'zhugePulse'],
  ];
  for (const [id, wgrp, expected] of cases) {
    const t = hpSkillBattle(id, wgrp);
    assert.equal(hpSkillFor(id, wgrp)?.id, expected);
    for (const skill of TACTICS.filter((item) => item.hpCost != null)) {
      assert.equal(t.canTactic('a', skill.id), skill.id === expected, `${id}: ${skill.id}`);
    }
    t.g.hpSkillsEnabled = false;
    assert.equal(t.canTactic('a', expected), false, `${id}: disabled setting`);
  }
});

test('the Forgotten roster has its specified undead compositions and uses generated troop looks', () => {
  const previous = G.data();
  G.setData(testData);
  try {
    const faction = testData.factions.find((item) => item.name === '遗忘者');
    const roster = faction.battleRoster, troopLooks = readJson('../assets/ai/sprites/troops/looks.json');
    assert.deepEqual(roster.field, [
      'lich', 'lich', 'ghost', 'ghost', 'bonedragon', 'blackknight', 'blackknight', 'vampire', 'zombie', 'skeleton',
    ]);
    assert.deepEqual(roster.city, [
      'lich', 'lich', 'lich', 'ghost', 'ghost', 'ghost', 'bonedragon', 'blackknight', 'blackknight', 'vampire',
    ]);
    for (const look of ['lich', 'ghost', 'bonedragon', 'knight', 'vampire', 'zombie', 'skeleton']) {
      assert.ok(troopLooks.includes(`attacker-${look}`), `attacker ${look} strip is registered`);
      assert.ok(troopLooks.includes(`defender-${look}`), `defender ${look} strip is registered`);
      assert.equal(readJson(`../assets/ai/sprites/troops/attacker-${look}.json`).frames.length, 16);
      assert.equal(readJson(`../assets/ai/sprites/troops/defender-${look}.json`).frames.length, 16);
    }
    assert.equal(BATTLE_ROSTER_UNITS.bonedragon.kind, 'cav');
    assert.equal(BATTLE_ROSTER_UNITS.blackknight.kind, 'cav');
    assert.equal(BATTLE_ROSTER_UNITS.lich.kind, 'arc');
    assert.equal(BATTLE_ROSTER_UNITS.ghost.kind, 'arc');
    assert.deepEqual(troopComposition({ soldiers: 1000 }, { battleRoster: roster }).map((squad) => squad.archetype), roster.field);
    assert.deepEqual(troopComposition({ soldiers: 800 }, { battleRoster: roster }).map((squad) => squad.archetype), roster.field.slice(0, 8));
    assert.deepEqual(troopComposition({ soldiers: 1000 }, { castle: true, battleRoster: roster }).map((squad) => squad.archetype), roster.city);
    G.setHiddenFactionUnlocked(true);
    const g = G.newGame(faction.id, 1, 41), attacker = g.officers[520], defender = g.officers[355];
    attacker.soldiers = 1000;
    defender.soldiers = 1000;
    const wall = new Tactical(g, attacker.id, defender.id, 5, () => 0, {
      factions: { a: faction.id, d: faction.id }, wallSiege: { tier: 'major', disaster: 20 },
    });
    wall.deploy();
    const guards = wall.units.filter((unit) => unit.side === 'd' && unit.wallGuard);
    assert.equal(guards.length, 4);
    assert.ok(guards.every((unit) => unit.kind === 'arc' && unit.archetype === 'lich'));
  } finally { G.setData(previous); }
});

test("青龙偃月 returns its direction and hit records, then consumes the side's one skill use", () => {
  const t = hpSkillBattle(38, 1);
  t.units = [
    { side: 'a', kind: 'gen', idx: 0, id: 38, x: 2, y: 4, hp: t.side.a.hp, face: [1, 0] },
    { side: 'd', kind: 'gen', idx: 0, id: t.side.d.id, x: 13, y: 4, hp: t.side.d.hp, face: [-1, 0] },
    { side: 'd', kind: 'inf', idx: 1, x: 4, y: 4, hp: 100 },
  ];
  const ev = t.tactic('a', 'guandao');
  assert.equal(ev.ok, true);
  assert.equal(ev.dir, 1);
  assert.equal(ev.hits.length, 1);
  for (const skill of TACTICS.filter((item) => item.hpCost != null)) assert.equal(t.canTactic('a', skill.id), false, skill.id);
});

test('the profile composition matches the white-battle squads, including castle defenders', () => {
  const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === G.SERVING).map((o) => o.id);
  const [a, d] = ids;
  for (const id of [a, d]) Object.assign(g.officers[id], { soldiers: 850, level: 2, war: 85, weapon: 0 });
  const expected = (squads) => Object.fromEntries(['inf', 'arc', 'cav'].map((kind) =>
    [kind, { squads: squads.filter((u) => u.kind === kind).length, soldiers: squads.filter((u) => u.kind === kind).reduce((n, u) => n + (u.soldiers ?? u.hp), 0) }]));
  const field = new Tactical(g, a, d, 5, () => 0);
  field.deploy();
  const attacker = field.units.filter((u) => u.side === 'a' && u.kind !== 'gen');
  const defender = field.units.filter((u) => u.side === 'd' && u.kind !== 'gen');
  assert.deepEqual(expected(troopComposition(g.officers[a])), expected(attacker));
  assert.deepEqual(expected(troopComposition(g.officers[d], { castle: true })), expected(defender));
  assert.deepEqual(expected(attacker), {
    inf: { squads: 4, soldiers: 380 }, arc: { squads: 4, soldiers: 376 }, cav: { squads: 1, soldiers: 94 },
  });
  assert.deepEqual(expected(defender), {
    inf: { squads: 0, soldiers: 0 }, arc: { squads: 8, soldiers: 756 }, cav: { squads: 1, soldiers: 94 },
  });
});

test('a faction battle roster preserves its attrition order in field, city and wall deployments', () => {
  const roster = structuredClone(testData.factions.find((faction) => faction.name === '暗夜精灵').battleRoster);
  delete roster.originCity;
  const troopLooks = readJson('../assets/ai/sprites/troops/looks.json');
  assert.deepEqual(roster.field, [
    'dwarf', 'highelf', 'highelf', 'phantomarcher', 'phantomarcher', 'treant',
    'centaur', 'pegasus', 'unicorn', 'golddragon',
  ]);
  assert.deepEqual(roster.city, [
    'highelf', 'highelf', 'highelf', 'phantomarcher', 'phantomarcher', 'phantomarcher',
    'centaur', 'pegasus', 'unicorn', 'golddragon',
  ]);
  for (const look of ['heroesarcher', 'phantomarcher', 'golddragon', 'unicorn', 'pegasus', 'centaur', 'dwarf', 'treant']) {
    assert.ok(troopLooks.includes(`attacker-${look}`), `attacker ${look} strip is registered`);
    assert.ok(troopLooks.includes(`defender-${look}`), `defender ${look} strip is registered`);
  }
  const unicornFrames = readJson('../assets/ai/sprites/troops/attacker-unicorn.json').frames;
  assert.equal(unicornFrames.length, 16);
  assert.deepEqual(unicornFrames.slice(10), ['windup', 'strike', 'follow', 'hurt', 'fall', 'cheer']);
  assert.equal(readJson('../assets/ai/sprites/troops/attacker-golddragon.json').clips.attack[1][0], 'strike');
  assert.equal(BATTLE_ROSTER_UNITS.highelf.kind, 'arc');
  assert.equal(BATTLE_ROSTER_UNITS.highelf.look, 'heroesarcher');
  assert.equal(BATTLE_ROSTER_UNITS.highelf.attack, 1.1);
  const fieldSquads = troopComposition({ soldiers: 1000 }, { battleRoster: roster });
  assert.deepEqual(fieldSquads.map((squad) => squad.archetype), roster.field);
  assert.deepEqual(troopComposition({ soldiers: 800 }, { battleRoster: roster }).map((squad) => squad.archetype),
    roster.field.slice(0, 8), 'gold dragons and unicorns are among the first cavalry removed');
  assert.deepEqual(troopComposition({ soldiers: 500 }, { battleRoster: roster }).map((squad) => squad.archetype),
    roster.field.slice(0, 5), 'all cavalry and treants are removed before archers');
  assert.deepEqual(troopComposition({ soldiers: 1000 }, { castle: true, battleRoster: roster }).map((squad) => squad.archetype), roster.city);

  const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === G.SERVING).map((o) => o.id);
  const [a, d] = ids, faction = G.data().factions[0], previous = faction.battleRoster;
  Object.assign(g.officers[a], { soldiers: 1000 });
  Object.assign(g.officers[d], { soldiers: 1000 });
  faction.battleRoster = roster;
  try {
    const field = new Tactical(g, a, d, 2, () => 0, { factions: { a: 0, d: 0 } });
    field.deploy();
    assert.deepEqual(field.units.filter((unit) => unit.side === 'a' && unit.kind !== 'gen').map((unit) => unit.archetype), roster.field);
    const wall = new Tactical(g, a, d, 5, () => 0, {
      factions: { a: 0, d: 0 }, wallSiege: { tier: 'county', disaster: 20 },
    });
    wall.deploy();
    const guards = wall.units.filter((unit) => unit.side === 'd' && unit.wallGuard);
    assert.equal(guards.length, 4);
    assert.ok(guards.every((unit) => unit.kind === 'arc' && unit.archetype === 'phantomarcher'));
  } finally {
    if (previous === undefined) delete faction.battleRoster;
    else faction.battleRoster = previous;
  }
});

test('Stormwind troops use their own generated 16-frame looks on both sides', () => {
  const looks = readJson('../assets/ai/sprites/troops/looks.json');
  for (const [unit, kind] of [
    ['crossbowman', 'arc'], ['druid', 'arc'], ['angel', 'cav'], ['paladin', 'cav'],
    ['griffin', 'cav'], ['axeman', 'inf'], ['crusader', 'inf'],
  ]) {
    assert.equal(BATTLE_ROSTER_UNITS[unit].look, unit);
    assert.equal(BATTLE_ROSTER_UNITS[unit].kind, kind);
    for (const side of ['attacker', 'defender']) {
      const key = `${side}-${unit}`;
      assert.ok(looks.includes(key), `${key} is registered`);
      const meta = readJson(`../assets/ai/sprites/troops/${key}.json`);
      assert.equal(meta.frames.length, 16, `${key} has 16 frames`);
      assert.equal(meta.look, unit);
      assert.ok(readFileSync(new URL(`../assets/ai/sprites/troops/${key}.png`, import.meta.url)).length > 0);
    }
  }
});

test('hidden faction squads follow cavalry, archer, infantry order in a wild-goose formation', () => {
  const previous = G.data();
  G.setData(testData);
  G.setHiddenFactionUnlocked(true);
  try {
    for (const [factionName, officerId] of [['暗夜精灵', 525], ['遗忘者', 520]]) {
      const faction = testData.factions.find((item) => item.name === factionName);
      assert.ok(faction);
      const g = G.newGame(faction.id, 1, 42), attacker = g.officers[officerId];
      const defender = g.officers.find((officer) => officer.status === G.SERVING && officer.id !== officerId);
      assert.ok(defender);
      attacker.soldiers = 1000;
      defender.soldiers = 1000;
      for (const specialSide of ['a', 'd']) {
        const aId = specialSide === 'a' ? officerId : defender.id;
        const dId = specialSide === 'd' ? officerId : defender.id;
        const battle = new Tactical(g, aId, dId, 2, () => 0, {
          human: 'a', factions: { a: faction.id, d: faction.id },
        });
        battle.side[specialSide].formation = 1;
        battle.deploy();
        const squads = battle.units.filter((unit) => unit.side === specialSide && unit.kind !== 'gen');
        const direction = specialSide === 'a' ? 1 : -1;
        const frontX = specialSide === 'a' ? Math.max(...squads.map((unit) => unit.x)) : Math.min(...squads.map((unit) => unit.x));
        const front = squads.filter((unit) => unit.x === frontX);
        const meanDepth = (kind) => {
          const units = squads.filter((unit) => unit.kind === kind);
          assert.ok(units.length, `${factionName}: expected ${kind} squads`);
          return units.reduce((total, unit) => total + direction * unit.x, 0) / units.length;
        };
        assert.ok(front.length > 0);
        assert.ok(front.every((unit) => unit.kind === 'cav'), `${factionName} ${specialSide}: cavalry occupies the foremost slots`);
        assert.ok(meanDepth('cav') > meanDepth('arc'), `${factionName} ${specialSide}: cavalry deploys ahead of archers`);
        assert.ok(meanDepth('arc') > meanDepth('inf'), `${factionName} ${specialSide}: archers deploy ahead of infantry`);
      }
    }
  } finally {
    G.setHiddenFactionUnlocked(false);
    G.setData(previous);
  }
});

test('a faction roster with an origin city is limited to officers from that city', () => {
  const previous = G.data();
  G.setData(testData);
  try {
    const D = G.data(), faction = D.factions.find((item) => item.name === '暗夜精灵');
    const silvermoon = D.cities.find((city) => city.name === '银月城');
    assert.ok(faction && silvermoon);
    const native = D.officers.find((officer) => officer.city === silvermoon.id);
    assert.ok(native);
    const outsider = D.officers.find((officer) => officer.city !== native.city);
    assert.ok(outsider);
    const roster = G.factionBattleRoster(faction.id);
    assert.equal(roster.originCity, '银月城');
    assert.equal(G.officerBattleRoster(native.id, faction.id), roster);
    assert.equal(G.officerBattleRoster(native.id, 0), roster, 'a Silvermoon native keeps the special roster after joining another faction');
    assert.equal(G.officerBattleRoster(outsider.id, faction.id), null);

    const forgotten = D.factions.find((item) => item.name === '遗忘者');
    const undercity = D.cities.find((city) => city.name === '幽暗城');
    const undeadNative = D.officers.find((officer) => officer.city === undercity.id);
    assert.ok(forgotten && undercity && undeadNative);
    const undeadRoster = G.factionBattleRoster(forgotten.id);
    assert.equal(undeadRoster.originCity, '幽暗城');
    assert.equal(G.officerBattleRoster(undeadNative.id, forgotten.id), undeadRoster);
    assert.equal(G.officerBattleRoster(native.id, forgotten.id), roster,
      'a native keeps the special roster tied to their starting city after joining another faction');

    const g = G.newGame(faction.id, 1, 42);
    g.officers[native.id].soldiers = 1000;
    g.officers[outsider.id].soldiers = 1000;
    const battle = new Tactical(g, native.id, outsider.id, 2, () => 0, { factions: { a: faction.id, d: faction.id } });
    battle.deploy();
    assert.deepEqual(battle.units.filter((unit) => unit.side === 'a' && unit.kind !== 'gen').map((unit) => unit.archetype), roster.field);
    assert.deepEqual(
      battle.units.filter((unit) => unit.side === 'd' && unit.kind !== 'gen').map((unit) => unit.kind),
      troopComposition(g.officers[outsider.id]).map((unit) => unit.kind),
    );
    const wall = new Tactical(g, outsider.id, native.id, 5, () => 0, {
      factions: { a: 0, d: faction.id }, wallSiege: { tier: 'major', disaster: 20 },
    });
    wall.deploy();
    assert.ok(wall.units.filter((unit) => unit.side === 'd' && unit.wallGuard).every((unit) => unit.archetype === 'phantomarcher'));
    g.officers[undeadNative.id].soldiers = 1000;
    const undeadWall = new Tactical(g, outsider.id, undeadNative.id, 5, () => 0, {
      factions: { a: 0, d: forgotten.id }, wallSiege: { tier: 'major', disaster: 20 },
    });
    undeadWall.deploy();
    const undeadGuards = undeadWall.units.filter((unit) => unit.side === 'd' && unit.wallGuard);
    assert.equal(undeadGuards.length, 4);
    assert.ok(undeadGuards.every((unit) => unit.kind === 'arc' && unit.archetype === 'lich'));
  } finally {
    G.setData(previous);
  }
});

test('equipment and custom troop looks multiply white-battle damage', () => {
  const attackDamage = ({ kind = 'inf', item = null, look = null, archetype = null, targetKind = 'inf', targetArchetype = null } = {}) => {
    const data = G.data(), g = G.newGame(4, 1, 13);
    const ids = g.officers.filter((o) => o.status === G.SERVING).map((o) => o.id);
    const [attackerId, defenderId] = ids, template = data.officers[attackerId];
    const previousTroops = template.troops;
    try {
      if (look) template.troops = kind === 'cav' ? { cavalry: look } : { soldier: look };
      if (item != null) G.setEquipmentSlots(g.officers[attackerId], [item, null]);
      const battle = new Tactical(g, attackerId, defenderId, 2, () => 0);
      battle.side.a.F = 100;
      const attacker = { side: 'a', kind, idx: 1, x: 3, y: 4, hp: 100, archetype };
      const target = { side: 'd', kind: targetKind, idx: 1, x: 4, y: 4, hp: 1000, archetype: targetArchetype };
      battle.units = [attacker, target];
      return battle.attack(attacker, target, false).dmg;
    } finally {
      if (previousTroops == null) delete template.troops;
      else template.troops = previousTroops;
    }
  };

  assert.equal(attackDamage({ item: 48, look: 'hillman' }), 144, 'book and look bonuses stack multiplicatively');
  for (const look of ['hillman', 'ashigaru']) assert.equal(attackDamage({ look }), 120, `${look} infantry bonus`);
  for (const look of ['hillman', 'ashigaru']) {
    assert.equal(attackDamage({ kind: 'arc', look, targetKind: 'arc' }), attackDamage({ kind: 'arc', targetKind: 'arc' }), `${look} does not boost archers`);
  }
  for (const look of ['elephant', 'steppe']) assert.equal(attackDamage({ kind: 'cav', look }), 120, `${look} cavalry bonus`);
  assert.equal(attackDamage({ kind: 'cav', item: 58 }), 120, '名马 cavalry bonus');
  assert.equal(attackDamage({ kind: 'cav', archetype: 'unicorn' }), 120, 'a unicorn deals 1.2× cavalry damage');
  assert.equal(attackDamage({ kind: 'cav', archetype: 'golddragon' }), 150, 'a gold dragon deals 1.5× cavalry damage');
  assert.equal(attackDamage({ kind: 'cav', archetype: 'bonedragon' }), 150, 'a bone dragon deals 1.5× cavalry damage');
  assert.equal(attackDamage({ kind: 'cav', archetype: 'blackknight' }), 120, 'a black knight deals 1.2× cavalry damage');
  for (const archetype of ['druid', 'lich', 'phantomarcher']) {
    assert.equal(attackDamage({ kind: 'arc', archetype, targetKind: 'arc' }), 72, `${archetype} deals 20% more damage to archers`);
  }
  for (const archetype of ['highelf', 'crossbowman', 'ghost']) {
    assert.equal(attackDamage({ kind: 'arc', archetype, targetKind: 'arc' }), 66, `${archetype} deals 10% more damage to archers`);
  }
  for (const archetype of ['vampire', 'centaur', 'pegasus']) {
    assert.equal(attackDamage({ kind: 'cav', archetype, targetKind: 'cav' }), 82, `${archetype} deals 10% more damage to cavalry`);
  }
  assert.equal(attackDamage({ kind: 'arc', archetype: 'archer', targetKind: 'arc' }), 60, 'regular archers have no special damage bonus');
  assert.equal(attackDamage({ kind: 'arc', archetype: 'archer', targetKind: 'inf' }), 60, 'regular archers stay unmodified against other troop types too');
  assert.equal(attackDamage({ kind: 'arc', archetype: 'highelf', targetKind: 'inf' }), 66, 'high-elf bonus also applies against infantry');
  assert.equal(attackDamage({ kind: 'inf', look: 'hillman', targetKind: 'arc' }), 120, 'hillman bonus also applies against archers');
  assert.equal(attackDamage({ kind: 'cav', archetype: 'centaur', targetKind: 'inf' }), 110, 'centaur bonus also applies against infantry');
  assert.equal(attackDamage({ targetKind: 'cav', targetArchetype: 'golddragon' }), 50, 'a regular 100-power strike still damages a gold dragon');
  assert.equal(attackDamage({ targetKind: 'cav', targetArchetype: 'bonedragon' }), 50, 'ordinary attacks still damage a bone dragon');
  assert.equal(attackDamage({ targetKind: 'cav', targetArchetype: 'blackknight' }), 56, 'a black knight takes 75% damage');
  assert.equal(attackDamage({ targetKind: 'cav', targetArchetype: 'unicorn' }), 56, 'a unicorn takes 75% damage');
  for (const targetArchetype of ['centaur', 'pegasus']) {
    assert.equal(attackDamage({ targetKind: 'cav', targetArchetype }), 63, `${targetArchetype} takes 15% less damage`);
  }
  assert.equal(attackDamage({ targetArchetype: 'zombie' }), 75, 'a zombie takes 75% damage');
  assert.equal(attackDamage({ targetArchetype: 'treant' }), 75, 'a treant takes 75% damage');
});

test('a wall siege deploys four independent archers on a continuous, impassable two-cell wall', () => {
  const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === G.SERVING).map((o) => o.id);
  const [a, d] = ids;
  Object.assign(g.officers[a], { soldiers: 800, war: 85 });
  Object.assign(g.officers[d], { soldiers: 20, war: 85 });
  const battle = new Tactical(g, a, d, 5, () => 0, {
    human: 'a', wallSiege: { tier: 'county', disaster: 20 },
  });
  battle.deploy();
  assert.deepEqual(battle.map.map((row) => [row[7], row[8]]), Array.from({ length: GH }, () => [5, 5]));
  assert.equal(battle.map.flat().filter((tile) => tile === 5).length, GH * 2);
  const archers = battle.units.filter((u) => u.side === 'd' && u.kind === 'arc');
  assert.equal(archers.length, 4);
  assert.ok(archers.every((u) => u.wallGuard && u.hp === 100));
  assert.deepEqual(archers.map(({ x, y }) => [x, y]), [[7, 3], [7, 5], [7, 7], [7, 9]], 'archers stand on the wall');
  assert.equal(battle.passable({ side: 'a' }, 7, 4), false);
  assert.equal(battle.passable({ side: 'a' }, 8, 4), false);
  assert.equal(battle.result().d.soldiers, 20, 'independent wall guards are not part of the defender settlement');
});

test('wall guards keep shooting under wait and retreat orders and remain independent casualties', () => {
  const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === G.SERVING).map((o) => o.id);
  const [a, d] = ids;
  Object.assign(g.officers[a], { soldiers: 800, war: 85 });
  Object.assign(g.officers[d], { soldiers: 20, war: 85 });
  const battle = new Tactical(g, a, d, 5, () => 0, {
    human: 'a', wallSiege: { tier: 'county', disaster: 20 },
  });
  battle.deploy();
  const guard = battle.units.find((u) => u.wallGuard && u.y === 5);
  const archer = { side: 'a', kind: 'arc', idx: 1, x: 4, y: 5, hp: 100 };
  battle.units = [
    archer, guard,
    { side: 'a', kind: 'gen', idx: 0, x: 2, y: 5, hp: 100 },
    { side: 'd', kind: 'gen', idx: 0, x: 14, y: 5, hp: 100 },
  ];
  battle.side.d.cmd.arc = 'retreat';
  const retreat = battle.act(guard);
  assert.equal(retreat.type, 'attack', 'wall guards keep firing instead of leaving or standing idle');
  assert.equal(retreat.ranged, true);
  assert.equal(battle.map[guard.y][guard.x], 5, 'a guard remains on the wall while firing');
  battle.aiCommands('d');
  assert.equal(battle.act(guard).type, 'attack', 'wall guards keep shooting despite the AI wait order');
  assert.deepEqual([guard.x, guard.y], [7, 5]);
  battle.wallArcherTarget = 'archers';
  assert.equal(battle.pickTarget(archer, 'advance')?.unit, guard);
  assert.equal(battle.pickTarget(archer, 'advance')?.ranged, true);
  battle.wallArcherTarget = 'wall';
  assert.equal(battle.pickTarget(archer, 'advance'), null, 'wall-priority archers do not shoot guards through the wall');
  battle.side.a.F = 100;
  guard.hp = 1;
  const hit = battle.attack(archer, guard, true);
  assert.equal(hit.kill, true);
  assert.equal(battle.result().d.soldiers, 20);
  assert.equal(battle.result().lossD, 0);
  assert.equal(battle.result().d.hp, battle.side.d.hp);
});

test('a wall guard moves along the wall to find another row without stepping off it', () => {
  const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === G.SERVING).map((o) => o.id);
  const [a, d] = ids;
  const battle = new Tactical(g, a, d, 5, () => 0, {
    wallSiege: { tier: 'county', disaster: 20 },
  });
  battle.deploy();
  const guard = battle.units.find((u) => u.wallGuard && u.y === 3);
  const oldTarget = { side: 'a', kind: 'inf', idx: 1, x: 3, y: 3, hp: 0, dead: true };
  const otherRow = { side: 'a', kind: 'inf', idx: 2, x: 1, y: 4, hp: 100 };
  battle.units = [
    guard, oldTarget, otherRow,
    { side: 'a', kind: 'gen', idx: 0, x: 1, y: 1, hp: 100 },
    { side: 'd', kind: 'gen', idx: 0, x: 14, y: 5, hp: 100 },
  ];

  battle.side.d.cmd.arc = 'retreat';
  const event = battle.act(guard);
  assert.equal(event.type, 'move');
  assert.deepEqual([guard.x, guard.y], [7, 4]);
  assert.equal(battle.map[guard.y][guard.x], 5, 'the guard searches for a firing position without leaving the wall');

  battle.move(guard, 6, 4, false);
  assert.deepEqual([guard.x, guard.y], [7, 3], 'an off-wall step is refused while the guard can move up the wall');
  assert.equal(battle.map[guard.y][guard.x], 5);
  battle.move(guard, 8, 3, false);
  assert.deepEqual([guard.x, guard.y], [8, 3], 'the guard can move backward onto the other wall lane');
  assert.equal(battle.map[guard.y][guard.x], 5);
});

test('Silvermoon and Undercity special wall archers move along the wall to attack', () => {
  const previous = G.data();
  G.setData(testData);
  G.setHiddenFactionUnlocked(true);
  try {
    for (const [factionName, defenderId, archetype] of [
      ['暗夜精灵', 525, 'phantomarcher'],
      ['遗忘者', 520, 'lich'],
    ]) {
      const faction = testData.factions.find((item) => item.name === factionName);
      assert.ok(faction);
      const g = G.newGame(faction.id, 1, 41);
      const attacker = g.officers.find((officer) => officer.status === G.SERVING && officer.id !== defenderId);
      assert.ok(attacker);
      const defender = g.officers[defenderId];
      attacker.soldiers = 1000;
      defender.soldiers = 1000;
      const battle = new Tactical(g, attacker.id, defenderId, 5, () => 0, {
        factions: { a: faction.id, d: faction.id }, wallSiege: { tier: 'major', disaster: 20 },
      });
      battle.deploy();
      const guard = battle.units.find((unit) => unit.side === 'd' && unit.wallGuard);
      assert.ok(guard);
      assert.equal(guard.archetype, archetype);
      guard.x = 7; guard.y = 3;
      const target = { side: 'a', kind: 'inf', idx: 1, x: 6, y: 7, hp: 100 };
      battle.units = [
        guard, target,
        { side: 'a', kind: 'gen', idx: 0, x: 0, y: 9, hp: 100 },
        { side: 'd', kind: 'gen', idx: 0, x: 14, y: 5, hp: 100 },
      ];

      let event;
      for (let i = 0; i < 5; i++) {
        event = battle.act(guard);
        assert.equal(battle.map[guard.y][guard.x], CASTLE, 'the special archer stays on the wall');
        if (event.type === 'attack') break;
        assert.equal(event.type, 'move', 'the archer advances along the wall toward an attack position');
      }
      assert.equal(event.type, 'attack');
      assert.equal(event.t, target);
    }
  } finally {
    G.setHiddenFactionUnlocked(false);
    G.setData(previous);
  }
});

test('a low-war commander still deals wall damage when the city has maximum disaster prevention', () => {
  const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === G.SERVING).map((o) => o.id);
  const [a, d] = ids;
  Object.assign(g.officers[a], { soldiers: 800, war: 50 });
  const battle = new Tactical(g, a, d, 5, () => 0, {
    human: 'a', wallSiege: { tier: 'county', disaster: 99 },
  });
  const attacker = { side: 'a', kind: 'inf', idx: 1, x: 6, y: 4, hp: 100 };
  battle.units = [
    { side: 'a', kind: 'gen', idx: 0, x: 2, y: 5, hp: 100 },
    attacker,
    { side: 'd', kind: 'gen', idx: 0, x: 14, y: 5, hp: 100 },
  ];
  battle.side.a.cmd.inf = 'advance';

  const hp = battle.wallSiege.hp, event = battle.act(attacker);
  assert.equal(event.type, 'wall');
  assert.equal(event.damage, 3);
  assert.equal(battle.wallSiege.hp, hp - 3);
});

test('wall damage applies each troop type engineering factor and the 3-point floor', () => {
  for (const [kind, factor, war, disaster] of [['inf', 1, 80, 50], ['cav', 0.7, 80, 50], ['arc', 0.6, 80, 50], ['inf', 1, 81, 99]]) {
    const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === G.SERVING).map((o) => o.id);
    const [a, d] = ids;
    Object.assign(g.officers[a], { soldiers: 800, war });
    const battle = new Tactical(g, a, d, 5, () => 0, {
      human: 'a', wallSiege: { tier: 'county', disaster },
    });
    const attacker = { side: 'a', kind, idx: 1, x: 6, y: 4, hp: 100 };
    battle.units = [
      { side: 'a', kind: 'gen', idx: 0, x: 2, y: 5, hp: 100 },
      attacker,
      { side: 'd', kind: 'gen', idx: 0, x: 14, y: 5, hp: 100 },
    ];
    const defense = battle.wallSiege.disaster * 0.8;
    const multiplier = Math.floor(((G.warStat(battle.side.a.o) * factor - defense) / defense) * 40);
    const expected = Math.max(3, 3 + multiplier);
    assert.equal(battle.attackWall(attacker).damage, expected, `${kind} engineering factor`);
  }
});

test('advancing infantry and archers attack an adjacent wall instead of pacing in front of it', () => {
  const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === G.SERVING).map((o) => o.id);
  const [a, d] = ids;
  for (const id of [a, d]) Object.assign(g.officers[id], { soldiers: 800, war: 85 });
  for (const kind of ['inf', 'arc']) {
    const battle = new Tactical(g, a, d, 5, () => 0, {
      human: 'a', wallSiege: { tier: 'county', disaster: 20 },
    });
    const attacker = { side: 'a', kind, idx: 1, x: 6, y: 4, hp: 100, face: [1, 0] };
    battle.units = [
      { side: 'a', kind: 'gen', idx: 0, x: 2, y: 5, hp: 100, face: [1, 0] },
      attacker,
      { side: 'd', kind: 'gen', idx: 0, x: 14, y: 5, hp: 100, face: [-1, 0] },
      { side: 'd', kind: 'inf', idx: 1, x: 9, y: 4, hp: 100, face: [-1, 0] },
    ];
    const hp = battle.wallSiege.hp, event = battle.act(attacker);
    assert.equal(event.type, 'wall', `${kind} issues an advance order`);
    assert.equal(event.u, attacker);
    assert.ok(event.damage > 0);
    assert.equal(attacker.x, 6, 'the unit attacks rather than wandering along the wall');
    assert.ok(battle.wallSiege.hp < hp);
  }
});

for (const side of ['a', 'd']) for (const [name, dx, dy] of [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]]) {
  test(`an archer of side ${side} shoots a foe 3 squares ${name}`, () => {
    const { t, arc } = board(side, [[7 + dx * 3, 4 + dy * 3]]);
    const p = t.pickTarget(arc, 'advance');
    assert.ok(p?.ranged, 'a ranged shot'); assert.equal(p.unit.x, 7 + dx * 3); assert.equal(p.unit.y, 4 + dy * 3);
  });
}

test('out of range (5 squares) there is no shot; 强弩 reaches 6', () => {
  const plain = board('a', [[12, 4]]), xbow = board('a', [[12, 4]], { xbow: true });
  assert.equal(plain.t.pickTarget(plain.arc, 'advance'), null);
  assert.ok(xbow.t.pickTarget(xbow.arc, 'advance')?.ranged);
});

test('长弓 grants permanent six-square range without blocking other tactics', () => {
  const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === G.SERVING).map((o) => o.id);
  const bow = G.data().equipment.find((e) => e.name === '长弓');
  G.setEquipmentSlots(g.officers[ids[0]], [bow.id, null]);
  const t = new Tactical(g, ids[0], ids[1], 2, () => 0);
  t.map = Array.from({ length: GH }, () => Array(GW).fill(0));
  const arc = { side: 'a', kind: 'arc', idx: 1, x: 7, y: 4, hp: 100 }, foe = { side: 'd', kind: 'inf', idx: 1, x: 13, y: 4, hp: 100 };
  t.units = [arc, foe]; t.side.a.tp = 24;
  assert.equal(t.pickTarget(arc, 'advance')?.unit, foe);
  assert.deepEqual(t.effects('a'), [{ id: 'xbow', on: 'arc', permanent: true }]);
  assert.equal(t.canTactic('a', 'fire'), true);
  assert.deepEqual(t.effects('d'), []);
});

test('火矢 equipment gives only its wearer permanent burning ranged attacks', () => {
  const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === G.SERVING).map((o) => o.id);
  const fireArrow = G.data().equipment.find((e) => e.name === '火矢');
  G.setEquipmentSlots(g.officers[ids[0]], [fireArrow.id, null]);
  const t = new Tactical(g, ids[0], ids[1], 2, () => 0);
  const ownArcher = { side: 'a', kind: 'arc', idx: 1, x: 7, y: 4, hp: 100 };
  const foeArcher = { side: 'd', kind: 'arc', idx: 1, x: 8, y: 4, hp: 100 };
  const ownTarget = { side: 'd', kind: 'inf', idx: 2, x: 10, y: 4, hp: 100 };
  const foeTarget = { side: 'a', kind: 'inf', idx: 2, x: 5, y: 4, hp: 100 };
  assert.equal(t.attack(ownArcher, ownTarget, true).fire, true);
  assert.equal(t.attack(foeArcher, foeTarget, true).fire, false);
  assert.deepEqual(t.effects('a'), [{ id: 'fire', on: 'arc', permanent: true }]);
  assert.deepEqual(t.effects('d'), []);
});

test('青藤杖 starts its wearer with permanent morale that cannot be replaced by 士气向上', () => {
  const previous = G.data();
  G.setData(testData);
  try {
    const zhang = testData.officers.find((o) => o.name === '张角');
    const g = G.newGame(testData.cities[0].faction, 1, 1);
    const battle = new Tactical(g, zhang.id, 0, 2, () => 0), side = battle.side.a, morale = side.F;
    assert.equal(side.fx.morale, PERMANENT_MORALE);
    assert.equal(battle.applyMorale(side), false);
    assert.equal(side.F, morale, 'a repeated 士气向上 does not stack');
    assert.equal(battle.canTactic('a', 'morale'), false, 'the permanent effect cannot be replaced');
    assert.deepEqual(battle.effects('a'), [{ id: 'morale', on: 'all', permanent: true }]);
  } finally {
    G.setData(previous);
  }
});

test('a wall in the way stops the arrow', () => {
  const { t, arc } = board('a', [[10, 4]], { walls: [[9, 4]] });
  assert.equal(t.pickTarget(arc, 'advance'), null);
});

test('a foe alongside is fought hand to hand, not shot', () => {
  const { t, arc } = board('a', [[8, 4]]);
  const p = t.pickTarget(arc, 'advance');
  assert.equal(p?.ranged, false); assert.equal(p.unit.x, 8);
});

test('with a foe alongside on the left, a foe further right is still shot', () => {
  const { t, arc } = board('a', [[6, 4], [10, 4]]);
  const p = t.pickTarget(arc, 'advance');
  assert.ok(p?.ranged); assert.equal(p.unit.x, 10);
});

// 火矢 (S12): only an archer's shot while it lasts is a fire arrow (the view burns those); hand to hand is not.
test('火矢 marks the archers\' shots as fire arrows while it lasts', () => {
  const { t, arc } = board('a', [[10, 4], [8, 4]]);
  const melee = t.attack(arc, t.units[2], false), plain = t.attack(arc, t.units[1], true);
  assert.equal(melee.fire, false); assert.equal(plain.fire, false);
  t.side.a.fx.fire = 3;
  assert.equal(t.attack(arc, t.units[1], true).fire, true);
  assert.equal(t.attack(arc, t.units[2], false).fire, false);
});

// 武将不战死 (T16/T17): a general at 0 HP is taken at SPARED_HP; off, he dies as before. A ruler is taken too since
// 2026-11-26 (the mode gathers officers): he leaves the field, so he cannot stand on his last city at 30 HP for good
// as he did when kept alive there (Desktop 0.2.3, when the war could only be lost on day 30).
function duelBoard(noWarDeath, defRuler = false) {
  const g = G.newGame(4, 1, 1); g.noWarDeath = noWarDeath;
  const rulers = new Set(g.factions.map((f) => f.ruler));
  const plain = g.officers.filter((o) => o.status === 2 && !rulers.has(o.id)).map((o) => o.id);
  const dId = defRuler ? g.factions.find((f) => f.ruler != null).ruler : plain[1];
  const t = new Tactical(g, plain[0], dId, 2, () => 0);
  t.map = Array.from({ length: GH }, () => Array(GW).fill(0));
  t.units = [{ side: 'a', kind: 'gen', idx: 0, x: 5, y: 4, hp: 50, id: plain[0] }, { side: 'd', kind: 'gen', idx: 0, x: 9, y: 4, hp: 1, id: dId },
    { side: 'a', kind: 'inf', idx: 1, x: 8, y: 4, hp: 100 }];
  t.side.d.hp = 1; t.side.a.F = 99;
  return { t, g, dId };
}
test('off: a general struck to 0 HP dies', () => {
  const { t } = duelBoard(false);
  const ev = t.attack(t.units[2], t.units[1], false);
  assert.ok(ev.kill); assert.equal(t.side.d.fate, 'dead'); assert.equal(t.result().d.fate, 'dead');
});
test('不战死: a general struck to 0 HP is captured and comes out with 30 HP', () => {
  const { t } = duelBoard(true);
  const ev = t.attack(t.units[2], t.units[1], false);
  assert.equal(ev.kill, false); assert.equal(ev.spared, 'captured');
  const r = t.result(); assert.equal(r.d.fate, 'captured'); assert.equal(r.d.hp, G.SPARED_HP); assert.equal(r.why, 'capture');
});
test('不战死: a ruler struck to 0 HP is captured like anyone else', () => {
  const { t } = duelBoard(true, true);
  const ev = t.attack(t.units[2], t.units[1], false);
  assert.equal(ev.kill, false); assert.equal(ev.spared, 'captured');
  const r = t.result(); assert.equal(r.d.fate, 'captured'); assert.equal(r.d.hp, G.SPARED_HP); assert.equal(r.why, 'capture');
});
test('不战死: a ruler felled in a 单挑 is captured, and leaves no 宝物', () => {
  const { t, dId } = duelBoard(true, true);
  t.duel = { result: { dead: dId, winner: t.side.a.id } };
  const end = t.resolveDuel();
  assert.equal(end.res.dead, null); assert.equal(end.res.captured, dId); assert.equal(end.res.loot, undefined); assert.equal(t.result().d.fate, 'captured');
});
test('off: a ruler struck to 0 HP dies, as in the original', () => {
  const { t } = duelBoard(false, true);
  const ev = t.attack(t.units[2], t.units[1], false);
  assert.ok(ev.kill); assert.equal(t.result().d.fate, 'dead');
});
test('不战死: a 单挑 fall becomes a capture', () => {
  const { t, dId } = duelBoard(true);
  t.duel = { result: { dead: dId, winner: t.side.a.id } };
  const end = t.resolveDuel();
  assert.equal(end.res.dead, null); assert.equal(end.res.captured, dId); assert.equal(t.result().d.fate, 'captured');
});


// On the war map a ruler brought to 0 HP under 武将不战死 is taken, by a 计略 or a 白兵, enemy or the player's own,
// commanding or not: he leaves the field (he does not stay on it at 30 HP), and the log says 被擒.
function rulerWar(commander, human = null) {
  const g = G.newGame(4, 1, 1); g.noWarDeath = true;
  const foeNear = (i, c) => G.roads(c).find((n) => g.cities[n].faction !== i && g.cities[n].faction !== G.NONE && g.cities[n].officers.length);
  const f = g.factions.findIndex((x, i) => {
    const c = x?.ruler != null && g.cities.find((c) => c.faction === i && c.officers.includes(x.ruler));
    return c && c.officers.length >= 2 && foeNear(i, c.id) != null;
  });
  const ruler = g.factions[f].ruler, home = g.cities.find((c) => c.officers.includes(ruler)).id, to = foeNear(f, home);
  const ids = [g.cities[to].officers[0]], other = g.cities[home].officers.find((x) => x !== ruler);
  for (const id of [...ids, ruler, other]) g.officers[id].soldiers = 800;
  // the ruler defends his city; the attacker comes from the neighbour
  const w = setupWar(g, { from: to, to: home, ids, commander: ids[0], gold: 100, rice: 400 });
  const lead = commander ? ruler : other; w.def.ids = [lead, ...w.def.ids.filter((x) => x !== lead)]; // the first one commands
  const field = new Field(g, w, human);
  return { g, w, field, ruler: field.units.find((u) => u.id === ruler), foe: field.units.find((u) => u.side === 'att') };
}
test('a strategic siege wall blocks movement, then clears and survives a save round-trip', () => {
  const { g, w, field, foe } = rulerWar(false, 'att');
  field.setWallSiege({ tier: 'county', coefficient: 11, disaster: 20, maxHp: 220, hp: 220 });
  assert.equal(field.wallCells.length, 16, 'a one-cell-thick perimeter surrounds the castle with one cell inside it');
  assert.ok(field.alive.every((u) => !field.isWallCell(u.x, u.y)), 'the perimeter does not overlap the initial deployment');
  const wall = field.wallCells[0], mobility = field.mobility(foe);
  assert.equal(field.isWallCell(wall.x, wall.y), true);
  assert.equal(field.cost(foe, wall.x, wall.y), Infinity);
  assert.equal(field.move(foe, wall.x, wall.y, 1), false);
  assert.equal(field.mobility(foe), mobility, 'a blocked move spends no mobility');
  field.wallSiege.hp = 0;
  assert.equal(field.isWallCell(wall.x, wall.y), false, 'broken wall cells become passable');
  const restored = Field.restore(g, w, field.snapshot());
  assert.equal(restored.wallCells.length, 16);
  assert.equal(restored.wallSiege.hp, 0);
  assert.equal(restored.isWallCell(wall.x, wall.y), false);
});

test('attacking an adjacent strategic wall starts a wall battle and syncs its HP', () => {
  const { field, foe } = rulerWar(false, 'att');
  field.setWallSiege({ tier: 'county', coefficient: 11, disaster: 20, maxHp: 220, hp: 220 });
  const { x: cx, y: cy } = field.siegeCenter;
  const wall = field.wallCells.find(({ x, y }) => Math.abs(x - cx) === 2 && y === cy && field.inside(x - 1, y)
    && field.alive.every((u) => u === foe || u.x !== x - 1 || u.y !== y));
  assert.ok(wall, 'there is a free attacker cell outside the perimeter');
  foe.x = wall.x - 1; foe.y = wall.y;
  assert.deepEqual(field.wallTargets(foe), [wall]);
  const result = field.attackWall(foe);
  assert.ok(result.pending?.wallSiege);
  result.pending.deploy();
  result.pending.wallSiege.hp = 100;
  result.settle();
  assert.equal(field.wallSiege.hp, 100);
});
test('the AI attacker chooses a wall battle when adjacent to the strategic perimeter', () => {
  const { field, foe } = rulerWar(false, 'def');
  field.setWallSiege({ tier: 'county', coefficient: 11, disaster: 20, maxHp: 220, hp: 220 });
  const { x: cx, y: cy } = field.siegeCenter;
  const wall = field.wallCells.find(({ x, y }) => Math.abs(x - cx) === 2 && y === cy && field.inside(x - 1, y)
    && field.alive.every((u) => u === foe || u.x !== x - 1 || u.y !== y));
  assert.ok(wall, 'there is a free attacker cell outside the perimeter');
  foe.x = wall.x - 1; foe.y = wall.y;
  const act = field.aiDecide(foe);
  assert.equal(act.type, 'attack');
  assert.equal(act.res.wallAttack, true);
  assert.ok(act.res.pending?.wallSiege);
});
test('a war-map attack on a castle defender starts and updates the wall siege', () => {
  const { field, ruler, foe } = rulerWar(false, 'def');
  const defender = field.side('def').find((u) => field.terr(u.x, u.y) === CASTLE);
  assert.ok(defender, 'a defender occupies the castle tile');
  field.wallSiege = { tier: 'county', coefficient: 11, disaster: 20, maxHp: 220, hp: 220 };
  const result = field.attack(foe, defender);
  assert.ok(result.pending?.wallSiege);
  result.pending.deploy();
  result.pending.wallSiege.hp = 100;
  result.settle();
  assert.equal(field.wallSiege.hp, 100);
});
for (const [commander, human] of [[true, null], [false, null], [false, 'def']]) {
  test(`不战死: ${human ? "the player's" : 'a'} ruler ${commander ? 'commanding' : 'not commanding'} felled by 落石 is captured`, () => {
    const { g, field, ruler, foe } = rulerWar(commander, human);
    g.officers[ruler.id].hp = 1; field.r = () => 0; foe.x = ruler.x; foe.y = ruler.y + (ruler.y > 0 ? -1 : 1); // within reach
    const res = field.cast(foe, 9, ruler, true);
    assert.ok(res.hit, '落石 hit');
    assert.equal(g.officers[ruler.id].status, G.SERVING); assert.notEqual(g.officers[ruler.id].status, G.DEAD);
    assert.equal(ruler.gone, true); assert.equal(ruler.fate, 'captured');
    assert.equal(g.officers[ruler.id].hp, G.SPARED_HP); assert.equal(ruler.capturedBy, 'att');
    assert.match(res.lines.join(' '), /被擒/); assert.doesNotMatch(res.lines.join(' '), /阵亡|负伤|坚守/);
    assert.equal(field.woundedPick, undefined, 'no city to pick');
    if (commander) assert.deepEqual(field.over, { loser: 'def', why: 'commander' }); else { assert.equal(field.over, null); field.end('att', 'timeout'); }
    assert.ok(field.result().captured.byAtt.includes(ruler.id), 'settled as a prisoner of the attacker');
  });
}
test('不战死: a ruler captured in a 白兵 leaves the field and the war ends with his command', () => {
  const { g, field, ruler, foe } = rulerWar(true);
  field.applySkirmish(foe, ruler, { a: { soldiers: 500, hp: 40, fate: null }, d: { soldiers: 300, hp: G.SPARED_HP, fate: 'captured' } });
  assert.equal(g.officers[ruler.id].status, G.SERVING); assert.notEqual(g.officers[ruler.id].status, G.DEAD);
  assert.equal(ruler.fate, 'captured'); assert.equal(ruler.gone, true);
  assert.deepEqual(field.over, { loser: 'def', why: 'commander' });
});
// A whole 白兵 played out on a real field: the ruler's 0 HP reaches the war map as a capture, not as a wound.
test('不战死: a 白兵 that brings a ruler to 0 HP settles as his capture on the war map', () => {
  const { g, field, ruler, foe } = rulerWar(true);
  g.officers[ruler.id].hp = 1; g.officers[foe.id].war = 100; g.officers[foe.id].hp = 100;
  foe.x = ruler.x; foe.y = ruler.y + (ruler.y > 0 ? -1 : 1);
  const res = field.attack(foe, ruler);
  if (res.pending) res.auto();
  assert.equal(res.d.fate, 'captured'); assert.equal(g.officers[ruler.id].status, G.SERVING);
  assert.notEqual(g.officers[ruler.id].status, G.DEAD); assert.equal(ruler.gone, true);
  assert.ok(field.result().captured.byAtt.includes(ruler.id));
});

// 白兵 retreat pursuit on a real war (docs/原版白兵撤退追击逻辑与修复交接_2026-11-07.md): the player's commander
// withdraws, is pursued at his edge, and the war map gets the HP the pursuit left (and a record round trip keeps it);
// a pursuit to 0 is a capture, and a captured commander ends the war.
for (const [label, draws, alive] of [['survives', [50, 8], true], ['dies', [50, 9], false]]) {
  test(`白兵 retreat pursuit on the war map: the commander ${label}`, () => {
    const { g, field, ruler, foe } = rulerWar(true, 'def');
    g.noWarDeath = false; // the original rule: a pursuit to 0 is a death
    g.officers[ruler.id].hp = alive ? 40 : 14;
    foe.x = ruler.x; foe.y = ruler.y + (ruler.y > 0 ? -1 : 1);
    const res = field.attack(foe, ruler), b = res.pending;
    assert.ok(b, 'the player fights it');
    b.deploy(); b.withdrawAll('d'); b.aiCommands('a');
    const orig = b.pursue.bind(b); let n = 0;
    b.pursue = (s) => { n++; const r0 = b.r, q = [...draws]; b.r = (k) => (q.length ? q.shift() % k : r0(k)); try { return orig(s); } finally { b.r = r0; } };
    b.gen('d').x = GW - 1; for (const u of b.units) if (u.side === 'a') u.x = 0; // the foe far off: no 单挑 on the way
    for (let i = 0; i < 2000 && !b.over; i++) { const ev = b.step(); if (b.duel) b.autoDuel(); else if (!ev && !b.over) break; }
    assert.equal(b.over.why, alive ? 'retreat' : 'dead'); assert.equal(n, 1);
    res.settle();
    const o = g.officers[ruler.id];
    if (alive) {
      assert.equal(o.hp, 27); assert.notEqual(o.status, G.DEAD); assert.ok(!ruler.gone); assert.equal(field.over, null);
      assert.equal(JSON.parse(JSON.stringify(g)).officers[ruler.id].hp, 27, 'the record keeps it');
    } else {
      assert.equal(o.hp, 0); assert.equal(o.status, G.DEAD); assert.equal(ruler.fate, 'dead');
      assert.deepEqual(field.over, { loser: 'def', why: 'commander' });
    }
  });
}

// A ruler under 武将不战死 still 退却s by the AI rule only into a city with room (adversarial review R6): an overflow
// there would turn him 下野 after the war.
test('不战死: an AI ruler does not 退却 into a full city', () => {
  const g = G.newGame(4, 1, 1); g.noWarDeath = true;
  const f = g.factions.findIndex((x, i) => x?.ruler != null && g.cities.some((c) => c.faction === i && c.officers.includes(x.ruler)
    && G.roads(c.id).some((n) => g.cities[n].faction !== i && g.cities[n].faction !== G.NONE && g.cities[n].officers.length)));
  const ruler = g.factions[f].ruler, home = g.cities.find((c) => c.officers.includes(ruler)).id;
  const to = G.roads(home).find((n) => g.cities[n].faction !== f && g.cities[n].faction !== G.NONE && g.cities[n].officers.length);
  for (const id of [ruler, g.cities[to].officers[0]]) g.officers[id].soldiers = 800;
  const w = setupWar(g, { from: home, to, ids: [ruler], commander: ruler, gold: 100, rice: 400 });
  const field = new Field(g, w, null), u = field.units.find((x) => x.id === ruler);
  let n = 0;
  for (const c of new Set([home, ...G.roads(to)])) for (let i = g.cities[c].officers.length; i < 10; i++) field.units.push({ id: -1 - n++, side: 'att', gone: true, fate: 'retreat', to: c });
  assert.ok(field.retreatTargets(u).includes(home), 'the AI rule alone would send him home');
  assert.deepEqual(field.roomTargets(u), [], 'every city he could go to is full');
  g.officers[ruler].soldiers = 200; g.officers[ruler].hp = 30; // weak enough for the AI's 退却
  const act = field.aiDecide(u);
  assert.notEqual(act?.type, 'retreat', 'no 退却 into a full city');
  assert.equal(u.gone, false);
});

// After the war, units that walked off are placed in their cities, an overflow turning 下野. Under 武将不战死 a
// ruler is placed first and is never the one pushed out, whoever retreated after him (adversarial review, round 5).
for (const on of [true, false]) {
  test(`${on ? '不战死' : 'off'}: settling two retreats into a city with one free place, the ruler ${on ? 'keeps it' : 'goes by unit order'}`, () => {
    const g = G.newGame(4, 1, 1); g.noWarDeath = on;
    const f = g.factions.findIndex((x, i) => x?.ruler != null && g.cities.some((c) => c.faction === i && c.officers.includes(x.ruler) && c.officers.length >= 2
      && G.roads(c.id).some((n) => g.cities[n].faction !== i && g.cities[n].faction !== G.NONE && g.cities[n].officers.length)));
    const ruler = g.factions[f].ruler, home = g.cities.find((c) => c.officers.includes(ruler)).id;
    const other = g.cities[home].officers.find((x) => x !== ruler);
    const to = G.roads(home).find((n) => g.cities[n].faction !== f && g.cities[n].faction !== G.NONE && g.cities[n].officers.length);
    const w = setupWar(g, { from: home, to, ids: [other, ruler], commander: other, gold: 100, rice: 400 });
    // fill the home city to 9: one place left for the two who walk back
    for (const c of g.cities) if (c.id !== home) for (let i = 0; g.cities[home].officers.length < 9 && i < c.officers.length; ) {
      const id = c.officers[i]; if (g.officers[id].faction === f && !G.isRuler(g, id)) { c.officers.splice(i, 1); g.cities[home].officers.push(id); } else i++;
    }
    while (g.cities[home].officers.length < 9) g.cities[home].officers.push(g.cities[home].officers[0]); // padding, never settled
    assert.equal(g.cities[home].officers.length, 9);
    resolveWar(g, w, { loser: 'att', survivors: { att: [other, ruler], def: [...w.def.ids] }, dead: [], captured: { byAtt: [], byDef: [] },
      retreated: [{ id: other, city: home }, { id: ruler, city: home }], chests: { att: w.att, def: w.def } });
    if (on) { assert.ok(g.cities[home].officers.includes(ruler), 'the ruler is in his city'); assert.notEqual(g.officers[ruler].status, G.RONIN); }
    else assert.equal(g.officers[ruler].status, G.RONIN, 'the original rule: placed in unit order, the overflow 下野');
  });
}

// 单挑斩杀的宝物 (research/death-succession-events-evidence.md §5): these enter the winner's faction inventory and are owned by the winner.
function slay(deadId, { draw = 0, level = 3, noWarDeath = false, g = G.newGame(4, 1, 1) } = {}) {
  g.noWarDeath = noWarDeath;
  const rulers = new Set(g.factions.map((f) => f?.ruler));
  const win = g.officers.find((o) => o.status === 2 && !rulers.has(o.id) && ![131, 173, 182, 222].includes(o.id) && o.id !== deadId).id;
  g.officers[win].level = level; g.officers[win].weapon = 0; g.officers[win].armor = 0;
  const factionOf = (id) => g.cities.find((c) => c.officers.includes(id))?.faction;
  const factions = { a: factionOf(win), d: factionOf(deadId) };
  assert.ok(Number.isInteger(factions.a) && Number.isInteger(factions.d), 'duel loot requires both side factions');
  const t = new Tactical(g, win, deadId, 2, () => draw, { factions });
  t.units = [{ side: 'a', kind: 'gen', idx: 0, x: 5, y: 4, hp: 50, id: win }, { side: 'd', kind: 'gen', idx: 0, x: 6, y: 4, hp: 0, id: deadId }];
  t.duel = { result: { dead: deadId, winner: win } };
  return { res: t.resolveDuel().res, o: g.officers[win], g, factions };
}
test('单挑斩杀君主: 初始特殊装备按装备掉落进入击杀方装备库', () => {
  for (const [deadId, eq] of [[131, 6], [173, 7], [182, 5], [222, 31]]) {
    const { res, o, g, factions } = slay(deadId, { draw: 99, level: 1 });
    assert.equal(res.loot.eq, eq);
    assert.equal(G.specialInventoryCount(g, factions.a, eq), 1);
    assert.ok(o && !G.equipmentSlots(g.officers[deadId]).includes(eq));
  }
});
test('单挑斩杀: another ruler gives 龙牙刀 below 50, once a game; a plain officer nothing', () => {
  const g = G.newGame(4, 1, 1), other = g.factions.find((f) => f && f.ruler != null && ![131, 173, 182, 222].includes(f.ruler)).ruler;
  assert.equal(slay(other, { draw: 50, g }).res.loot, undefined); assert.ok(!g.dragonFang);
  const drop = slay(other, { draw: 49, g });
  assert.equal(drop.res.loot.eq, 14); assert.equal(g.specialItemOwners[14], drop.o.id); assert.equal(g.dragonFang, true);
  assert.equal(slay(other, { draw: 0, g }).res.loot, undefined);
  const rulers = new Set(g.factions.map((f) => f?.ruler));
  const plain = g.officers.find((o) => o.status === 2 && !rulers.has(o.id) && ![131, 173, 182, 222].includes(o.id)).id;
  assert.equal(slay(plain, { g: G.newGame(4, 1, 1) }).res.loot, undefined);
});
test('单挑斩杀: under 不战死 a ruler is taken, not slain, so 马腾 gives no 青釭剑', () => {
  const { res, o } = slay(182, { noWarDeath: true }); assert.equal(res.dead, null); assert.equal(res.captured, 182); assert.equal(res.loot, undefined); assert.equal(o.weapon, 0);
});

// Contact between the generals (feedback R02, 2026-11-02): a 退却 order on the foe's side, his AI withdrawal or a
// 咒缚 on him does not shield him from a 单挑; only a general who has just broken off a duel gets his own next
// action to fall back, so the foe's next step does not pull him straight back into it.
function contact({ foeCmd = 'advance', bind = false } = {}) {
  const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === 2).map((o) => o.id);
  const t = new Tactical(g, ids[0], ids[1], 2, () => 0);
  t.map = Array.from({ length: GH }, () => Array(GW).fill(0));
  const a = { side: 'a', kind: 'gen', idx: 0, x: 7, y: 4, hp: 80, id: ids[0] }, d = { side: 'd', kind: 'gen', idx: 0, x: 8, y: 4, hp: 80, id: ids[1] };
  t.units = [a, d];
  t.side.a.cmd.gen = 'advance'; t.side.d.cmd.gen = foeCmd;
  if (bind) t.side.a.fx.bind = 3; // 咒缚 cast by a on d
  return { t, a, d };
}
for (const [label, o] of [['first contact', {}], ['the foe under 退却 orders', { foeCmd: 'retreat' }], ['the foe bound while retreating', { foeCmd: 'retreat', bind: true }], ['the foe waiting', { foeCmd: 'wait' }]]) {
  test(`contact with ${label} starts a 单挑`, () => {
    const { t, a } = contact(o);
    assert.equal(t.act(a).type, 'duel');
  });
}
test('contact with a withdrawing AI side starts a 单挑', () => {
  const { t, a } = contact();
  t.side.d.withdraw = true; t.aiCommands('d');
  assert.equal(t.side.d.cmd.gen, 'retreat');
  assert.equal(t.act(a).type, 'duel');
});
test('the mover under 退却 orders does not start one himself', () => {
  const { t, d } = contact({ foeCmd: 'retreat' });
  assert.notEqual(t.act(d).type, 'duel');
});
// A chase is not contact (devblog #99, 2026-11-03): A519 picks a target only as an action starts, and a step ends the action
// (A5F3 → A9BD → A606) with no second look, so a general who only catches a foe withdrawing at his own pace never meets him.
test('a step that ends beside a withdrawing general does not start a 单挑, as in the original', () => {
  const { t, a, d } = contact();
  t.side.d.withdraw = true; t.aiCommands('d');
  a.x = d.x - 2; a.y = d.y; t.side.a.cmd.gen = 'advance';
  assert.equal(t.act(a).type, 'move');
  assert.equal(Math.abs(a.x - d.x) + Math.abs(a.y - d.y), 1, 'he stands beside him');
  assert.equal(t.act(d).type, 'move', 'and the foe walks off on his own action');
});
test('a general who broke off a 单挑 falls back first; once his action has passed, contact starts one again', () => {
  const { t, a, d } = contact();
  t.startDuel('a'); t.duel.result = { retreated: t.side.d.id };
  t.resolveDuel();
  assert.equal(t.side.d.cmd.gen, 'retreat');
  assert.notEqual(t.act(a).type, 'duel', 'the foe\'s very next step does not re-enter the duel');
  a.x = 7; a.y = 4; // and stands beside him again
  t.side.a.fx.bind = 3; // 咒缚 on him: he cannot get away
  assert.equal(t.act(d).bound, true, 'his own action passes bound in place');
  assert.equal(t.act(a).type, 'duel', 'still beside him after his own action: contact starts a duel');
});

// AI withdrawal counts the men on the field (D32A: a squad that has left the board is not counted; devblog #99, 2026-11-03):
// the player's general alone, his squads off the board with their men kept, is no threat. The kept men still count at the
// end (troops): a squad's 退却 does not lose them.
function standoff({ mine = [[100, false]], foe = [[100, false]], round = 4 } = {}) {
  const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === 2).map((o) => o.id);
  const t = new Tactical(g, ids[0], ids[1], 2, () => 0), squad = (side) => ([hp, out, dead], i) => ({ side, kind: 'inf', idx: i + 1, x: out ? -1 : 2 + i, y: side === 'a' ? 1 : 8, hp, out, dead });
  t.human = 'a'; t.round = round;
  t.units = [{ side: 'a', kind: 'gen', idx: 0, x: 0, y: 0, id: ids[0] }, { side: 'd', kind: 'gen', idx: 0, x: GW - 1, y: GH - 1, id: ids[1] }, ...foe.map(squad('a')), ...mine.map(squad('d'))];
  return t;
}
const tens = (n, flag) => Array.from({ length: n }, () => [100, flag]);
const withdraws = (o) => { const t = standoff(o); t.endRound(); return !!t.side.d.withdraw; };
test('an AI side does not withdraw from squads that have left the board', () => {
  assert.equal(withdraws({ foe: tens(10, true) }), false);
});
test('an AI side withdraws from the same men on the board', () => {
  assert.equal(withdraws({ foe: tens(10, false) }), true);
});
test('only the squads still on the board make up the 400 margin', () => {
  assert.equal(withdraws({ foe: [...tens(5, true), ...tens(5, false)] }), false); // 500 is not over 100+400
  assert.equal(withdraws({ foe: [...tens(4, true), ...tens(6, false)] }), true);
});
test("an AI side's own squads off the board do not count as its strength", () => {
  assert.equal(withdraws({ mine: [[100, false], ...tens(2, true)], foe: tens(6, false) }), true);
});
test('a squad off the board still counts in the men kept at the end; a dead one does not', () => {
  const t = standoff({ foe: [[100, true], [60, false], [40, false, true]] });
  assert.equal(t.troops('a'), 160); assert.equal(t.fielded('a'), 60);
});
test('the AI 咒缚 reads the men on the board too', () => {
  const t = standoff({ mine: tens(6, false), foe: tens(9, true) });
  t.side.d.tp = 3; t.aiTactic('d');
  assert.equal(t.side.d.tp, 0, 'a general alone on the board, 900 men off it: under 200, so the 3 points go on 咒缚');
});

// 爆炎 is an instant blow, so the player may throw it while another tactic of theirs runs (devblog #131, 2026-11-04);
// the other tactics still wait for it to lapse, and the AI keeps the original's rule (AAF0: nothing while one runs).
function blastField() {
  const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === 2).map((o) => o.id);
  const t = new Tactical(g, ids[0], ids[1], 2, () => 0);
  t.side.a.tp = t.side.d.tp = 24;
  t.units = [
    { side: 'a', kind: 'gen', idx: 0, x: 4, y: 4, hp: 80, id: ids[0] }, { side: 'd', kind: 'gen', idx: 0, x: 11, y: 4, hp: 80, id: ids[1] },
    { side: 'a', kind: 'inf', idx: 1, x: 9, y: 3, hp: 100 }, { side: 'a', kind: 'inf', idx: 2, x: 9, y: 4, hp: 100 }, { side: 'a', kind: 'inf', idx: 3, x: 9, y: 5, hp: 100 },
    { side: 'd', kind: 'inf', idx: 1, x: 6, y: 3, hp: 100 }, { side: 'd', kind: 'inf', idx: 2, x: 6, y: 4, hp: 100 }, { side: 'd', kind: 'inf', idx: 3, x: 6, y: 5, hp: 100 },
  ];
  return t;
}
for (const fx of ['bind', 'xbow', 'fire', 'morale']) test(`爆炎 can be thrown while our ${fx} runs, and it leaves the effect running`, () => {
  const t = blastField(); t.side.a.fx[fx] = 3;
  assert.equal(t.canTactic('a', 'blast'), true);
  const ev = t.tactic('a', 'blast');
  assert.equal(ev.ok, true); assert.equal(ev.hits.length, 3, 'the 3×3 two cells ahead holds three squads');
  assert.equal(t.side.a.tp, 12); assert.equal(t.side.a.fx[fx], 3);
});
test('the other tactics still wait while one runs', () => {
  const t = blastField(); t.side.a.fx.bind = 3;
  for (const id of ['bind', 'taunt', 'xbow', 'morale', 'fire']) {
    assert.equal(t.canTactic('a', id), false, id);
    assert.equal(t.tactic('a', id).ok, false, id);
  }
  assert.equal(t.side.a.tp, 24, 'nothing spent');
});
test('爆炎 still needs its 12 points while another tactic runs', () => {
  const t = blastField(); t.side.a.fx.bind = 3; t.side.a.tp = 11;
  assert.equal(t.tactic('a', 'blast').ok, false); assert.equal(t.side.a.tp, 11);
});
test('the AI keeps the rule: no 爆炎 while its own tactic runs, the same field draws one when none does', () => {
  const free = blastField(); free.aiTactic('d');
  assert.equal(free.side.d.tp, 12, 'three squads in reach: the AI throws 爆炎');
  const held = blastField(); held.side.d.fx.bind = 3; held.aiTactic('d');
  assert.equal(held.side.d.tp, 24, 'under its own 咒缚 the AI casts nothing');
  assert.equal(held.events?.length ?? 0, 0);
});

// 爆炎 flies along the general's facing (Angurvadel@bilibili, D87; the original's B211→B25B, replayed by
// tools/replay_skirmish_blast_facing_probes.py): two cells from where he stands, up, down, left or right; a march sets the
// facing and keeps it, a blow or a shot turns him for the stroke alone (A61D / A75B write the byte back). The attacker
// starts facing right, the defender left (B548). A landing off the board is no blast (B440): the points go, nothing bursts.
function faceField(side, at = [8, 5]) {
  const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === 2).map((o) => o.id);
  const t = new Tactical(g, ids[0], ids[1], 2, () => 0);
  t.map = Array.from({ length: GH }, () => Array(GW).fill(0));
  t.side.a.tp = t.side.d.tp = 24;
  const foe = side === 'a' ? 'd' : 'a';
  t.units = [{ side, kind: 'gen', idx: 0, x: at[0], y: at[1], hp: 80, id: t.side[side].id }, { side: foe, kind: 'gen', idx: 0, x: 0, y: 0, hp: 80, id: t.side[foe].id }];
  return { t, gen: t.units[0] };
}
for (const side of ['a', 'd']) {
  test(`爆炎 of side ${side} lands where the general faces, two cells off`, () => {
    for (const [face, at] of [[[0, -1], [8, 3]], [[0, 1], [8, 7]], [[-1, 0], [6, 5]], [[1, 0], [10, 5]]]) {
      const { t, gen } = faceField(side); gen.face = face;
      const ev = t.tactic(side, 'blast');
      assert.equal(ev.ok, true); assert.deepEqual(ev.center, at, String(face));
    }
  });
  test(`side ${side} starts facing ${side === 'a' ? 'right' : 'left'}, as the original deploys`, () => {
    const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === 2).map((o) => o.id);
    const t = new Tactical(g, ids[0], ids[1], 2, () => 0);
    for (const u of t.units.filter((x) => x.side === side)) assert.deepEqual(u.face, side === 'a' ? [1, 0] : [-1, 0]);
  });
}
test('a march turns the general and he keeps facing that way; a blow turns him only for the stroke', () => {
  const { t, gen } = faceField('a'); t.units[1].x = 8; t.units[1].y = 0; // the foe general straight up
  t.side.a.cmd.gen = 'advance';
  const ev = t.act(gen);
  assert.equal(ev.type, 'move'); assert.deepEqual(ev.to, [8, 4]); assert.deepEqual(gen.face, [0, -1]);
  assert.deepEqual(t.tactic('a', 'blast').center, [8, 2], 'thrown up the column he marched');
  const foe = { side: 'd', kind: 'inf', idx: 1, x: 9, y: 4, hp: 100 }; t.units.push(foe);
  assert.equal(t.act(gen).type, 'attack'); assert.deepEqual(gen.face, [0, -1], 'striking the squad on his right leaves him facing up');
});
test('爆炎 landing off the board bursts nowhere: the 12 points go, no squad is hit', () => {
  const { t, gen } = faceField('a', [8, 1]); gen.face = [0, -1];
  t.units.push({ side: 'd', kind: 'inf', idx: 1, x: 8, y: 0, hp: 100 });
  assert.equal(t.blastAt('a'), null, 'no landing cell');
  const ev = t.tactic('a', 'blast');
  assert.equal(ev.ok, true); assert.equal(ev.center, null); assert.deepEqual(ev.hits, []); assert.equal(t.side.a.tp, 12);
  gen.y = 2; assert.deepEqual(t.blastAt('a'), [8, 0], 'the top row is still on the board');
});
test('the AI counts the 3×3 one to three cells before its general, by his facing, as the original (D4AA)', () => {
  // the original's tables for up and down are each other's: facing up it counts the squads below him (and throws up)
  for (const [face, cells, want] of [
    [[1, 0], [[9, 5], [10, 4], [11, 6]], true], [[1, 0], [[12, 5], [10, 7]], false], // right: x+1..3, y−1..1; x+4 or y+2 is out
    [[-1, 0], [[7, 5], [5, 4]], true], [[0, -1], [[8, 6], [7, 8]], true], [[0, -1], [[8, 4], [7, 2]], false], [[0, 1], [[8, 4], [9, 2]], true],
  ]) {
    const { t, gen } = faceField('d'); gen.face = face; t.units[1].x = 15; t.units[1].y = 9;
    cells.forEach(([x, y], i) => t.units.push({ side: 'a', kind: 'inf', idx: i + 1, x, y, hp: 100 }));
    t.aiTactic('d');
    assert.equal(t.events?.[0]?.id === 'blast', want, `${face} ${JSON.stringify(cells)}`);
  }
});

// The tactic badges (暴力倾向@devblog, 2026-11-13) read effects(): what works on a side, whoever cast it. 咒缚's counter is kept on
// the caster (act() reads it there), so the bound general's side is the other one; 强弩 and 火矢 are the side's own archers', 士气向上
// every unit's; a counter that has run out is gone.
test('effects() names what works on each side: the foe\'s 咒缚 on its general, its own 强弩 / 火矢 / 士气向上', () => {
  const { t } = board('a', []);
  assert.deepEqual([t.effects('a'), t.effects('d')], [[], []], 'nothing runs at first');
  t.side.a.fx.bind = 4; t.side.d.fx.xbow = 3;
  assert.deepEqual(t.effects('a'), [], 'the caster of 咒缚 wears nothing for it');
  assert.deepEqual(t.effects('d'), [{ id: 'bind', n: 4, on: 'gen', bad: true }, { id: 'xbow', n: 3, on: 'arc' }]);
  t.side.a.fx = { bind: 0, fire: 2 }; t.side.d.fx = { xbow: 0, morale: 1 };
  assert.deepEqual(t.effects('a'), [{ id: 'fire', n: 2, on: 'arc' }]);
  assert.deepEqual(t.effects('d'), [{ id: 'morale', n: 1, on: 'all' }]);
  // an AI cast settles at the round's end and is told by its queued event: nothing shows until that event has gone out
  t.side.a.fx = { bind: 4 }; t.side.d.fx = { xbow: 3 }; t.events = [{ type: 'tactic', side: 'a', id: 'bind', ok: true }, { type: 'tactic', side: 'd', id: 'xbow', ok: true }];
  assert.deepEqual([t.effects('a'), t.effects('d')], [[], []], 'not before the banner');
  t.events.shift();
  assert.deepEqual(t.effects('d'), [{ id: 'bind', n: 4, on: 'gen', bad: true }], 'the 咒缚 once told; the 强弩 still waits');
  t.events.shift();
  assert.deepEqual(t.effects('d').map((e) => e.id), ['bind', 'xbow']);
});

// 全军待机 / 全军包围 (the console's 全军 buttons): one order for every troop type; 全军撤退 is the same call.
test('commandAll gives every troop type the one order', () => {
  const g = G.newGame(4, 1, 1), ids = g.officers.filter((o) => o.status === 2).map((o) => o.id), b = new Tactical(g, ids[0], ids[1], 2, () => 0);
  b.side.a.cmd.gen = 'retreat';
  for (const c of ['wait', 'surround']) { b.commandAll('a', c); assert.deepEqual(Object.values(b.side.a.cmd), ['wait', 'wait', 'wait', 'wait'].map(() => c)); }
  assert.ok(Object.values(b.side.d.cmd).every((c) => c !== 'surround'), "the foe's orders are his own");
  b.withdrawAll('a'); assert.ok(Object.values(b.side.a.cmd).every((c) => c === 'retreat'));
  assert.throws(() => b.commandAll('a', 'charge'), /unknown command/);
});
