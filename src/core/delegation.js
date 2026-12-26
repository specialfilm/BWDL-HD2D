import {
  assignTroops, charity, cityIncome, conscript, conscriptMax, conscriptNeed, data, devCost, devCostRange, develop, disasterCost, disasterCostRange,
  citiesOf, cityProtectionMonths, DEAD, defendCity, DEFENSE_GOLD_COST, DEFENSE_RICE_COST, effectiveVirtue, gongfu, gongfuCanLearn, gongfuFee, heal, hire, intelligence, learningModeOf, maxHp, PER_OFFICER, prevent, search, searchCandidate,
  reward, sellRice, sellTreasure, study, studyFee, transport, troopsOf, warStat, treasureShopItems, treasureShopPrice, buyRice, buyTreasureShopItem,
  SABOTAGE_GOLD_COST, SABOTAGE_RICE_COST, sabotageCity, sabotageTargets, riceRates,
  summonFee, summonOfficer, cityOfficerLimit, specialInventoryCount,
} from './game.js';

// Domestic work has a low operational floor; war plans keep a separate, much larger war chest.
export const DELEGATION_GOLD_RESERVE = 100;
export const DELEGATION_GOLD_TARGET = 300;
export const DELEGATION_RICE_RESERVE = 300;
export const DELEGATION_TREASURE_RESERVE = 1;
const DELEGATION_PREMIUM_GOLD_RESERVE = 1000;
export const WAR_GOLD_RESERVE = 500;
export const WAR_RICE_RESERVE = 3000;
export const DEVELOPMENT_DEFERRAL_FLOORS = Object.freeze({ land: 300, industry: 300, pop: 3000 });
export function needsDomesticDevelopment(city) {
  return city.land < DEVELOPMENT_DEFERRAL_FLOORS.land
    || city.industry < DEVELOPMENT_DEFERRAL_FLOORS.industry
    || city.pop < DEVELOPMENT_DEFERRAL_FLOORS.pop;
}

const TRANSFER_RULES = [
  { resource: 'gold', trigger: 9500, reserve: 4000, need: 1000, target: 3000, cap: 9999 },
  { resource: 'rice', trigger: 9500, reserve: 5000, need: 3000, target: 5000, cap: 9999 },
  { resource: 'treasure', trigger: 20, reserve: 5, need: 2, target: 5, cap: 99 },
];
const DELEGATION_LOCAL_SPENDING_GOLD_TRIGGER = 6000;
const DELEGATION_EQUIPMENT_GOLD_TRIGGER = 6000;

export function delegatedCities(g, faction = g.player) {
  return g.cities.filter((c) => c.faction === faction && c.delegated);
}

export function setDelegation(g, cityId, on) {
  const city = g.cities[cityId];
  if (!city || city.faction !== g.player) return { ok: false, msg: '只能委任己方城市' };
  if (!on) { city.delegated = false; return { ok: true }; }
  if (!city.officers.length) return { ok: false, msg: '此城没有太守，无法委任' };
  city.delegated = true;
  return { ok: true };
}

const OPS = ['heal', 'study', 'land', 'industry', 'recruit', 'disaster', 'order'];
const DEVELOPMENT_CAPS = { land: 999, industry: 999, pop: 9999 };
const DEVELOPMENT_FIELDS = Object.keys(DEVELOPMENT_CAPS);
function balancedDevelopment(city, rotation) {
  return DEVELOPMENT_FIELDS
    .filter((field) => city[field] < DEVELOPMENT_CAPS[field])
    .sort((a, b) => city[a] / DEVELOPMENT_CAPS[a] - city[b] / DEVELOPMENT_CAPS[b]
      || rotation.indexOf(a) - rotation.indexOf(b))[0] ?? null;
}
const action = (g, city, mayorId, type, goldReserve = DELEGATION_GOLD_RESERVE) => {
  const mayor = g.officers[mayorId], intel = intelligence(mayor), virtue = effectiveVirtue(mayor);
  const availableGold = Math.max(0, city.gold - goldReserve);
  if (type === 'heal') {
    const target = [...city.officers].sort((a, b) => g.officers[a].hp - g.officers[b].hp)
      .find((id) => g.officers[id].hp < maxHp(g.officers[id]));
    if (!target) return { available: false };
    if (availableGold < 50) return { available: true, funded: false };
    return { available: true, funded: true, result: heal(g, city.id, target) };
  }
  if (type === 'study') {
    const mode = learningModeOf(g);
    if (mode === 1 || !data().cities[city.id].facilities.school) return { available: false };
    const scholars = [...city.officers].sort((a, b) => intelligence(g.officers[a]) - intelligence(g.officers[b]))
      .filter((id) => intelligence(g.officers[id]) < 80
        && (mode !== 2 || intelligence(g.officers[id]) <= 60));
    const scholar = scholars.find((id) => availableGold >= studyFee(intelligence(g.officers[id]))[0]);
    if (scholar != null) return { available: true, funded: true, result: study(g, city.id, scholar) };
    return scholars.length ? { available: true, funded: false } : { available: false };
  }
  if (type === 'gongfu') {
    const martial = data().cities[city.id].facilities.school
      ? [...city.officers].sort((a, b) => g.officers[a].war - g.officers[b].war)
        .filter((id) => gongfuCanLearn(g, id))
      : [];
    const trainee = martial.find((id) => availableGold >= (gongfuFee(g.officers[id].war) ?? Infinity));
    if (trainee != null) return { available: true, funded: true, result: gongfu(g, city.id, trainee) };
    return martial.length ? { available: true, funded: false } : { available: false };
  }
  if (type === 'reward') {
    const target = city.officers
      .filter((id) => g.officers[id].loyalty < 90)
      .sort((a, b) => g.officers[a].loyalty - g.officers[b].loyalty)[0];
    if (target == null) return { available: false };
    const gold = Math.min(100, Math.floor(availableGold / 10) * 10);
    if (gold < 10) return { available: true, funded: false };
    return { available: true, funded: true, result: reward(g, city.id, target, gold) };
  }
  if (type === 'land' || type === 'industry' || type === 'pop') {
    const field = type;
    if (city[field] >= DEVELOPMENT_CAPS[field]) return { available: false };
    const minCost = devCostRange(g, mayorId)[0];
    if (availableGold < minCost) return { available: true, funded: false };
    const cost = Math.min(devCost(g, mayorId), availableGold);
    return { available: true, funded: true, result: develop(g, city.id, mayorId, field, cost) };
  }
  if (type === 'recruit') {
    if (needsDomesticDevelopment(city)) return { available: false };
    const need = conscriptNeed(g, city).need;
    if (need < 100 || city.reserve >= 10000) return { available: false };
    if (availableGold < 20) return { available: true, funded: false };
    const maximum = Math.min(conscriptMax(city), Math.floor(need / 100), Math.floor(availableGold / 20));
    if (!maximum) return { available: true, funded: false };
    const hundreds = Math.max(1, Math.floor(maximum * (0.25 + intel * 0.0075)));
    const result = conscript(g, city.id, Math.min(maximum, hundreds), mayorId);
    if (result.ok) distributeReserve(g, city, mayorId);
    return { available: true, funded: true, result };
  }
  if (type === 'disaster') {
    if (city.disaster >= 99) return { available: false };
    const minCost = disasterCostRange(g, mayorId)[0];
    if (availableGold < minCost) return { available: true, funded: false };
    const cost = Math.min(disasterCost(g, mayorId), availableGold);
    return { available: true, funded: true, result: prevent(g, city.id, mayorId, cost) };
  }
  if (type === 'order') {
    if (city.gov >= 100 || virtue <= 0) return { available: false };
    const minimum = Math.ceil(2000 / virtue);
    const availableRice = Math.max(0, city.rice - DELEGATION_RICE_RESERVE);
    if (availableGold + availableRice < minimum) return { available: true, funded: false };
    const budget = Math.min(availableGold + availableRice, minimum + Math.floor(intel / 2));
    let gold = Math.min(availableGold, Math.ceil(budget / 2));
    let rice = Math.min(availableRice, budget - gold);
    const rest = budget - gold - rice;
    if (rest > 0) {
      const extraGold = Math.min(rest, availableGold - gold);
      gold += extraGold;
      rice += Math.min(rest - extraGold, availableRice - rice);
    }
    return { available: true, funded: true, result: charity(g, city.id, gold, rice) };
  }
  return { available: false };
};

export function delegatedRecruit(g, city, mayorId = city.officers[0], goldReserve = DELEGATION_GOLD_RESERVE) {
  if (mayorId == null) return { available: false };
  return action(g, city, mayorId, 'recruit', goldReserve);
}

function distributeReserve(g, city, mayorId) {
  const officers = city.officers
    .map((id, index) => ({ id, index, officer: g.officers[id] }))
    .filter(({ officer }) => officer)
    .sort((a, b) => {
      if (a.id === mayorId) return b.id === mayorId ? 0 : -1;
      if (b.id === mayorId) return 1;
      return warStat(b.officer) - warStat(a.officer) || a.index - b.index;
    });
  for (const { id, officer } of officers) {
    while (city.reserve > 0 && officer.soldiers < PER_OFFICER) {
      const beforeSoldiers = officer.soldiers, beforeReserve = city.reserve;
      assignTroops(g, city.id, id, 1);
      if (officer.soldiers === beforeSoldiers && city.reserve === beforeReserve) break;
    }
  }
}

function raiseDelegationFunds(g, city) {
  const changes = [], cityData = data().cities[city.id];
  const riceReserve = Math.max(DELEGATION_RICE_RESERVE, Math.floor(troopsOf(g, city) * 3 / 25));
  const [sellRate] = riceRates(g, city.id);
  if (city.gold < DELEGATION_GOLD_TARGET && cityData.facilities.market && sellRate > 0) {
    const surplus = Math.max(0, city.rice - riceReserve), shortfall = DELEGATION_GOLD_TARGET - city.gold;
    const amount = Math.min(surplus, Math.ceil(shortfall * 100 / sellRate));
    if (amount > 0) changes.push({ type: 'sellRice', result: sellRice(g, city.id, amount) });
  }
  if (city.gold < DELEGATION_GOLD_TARGET) {
    const sellable = Math.min(city.treasure - DELEGATION_TREASURE_RESERVE, Math.floor(city.treasure / 2));
    if (sellable >= 2) {
      const needed = Math.ceil((DELEGATION_GOLD_TARGET - city.gold) / 100);
      const amount = Math.min(sellable, Math.max(2, needed));
      changes.push({ type: 'sellTreasure', result: sellTreasure(g, city.id, amount) });
    }
  }
  return changes;
}

function searchForCity(g, city, mayorId, faction) {
  const found = search(g, city.id, mayorId);
  let hired = found.joined ?? null;
  if (hired == null && found.offer != null && city.gold - DELEGATION_GOLD_RESERVE >= found.price) {
    const result = hire(g, city.id, found.offer, found.price);
    if (result.ok) hired = found.offer;
  }
  if (hired != null) (g.delegatedHires ||= []).push({ city: city.id, id: hired, faction });
  return found;
}

const RESOURCE_SOFT_CAP = 9999;
function overflowIncome(g, city, resource) {
  // Delegation runs in March and September before the April and October income rollover.
  const incomeKind = g.month === 2 ? 'gold' : g.month === 8 ? 'rice' : null;
  return incomeKind === resource ? cityIncome(g, city, resource) : 0;
}
function preIncomeOverflowRisk(g, city, resource) {
  return city[resource] + overflowIncome(g, city, resource) > RESOURCE_SOFT_CAP;
}
function softResourceRoom(g, city, resource) {
  return Math.max(0, RESOURCE_SOFT_CAP - city[resource] - overflowIncome(g, city, resource));
}
function isOverflowRisk(g, city, resource) {
  return city[resource] >= 9500 || preIncomeOverflowRisk(g, city, resource);
}

function transferSurplus(g, own, actions, resources = null) {
  const balances = new Map(own.map((city) => [city.id, { gold: city.gold, rice: city.rice, treasure: city.treasure }]));
  const transfers = new Map();
  for (const rule of TRANSFER_RULES.filter((entry) => !resources || resources.has(entry.resource))) {
    const balance = (city) => balances.get(city.id)[rule.resource];
    const overflowDonors = own.filter((city) => rule.resource !== 'treasure' && isOverflowRisk(g, city, rule.resource));
    const forecastDonors = own.filter((city) => rule.resource !== 'treasure' && preIncomeOverflowRisk(g, city, rule.resource));
    const donors = own.filter((city) => balance(city) >= rule.trigger || overflowDonors.includes(city))
      .sort((a, b) => balance(b) - balance(a) || a.id - b.id);
    const recipients = (forecastDonors.length
      ? own.filter((city) => !forecastDonors.includes(city)
        && balance(city) + overflowIncome(g, city, rule.resource) < RESOURCE_SOFT_CAP)
      : own.filter((city) => balance(city) < rule.need))
      .sort((a, b) => balance(a) - balance(b) || a.id - b.id);
    for (const donor of donors) {
      for (const recipient of recipients) {
        if (recipient.id === donor.id || balance(donor) <= rule.reserve) continue;
        const target = forecastDonors.includes(donor)
          ? Math.min(rule.cap, RESOURCE_SOFT_CAP - overflowIncome(g, recipient, rule.resource))
          : rule.target;
        if (balance(recipient) >= target) continue;
        const amount = Math.min(balance(donor) - rule.reserve, target - balance(recipient), rule.cap - balance(recipient));
        if (amount <= 0) continue;
        balances.get(donor.id)[rule.resource] -= amount;
        balances.get(recipient.id)[rule.resource] += amount;
        const key = `${donor.id}:${recipient.id}`;
        const transfer = transfers.get(key) ?? { city: donor.id, to: recipient.id, gold: 0, rice: 0, treasure: 0 };
        transfer[rule.resource] += amount;
        transfers.set(key, transfer);
      }
    }
  }
  for (const transfer of transfers.values()) {
    const result = transport(g, transfer.city, transfer.to, transfer.gold, transfer.rice, transfer.treasure);
    if (!result.ok) throw new Error(`委任运输失败：${result.msg}`);
    actions.push({ type: 'transport', ...transfer, result });
  }
}

function purchaseDelegationEquipment(g, faction, own, actions) {
  for (const city of own.filter((entry) => entry.gold > DELEGATION_EQUIPMENT_GOLD_TRIGGER).sort((a, b) => b.gold - a.gold || a.id - b.id)) {
    while (city.gold > DELEGATION_EQUIPMENT_GOLD_TRIGGER) {
      const available = treasureShopItems(g, faction, city.id)
        .filter((entry) => !specialInventoryCount(g, faction, entry.id))
        .filter((entry) => city.gold - treasureShopPrice(entry.id) >= DELEGATION_GOLD_RESERVE);
      const byPrice = (a, b) => treasureShopPrice(a.id) - treasureShopPrice(b.id) || a.id - b.id;
      const item = available.filter((entry) => entry.rarity === 'A').sort(byPrice)[0]
        ?? available.filter((entry) => entry.kind === 'weapon').sort(byPrice)[0];
      if (!item) break;
      const result = buyTreasureShopItem(g, city.id, item.id, faction);
      if (!result.ok) throw new Error(`委任珍宝购买失败：${result.msg}`);
      actions.push({ city: city.id, type: 'treasure', result });
    }
  }
}

function riceSaleAmount(g, city, extraRice = 0) {
  const cityData = data().cities[city.id], rate = riceRates(g, city.id)[0] ?? 0;
  if (!cityData.facilities.market || rate <= 0) return 0;
  const reserve = TRANSFER_RULES.find((rule) => rule.resource === 'rice').reserve;
  const surplus = Math.max(0, city.rice + extraRice - reserve);
  const goldRoom = RESOURCE_SOFT_CAP - city.gold - overflowIncome(g, city, 'gold');
  if (goldRoom < DELEGATION_GOLD_TARGET) return 0;
  const amount = Math.min(surplus, Math.floor((100 * (goldRoom + 1) - 1) / rate));
  return Math.floor((amount * rate) / 100) > 0 ? amount : 0;
}

function sellSurplusRice(g, city, actions) {
  const amount = riceSaleAmount(g, city);
  if (amount <= 0) return 0;
  const result = sellRice(g, city.id, amount);
  if (!result.ok) throw new Error(`委任卖米失败：${result.msg}`);
  actions.push({ city: city.id, type: 'sellRice', result });
  return amount;
}

function sellSurplusRiceAtFactionMarkets(g, own, actions) {
  const markets = own.filter((city) => data().cities[city.id].facilities.market && (riceRates(g, city.id)[0] ?? 0) > 0);
  for (const donor of own.filter((city) => city.rice >= TRANSFER_RULES[1].trigger || isOverflowRisk(g, city, 'rice'))
    .sort((a, b) => b.rice - a.rice || a.id - b.id)) {
    const localMarket = markets.find((city) => city.id === donor.id);
    if (localMarket) {
      while (isOverflowRisk(g, donor, 'rice')) {
        const before = donor.rice;
        if (!sellSurplusRice(g, donor, actions)) break;
        if (donor.rice === before) break;
      }
      continue;
    }
    const market = markets
      .filter((city) => city.id !== donor.id && softResourceRoom(g, city, 'rice') > 0)
      .filter((city) => riceSaleAmount(g, city, Math.min(donor.rice - TRANSFER_RULES[1].reserve,
        softResourceRoom(g, city, 'rice'))) > 0)
      .sort((a, b) => (riceRates(g, b.id)[0] ?? 0) - (riceRates(g, a.id)[0] ?? 0)
        || a.rice - b.rice || a.id - b.id)[0];
    if (!market) continue;
    while (isOverflowRisk(g, donor, 'rice')) {
      const maxTransfer = Math.min(donor.rice - TRANSFER_RULES[1].reserve, softResourceRoom(g, market, 'rice'));
      if (maxTransfer <= 0) break;
      const saleAmount = riceSaleAmount(g, market, maxTransfer);
      if (saleAmount <= 0) break;
      const amount = Math.min(maxTransfer, Math.max(0, TRANSFER_RULES[1].reserve + saleAmount - market.rice));
      if (amount > 0) {
        const result = transport(g, donor.id, market.id, 0, amount, 0);
        if (!result.ok) throw new Error(`委任运输失败：${result.msg}`);
        actions.push({ type: 'transport', city: donor.id, to: market.id, gold: 0, rice: amount, treasure: 0, result });
      }
      const before = market.rice;
      sellSurplusRice(g, market, actions);
      if (market.rice === before) break;
    }
  }
}

function redistributeSurplus(g, faction, actions) {
  const own = citiesOf(g, faction);
  transferSurplus(g, own, actions);
  purchaseDelegationEquipment(g, faction, own, actions);
  sellSurplusRiceAtFactionMarkets(g, own, actions);
  transferSurplus(g, own, actions, new Set(['gold']));
  purchaseDelegationEquipment(g, faction, own, actions);
}

function supplySabotageResource(g, city, faction, resource, cost, actions, reserve) {
  const rule = TRANSFER_RULES.find((entry) => entry.resource === resource);
  reserve ??= rule.reserve;
  let shortfall = Math.max(0, cost - city[resource]);
  for (const donor of citiesOf(g, faction)
    .filter((entry) => entry.id !== city.id && entry[resource] > reserve)
    .sort((a, b) => b[resource] - a[resource] || a.id - b.id)) {
    const amount = Math.min(shortfall, donor[resource] - reserve, RESOURCE_SOFT_CAP - city[resource]);
    if (amount <= 0) continue;
    const gold = resource === 'gold' ? amount : 0, rice = resource === 'rice' ? amount : 0;
    const result = transport(g, donor.id, city.id, gold, rice, 0);
    if (!result.ok) throw new Error(`委任运输失败：${result.msg}`);
    actions.push({ type: 'transport', city: donor.id, to: city.id, gold, rice, treasure: 0, result });
    shortfall = Math.max(0, cost - city[resource]);
    if (!shortfall) return true;
  }
  if (resource === 'rice' && shortfall > 0
    && data().cities[city.id].facilities.market && (riceRates(g, city.id)[1] ?? 0) > 0) {
    const result = buyRice(g, city.id, shortfall);
    if (result.ok) actions.push({ city: city.id, type: 'buyRice', result });
  }
  return city[resource] >= cost;
}

function delegatedSabotage(g, cities, faction, actions) {
  for (const city of cities) {
    if (!isOverflowRisk(g, city, 'gold') && !isOverflowRisk(g, city, 'rice')) continue;
    const targets = sabotageTargets(g, city.id, faction);
    if (!targets.length) continue;
    if (!supplySabotageResource(g, city, faction, 'gold', SABOTAGE_GOLD_COST, actions)) {
      if (isOverflowRisk(g, city, 'rice')) {
        const own = citiesOf(g, faction);
        if (data().cities[city.id].facilities.market && (riceRates(g, city.id)[0] ?? 0) > 0) {
          sellSurplusRice(g, city, actions);
        } else {
          sellSurplusRiceAtFactionMarkets(g, own, actions);
        }
      }
      if (!supplySabotageResource(g, city, faction, 'gold', SABOTAGE_GOLD_COST, actions, DELEGATION_GOLD_RESERVE)) continue;
    }
    if (!supplySabotageResource(g, city, faction, 'rice', SABOTAGE_RICE_COST, actions)) continue;
    const score = (id) => {
      const target = g.cities[id];
      return troopsOf(g, target) + target.pop * 2 + (target.land + target.industry) * 10 + target.disaster * 50;
    };
    const target = targets.sort((a, b) => score(b) - score(a) || a - b)[0];
    const result = sabotageCity(g, city.id, target, faction);
    if (result.ok) actions.push({ city: city.id, target, type: 'sabotage', result });
  }
}

export function runDelegation(g, faction = g.player) {
  const cities = delegatedCities(g, faction), actions = [];
  const now = g.year * 12 + g.month;
  const own = citiesOf(g, faction);
  const nearOverflow = (city) =>
    isOverflowRisk(g, city, 'gold') || isOverflowRisk(g, city, 'rice');
  if (cities.some(nearOverflow)) transferSurplus(g, own, actions, new Set(['gold', 'rice']));
  const overflowRiskCities = cities.filter((city) =>
    nearOverflow(city));
  for (const city of overflowRiskCities) {
    if (cityProtectionMonths(g, city.id) > 0
      || city.gold < DEFENSE_GOLD_COST || city.rice < DEFENSE_RICE_COST) continue;
    const result = defendCity(g, city.id, faction);
    if (!result.ok) throw new Error(`委任防护失败：${result.msg}`);
    actions.push({ city: city.id, type: 'defend', result });
  }
  if (overflowRiskCities.length) {
    delegatedSabotage(g, overflowRiskCities, faction, actions);
    purchaseDelegationEquipment(g, faction, overflowRiskCities, actions);
  }
  if (faction !== g.player) {
    for (const city of cities) if (city.officers.length && searchCandidate(g, city.id) != null) {
      const mayorId = city.officers[0];
      actions.push({ city: city.id, type: 'search', result: searchForCity(g, city, mayorId, faction) });
    }
  }
  for (const city of cities) {
    const mayorId = city.officers[0], mayor = g.officers[mayorId];
    if (!mayor) continue;
    distributeReserve(g, city, mayorId);
    if (city.gold < DELEGATION_GOLD_RESERVE) {
      for (const sale of raiseDelegationFunds(g, city)) actions.push({ city: city.id, ...sale });
      if (faction === g.player) {
        actions.push({ city: city.id, type: 'search', result: searchForCity(g, city, mayorId, faction) });
      }
      continue;
    }
    const count = effectiveVirtue(mayor) >= 80 ? 2 : 1, used = new Set();
    const start = (now + city.id) % OPS.length;
    const rotation = [...OPS.slice(start), ...OPS.slice(0, start)];
    const priority = () => {
      const field = balancedDevelopment(city, [...rotation, 'pop']);
      const deferRecruit = needsDomesticDevelopment(city);
      const spendBeforeDevelopment = city.gold > DELEGATION_LOCAL_SPENDING_GOLD_TRIGGER ? ['reward', 'study', 'gongfu'] : [];
      if (deferRecruit) {
        return [
          ...spendBeforeDevelopment,
          ...(field ? [field] : []),
          ...(city.disaster < 99 ? ['disaster'] : []),
          ...([...city.officers].some((id) => g.officers[id].hp < maxHp(g.officers[id])) ? ['heal'] : []),
          ...(city.gov < 100 ? ['order'] : []),
          ...rotation.filter((op) => !DEVELOPMENT_FIELDS.includes(op) && op !== 'disaster' && op !== 'recruit'),
          'reward', 'gongfu',
        ];
      }
      return [
        ...spendBeforeDevelopment,
        ...(city.gov < 100 ? ['order'] : []),
        ...([...city.officers].some((id) => g.officers[id].hp < maxHp(g.officers[id])) ? ['heal'] : []),
        ...(city.disaster < 99 ? ['disaster'] : []),
        ...(field ? [field] : []),
        ...rotation.filter((op) => !DEVELOPMENT_FIELDS.includes(op) && op !== 'disaster'),
        'reward', 'gongfu',
      ];
    };
    for (let n = 0; n < count; n++) {
      let completed = false, underfunded = false, eligible = false;
      for (const type of priority()) {
        if (used.has(type)) continue;
        const attempt = action(g, city, mayorId, type);
        if (!attempt.available) continue;
        eligible = true;
        if (!attempt.funded) { underfunded = true; continue; }
        used.add(type);
        if (attempt.result?.ok) {
          actions.push({ city: city.id, type, result: attempt.result });
          completed = true;
          break;
        }
      }
      if (completed) continue;
      if (((underfunded && eligible) || !eligible) && !used.has('search')) {
        used.add('search');
        actions.push({ city: city.id, type: 'search', result: searchForCity(g, city, mayorId, faction) });
        continue;
      }
      break;
    }
    if (faction !== g.player) {
      const dead = g.officers.filter((o) => o.status === DEAD && data().officers[o.id]?.faction === faction)
        .sort((a, b) => summonFee(a.id) - summonFee(b.id));
      const candidate = city.officers.length < cityOfficerLimit(city.id)
        ? dead.find((o) => city.gold - DELEGATION_GOLD_RESERVE - summonFee(o.id) >= DELEGATION_PREMIUM_GOLD_RESERVE)
        : null;
      if (candidate) {
        const result = summonOfficer(g, city.id, candidate.id, faction);
        if (!result.ok) throw new Error(`委任唤灵失败：${result.msg}`);
        actions.push({ city: city.id, type: 'summon', result });
        continue;
      }
      const item = treasureShopItems(g, faction, city.id).find((entry) => {
        const price = treasureShopPrice(entry.id);
        return price > 0 && city.gold - DELEGATION_GOLD_RESERVE - price >= DELEGATION_PREMIUM_GOLD_RESERVE;
      });
      if (item) {
        const result = buyTreasureShopItem(g, city.id, item.id, faction);
        if (!result.ok) throw new Error(`委任珍宝购买失败：${result.msg}`);
        actions.push({ city: city.id, type: 'treasure', result });
      }
    }
  }
  if (cities.length) {
    redistributeSurplus(g, faction, actions);
    if (!overflowRiskCities.length) delegatedSabotage(g, cities, faction, actions);
  }
  return { cities: cities.length, actions };
}
