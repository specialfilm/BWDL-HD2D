// 电脑好战 2.0 (g.warlike: an option, off by default, absent from older records; not in the ROM). Both modes use
// delegated domestic priorities and the same funded recruitment. On, per difficulty (TIERS; g.level 0/1/2 =
// 初级/中级/上级): more searching and ronin recruiting, monthly troop preparation, a first attempt at a funded
// weak-neighbour attack, tier-specific march/strength rules, and 上级 extra resources and loyalty. The 阿会喃 march
// (core/ahuinan.js) keeps the original count.

import { data, learningModeOf, assignTroops, citiesOf, roads, NONE, SERVING, factionOf, troopsOf, gongfuCanLearn, gongfuFee, disasterCost, disasterCostRange, imminentDisasterCities, prevent } from './game.js';
import { TIERS, tier, aiIncome } from './warliketiers.js';
import { delegatedRecruit, WAR_GOLD_RESERVE } from './delegation.js';
export * from './warliketiers.js';


// ---- The march on an enemy city (§4.3; not in the ROM; draws no random numbers) ----

// A19C main dispatch: the attack weight w[0] (from weights(), a data row, never written) gains the tier's attackWeight.
// The sum is still masked to 16 by aiTurn (D4AD), so the extra weight is taken from the later branches. Off: w itself.
export function adjustWeights(g, w, faction) {
  const t = tier(g, faction);
  return t ? [w[0] + t.attackWeight, ...w.slice(1)] : w;
}

// Replaces A240's "fewest officers" when the tier's target is not 'original'. Candidates are those of A240: cities on a
// road from an own city, owned by another non-allied faction (never neutral). 'fewestThenTroops' (中级, 上级) = fewest
// officers as A240, then the fewest soldiers among the defenders; the reserve does not count (it does not fight).
// A later different candidate wins a tie, as in A240. The source is the own city on a road to the target holding the
// most officers, the later one on ties (A240's source rule). Walks g.cities, so a pack's longer map works. null = none.
export function pickTarget(g, f, canTargetFaction = () => true) {
  const ally = g.factions[f].alliance;
  const score = (c) => [c.officers.length, troopsOf(g, c)];
  const less = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  let target = null, best = null;
  for (const c of citiesOf(g, f)) for (const n of roads(c.id)) {
    const e = g.cities[n];
    if (e.faction === NONE || e.faction === f || ally[e.faction] > 0 || !canTargetFaction(e.faction)) continue;
    const s = score(e);
    if (target == null || less(s, best) || (n !== target && !less(best, s))) { target = n; best = s; }
  }
  if (target == null) return null;
  let source = null;
  for (const c of citiesOf(g, f)) if (roads(c.id).includes(target) && (source == null || c.officers.length >= g.cities[source].officers.length)) source = c.id;
  return { target, source };
}

// Strength check between A303 and A481, on the march as it will leave: A481 fills every officer of the source to 2000
// or drops the attack, so n marchers bring n × 2000. 初级 and 中级 require half the defenders' troops, 上级 requires
// parity; reserves count on neither side.
export function strongEnough(g, target, n, faction = target.faction) {
  const strength = tier(g, faction).strength || 0.5;
  return n * 2000 >= troopsOf(g, target) * strength;
}

// Gold a city keeps for one march of all its officers and their fill (gold income comes only in month 3), on the frontier
// only: a city with a road to another faction's city (ai.js isFront; neutral cities do not count). A rear city keeps 100,
// the floor of A55C/A60C, which already pull a march's gold and rice from the richest other own city above 100.
const isFront = (g, f, c) => roads(c.id).some((n) => ![f, NONE].includes(g.cities[n].faction));
export const marchReserve = (g, c) => (isFront(g, c.faction, c) ? c.officers.length * 100 + 100 : 100);

// ---- Start of an AI turn: conscription, refilling, free refill after a battle (not in the ROM; draws no random numbers) ----

// Battle preparation uses the same reserve, affordability, recruit size, and troop distribution as delegated cities.
export function conscriptCity(g, c, _t, spend) {
  const recruit = delegatedRecruit(g, c, c.officers[0], WAR_GOLD_RESERVE);
  if (!recruit.available || !recruit.funded || !recruit.result?.ok) return false;
  return spend(2) ? true : null;
}

// 上级好战 AI funds prevention in cities that can be hit next month, keeping its 500-gold war reserve.
export function prepareUpcomingDisasters(g, faction) {
  if (!g.warlike || g.level !== 2) return [];
  const possible = imminentDisasterCities(g), prepared = [];
  for (const c of citiesOf(g, faction)) {
    if (!possible.has(c.id) || c.disaster >= 99 || c.officers.length === 0) continue;
    const mayorId = c.officers[0];
    while (c.disaster < 99) {
      const availableGold = Math.max(0, c.gold - WAR_GOLD_RESERVE);
      if (availableGold < disasterCostRange(g, mayorId)[0]) break;
      const cost = Math.min(disasterCost(g, mayorId), availableGold);
      if (!prevent(g, c.id, mayorId, cost).ok) break;
    }
    if (c.disaster === 99) prepared.push(c.id);
  }
  return prepared;
}

// Officers who fought last month (g.warlikeFought: plain id array so it survives JSON saves; absent on old records) are
// topped up to 2000 on 上级 without touching gold or reserve. Other factions' ids wait for their own turn; ids that no
// longer serve (dead, ...) are dropped so the list cannot grow for ever.
export function warlikePrelude(g, f, spend) {
  const t = tier(g, f); if (!t) return;
  const fought = g.warlikeFought = (g.warlikeFought ?? []).filter((id) => g.officers[id]?.status === SERVING);
  for (const c of citiesOf(g, f)) {
    if (t.freeRefill) {
      for (const id of c.officers) {
        const i = fought.indexOf(id);
        if (i < 0) continue;
        if (g.officers[id].soldiers < 2000) g.officers[id].soldiers = 2000;
        fought.splice(i, 1);
      }
    }
    if (conscriptCity(g, c, t, spend) === null) return;
    // Reserve goes to the officers with the fewest soldiers first, +100 per assignTroops call (the player's own 分兵 command).
    const order = c.officers.filter((id) => g.officers[id].soldiers < 2000).sort((a, b) => g.officers[a].soldiers - g.officers[b].soldiers);
    for (const id of order.slice(0, t.refillPerMonth)) {
      // assignTroops hands the remainder (soldiers % 100) to the reserve first; at a full reserve it gives it back and the +100 step
      // fails, so an officer at 901-999 may not move: stop when a call makes no progress.
      for (let s = -1; g.officers[id].soldiers < 2000 && c.reserve > 0 && g.officers[id].soldiers !== s;) { s = g.officers[id].soldiers; assignTroops(g, c.id, id, 100); }
      if (c.reserve <= 0) break;
    }
  }
}

// After a battle both sides' officers are remembered; the owner's next prelude refills them (上级). Only officers now in
// an AI faction's city count: the human player's never get free troops. The mark is taken at the battle, so one who defects later keeps it (another AI faction's prelude may refill him, once).
export function markFought(g, war) {
  const s = new Set(g.warlikeFought ?? []);
  for (const id of [...war.att.ids, ...war.def.ids]) {
    const f = factionOf(g, id);
    if (g.factions[f]?.ai && tier(g, f)) s.add(id);
  }
  if (s.size) g.warlikeFought = [...s];
}

// ---- Legacy BEC7 domestic selector (retained for focused rule tests; runtime uses delegation) ----

// The first need met in this order, run by ai.js DO with its original cost draws and effects. equipPrice is the price
// of the item ai.js equipPick would buy first (null: no weapons shop, no upgrade).
export function pickDomestic(g, f, c, equipPrice) {
  const t = tier(g, f), off = c.officers.map((id) => g.officers[id]);
  const can = (max) => c.gold >= max;
  if (off.some((o) => o.loyalty < t.rewardBelow) && can(29)) return 'reward'; // 20 + r(10)
  if (equipPrice != null && can(equipPrice)) return 'equip'; // later purchases of the same visit: equip's own checks
  if (c.disaster < t.floodBelow && can(19)) return 'flood'; // 10 + r(10)
  // 30 + r(30) gold and rice; rice also for one march of the whole city (officers × 120)
  if (c.gov < t.charityBelow && can(59) && c.rice >= 59 && c.rice >= off.length * 120) return 'charity';
  const mode = learningModeOf(g);
  const canStudy = mode !== 1 && off.some((o) => o.int >= 50 && o.int < 80 && (mode !== 2 || o.int <= 60)) && can(29);
  const hasSchool = data().cities[c.id].facilities.school;
  const canTrain = hasSchool && off.some((o) => gongfuCanLearn(g, o.id) && can(gongfuFee(o.war)));
  if (canStudy || canTrain) return 'study';
  if (!can(23)) return null; // development: 10 + r(14)
  // Income is pop × (field ÷ A + B): population is the multiplier, so it comes first while low. Then the original
  // month rule (3–7 land, else industry); a field at its 999 cap gives way to population, and population at 9999
  // to the other field.
  if (c.pop < t.popFloor) return 'pop';
  const field = g.month >= 3 && g.month <= 7 ? 'land' : 'industry', other = field === 'land' ? 'industry' : 'land';
  if (c[field] < 999) return field;
  if (c.pop < 9999) return 'pop';
  return c[other] < 999 ? other : null;
}