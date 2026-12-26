import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../src/core/game.js';
import { Field } from '../src/core/field.js';
import { setupWar } from '../src/core/warcore.js';

const D = JSON.parse(readFileSync(new URL('../data/game-data.json', import.meta.url)));
G.setData(D);

function battle(individualMobility) {
  const g = G.newGame(4, 1, 23);
  g.individualMobility = individualMobility;
  const from = g.cities.find((city) => city.faction === g.player && city.officers.length >= 2
    && G.roads(city.id).some((id) => g.cities[id].faction !== g.player && g.cities[id].faction !== G.NONE && g.cities[id].officers.length));
  assert.ok(from);
  const to = G.roads(from.id).map((id) => g.cities[id]).find((city) => city.faction !== g.player && city.faction !== G.NONE && city.officers.length);
  const ids = from.officers.slice(0, 2), horse = D.equipment.find((item) => item?.name === '骏马').id;
  G.setEquipmentSlots(g.officers[ids[0]], [G.equipmentOfKind(g.officers[ids[0]], 'weapon'), horse]);
  const war = setupWar(g, { from: from.id, to: to.id, ids, commander: ids[0], gold: 100, rice: 4000 });
  return { g, war, field: new Field(g, war, 'att'), ids };
}

test('action-point setting defaults to shared and old saves migrate to shared mode', () => {
  const g = G.newGame(4, 1, 3);
  assert.equal(g.individualMobility, false);
  delete g.individualMobility;
  assert.equal(G.upgrade(g).individualMobility, false);
});

test('shared action points are spent by the whole side and retain horse bonuses in the pool', () => {
  const { field, ids, war, g } = battle(false), horseUnit = field.units.find((u) => u.id === ids[0]);
  const total = field.side('att').reduce((n, u) => n + field.initialMobility(u), 0);
  assert.equal(field.pool.att, total);
  assert.equal(field.mobility(horseUnit), total);
  assert.equal(field.spendMobility(horseUnit, 5), true);
  assert.equal(field.mobility(field.units.find((u) => u.id === ids[1])), total - 5);
  const restored = Field.restore(g, war, field.snapshot());
  assert.equal(restored.individualMobility, false);
  assert.equal(restored.pool.att, total - 5);
  restored.recover();
  assert.equal(restored.pool.att, total);
});

test('individual action points and horse bonuses stay on their wearer', () => {
  const { field, ids } = battle(true), horseUnit = field.units.find((u) => u.id === ids[0]), other = field.units.find((u) => u.id === ids[1]);
  const horseAp = field.initialMobility(horseUnit), otherAp = field.initialMobility(other);
  assert.equal(horseAp, 18);
  assert.equal(field.mobility(horseUnit), horseAp);
  assert.equal(field.mobility(other), otherAp);
  assert.equal(field.spendMobility(horseUnit, 5), true);
  assert.equal(field.mobility(horseUnit), horseAp - 5);
  assert.equal(field.mobility(other), otherAp);
});
