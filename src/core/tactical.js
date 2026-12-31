// 白兵 tactical battle on the original 16×10 grids (6.4, S01–S21). Ported: per-terrain grid maps and
// army passability (山军 class 2, 水军 class 3/4, arrows over 4/5), four formations plus the two castle
// tables, squad split and type cut-points, F factor, troop/HP ladder B, cavalry and general damage
// reduction, archers 60% melee / 70% ranged (range 2..4, 强弩 2..6, all four rays: the left-ray quirk is fixed), the round
// cadence (infantry→archers→cavalry→generals, attacker slots then defender, cavalry/generals twice),
// axis-greedy stepping with one alternate axis, four commands (前进/后退/待机/包围), six tactics with
// their costs and effects, AI command schedule and tactic priorities, capture and AI withdrawal.
// The engine is stepped by the UI (one event per call) or run to the end for AI-only battles.
import { data, addExp, isRuler, isFictional, spared, SPARED_HP, intelligence, warStat, maxHp, weaponGroup, equipmentOfKind, equipmentSlots, officerTroops, officerBattleRoster, addSpecialInventory, markSpecialEquipmentSearchableAfterLoss, setSpecialEquipmentOwner, transferSpecialEquipmentOnDeath, uniqueEquipmentOwned, QINGTENG_STAFF_ID } from './game.js';
import { BATTLE_ROSTER_UNITS } from './pack.js';
import { Duel } from './skirmish.js';

export const GW = 16, GH = 10, KINDS = ['inf', 'arc', 'cav', 'gen'];
const FORMATION_KIND_ORDER = { cav: 0, arc: 1, inf: 2 };
export const COMMANDS = { advance: '前进', retreat: '后退', wait: '待机', surround: '包围' };
export const TACTICS = [
  { id: 'bind', name: '咒缚', cost: 3 }, { id: 'taunt', name: '挑发', cost: 5 }, { id: 'xbow', name: '强弩', cost: 7 },
  { id: 'morale', name: '士气向上', cost: 8 }, { id: 'fire', name: '火矢', cost: 10 }, { id: 'blast', name: '爆炎', cost: 12 },
  { id: 'bladeSpin', name: '旋风斩', cost: 0, hpCost: 15, wgrp: 1 },
  { id: 'spearSweep', name: '横扫千军', cost: 0, hpCost: 13, wgrp: 2 },
  { id: 'swordStorm', name: '万剑归宗', cost: 0, hpCost: 12, wgrp: 0 },
  { id: 'guandao', name: '青龙偃月', cost: 0, hpCost: 15, wgrp: 1, exclusive: 38 },
  { id: 'zhangfeiRoar', name: '长坂坡吼', cost: 0, hpCost: 15, exclusive: 153 },
  { id: 'lvbuAoe', name: '天下无双', cost: 0, hpCost: 15, exclusive: 218 },
  { id: 'zhaoyunPierce', name: '龙胆穿云', cost: 0, hpCost: 15, exclusive: 144 },
  { id: 'zhugePulse', name: '八卦阵', cost: 0, hpCost: 20, exclusive: 109 },
];
export const hpSkillFor = (id, wgrp) => TACTICS.find((t) => t.hpCost != null && t.exclusive === id)
  ?? TACTICS.find((t) => t.hpCost != null && t.exclusive == null && t.wgrp === wgrp) ?? null;
export const FORMATIONS = ['长蛇', '雁行', '锥行', '鱼鳞'];
export const PERMANENT_MORALE = -1;
const B = (h) => (h < 15 ? 20 : h < 35 ? 40 : h < 60 ? 50 : h < 80 ? 70 : h < 90 ? 85 : h < 100 ? 95 : 100);
const C = (w) => (w < 65 ? 45 : w < 80 ? 50 : w < 87 ? 55 : w < 92 ? 60 : w < 97 ? 65 : 70);
const PASS = { 平: [0], 山: [0, 2], 水: [0, 3, 4] }, ARROW = [0, 4, 5];
const CASTLE = 5;
const DIRS = [[0, -1], [0, 1], [-1, 0], [1, 0]];
// 武器技能通用伤害: 基础武力 × 随机系数 × 体力系数 + 智力/等级小加成
function weaponSkillDmg(S, r, baseMult, randMax, intDiv, lvlDiv, genDiv = 3) {
  const W = warStat(S.o), I = intelligence(S.o), HP = S.o.hp, MHP = maxHp(S.o), LVL = S.o.level;
  const hpMult = 0.5 + 0.5 * (HP / Math.max(1, MHP));
  const base = Math.max(1, Math.floor((W * (baseMult + r(randMax))) / 10));
  const per = Math.max(1, Math.floor((base + Math.floor(I / intDiv) + Math.floor(LVL / lvlDiv)) * hpMult));
  const gen = Math.max(1, Math.floor(per / genDiv));
  const multiplier = S.damageMultiplier.all;
  return { per: Math.floor(per * multiplier), gen: Math.floor(gen * multiplier) };
}

// White-battle squads: up to ten even splits, then the level/war-band mix (S02/S03).
// A castle defender's infantry are archers; formations and the profile use this same result.
export function troopComposition(o, { castle = false, battleRoster = null } = {}) {
  const D = data(), n = o.soldiers, k = Math.ceil(n / 100);
  const specificTemplate = battleRoster?.[castle ? 'city' : 'field'];
  const template = specificTemplate ?? battleRoster?.field;
  if (Array.isArray(template)) {
    const count = Math.min(k, template.length);
    const q = count ? Math.floor(n / count) : 0, rem = count ? n % count : 0;
    return template.slice(0, count).map((archetype, i) => ({
      kind: castle && !specificTemplate && BATTLE_ROSTER_UNITS[archetype].kind === 'inf'
        ? 'arc' : BATTLE_ROSTER_UNITS[archetype].kind,
      archetype,
      soldiers: q + (i < rem ? 1 : 0),
    }));
  }
  const count = Math.min(k, 10);
  const war = warStat(o), band = war >= 80 ? '80-99' : war >= 50 ? '50-79' : '0-49';
  const comp = D.composition.find((c) => c.level === o.level && c.war === band) || { inf: 5, arc: 3, cav: 2 };
  const q = count ? Math.floor(n / count) : 0, rem = count ? n % count : 0;
  return Array.from({ length: count }, (_, i) => {
    let kind = i < comp.inf ? 'inf' : i < comp.inf + comp.arc ? 'arc' : 'cav';
    if (castle && kind === 'inf') kind = 'arc';
    return { kind, soldiers: q + (i < rem ? 1 : 0) };
  });
}

// 单挑斩杀君主宝物已改为特殊装备掉落：曹操、董卓、马腾、刘备的装备由击杀时的通用装备转移逻辑处理。
// 其他君主仍保留原版龙牙刀的单次掉落规则。
const SPECIAL_RULER_EQUIPMENT = new Set([131, 173, 182, 222]);
export function duelLoot(g, winner, dead, r, faction) {
  let eq = null;
  if (!SPECIAL_RULER_EQUIPMENT.has(dead) && isRuler(g, dead) && !g.dragonFang && r(100) < 50) { g.dragonFang = true; eq = 14; }
  if (eq == null || uniqueEquipmentOwned(g, eq) || !addSpecialInventory(g, faction, eq)) return null;
  markSpecialEquipmentSearchableAfterLoss(g, eq);
  setSpecialEquipmentOwner(g, eq, winner);
  return eq;
}

export class Tactical {
  constructor(g, aId, dId, terrain, r, { human = null, factions = {}, wallSiege = null, wallDef = null } = {}) {
    const D = data();
    this.g = g; this.r = r; this.terrain = terrain; this.human = human; this.factions = factions; this.round = 1;
    this.map = D.skirmish_maps[terrain] || D.skirmish_maps[2];
    this.units = []; this.queue = []; this.log = []; this.over = null; this.duel = null;
    this.wallArcherTarget = 'wall';
    if (wallSiege) {
      const tier = wallSiege.tier ?? 'county';
      const coefficient = { capital: 22, major: 16, county: 11 }[tier] ?? 11;
      const disaster = Math.max(0, Math.min(99, Number(wallSiege.disaster ?? 0)));
      const maxHp = Number.isFinite(wallSiege.maxHp) ? wallSiege.maxHp : disaster * coefficient;
      const hp = Number.isFinite(wallSiege.hp) ? Math.max(0, wallSiege.hp) : maxHp;
      this.wallSiege = { tier, coefficient, disaster, maxHp, hp };
      this.map = this.map.map((row) => [...row]);
      for (const row of this.map) for (let x = 0; x < row.length; x++) if (row[x] === CASTLE) row[x] = 0;
      for (let y = 0; y < GH; y++) {
        this.map[y][7] = CASTLE;
        this.map[y][8] = CASTLE;
      }
    }    this.wallDef = wallDef ?? null;
    const mk = (id, key) => {
      const o = g.officers[id], weapon = D.equipment[equipmentOfKind(o, 'weapon')], armor = D.equipment[equipmentOfKind(o, 'armor')];
      const eq = { atk: weapon?.atk || 0, def: armor?.dfn || 0, wgrp: weaponGroup(o), weight: (weapon?.weight || 0) + (armor?.weight || 0) };
      const equipped = equipmentSlots(o);
      const multiplier = (effect) => equipped.reduce((value, eqId) => value * (D.equipment[eqId]?.effects?.[effect] || 1), 1);
      const faction = factions[key] ?? g.cities[o.loc]?.faction;
      const looks = officerTroops(id, faction);
      const battleRoster = officerBattleRoster(id, faction);
      const war = warStat(o);
      return { key, id, o, faction, battleRoster, F: Math.floor((C(war) * war) / 100) + 9 - r(9), eq, hp: o.hp, start: o.soldiers, tp: Math.floor((intelligence(o) * 13) / 100),
        damageMultiplier: {
          all: multiplier('troopDamageMultiplier'),
          cavalry: multiplier('cavalryDamageMultiplier'),
          infantryLook: ['hillman', 'ashigaru'].includes(looks?.soldier) ? 1.2 : 1,
          cavalryLook: ['elephant', 'steppe'].includes(looks?.cavalry) ? 1.2 : 1,
        },
        fx: {}, permanent: { archerRange: weapon?.effects?.archerRange || 0, archerFire: !!weapon?.effects?.archerFire },
        cmd: { gen: 'advance', cav: 'advance', arc: 'advance', inf: 'advance' }, formation: 0 };
    };
    this.side = { a: mk(aId, 'a'), d: mk(dId, 'd') };
    this.side.a.foe = this.side.d; this.side.d.foe = this.side.a;
    for (const S of Object.values(this.side)) if (equipmentOfKind(S.o, 'weapon') === QINGTENG_STAFF_ID) this.applyMorale(S, true);
    this.castleDef = terrain === CASTLE && !this.wallSiege;
    if (!this.isHuman('a')) this.side.a.formation = r(4);
    if (!this.isHuman('d')) this.side.d.formation = r(4);
  }
  isHuman(s) { return this.human === s; }
  applyMorale(S, permanent = false) {
    if (S.fx.morale === PERMANENT_MORALE || S.fx.morale > 0) return false;
    S.baseF = S.F; S.F += 5 + this.r(5); S.fx.morale = permanent ? PERMANENT_MORALE : 4;
    return true;
  }
  // Squads: k=ceil(N/100), even split, infantry→archers→cavalry by level × war band (S02/S03).
  deploy() {
    const D = data();
    for (const s of ['a', 'd']) {
      const S = this.side[s], o = S.o, castle = s === 'd' && this.castleDef;
      let squads = troopComposition(o, { castle, battleRoster: S.battleRoster });
      if (this.wallSiege && s === 'd') {
        const roster = S.battleRoster;
        const specialArcher = [...(roster?.city ?? []), ...(roster?.field ?? [])]
          .find((unit) => unit !== 'archer' && BATTLE_ROSTER_UNITS[unit]?.kind === 'arc');
        squads = Array.from({ length: 4 }, () => ({
          kind: 'arc',
          soldiers: 100,
          wallGuard: true,
          ...(specialArcher ? { archetype: specialArcher } : {}),
        }));
        if (this.wallDef) {
          const comp = troopComposition(S.o, { castle: true, battleRoster: roster });
          const nonCav = comp.filter((sq) => sq.kind !== 'cav');
          const n = nonCav.length;
          if (n > 0) {
            const extraCount = Math.min(n, 4);
            const soldiersPer = Math.floor(S.o.soldiers / n) || 100;
            for (let i = 0; i < extraCount; i++) {
              squads.push({ kind: 'arc', soldiers: soldiersPer, wallGuard: true });
            }
          }
        }
      }

      const formationSlots = squads.map((_, i) => i + 1);
      if (S.battleRoster && !castle && !(this.wallSiege && s === 'd')) {
        const squadOrder = squads.map((_, i) => i)
          .sort((a, b) => FORMATION_KIND_ORDER[squads[a].kind] - FORMATION_KIND_ORDER[squads[b].kind] || a - b);
        const slots = formationSlots.map((slot) => {
          const [ax, , dx] = D.formations[S.formation][slot];
          return { slot, x: s === 'a' ? ax : dx };
        }).sort((a, b) => (s === 'a' ? b.x - a.x : a.x - b.x) || a.slot - b.slot);
        squadOrder.forEach((squad, i) => { formationSlots[squad] = slots[i].slot; });
      }
      const place = (idx, kind) => {
        if (this.wallSiege && s === 'd') {
          if (idx === 0) return [14, 5];
          const slot = idx - 1;
          const y = [3, 5, 7, 9][slot % 4];
          return [slot < 4 ? 7 : 8, y];
        }
        const f = castle ? D.formations[kind === 'arc' ? 4 : 5] : D.formations[S.formation];
        const [ax, y, dx] = f[idx]; return [s === 'a' ? ax : castle ? 15 - ax : dx, y];
      };
      const [gx, gy] = place(0, 'gen'), face = s === 'a' ? [1, 0] : [-1, 0]; // B548: the attacker faces right, the defender left
      this.units.push({ side: s, kind: 'gen', idx: 0, x: gx, y: gy, hp: S.hp, id: S.id, face });
      for (const [i, { kind, soldiers, wallGuard }] of squads.entries()) {
        const [x, y] = place(formationSlots[i], kind);
        this.units.push({ side: s, kind, idx: i + 1, x, y, hp: soldiers, face: [...face],
          ...(wallGuard ? { wallGuard: true } : {}), ...(squads[i].archetype ? { archetype: squads[i].archetype } : {}) });
      }
    }
    this.buildQueue();
  }
  get live() { return this.units.filter((u) => !u.dead && !u.out); }
  at(x, y) { return this.live.find((u) => u.x === x && u.y === y); }
  gen(s) { return this.units.find((u) => u.side === s && u.kind === 'gen'); }
  // The men a side still has: a squad that left the board keeps its men, for the end of the battle and the HUD.
  troops(s) { return this.units.filter((u) => u.side === s && u.kind !== 'gen' && !u.dead).reduce((a, u) => a + u.hp, 0); }
  // The men on the board, all the AI's odds read (D32A skips a squad that has left; devblog #99, 2026-11-03).
  fielded(s) { return this.live.filter((u) => u.side === s && u.kind !== 'gen').reduce((a, u) => a + u.hp, 0); }
  inside(x, y) { return x >= 0 && y >= 0 && x < GW && y < GH; }
  // Where a unit faces, [dx, dy] (the high nibble of the original's $05C2): set by each step it marches (A5BD → AA0F) and
  // kept; a blow or a shot turns it for the stroke alone and the original writes the old byte back (A667 / A76C). 爆炎 flies
  // this way, and the AI weighs it by this way (D87, Angurvadel@bilibili).
  faceOf(u) { return u.face ?? (u.side === 'a' ? [1, 0] : [-1, 0]); }
  // 爆炎's landing: two cells along the general's facing (B25B, 32 px). Off the board the flight ends early at B440 and
  // nothing bursts, so null.
  blastAt(s) { const gu = this.gen(s), [dx, dy] = this.faceOf(gu), x = gu.x + 2 * dx, y = gu.y + 2 * dy; return this.inside(x, y) ? [x, y] : null; }
  passable(u, x, y) {
    if (!this.inside(x, y) || this.at(x, y)) return false;
    if (this.wallSiege && this.wallSiege.hp > 0 && this.map[y][x] === CASTLE) return u.side === 'd';
    if (this.wallSiege && this.map[y][x] === 2) return true;
    return PASS[this.side[u.side].o.army].includes(this.map[y][x]);
  }
  adjacentWalls(u) {
    if (!this.wallSiege || this.wallSiege.hp <= 0) return [];
    const out = [];
    for (const [dx, dy] of DIRS) {
      const x = u.x + dx, y = u.y + dy;
      if (this.inside(x, y) && this.map[y][x] === CASTLE) out.push({ x, y });
    }
    return out;
  }
  attackWall(u, kind = u?.kind ?? 'inf') {
    if (!this.wallSiege) return { type: 'wall', damage: 0, hp: 0, maxHp: 0, broken: false };
    const tile = this.adjacentWalls(u)[0] ?? null;
    if (this.wallSiege.hp <= 0) return { type: 'wall', u, tile, damage: 0, hp: 0, maxHp: this.wallSiege.maxHp, broken: true };
    if (!tile) return { type: 'wall', u, tile, damage: 0, hp: this.wallSiege.hp, maxHp: this.wallSiege.maxHp, broken: false };
    const defense = this.wallSiege.disaster * 0.8;
    let damage = 0;
    if (defense <= 0) {
      damage = this.wallSiege.hp;
      this.wallSiege.hp = 0;
    } else {
      const factor = kind === 'arc' ? 0.6 : kind === 'cav' ? 0.7 : 1;
      const power = warStat(this.side.a.o);
      const multiplier = Math.floor(((power * factor - defense) / defense) * 40);
      damage = this.scaleDamage(this.side.a, Math.max(3, 3 + multiplier), kind, u.archetype);
      this.wallSiege.hp = Math.max(0, this.wallSiege.hp - damage);
    }
    const broken = this.wallSiege.hp <= 0;
    if (broken) {
      for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) if (this.map[y][x] === CASTLE) this.map[y][x] = 2;
      this.over = { why: 'wall-broken', side: 'd' };
      for (const v of this.live.filter((e) => e.side === 'd')) v.out = true;
    }
    return { type: 'wall', u, tile, damage, hp: this.wallSiege.hp, maxHp: this.wallSiege.maxHp, broken };
  }

  // Round cadence (S06): by type, attacker slots then defender, cavalry/generals act twice.
  buildQueue() {
    this.queue = [];
    for (const kind of KINDS) for (const s of ['a', 'd']) for (const u of this.units.filter((x) => x.side === s && x.kind === kind).sort((a, b) => a.idx - b.idx))
      for (let k = 0; k < (kind === 'cav' || kind === 'gen' ? 2 : 1); k++) this.queue.push(u);
  }
  // AI command schedule (2.8): rounds 1–4 [gen wait, cav rnd, arc rnd, inf advance], then [rnd, adv, adv, adv].
  aiCommands(s) {
    const S = this.side[s], army = S.o.army, t = this.terrain, early = this.round <= 4;
    if (S.withdraw) { for (const k of KINDS) S.cmd[k] = 'retreat'; return; }
    if (this.wallSiege && s === 'd') {
      for (const k of KINDS) S.cmd[k] = 'wait';
      S.cmd.arc = 'wait';
      return;
    }
    if (this.castleDef) {
      if (s === 'a') { S.cmd.gen = early ? 'wait' : 'advance'; S.cmd.cav = S.cmd.arc = S.cmd.inf = 'advance'; }
      else {
        for (const k of KINDS) S.cmd[k] = 'wait';
        if (this.round > 6) S.cmd.cav = 'advance';
        if (!this.live.some((u) => u.side === 'a' && u.kind !== 'gen' && u.x < 8)) S.cmd.arc = 'advance';
      }
      return;
    }
    if ((army === '山' && t === 4) || (army === '水' && t === 3)) { Object.assign(S.cmd, early ? { gen: 'wait', cav: 'advance', arc: 'advance', inf: 'advance' } : { gen: 'rnd', cav: 'advance', arc: 'advance', inf: 'advance' }); return; }
    Object.assign(S.cmd, early ? { gen: 'wait', cav: 'rnd', arc: 'rnd', inf: 'advance' } : { gen: 'rnd', cav: 'advance', arc: 'advance', inf: 'advance' });
  }

  // One event per call; null when the battle is over.
  step() {
    if (this.over) return null;
    if (this.duel) return null; // UI resolves it, then calls resolveDuel()
    // Queued events go out first: an AI 挑发 arrives as its {ask} event, which the UI answers once via
    // answerTaunt(); only if nobody consumed it does the battle block on the pending challenge.
    if (this.events?.length) return this.events.shift();
    if (this.awaitTaunt) return null;
    if (!this.queue.length) return this.endRound();
    const u = this.queue.shift();
    if (u.dead || u.out) return this.step();
    return this.act(u);
  }
  // The HP a side's general must fall under to be taken (S19, by difficulty); null when he never surrenders.
  captureGate(s) { return this.side[s].o.loyalty === 100 || isFictional(this.side[s].id, this.g) ? null : [45, 40, 30][this.g.level]; }
  endRound() {
    const ev = { type: 'round', round: this.round };
    // capture (S19): from round 4, HP below the difficulty gate, ≥2 adjacent enemies, loyalty ≠100
    if (this.round >= 4) for (const s of ['a', 'd']) {
      const gu = this.gen(s), S = this.side[s];
      if (gu.dead || gu.out) continue;
      const adj = this.adjEnemies(gu).length, capT = this.captureGate(s), capP = [55, 50, 30][this.g.level];
      if (capT != null && S.hp < capT && adj >= 2 && this.r(100) < capP) { gu.dead = true; S.fate = 'captured'; this.over = { why: 'capture', side: s }; return { type: 'capture', u: gu }; }
    }
    // AI withdrawal (D32A/D067): troops <200 and enemy > own+400, from round 4, 30/40/45%.
    for (const s of ['a', 'd']) {
      if (this.wallSiege && s === 'd') continue;
      if (this.isHuman(s) || this.side[s].withdraw || this.round < 4) continue;
      const mine = this.fielded(s), foe = this.fielded(s === 'a' ? 'd' : 'a');
      if (mine < 200 && foe > mine + 400 && this.r(100) < [30, 40, 45][this.g.level]) { this.side[s].withdraw = true; ev.withdraw = s; }
    }
    // effect counters tick down at the round end; 士气 restores F when it lapses
    for (const S of Object.values(this.side)) for (const [k, v] of Object.entries(S.fx)) {
      if (v > 0) S.fx[k] = v - 1;
      if (k === 'morale' && S.fx[k] === 0 && S.baseF != null) { S.F = S.baseF; S.baseF = null; }
    }
    this.round++;
    if (this.round > 30) { this.over = { why: 'time' }; return ev; }
    for (const s of ['a', 'd']) { if (!this.isHuman(s)) { this.aiCommands(s); this.aiTactic(s); } }
    this.buildQueue();
    return ev;
  }
  cmdOf(u) {
    let c = this.side[u.side].cmd[u.kind];
    if (c === 'rnd') c = this.r(256) & 1 ? 'advance' : 'wait';
    return c;
  }
  adjEnemies(u) { return [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => this.at(u.x + dx, u.y + dy)).filter((e) => e && e.side !== u.side); }

  act(u) {
    const S = this.side[u.side], cmd = this.cmdOf(u), foeGen = this.gen(u.side === 'a' ? 'd' : 'a');
    // general contact with the enemy general starts a duel (S19/A61D)
    // A general who broke off a duel gets his own next action to fall back before contact with him starts
    // another (otherwise the foe's next step re-enters the duel at once). Only that: a general under 退却 orders,
    // the AI's withdrawal among them, or one who is bound or boxed in once his action has passed, can be met
    // again, as in the original, where only the mover's own 退却 skips the contact (feedback R02, 2026-11-02).
    if (u.kind === 'gen') S.brokeOff = false;
    const fleeing = !!this.side[foeGen.side].brokeOff;
    if (u.kind === 'gen' && !foeGen.dead && !foeGen.out && Math.abs(u.x - foeGen.x) + Math.abs(u.y - foeGen.y) === 1 && cmd !== 'retreat' && !fleeing) return this.startDuel(u.side);
    if (u.wallGuard && this.wallSiege?.hp > 0) {
      const wallCommand = cmd === 'wait' || cmd === 'retreat' ? 'advance' : cmd;
      const target = this.pickTarget(u, wallCommand);
      if (target) return this.attack(u, target.unit, target.ranged);
      const positions = [];
      const threats = this.live.filter((enemy) => enemy.side !== u.side);
      for (let x = 7; x <= 8; x++) for (let y = 0; y < GH; y++) {
        if (this.map[y][x] !== CASTLE) continue;
        const occupant = this.at(x, y);
        if (occupant && occupant !== u) continue;
        const probe = { ...u, x, y };
        const distance = Math.min(...threats.map((enemy) => Math.abs(x - enemy.x) + Math.abs(y - enemy.y)));
        positions.push({ x, y, distance, sight: this.pickTarget(probe, wallCommand) });
      }
      const travel = (position) => Math.abs(position.x - u.x) + Math.abs(position.y - u.y);
      const sighting = positions.filter((position) => position.sight).sort((a, b) => travel(a) - travel(b))[0];
      const currentDistance = Math.min(...threats.map((enemy) => Math.abs(u.x - enemy.x) + Math.abs(u.y - enemy.y)));
      const position = sighting ?? positions.filter((candidate) => candidate.distance < currentDistance)
        .sort((a, b) => a.distance - b.distance || travel(a) - travel(b))[0];
      return position ? this.move(u, position.x, position.y, false) : { type: 'idle', u, wallGuard: true };
    }
    const wallArcherPriority = this.wallSiege && u.side === 'a' && u.kind === 'arc' && this.wallArcherTarget === 'archers';
    if (this.wallSiege && u.side === 'a' && cmd !== 'retreat' && cmd !== 'wait' && !wallArcherPriority && this.adjacentWalls(u).length) return this.attackWall(u, u.kind);
    if (cmd !== 'retreat') {
      const t = this.pickTarget(u, cmd);
      if (t) return this.attack(u, t.unit, t.ranged);
    }
    if (this.wallSiege && u.side === 'a' && cmd !== 'retreat' && cmd !== 'wait' && this.adjacentWalls(u).length) return this.attackWall(u, u.kind);
    if (cmd === 'wait') return { type: 'idle', u };
    // 咒缚 blocks the bound general's movement only (S15)
    if (u.kind === 'gen' && this.side[u.side === 'a' ? 'd' : 'a'].fx.bind > 0) return { type: 'idle', u, bound: true };
    if (this.wallDef && u.side === 'd' && u.kind === 'gen') return { type: 'idle', u, wallDef: true };
    const tx = cmd === 'retreat' ? (u.side === 'a' ? -1 : GW) : foeGen.x, ty = cmd === 'retreat' ? u.y : foeGen.y;
    return this.move(u, tx, ty, cmd === 'retreat');
  }
  pickTarget(u, cmd) {
    const S = this.side[u.side], skipGen = cmd === 'surround';
    if (u.kind === 'arc') {
      const range = Math.max(4, S.permanent.archerRange || 0, S.fx.xbow > 0 ? 6 : 0);
      // The original skips the right ray whenever the left one finds nothing (`$C463`), so the attacker's archers,
      // who face right, walk on past foes in range; all four rays are scanned here (playtest of 2026-10-30, T08).
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        let hit = null;
        for (let d = 1; d <= range; d++) {
          const x = u.x + dx * d, y = u.y + dy * d;
          if (!this.inside(x, y)) break;
          const e = this.at(x, y);
          if (e && e.side !== u.side) {
            if (e.wallGuard && u.side === 'a' && this.wallArcherTarget === 'wall') break;
            if ((d > 1 || (e.wallGuard && this.wallArcherTarget === 'archers')) && !(skipGen && e.kind === 'gen')) hit = e;
            break;
          }
          if (!ARROW.includes(this.map[y][x])) break;
        }
        if (hit) return { unit: hit, ranged: true };
      }
    }
    const axes = this.r(2) ? [[1, 0], [0, 1]] : [[0, 1], [1, 0]], sg = this.r(2) ? 1 : -1;
    for (const [dx, dy] of [[axes[0][0] * sg, axes[0][1] * sg], [-axes[0][0] * sg, -axes[0][1] * sg], [axes[1][0] * sg, axes[1][1] * sg], [-axes[1][0] * sg, -axes[1][1] * sg]]) {
      const e = this.at(u.x + dx, u.y + dy);
      if (e && e.side !== u.side && !(skipGen && e.kind === 'gen') && !(u.kind === 'gen' && e.kind === 'gen')) return { unit: e, ranged: false };
    }
    return null;
  }
  attack(u, t, ranged) {
    const S = this.side[u.side], T = this.side[t.side];
    let F = S.F; const fire = u.kind === 'arc' && ranged && (S.permanent.archerFire || S.fx.fire > 0); // 火矢 (S12): the view burns these arrows
    if (u.kind === 'arc') { F = Math.floor(((ranged ? 70 : 60) * F) / 100); if (fire) F = Math.min(100, F + this.r(10)); }
    const H = u.kind === 'gen' ? S.hp : u.hp;
    let D = Math.floor(((F + (u.kind === 'gen' ? S.eq.atk : 0)) * B(H)) / 100);
    if (t.kind === 'cav') D = Math.floor(D / 2) + Math.floor(D / 4);
    if (t.kind === 'gen') D = Math.max(0, Math.floor(D / 2) - T.eq.def);
    D = this.scaleDamage(S, D, u.kind, u.archetype);
    D = Math.floor(D * (BATTLE_ROSTER_UNITS[t.archetype]?.damageTaken ?? 1));
    const before = t.kind === 'gen' ? T.hp : t.hp, dealt = Math.min(before, D);
    if (t.kind === 'gen') { T.hp -= dealt; t.hp = T.hp; } else t.hp -= dealt;
    addExp(this.g, S.id, Math.floor((t.hp <= 0 && !ranged ? D : dealt) / 2));
    const ev = { type: 'attack', u, t, dmg: dealt, ranged, fire, kill: false };
    if ((t.kind === 'gen' ? T.hp : t.hp) <= 0) {
      t.dead = true; ev.kill = true;
      if (t.kind === 'gen') { const how = this.fell(t.side); if (how !== 'dead') { ev.kill = false; ev.spared = how; } }
    }
    return ev;
  }
  scaleDamage(S, damage, kind = 'gen', archetype = null) {
    let multiplier = S.damageMultiplier.all;
    if (kind === 'cav') multiplier *= S.damageMultiplier.cavalry * S.damageMultiplier.cavalryLook;
    else if (kind === 'inf') multiplier *= S.damageMultiplier.infantryLook;
    multiplier *= BATTLE_ROSTER_UNITS[archetype]?.attack ?? 1;
    return Math.floor(damage * multiplier);
  }
  // Axis-greedy step with one alternate try (S07).
  move(u, tx, ty, retreat) {
    const dx = tx - u.x, dy = ty - u.y, rs = () => (this.r(2) ? 1 : -1);
    let horizFirst;
    if (u.kind === 'cav' && Math.abs(dx) >= 2) horizFirst = true;
    else if (u.kind === 'arc' && Math.abs(dy) >= 2) horizFirst = false;
    else horizFirst = Math.abs(dx) === Math.abs(dy) ? !!this.r(2) : Math.abs(dx) > Math.abs(dy);
    const h = [Math.sign(dx) || rs(), 0], v = [0, Math.sign(dy) || rs()];
    for (const [sx, sy] of horizFirst ? [h, v] : [v, h]) {
      if (!sx && !sy) continue;
      const nx = u.x + sx, ny = u.y + sy;
      if (retreat && (nx < 0 || nx >= GW)) {
        if (this.wallSiege && u.side === 'd') return { type: 'idle', u, wallGuard: true };
        u.out = true; const ev = { type: 'exit', u, from: [u.x, u.y] };
        if (u.kind === 'gen') { this.side[u.side].fate = 'retreat'; this.over = { why: 'retreat', side: u.side }; ev.pursuit = this.pursue(u.side); }
        return ev;
      }
      const canMove = u.wallGuard && this.wallSiege?.hp > 0
        ? this.map[ny]?.[nx] === CASTLE && !this.at(nx, ny)
        : this.passable(u, nx, ny);
      if (canMove) { const from = [u.x, u.y]; u.x = nx; u.y = ny; u.face = [sx, sy]; return { type: 'move', u, from, to: [nx, ny] }; }
    }
    return { type: 'idle', u };
  }

  // ---------- Tactics (S14–S18; AI order 2.8) ----------
  // The original lets no tactic through while one of the side's own runs (AAF0), and aiTactic keeps to that by asking
  // without an id. The player's 爆炎, an instant blow with no duration, may be thrown over a running effect (devblog #131).
  canTactic(s, id) {
    const S = this.side[s];
    const T = TACTICS.find((t) => t.id === id);
    if (!T) return false;
    // 武器专属检查
    if (T.wgrp != null && S.eq.wgrp !== T.wgrp) return false;
    // 专属武将检查（青龙偃月 = 关羽 id 38）
    if (T.exclusive != null && S.id !== T.exclusive) return false;
    if (T.hpCost != null && (!this.g.hpSkillsEnabled || hpSkillFor(S.id, S.eq.wgrp)?.id !== id
      || S.usedHpSkill || S.o.hp < T.hpCost)) return false;
    return (id === 'blast' || !Object.values(S.fx).some((v) => v > 0))
      && !(id === 'morale' && S.fx.morale === PERMANENT_MORALE) && !S.usedThisRound;
  }
  tactic(s, id) {
    const S = this.side[s], F = S.foe, T = TACTICS.find((t) => t.id === id), r = this.r;
    if (!T || !this.canTactic(s, id)) return { type: 'tactic', side: s, id, ok: false, msg: '无法使用' };
    if (T.hpCost != null) { S.usedHpSkill = true; S.hp = Math.max(0, S.hp - T.hpCost); S.o.hp = S.hp; const gu = this.gen(s); if (gu) gu.hp = S.hp; }
    else S.tp -= T.cost;
    const ev = { type: 'tactic', side: s, id, name: T.name, ok: true };
    switch (id) {
      case 'bind': ev.ok = !!(r(256) & 1); if (ev.ok) S.fx.bind = 4; break;
      case 'xbow': S.fx.xbow = 3; break;
      case 'fire': S.fx.fire = 3; break;
      case 'morale': this.applyMorale(S); break;
      case 'taunt': {
        if (s === 'a' && this.castleDef) { ev.ok = false; break; }
        const p = 32 + 2 * Math.max(0, S.o.level - F.o.level) - Math.floor(intelligence(F.o) / 10);
        ev.ok = r(100) < p;
        if (ev.ok) { ev.duel = true; return Object.assign(ev, this.startDuel(s)); }
        break;
      }
      case 'blast': {
        // off the board (ev.center null) the points are spent and nothing bursts, as in the original; the player's console
        // warns of it first (tacticalhud.js)
        const at = this.blastAt(s), gu = this.gen(s), [fx, fy] = this.faceOf(gu);
        ev.center = at; ev.toward = [fx, fy]; ev.hits = [];
        const [cx, cy] = at ?? [NaN, NaN];
        for (const e of at ? this.live.filter((e) => e.side !== s && Math.abs(e.x - cx) <= 1 && Math.abs(e.y - cy) <= 1) : []) {
          const d = Math.max(0, intelligence(S.o) - r(10) - 2) + 1, baseDamage = e.kind === 'gen' ? Math.floor(d / 2) : e.kind === 'cav' ? 2 * Math.floor(d / 3) : d;
          const dmg = this.scaleDamage(S, baseDamage);
          if (e.kind === 'gen') { F.hp = Math.max(0, F.hp - dmg); e.hp = F.hp; if (!F.hp) this.fell(e.side); }
          else { e.hp = Math.max(0, e.hp - dmg); if (!e.hp) e.dead = true; }
          addExp(this.g, S.id, Math.floor(dmg / 2)); ev.hits.push({ u: e, dmg });
        }
        break;
      }
      // --- 武器专属技能 ---
      case 'bladeSpin':
      case 'spearSweep':
      case 'swordStorm': {
        const gu = this.gen(s), [fx] = this.faceOf(gu);
        const dir = fx !== 0 ? fx : (s === 'a' ? 1 : -1);
        ev.dir = dir; ev.hits = [];
        const dmg = weaponSkillDmg(S, r, 2, 3, 25, 4, 4);
        let hits = [];
        if (id === 'bladeSpin') {
          const endX = Math.max(0, Math.min(GW - 1, gu.x + dir * 3));
          hits = this.live.filter((e) => e.side !== s && e.x >= Math.min(gu.x, endX) && e.x <= Math.max(gu.x, endX) && Math.abs(e.y - gu.y) <= 1);
        } else if (id === 'spearSweep') {
          const nearX = gu.x + dir;
          const farX = Math.max(0, Math.min(GW - 1, gu.x + dir * 3));
          hits = this.live.filter((e) => e.side !== s && e.x >= Math.min(nearX, farX) && e.x <= Math.max(nearX, farX));
        } else {
          const crossX = Math.max(0, Math.min(GW - 1, gu.x + dir * 2));
          const hEndX = Math.max(0, Math.min(GW - 1, gu.x + dir * 3));
          const hStartX = Math.max(0, Math.min(GW - 1, gu.x + dir));
          hits = this.live.filter((e) => e.side !== s && (
            (e.x >= Math.min(hStartX, hEndX) && e.x <= Math.max(hStartX, hEndX) && Math.abs(e.y - gu.y) <= 1)
            || (e.x === crossX && Math.abs(e.y - gu.y) <= 3)
          ));
        }
        for (const e of hits) {
          const h = e.kind === 'gen' ? dmg.gen : dmg.per;
          if (e.kind === 'gen') { F.hp = Math.max(0, F.hp - h); e.hp = F.hp; if (!F.hp) this.fell(e.side); }
          else { e.hp = Math.max(0, e.hp - h); if (!e.hp) e.dead = true; }
          addExp(this.g, S.id, Math.floor(h / 2)); ev.hits.push({ u: e, dmg: h });
        }
        break;
      }
      case 'guandao':
      case 'zhangfeiRoar': {
        const gu = this.gen(s), [fx] = this.faceOf(gu);
        const dir = fx !== 0 ? fx : (s === 'a' ? 1 : -1);
        ev.dir = dir; ev.hits = [];
        const nearX = gu.x + dir, farX = Math.max(0, Math.min(GW - 1, gu.x + dir * 5));
        const dmg = weaponSkillDmg(S, r, id === 'guandao' ? 2.0 : 1.9, 3, 30, 4, 4);
        for (const e of this.live.filter((e) => e.side !== s && e.x >= Math.min(nearX, farX) && e.x <= Math.max(nearX, farX) && Math.abs(e.y - gu.y) <= 1)) {
          const h = e.kind === 'gen' ? dmg.gen : dmg.per;
          if (e.kind === 'gen') { F.hp = Math.max(0, F.hp - h); e.hp = F.hp; if (!F.hp) this.fell(e.side); }
          else { e.hp = Math.max(0, e.hp - h); if (!e.hp) e.dead = true; }
          addExp(this.g, S.id, Math.floor(h / 2)); ev.hits.push({ u: e, dmg: h });
        }
        break;
      }
      case 'lvbuAoe': {
        const gu = this.gen(s), [fx] = this.faceOf(gu);
        const dir = fx !== 0 ? fx : (s === 'a' ? 1 : -1);
        ev.dir = dir; ev.hits = [];
        const dmg = weaponSkillDmg(S, r, 2.0, 3, 30, 4, 3);
        for (const e of this.live.filter((e) => e.side !== s && Math.abs(e.x - gu.x) <= 2 && Math.abs(e.y - gu.y) <= 2)) {
          const h = e.kind === 'gen' ? dmg.gen : dmg.per;
          if (e.kind === 'gen') { F.hp = Math.max(0, F.hp - h); e.hp = F.hp; if (!F.hp) this.fell(e.side); }
          else { e.hp = Math.max(0, e.hp - h); if (!e.hp) e.dead = true; }
          addExp(this.g, S.id, Math.floor(h / 2)); ev.hits.push({ u: e, dmg: h });
        }
        break;
      }
      case 'zhaoyunPierce': {
        const gu = this.gen(s), [fx] = this.faceOf(gu);
        const dir = fx !== 0 ? fx : (s === 'a' ? 1 : -1);
        ev.dir = dir; ev.hits = [];
        const nearX = gu.x + dir;
        const farX = Math.max(0, Math.min(GW - 1, gu.x + dir * 5));
        const dmg = weaponSkillDmg(S, r, 2.2, 3, 30, 4, 3);
        for (const e of this.live.filter((e) => e.side !== s && e.x >= Math.min(nearX, farX) && e.x <= Math.max(nearX, farX))) {
          const h = e.kind === 'gen' ? dmg.gen : dmg.per;
          if (e.kind === 'gen') { F.hp = Math.max(0, F.hp - h); e.hp = F.hp; if (!F.hp) this.fell(e.side); }
          else { e.hp = Math.max(0, e.hp - h); if (!e.hp) e.dead = true; }
          addExp(this.g, S.id, Math.floor(h / 2)); ev.hits.push({ u: e, dmg: h });
        }
        break;
      }
      case 'zhugePulse': {
        const gu = this.gen(s), [fx] = this.faceOf(gu);
        const dir = fx !== 0 ? fx : (s === 'a' ? 1 : -1);
        ev.dir = dir; ev.hits = [];
        const dmg = weaponSkillDmg(S, r, 1.0, 3, 30, 4, 4);
        for (const e of this.live.filter((e) => e.side !== s && Math.abs(e.x - gu.x) <= 2 && Math.abs(e.y - gu.y) <= 2 && !(Math.abs(e.x - gu.x) === 2 && Math.abs(e.y - gu.y) === 2))) {
          const h = e.kind === 'gen' ? dmg.gen : dmg.per;
          if (e.kind === 'gen') { F.hp = Math.max(0, F.hp - h); e.hp = F.hp; if (!F.hp) this.fell(e.side); }
          else { e.hp = Math.max(0, e.hp - h); if (!e.hp) e.dead = true; }
          addExp(this.g, S.id, Math.floor(h / 2)); ev.hits.push({ u: e, dmg: h });
        }
        break;
      }
    }
    return ev;
  }
  // What works on side s this round, for the views' badges: the foe's 咒缚 on its general (the counter is kept on the caster,
  // act() reads it from there), its own 强弩 / 火矢 on its archers and 士气向上 on every unit. n: rounds left, this one included.
  // An AI cast is settled at the round's end and told later, by its queued event (aiTactic → this.events): until that event has
  // gone out its effect is not listed, so no badge gives a 咒缚's roll away before its banner.
  untold(s, id) { return !!this.events?.some((e) => e.type === 'tactic' && e.side === s && e.id === id); }
  effects(s) {
    const S = this.side[s], F = S.foe, out = [];
    if (F.fx.bind > 0 && !this.untold(F.key, 'bind')) out.push({ id: 'bind', n: F.fx.bind, on: 'gen', bad: true });
    for (const [id, on] of [['xbow', 'arc'], ['fire', 'arc'], ['morale', 'all']]) {
      const permanent = id === 'xbow' ? S.permanent.archerRange > 4
        : id === 'fire' ? S.permanent.archerFire : S.fx.morale === PERMANENT_MORALE;
      if (permanent) out.push({ id, on, permanent: true });
      else if (S.fx[id] > 0 && !this.untold(s, id)) out.push({ id, n: S.fx[id], on });
    }
    return out;
  }
  aiTactic(s) {
    const S = this.side[s], F = S.foe, r = this.r, gu = this.gen(s);
    if (!this.canTactic(s) || gu.dead || gu.out) return;
    const foeUnits = this.live.filter((e) => e.side !== s);
    const tryT = (id, p) => {
      const T = TACTICS.find((t) => t.id === id); if (S.tp < T.cost) return false;
      if (r(100) >= p) return false;
      // an AI 挑发 against the player waits for the player's answer (D77F)
      if (id === 'taunt' && this.isHuman(s === 'a' ? 'd' : 'a')) {
        S.tp -= T.cost; const q = 32 + 2 * Math.max(0, S.o.level - F.o.level) - Math.floor(intelligence(F.o) / 10);
        const ok = !(s === 'a' && this.castleDef) && r(100) < q;
        (this.events ||= []).push({ type: 'tactic', side: s, id, name: T.name, ok, ask: ok });
        if (ok) this.awaitTaunt = s;
        return true;
      }
      (this.events ||= []).push(this.tactic(s, id)); return true;
    };
    // 爆炎: the foes in the nine cells one to three ahead of the general, three wide (the original's tables at D4AA, by his
    // facing). The original's tables for up and down are swapped: facing up it counts the nine cells below him, and the
    // bomb still flies up (B25B). Kept as found (tools/replay_skirmish_blast_facing_probes.py).
    const [fx, fy] = this.faceOf(gu), [cx, cy] = fy ? [fx, -fy] : [fx, fy];
    const n = foeUnits.filter((e) => {
      const ahead = cx ? (e.x - gu.x) * cx : (e.y - gu.y) * cy, side = cx ? e.y - gu.y : e.x - gu.x;
      return ahead >= 1 && ahead <= 3 && Math.abs(side) <= 1;
    }).length;
    if (n >= 2 && tryT('blast', n === 2 ? 40 : n === 3 ? 70 : 100)) return;
    const archers = this.live.filter((u) => u.side === s && u.kind === 'arc');
    let shots = 0; for (const a of archers) for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0]]) for (let d = 2; d <= 4; d++) if (foeUnits.some((e) => e.x === a.x + dx * d && e.y === a.y + dy * d)) shots++;
    if (shots >= 2 && tryT('fire', shots === 2 ? 40 : shots === 3 ? 70 : 100)) return;
    if (tryT('morale', 20)) return;
    if (archers.length && tryT('xbow', [0, 0, 48, 80, 128][Math.min(archers.length, 4)])) return;
    if (S.eq.atk >= F.eq.atk && S.hp >= F.hp && tryT('taunt', 40)) return;
    if (this.fielded(s === 'a' ? 'd' : 'a') < 200 && this.fielded(s) > this.fielded(s === 'a' ? 'd' : 'a') + 400) tryT('bind', 50);
  }

  // ---------- Duel bridge (CA3F/CD69/CDCF) ----------
  startDuel(starter) {
    const duel = new Duel(this.side, this.r, this.g, this.human);
    this.duel = duel; this.duels = (this.duels || 0) + 1;
    return { type: 'duel', duel, starter };
  }
  // After the UI (or autoDuel) finished: apply the outcome.
  resolveDuel() {
    const d = this.duel; if (!d) return null;
    this.duel = null;
    const res = d.result || {};
    for (const s of ['a', 'd']) this.gen(s).hp = this.side[s].hp;
    if (res.dead != null) {
      const id = res.dead, how = this.fell(this.side.a.id === id ? 'a' : 'd');
      if (how === 'captured') { res.dead = null; res.captured = id; }
      else {
        const winnerSide = this.side.a.id === res.winner ? 'a' : 'd', faction = this.factions[winnerSide];
        const items = transferSpecialEquipmentOnDeath(this.g, id, faction, res.winner);
        const eq = duelLoot(this.g, res.winner, id, this.r, faction);
        if (eq != null) items.push(eq);
        if (items.length) res.loot = { id: res.winner, eq: items[0], items: [...new Set(items)] };
      }
    } else if (res.defected != null) { // 说得 结果 4: he leaves the 白兵 to change side on the war map (Field.applySkirmish)
      const s = this.side.a.id === res.defected ? 'a' : 'd'; this.gen(s).dead = true; this.side[s].fate = 'defected'; this.over = { why: 'defect', side: s };
    } else if (res.surrendered != null) { const s = this.side.a.id === res.surrendered ? 'a' : 'd'; this.gen(s).dead = true; this.side[s].fate = 'captured'; this.over = { why: 'capture', side: s }; }
    else if (res.endSkirmish) this.over = { why: 'parley' };
    // A retreat and 说得's 结果 2 both leave result code 1 on the general who goes: his order turns to 退却, and he gets his
    // own next action to fall back before contact with him starts another duel (else the next step re-enters it at once).
    else if ((res.retreated ?? res.withdrew) != null) { const id = res.retreated ?? res.withdrew, s = this.side.a.id === id ? 'a' : 'd'; this.side[s].cmd.gen = 'retreat'; this.side[s].brokeOff = true; }
    return { type: 'duelEnd', res };
  }
  autoDuel() { const d = this.duel; for (let t; (t = d.next()); ) d.act(t, d.aiCommand(t)); return this.resolveDuel(); }

  // Our general at 0 HP: slain, or under 武将不战死 taken (a ruler too), and the 白兵 ends.
  fell(s) {
    const S = this.side[s], gu = this.gen(s), how = spared(this.g, S.id) || 'dead';
    gu.dead = true;
    S.fate = how; S.spared = how !== 'dead';
    this.over = { why: how === 'dead' ? 'dead' : 'capture', side: s };
    return how;
  }
  // 追击 (bank14 $A407–$A4F6): once a general has left over his edge, U(100) < 32 lets him get away untouched;
  // otherwise he takes 5+U(10), HP clamped at 0, and at 0 his 退却 becomes a death (武将不战死 as fell() rules).
  // No distance, troop, equipment or side test: both sides, AI or player, run the same draw, once per exit.
  // docs/原版白兵撤退追击逻辑与修复交接_2026-11-07.md.
  pursue(s) {
    const S = this.side[s], gu = this.gen(s);
    if (this.r(100) < 32) return (S.pursuit = { hit: false, dmg: 0 });
    const rolled = 5 + this.r(10), dmg = Math.min(S.hp, rolled);
    S.hp -= dmg; gu.hp = S.hp;
    const p = (S.pursuit = { hit: true, dmg, rolled, from: S.hp + dmg });
    if (S.hp <= 0) p.fell = this.fell(s);
    return p;
  }
  answerTaunt(accept) {
    const s = this.awaitTaunt; if (!s) return null; // already answered
    this.awaitTaunt = null;
    return accept ? this.startDuel(s) : { type: 'refuse', side: s };
  }
  // One standing order for every troop type at once (the console's 全军待机 / 全军包围 / 全军撤退).
  commandAll(s, c) { if (!(c in COMMANDS)) throw new Error(`unknown command ${c}`); for (const k of KINDS) this.side[s].cmd[k] = c; }
  // Withdraw everything (player 撤退).
  withdrawAll(s) {
    if (this.wallSiege && s === 'd') return false;
    if (this.wallSiege && s === 'a') {
      this.over = { why: 'retreat', side: 'a' };
      for (const u of this.live.filter((v) => v.side === 'a')) u.out = true;
      return true;
    }
    this.commandAll(s, 'retreat');
    return true;
  }

  result() {
    const out = (s) => {
      const S = this.side[s];
      const soldiers = this.wallSiege && s === 'd'
        ? S.start
        : this.units.filter((u) => u.side === s && u.kind !== 'gen' && !u.dead).reduce((a, u) => a + u.hp, 0);
      return { soldiers, hp: S.spared ? Math.max(S.hp, SPARED_HP) : S.hp, fate: S.fate === 'retreat' ? null : S.fate || null };
    };
    const res = { a: out('a'), d: out('d'), rounds: this.round, why: this.over?.why, duels: this.duels || 0 };
    if (this.wallSiege) res.wall = { hp: this.wallSiege.hp, maxHp: this.wallSiege.maxHp, disaster: this.wallSiege.disaster, coefficient: this.wallSiege.coefficient };
    res.lossA = this.side.a.start - res.a.soldiers; res.lossD = this.side.d.start - res.d.soldiers;
    return res;
  }
  // Run to the end with AI on both sides (AI-only wars and tests).
  runAuto(max = 2000) {
    if (!this.units.length) this.deploy();
    for (const s of ['a', 'd']) { this.aiCommands(s); }
    for (let i = 0; i < max && !this.over; i++) {
      if (this.awaitTaunt) this.answerTaunt(true);
      const ev = this.step();
      if (this.duel) this.autoDuel();
      else if (!ev && !this.over) break;
    }
    if (!this.over) this.over = { why: 'time' };
    return this.result();
  }
}