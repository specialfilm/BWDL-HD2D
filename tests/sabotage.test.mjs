import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as G from '../src/core/game.js';

const D = JSON.parse(readFileSync(new URL('../data/game-data.json', import.meta.url)));
G.setData(D);

function fixture() {
  const g = G.newGame(0, 1, 21);
  const source = G.citiesOf(g, g.player)[0];
  const target = g.cities.find((city) => city.faction !== g.player && city.faction !== G.NONE && city.officers.length);
  assert.ok(source?.officers.length && target);
  Object.assign(source, { gold: 9999, rice: 9999 });
  Object.assign(target, { pop: 500, land: 100, industry: 100, disaster: 50 });
  const defender = target.officers[0];
  target.officers = [defender];
  g.officers[defender].soldiers = 1000;
  g.officers[defender].loyalty = 100;
  g.officers[source.officers[0]].int = 99;
  return { g, source, target, defender };
}

test('破坏 scales with the mayor, charges once, and disrupts a target market', () => {
  const data = structuredClone(D), { g, source, target, defender } = fixture();
  data.cities[target.id].facilities.market = true;
  data.cities[target.id].rice_rate = [100, 100];
  G.setData(data);
  try {
    const result = G.sabotageCity(g, source.id, target.id);
    assert.equal(result.ok, true);
    assert.deepEqual([source.gold, source.rice], [8499, 8999]);
    assert.equal(target.pop, 476);
    assert.equal(target.land, 90);
    assert.equal(target.industry, 90);
    assert.equal(target.disaster, 46);
    assert.equal(g.officers[defender].soldiers, 964);
    assert.equal(g.officers[defender].loyalty, 98);
    assert.deepEqual(G.riceRates(g, target.id), [88, 88]);
    assert.match(G.sabotageCity(g, source.id, target.id).msg, /本月已发动过破坏/);
    assert.equal(G.upgrade(g), g);
  } finally {
    G.setData(D);
  }
});

test('separate source cities can attack the same target, with diminishing returns', () => {
  const { g, source, target } = fixture();
  let second = g.cities.find((city) => city.id !== source.id && city.faction === g.player && city.officers.length);
  if (!second) {
    second = g.cities.find((city) => city.id !== source.id && city.faction === G.NONE);
    const officerId = g.officers.find((officer) => officer.status === G.SERVING
      && !source.officers.includes(officer.id) && !target.officers.includes(officer.id))?.id;
    assert.ok(second && officerId != null);
    const owner = G.officerCity(g, officerId);
    if (owner) owner.officers = owner.officers.filter((id) => id !== officerId);
    second.faction = g.player;
    second.officers = [officerId];
  }
  Object.assign(second, { gold: 9999, rice: 9999 });
  g.officers[second.officers[0]].int = 99;
  const before = target.pop;

  assert.equal(G.sabotageCity(g, source.id, target.id).ok, true);
  assert.equal(G.sabotageCity(g, second.id, target.id).ok, true);
  assert.equal(before - target.pop, 42);
});

test('防护 charges 3000 gold and 2000 rice and blocks sabotage for six months', () => {
  const { g, source, target } = fixture();
  const result = G.defendCity(g, source.id);
  assert.equal(result.ok, true);
  assert.deepEqual([source.gold, source.rice], [6999, 7999]);
  assert.equal(G.cityProtectionMonths(g, source.id), 6);
  assert.equal(G.sabotageTargets(g, target.id, target.faction).includes(source.id), false);
  g.month = 1;
  assert.equal(G.cityProtectionMonths(g, source.id), 5);
  g.month = 2;
  assert.equal(G.cityProtectionMonths(g, source.id), 4);
  g.month = 3;
  assert.equal(G.cityProtectionMonths(g, source.id), 3);
  g.month = 4;
  assert.equal(G.cityProtectionMonths(g, source.id), 2);
  g.month = 5;
  assert.equal(G.cityProtectionMonths(g, source.id), 1);
  g.month = 6;
  assert.equal(G.cityProtectionMonths(g, source.id), 0);
  assert.equal(G.sabotageTargets(g, target.id, target.faction).includes(source.id), true);
});

test('破坏 cannot consume resources when the target has no remaining effects', () => {
  const originalData = G.data(), data = structuredClone(D), { g, source, target } = fixture();
  data.cities[target.id].facilities.market = false;
  G.setData(data);
  try {
    Object.assign(target, { pop: 0, land: 0, industry: 0, disaster: 0 });
    g.officers[target.officers[0]].soldiers = 0;
    g.officers[target.officers[0]].loyalty = 0;
    const before = [source.gold, source.rice];

    assert.equal(G.sabotageCity(g, source.id, target.id).ok, false);
    assert.deepEqual([source.gold, source.rice], before);
  } finally {
    G.setData(originalData);
  }
});
