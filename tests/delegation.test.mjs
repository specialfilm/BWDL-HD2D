import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as G from '../src/core/game.js';
import { delegatedCities, runDelegation, setDelegation, delegatedRecruit, needsDomesticDevelopment, DEVELOPMENT_DEFERRAL_FLOORS, DELEGATION_GOLD_RESERVE, DELEGATION_GOLD_TARGET, DELEGATION_RICE_RESERVE } from '../src/core/delegation.js';
import { occupyEmpty, resolveWar, setupWar } from '../src/core/warcore.js';

const D = JSON.parse(readFileSync(new URL('../data/game-data.json', import.meta.url)));
G.setData(D);

function fixture(virtue = 50) {
  const g = G.newGame(0, 1, 21), city = G.citiesOf(g, g.player)[0], mayorId = city.officers[0];
  for (const c of g.cities) c.delegated = false;
  city.officers = [mayorId];
  city.delegated = true;
  city.gold = 999;
  city.rice = 999;
  city.land = 998;
  city.industry = 998;
  city.pop = 9999;
  city.disaster = 99;
  city.gov = 100;
  city.reserve = 10000;
  const mayor = g.officers[mayorId];
  mayor.virtue = virtue;
  mayor.soldiers = 1000;
  return { g, city, mayor };
}

function enableEmptyDelegation(g, excludedIds) {
  const city = g.cities.find((entry) => !excludedIds.has(entry.id));
  assert.ok(city);
  city.faction = g.player;
  city.delegated = true;
  city.officers = [];
  return city;
}

test('low-start cities still perform domestic development above their operational floors', () => {
  const { g, city, mayor } = fixture(64);
  city.gold = 160;
  city.rice = 240;
  city.land = 0;
  city.industry = 999;
  city.pop = 9999;
  city.disaster = 99;
  city.gov = 100;
  mayor.soldiers = 800;

  const actions = runDelegation(g).actions.filter((item) => item.city === city.id);

  assert.ok(city.gold >= DELEGATION_GOLD_RESERVE);
  assert.ok(city.rice >= 0);
  assert.equal(actions[0].type, 'land');
  assert.ok(city.land > 0);
  assert.ok(city.gold >= DELEGATION_GOLD_RESERVE);
  assert.ok(city.rice >= DELEGATION_RICE_RESERVE || city.rice >= 240);
});

test('low-development cities defer recruitment until land, industry, and population floors are reached', () => {
  const { g, city, mayor } = fixture(64);
  city.gold = 1000;
  city.rice = 1000;
  city.reserve = 0;
  city.land = 10;
  city.industry = 15;
  city.pop = 100;
  mayor.soldiers = 0;

  assert.equal(needsDomesticDevelopment(city), true);
  assert.equal(delegatedRecruit(g, city, mayor.id).available, false);
  const actions = runDelegation(g).actions.filter((item) => item.city === city.id);
  assert.ok(!actions.some((item) => item.type === 'recruit'));
  assert.ok(actions.some((item) => item.type === 'land' || item.type === 'industry' || item.type === 'pop'));

  city.land = DEVELOPMENT_DEFERRAL_FLOORS.land;
  city.industry = DEVELOPMENT_DEFERRAL_FLOORS.industry;
  city.pop = DEVELOPMENT_DEFERRAL_FLOORS.pop;
  assert.equal(needsDomesticDevelopment(city), false);
});

test('delegation has no city cap and costs one command book for the whole faction', () => {
  const g = G.newGame(0, 1, 1), mayor = g.factions[g.player].ruler;
  const cities = g.cities.slice(0, 13);
  for (const city of cities) { city.faction = g.player; city.officers = [mayor]; }
  const before = G.books(g, g.player);
  for (const city of cities) assert.equal(setDelegation(g, city.id, true).ok, true);
  assert.equal(delegatedCities(g).length, cities.length);
  assert.equal(G.books(g, g.player), Math.max(0, before - 1));
  assert.equal(setDelegation(g, cities[0].id, false).ok, true);
  assert.equal(setDelegation(g, cities[0].id, true).ok, true);
});

test('a newly occupied city does not inherit its former owner delegation', () => {
  const g = G.newGame(0, 1, 1);
  const from = g.cities.find((city) => city.faction === g.player && city.officers.length > 1);
  const target = g.cities.find((city) => city.faction !== g.player && city.faction !== G.NONE && city.officers.length);
  assert.ok(from && target);
  const attacker = from.officers.find((id) => !G.isRuler(g, id));
  assert.ok(attacker != null);
  target.delegated = true;
  const war = setupWar(g, { from: from.id, to: target.id, ids: [attacker], commander: attacker, gold: 0, rice: 0 });
  resolveWar(g, war, {
    loser: 'def',
    survivors: { att: [attacker], def: [...war.def.ids] },
    dead: [],
    captured: { byAtt: [], byDef: [] },
    retreated: [],
    chests: {
      att: { gold: war.att.gold, rice: war.att.rice },
      def: { gold: war.def.gold, rice: war.def.rice },
    },
  });
  assert.equal(target.faction, g.player);
  assert.equal(target.delegated, false);
});

test('occupying a neutral city clears stale delegation', () => {
  const g = G.newGame(0, 1, 1);
  const from = g.cities.find((city) => city.faction === g.player && city.officers.length > 1);
  const target = g.cities.find((city) => city.faction === G.NONE && city.officers.length === 0);
  assert.ok(from && target);
  const officer = from.officers.find((id) => !G.isRuler(g, id));
  assert.ok(officer != null);
  target.delegated = true;
  occupyEmpty(g, { from: from.id, to: target.id, ids: [officer], gold: 0, rice: 0 });
  assert.equal(target.faction, g.player);
  assert.equal(target.delegated, false);
});

test('delegated surplus resources are transported to same-faction cities in need', () => {
  const g = G.newGame(0, 1, 21), donor = g.cities[0], recipient = g.cities[1], mayor = g.factions[g.player].ruler;
  donor.faction = recipient.faction = g.player;
  for (const city of G.citiesOf(g, g.player)) if (city !== donor) Object.assign(city, { gold: 3000, rice: 5000, treasure: 5 });
  donor.officers = [mayor]; donor.delegated = true;
  Object.assign(donor, { gold: 9999, rice: 9999, treasure: 99, land: 999, industry: 999, pop: 9999, disaster: 98, gov: 100, reserve: 10000 });
  Object.assign(recipient, { gold: 999, rice: 2999, treasure: 1 });

  const transfers = runDelegation(g).actions.filter((item) => item.type === 'transport' && item.city === donor.id && item.to === recipient.id);
  assert.equal(transfers.length, 2);
  assert.deepEqual(transfers.reduce((sum, transfer) => [sum[0] + transfer.gold, sum[1] + transfer.rice, sum[2] + transfer.treasure], [0, 0, 0]), [2001, 2001, 4]);
  assert.deepEqual([recipient.gold, recipient.rice, recipient.treasure], [3000, 5000, 5]);
  assert.ok(donor.gold >= 4000);
  assert.ok(donor.rice >= 5000);
  assert.ok(donor.treasure >= 5);
});

test('faction-wide surplus transfers can draw from cities without an active delegation', () => {
  const g = G.newGame(0, 1, 21), own = G.citiesOf(g, g.player);
  const [donor, recipient] = own;
  assert.ok(recipient);
  const monitor = enableEmptyDelegation(g, new Set([donor.id, recipient.id]));
  for (const city of G.citiesOf(g, g.player)) Object.assign(city, { delegated: false, gold: 4000, rice: 5000, treasure: 5 });
  monitor.delegated = true;
  donor.gold = 9999;
  recipient.gold = 500;

  const transfer = runDelegation(g).actions.find((item) => item.type === 'transport' && item.city === donor.id && item.to === recipient.id);

  assert.equal(transfer.gold, 2500);
  assert.equal(recipient.gold, 3000);
  assert.ok(donor.gold < 7499);
});

test('only overflow-level resources are transferred away from cities', () => {
  const g = G.newGame(0, 1, 21), own = G.citiesOf(g, g.player);
  const [donor, recipient] = own;
  assert.ok(recipient);
  const monitor = enableEmptyDelegation(g, new Set([donor.id, recipient.id]));
  for (const city of own) Object.assign(city, { delegated: false, gold: 3000, rice: 5000 });
  monitor.delegated = true;
  donor.gold = 9500;
  recipient.gold = 500;

  const overflow = runDelegation(g).actions.find((item) => item.type === 'transport' && item.city === donor.id && item.to === recipient.id);
  assert.equal(overflow?.gold, 2500);
  assert.equal(recipient.gold, 3000);

  for (const city of own) Object.assign(city, { gold: 3000, rice: 5000 });
  monitor.delegated = true;
  donor.gold = 7000;
  recipient.gold = 500;
  const sufficient = runDelegation(g).actions;

  assert.equal(sufficient.some((item) => item.type === 'transport' && item.city === donor.id && item.to === recipient.id), false);
});

test('delegated cities redistribute resources before April and October income can exceed the soft cap', () => {
  for (const [month, resource, development, incomeKind] of [
    [2, 'gold', 'industry', 'gold'],
    [8, 'rice', 'land', 'rice'],
  ]) {
    const g = G.newGame(0, 1, 21), city = G.citiesOf(g, g.player)[0], own = G.citiesOf(g, g.player);
    for (const entry of own) {
      Object.assign(entry, { gold: 2000, rice: 4000 });
      g.officers[entry.officers[0]].soldiers = 0;
    }
    city.delegated = true;
    city.pop = 1000;
    city[development] = 300;
    city.gov = 100;
    city[resource] = 8500;
    g.month = month;
    const projectedIncome = G.cityIncome(g, city, incomeKind);
    assert.ok(city[resource] < 9500 && city[resource] + projectedIncome > 9999);

    const result = runDelegation(g);
    assert.ok(result.actions.some((item) => item.type === 'transport' && item.city === city.id && item[resource] > 0));
    G.income(g, incomeKind);
    assert.ok(own.every((entry) => entry[resource] <= 9999), `${incomeKind} remains under the soft cap for every destination`);
  }
});

test('computer delegation balances overflow resources across its faction cities', () => {
  const g = G.newGame(0, 1, 21), faction = 1, own = G.citiesOf(g, faction);
  const [donor, recipient] = own;
  assert.ok(recipient);
  for (const city of g.cities) city.delegated = false;
  for (const city of own) Object.assign(city, { gold: 3000, rice: 5000 });
  donor.delegated = true;
  donor.gold = 9500;
  recipient.gold = 500;

  const transfer = runDelegation(g, faction).actions.find((item) =>
    item.type === 'transport' && item.city === donor.id && item.to === recipient.id);

  assert.equal(transfer?.gold, 2500);
  assert.equal(recipient.gold, 3000);
});

test('faction-wide gold overflow purchases a missing A-rank treasure when no city needs gold', () => {
  const g = G.newGame(0, 1, 23), own = G.citiesOf(g, g.player), donor = own[0];
  enableEmptyDelegation(g, new Set([donor.id]));
  for (const city of G.citiesOf(g, g.player)) Object.assign(city, { gold: 3000, rice: 5000, treasure: 5 });
  donor.gold = 9999;
  const aRankItems = G.treasureShopItems(g, g.player, donor.id)
    .filter((entry) => entry.rarity === 'A' && !G.specialInventoryCount(g, g.player, entry.id));
  assert.ok(aRankItems.length);

  const actions = runDelegation(g).actions;

  assert.ok(actions.some((action) => action.type === 'treasure' && action.city === donor.id && action.result.ok));
  assert.ok(aRankItems.some((item) => G.specialInventoryCount(g, g.player, item.id) === 1));
  assert.ok(donor.gold < 9999);
});

test('faction-wide gold overflow buys a weapon after missing A-rank treasures are covered', () => {
  const g = G.newGame(0, 1, 24), own = G.citiesOf(g, g.player), donor = own[0];
  enableEmptyDelegation(g, new Set([donor.id]));
  for (const city of own) Object.assign(city, { gold: 3000, rice: 5000, treasure: 5 });
  donor.gold = 9999;
  for (const city of own) for (const item of G.treasureShopItems(g, g.player, city.id)) {
    if (item.rarity === 'A') G.addSpecialInventory(g, g.player, item.id);
  }
  const weapon = G.treasureShopItems(g, g.player, donor.id)
    .filter((item) => item.kind === 'weapon' && !G.specialInventoryCount(g, g.player, item.id))
    .sort((a, b) => G.treasureShopPrice(a.id) - G.treasureShopPrice(b.id) || a.id - b.id)[0];
  assert.ok(weapon);

  const actions = runDelegation(g).actions;

  assert.ok(actions.some((action) => action.type === 'treasure' && action.result.ok));
  assert.equal(G.specialInventoryCount(g, g.player, weapon.id), 1);
  assert.ok(donor.gold < 9999);
});

test('rice with no deficient destination is sold at a faction market in another city', () => {
  const originalData = G.data(), data = structuredClone(D);
  const g = G.newGame(0, 1, 25), own = G.citiesOf(g, g.player), donor = own[0], market = own.find((city) => city.id !== donor.id);
  assert.ok(market);
  enableEmptyDelegation(g, new Set([donor.id, market.id]));
  for (const city of G.citiesOf(g, g.player)) {
    Object.assign(city, { gold: 3000, rice: 6000, treasure: 5 });
    data.cities[city.id].facilities.market = false;
    data.cities[city.id].rice_rate = [0, 0];
  }
  data.cities[market.id].facilities.market = true;
  data.cities[market.id].rice_rate = [10, 10];
  donor.rice = 9999;
  G.setData(data);
  try {
    const actions = runDelegation(g).actions;

    assert.ok(actions.some((action) => action.type === 'transport' && action.city === donor.id && action.to === market.id && action.rice > 0));
    assert.ok(actions.some((action) => action.type === 'sellRice' && action.city === market.id));
    assert.equal(donor.rice, 6000);
    assert.equal(market.rice, 5000);
  } finally {
    G.setData(originalData);
  }
});

test('rice is not transported into a market city that will overflow before income', () => {
  const originalData = G.data(), data = structuredClone(D);
  const g = G.newGame(0, 1, 26), own = G.citiesOf(g, g.player), donor = own[0], market = own.find((city) => city.id !== donor.id);
  assert.ok(market);
  enableEmptyDelegation(g, new Set([donor.id, market.id]));
  for (const city of G.citiesOf(g, g.player)) {
    Object.assign(city, { gold: 3000, rice: 9000, pop: 1000, land: 300, industry: 300, gov: 100 });
    data.cities[city.id].facilities.market = false;
    data.cities[city.id].rice_rate = [0, 0];
  }
  donor.rice = 9999;
  market.gold = 9999;
  data.cities[market.id].facilities.market = true;
  data.cities[market.id].rice_rate = [10, 10];
  donor.delegated = true;
  g.month = 8;
  G.setData(data);
  try {
    const wouldOverflow = G.cityIncome(g, market, 'rice') + market.rice > 9999;
    const actions = runDelegation(g).actions;

    assert.equal(wouldOverflow, true);
    assert.equal(actions.some((action) => action.type === 'transport' && action.to === market.id && action.rice > 0), false);
    assert.ok(actions.some((action) => action.city === donor.id && action.type === 'defend'));
  } finally {
    G.setData(originalData);
  }
});

test('a high-gold market spends first, then sells rice only when there is meaningful room', () => {
  const originalData = G.data(), data = structuredClone(D);
  const { g, city } = fixture(50), own = G.citiesOf(g, g.player);
  for (const city of own) {
    Object.assign(city, { gold: 3000, rice: 6000, treasure: 5 });
    data.cities[city.id].facilities.market = false;
    data.cities[city.id].rice_rate = [0, 0];
  }
  Object.assign(city, { gold: 9600, rice: 9999, land: 999, industry: 999, pop: 9999, disaster: 99, gov: 100, reserve: 10000 });
  data.cities[city.id].facilities.market = true;
  data.cities[city.id].facilities.school = true;
  data.cities[city.id].rice_rate = [84, 84];
  const mayor = g.officers[city.officers[0]];
  mayor.int = 80; mayor.war = 30; mayor.loyalty = 90;
  for (const target of g.cities) if (target.faction !== g.player) g.cityProtections[target.id] = g.year * 12 + g.month + 3;
  g.cityProtections[city.id] = g.year * 12 + g.month + 3;
  G.setData(data);
  try {
    for (const city of own) for (const item of G.treasureShopItems(g, g.player, city.id)) {
      G.addSpecialInventory(g, g.player, item.id);
    }
    const highGold = runDelegation(g).actions;
    const firstSale = highGold.findIndex((action) => action.type === 'sellRice');
    assert.ok(firstSale > 0);
    assert.ok(highGold.slice(0, firstSale).some((action) => action.type === 'gongfu' || action.type === 'study'));
    assert.ok(highGold.filter((action) => action.type === 'sellRice')
      .every((action) => Number(action.result.msg.match(/\d+/)?.[0]) >= 100));
    g.learningMode = 1;

    city.gold = 9998;
    const oneGoldRoom = runDelegation(g).actions;
    const sales = oneGoldRoom.filter((action) => action.type === 'sellRice');
    assert.equal(sales.length, 0);
    assert.ok(city.gold <= 9999);
  } finally {
    G.setData(originalData);
  }
});

test('a market does not sell rice for the last few gold when its treasury is nearly full', () => {
  const originalData = G.data(), data = structuredClone(D);
  const { g, city } = fixture(50), own = G.citiesOf(g, g.player);
  for (const entry of own) {
    Object.assign(entry, { gold: 3000, rice: 6000, treasure: 5 });
    data.cities[entry.id].facilities.market = false;
    data.cities[entry.id].rice_rate = [0, 0];
  }
  Object.assign(city, { gold: 9998, rice: 9999, land: 999, industry: 999, pop: 9999, disaster: 99, gov: 100, reserve: 10000 });
  city.officers.forEach((id) => { g.officers[id].loyalty = 100; });
  data.cities[city.id].facilities.market = true;
  data.cities[city.id].rice_rate = [6, 6];
  g.cityProtections[city.id] = g.year * 12 + g.month + 3;
  g.learningMode = 1;
  for (const entry of own) for (const item of G.treasureShopItems(g, g.player, entry.id)) {
    G.addSpecialInventory(g, g.player, item.id);
  }
  G.setData(data);
  try {
    for (const target of g.cities) if (target.faction !== g.player) g.cityProtections[target.id] = g.year * 12 + g.month + 3;
    const actions = runDelegation(g).actions.filter((action) => action.type === 'sellRice');

    assert.deepEqual(actions, []);
    assert.equal(city.rice, 9999);
    assert.equal(city.gold, 9998);
  } finally {
    G.setData(originalData);
  }
});

test('a delegated city can sabotage when either resource reaches the overflow threshold', () => {
  const originalData = G.data(), data = structuredClone(D);
  const { g, city, mayor } = fixture(50);
  G.setData(data);
  city.land = 999;
  city.industry = 999;
  g.learningMode = 1;
  mayor.loyalty = 100;
  for (const own of G.citiesOf(g, g.player)) {
    own.gold = 3000;
    own.rice = 5000;
    data.cities[own.id].facilities.market = false;
    for (const item of G.treasureShopItems(g, g.player, own.id)) G.addSpecialInventory(g, g.player, item.id);
  }
  city.gold = 9499;
  city.rice = 9499;
  try {
    assert.equal(runDelegation(g).actions.some((action) => action.type === 'sabotage'), false);

    city.gold = 9500;
    city.rice = G.SABOTAGE_RICE_COST;
    const sabotage = runDelegation(g).actions.find((action) => action.type === 'sabotage' && action.city === city.id);
    assert.ok(sabotage?.result.ok);
  } finally {
    G.setData(originalData);
  }
});

test('delegated cities defend at either overflow threshold before other actions for players and AI', () => {
  for (const factionType of ['player', 'AI']) {
    for (const [gold, rice] of [[9500, 5000], [5000, 9500]]) {
      const g = G.newGame(0, 1, 21);
      const city = factionType === 'player'
        ? G.citiesOf(g, g.player)[0]
        : g.cities.find((entry) => entry.faction !== g.player && entry.officers.length);
      assert.ok(city);
      const faction = city.faction;
      for (const entry of g.cities) entry.delegated = false;
      for (const entry of G.citiesOf(g, faction)) Object.assign(entry, { gold: 3000, rice: 5000, treasure: 5 });
      city.delegated = true;
      Object.assign(city, { gold, rice, land: 999, industry: 999, pop: 9999, disaster: 99, gov: 100, reserve: 10000 });

      const result = runDelegation(g, faction);

      assert.equal(result.actions[0].city, city.id);
      assert.equal(result.actions[0].type, 'defend');
      assert.ok(result.actions[0].result.ok);
      assert.equal(G.cityProtectionMonths(g, city.id), 6);
    }
  }
});

test('delegated sabotage tops up insufficient rice from other cities before attempting it', () => {
  const g = G.newGame(0, 1, 21), city = G.citiesOf(g, g.player)[0];
  const donor = G.citiesOf(g, g.player).find((entry) => entry.id !== city.id);
  assert.ok(donor);
  for (const entry of G.citiesOf(g, g.player)) Object.assign(entry, { gold: 3000, rice: 5000 });
  city.delegated = true;
  city.gold = 9500; city.rice = 500;
  donor.rice = 6000;

  const actions = runDelegation(g).actions;
  const transfer = actions.find((entry) => entry.type === 'transport' && entry.city === donor.id && entry.to === city.id);
  const sabotage = actions.find((entry) => entry.type === 'sabotage' && entry.city === city.id);

  assert.equal(transfer?.rice, G.SABOTAGE_RICE_COST - 500);
  assert.ok(sabotage?.result.ok);
});

test('delegated sabotage buys the missing rice when no city has surplus rice to transfer', () => {
  const originalData = G.data(), data = structuredClone(D);
  const g = G.newGame(0, 1, 21), city = G.citiesOf(g, g.player)[0];
  for (const entry of G.citiesOf(g, g.player)) {
    Object.assign(entry, { gold: 3000, rice: 5000 });
    data.cities[entry.id].facilities.market = false;
    data.cities[entry.id].rice_rate = [0, 0];
  }
  city.delegated = true;
  city.gold = 9500; city.rice = 500;
  data.cities[city.id].facilities.market = true;
  data.cities[city.id].rice_rate = [10, 10];
  G.setData(data);
  try {
    const actions = runDelegation(g).actions;
    const purchase = actions.find((entry) => entry.type === 'buyRice' && entry.city === city.id);
    const sabotage = actions.find((entry) => entry.type === 'sabotage' && entry.city === city.id);

    assert.ok(purchase?.result.ok);
    assert.ok(sabotage?.result.ok);
  } finally {
    G.setData(originalData);
  }
});

test('a delegated city sells surplus rice to fund sabotage when its gold is short', () => {
  const originalData = G.data(), data = structuredClone(D);
  const g = G.newGame(0, 1, 21), city = G.citiesOf(g, g.player)[0];
  for (const entry of G.citiesOf(g, g.player)) {
    Object.assign(entry, { gold: 3000, rice: 5000 });
    data.cities[entry.id].facilities.market = false;
    data.cities[entry.id].rice_rate = [0, 0];
  }
  city.delegated = true;
  city.gold = 500; city.rice = 9500;
  data.cities[city.id].facilities.market = true;
  data.cities[city.id].rice_rate = [100, 100];
  G.setData(data);
  try {
    const actions = runDelegation(g).actions;

    assert.ok(actions.some((entry) => entry.type === 'sellRice' && entry.city === city.id));
    assert.ok(actions.some((entry) => entry.type === 'sabotage' && entry.city === city.id));
  } finally {
    G.setData(originalData);
  }
});

test('delegation spends on study, martial training, charity and below-90 loyalty', () => {
  const originalData = G.data(), data = structuredClone(D);
  G.setData(data);
  try {
    const scholar = fixture(50);
    scholar.city.gold = 1000;
    scholar.city.land = 999; scholar.city.industry = 999; scholar.city.pop = 9999;
    scholar.city.disaster = 99; scholar.city.gov = 100; scholar.city.reserve = 10000;
    scholar.mayor.int = 50;
    data.cities[scholar.city.id].facilities.school = true;
    assert.ok(runDelegation(scholar.g).actions.some((action) => action.type === 'study'));

    const trainee = fixture(50);
    trainee.city.gold = 1000;
    trainee.city.land = 999; trainee.city.industry = 999; trainee.city.pop = 9999;
    trainee.city.disaster = 99; trainee.city.gov = 100; trainee.city.reserve = 10000;
    trainee.mayor.int = 80; trainee.mayor.war = 30; trainee.mayor.loyalty = 90;
    data.cities[trainee.city.id].facilities.school = true;
    assert.ok(runDelegation(trainee.g).actions.some((action) => action.type === 'gongfu'));

    const relief = fixture(50);
    relief.city.gold = 1000; relief.city.rice = 1000;
    relief.city.land = 999; relief.city.industry = 999; relief.city.pop = 9999;
    relief.city.disaster = 99; relief.city.gov = 90; relief.city.reserve = 10000;
    relief.g.learningMode = 1;
    assert.ok(runDelegation(relief.g).actions.some((action) => action.type === 'order'));
    assert.ok(relief.city.gov > 90);

    const rewarded = fixture(50), target = rewarded.g.officers.find((officer) => officer.id !== rewarded.mayor.id
      && officer.status === G.SERVING && !G.isRuler(rewarded.g, officer.id));
    assert.ok(target);
    rewarded.city.officers.push(target.id);
    target.loyalty = 70;
    rewarded.city.gold = 1000;
    rewarded.city.land = 999; rewarded.city.industry = 999; rewarded.city.pop = 9999;
    rewarded.city.disaster = 99; rewarded.city.gov = 100; rewarded.city.reserve = 10000;
    rewarded.mayor.int = 80; rewarded.mayor.war = 80;
    rewarded.mayor.loyalty = 90;
    rewarded.g.learningMode = 1;
    const actions = runDelegation(rewarded.g).actions;
    assert.ok(actions.some((action) => action.type === 'reward'));
    assert.ok(target.loyalty > 70);

    const computerCity = rewarded.g.cities.find((entry) => entry.faction !== rewarded.g.player
      && entry.faction !== G.NONE && entry.officers.length);
    assert.ok(computerCity);
    rewarded.g.learningMode = 0;
    const computerMayor = rewarded.g.officers[computerCity.officers[0]];
    for (const entry of rewarded.g.cities) entry.delegated = false;
    computerCity.officers = [computerMayor.id];
    Object.assign(computerCity, { delegated: true, gold: 1000, rice: 1000, land: 999, industry: 999, pop: 9999,
      disaster: 99, gov: 100, reserve: 10000 });
    computerMayor.int = 80; computerMayor.war = 30;
    data.cities[computerCity.id].facilities.school = true;
    const computerActions = runDelegation(rewarded.g, computerCity.faction).actions;
    assert.ok(computerActions.some((action) => ['study', 'gongfu', 'reward'].includes(action.type)));
  } finally {
    G.setData(originalData);
  }
});

test('a governor below 80 virtue acts once; at 80 virtue acts twice without repeating', () => {
  const low = fixture(79), high = fixture(80);
  const one = runDelegation(low.g).actions.filter((item) => item.city === low.city.id);
  const two = runDelegation(high.g).actions.filter((item) => item.city === high.city.id);
  assert.equal(one.length, 1);
  assert.equal(two.length, 2);
  assert.equal(new Set(two.map((item) => item.type)).size, two.length);
  assert.ok(two.every((item) => item.type !== 'search'));
});

test('delegated governors prioritize disaster prevention whenever it is below cap', () => {
  const { g, city } = fixture(90);
  city.disaster = 0;
  const actions = runDelegation(g).actions.filter((item) => item.city === city.id);
  assert.equal(actions[0].type, 'disaster');
});

test('delegated development fills the lowest normalized field, including population', () => {
  const industry = fixture(50);
  industry.city.land = 900; industry.city.industry = 500; industry.city.pop = 9999;
  industry.city.disaster = 99; industry.city.gov = 100;
  assert.equal(runDelegation(industry.g).actions.find((item) => item.city === industry.city.id).type, 'industry');

  const population = fixture(50);
  population.city.land = 999; population.city.industry = 999; population.city.pop = 0;
  population.city.disaster = 99; population.city.gov = 100;
  assert.equal(runDelegation(population.g).actions.find((item) => item.city === population.city.id).type, 'pop');

  const balanced = fixture(80);
  balanced.city.land = 0; balanced.city.industry = 0; balanced.city.pop = 9999;
  balanced.city.disaster = 99; balanced.city.gov = 100;
  const actions = runDelegation(balanced.g).actions.filter((item) => item.city === balanced.city.id);
  assert.equal(actions.length, 2);
  assert.deepEqual(new Set(actions.map((item) => item.type)), new Set(['land', 'industry']));
});

test('the governor searches when domestic actions are unaffordable or all capped', () => {
  const poor = fixture(50);
  poor.city.gold = 0; poor.city.rice = 0; poor.city.reserve = 0;
  poor.city.land = 998; poor.city.industry = 998; poor.city.disaster = 0; poor.city.gov = 0;
  poor.mayor.soldiers = 0;
  const poorActions = runDelegation(poor.g).actions.filter((item) => item.city === poor.city.id);
  assert.ok(poorActions.some((item) => item.type === 'search'));

  const capped = fixture(50);
  capped.g.learningMode = 1;
  capped.city.land = 999; capped.city.industry = 999;
  capped.mayor.loyalty = 90;
  const cappedActions = runDelegation(capped.g).actions.filter((item) => item.city === capped.city.id);
  assert.equal(cappedActions.length, 1);
  assert.equal(cappedActions[0].type, 'search');
});

test('low-cash delegation sells only surplus rice and treasure, then searches instead of doing domestic work', () => {
  const originalData = G.data(), data = structuredClone(D);
  const { g, city, mayor } = fixture(50);
  data.cities[city.id].facilities.market = true;
  data.cities[city.id].rice_rate = [10, 10];
  data.search_outcomes = Object.fromEntries(Object.keys(data.search_outcomes).map((key) => [key, Array(8).fill(1)]));
  G.setData(data);
  try {
    city.gold = 50; city.rice = 5000; city.treasure = 6;
    city.land = 0; city.industry = 999; city.disaster = 99; city.gov = 100; city.reserve = 10000;
    mayor.soldiers = 0;
    const actions = runDelegation(g).actions.filter((item) => item.city === city.id);
    assert.deepEqual(actions.map((item) => item.type), ['sellRice', 'search']);
    assert.ok(city.rice >= DELEGATION_RICE_RESERVE);
    assert.equal(city.treasure, 6);
    assert.ok(city.gold >= DELEGATION_GOLD_TARGET);
  } finally {
    G.setData(originalData);
  }
});

test('delegated cities at the rice and treasure floors do not sell them', () => {
  const originalData = G.data(), data = structuredClone(D);
  const { g, city } = fixture(50);
  data.cities[city.id].facilities.market = true;
  data.cities[city.id].rice_rate = [10, 10];
  G.setData(data);
  try {
    city.gold = 50; city.rice = DELEGATION_RICE_RESERVE; city.treasure = 1;
    const actions = runDelegation(g).actions.filter((item) => item.city === city.id);
    assert.ok(actions.some((item) => item.type === 'search'));
    assert.ok(!actions.some((item) => item.type === 'sellRice' || item.type === 'sellTreasure'));
    assert.ok(city.rice >= DELEGATION_RICE_RESERVE);
    assert.ok(city.treasure >= 1);
  } finally {
    G.setData(originalData);
  }
});

test('delegated cities sell treasure in batches of at least two and keep half', () => {
  const originalData = G.data(), data = structuredClone(D);
  const { g, city } = fixture(50);
  data.search_outcomes = Object.fromEntries(Object.keys(data.search_outcomes).map((key) => [key, Array(8).fill(1)]));
  G.setData(data);
  try {
    city.gold = 50; city.rice = DELEGATION_RICE_RESERVE; city.treasure = 4;
    const actions = runDelegation(g).actions.filter((item) => item.city === city.id);
    assert.ok(actions.some((item) => item.type === 'sellTreasure'));
    assert.equal(city.treasure, 2);
  } finally {
    G.setData(originalData);
  }
});

test('delegated domestic work never spends the gold operational floor', () => {
  const { g, city } = fixture(50);
  city.gold = 160; city.rice = 240;
  city.land = 0; city.industry = 999; city.disaster = 99; city.gov = 100; city.reserve = 10000;
  const actions = runDelegation(g).actions.filter((item) => item.city === city.id);
  assert.equal(actions[0].type, 'land');
  assert.ok(city.gold >= DELEGATION_GOLD_RESERVE);
});

test('delegated charity preserves the operational gold and rice floors', () => {
  const relief = fixture(50);
  relief.city.gold = 160; relief.city.rice = 4000; relief.city.reserve = 10000;
  relief.city.land = 999; relief.city.industry = 999; relief.city.disaster = 99; relief.city.gov = 0;
  const relieved = runDelegation(relief.g).actions.filter((item) => item.city === relief.city.id);
  assert.ok(relieved.some((item) => item.type === 'order'));
  assert.ok(relief.city.gold >= DELEGATION_GOLD_RESERVE);
  assert.ok(relief.city.rice >= DELEGATION_RICE_RESERVE);
});

test('delegated recruitment fills the mayor first, then higher-war officers, and stops when full', () => {
  const { g, city, mayor } = fixture(50);
  g.learningMode = 1;
  const others = g.officers.filter((officer) => officer.status === G.SERVING && officer.id !== mayor.id).slice(0, 2);
  const [lowWar, highWar] = others;
  assert.ok(highWar);
  city.officers = [mayor.id, lowWar.id, highWar.id];
  city.gold = 2000;
  city.reserve = 0;
  city.land = 999; city.industry = 999; city.disaster = 99; city.gov = 100;
  Object.assign(mayor, { soldiers: 1900, int: 80, war: 20 });
  for (const officer of [lowWar, highWar]) officer.int = 90;
  Object.assign(lowWar, { soldiers: 0, war: 60 });
  Object.assign(highWar, { soldiers: 0, war: 90 });

  const actions = runDelegation(g).actions.filter((item) => item.city === city.id);
  assert.ok(actions.some((item) => item.type === 'recruit'));
  assert.equal(mayor.soldiers, 2000);
  assert.equal(highWar.soldiers, 2000);
  assert.equal(lowWar.soldiers, 1300);
  assert.equal(city.reserve, 0);

  mayor.soldiers = lowWar.soldiers = highWar.soldiers = 2000;
  const full = runDelegation(g).actions.filter((item) => item.city === city.id);
  assert.ok(!full.some((item) => item.type === 'recruit'));
});

test('delegated cities distribute existing reserve to the mayor and then strongest officers', () => {
  const { g, city, mayor } = fixture(50);
  const others = g.officers.filter((officer) => officer.status === G.SERVING && officer.id !== mayor.id).slice(0, 2);
  const [lowWar, highWar] = others;
  assert.ok(highWar);
  city.officers = [mayor.id, lowWar.id, highWar.id];
  city.gold = 500; city.reserve = 2000;
  city.land = 999; city.industry = 999; city.disaster = 99; city.gov = 100;
  Object.assign(mayor, { soldiers: 1900, war: 20 });
  Object.assign(lowWar, { soldiers: 0, war: 60 });
  Object.assign(highWar, { soldiers: 0, war: 90 });

  runDelegation(g);
  assert.equal(mayor.soldiers, 2000);
  assert.equal(highWar.soldiers, 1900);
  assert.equal(lowWar.soldiers, 0);
  assert.equal(city.reserve, 0);
});

test('a recruit found by a delegated governor is recorded for the next advisor reminder', () => {
  const originalData = G.data(), data = structuredClone(D);
  data.search_outcomes['1,80,80'] = Array(8).fill(5);
  G.setData(data);
  try {
    const { g, city, mayor } = fixture(50);
    g.learningMode = 1;
    mayor.int = 80;
    mayor.loyalty = 90;
    const recruitId = g.officers.findIndex((officer, id) => id !== mayor.id
      && [G.RONIN, G.UNAPPEARED].includes(officer.status));
    assert.notEqual(recruitId, -1);
    g.officers[recruitId].status = G.RONIN;
    g.officers[recruitId].loc = city.id;
    city.land = 999; city.industry = 999;
    const result = runDelegation(g);
    assert.ok(result.actions.some((item) => item.type === 'search'));
    assert.equal(g.delegatedHires.length, 1);
    assert.equal(g.delegatedHires[0].city, city.id);
    assert.equal(g.delegatedHires[0].faction, g.player);
    assert.ok(city.officers.includes(g.delegatedHires[0].id));
    assert.equal(g.officers[g.delegatedHires[0].id].status, G.SERVING);
  } finally {
    G.setData(originalData);
  }
});
