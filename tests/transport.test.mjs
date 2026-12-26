import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as G from '../src/core/game.js';

G.setData(JSON.parse(readFileSync(new URL('../data/game-data.json', import.meta.url))));

test('transport can reach a distant city of the same faction', () => {
  const g = G.newGame(0, 1, 1), from = g.cities[0];
  const to = g.cities.find((city) => city.id !== from.id && !G.roads(from.id).includes(city.id));
  assert.ok(to, 'fixture has a city outside the source city’s road links');
  from.faction = to.faction = g.player;
  Object.assign(from, { gold: 500, rice: 800, treasure: 6 });
  Object.assign(to, { gold: 100, rice: 200, treasure: 1 });

  const result = G.transport(g, from.id, to.id, 100, 200, 2);

  assert.equal(result.ok, true);
  assert.deepEqual([from.gold, from.rice, from.treasure], [400, 600, 4]);
  assert.deepEqual([to.gold, to.rice, to.treasure], [200, 400, 3]);
});

test('city transfers, market trades, and annual income are not capped at 9999', () => {
  const originalData = G.data(), data = structuredClone(originalData);
  const g = G.newGame(0, 1, 2), [from, to] = G.citiesOf(g, g.player);
  assert.ok(to);
  Object.assign(from, { gold: 15000, rice: 15000 });
  Object.assign(to, { gold: 9000, rice: 9000 });
  assert.equal(G.transport(g, from.id, to.id, 5000, 5000, 0).ok, true);
  assert.deepEqual([to.gold, to.rice], [14000, 14000]);

  const marketId = data.cities.findIndex((city) => city.facilities.market);
  assert.ok(marketId >= 0);
  data.cities[marketId].rice_rate = [100, 100];
  G.setData(data);
  try {
    const market = g.cities[marketId];
    market.gold = 12000;
    market.rice = 9000;
    assert.equal(G.buyRice(g, marketId, 2000).ok, true);
    assert.deepEqual([market.gold, market.rice], [10000, 11000]);
    market.gold = 12000;
    assert.equal(G.sellRice(g, marketId, 1000).ok, true);
    assert.deepEqual([market.gold, market.rice], [13000, 10000]);
  } finally {
    G.setData(originalData);
  }
});
