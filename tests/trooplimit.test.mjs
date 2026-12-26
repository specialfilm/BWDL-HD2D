import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../src/core/game.js';
import { Tactical, troopComposition } from '../src/core/tactical.js';

G.setData(JSON.parse(readFileSync(new URL('../data/game-data.json', import.meta.url))));

test('player officers can be assigned up to 2000 soldiers', () => {
  const g = G.newGame(4, 1, 1);
  const city = g.cities.find((c) => c.faction === g.player && c.officers.length > 0);
  assert.ok(city);
  const id = city.officers[0];
  city.officers = [id];
  city.reserve = 2000;
  g.officers[id].soldiers = 0;

  for (let i = 0; i < 20; i++) G.assignTroops(g, city.id, id, 1);
  assert.equal(g.officers[id].soldiers, 2000);
  assert.equal(city.reserve, 0);
  G.assignTroops(g, city.id, id, 1);
  assert.equal(g.officers[id].soldiers, 2000);
  assert.deepEqual(G.conscriptNeed(g, city), { cap: 2000, have: 2000, need: 0 });
});

test('clearing an officer returns troops to reserve up to its cap and reports any disbanded overflow', () => {
  const g = G.newGame(4, 1, 2);
  const city = g.cities.find((c) => c.faction === g.player && c.officers.length > 0);
  const id = city.officers[0], officer = g.officers[id];
  city.reserve = 9800;
  officer.soldiers = 500;

  assert.deepEqual(G.clearTroops(g, city.id, id), { returned: 200, disbanded: 300 });
  assert.equal(officer.soldiers, 0);
  assert.equal(city.reserve, 10000);
});

test('white-battle squads distribute all troops across at most ten even groups', () => {
  const g = G.newGame(4, 1, 1);
  const officer = g.officers.find((o) => o.status === G.SERVING);
  assert.ok(officer);
  Object.assign(officer, { level: 2, war: 85 });

  for (const soldiers of [0, 10, 999, 1000, 1001, 1500, 2000]) {
    officer.soldiers = soldiers;
    const squads = troopComposition(officer);
    const sizes = squads.map((squad) => squad.soldiers);
    assert.ok(sizes.length <= 10, `${soldiers} soldiers should form at most ten squads`);
    assert.equal(sizes.reduce((total, size) => total + size, 0), soldiers, `${soldiers} soldiers should all be deployed`);
    if (sizes.length) assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${soldiers} soldiers should be evenly split`);
    if (soldiers === 2000) assert.deepEqual(sizes, Array(10).fill(200));
  }
});

test('a 2000-soldier officer deploys all men into ten white-battle squads', () => {
  const g = G.newGame(4, 1, 1);
  const ids = g.officers.filter((o) => o.status === G.SERVING).slice(0, 2).map((o) => o.id);
  const [attacker, defender] = ids;
  assert.notEqual(defender, undefined);
  g.officers[attacker].soldiers = 2000;
  const battle = new Tactical(g, attacker, defender, 2, () => 0);
  battle.deploy();
  const squads = battle.units.filter((unit) => unit.side === 'a' && unit.kind !== 'gen');
  assert.equal(squads.length, 10);
  assert.equal(squads.reduce((total, squad) => total + (squad.soldiers ?? squad.hp), 0), 2000);
  assert.ok(squads.every((squad) => (squad.soldiers ?? squad.hp) === 200));
});
