// Strategic AI (6.5). Budget = command books × 10 points; talent search and delegated city work run before
// the normal AI dispatch, while 电脑好战 protects captured officers' loyalty and prefers vacant expansion before war.
import { data, rng, freshRoll, learningModeOf, gongfu, gongfuCanLearn, gongfuFee, NONE, SERVING, UNAPPEARED, RONIN, roads, citiesOf, cityOfficerLimit, troopsOf, recruitLoyalty, books, isRuler, isFictional, officerCity, searchQueue, sanguSearchVisit, maxHp, intelligence, effectiveVirtue, searchEquipment, autoEquipSearchResult, exchangeEquipment, equipmentSlots, equipBlock, isExclusiveEquipmentFor, warStat, riceRates } from './game.js';
import { preferLost, preferOf } from './game.js';
import { tier, warlikePrelude, prepareUpcomingDisasters, searchOdds, sourceExtra, giveDrop, keepDrop, extraPoints, devK, aiRecruitLoyalty, adjustWeights, pickTarget, strongEnough } from './warlike.js';
import { setupWar, occupyEmpty, autoBattle } from './warcore.js';
import { phantomWar } from './ahuinan.js';
import { tableDraws } from './origrng.js';
import { WAR_GOLD_RESERVE, WAR_RICE_RESERVE, runDelegation } from './delegation.js';

const KEEP = [[30, 60, 90], [20, 50, 80], [10, 40, 70]]; // cumulative cut-offs for keeping 4/3/2 (else 1)
const REAR = [2, 3, 3, 2, 3, 3, 2], FRONT = [4, 5, 4, 3, 4, 5, 4]; // A303 thresholds by faction
const RAID_FACTIONS = new Set([9, 10, 11, 12, 13, 14]);
// A pack's faction (8 on) takes the AI rows of the original house it names (core/pack.js `like`); the originals their own.
const rowOf = (f) => data().factions[f]?.like ?? f;

export async function aiTurn(g, f, io) {
  const r = rng(g);
  const activeTier = tier(g, f);
  const delegationActions = [];
  const domestic = () => {
    const result = aiDomestic(g, f, pts, r);
    if (result?.actions) delegationActions.push(...result.actions);
  };
  const reportDomestic = () => io.delegationActions?.(f, delegationActions);
  if (g.warlike && g.level === 2) prepareUpcomingDisasters(g, f);
  let pts = books(g, f) * 10 + extraPoints(g, f);
  const spend = (n) => (pts -= n) > 0;
  // A war on the player hands over the points left at that moment: a war suspended on the field (战场中断, src/core/suspend.js)
  // resumes the rest of this turn through aiDomestic with them, as the turn itself goes on below once the war is settled.
  const base = io; io = { ...base, war: (war) => base.war(war, { faction: f, pts }) };
  // A00F is entered twice per turn and runs the whole prelude each time: phase 0 then reads the weights (A043),
  // phase 1 draws from them (A19C), so the second pass does not change them.
  housekeeping(g, f, r, spend);
  const w = adjustWeights(g, weights(g, f), f); // 电脑好战: + the tier's attack weight (off: unchanged)
  if (pts > 0) housekeeping(g, f, r, spend);
  // Priority 1: occupy a nearby empty city before domestic or war work. This is shared by normal and
  // warlike AI; a successful move then receives talent/domestic follow-up without a second attack.
  if (pts > 0 && vacant(g, f, r, spend, true)) {
    domestic();
    await reportDomestic();
    return;
  }
  if (activeTier && pts > 0) {
    for (const city of citiesOf(g, f)) {
      if (pts <= 0) break;
      if (city.gold < 29 || !city.officers.some((id) => g.officers[id].loyalty < 70)) continue;
      if (DO.reward(g, city, r)) spend(5);
    }
    if (pts > 0) warlikePrelude(g, f, spend);
  }
  if (pts <= 0 || g.over) return;
  if (activeTier) {
    const result = await attackBranch(g, f, r, io, spend, 100);
    if (result === 'war') { domestic(); await reportDomestic(); return; }
    if (result === 'vacant') { domestic(); await reportDomestic(); return; }
    if (pts <= 0) { await reportDomestic(); return; }
  }
  // A19C dispatches once. A war gets its remaining city work after A8D7/CA19 settles it. D4AD masks to 0–15 even when
  // the nominal weight sum exceeds 16.
  // A19C's D4AD and A1C5's D4BB(100) read the AI table (cursor $52) back to back, so they are taken as the ROM
  // takes them (core/origrng.js): the vacant gate then passes ~1.3× as often as two independent draws give
  // (weights 15/5/6, gate 20: 24.6% of turns, not 18.8%), and the remake took fewer empty cities than the
  // original (docs/dev/pitfalls/rules.md, 123@devblog).
  const td = tableDraws(r), x = td(Math.min(16, w[0] + w[1] + w[2]), 15);
  if (!activeTier) domestic();
  let dispatchResult;
  if (x < w[0]) {
    if (activeTier) vacant(g, f, r, spend, true);
    else dispatchResult = await attackBranch(g, f, r, io, spend, td(100));
  } else if (x < w[0] + w[1]) {
    // B49C/B5FC: 10 of 50 → diplomacy, otherwise B4AC → BD7A; both then enter BEC7.
    if (r(50) < 10) {
      const y = r(90);
      if (RAID_FACTIONS.has(f) && y < 60) {
        if (redeploy(g, f, spend) && pts > 0) reinforce(g, f, spend);
      } else await (y < 30 ? incite : y < 60 ? recruit : ally)(g, f, r, io);
    } else if (redeploy(g, f, spend) && pts > 0) reinforce(g, f, spend);
  }
  if (activeTier || dispatchResult === 'war') domestic();
  await reportDomestic();
}

// AI city work uses the same talent-first, per-city delegated priorities for both modes.
export function aiDomestic(g, f, _pts, _r = rng(g)) {
  for (const city of g.cities) {
    if (city.faction === f && city.officers.length) city.delegated = true;
  }
  return runDelegation(g, f);
}

function weights(g, f) {
  const D = data();
  // A0D3 situation bucket: over every city and road, count own/neutral neighbours; numerator when the city has <4 officers.
  let den = 0, num = 0;
  for (const c of g.cities) for (const n of roads(c.id)) {
    const nc = g.cities[n];
    if (nc.faction === f || nc.faction === NONE) { den++; if (c.officers.length < 4) { num++; break; } }
  }
  const ratio = den ? Math.floor((100 * num) / den) : 0, bucket = ratio < 31 ? 0 : ratio < 71 ? 1 : 2;
  const e = D.rules.ai_dispatch.find((d) => d.difficulty_index === g.level && d.faction_id === f && d.ratio_bucket === bucket);
  return e ? e.weights : [6, 4, 6];
}

// Frontier = a road to a city owned by another faction (allies included); neutral cities do not count.
const isFront = (g, f, c) => roads(c.id).some((n) => ![f, NONE].includes(g.cities[n].faction));
const capitalOf = (g, f) => officerCity(g, g.factions[f].ruler);

// D4CB/D583 "connected" test: per-city rows of direct own neighbours (no self), ORed byte by byte in the
// original order; two cities pass only when one row holds both. Not graph reachability (two adjacent own
// cities with no third own city fail it).
// The rows are ceil(n/8) bytes and the scan runs to n−1 / n: for the original 30 cities, 4 bytes and d < 29, v < 30 as the ROM.
function linker(g, f) {
  const n = g.cities.length, w = Math.ceil(n / 8);
  const rows = g.cities.map(() => new Array(w).fill(0));
  for (const c of g.cities) if (c.faction === f) for (const x of roads(c.id)) if (g.cities[x].faction === f) rows[c.id][x >> 3] |= 1 << (x & 7);
  for (let d = 0; d < n - 1; d += 2) for (let v = Math.max(1, d - 1); v < n; v++) for (let k = 0; k < w; k++) if (rows[d][k] & rows[v][k]) rows[v][k] |= rows[d][k];
  const has = (row, x) => row[x >> 3] & (1 << (x & 7));
  return (a, b) => rows.some((row) => has(row, a) && has(row, b));
}

const moveTo = (g, f, from, to, id) => {
  from.officers = from.officers.filter((x) => x !== id); to.officers.push(id);
  if (id === g.factions[f].ruler) g.factions[f].city = to.id;
};

// A00F prelude: ruler retreat (C50E), talent search (C5D2/C6CC), medical (C79A), governor (C9A5), rice sale (CC12).
export function housekeeping(g, f, r, spend) {
  const D = data(), ruler = g.factions[f].ruler, aff = preferLost(g, f) ? [] : D.rules.search_preference[String(f)] || [], odds = searchOdds(g, f);
  evade(g, f, spend);
  for (const c of citiesOf(g, f)) {
    let searchAttempt = false, foundOfficer = false, searchedQueue = false;
    if (r(100) < odds.search && c.officers.length < cityOfficerLimit(c.id)) {
      searchAttempt = true; searchedQueue = true;
      if (sanguSearchVisit(g, c.id) != null) foundOfficer = true;
      // C5D2: prefer ready officers who do not favour another faction; try skipped officers only if those draws all fail.
      // With 三顾 on, this visit counts against the queue head instead.
      const fallback = [];
      for (const id of foundOfficer ? [] : searchQueue(c.id)) {
        const o = g.officers[id];
        if (D.officers[id].year > g.year) break;
        if (o.status !== UNAPPEARED) continue;
        const preferred = preferOf(g, id);
        if (!g.sangu && preferred != null && preferred !== f) { fallback.push(id); continue; }
        if (r(100) < (aff.includes(id) ? 90 : odds.miss)) { o.status = SERVING; c.officers.push(id); foundOfficer = true; break; }
      }
      if (!foundOfficer) {
        for (const id of fallback) {
          if (r(100) < (aff.includes(id) ? 90 : odds.miss)) {
            g.officers[id].status = SERVING; c.officers.push(id); foundOfficer = true; break;
          }
        }
      }
    }
    if (r(100) < odds.ronin && c.officers.length < cityOfficerLimit(c.id)) {
      searchAttempt = true;
      if (!searchedQueue) sanguSearchVisit(g, c.id);
      // C6CC (好战 odds.ronin/roninMiss): every ronin spends its affinity draw (C66F 10/90) before the here-or-adjacent check.
      const near = [c.id, ...roads(c.id)];
      const o = g.officers.find((x) => x.status === RONIN && r(100) < (aff.includes(x.id) ? 90 : odds.roninMiss) && near.includes(x.loc));
      if (o) { o.status = SERVING; o.loyalty = aiRecruitLoyalty(g, recruitLoyalty(effectiveVirtue(g.officers[ruler]), o.loyalty), f); c.officers.push(o.id); foundOfficer = true; }
    }
    if (searchAttempt && !foundOfficer && c.officers.length) {
      const searcher = c.officers.reduce((best, id) => {
        const o = g.officers[id], b = g.officers[best];
        return intelligence(o) + effectiveVirtue(o) > intelligence(b) + effectiveVirtue(b) ? id : best;
      });
      const eq = searchEquipment(g, f, g.officers[searcher], r);
      if (eq != null) autoEquipSearchResult(g, c.id, eq);
    }
  }
  medical(g, f, r, spend);
  // C98F/C9A5 over every own city, the ruler's included (C50E and medical append to the last slot): the first
  // loyalty-100 officer, else the highest loyalty+virtue (later slot on ties), swaps with slot 0.
  for (const c of citiesOf(g, f)) {
    if (!c.officers.length) continue;
    let gov = c.officers.findIndex((id) => g.officers[id].loyalty === 100);
    if (gov < 0) c.officers.forEach((id, i) => { if (gov < 0 || g.officers[id].loyalty + effectiveVirtue(g.officers[id]) >= g.officers[c.officers[gov]].loyalty + effectiveVirtue(g.officers[c.officers[gov]])) gov = i; });
    [c.officers[0], c.officers[gov]] = [c.officers[gov], c.officers[0]];
  }
  for (const c of citiesOf(g, f)) {
    if (c.gold < 50 && D.cities[c.id].facilities.market) {
      const keep = Math.floor((troopsOf(g, c) * 3) / 25);
      if (c.rice < keep) continue;
      const sale = Math.min(c.rice - keep, 300);
      c.rice -= sale; c.gold += Math.floor((sale * riceRates(g, c.id)[0]) / 100);
      spend(2); // charged even when the sale is 0
    }
  }
}

// C50E: a ruler whose city borders an enemy moves to the most-garrisoned safe own city (later city on ties).
function evade(g, f, spend) {
  const ruler = g.factions[f].ruler, home = capitalOf(g, f);
  if (!home || home.faction !== f || !isFront(g, f, home) || home.officers.length < 2) return; // never strand an empty owned city
  const link = linker(g, f);
  let dest = null;
  for (const c of citiesOf(g, f)) if (c !== home && !isFront(g, f, c) && c.officers.length < cityOfficerLimit(c.id) && link(home.id, c.id) && (dest == null || c.officers.length >= dest.officers.length)) dest = c;
  if (!dest) return;
  moveTo(g, f, home, dest, ruler);
  spend(2);
}

// C79A/C917/C80A/C885: in every city with 2+ officers take the lowest raw HP (first on ties) and treat when
// a 0–255 byte ≥ floor(HP×256/max). 20 gold first; heal on the spot with a hospital, otherwise walk random
// road slots (two hops) to an own hospital city under 10 officers, move there, heal, 5 points.
// No hospital found: the 20 gold is lost. HP never recovers on its own in the original.
function medical(g, f, r, spend) {
  const D = data();
  const shuffled = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = r(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const ok = (n) => g.cities[n].faction === f && D.cities[n].facilities.hospital && g.cities[n].officers.length < cityOfficerLimit(n);
  for (const c of citiesOf(g, f)) {
    if (c.officers.length < 2) continue;
    let low = c.officers[0];
    for (const id of c.officers) if (g.officers[id].hp < g.officers[low].hp) low = id;
    const o = g.officers[low], max = maxHp(o), q = Math.floor((o.hp * 256) / max);
    if (q >= 256 || r(256) < q || c.gold < 20) continue;
    c.gold -= 20;
    if (D.cities[c.id].facilities.hospital) { o.hp = max; continue; }
    let dest = null;
    for (const n of shuffled(roads(c.id))) {
      if (ok(n)) { dest = n; break; }
      if (g.cities[n].faction === f) { dest = shuffled(roads(n)).find(ok) ?? null; if (dest != null) break; }
    }
    if (dest == null) continue;
    moveTo(g, f, c, g.cities[dest], low);
    o.hp = max;
    if (!spend(5)) return;
  }
}

function outCount(g, n, r, eager = 0) {
  const x = r(100), t = KEEP[g.level];
  const keep = x < t[0] ? 4 : x < t[1] ? 3 : x < t[2] ? 2 : 1;
  return Math.max(1, n - Math.max(1, keep - eager));
}

// A303: bring officers into `dst` until it holds `need`. Pass 1 rear non-capital cities, pass 2 capital or
// frontier cities; each must pass D583 and holds ≥ its faction threshold before giving one. A3D6 mode 0
// takes the highest war, mode 1 the highest loyalty skipping the governor slot; ruler never, last slot on
// ties; 2 points each. Returns true on success, false (moves kept) to fall back to domestic, null when the
// budget ran out.
function gather(g, f, dst, need, mode, spend) {
  const ruler = g.factions[f].ruler, home = capitalOf(g, f), link = linker(g, f);
  for (const pass of [0, 1]) {
    const th = Math.max(2, (pass ? FRONT : REAR)[rowOf(f)] - giveDrop(g, f));
    for (const c of g.cities) {
      if (c === dst || c.faction !== f || (c === home || isFront(g, f, c)) !== (pass === 1) || !link(dst.id, c.id)) continue;
      while (c.officers.length >= th) {
        let pick = null, best = 0;
        c.officers.forEach((id, i) => {
          if (id === ruler || (mode && i === 0)) return;
          const s = mode ? g.officers[id].loyalty : warStat(g.officers[id]);
          if (s >= best) { best = s; pick = id; }
        });
        if (pick == null) break;
        moveTo(g, f, c, dst, pick);
        if (!spend(2)) return null;
        if (dst.officers.length >= need) return true;
      }
    }
  }
  return false;
}

// A55C/A60C: 100 at a time from the richest other own city above 100 (first on ties, no road check), 2 points.
function requisition(g, f, dst, k, spend) {
  let donor = null;
  for (const c of citiesOf(g, f)) if (c !== dst && c[k] > 100 && (donor == null || c[k] > donor[k])) donor = c;
  if (!donor) return false;
  const amt = Math.min(100, donor[k] - 100);
  donor[k] -= amt; dst[k] += amt;
  return spend(2) ? true : null;
}
const cover = (g, f, c, k, need, spend) => { while (c[k] < need) { const t = requisition(g, f, c, k, spend); if (t !== true) return t; } return true; };

// A481 (and BD7A): fill one officer to 2000. Reserve strictly above the need transfers directly; otherwise buy
// floor((need-reserve)/100)+1 hundreds at 20 gold each (an exact match still buys one extra hundred).
function fillCost(c, o) {
  const need = 2000 - o.soldiers;
  return c.reserve > need ? 0 : (Math.floor((need - c.reserve) / 100) + 1) * 20;
}
function fill(c, o, paid) {
  const need = 2000 - o.soldiers, cost = fillCost(c, o);
  if (paid) c.gold -= cost;
  c.reserve = Math.min(9999, c.reserve + (cost / 20) * 100 - need); o.soldiers = 2000;
}

// A79C: the first n officers by floor(war/2)+loyalty, loyalty 100 excluded, last slot on ties.
function marchers(g, src, n, f) {
  return src.officers.filter((id) => g.officers[id].loyalty !== 100 || (RAID_FACTIONS.has(f) && !isRuler(g, id) && isFictional(id, g)))
    .map((id, i) => ({ id, k: Math.floor(warStat(g.officers[id]) / 2) + g.officers[id].loyalty, i })).sort((a, b) => b.k - a.k || b.i - a.i)
    .slice(0, n).map((p) => p.id);
}

async function attackBranch(g, f, r, io, spend, gate) {
  const expansion = vacant(g, f, r, spend, true);
  if (expansion) return 'vacant';
  if (gate < (g.level === 2 ? 30 : 20)) return vacant(g, f, r, spend); // A1C5, drawn with the dispatch above
  const open = g.level === 2 || g.year >= 190 || (g.level === 1 && g.month >= 6);
  if (!open) return false;
  // A240: target with the fewest officers among non-allied enemy neighbours. 电脑好战 中级/上级 rank the same
  // candidates by troops as well (warlike.js pickTarget).
  const wt = tier(g, f);
  const canTargetFaction = (owner) => !RAID_FACTIONS.has(f) || citiesOf(g, owner).length >= 5;
  let target = null, source = null;
  if (wt && wt.target !== 'original') {
    const p = pickTarget(g, f, canTargetFaction);
    if (p) ({ target, source } = p);
  }
  else for (const c of citiesOf(g, f)) for (const n of roads(c.id)) {
    const t = g.cities[n];
    if (t.faction === NONE || t.faction === f || g.factions[f].alliance[t.faction] > 0 || !canTargetFaction(t.faction)) continue;
    if (target == null || t.officers.length < g.cities[target].officers.length || (t.officers.length === g.cities[target].officers.length && n !== target)) { target = n; source = c.id; }
    else if (n === target && c.officers.length >= g.cities[source].officers.length) source = c.id;
  }
  if (target == null) {
    // A208 never checks for FF; the remake gives up here unless the record keeps the 阿会喃 bug (core/ahuinan.js).
    if (!g.bugs?.ahuinan || data().pack) return false; // a pack's map has no 王莆 byte past city 29 (core/ahuinan.js)
    const res = phantomWar(g, f, r, { cover, outCount, spend });
    if (!res) return res === null; // as the other cover() exits: out of budget → true, no supplies → domestic
    await io.event({ type: 'phantom', ...res });
    return 'war';
  }
  const src = g.cities[source];
  // A208: the source must hold min(10, defenders+3) officers, else A303 gathers them (failure → domestic).
  const need = Math.min(10, g.cities[target].officers.length + sourceExtra(g, f));
  if (src.officers.length < need) { const ok = gather(g, f, src, need, 0, spend); if (ok !== true) return ok === null; }
  // 电脑好战 strength check (warlike.js strongEnough): A6C9's count and A79C's order are taken here.
  // A march that would take nobody or empty the source exits before filling troops.
  const early = !!wt;
  let n, ids;
  if (early) {
    n = outCount(g, src.officers.length, r, keepDrop(g, f)); ids = marchers(g, src, n, f);
    if (!ids.length || ids.length >= src.officers.length) return false;
    if (!strongEnough(g, g.cities[target], ids.length, f)) return false;
  }
  if (!early) {
    n = outCount(g, src.officers.length, r, keepDrop(g, f));
    ids = marchers(g, src, n, f);
    if (!ids.length || ids.length >= src.officers.length) return false;
  }
  // Both AI modes launch only when this city can fund its troop fill and march while retaining the delegation reserves.
  const rice = n * 120, gold = Math.max(0, n * 100 + (r(256) >= 128 ? 1 : -1) * r(100));
  const fillGold = src.officers.reduce((sum, id) => sum + fillCost(src, g.officers[id]), 0);
  if (src.gold - WAR_GOLD_RESERVE < fillGold + gold
    || src.rice - WAR_RICE_RESERVE < rice) return false;
  // A45C/A481: fill the source city; then pay the selected marchers' supplies.
  for (const id of [...src.officers]) {
    const o = g.officers[id];
    if (o.soldiers >= 2000) continue;
    fill(src, o, true);
    if (!spend(2)) return true;
  }
  src.gold -= gold;
  src.rice -= rice;
  const war = setupWar(g, { from: source, to: target, ids, commander: ids[0], gold, rice });
  if (!g.factions[war.defender].ai) { await io.war(war); return 'war'; }
  const res = autoBattle(g, war);
  await io.event({ type: 'autobattle', war, res });
  await io.afterWar(war);
  return 'war'; // one expedition per turn
}

export function vacant(g, f, r, spend, emptyOnly = false) {
  // B10E: average officers over own frontier cities (else all); <2 → abandon a city, 2–3 → domestic,
  // 4+ → expand with that average as the source's required count.
  const mine = citiesOf(g, f), front = mine.filter((c) => isFront(g, f, c));
  const base = front.length ? front : mine, avg = Math.floor(base.reduce((a, c) => a + c.officers.length, 0) / Math.max(1, base.length));
  if (avg < 2) return emptyOnly ? false : abandon(g, f, spend);
  if (avg < 4) return false;
  // Raiders can attack occupied cities, but their victors return home instead of settling new territory.
  if (RAID_FACTIONS.has(f)) return false;
  // B180: last different empty neutral target wins; same target keeps the source with more officers (later on ties).
  let target = null, source = null;
  for (const c of citiesOf(g, f)) for (const n of roads(c.id)) {
    if (g.cities[n].faction !== NONE || g.cities[n].officers.length) continue;
    if (n !== target) { target = n; source = c.id; } else if (c.officers.length >= g.cities[source].officers.length) source = c.id;
  }
  if (target == null) return false;
  const src = g.cities[source], need = Math.min(avg, 10);
  if (src.officers.length < need) { const ok = gather(g, f, src, need, 1, spend); if (ok !== true) return ok === null; }
  // B1FD: supplies for `need` officers; both needs subtract the target's gold (original quirk).
  const tg = g.cities[target].gold;
  const gold = Math.max(0, need * 100 + (r(256) >= 128 ? 1 : -1) * r(100) - tg), rice = Math.max(0, need * 120 - tg);
  if (src.gold - WAR_GOLD_RESERVE < gold || src.rice - WAR_RICE_RESERVE < rice) return false;
  // B287: need-2 officers with troops, highest loyalty after the governor slot, later slot on ties.
  const ids = [], left = src.officers.slice(1).filter((id) => g.officers[id].soldiers > 0);
  for (let k = 0; k < need - 2 && left.length; k++) {
    let best = 0; left.forEach((id, i) => { if (g.officers[id].loyalty >= g.officers[left[best]].loyalty) best = i; });
    ids.push(left.splice(best, 1)[0]);
  }
  if (ids.length !== need - 2) return false;
  occupyEmpty(g, { from: source, to: target, ids, gold, rice });
  return true;
}

// B357: of own cities with exactly one own neighbour, the lowest land+industry (first on ties) hands every
// officer, gold and rice to that neighbour and becomes neutral; 4+2×officers points. The original writes past
// a full destination roster; here the move is skipped instead.
function abandon(g, f, spend) {
  let from = null, to = null;
  for (const c of citiesOf(g, f)) {
    const own = roads(c.id).filter((n) => g.cities[n].faction === f);
    if (own.length === 1 && (from == null || c.land + c.industry < from.land + from.industry)) { from = c; to = g.cities[own[0]]; }
  }
  if (!from || from.officers.length + to.officers.length > cityOfficerLimit(to.id)) return false;
  const ids = [...from.officers];
  for (const id of ids) moveTo(g, f, from, to, id);
  to.gold += from.gold; to.rice += from.rice;
  from.gold = 0; from.rice = 0; from.faction = NONE; from.delegated = false;
  spend(4 + 2 * ids.length);
  return true;
}

// B4AC: pass 1 rear non-capital cities with 3+, pass 2 frontier non-capital cities with ≥ avg+2 officers send
// their highest-war officer (later slot on ties) to the capital or an own frontier city that passes D583 and
// has room, fewest officers first; 2 points each. False when the budget ran out (BD7A is not reached).
function redeploy(g, f, spend) {
  const mine = citiesOf(g, f);
  if (!mine.length) return false;
  const home = capitalOf(g, f), link = linker(g, f);
  const avg = Math.floor(mine.reduce((a, c) => a + c.officers.length, 0) / mine.length);
  for (const pass of [0, 1]) {
    const th = pass ? avg + 2 : 3;
    for (const src of g.cities) {
      if (src === home || src.faction !== f || isFront(g, f, src) !== (pass === 1)) continue;
      while (src.officers.length >= th) {
        let dst = null;
        for (const c of g.cities) if (c !== src && (c === home || (c.faction === f && isFront(g, f, c))) && c.officers.length < cityOfficerLimit(c.id) && link(src.id, c.id) && (dst == null || c.officers.length < dst.officers.length)) dst = c;
        if (!dst) break;
        let pick = src.officers[0];
        for (const id of src.officers) if (warStat(g.officers[id]) >= warStat(g.officers[pick])) pick = id;
        moveTo(g, f, src, dst, pick);
        if (!spend(2)) return false;
      }
    }
  }
  return true;
}

// BD7A: one officer below 2000 across all own cities (governor slot scores 100, others war; later wins ties)
// is filled to 2000. The funds gate reads city bytes 1–2, i.e. 256×(gold low byte) ≥ 300 since byte 1 is
// always 0; a failed gold deduction is ignored, so the reserve still grows and the officer is still filled.
function reinforce(g, f, spend) {
  let best = null, top = 0;
  for (const c of citiesOf(g, f)) {
    if ((c.gold & 255) * 256 < 300) continue;
    c.officers.forEach((id, i) => {
      if (g.officers[id].soldiers >= 2000) return;
      const s = i === 0 ? 100 : warStat(g.officers[id]);
      if (s >= top) { top = s; best = { c, o: g.officers[id] }; }
    });
  }
  if (!best) return;
  fill(best.c, best.o, best.c.gold >= fillCost(best.c, best.o));
  spend(2);
}

// Legacy BEC7 action bodies remain for focused tests; runtime city work uses runDelegation and warlike rewards use DO.reward.
const devGain = (g, cost, faction) => Math.floor((cost * devK(g, data().rules.ai_domestic.development_multiplier_tenths[g.level], faction)) / 10);
// x < 40: land or industry, the field chosen by month (3–7 land) in the original draw; gov +2 on a gain of 31 or more.
function develop(field) {
  return (g, c, r) => {
    const cost = 10 + r(14);
    if (c.gold < cost) return false;
    const gain = devGain(g, cost, c.faction);
    c.gold -= cost;
    c.gov = Math.min(100, c.gov + (gain >= 31 ? 2 : 1));
    c[field] = Math.min(999, c[field] + gain);
    return true;
  };
}
// The warlike pre-attack reward uses the least loyal officer below 70.
const rewardTarget = (g, c) => [...c.officers].sort((a, b) => g.officers[a].loyalty - g.officers[b].loyalty).find((x) => g.officers[x].loyalty < 70);
export const DO = {
  land: develop('land'),
  industry: develop('industry'),
  // 40 ≤ x < 70: population, half the gain, gov +1.
  pop(g, c, r) {
    const cost = 10 + r(14);
    if (c.gold < cost) return false;
    const gain = devGain(g, cost, c.faction);
    c.gold -= cost;
    c.gov = Math.min(100, c.gov + 1); c.pop = Math.min(9999, c.pop + Math.floor(gain / 2));
    return true;
  },
  // 70 ≤ x < 90: flood control.
  flood(g, c, r) {
    const cost = 10 + r(10);
    if (c.gold < cost) return false;
    c.gold -= cost; c.disaster = Math.min(99, c.disaster + Math.floor((cost * data().rules.ai_domestic.disaster_multiplier_tenths[g.level]) / 10));
    return true;
  },
  // x ≥ 90: charity.
  charity(g, c, r) {
    const gc = 30 + r(30); if (c.gold < gc) return false; c.gold -= gc;
    const rc = 30 + r(30); if (c.rice < rc) return false; c.rice -= rc; // gold already spent is not refunded
    c.gov = Math.min(99, c.gov + Math.floor((gc + rc) / [25, 20, 15][g.level]));
    return true;
  },
  // Reward the least loyal officer below 70.
  reward(g, c, r) {
    const id = rewardTarget(g, c);
    if (id == null) return false;
    const cost = 20 + r(10); if (c.gold < cost) return false;
    c.gold -= cost; g.officers[id].loyalty = Math.min(100, g.officers[id].loyalty + data().rules.ai_domestic.study_reward_base_gain[g.level] + r(5));
    return true;
  },
  // Otherwise study or practise 武艺; the 禁学 mode removes both kinds of candidates.
  study(g, c, r) {
    const mode = learningModeOf(g);
    const scholars = mode === 1 ? [] : [...c.officers].sort((a, b) => g.officers[a].int - g.officers[b].int)
      .filter((id) => g.officers[id].int >= 50 && g.officers[id].int < 80 && (mode !== 2 || g.officers[id].int <= 60) && c.gold >= 29);
    const school = data().cities[c.id].facilities.school;
    const martial = school ? [...c.officers].sort((a, b) => g.officers[a].war - g.officers[b].war)
      .filter((id) => gongfuCanLearn(g, id) && c.gold >= gongfuFee(g.officers[id].war)) : [];
    if (!scholars.length && !martial.length) return false;
    if (scholars.length) {
      const id = scholars[0];
      const cost = 20 + r(10); if (c.gold < cost) return false;
      c.gold -= cost; g.officers[id].int += data().rules.ai_domestic.study_reward_base_gain[g.level] + freshRoll(5);
      return true;
    }
    return gongfu(g, c.id, martial[0]).ok;
  },
};

// One legacy BEC7 action in the selected city. Retained for focused action-rule tests.
// C337's choice: highest-war officer (the later one on a tie) with an upgrade in the AI stock, and its item and price;
// armour always charged 240. null with no weapons shop, no candidate, or gold short of that price. Draws nothing.
export function equipPick(g, c) {
  const D = data();
  if (!D.cities[c.id].facilities.weapons) return null;
  const stock = D.cities[c.id].ai_shop;
  let best = null, item = null, slot = null;
  for (const id of c.officers) {
    const o = g.officers[id], slots = equipmentSlots(o), group = Math.floor(o.weapon / 8);
    let candidate = stock.find((e) => e < 24 && Math.floor(e / 8) === group && e > o.weapon);
    if (candidate == null) candidate = stock.find((e) => e >= 24 && e - 24 > o.armor);
    if (candidate == null || equipBlock(g, id, candidate)) continue;
    const kind = candidate < 24 ? 'weapon' : 'armor';
    const at = slots.findIndex((current) => current != null && (D.equipment[current]?.kind === 'weapon' ? 'weapon' : 'armor') === kind);
    const target = at >= 0 ? at : slots.findIndex((current) => current == null);
    if (target < 0 || isExclusiveEquipmentFor(id, slots[target])) continue;
    if (best == null || o.war >= g.officers[best].war) { best = id; item = candidate; slot = target; }
  }
  if (best == null) return null;
  const price = D.equipment[item].kind === 'weapon' ? D.equipment[item].price : 240;
  return c.gold < price ? null : { id: best, item, slot, price };
}

// C337 equipment: repeats the best legal upgrade until no candidate, short of gold, or out of budget.
export function equip(g, c, r, spend) {
  for (let bought = false; ;) {
    const p = equipPick(g, c);
    if (p == null) return bought;
    const res = exchangeEquipment(g, p.id, p.slot, p.item, { faction: c.faction, cityId: c.id });
    if (!res.ok) return bought;
    c.gold = Math.max(0, c.gold - p.price);
    bought = true;
    if (!spend(5)) return true;
  }
}

// ---------- AI diplomacy (6.5 第七批: 10:BBB2 / B98B / B619) ----------
const maxBy = (arr, f) => arr.reduce((best, x) => (best == null || f(x) >= f(best) ? x : best), null);
// Who brings the news to the faction an AI 离间 or 引拔 struck (the E6 window's portrait, $3D): that faction's sharpest mind,
// its ruler left out, the later city and slot on a tie, as 10:$BD40 scans every city of the struck faction (10:BB12 after the
// lured man has left, 10:BD07 for 离间) from $3E=0 with >=. null when the ruler stands alone ($3D stays FF): no portrait.
export function informant(g, f) {
  const ruler = g.factions[f]?.ruler; let best = null, top = 0;
  for (const c of g.cities) if (c.faction === f) for (const id of c.officers) if (id !== ruler && intelligence(g.officers[id]) >= top) { top = intelligence(g.officers[id]); best = id; }
  return best;
}
async function incite(g, f, r, io) {
  const actor = maxBy(citiesOf(g, f).flatMap((c) => c.officers), (id) => intelligence(g.officers[id]));
  const city = maxBy(g.cities.filter((c) => c.faction !== f && c.faction !== NONE && !g.factions[c.faction].ai && c.officers.length >= 6), (c) => c.officers.length);
  if (actor == null || !city) return;
  const cands = city.officers.filter((id) => g.officers[id].loyalty >= 50 && g.officers[id].loyalty <= 89 && !isRuler(g, id) && !isFictional(id, g));
  if (!cands.length) return;
  const id = cands.length === 1 ? cands[0] : cands[r(Math.min(16, cands.length))];
  const th = Math.max(0, intelligence(g.officers[actor]) - intelligence(g.officers[id])) + [16, 32, 48][g.level];
  if (r(100) >= th) return;
  const loss = Math.floor(intelligence(g.officers[actor]) / 20) + r(7) + 1;
  g.officers[id].loyalty = Math.max(0, g.officers[id].loyalty - loss);
  await io.event({ type: 'aiIncite', faction: f, actor, id, loss, reporter: informant(g, city.faction) });
}
async function recruit(g, f, r, io) {
  const dest = citiesOf(g, f).filter((c) => c.officers.length < cityOfficerLimit(c.id)).sort((a, b) => a.officers.length - b.officers.length)[0];
  if (!dest) return;
  let target = null;
  for (const c of g.cities) if (c.faction !== f && c.faction !== NONE) for (const id of c.officers) if (!isRuler(g, id) && !isFictional(id, g) && (target == null || g.officers[id].loyalty < g.officers[target].loyalty)) target = id;
  if (target == null || g.officers[target].loyalty >= 70) return;
  const t = g.officers[target], lb = t.loyalty <= 30 ? 0 : t.loyalty <= 50 ? 1 : 2;
  const own = Math.max(...citiesOf(g, f).flatMap((c) => c.officers).map((id) => g.officers[id].level - 1)), diff = own - (t.level - 1);
  const th = ([[40, 15, 0], [50, 20, 0], [60, 30, 10]][g.level][lb] + Math.floor(effectiveVirtue(t) / 20) + (diff >= 0 ? diff : 2 * diff)) & 255;
  if (r(100) >= th) return;
  const from = officerCity(g, target), lostF = from.faction;
  from.officers = from.officers.filter((x) => x !== target); if (!from.officers.length) { from.faction = NONE; from.delegated = false; }
  dest.officers.push(target); t.loyalty = aiRecruitLoyalty(g, recruitLoyalty(effectiveVirtue(g.officers[g.factions[f].ruler]), t.loyalty), f);
  await io.event({ type: 'aiLure', faction: f, id: target, from: lostF, city: dest.id, reporter: informant(g, lostF) });
}
async function ally(g, f, r, io) {
  const fac = g.factions[f], live = g.factions.filter((x) => x.ruler != null).length;
  if (live < 3 || fac.alliance.some((t) => t > 0)) return;
  const mine = citiesOf(g, f), adj = new Set();
  if (!mine.some((c) => c.officers.some((id) => id !== fac.ruler))) return; // B619 needs a non-ruler envoy
  for (const c of mine) for (const n of roads(c.id)) { const o = g.cities[n].faction; if (o !== f && o !== NONE) adj.add(o); }
  if (adj.size < 2) return;
  const target = maxBy([...adj], (o) => citiesOf(g, o).length);
  const tc = citiesOf(g, target).length;
  if (tc <= mine.length + 2) return;
  const gold = r(100) < 50, amount = (3 * tc + 7) * (gold ? 4 : 6), kind = gold ? 'gold' : 'rice';
  const home = officerCity(g, fac.ruler);
  if (!home || home[kind] < amount) return;
  const accepted = g.factions[target].ai ? true : await io.allianceOffer(f, kind, amount & 255);
  if (!accepted) return;
  const paid = amount & 255; // only the low byte is transferred (原版缺陷)
  home[kind] -= paid; const dst = officerCity(g, g.factions[target].ruler); if (dst) dst[kind] += paid;
  fac.alliance[target] = 10; g.factions[target].alliance[f] = 10;
  await io.event({ type: 'aiAlliance', faction: f, target });
}