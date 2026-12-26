// Strategic rules core: game state, the monthly faction rotation and every player command.
// Formulas follow 霸王的大陆_HD-2D重制参考.md (chapters 5.2–5.9, 6.6, 6.9). The original draws from a
// fixed 256-byte permutation with per-system cursors; here one seeded generator stands in for all
// of them, so outcomes follow the same ranges and rejection rules but not the original sequence.

import { roll100 } from './origrng.js';
import { FIRST_MOD_FACTION, withBaseMap, mergePack, readPack } from './pack.js';
import { ensureEquipmentCatalog } from './equipment-catalog.js';
import { aiIncome } from './warliketiers.js';
export const NONE = 7; // city owner value for "no faction"; with a pack's factions (8 on, core/pack.js) its slot is a placeholder
export const DEAD = 3, SERVING = 2, UNAPPEARED = 1, RONIN = 0;
export const SABOTAGE_GOLD_COST = 1500, SABOTAGE_RICE_COST = 1000;
export const SABOTAGE_GOLD_TRIGGER = 9500, SABOTAGE_RICE_TRIGGER = 9500;
export const DEFENSE_GOLD_COST = 3000, DEFENSE_RICE_COST = 2000, DEFENSE_MONTHS = 6;
// Only 乌丸山、河湟、仇池、山越墟、滇池、单于庭 receive the foreign-faction rules.
export const FOREIGN_FACTIONS = new Set([9, 10, 11, 12, 13, 14]);
export const SKIP_BANNER_FACTIONS = new Set([9, 10, 11, 12, 13, 14]);
export const SECRET_BOOK_ID = 32, SECRET_BOOK_CITY = 30, SECRET_BOOK_OWNER = 247;
export const FIRE_GOD_BOOK_ID = 33, FIRE_GOD_BOOK_CITY = 34, FIRE_GOD_BOOK_OWNER = 93;
export const GOLDEN_PLUM_ID = 34, GOLDEN_PLUM_CITY = 36, GOLDEN_PLUM_OWNER = 2;
export const NUCLEAR_MANUAL_ID = 35, NUCLEAR_MANUAL_CITY = 35, NUCLEAR_MANUAL_OWNER = 0;
export const DEMON_DANCE_ID = 36, DEMON_DANCE_CITY = 31, DEMON_DANCE_OWNER = 295;
export const TAIPING_TOME_ID = 61, QINGTENG_STAFF_ID = 62;
export const SPECIAL_WEAPON_IDS = Object.freeze([15, 22, 23]);
const NAMED_FACTION_COLORS = Object.freeze({
  '曹操': '#1d4ed8',
  '刘备': '#15803d',
  '孙坚': '#b91c1c',
  '孙策': '#b91c1c',
  '孙权': '#b91c1c',
  '马腾': '#b45309',
  '刘焉': '#6d28d9',
  '董卓': '#27272a',
  '刘表': '#c2410c',
  '袁绍': '#a16207',
  '袁术': '#be185d',
  '刘虞': '#1e40af',
  '韩遂': '#5b21b6',
  '公孙瓒': '#ea580c',
  '孔融': '#52525b',
  '陶谦': '#166534',
  '韩馥': '#92400e',
  '桥瑁': '#a21caf',
  '孔伷': '#0e7490',
  '王匡': '#4d7c0f',
  '张角': '#a16207',
});
const NAMED_FACTION_LANDS = Object.freeze({
  '曹操': '#2563eb', '刘备': '#22c55e', '孙坚': '#dc2626',
  '孙策': '#dc2626', '孙权': '#dc2626',
  '马腾': '#d97706', '刘焉': '#7c3aed', '董卓': '#2a2a2a',
  '刘表': '#ea580c', '袁绍': '#eab308', '袁术': '#ec4899',
  '刘虞': '#3b82f6', '韩遂': '#6b21a8', '公孙瓒': '#f97316',
  '孔融': '#9ca3af', '陶谦': '#15803d', '韩馥': '#92400e',
  '桥瑁': '#64748b', '孔伷': '#c2410c', '王匡': '#84cc16',
  '张角': '#ca8a04',
});

export const FACTION_COLORS = ['#2a2a2a','#2563eb','#16a34a','#dc2626','#d97706','#7c3aed','#ea580c','#facc15','#ec4899','#3b82f6','#6b21a8','#f97316','#9ca3af','#15803d','#78350f','#64748b','#c2410c','#84cc16','#ca8a04'];
// A faction's banner colour: name-match (三国志6 accurate) > pack's own color > id-indexed fallback.
export const factionColor = (f) => {
  const name = D?.factions[f]?.name;
  if (name && NAMED_FACTION_COLORS[name]) return NAMED_FACTION_COLORS[name];
  return D?.factions[f]?.colors?.flag ?? FACTION_COLORS[f];
};
// A faction's territory tint on the map board.
export const factionLand = (f) => {
  const name = D?.factions[f]?.name;
  if (name && NAMED_FACTION_LANDS[name]) return NAMED_FACTION_LANDS[name];
  return D?.factions[f]?.colors?.land ?? null;
};
// A pack faction's 白兵 troop looks ({ soldier: 'ashigaru', … }, core/pack.js TROOP_LOOKS), or null: the original kinds' looks.
export const factionTroops = (f) => D?.factions[f]?.troops ?? null;
export const factionBattleRoster = (f) => D?.factions[f]?.battleRoster ?? null;
// Special battle rosters belong to officers who debuted in their origin city, regardless of their current faction.
export const officerBattleRoster = (id, f) => {
  const origin = D?.cities?.[D?.officers?.[id]?.city]?.name;
  const nativeRoster = origin && D.factions.find((faction) => faction.battleRoster?.originCity === origin)?.battleRoster;
  if (nativeRoster) return nativeRoster;
  const roster = factionBattleRoster(f);
  return roster?.originCity ? null : roster;
};
// The troop looks of the squads an officer leads into a 白兵: his own (officers.json troops), kind by kind over those of the
// faction he fights for, or null: the original kinds' looks. Not bound to a house: a pack can dress an original officer's men.
// A pack officer's 白兵 troop looks ({ soldier: 'ashigaru', … }, core/pack.js TROOP_LOOKS), independent of their current faction.
export const officerTroops = (id, f) => {
  const t = { ...D?.factions[f]?.troops, ...D?.officers[id]?.troops };
  return Object.keys(t).length ? t : null;
};
export function startingRulers() {
  const originals = [2, 4, 3, 6, 5, 0, 1];
  const whitelist = ['刘表', '袁术', '刘虞', '公孙瓒', '孔融', '陶谦', '韩馥', '桥瑁', '孔伷', '王匡', '张鲁', '公孙度', '张角', '夷州', '公孙氏', '吕宋', '高句丽', '狗奴', '邪马台', '筑紫', '士燮', '琉球', '暗夜精灵', '遗忘者', '暴风城'];
  const additions = ['unpack-expansion', 'three-kingdoms-test'].includes(D?.pack?.id)
    ? (D?.factions?.filter((f) => whitelist.includes(f.name) && f?.ruler != null && !FOREIGN_FACTIONS.has(f.id)
      && (D?.pack?.id !== 'three-kingdoms-test' || !['暗夜精灵', '遗忘者', '暴风城'].includes(f.name) || hiddenFactionUnlocked)) ?? []).sort((a, b) => whitelist.indexOf(a.name) - whitelist.indexOf(b.name))
    : D?.factions?.slice(FIRST_MOD_FACTION).filter((f) => f?.ruler != null && !FOREIGN_FACTIONS.has(f.id)) ?? [];
  const zhangjiao = additions.find((f) => f.name === '张角');
  const restAdditions = additions.filter((f) => f.name !== '张角');
  if (zhangjiao) {
    const sjIndex = originals.indexOf(3);
    return [...originals.slice(0, sjIndex + 1), zhangjiao.id, ...originals.slice(sjIndex + 1), ...restAdditions.map((f) => f.id)];
  }
  return [...originals, ...additions.map((f) => f.id)];
}
const DISASTER_NEVER = -1000000;
const BASE_CITY_COUNT = 30;
const BASE_FACTION_COUNT = 7;
const BASE_OFFICER_COUNT = 237;
const LEGACY_UNPACK_CITY_COUNT = 37;
const LEGACY_UNPACK_FACTION_COUNT = 14;
const LEGACY_UNPACK_OFFICER_COUNT = 287;
const LEGACY_UNPACK_SAVE_LAYOUTS = new Set([21, 22, 23]);
const LEGACY_UNPACK_VERSION = '1.0.0';
const UNPACK_CITY_COUNTS = new Map([
  [LEGACY_UNPACK_VERSION, LEGACY_UNPACK_CITY_COUNT],
  ['1.1.0', LEGACY_UNPACK_CITY_COUNT + 4],
  ['1.2.0', LEGACY_UNPACK_CITY_COUNT + 5],
  ['1.4.0', 43],
  ['1.5.0', 44],
]);
const UNPACK_OFFICER_COUNTS = new Map([
  [LEGACY_UNPACK_VERSION, LEGACY_UNPACK_OFFICER_COUNT],
  ['1.1.0', LEGACY_UNPACK_OFFICER_COUNT],
  ['1.2.0', LEGACY_UNPACK_OFFICER_COUNT],
  ['1.3.0', 301],
  ['1.4.0', 345],
  ['1.5.0', 355],
]);
const UNPACK_FACTION_COUNTS = new Map([
  [LEGACY_UNPACK_VERSION, 15],
  ['1.1.0', 15],
  ['1.2.0', 15],
  ['1.3.0', 15],
  ['1.4.0', 20],
  ['1.5.0', 21],
]);
const blankDisasterHistory = (count) => ({
  ...Object.fromEntries(['last', 'flood', 'snow'].map((key) => [key, Array(count).fill(DISASTER_NEVER)])),
  lastKind: Array(count).fill(null),
});
const cityState = (c) => ({
  id: c.id, faction: c.faction, gold: c.gold, rice: c.rice, pop: c.pop, land: c.land, industry: c.industry,
  disaster: c.disaster, gov: c.gov, reserve: c.reserve, treasure: c.treasure, officers: [...c.officers], riot: 0, delegated: false,
});
const campaignMonth = (g) => g.year * 12 + g.month;
function applyHiddenFactionState(g) {
  if (D?.pack?.id !== 'three-kingdoms-test') return;
  if (!Array.isArray(g.factions) || !Array.isArray(g.cities) || !Array.isArray(g.officers)) return;
  const hiddenNames = ['暗夜精灵', '遗忘者', '暴风城'];
  const factions = D.factions.filter((f) => hiddenNames.includes(f.name));
  if (!factions.length) return;
  const ids = new Set(factions.map((f) => f.id)), enabled = g.hiddenFactionUnlocked === true;
  g.hiddenFactionUnlocked = enabled;
  if (enabled) {
    for (const faction of factions) if (g.factions[faction.id]) g.factions[faction.id].hiddenFactionDifficulty = true;
    return;
  }
  for (const faction of factions) {
    const state = g.factions[faction.id];
    if (state) { state.ruler = null; state.city = null; state.ai = false; delete state.alwaysWarlike; }
  }
  const hiddenCityIds = new Set(D.cities.filter((c) => ids.has(c.faction)).map((c) => c.id));
  const hiddenOfficers = new Set(D.officers.filter((o) => o && (ids.has(o.faction) || hiddenCityIds.has(o.city))).map((o) => o.id));
  for (const city of g.cities) {
    city.officers = city.officers.filter((id) => !hiddenOfficers.has(id));
    if (ids.has(city.faction)) {
      city.faction = NONE;
      Object.assign(city, { gold: 160, rice: 240, pop: 150, land: 20, industry: 35, disaster: 25, gov: 35, reserve: 100, treasure: 0 });
    }
  }
  for (const id of hiddenOfficers) {
    const officer = g.officers[id];
    if (!officer) continue;
    officer.status = UNAPPEARED;
    officer.loc = D.officers[id].city;
    setEquipmentSlots(officer, [null, null]);
  }
}
function placeAddedInitialOfficers(g, officers) {
  for (const officer of officers) {
    if (officer.appear !== 'initial' || !Number.isInteger(officer.city)) continue;
    const city = g.cities[officer.city], opening = D?.cities?.[officer.city], state = g.officers[officer.id];
    if (!city || !opening || !state) continue;
    const owner = opening.faction;
    if (owner >= FIRST_MOD_FACTION && city.faction === NONE && city.officers.length === 0) city.faction = owner;
    if (city.faction === owner && owner !== NONE) {
      if (!city.officers.includes(officer.id)) city.officers.push(officer.id);
      state.status = SERVING;
      state.loc = city.id;
    } else {
      state.status = RONIN;
      state.loc = city.id;
    }
  }
}
const armorCatalog = () => D.equipment.filter((e) => e.kind !== 'weapon');
export function equipmentSlots(o) {
  if (Array.isArray(o.gear)) return Array.from({ length: 2 }, (_, i) => Number.isInteger(o.gear[i]) && D.equipment[o.gear[i]] ? o.gear[i] : null);
  const oldArmor = armorCatalog()[o.armor]?.id;
  return [Number.isInteger(o.weapon) && D.equipment[o.weapon] ? o.weapon : null, oldArmor ?? null];
}
const wornIds = (o) => [...new Set([...equipmentSlots(o), o.weapon, o.armor].filter((id) => Number.isInteger(id) && D.equipment[id]))];
export const hasEquipment = (o, id) => Number.isInteger(id) && wornIds(o).includes(id);
export function equipmentOfKind(o, kind) {
  const itemKind = (id) => D.equipment[id]?.kind === 'weapon' ? 'weapon' : D.equipment[id] ? 'armor' : null;
  for (const id of [o.weapon, o.armor]) if (itemKind(id) === kind) return id;
  return equipmentSlots(o).find((id) => itemKind(id) === kind) ?? null;
}
export function setEquipmentSlots(o, slots) {
  const normalized = Array.from({ length: 2 }, (_, i) => Number.isInteger(slots[i]) && D.equipment[slots[i]] ? slots[i] : null);
  o.gear = normalized;
  o.weapon = normalized.find((id) => id != null && D.equipment[id].kind === 'weapon') ?? null;
  o.armor = normalized.find((id) => id != null && D.equipment[id].kind !== 'weapon') ?? null;
  return normalized;
}
const officerState = (o) => {
  const slots = equipmentSlots(o);
  const weapon = slots.find((id) => D.equipment[id]?.kind === 'weapon') ?? null;
  const secondary = slots.find((id) => D.equipment[id] && D.equipment[id].kind !== 'weapon') ?? null;
  return {
    id: o.id, hp: o.hp, war: o.war, int: o.int, loyalty: o.loyalty, virtue: o.virtue, exp: o.exp, soldiers: o.soldiers,
    gear: [...slots, ...Array(Math.max(0, 2 - slots.length)).fill(null)], weapon, armor: secondary, level: o.level, army: o.army,
    status: o.appear === 'initial' ? SERVING : o.appear === 'ronin' ? RONIN : UNAPPEARED, loc: o.city,
  };
}

let D = null, BASE = null, hiddenFactionUnlocked = false; // static data (data/game-data.json with data/base-map.json, and a pack's when one is in use); BASE without the pack
export const data = () => D;
export function setHiddenFactionUnlocked(enabled) {
  hiddenFactionUnlocked = enabled === true && D?.pack?.id === 'three-kingdoms-test';
  return hiddenFactionUnlocked;
}
export const isFemale = (id) => D?.officers?.[id]?.gender === 'female';
// Fictional officers are protected only when they belong to one of the six foreign factions.
export const isFictional = (id, g) => {
  const def = D?.officers?.[id];
  return !!def?.fictional && FOREIGN_FACTIONS.has(def.faction) && !g?.officers?.[id]?.fictionalReleased;
};
export async function loadData(url = 'data/game-data.json') {
  const [d, map] = await Promise.all([url, url.replace(/game-data\.json$/, 'base-map.json')].map(async (u) => (await fetch(u)).json()));
  BASE = structuredClone(withBaseMap(d, map)); D = ensureEquipmentCatalog(d); hiddenFactionUnlocked = false; return D;
}
export const setData = (d) => { BASE ??= structuredClone(d); D = ensureEquipmentCatalog(d); hiddenFactionUnlocked = false; return D; };
// Play on a data pack (mods/<id>/, core/pack.js): merged over the unchanged base data, so nothing of an earlier pack or of a
// session's 阿会喃 copies stays behind. Returns the problems found; on any, the data is left as it was.
export async function usePack(id, { regions, fetchJson = fetchOptional } = {}) {
  if (!BASE) throw Error('loadData first');
  const { pack, errors } = await readPack(id, fetchJson);
  if (errors.length) return errors;
  const { data: merged, errors: bad } = mergePack(BASE, pack, { regions });
  if (bad.length) return bad;
  D = merged; hiddenFactionUnlocked = false; return [];
}
// The pack the page plays on: ?pack=<id> (?pack=none for none), else the one chosen on the title screen (kept in the browser).
// { pack, errors }: errors when it would not load, the data then being the base game's.
export const PACK_CHOICE = 'haou-hd2d-pack';
function legacyIntegratedPackVersion(record) {
  const cities = record?.cities?.length;
  if (cities === LEGACY_UNPACK_CITY_COUNT) return LEGACY_UNPACK_VERSION;
  if (cities === LEGACY_UNPACK_CITY_COUNT + 4) return '1.1.0';
  if (cities === LEGACY_UNPACK_CITY_COUNT + 5) return record?.officers?.length >= 301 ? '1.3.0' : '1.2.0';
  return null;
}
function isLegacyIntegratedExpansionRecord(record) {
  return LEGACY_UNPACK_SAVE_LAYOUTS.has(record?.version) && record.pack == null
    && Array.isArray(record.cities) && legacyIntegratedPackVersion(record) != null
    && Array.isArray(record.factions) && record.factions.length === LEGACY_UNPACK_FACTION_COUNT
    && Array.isArray(record.officers) && record.officers.length >= LEGACY_UNPACK_OFFICER_COUNT;
}
function hasLegacyIntegratedExpansionSave() {
  try {
    const root = 'haou-hd2d-save';
    const keys = [root, `${root}:quick`, `${root}:quick:bak`];
    for (let slot = 1; slot <= 8; slot++) keys.push(`${root}:${slot}`, `${root}:${slot}:bak`);
    return keys.some((key) => {
      const raw = localStorage.getItem(key);
      if (!raw) return false;
      try { return isLegacyIntegratedExpansionRecord(JSON.parse(raw)); } catch { return false; }
    });
  } catch { return false; }
}
export async function loadWithPack(search = globalThis.location?.search ?? '') {
  await loadData();
  let id = new URLSearchParams(search).get('pack');
  if (id == null) {
    try { id = localStorage.getItem(PACK_CHOICE); } catch {}
    if (id == null && hasLegacyIntegratedExpansionSave()) id = 'unpack-expansion';
  }
  if (!id || id === 'none') return { pack: null, errors: [] };
  const errors = await usePack(id, { regions: await loadRegions() });
  return { pack: id, errors };
}
// The official extension regions that are open to packs (design §5.5): assets/ai/sandtable/regions/index.json, { name: { lon, lat } }.
export async function loadRegions() {
  try { return (await fetchOptional('assets/ai/sandtable/regions/index.json')) ?? {}; } catch { return {}; }
}
const fetchOptional = async (u) => { const r = await fetch(u, { cache: 'no-store' }); if (r.status === 404) return undefined; if (!r.ok) throw Error(`${u}: ${r.status}`); return r.json(); };
// The officer's battle-art key (explicit `art`, clone source, or own ID). Painted portraits use the officer ID directly.
// A pack officer's woman-general battle look (core/pack.js HEROINE_LOOKS), or null: he fights in his art officer's look.
export const lookOf = (id) => D?.officers[id]?.look ?? null;
export const artOf = (id) => D?.officers[id]?.art ?? (D?.officers[id]?.clone ? 0 : id);
// The original city whose painted battlefield a city's war uses (a pack's city borrows one whole, core/pack.js `like`).
export const fieldArtOf = (cid) => D?.cities[cid]?.like ?? cid;
// 体力上限 starts at the ROM template's hp; a record can retain a higher cap from training or editing, never a lower one.
const effectBonus = (o, key) => wornIds(o).reduce((n, id) => n + (D.equipment[id]?.effects?.[key] || 0), 0);
const effectMultiplier = (o, key) => wornIds(o).reduce((n, id) => n * (D.equipment[id]?.effects?.[key] || 1), 1);
const awardDomesticExperience = (g, id) => {
  const o = g.officers[id];
  if (o && wornIds(o).some((eq) => D.equipment[eq]?.effects?.domesticExperience)) addExp(g, id, 2);
};
const healingItems = (ids) => ids.filter((id) => D.equipment[id]?.effects?.healFullNextMonth);
export const effectiveVirtue = (o) => {
  const setCap = wornIds(o).reduce((cap, id) => Math.max(cap, D.equipment[id]?.effects?.virtueSet ?? 0), 0);
  if (setCap > 0) return setCap;
  return o.virtue + effectBonus(o, 'virtue');
};
export const maxHp = (o, id = o.id) => Math.max(Number.isFinite(o.maxHp) ? o.maxHp : 0, D.officers[id].hp)
  + (hasEquipment(o, GOLDEN_PLUM_ID) ? 10 : 0);
export const intelligence = (o) => hasEquipment(o, GOLDEN_PLUM_ID) || hasEquipment(o, NUCLEAR_MANUAL_ID)
  ? 255 : o.int + (hasEquipment(o, SECRET_BOOK_ID) || hasEquipment(o, DEMON_DANCE_ID) ? 10 : 0) + effectBonus(o, 'intelligence');
export const warStat = (o) => o.war + (hasEquipment(o, NUCLEAR_MANUAL_ID) ? 10 : 0) + effectBonus(o, 'war');
export const weaponGroup = (o) => {
  const item = D.equipment[equipmentOfKind(o, 'weapon')];
  return ({ 剑: 0, 刀: 1, 枪: 2 })[item?.cat] ?? 0;
};

// ---------- RNG ----------
export function rng(g) {
  // mulberry32 over g.seed; returns 0..n-1
  return (n) => {
    let t = (g.seed = (g.seed + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}
export function freshRoll(n) {
  // Training rolls mix the current clock with runtime entropy; their state is never stored in the save.
  let t = (Date.now() ^ Math.floor(Math.random() * 0x100000000)) >>> 0;
  t = (t + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
}

// ---------- New game ----------
export function newGame(playerFaction, level, seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0) {
  const g = { version: SAVE_VERSION, level, player: playerFaction, year: 189, month: 0, seed, turnIdx: -1, monthDone: false, current: null, books: 0, over: null, searchableAfterLoss: {}, specialItemOwners: {}, equipmentSearchPity: {}, treasureShopBought: {}, treasureShopUniqueBought: {}, sabotageState: { month: 189 * 12, sources: {}, targets: {} }, marketDisruptions: {}, cityProtections: {}, learningMode: 0,
    individualMobility: false,
    secretBookBought: false, fireGodBookBought: false, goldenPlumBought: false, nuclearManualBought: false, demonDanceBought: false,
    disasterMode: 'standard', disasterHistory: blankDisasterHistory(D.cities.length),
    hiddenFactionUnlocked: D.pack?.id === 'three-kingdoms-test' && hiddenFactionUnlocked };
  const r = rng(g);
  g.order = r(5); // 新游戏随机0–4 (5.2)
  g.cities = D.cities.map(cityState);
  g.officers = D.officers.filter((o) => !o.clone).map(officerState);
  const luBu = g.officers.find((o) => D.officers[o.id]?.name === '吕布');
  const halberd = D.equipment.find((e) => e.name === '方天画戟' && e.exclusive === '吕布');
  const redHare = D.equipment.find((e) => e.name === '赤兔');
  if (luBu && halberd && redHare) setEquipmentSlots(luBu, [halberd.id, redHare.id]);
  const caoCao = g.officers.find((o) => D.officers[o.id]?.name === '曹操');
  const mengdeBook = D.equipment.find((e) => e.name === '孟德之书');
  if (caoCao && mengdeBook) setEquipmentSlots(caoCao, [equipmentOfKind(caoCao, 'weapon'), mengdeBook.id]);
  if (D.pack?.id === 'three-kingdoms-test'
    && D.equipment[TAIPING_TOME_ID]?.name === '太平要术' && D.equipment[QINGTENG_STAFF_ID]?.name === '青藤杖') {
    const zhangJiao = g.officers.find((o) => D.officers[o.id]?.name === '张角');
    if (zhangJiao) setEquipmentSlots(zhangJiao, [QINGTENG_STAFF_ID, TAIPING_TOME_ID]);
  }
  const n = D.factions.length; // 7, or with a pack's factions their last number + 1 (NONE's slot stays empty: core/pack.js)
  g.factions = D.factions.map((f) => ({ id: f.id, ruler: f.ruler, city: f.ruler == null ? null : D.officers[f.ruler].city, ai: f.id !== playerFaction, alliance: new Array(n).fill(0), specialInventory: {} }));
  applyHiddenFactionState(g);
  if (g.hiddenFactionUnlocked) {
    for (const faction of D.factions.filter((f) => ['暗夜精灵', '遗忘者', '暴风城'].includes(f.name))) {
      const home = g.cities.find((city) => city.faction === faction.id);
      if (home) Object.assign(home, { gold: 5000, rice: 5000, pop: 500, land: 500, industry: 500, treasure: 9 });
    }
  }
  for (const o of g.officers) {
    if (healingItems(equipmentSlots(o)).length) o.healFullNextMonthDue = g.year * 12 + g.month + 1;
    for (const eq of equipmentSlots(o)) if (eq != null) setSpecialEquipmentOwner(g, eq, o.id);
  }
  g.aiCursor = new Array(n).fill(0);
  if (D.pack) g.pack = { id: D.pack.id, version: D.pack.version };
  return g;
}

// The original's ruler-select 秘技 (hold START, ↑↓←→ ×3 at 「クンシュを えらんでください」, before A):
// the player ruler's seat city starts maxed, every level. Read from the unmodified ROM in FCEUmm
// (research/player-commands-evidence.md): 金/米/人口/土地/后备兵 9999, 产业 999, 防灾/统治/宝 99.
// Officers and the faction's other cities are untouched; 土地 9999 is above the 999 development cap.
export function maxRulerCity(g) {
  const c = g.cities[g.factions[g.player].city];
  Object.assign(c, { gold: 9999, rice: 9999, pop: 9999, land: 9999, reserve: 9999, industry: 999, disaster: 99, gov: 99, treasure: 99 });
  g.cheat = true;
  return g;
}

// ---------- Queries ----------
export const officerCity = (g, id) => g.cities.find((c) => c.officers.includes(id));
export const factionOf = (g, id) => officerCity(g, id)?.faction ?? NONE;
export const citiesOf = (g, f) => g.cities.filter((c) => c.faction === f);
export const cityOfficerLimit = (cid) => D?.cities?.[cid]?.officer_limit ?? 10;
export const factionHomeCity = (f) => D?.cities?.find((c) => c.faction === f)?.id ?? null;
export const alive = (g, f) => g.factions[f].ruler != null;
export const isRuler = (g, id) => g.factions.some((f) => f.ruler === id);
export const roads = (cid) => D.cities[cid].roads;
export const name = (id) => D.officers[id].name;
export const cityName = (cid) => D.cities[cid].name;
// A house goes by its ruler of the day; a fallen one by the ruler it fell under (the scenario's name for an older
// record that has no note of him).
export const factionName = (g, f) => {
  if (f == null || f === NONE) return '无主';
  const who = g.factions[f].ruler ?? g.factions[f].fallen;
  return who != null ? name(who) : D.factions[f].name;
};
export const troopsOf = (g, c) => c.officers.reduce((a, id) => a + g.officers[id].soldiers, 0);
export const cityProtectionMonths = (g, cid) => Math.max(0, (g.cityProtections?.[cid] ?? 0) - campaignMonth(g));
export function riceRates(g, cid) {
  const rates = D.cities[cid].rice_rate ?? [0, 0], disruption = g.marketDisruptions?.[cid];
  if (!disruption || disruption.until <= campaignMonth(g)) return rates;
  return rates.map((rate) => rate > 0 ? Math.max(1, Math.floor((rate * (100 - disruption.reduction)) / 100)) : 0);
}
function sabotageLedger(g) {
  const month = campaignMonth(g);
  if (g.sabotageState?.month !== month) g.sabotageState = { month, sources: {}, targets: {} };
  return g.sabotageState;
}
const hostileCity = (g, faction, other) => other !== NONE && other !== faction && !g.factions[faction]?.alliance?.[other];
export function sabotageTargets(g, sourceId, faction = g.player) {
  const source = g.cities[sourceId];
  if (!source || source.faction !== faction) return [];
  return g.cities.filter((city) => city.id !== sourceId && hostileCity(g, faction, city.faction)
    && cityProtectionMonths(g, city.id) === 0).map((city) => city.id);
}
export function sabotageBlock(g, sourceId, faction = g.player) {
  const source = g.cities[sourceId];
  if (!source || source.faction !== faction) return '只能从己方城市发动';
  if (!source.officers.length) return '此城没有太守，无法发动';
  if (sabotageLedger(g).sources[sourceId]) return '此城本月已发动过破坏';
  if (source.gold < SABOTAGE_GOLD_COST || source.rice < SABOTAGE_RICE_COST) return `需要金 ${SABOTAGE_GOLD_COST}、米 ${SABOTAGE_RICE_COST}`;
  if (!sabotageTargets(g, sourceId, faction).length) return '没有可发动破坏的敌城';
  return null;
}
const sabotageIntelMultiplier = (value) => value < 50 ? 0.6 : value < 70 ? 0.8 : value < 90 ? 1 : 1.2;
const scaledSabotage = (value, multiplier) => Math.round(value * multiplier);
export function sabotageCity(g, sourceId, targetId, faction = g.player) {
  const block = sabotageBlock(g, sourceId, faction);
  if (block) return { ok: false, msg: block };
  if (!sabotageTargets(g, sourceId, faction).includes(targetId)) {
    return { ok: false, msg: cityProtectionMonths(g, targetId) ? '此城正受防护，无法破坏' : '不能破坏此城' };
  }
  const source = g.cities[sourceId], target = g.cities[targetId], ledger = sabotageLedger(g);
  const hits = ledger.targets[targetId] ?? 0;
  const repeatMultiplier = [1, 0.75, 0.6, 0.5][Math.min(hits, 3)];
  const intelMultiplier = sabotageIntelMultiplier(intelligence(g.officers[source.officers[0]]));
  const multiplier = intelMultiplier * repeatMultiplier;
  const popLoss = Math.min(target.pop, scaledSabotage(20, multiplier));
  const landLoss = Math.min(target.land, scaledSabotage(8, multiplier));
  const industryLoss = Math.min(target.industry, scaledSabotage(8, multiplier));
  const disasterLoss = Math.min(target.disaster, scaledSabotage(3, multiplier));
  const officers = target.officers.map((id) => g.officers[id]);
  const troopLoss = Math.min(600, Math.floor(officers.reduce((sum, officer) => sum + officer.soldiers, 0) * 0.03 * multiplier));
  const loyaltyLoss = Math.min(scaledSabotage(2, multiplier), Math.max(0, ...officers.map((officer) => officer.loyalty)));
  const oldDisruption = g.marketDisruptions[targetId];
  const activeDisruption = oldDisruption && oldDisruption.until > campaignMonth(g) ? oldDisruption : null;
  const marketLoss = D.cities[targetId].facilities.market
    ? Math.min(30 - (activeDisruption?.reduction ?? 0), scaledSabotage(10, multiplier)) : 0;
  if (!(popLoss || landLoss || industryLoss || disasterLoss || troopLoss || loyaltyLoss || marketLoss)) {
    return { ok: false, msg: '此城已无可破坏之处' };
  }

  source.gold -= SABOTAGE_GOLD_COST;
  source.rice -= SABOTAGE_RICE_COST;
  target.pop -= popLoss;
  target.land -= landLoss;
  target.industry -= industryLoss;
  target.disaster -= disasterLoss;
  let soldiersLeft = troopLoss;
  for (const officer of [...officers].sort((a, b) => b.soldiers - a.soldiers)) {
    const loss = Math.min(officer.soldiers, soldiersLeft);
    officer.soldiers -= loss;
    soldiersLeft -= loss;
    if (!soldiersLeft) break;
  }
  for (const officer of officers) officer.loyalty = Math.max(0, officer.loyalty - loyaltyLoss);
  if (marketLoss) {
    g.marketDisruptions[targetId] = {
      until: Math.max(activeDisruption?.until ?? 0, campaignMonth(g) + 3),
      reduction: (activeDisruption?.reduction ?? 0) + marketLoss,
    };
  }
  ledger.sources[sourceId] = true;
  ledger.targets[targetId] = hits + 1;
  const effects = [
    popLoss && `人口−${popLoss * 100}`,
    landLoss && `土地−${landLoss}`,
    industryLoss && `产业−${industryLoss}`,
    disasterLoss && `防灾−${disasterLoss}`,
    troopLoss && `士兵−${troopLoss}`,
    loyaltyLoss && `忠诚−${loyaltyLoss}`,
    marketLoss && `市集效率−${marketLoss}%`,
  ].filter(Boolean);
  return { ok: true, msg: `破坏${cityName(targetId)}：${effects.join('、')}（太守智力×${intelMultiplier}，当月第${hits + 1}次；花金${SABOTAGE_GOLD_COST}米${SABOTAGE_RICE_COST}）` };
}
export function defendCity(g, cityId, faction = g.player) {
  const city = g.cities[cityId];
  if (!city || city.faction !== faction) return { ok: false, msg: '只能防护己方城市' };
  if (cityProtectionMonths(g, cityId) > 0) return { ok: false, msg: '此城已处于防护期' };
  if (city.gold < DEFENSE_GOLD_COST || city.rice < DEFENSE_RICE_COST) return { ok: false, msg: `需要金 ${DEFENSE_GOLD_COST}、米 ${DEFENSE_RICE_COST}` };
  city.gold -= DEFENSE_GOLD_COST;
  city.rice -= DEFENSE_RICE_COST;
  g.cityProtections[cityId] = campaignMonth(g) + DEFENSE_MONTHS;
  return { ok: true, msg: `${cityName(cityId)}已防护${DEFENSE_MONTHS}个月，花金${DEFENSE_GOLD_COST}米${DEFENSE_RICE_COST}` };
}
// The table ends at 30 cities (13 books); a pack's realm past that keeps the last entry.
export const books = (g, f) => Math.max(0, D.rules.books[Math.min(citiesOf(g, f).length, D.rules.books.length - 1)]
  - (f === g.player && g.cities.some((c) => c.faction === f && c.delegated) ? 1 : 0));

// ---------- Income (5.2): every city, ID 29→0, regardless of owner ----------
// Empty cities too: the original's loop (bank25 $A429 / $A5EE) has no owner test, so an empty city's gold and rice grow
// every year, and the AI's vacant expansion subtracts them from what it must bring (B1FD). Skipping them made the AI
// take far fewer empty cities (docs/dev/pitfalls/rules.md, 123@devblog).
const GOV_C = (t) => (t <= 50 ? 50 : t <= 70 ? 60 : t <= 80 ? 70 : t <= 90 ? 80 : t <= 99 ? 90 : 100);
export function income(g, kind) {
  const out = [];
  for (const c of [...g.cities].reverse()) {
    const inc = cityIncome(g, c, kind);
    c[kind] += inc;
    out.push([c.id, inc]);
  }
  return out;
}
export function cityIncome(g, city, kind) {
  const [A, B] = D.rules.income_ab[g.level];
  const Dv = kind === 'gold' ? city.industry : city.land, N = kind === 'gold' ? 80 : 60;
  const q = Math.floor((city.pop * (Math.floor(Dv / A) + B)) / N);
  return aiIncome(g, city, kind, Math.floor((q * GOV_C(city.gov)) / 100));
}

// ---------- Disasters and riots (5.5) ----------
function disasterK(c, r) {
  const Dv = c.disaster;
  let k, b;
  if (Dv === 0) { k = 0; b = 0; } else if (Dv < 20) { k = 2; b = 0; } else if (Dv < 50) { k = 4; b = 1; } else if (Dv < 80) { k = 6; b = 5; } else if (Dv < 99) { k = 8; b = 7; } else { k = 10; b = 10; }
  if (Dv >= 20) c.disaster = Math.max(0, Dv - (b + r(6)));
  return k;
}
const qLoss = (v, k) => (k === 0 ? Math.floor(v / 4) : Math.floor((Math.floor(v / 4) * k) / 10));
const hLoss = (v, k) => (k === 0 ? Math.floor(v / 2) : Math.floor((Math.floor(v / 2) * k) / 10));
const loss = (fn, value, k, half) => Math.floor(fn(value, k) / (half ? 2 : 1));
const LOCUST_HIGH = [4, 3, 11, 14, 10, 12, 8, 7], LOCUST_LOW = [2, 25];
const SNOW_HIGH = [1, 2, 6, 7, 9, 31, 32, 36], SNOW_LOW = [4, 5, 8];
function applyDisaster(c, g, kind, k, half) {
  if (k === 10) return;
  const cut = (key, fn) => { c[key] = Math.max(0, c[key] - loss(fn, c[key], k, half)); };
  if (kind === 'drought') {
    cut('pop', qLoss); cut('land', qLoss);
    for (const id of c.officers) g.officers[id].soldiers = Math.max(0, g.officers[id].soldiers - loss(qLoss, g.officers[id].soldiers, k, half));
  } else if (kind === 'flood') {
    cut('pop', qLoss); cut('industry', qLoss); cut('rice', hLoss);
  } else if (kind === 'locust') {
    cut('rice', hLoss); cut('gov', qLoss);
  } else if (kind === 'snow') {
    cut('rice', hLoss);
    for (const id of c.officers) g.officers[id].soldiers = Math.max(0, g.officers[id].soldiers - loss(qLoss, g.officers[id].soldiers, k, half));
  } else {
    cut('pop', qLoss); cut('gov', hLoss);
    for (const id of c.officers) g.officers[id].soldiers = Math.max(0, g.officers[id].soldiers - loss(qLoss, g.officers[id].soldiers, k, half));
  }
}
function disasterChance(g, r, low = false) {
  if (g.disasterMode === 'inevitable') return low ? r(6) === 0 : r(6) !== 0;
  return low ? r(36) === 0 : r(6) === 0;
}
function checkedDisasterHistory(g) {
  const history = g.disasterHistory;
  if (!history || ['last', 'flood', 'snow'].some((key) => !Array.isArray(history[key]) || history[key].length !== g.cities.length)) {
    throw new Error('灾害记录状态无效');
  }
  return history;
}
function disasterCandidates(g, month, now, history) {
  return [
    ...(month === 7 || month === 8 ? [{ kind: 'drought', cities: D.rules.drought_cities }] : []),
    ...(month === 4 || month === 5 ? [{ kind: 'flood', cities: D.rules.flood_cities }] : []),
    ...(month === 9 ? [{ kind: 'locust', cities: [...LOCUST_HIGH, ...LOCUST_LOW] }] : []),
    ...(month === 11 ? [{ kind: 'snow', cities: [...SNOW_HIGH, ...SNOW_LOW, ...(D.rules.snow_cities ?? [])] }] : []),
    { kind: 'plague', cities: history.flood.flatMap((floodMonth, cid) => floodMonth === now - 2 ? [cid] : []) },
  ];
}
export function imminentDisasterCities(g) {
  const history = checkedDisasterHistory(g);
  const now = g.year * 12 + g.month + 1, month = (g.month + 1) % 12;
  const possible = new Set();
  for (const { kind, cities } of disasterCandidates(g, month, now, history)) {
    for (const cid of cities ?? []) {
      const c = g.cities[cid];
      if (!c || c.faction === NONE) continue;
      const chainPlague = kind === 'plague' && history.flood[cid] === now - 2;
      if (kind === 'plague' && history.snow[cid] === now - 1) continue;
      if (!chainPlague && now - history.last[cid] < 12) continue;
      possible.add(cid);
    }
  }
  return possible;
}
export function disasters(g) {
  const now = g.year * 12 + g.month, history = checkedDisasterHistory(g);
  const r = rng(g), hits = [], hitCities = new Set();
  for (const { kind, cities } of disasterCandidates(g, g.month, now, history)) {
    const lowCities = kind === 'locust' ? new Set(LOCUST_LOW) : kind === 'snow' ? new Set(SNOW_LOW) : null;
    for (const cid of cities ?? []) {
      const c = g.cities[cid];
      if (!c || c.faction === NONE || hitCities.has(cid)) continue;
      const chainPlague = kind === 'plague' && history.flood[cid] === now - 2;
      if (kind === 'plague' && history.snow[cid] === now - 1) continue;
      if (!chainPlague && now - history.last[cid] < 12) continue;
      const low = lowCities?.has(cid) ?? false;
      if (!disasterChance(g, r, low)) continue;
      const k = disasterK(c, r);
      applyDisaster(c, g, kind, k, kind === 'snow' && low);
      history.last[cid] = now; history.lastKind[cid] = kind;
      if (kind === 'flood') history.flood[cid] = now;
      if (kind === 'snow') history.snow[cid] = now;
      hitCities.add(cid);
      const event = hits.find((item) => item.kind === kind);
      if (event) event.list.push([cid, k]);
      else hits.push({ kind, list: [[cid, k]] });
    }
  }
  return hits;
}
export function disaster(g, kind) {
  const r = rng(g), list = kind === 'drought' ? D.rules.drought_cities : D.rules.flood_cities, hit = [];
  for (const cid of [...list, null]) {
    if (r(6) !== 0 || cid == null) continue; // 16 sequential draws, the trailing FF slot included
    const c = g.cities[cid];
    if (c.faction === NONE) continue;
    const k = disasterK(c, r);
    // 防灾 99 holds: no loss, and the event says so with k = 10 (0 is 防灾 0, the worst loss; tests/disaster.test.mjs).
    if (k === 10) { hit.push([cid, 10]); continue; }
    c.pop -= qLoss(c.pop, k);
    if (kind === 'drought') { c.land -= qLoss(c.land, k); for (const id of c.officers) g.officers[id].soldiers -= qLoss(g.officers[id].soldiers, k); }
    else { c.industry -= qLoss(c.industry, k); c.rice -= hLoss(c.rice, k); }
    hit.push([cid, k]);
  }
  return hit;
}
export function riots(g) {
  if (g.year === 189 && g.month < 4) return [];
  const r = rng(g), out = [], now = g.year * 12 + g.month, history = g.disasterHistory;
  for (const c of g.cities) {
    if (c.faction === NONE) continue;
    if (c.riot > 0) { c.riot--; continue; }
    const p = c.gov >= 50 ? 0 : c.gov >= 40 ? 5 : c.gov >= 30 ? 10 : c.gov >= 20 ? 30 : 50;
    if (!p || r(100) >= p) continue;
    c.riot = 6;
    if (history?.last && history?.lastKind) { history.last[c.id] = now; history.lastKind[c.id] = 'riot'; }
    const k = { 5: [1, 4], 10: [2, 6], 30: [3, 7], 50: [4, 8] }[p], type = 1 + r(3);
    const cut = (v, kk) => v - Math.floor(v / 16) * kk;
    if (type === 1) c.pop = cut(c.pop, k[0]);
    else if (type === 2) { c.gold = cut(c.gold, k[1]); c.rice = cut(c.rice, k[1]); }
    else { c.land = cut(c.land, k[1]); c.industry = cut(c.industry, k[1]); }
    out.push([c.id, type]);
  }
  return out;
}

// ---------- Appearance, death, succession (6.6) ----------
// A city's search table is chronological. Keep its listed order within the same year, so pack officers appended
// after the original queue join at the right debut year without reordering the existing entries.
export const searchQueue = (cid) => (D.search_table[String(cid)] || [])
  .filter((id) => Number.isInteger(id) && D.officers[id])
  .map((id, order) => ({ id, order, year: D.officers[id].year ?? Infinity }))
  .sort((a, b) => a.year - b.year || a.order - b.order)
  .map(({ id }) => id);
// A faction's automatic-appearance table remains explicitly ordered.
export const joinQueue = (f) => D.join_table[String(f)] || [];
export function queueHead(g, list) {
  const id = list.find((i) => Number.isInteger(i) && D.officers[i] && g.officers[i]?.id === i
    && g.officers[i].status === UNAPPEARED);
  return id == null ? null : { id, ready: D.officers[id].year <= g.year };
}
// How and where an officer enters play: kind 'initial' (in a city at the start), 'search' (city's 搜索 queue,
// order = place in it), 'auto' (joins the faction's ruler city by himself), 'hidden' (does not enter play) or
// 'phantom' (an 阿会喃 copy that came out of 王莆, core/ahuinan.js); prefer = faction he favours when found.
export function debutInfo(id) {
  const o = D.officers[id];
  if (o.clone) return { year: o.year, prefer: null, kind: 'phantom' };
  const prefer = Object.entries(D.rules.search_preference).find(([, ids]) => ids.includes(id))?.[0];
  const base = { year: o.year, prefer: prefer == null ? null : Number(prefer) };
  if (o.appear === 'hidden') return { ...base, kind: 'hidden' };
  if (o.appear === 'ronin') return { ...base, kind: 'ronin', city: o.city };
  for (const k of Object.keys(D.search_table)) { const i = searchQueue(Number(k)).indexOf(id); if (i >= 0) return { ...base, kind: 'search', city: Number(k), order: i + 1 }; }
  for (const [k, list] of Object.entries(D.join_table)) { const i = list.indexOf(id); if (i >= 0) return { ...base, kind: 'auto', faction: Number(k), order: i + 1 }; }
  return { ...base, kind: 'initial', city: o.city };
}
// What 搜索 in this city can turn up now: the queue head (ready or waiting for his year), how many are still
// to come, whether the city is too full to take anyone, and the ronin a search could find instead.
export function cityTalent(g, cid) {
  const list = searchQueue(cid), near = [cid, ...roads(cid)];
  return {
    list, head: queueHead(g, list), left: list.filter((i) => g.officers[i].status === UNAPPEARED).length,
    full: g.cities[cid].officers.length >= cityOfficerLimit(cid), ronin: g.officers.filter((o) => o.status === RONIN && near.includes(o.loc)).map((o) => o.id),
  };
}

export function autoJoin(g, f) {
  const head = queueHead(g, joinQueue(f));
  if (!head?.ready) return null;
  const id = head.id;
  const c = g.cities[g.factions[f].city];
  if (!c || c.faction !== f || c.officers.length >= cityOfficerLimit(c.id)) return null;
  g.officers[id].status = SERVING; c.officers.push(id);
  return { id, city: c.id };
}
function releaseAutoJoiners(g, ids) {
  if (!ids.length) return;
  const r = rng(g);
  for (const id of ids) {
    const o = g.officers[id];
    o.status = RONIN;
    o.loc = g.cities[r(g.cities.length)].id;
    if (D.officers[id].fictional) o.fictionalReleased = true;
  }
}
// A ruler taken prisoner (D49, smdqj@devblog, 2026-11-13). The original gates every capture on loyalty 100, so this
// needs a ruler whose loyalty was edited down; its own answer there is an anomaly (he stays his house's ruler while
// serving his captor, and the house's queue joins the captor's city: docs/曹操被俘后自动出仕的原版对照_2026-11-13.md).
// Here the house crowns an heir as if he had died (checkFactions, and rotate for a record saved in the stuck state),
// or falls when it has no city left; then its 自动出仕 queue follows him.
export const rulerTaken = (g, f) => {
  const id = g.factions[f].ruler, c = id == null || g.officers[id].status !== SERVING ? null : officerCity(g, id);
  return !!c && c.faction !== f;
};
// 0.3.4 and before wrote the prisoner at the head of his captor's city, over the captor's own ruler when he was
// there too: a record from then gets the ruler back in front (the first of a city's list is its 太守).
function rulerFirst(g, c) {
  const lord = g.factions[c.faction]?.ruler;
  if (c.officers.includes(lord)) c.officers = [lord, ...c.officers.filter((x) => x !== lord)];
}
// The queue of a house that fell with its ruler in another's service: on the house's place in the turn order the
// head joins the city he serves in, under autoJoin's terms (his year, one a turn, room in the city). It stops once he
// is dead or out of office; a house that fell any other way has no such ruler and its queue rests, as in the original.
export function followJoin(g, f) {
  const fac = g.factions[f], lord = fac.ruler == null ? fac.fallen : null;
  if (lord == null) return null;
  if (g.officers[lord]?.status === DEAD) {
    releaseAutoJoiners(g, joinQueue(f).filter((id) => g.officers[id]?.status === UNAPPEARED));
    return null;
  }
  if (g.officers[lord]?.status !== SERVING) return null;
  const head = queueHead(g, joinQueue(f)), c = officerCity(g, lord);
  if (c) rulerFirst(g, c);
  if (!head?.ready || !c || c.officers.length >= cityOfficerLimit(c.id)) return null;
  g.officers[head.id].status = SERVING; c.officers.push(head.id);
  return { id: head.id, city: c.id, faction: c.faction, lord };
}

const DEATH_P = [5, 10, 20, 37, 80, 160, 201];
// 武将不战死 (g.noWarDeath, an option off by default and absent from older records; playtest of 2026-10-30, T16/T17):
// a general brought to 0 HP in war is taken prisoner by the other side instead of slain, coming out with SPARED_HP.
// A ruler too since 2026-11-26 (the mode is there to gather officers): taken, he leaves the field, so he no longer
// holds his last city to day 30 as a ruler kept alive there did (Desktop 0.2.3, 2026-10-31); he serves his captor and
// his house crowns an heir or falls (rulerTaken, succession). The original has no capture of a ruler. 斩首 stays.
export const SPARED_HP = 30;
export const spared = (g, id) => (!g.noWarDeath || isFictional(id, g) ? null : 'captured');
// 心向 (search_preference: officers who favour a house when found). Under 武将不战死 it lapses once the house's ruler has
// been taken (g.preferLost, written by succession) or the house has fallen; they are then found like anyone else (免费
// 出仕 or a price), whoever searches. The original keeps a house's preference for good; this is the mode's own rule.
export const preferLost = (g, f) => !!g.noWarDeath && (g.factions[f]?.ruler == null || !!g.preferLost?.includes(f));
const prefHouse = (id) => { const f = Object.entries(D.rules.search_preference).find(([, ids]) => ids.includes(id))?.[0]; return f == null ? null : Number(f); };
// The house an officer favours in this game, or null (none, or lapsed).
export const preferOf = (g, id) => { const f = prefHouse(id); return f == null || preferLost(g, f) ? null : f; };
// 武将不老 (g.ageless, an option off by default and absent from older records): nobody dies of age; war deaths stay.
export function naturalDeaths(g, f) {
  if (g.ageless) return [];
  const r = rng(g), dead = [], ruler = g.factions[f].ruler;
  for (const c of citiesOf(g, f)) {
    for (let i = 0; i < c.officers.length; i++) { // the original advances the slot even after compaction (skip quirk kept)
      const id = c.officers[i];
      if (id === ruler || isFictional(id, g) || g.officers[id].summoned) continue;
      if (dies(id)) {
        transferSpecialEquipmentOnDeath(g, id, f, null, { preserveOtherEquipment: true });
        kill(g, id); dead.push(id);
      }
    }
  }
  if (ruler != null && !isFictional(ruler, g) && !g.officers[ruler].summoned && dies(ruler)) {
    transferSpecialEquipmentOnDeath(g, ruler, f, null, { preserveOtherEquipment: true });
    kill(g, ruler); dead.push(ruler);
  }
  return dead;
  function dies(id) {
    const d = g.year - D.officers[id].death;
    return d >= 0 && r(200) < DEATH_P[Math.min(6, d)];
  }
}
function naturalRoninDeaths(g) {
  if (g.ageless) return [];
  const r = rng(g), dead = [];
  for (const o of g.officers) {
    const def = D.officers[o.id];
    if (o.status !== RONIN || !def || isFictional(o.id, g) || o.summoned) continue;
    const age = g.year - def.death;
    if (age >= 0 && r(200) < DEATH_P[Math.min(6, age)]) {
      kill(g, o.id);
      dead.push(o.id);
    }
  }
  return dead;
}
export function reviveProtectedFictional(g, id) {
  const def = D?.officers?.[id], o = g.officers[id], f = def?.faction;
  if (!def?.fictional || !FOREIGN_FACTIONS.has(f) || o?.fictionalReleased || o?.status !== DEAD || g.factions[f]?.ruler == null) return false;
  const homeId = factionHomeCity(f);
  const home = g.cities[homeId]?.faction === f
    ? g.cities[homeId] : citiesOf(g, f).find((c) => c.id === g.factions[f].city) ?? citiesOf(g, f)[0];
  if (!home) return false;
  Object.assign(o, { status: SERVING, hp: def.hp, soldiers: 2000, loc: home.id });
  if (!home.officers.includes(id)) {
    if (isRuler(g, id)) home.officers.unshift(id);
    else home.officers.push(id);
  }
  if (isRuler(g, id)) g.factions[f].city = home.id;
  return true;
}
export function refreshFictionals(g, f) {
  const home = g.factions[f]?.city;
  if (!FOREIGN_FACTIONS.has(f) || g.factions[f]?.ruler == null || g.cities[home]?.faction !== f) return;
  for (const def of D.officers) if (def.faction === f && def.fictional) reviveProtectedFictional(g, def.id);
  for (const c of citiesOf(g, f)) for (const id of c.officers) if (isFictional(id, g)) {
    g.officers[id].hp = D.officers[id].hp;
    g.officers[id].soldiers = 2000;
  }
}
export function kill(g, id) {
  if (isFictional(id, g)) return;
  const o = g.officers[id], c = officerCity(g, id);
  releaseSpecialEquipmentOnDeath(g, id);
  o.status = DEAD; o.hp = 0;
  if (c) { c.officers = c.officers.filter((x) => x !== id); if (!c.officers.length) { c.faction = NONE; c.delegated = false; } }
}
export const summonFee = (id) => {
  const o = D?.officers?.[id];
  return o ? 3000 + 20 * (o.war + o.int) : null;
};
export function summonOfficer(g, cid, id, faction = g.player) {
  const c = g.cities[cid], o = g.officers[id], fee = summonFee(id);
  if (!c || c.faction !== faction) return { ok: false, msg: '只能在己方城市唤灵' };
  if (!o || fee == null || o.status !== DEAD) return { ok: false, msg: '此武将无法唤灵' };
  if (c.officers.length >= cityOfficerLimit(c.id)) return { ok: false, msg: `当前城市已满${cityOfficerLimit(c.id)}人` };
  if (c.gold < fee) return { ok: false, msg: `金不足，需要 ${fee} 金` };
  c.gold -= fee;
  for (const city of g.cities) city.officers = city.officers.filter((officerId) => officerId !== id);
  for (const faction of g.factions) if (faction.ruler === id) {
    const candidates = heirCandidates(g, faction.id).filter((candidate) => candidate !== id && g.officers[candidate].status !== DEAD);
    const heir = (D.succession[String(faction.id)] || []).find((candidate) => candidates.includes(candidate))
      ?? candidates.reduce((best, candidate) => best == null || effectiveVirtue(g.officers[candidate]) >= effectiveVirtue(g.officers[best]) ? candidate : best, null);
    faction.ruler = heir;
    if (heir != null) faction.city = officerCity(g, heir).id;
  }
  setEquipmentSlots(o, [null, null]);
  Object.assign(o, { status: SERVING, hp: maxHp(o, id), loyalty: 90, soldiers: 0, loc: cid, summoned: true });
  c.officers.push(id);
  return { ok: true, cost: fee, msg: `${name(id)}应召归来，已加入本势力。` };
}

export function heirCandidates(g, f) {
  return citiesOf(g, f).flatMap((c) => c.officers);
}
export function autoHeir(g, f) {
  const cands = heirCandidates(g, f);
  const pref = (D.succession[String(f)] || []).find((id) => cands.includes(id));
  if (pref != null) return pref;
  let best = null;
  for (const id of cands) if (best == null || effectiveVirtue(g.officers[id]) >= effectiveVirtue(g.officers[best])) best = id;
  return best;
}
export function crown(g, f, heir, oldRuler) {
  const r = rng(g), fac = g.factions[f], c = officerCity(g, heir), quit = [];
  fac.ruler = heir; fac.city = c.id;
  c.officers = [heir, ...c.officers.filter((x) => x !== heir)];
  if (!(D.succession[String(f)] || []).includes(heir)) {
    const dv = Math.floor(effectiveVirtue(g.officers[heir]) / 5) - Math.floor(effectiveVirtue(g.officers[oldRuler]) / 5);
    for (const id of heirCandidates(g, f)) {
      if (id === heir) continue;
      const o = g.officers[id];
      o.loyalty = Math.max(10, Math.min(99, o.loyalty + dv - 10));
      if (o.loyalty < 31 && r(100) < 20) quit.push(id);
    }
  }
  g.officers[heir].loyalty = 100;
  for (const id of quit) toRonin(g, id);
  return quit;
}
export function toRonin(g, id) {
  const c = officerCity(g, id), o = g.officers[id];
  o.status = RONIN; o.loc = c?.id ?? o.loc;
  if (c) { c.officers = c.officers.filter((x) => x !== id); if (!c.officers.length) { c.faction = NONE; c.delegated = false; } }
}
export function destroyFaction(g, f) {
  const equipment = [];
  if (f !== g.player && g.factions[g.player]) {
    for (const [eq, count] of specialInventoryItems(g, f)) {
      if (!addSpecialInventory(g, g.player, eq, count) || !removeSpecialInventory(g, f, eq, count)) {
        throw new Error(`Failed to transfer equipment #${eq} from fallen faction ${f}`);
      }
      equipment.push([eq, count]);
    }
  }
  const ruler = g.factions[f].ruler;
  const fallenRulerDied = ruler != null && g.officers[ruler]?.status === DEAD;
  const waitingJoiners = fallenRulerDied
    ? joinQueue(f).filter((id) => g.officers[id]?.status === UNAPPEARED)
    : [];
  g.factions[f].fallen = ruler; g.factions[f].ruler = null;
  const home = g.factions[f].city ?? factionHomeCity(f) ?? 0;
  for (const def of D.officers) if (FOREIGN_FACTIONS.has(f) && def.fictional && def.faction === f && g.officers[def.id] && !g.officers[def.id].fictionalReleased) {
    for (const c of g.cities) c.officers = c.officers.filter((id) => id !== def.id);
    const o = g.officers[def.id];
    Object.assign(o, { status: RONIN, hp: def.hp, loyalty: 80, soldiers: 0, loc: home, fictionalReleased: true });
    const initial = equipmentSlots(officerState(def)), slots = equipmentSlots(o);
    for (let i = 0; i < slots.length; i++) {
      const eq = initial[i];
      if (slots[i] != null || eq == null || (D.equipment[eq].unique && uniqueEquipmentOwned(g, eq))) continue;
      slots[i] = eq;
      setSpecialEquipmentOwner(g, eq, def.id);
    }
    setEquipmentSlots(o, slots);
  }
  for (const c of citiesOf(g, f)) { for (const id of [...c.officers]) toRonin(g, id); c.faction = NONE; c.delegated = false; }
  releaseAutoJoiners(g, waitingJoiners);
  return equipment;
}

// Recruit loyalty (CF3F): 8-bit subtraction wrap, then clamp 10..90.
export const recruitLoyalty = (rulerVirtue, old) => Math.min(90, Math.max(10, (70 + Math.floor(rulerVirtue / 10) - old) & 255));
export const capturedLoyalty = (old) => Math.max(10, 51 - Math.abs(50 - old));
export function capturedLoyaltyFor(g, faction, old) {
  const ruler = g.factions[faction]?.ruler, officer = ruler == null ? null : g.officers[ruler];
  const bonus = officer ? wornIds(officer).map((id) => D.equipment[id]?.effects?.capturedLoyalty).find(Number.isInteger) : null;
  return Number.isInteger(bonus) ? bonus : capturedLoyalty(old);
}

// ---------- Experience (6.1) ----------
// Level-ups not told yet, per game: officer id → his level and 武力 before the first of them. Kept off the game
// record so a save never carries them. The original compares each general's level and 武力 with what they were
// before the fight (bank13 $C716 / $DEE9, research/experience-evidence.md §5), so two levels in one 白兵 make one
// message with the whole gain.
const untold = new WeakMap();
export function addExp(g, id, raw) {
  const o = g.officers[id];
  o.exp = Math.min(49999, o.exp + Math.floor(raw * effectMultiplier(o, 'experienceMultiplier')));
  const th = D.rules.level_exp[o.level - 1];
  if (o.level < 8 && o.exp >= th) {
    const q = untold.get(g) ?? new Map(); untold.set(g, q);
    if (!q.has(id)) q.set(id, { level: o.level, war: o.war });
    o.level++;
    o.war += o.war <= 50 ? 6 : o.war <= 70 ? 5 : o.war <= 80 ? 4 : o.war <= 89 ? 2 : 0;
    return true;
  }
  return false;
}
// The level-ups since the last call, in the order they came: [{ id, from, to, warFrom, war }]. Clears them.
export function takeLevelUps(g) {
  const q = untold.get(g); if (!q?.size) return [];
  untold.delete(g);
  return [...q].map(([id, b]) => ({ id, from: b.level, to: g.officers[id].level, warFrom: b.war, war: g.officers[id].war }));
}

// ---------- Talent / unification checks (6.9) ----------
export function talentCount(g) {
  const otherRulers = new Set(g.factions.filter((f) => f.id !== g.current).map((f) => f.ruler));
  return g.officers.filter((o) => o.status !== DEAD && !otherRulers.has(o.id)).length;
}
export function unificationParts(g) {
  const ruler = g.factions[g.player].ruler;
  let n = 0, loy = 0, gov = 0;
  for (const c of g.cities) { gov += c.gov; for (const id of c.officers) if (id !== ruler) { n++; loy += g.officers[id].loyalty; } }
  return { officers: n, loyalty: n ? Math.floor(loy / n) : 0, talent: Math.floor((n * 100) / 130), gov: Math.floor(gov / g.cities.length) };
}
export function unificationScore(g) {
  const { loyalty, talent, gov } = unificationParts(g);
  return Math.floor((loyalty + talent + gov) / 3);
}
// Who congratulates the ruler: the realm's sharpest mind, the later city and slot on a tie, as the original's scan at
// bank 26 $C626 (research/endings-two-player-evidence.md §2), which does not leave out the ruler.
export function evaluator(g) {
  let best = g.factions[g.player].ruler, top = -1;
  for (const c of g.cities) for (const id of c.officers) if (intelligence(g.officers[id]) >= top) { top = intelligence(g.officers[id]); best = id; }
  return best;
}

// ---------- Turn loop (5.8) ----------
// io: { event(e), chooseHeir(f, cands, why), aiTurn(f), playerTurn(f), afterPlayerTurn(f) } — all async. Runs until the game ends.
export async function run(g, io) {
  let deferHiddenOpeningTurns = g.turnIdx === -1 && g.hiddenFactionUnlocked === true;
  while (!g.over) {
    // Unification is judged before the turn can rotate: a war won with the last command book must not
    // roll into next month's deaths and successions first (the original checks at the command entry).
    if (citiesOf(g, g.player).length === g.cities.length) { g.over = { type: 'unify', score: unificationScore(g) }; await io.event({ type: 'unify', score: g.over.score }); return; }
    if (g.current == null || g.books <= 0 || g.endTurn) {
      g.endTurn = false;
      await rotate(g, io, deferHiddenOpeningTurns);
      deferHiddenOpeningTurns = false;
      continue;
    }
    await io.playerTurn(g.current);
    if (!g.over) await io.afterPlayerTurn?.(g.current);
  }
}

// After any war or event that can kill rulers or empty a faction: succession, then fall.
export async function checkFactions(g, io) {
  for (const fac of g.factions) {
    const f = fac.id, home = factionHomeCity(f);
    if (fac.ruler != null && FOREIGN_FACTIONS.has(f) && (fac.foreignDefeatPending || (home != null && g.cities[home]?.faction !== f))) {
      delete fac.foreignDefeatPending;
      const equipment = destroyFaction(g, f);
      await io.event({ type: 'fall', faction: f, equipment });
      if (f === g.player) { g.over = { type: 'gameover' }; await io.event({ type: 'gameover' }); }
      continue;
    }
    if (fac.ruler == null) continue;
    const ruler = fac.ruler;
    const taken = rulerTaken(g, f);
    if (taken || g.officers[ruler].status === DEAD || g.officers[ruler].status === RONIN) {
      if (g.officers[ruler].status === RONIN) g.officers[ruler].status = DEAD; // a ruler with nowhere to go is lost
      if (!(await succession(g, io, f, ruler, taken))) continue;
    }
    if (!citiesOf(g, f).length) {
      const equipment = destroyFaction(g, f);
      await io.event({ type: 'fall', faction: f, equipment });
      if (f === g.player) { g.over = { type: 'gameover' }; await io.event({ type: 'gameover' }); }
    }
  }
}

function applyMonthlyEquipmentEffects(g) {
  const now = g.year * 12 + g.month;
  for (const o of g.officers) {
    if (!healingItems(wornIds(o)).length) {
      delete o.healFullNextMonthDue;
      delete o.healFullNextMonthUsed;
      continue;
    }
    if (o.status === DEAD || o.healFullNextMonthUsed) continue;
    o.healFullNextMonthDue ??= now; // Older records with the book already equipped heal at their next month boundary.
    if (o.healFullNextMonthDue > now) continue;
    o.hp = maxHp(o);
    o.healFullNextMonthUsed = true;
    delete o.healFullNextMonthDue;
  }
}

function rulerEquipmentRecruitments(g) {
  const joined = [], r = rng(g);
  for (const faction of g.factions) {
    const rulerId = faction.ruler, ruler = g.officers[rulerId], rulerCity = rulerId == null ? null : officerCity(g, rulerId);
    if (!ruler || ruler.status !== SERVING || rulerCity?.faction !== faction.id) continue;
    const chance = wornIds(ruler).reduce((n, id) => Math.max(n, D.equipment[id]?.effects?.monthlyRecruitChance ?? 0), 0);
    if (!chance) continue;

    const candidates = new Map();
    const add = (id, city) => {
      const def = D.officers[id], officer = g.officers[id];
      if (!city || city.faction !== faction.id || city.officers.length >= cityOfficerLimit(city.id) || !def || !officer
        || (officer.status !== RONIN && officer.status !== UNAPPEARED) || def.year > g.year || isFictional(id, g)) return;
      if (!candidates.has(id)) candidates.set(id, city);
    };
    for (const city of citiesOf(g, faction.id)) {
      if (city.officers.length >= cityOfficerLimit(city.id)) continue;
      for (const officer of g.officers) if (officer.status === RONIN && officer.loc === city.id) add(officer.id, city);
      for (const id of searchQueue(city.id)) add(id, city);
    }
    const seat = g.cities[faction.city];
    if (seat?.faction === faction.id && seat.officers.length < cityOfficerLimit(seat.id)) {
      for (const id of joinQueue(faction.id)) add(id, seat);
    }

    for (const [id, city] of candidates) {
      const officer = g.officers[id];
      if (city.officers.length >= cityOfficerLimit(city.id) || r(100) >= chance
        || (officer.status !== RONIN && officer.status !== UNAPPEARED)) continue;
      officer.status = SERVING;
      officer.loc = city.id;
      city.officers.push(id);
      joined.push({ faction: faction.id, id, city: city.id });
    }
  }
  return joined;
}

async function rotate(g, io, deferHiddenOpeningTurns = false) {
  for (;;) {
    g.turnIdx++;
    if (g.turnIdx >= D.rules.turn_orders[g.order].length) { // 7 houses, or with a pack's after them (core/pack.js)
      g.turnIdx = 0; g.monthDone = false; g.month++;
      if (g.month >= 12) { g.month = 0; g.year++; }
      const now = g.year * 12 + g.month;
      if (g.scouted) {
        for (const [cid, month] of Object.entries(g.scouted)) {
          if (month < now - 3) delete g.scouted[cid];
        }
      }
      for (const f of g.factions) f.alliance = f.alliance.map((t) => Math.max(0, t - 1));
      applyMonthlyEquipmentEffects(g);
      for (const joined of rulerEquipmentRecruitments(g)) await io.event({ type: 'join', ...joined });
      const roninDeaths = naturalRoninDeaths(g);
      if (roninDeaths.length) await io.event({ type: 'death', faction: NONE, list: roninDeaths });
    }
    const f = D.rules.turn_orders[g.order][g.turnIdx];
    if (!alive(g, f)) {
      const followed = followJoin(g, f);
      if (followed) await io.event({ type: 'join', ...followed });
      continue;
    }
    // Keep authored hidden-faction rosters intact until the player can inspect the opening state.
    if (deferHiddenOpeningTurns && f !== g.player && g.factions[f]?.hiddenFactionDifficulty) continue;
    // A record saved while its ruler sat in his captor's city (0.3.4 and before) is put right here.
    if (rulerTaken(g, f) && !(await succession(g, io, f, g.factions[f].ruler, true))) { if (g.over) return; continue; }
    g.current = f;
    refreshFictionals(g, f);
    if (talentCount(g) < 30) { g.over = { type: 'talent' }; await io.event({ type: 'talent' }); return; }
    g.books = books(g, f);
    if (!g.monthDone) {
      g.monthDone = true;
      if (g.month === 3) await io.event({ type: 'income', kind: 'gold', list: income(g, 'gold') });
      else if (g.month === 9) await io.event({ type: 'income', kind: 'rice', list: income(g, 'rice') });
      else { const list = riots(g); if (list.length) await io.event({ type: 'riot', list }); }
      const events = disasters(g), byKind = new Map(events.map((event) => [event.kind, event]));
      const scheduled = new Set(events.map((event) => event.kind));
      if (g.month === 7 || g.month === 8) scheduled.add('drought');
      if (g.month === 4 || g.month === 5) scheduled.add('flood');
      for (const kind of ['drought', 'flood', 'locust', 'snow', 'plague']) {
        if (scheduled.has(kind)) await io.event({ type: 'disaster', kind, list: byKind.get(kind)?.list ?? [] });
      }
    }
    const joined = autoJoin(g, f);
    if (joined) await io.event({ type: 'join', faction: f, ...joined });
    const oldRuler = g.factions[f].ruler;
    const dead = naturalDeaths(g, f);
    if (dead.length) await io.event({ type: 'death', faction: f, list: dead });
    if (g.officers[oldRuler].status === DEAD && !(await succession(g, io, f, oldRuler))) continue;
    if (g.factions[f].ai) { await io.aiTurn(f); if (g.over) return; g.books = 0; continue; }
    return; // player's turn begins
  }
}

// captured: the old ruler is not dead but another house's prisoner (rulerTaken); the notices say so.
export async function succession(g, io, f, oldRuler, captured = false) {
  if (captured) { rulerFirst(g, officerCity(g, oldRuler)); if (!(g.preferLost ||= []).includes(f)) g.preferLost.push(f); } // 心向 lapses (preferLost)
  const cands = heirCandidates(g, f);
  if (!cands.length) {
    destroyFaction(g, f);
    await io.event({ type: 'fall', faction: f });
    if (f === g.player) { g.over = { type: 'gameover' }; await io.event({ type: 'gameover' }); }
    return false;
  }
  const heir = g.factions[f].ai ? autoHeir(g, f) : await io.chooseHeir(f, cands, captured ? 'captured' : 'dead');
  const quit = crown(g, f, heir, oldRuler);
  await io.event({ type: 'heir', faction: f, heir, old: oldRuler, quit, ...(captured ? { captured: true } : {}) });
  return true;
}

// ---------- Player commands (5.3, 5.7, 5.9) ----------
// Each returns { ok, msg, ... }; the caller spends one command book on success unless noBook.
const bandI = (i) => (i <= 50 ? 0 : i <= 80 ? 1 : 2);
export function devCost(g, executor) { const r = rng(g); return [10, 12, 14, 16, 18, 20, 22, 24, 26][bandI(intelligence(g.officers[executor])) * 2 + r(5)]; }
// What one 开发 / 防灾 by this officer can cost, [least, most]: the tables above without their roll (for a run of several, whose later
// costs are not rolled until each is carried out).
export const devCostRange = (g, executor) => { const b = bandI(intelligence(g.officers[executor])) * 4; return [10 + b, 18 + b]; };
export const disasterCostRange = (g, executor) => { const b = [10, 13, 16][bandI(intelligence(g.officers[executor]))]; return [b, b + 3]; };
export const developmentCap = (field) => field === 'pop' ? 9999 : 999;
export function cityDomesticMultiplier(g, cid) {
  const sum = g.cities[cid].officers.reduce((total, id) => total + intelligence(g.officers[id]) + effectiveVirtue(g.officers[id]), 0);
  return Math.min(1.5, 1 + sum / 1000);
}
export function develop(g, cid, executor, field, cost) {
  const c = g.cities[cid], o = g.officers[executor], r = rng(g);
  const cap = developmentCap(field);
  if (c[field] >= cap) return { ok: false, msg: '已经达到上限' };
  if (c.gold < cost) return { ok: false, msg: '金不足' };
  c.gold -= cost;
  const q = Math.floor((cost * intelligence(o)) / 100);
  const d = Math.max(1, Math.floor((q * (r(8) + 10)) / 10));
  const base = field === 'pop' ? Math.max(1, Math.floor(d / 2)) : d;
  const want = Math.max(1, Math.floor(Math.floor(base * cityDomesticMultiplier(g, cid)) * effectMultiplier(o, 'domesticMultiplier')));
  const before = c[field]; c[field] = Math.min(cap, before + want);
  const a = c[field] - before;
  c.gov = Math.min(100, c.gov + 1 + (a >= 31 ? 1 : 0));
  awardDomesticExperience(g, executor);
  return { ok: true, gain: a, msg: `${{ land: '土地', industry: '产业', pop: '人口' }[field]} +${field === 'pop' ? a * 100 : a}` };
}
export function disasterCost(g, executor) { const r = rng(g); return [10, 13, 16][bandI(intelligence(g.officers[executor]))] + r(4); }
export function prevent(g, cid, executor, cost) {
  const c = g.cities[cid], o = g.officers[executor], r = rng(g);
  if (c.disaster >= 99) return { ok: false, msg: '防灾已满' };
  if (c.gold < cost) return { ok: false, msg: '金不足' };
  c.gold -= cost;
  const q = Math.floor((cost * intelligence(o)) / 100), d = Math.max(1, Math.floor((q * (6 + r(5))) / 10));
  const before = c.disaster;
  const gain = Math.min(99 - before, Math.max(1, Math.floor(Math.floor(d * cityDomesticMultiplier(g, cid)) * effectMultiplier(o, 'domesticMultiplier'))));
  c.disaster = before + gain;
  awardDomesticExperience(g, executor);
  return { ok: true, gain, msg: `防灾 +${gain}` };
}
export function reward(g, cid, target, gold, treasure = false) {
  const c = g.cities[cid], o = g.officers[target], r = rng(g);
  if (o.loyalty >= 90) return { ok: false, msg: '忠诚已高，无需赏赐' };
  const V = effectiveVirtue(g.officers[g.factions[c.faction].ruler]);
  let inc;
  if (treasure) { if (c.treasure < 1) return { ok: false, msg: '没有宝物' }; c.treasure--; inc = Math.floor(((Math.floor(V / 10) + 3) * (10 + r(7))) / 10); }
  else { if (gold < 10 || c.gold < gold) return { ok: false, msg: '金不足' }; c.gold -= gold; inc = Math.floor(((Math.floor(V / 10) + Math.floor(gold / 20)) * (7 + r(4))) / 10); }
  const before = o.loyalty; o.loyalty = Math.min(99, before + inc);
  return { ok: true, gain: o.loyalty - before, msg: `${name(target)} 忠诚 +${o.loyalty - before}` };
}
export function charity(g, cid, gold, rice) {
  const c = g.cities[cid], officer = g.officers[c.officers[0]], r = rng(g);
  if (c.gov >= 100) return { ok: false, msg: '统治度已满' };
  if ((!gold && !rice) || c.gold < gold || c.rice < rice) return { ok: false, msg: '金米不足' };
  c.gold -= gold; c.rice -= rice;
  const Vg = effectiveVirtue(officer);
  const q = Math.floor(((gold + rice) * Vg) / 2000), d = Math.floor((q * (10 + r(7))) / 10);
  const before = c.gov, gain = Math.min(100 - before, Math.floor(Math.floor(d * cityDomesticMultiplier(g, cid)) * effectMultiplier(officer, 'domesticMultiplier')));
  c.gov = before + gain;
  awardDomesticExperience(g, c.officers[0]);
  return { ok: true, gain, msg: `统治度 +${gain}` };
}
// Old records used separate booleans; resolve them when loading without rewriting their saved shape.
export const learningModeOf = (g) => [0, 1, 2].includes(g.learningMode) ? g.learningMode : g.noStudy === true ? 1 : g.limitControl === true ? 2 : 0;
export const NO_LEARNING = '学习开关设为「禁学」';
export const NO_STUDY = NO_LEARNING;
export const STUDY_LIMIT = '限控开启：智力超过60不能学习';
export const GONGFU_LIMIT = '限控开启：武力60以上不能学习';
// 书馆's fee and the least it raises 智力 (+0–4 on top), by the 智力 before (`0x386AD`: 80, then 30 / 60).
export const studyFee = (int) => (int <= 30 ? [30, 5] : int <= 60 ? [20, 8] : [10, 6]);
export function study(g, cid, id) {
  const c = g.cities[cid], o = g.officers[id];
  const mode = learningModeOf(g);
  if (mode === 1) return { ok: false, msg: NO_LEARNING };
  if (!D.cities[cid].facilities.school) return { ok: false, msg: '此城没有书馆' };
  const studyInt = hasEquipment(o, SECRET_BOOK_ID) || hasEquipment(o, DEMON_DANCE_ID) ? o.int : intelligence(o);
  if (mode === 2 && studyInt > 60) return { ok: false, msg: STUDY_LIMIT };
  if (studyInt >= 80) return { ok: false, msg: '智力80以上无法再学' };
  const [cost, base] = studyFee(studyInt);
  if (c.gold < cost) return { ok: false, msg: '金不足' };
  c.gold -= cost; const inc = base + freshRoll(5); o.int += inc;
  awardDomesticExperience(g, id);
  return { ok: true, gain: inc, cost, msg: `${name(id)} 智力 +${inc}（花费${cost}金）` };
}
export const gongfuFee = (war) => (war < 31 ? 60 : war <= 60 ? 40 : war < 80 ? 20 : null);
export const gongfuCanLearn = (g, id) => {
  const mode = learningModeOf(g), war = g.officers[id].war;
  return mode !== 1 && war < 80 && (mode !== 2 || war < 60);
};
export function gongfu(g, cid, id) {
  const c = g.cities[cid], o = g.officers[id], before = o.war;
  const mode = learningModeOf(g);
  if (!D.cities[cid].facilities.school) return { ok: false, msg: '此城没有武馆' };
  if (mode === 1) return { ok: false, msg: NO_LEARNING };
  if (mode === 2 && before >= 60) return { ok: false, msg: GONGFU_LIMIT };
  if (before >= 80) return { ok: false, msg: '武力80以上无法再学' };
  const [low, high] = before < 31 ? [5, 9] : before <= 60 ? [8, 12] : [6, 10];
  const cost = gongfuFee(before);
  if (c.gold < cost) return { ok: false, msg: '金不足' };
  const gain = Math.min(89 - before, low + freshRoll(high - low + 1));
  const baseHp = D.officers[id].hp, max = Math.max(Number.isFinite(o.maxHp) ? o.maxHp : 0, baseHp);
  const hpLimit = mode === 2 ? 60 : 99, hpRoom = Math.max(0, hpLimit - max);
  const hpGain = o.hp >= 90 ? 0 : Math.min(99 - o.hp, low + freshRoll(high - low + 1), Math.ceil(gain / 2), hpRoom,
    mode === 2 ? Math.max(0, hpLimit - o.hp) : 99);
  c.gold -= cost;
  o.war += gain;
  if (hpGain) {
    o.hp += hpGain;
    o.maxHp = Math.min(99, Math.max(o.hp, max + hpGain));
  }
  awardDomesticExperience(g, id);
  return { ok: true, gain, hpGain, cost, msg: `${name(id)} 武力 +${gain}、体力 +${hpGain}（花费${cost}金）` };
}
export function gongfuNeed(g, id, until) {
  let war = g.officers[id].war, n = 0, gold = 0;
  const mode = learningModeOf(g);
  if (mode === 1) return { n, gold };
  const limit = mode === 2 ? 60 : 80;
  while (war < limit) {
    const cost = gongfuFee(war);
    if (cost == null) break;
    const gain = war < 31 ? 5 : war <= 60 ? 8 : 6;
    n++; gold += cost; war = Math.min(89, war + gain);
    if (!until) break;
  }
  return { n, gold };
}
export function heal(g, cid, id) {
  const c = g.cities[cid], o = g.officers[id], r = rng(g), max = maxHp(o);
  if (!D.cities[cid].facilities.hospital) return { ok: false, msg: '此城没有医馆' };
  if (o.hp >= max) return { ok: false, msg: '体力已满' };
  if (c.gold < 50) return { ok: false, msg: '金不足' };
  c.gold -= 50; const before = o.hp; o.hp = Math.min(max, o.hp + 35 + r(11));
  awardDomesticExperience(g, id);
  return { ok: true, gain: o.hp - before, cost: 50, msg: `${name(id)} 体力 +${o.hp - before}` };
}
export const conscriptMax = (c) => Math.floor(Math.min(Math.max(0, 10000 - c.reserve), Math.floor(c.gold / 20) * 100) / 100);
// What the city's officers can still lead (2000 each, as 分兵 fills them) beyond the soldiers they have and the
// reserve: the shortfall 征兵 tells the player of (阿拉神丁@qq, 2026-11-18). cap: what they can lead in all;
// have: their soldiers (each counted to 2000) and the reserve; need: cap − have, never below 0.
export const PER_OFFICER = 2000;
export function conscriptNeed(g, c) {
  const led = c.officers.reduce((a, id) => a + Math.min(PER_OFFICER, g.officers[id].soldiers), 0);
  const cap = c.officers.length * PER_OFFICER, have = led + c.reserve;
  return { cap, have, need: Math.max(0, cap - have) };
}
export function conscript(g, cid, hundreds, executor = null) {
  const c = g.cities[cid];
  if (hundreds < 1 || hundreds > conscriptMax(c)) return { ok: false, msg: '无法征兵' };
  c.gold -= 20 * hundreds; c.reserve += 100 * hundreds;
  awardDomesticExperience(g, Number.isInteger(executor) ? executor : c.officers[0]);
  return { ok: true, msg: `征兵 ${hundreds * 100}` };
}
export function clearTroops(g, cid, id) {
  const c = g.cities[cid], o = g.officers[id], soldiers = o.soldiers;
  const returned = Math.min(soldiers, Math.max(0, 10000 - c.reserve));
  c.reserve += returned;
  o.soldiers = 0;
  return { returned, disbanded: soldiers - returned };
}
// 分兵 (5.9 §8): round to 100, +100 up to 2000, −100 keeps reserve ≤10000. No book.
export function assignTroops(g, cid, id, delta) {
  const c = g.cities[cid], o = g.officers[id];
  const rem = o.soldiers % 100; o.soldiers -= rem; c.reserve += rem;
  if (c.reserve > 10000) { o.soldiers += c.reserve - 10000; c.reserve = 10000; }
  if (delta > 0 && o.soldiers <= 1900 && c.reserve > 0) { const n = Math.min(100, c.reserve); o.soldiers += n; c.reserve -= n; }
  if (delta < 0 && o.soldiers > 0 && !rem && c.reserve < 9901) { o.soldiers -= 100; c.reserve += 100; }
}
export function moveOfficers(g, from, to, ids) {
  const a = g.cities[from], b = g.cities[to];
  if (b.faction !== a.faction && b.faction !== NONE) return { ok: false, msg: '只能调往己方或无主城' };
  if (b.faction !== a.faction && !roads(from).includes(to)) return { ok: false, msg: '只能调往道路相连的城' };
  if (b.officers.length + ids.length > cityOfficerLimit(b.id)) return { ok: false, msg: `目标城武将已满${cityOfficerLimit(b.id)}人` };
  const f = a.faction, ruler = g.factions[f].ruler;
  a.officers = a.officers.filter((x) => !ids.includes(x));
  b.officers.push(...ids);
  if (ids.includes(ruler)) { b.officers = [ruler, ...b.officers.filter((x) => x !== ruler)]; g.factions[f].city = to; }
  if (!a.officers.length) { a.faction = NONE; a.delegated = false; }
  if (b.faction !== f) b.delegated = false;
  b.faction = f;
  return { ok: true, msg: `${ids.map(name).join('、')} 调往${cityName(to)}` };
}
export function transport(g, from, to, gold, rice, treasure) {
  const a = g.cities[from], b = g.cities[to];
  if (b.faction !== a.faction) return { ok: false, msg: '只能运往己方城' };
  gold = Math.min(gold, a.gold); rice = Math.min(rice, a.rice); treasure = Math.min(treasure, a.treasure, 99 - b.treasure);
  if (!gold && !rice && !treasure) return { ok: false, msg: '没有可运输的物资' };
  a.gold -= gold; b.gold += gold; a.rice -= rice; b.rice += rice; a.treasure -= treasure; b.treasure += treasure;
  return { ok: true, msg: `运往${cityName(to)}：金${gold} 米${rice}${treasure ? ` 宝${treasure}` : ''}` };
}
export function appoint(g, cid, id) {
  const c = g.cities[cid];
  if (c.officers.includes(g.factions[c.faction].ruler)) return { ok: false, msg: '君主所在城由君主任太守' };
  c.officers = [id, ...c.officers.filter((x) => x !== id)];
  return { ok: true, msg: `${name(id)} 任${cityName(cid)}太守`, noBook: true };
}
export function buyRice(g, cid, rice) {
  const c = g.cities[cid], [, buy] = riceRates(g, cid);
  if (!buy) return { ok: false, msg: '此城没有市集' };
  const max = Math.ceil((c.gold * buy) / 100); rice = Math.min(rice, max);
  if (rice <= 0) return { ok: false, msg: '金不足' };
  c.gold = Math.max(0, c.gold - Math.floor((rice * 100) / buy)); c.rice += rice;
  return { ok: true, msg: `买米 ${rice}` };
}
export function sellRice(g, cid, rice) {
  const c = g.cities[cid], [sell] = riceRates(g, cid);
  if (!sell) return { ok: false, msg: '此城没有市集' };
  rice = Math.min(rice, c.rice); if (rice <= 0) return { ok: false, msg: '没有米' };
  c.rice -= rice; c.gold += Math.floor((rice * sell) / 100);
  return { ok: true, msg: `卖米 ${rice}` };
}
export function sellTreasure(g, cid, n) {
  const c = g.cities[cid]; n = Math.min(n, c.treasure);
  if (n <= 0) return { ok: false, msg: '没有宝物' };
  c.treasure -= n; c.gold += 100 * n;
  return { ok: true, msg: `卖宝 ${n} 件，得金 ${100 * n}` };
}
// Special items in the strategy shop (`0x38A7B`): owner or stat gate, plus a one-time global bought
// flag (`$6FE1`) written only when the purchase goes through. 狼牙枪/圣者之衣 compare against 91 here.
const SPECIAL = { 15: { bit: 0x02, owner: 38, ok: (o) => o.id === 38 }, 23: { bit: 0x04, owner: 153, ok: (o) => o.id === 153 },
  22: { bit: 0x08, ok: (o) => warStat(o) >= 91, need: '需武力91' }, 30: { bit: 0x10, ok: (o) => effectiveVirtue(o) >= 91, need: '需人德91' } };
// The battlefield shop entry (file 0x1274B) compares 武力/人德 with 90 (BCC on #$5A); the city entry uses 91.
const FIELD_SPECIAL = { 22: { ok: (o) => warStat(o) >= 90, need: '需武力90' }, 30: { ok: (o) => effectiveVirtue(o) >= 90, need: '需人德90' } };
const EQUIP_BOOK_SHOPS = {
  [SECRET_BOOK_ID]: { city: SECRET_BOOK_CITY, owner: SECRET_BOOK_OWNER },
  [FIRE_GOD_BOOK_ID]: { city: FIRE_GOD_BOOK_CITY, owner: FIRE_GOD_BOOK_OWNER },
  [GOLDEN_PLUM_ID]: { city: GOLDEN_PLUM_CITY, owner: GOLDEN_PLUM_OWNER },
  [NUCLEAR_MANUAL_ID]: { city: NUCLEAR_MANUAL_CITY, owner: NUCLEAR_MANUAL_OWNER },
  [DEMON_DANCE_ID]: { city: DEMON_DANCE_CITY, owner: DEMON_DANCE_OWNER },
};
export const factionSpecialInventory = (g, faction) => (g.factions[faction].specialInventory ||= {});
export function specialInventoryCount(g, faction, eq) {
  return Math.max(0, Math.floor(factionSpecialInventory(g, faction)[eq] || 0));
}
export function specialInventoryItems(g, faction) {
  if (!g.factions[faction]) return [];
  return Object.keys(factionSpecialInventory(g, faction)).map(Number)
    .filter((eq) => Number.isInteger(eq) && D.equipment[eq]?.special)
    .map((eq) => [eq, specialInventoryCount(g, faction, eq)])
    .filter(([, count]) => count > 0)
    .sort(([a], [b]) => a - b);
}
const TREASURE_RANK_PRICE = { B: 1, A: 2, S: 4 };
const TREASURE_RANK_ORDER = { B: 0, A: 1, S: 2 };
function treasureShopBasePrice() {
  const best = D.cities.reduce((max, city) => Math.max(max, ...(city.shop || []).map((id) => {
    const item = D.equipment[id];
    return item && !item.special ? item.price || 0 : 0;
  })), 0);
  return Math.max(best * 2, best + 1);
}
export function treasureShopPrice(eq) {
  const item = D.equipment[eq], multiplier = TREASURE_RANK_PRICE[item?.rarity];
  return item?.special && item.searchable && multiplier ? treasureShopBasePrice() * multiplier : 0;
}
export function treasureShopSellPrice(eq) {
  const item = D.equipment[eq];
  if (!item?.special) return 0;
  const value = item.searchable && TREASURE_RANK_PRICE[item.rarity]
    ? treasureShopPrice(eq)
    : item.price || treasureShopBasePrice();
  return Math.floor(value / 2);
}
function treasureShopStockBlock(g, eq) {
  const item = D.equipment[eq];
  if (!item?.special || !item.searchable || !TREASURE_RANK_PRICE[item.rarity]) return '珍宝行不出售此物';
  if (item.rarity === 'S' && item.unique && g.treasureShopUniqueBought?.[eq]) return '这件 S 级珍宝已售出';
  if (item.unique && uniqueEquipmentOwned(g, eq)) return '此宝物已被拥有';
  return null;
}
export function treasureShopItems(g, faction, cid = null) {
  if (!g.factions[faction]) return [];
  return D.equipment.filter((item) => item?.special && item.searchable && TREASURE_RANK_PRICE[item.rarity])
    .filter((item) => treasureShopStockBlock(g, item.id) == null)
    .filter(() => cid == null || g.cities[cid]?.faction === faction)
    .sort((a, b) => TREASURE_RANK_ORDER[a.rarity] - TREASURE_RANK_ORDER[b.rarity] || a.id - b.id);
}
export function treasureShopBuyBlock(g, cid, eq, faction = g.player, count = 1) {
  const city = g.cities[cid], item = D.equipment[eq];
  if (!city) return '城市不存在';
  if (city.faction !== faction) return '只能在己方城市购买';
  if (!Number.isSafeInteger(count) || count < 1) return '购买数量必须为正整数';
  const stockBlock = treasureShopStockBlock(g, eq);
  if (stockBlock) return stockBlock;
  if (item.unique && count > 1) return '唯一宝物最多购买一件';
  if (city.gold < treasureShopPrice(eq) * count) return '城中金钱不足';
  return null;
}
export function treasureShopSellBlock(g, cid, eq, count = 1) {
  const city = g.cities[cid], item = D.equipment[eq];
  if (!city || city.faction !== g.player) return '只能在己方城市出售';
  if (!Number.isSafeInteger(count) || count < 1) return '出售数量必须为正整数';
  if (!item?.special || specialInventoryCount(g, city.faction, eq) < count) return '势力装备库中没有足够数量的这件宝物';
  if (item.unique && count > 1) return '唯一宝物最多出售一件';
  return null;
}
export function buyTreasureShopItem(g, cid, eq, faction = g.player, count = 1) {
  const why = treasureShopBuyBlock(g, cid, eq, faction, count);
  if (why) return { ok: false, msg: why };
  const item = D.equipment[eq], city = g.cities[cid], price = treasureShopPrice(eq) * count;
  if (!addSpecialInventory(g, city.faction, eq, count)) return { ok: false, msg: '无法将宝物存入势力装备库' };
  city.gold -= price;
  if (item.rarity === 'S' && item.unique) (g.treasureShopUniqueBought ||= {})[eq] = true;
  return { ok: true, msg: `珍宝行购得${count}件${item.name}，花金 ${price}` };
}
export function sellTreasureShopItem(g, cid, eq, count = 1) {
  const why = treasureShopSellBlock(g, cid, eq, count);
  if (why) return { ok: false, msg: why };
  const item = D.equipment[eq], city = g.cities[cid], price = treasureShopSellPrice(eq) * count;
  if (!removeSpecialInventory(g, city.faction, eq, count)) return { ok: false, msg: '势力装备库中没有足够数量的这件宝物' };
  city.gold += price;
  if (item.unique) {
    const owner = g.specialItemOwners?.[eq];
    if (owner != null && !hasEquipment(g.officers[owner], eq)) clearSpecialEquipmentOwner(g, eq, owner);
    if (!uniqueEquipmentOwned(g, eq)) markSpecialEquipmentSearchableAfterLoss(g, eq);
  }
  return { ok: true, msg: `珍宝行售出${count}件${item.name}，得金 ${price}` };
}
export function addSpecialInventory(g, faction, eq, count = 1) {
  if (!g.factions[faction] || !D.equipment[eq]?.special || !Number.isInteger(count) || count < 1) return false;
  const inventory = factionSpecialInventory(g, faction);
  inventory[eq] = specialInventoryCount(g, faction, eq) + count;
  return true;
}
export function markSpecialEquipmentSearchableAfterLoss(g, eq) {
  if (!D.equipment[eq]?.special) return false;
  (g.searchableAfterLoss ||= {})[eq] = true;
  return true;
}
export function setSpecialEquipmentOwner(g, eq, id) {
  if (!D.equipment[eq]?.special || !D.equipment[eq]?.unique || !g.officers[id]) return false;
  (g.specialItemOwners ||= {})[eq] = id;
  return true;
}
export function clearSpecialEquipmentOwner(g, eq, id) {
  if (g.specialItemOwners?.[eq] !== id) return false;
  delete g.specialItemOwners[eq];
  return true;
}
function removeSpecialInventory(g, faction, eq, count = 1) {
  const inventory = factionSpecialInventory(g, faction), n = specialInventoryCount(g, faction, eq);
  if (n < count) return false;
  if (n === count) delete inventory[eq]; else inventory[eq] = n - count;
  return true;
}
export function uniqueEquipmentOwned(g, eq) {
  if (!D.equipment[eq]?.unique) return false;
  const owner = g.specialItemOwners?.[eq];
  if (owner != null && g.officers[owner]?.status !== DEAD) return true;
  if (g.officers.some((o) => hasEquipment(o, eq))) return true;
  return g.factions.some((f) => specialInventoryCount(g, f.id, eq) > 0);
}
function equipmentClass(eq) { return D.equipment[eq]?.kind === 'weapon' ? 'weapon' : 'armor'; }
function installSlot(o, eq) {
  const slots = equipmentSlots(o), kind = equipmentClass(eq);
  const existing = slots.findIndex((id) => id != null && equipmentClass(id) === kind);
  return existing >= 0 ? existing : slots.findIndex((id) => id == null);
}
function setEquipped(g, id, slots) {
  const o = g.officers[id], hpCap = o.maxHp ?? D.officers[id].hp, hadGoldenPlum = hasEquipment(o, GOLDEN_PLUM_ID);
  const wasFullHp = o.hp >= hpCap;
  const previousHealingItems = healingItems(equipmentSlots(o));
  setEquipmentSlots(o, slots);
  const hasGoldenPlum = hasEquipment(o, GOLDEN_PLUM_ID);
  const nextHealingItems = healingItems(equipmentSlots(o));
  if (previousHealingItems.join() !== nextHealingItems.join()) {
    if (nextHealingItems.length) {
      o.healFullNextMonthDue = g.year * 12 + g.month + 1;
      delete o.healFullNextMonthUsed;
    } else {
      delete o.healFullNextMonthDue;
      delete o.healFullNextMonthUsed;
    }
  }
  if (hadGoldenPlum && !hasGoldenPlum) o.hp = Math.max(0, Math.min(o.hp, hpCap));
  if (!hadGoldenPlum && hasGoldenPlum && wasFullHp) o.hp = Math.min(hpCap + 10, o.hp + 10);
}
function retireEquipment(g, id, eq, faction, cityId) {
  const item = D.equipment[eq];
  if (!item) return '';
  if (item.special) {
    if (faction != null && addSpecialInventory(g, faction, eq)) {
      setSpecialEquipmentOwner(g, eq, id);
      return `，${item.name}已存入特殊装备库`;
    }
    return '';
  }
  const city = cityId == null ? officerCity(g, id) : g.cities[cityId];
  const refund = Math.floor(item.price * 0.6);
  if (!city || !refund) return `，${item.name}已出售`;
  city.gold += refund;
  return `，${item.name}已出售，返还金 ${refund}`;
}
export function exchangeEquipment(g, id, slot, eq, { faction = factionOf(g, id), cityId = officerCity(g, id)?.id, fromInventory = false } = {}) {
  const o = g.officers[id], e = eq == null ? null : D.equipment[eq];
  if (!o || !Number.isInteger(slot) || slot < 0 || slot > 1 || (eq != null && !e)) return { ok: false, msg: '装备或装备框无效' };
  const slots = equipmentSlots(o);
  if (eq != null && (fromInventory || e.rulerOnly)) {
    const block = equipBlock(g, id, eq, { fromInventory });
    if (block) return { ok: false, msg: block };
  }
  if (eq != null && slots.includes(eq)) return { ok: false, msg: '该装备已穿戴' };
  if (eq != null && slots[1 - slot] != null && equipmentClass(slots[1 - slot]) === equipmentClass(eq)) return { ok: false, msg: '另一装备框已有同类装备' };
  if (fromInventory && (!e?.special || specialInventoryCount(g, faction, eq) < 1)) return { ok: false, msg: '特殊装备库中没有这件装备' };
  const old = slots[slot];
  if (old === eq) return { ok: false, msg: '装备没有变化' };
  if (faction !== g.player && g.officers[id]?.status !== DEAD && isExclusiveEquipmentFor(id, old)) {
    return { ok: false, msg: '电脑不会更换武将的专属装备' };
  }
  if (fromInventory && !removeSpecialInventory(g, faction, eq)) return { ok: false, msg: '特殊装备库中没有这件装备' };
  const retired = old == null ? '' : retireEquipment(g, id, old, faction, cityId);
  if (eq != null && e.special) setSpecialEquipmentOwner(g, eq, id);
  slots[slot] = eq;
  setEquipped(g, id, slots);
  return { ok: true, msg: `${name(id)}${eq == null ? `卸下了${D.equipment[old].name}` : `装备了${e.name}`}${retired}` };
}
function equipmentValue(eq) {
  const e = D.equipment[eq], effects = e.effects || {};
  return (e.atk || 0) + (e.dfn || 0) + (effects.mobility || 0) * 3 + (effects.intelligence || 0)
    + (effects.virtue || 0) + (effects.archerFire ? 2 : 0) + (effects.archerRange || 0) / 2
    + (effects.domesticMultiplier ? effects.domesticMultiplier : 0);
}
function exclusiveEquipmentOwner(eq) {
  const exclusive = D.equipment[eq]?.exclusive;
  if (exclusive == null) return null;
  return typeof exclusive === 'number'
    ? exclusive : D.officers.findIndex((officer) => officer?.name === exclusive);
}
export const isExclusiveEquipmentFor = (id, eq) => exclusiveEquipmentOwner(eq) === id;
export function autoEquipSearchResult(g, cid, eq) {
  const faction = g.cities[cid]?.faction;
  if (faction == null || faction === NONE || faction === g.player || specialInventoryCount(g, faction, eq) < 1) return null;
  const item = D.equipment[eq], kind = equipmentClass(eq);
  let best = null;
  for (const id of g.cities[cid].officers) {
    const slots = equipmentSlots(g.officers[id]);
    if (kind === 'weapon') {
      const initialWeaponId = D.officers[id]?.weapon;
      const initialWeapon = D.equipment[initialWeaponId];
      if (initialWeapon?.kind !== 'weapon' || initialWeapon.cat !== item.cat) continue;
    }
    const slot = slots.findIndex((item) => item != null && equipmentClass(item) === kind);
    const target = slot >= 0 ? slot : slots.findIndex((item) => item == null);
    if (target < 0) continue;
    const previous = slots[target], gain = equipmentValue(eq) - (previous == null ? 0 : equipmentValue(previous));
    if (isExclusiveEquipmentFor(id, previous)) continue;
    if (gain <= 0 || (best && gain <= best.gain)) continue;
    best = { id, slot: target, gain };
  }
  return best ? exchangeEquipment(g, best.id, best.slot, eq, { faction, cityId: cid, fromInventory: true }) : null;
}
export function transferSpecialEquipmentOnDeath(g, id, faction, recipientId = null, { preserveOtherEquipment = false } = {}) {
  const o = g.officers[id], gained = new Set(), owners = g.specialItemOwners ||= {};
  const ruler = g.factions[faction]?.ruler;
  const recipient = recipientId != null && recipientId !== id && g.officers[recipientId]?.status !== DEAD
    ? recipientId : ruler != null && ruler !== id && g.officers[ruler]?.status !== DEAD ? ruler : null;
  const slots = equipmentSlots(o);
  const items = new Set(slots.filter((eq) => eq != null && D.equipment[eq]?.special));
  for (const [eq, owner] of Object.entries(owners)) if (owner === id) items.add(Number(eq));
  for (const eq of items) {
    markSpecialEquipmentSearchableAfterLoss(g, eq);
    if (D.equipment[eq]?.unique) for (const fac of g.factions) {
      const count = specialInventoryCount(g, fac.id, eq);
      if (count) removeSpecialInventory(g, fac.id, eq, count);
    }
    if (addSpecialInventory(g, faction, eq)) {
      if (recipient != null) setSpecialEquipmentOwner(g, eq, recipient);
      else delete owners[eq];
      gained.add(eq);
    } else delete owners[eq];
  }
  setEquipped(g, id, preserveOtherEquipment
    ? slots.map((eq) => eq != null && D.equipment[eq]?.special ? null : eq)
    : [null, null]);
  return [...gained];
}
export function releaseSpecialEquipmentOnDeath(g, id) {
  const o = g.officers[id];
  if (!o) return;
  const slots = equipmentSlots(o), owners = g.specialItemOwners ||= {}, released = new Set();
  for (const eq of slots) if (eq != null && D.equipment[eq]?.special) released.add(eq);
  for (const [eq, owner] of Object.entries(owners)) if (owner === id) released.add(Number(eq));
  for (const eq of released) {
    if (D.equipment[eq]?.unique) for (const fac of g.factions) {
      const count = specialInventoryCount(g, fac.id, eq);
      if (count) removeSpecialInventory(g, fac.id, eq, count);
    }
    markSpecialEquipmentSearchableAfterLoss(g, eq);
    delete owners[eq];
  }
  if (slots.some((eq) => eq != null && D.equipment[eq]?.special)) {
    setEquipped(g, id, slots.map((eq) => eq != null && D.equipment[eq]?.special ? null : eq));
  }
}
export function equipBlock(g, id, eq, { field = false, fromInventory = false } = {}) {
  const e = D.equipment[eq], o = g.officers[id];
  if (!e || !o) return '装备不存在';
  if (e.rulerOnly && !isRuler(g, id)) return `${e.name}仅限君主装备`;
  if (field && EQUIP_BOOK_SHOPS[eq]) return '此处不卖';
  if (e.unique && !fromInventory && uniqueEquipmentOwned(g, eq)) return '已售出';
  const bookShop = EQUIP_BOOK_SHOPS[eq];
  if (bookShop) {
    const ownerDead = g.officers[bookShop.owner]?.status === DEAD;
    if (id !== bookShop.owner && !ownerDead) return `${e.name}只能由${name(bookShop.owner)}装备`;
    if (fromInventory) return null;
    if (bookShop.city !== officerCity(g, id)?.id || g.cities[bookShop.city]?.faction !== factionOf(g, id)) return `只限在${D.cities[bookShop.city].name}购买`;
    return null;
  }
  const sp = SPECIAL[eq];
  if (sp) {
    const ownerDead = sp.owner != null && g.officers[sp.owner]?.status === DEAD;
    if (sp.owner != null && id !== sp.owner && !ownerDead) return `${e.name}只能由${name(sp.owner)}装备`;
    if (ownerDead) return null;
    const test = (field && FIELD_SPECIAL[eq]) || sp;
    return test.ok(o) ? null : test.need;
  }
  if (e.exclusive == null) return null;
  const exclusiveId = typeof e.exclusive === 'number' ? e.exclusive : D.officers.findIndex((officer) => officer.name === e.exclusive);
  if (id === exclusiveId || g.officers[exclusiveId]?.status === DEAD) return null;
  const exclusiveName = exclusiveId >= 0 ? name(exclusiveId) : e.exclusive;
  return `${e.name}只能由${exclusiveName}装备`;
}
export function setWeapon(g, id, eq) {
  const o = g.officers[id], kind = D.equipment[eq]?.kind === 'weapon' ? 'weapon' : 'armor';
  const slots = equipmentSlots(o), at = slots.findIndex((item) => item != null && equipmentClass(item) === kind);
  const slot = at >= 0 ? at : slots.findIndex((item) => item == null);
  if (slot < 0 || (slots[1 - slot] != null && equipmentClass(slots[1 - slot]) === kind)) return null;
  if (slots[slot] != null && slots[slot] !== eq) clearSpecialEquipmentOwner(g, slots[slot], id);
  slots[slot] = eq; setEquipped(g, id, slots);
  if (D.equipment[eq]?.special) setSpecialEquipmentOwner(g, eq, id);
  return eq;
}
export function wearEquip(g, id, eq) {
  const slot = D.equipment[eq] ? installSlot(g.officers[id], eq) : -1;
  if (slot < 0) return { ok: false, msg: '没有可用装备框' };
  return exchangeEquipment(g, id, slot, eq);
}
export function buyEquip(g, cid, id, eq) {
  const c = g.cities[cid], e = D.equipment[eq];
  if (!e || !D.cities[cid].facilities.weapons || !D.cities[cid].shop.includes(eq)) return { ok: false, msg: '此城不卖' };
  const block = equipBlock(g, id, eq); if (block) return { ok: false, msg: `${e.name}：${block}` };
  if (c.gold < e.price) return { ok: false, msg: '金不足' };
  if (equipmentSlots(g.officers[id]).includes(eq)) return { ok: false, msg: `${e.name}已装备` };
  const slot = installSlot(g.officers[id], eq);
  if (slot < 0) return { ok: false, msg: '没有可用装备框' };
  const result = exchangeEquipment(g, id, slot, eq, { faction: c.faction, cityId: cid });
  if (result.ok) c.gold -= e.price;
  return result.ok ? { ...result, msg: `${result.msg}，花费金 ${e.price}` } : result;
}

// 搜索 (5.7): matrix row by roster/int/virtue band; candidates from the city's table, else ronin nearby.
// 三顾模式 (g.sangu, an option off by default and absent from older records): each search in a city with room
// while its queue head is ready counts one visit for him, for both the player and AI
// (g.visits, by officer, kept in the record), whatever it turns up; the third brings him in, whoever he favours.
const band = (v) => (v <= 40 ? 40 : v <= 80 ? 80 : 99);
export const SANGU_VISITS = 3;
export function equipmentSearchProbability(o) {
  return Math.min(0.25, 0.05 + intelligence(o) * 0.001 + effectiveVirtue(o) * 0.001);
}
const EQUIPMENT_S_RANK_PITY = 8;
export function searchEquipment(g, faction, o, r = rng(g)) {
  if (!g.factions[faction]) return null;
  const pityByFaction = g.equipmentSearchPity ||= {};
  const candidates = D.equipment.filter((e) => (e.searchable || g.searchableAfterLoss?.[e.id])
    && (exclusiveEquipmentOwner(e.id) == null || g.officers[exclusiveEquipmentOwner(e.id)]?.status === DEAD)
    && (!e.unique || !uniqueEquipmentOwned(g, e.id)));
  const sPool = candidates.filter((e) => (e.searchable && e.searchRarity === 'S') || g.searchableAfterLoss?.[e.id]);
  if (!candidates.length) return null;
  if (r(500) >= Math.round(equipmentSearchProbability(o) * 500)) return null;
  const rarityRoll = r(100), pity = pityByFaction[faction] || 0;
  const tier = pity >= EQUIPMENT_S_RANK_PITY
    ? 'S'
    : rarityRoll < 65 ? 'B' : rarityRoll < 85 ? 'A' : 'S';
  const tiers = ['S', 'A', 'B'], start = tiers.indexOf(tier);
  for (let i = start; i < tiers.length; i++) {
    const pool = tiers[i] === 'S' ? sPool : candidates.filter((e) => e.searchable && e.searchRarity === tiers[i]);
    if (!pool.length) continue;
    const e = pool[r(pool.length)];
    if (!addSpecialInventory(g, faction, e.id)) return null;
    setSpecialEquipmentOwner(g, e.id, o.id);
    if (tiers[i] === 'S') pityByFaction[faction] = 0;
    else if (sPool.length) {
      pityByFaction[faction] = Math.min(EQUIPMENT_S_RANK_PITY, pity + 1);
    }
    return e.id;
  }
  return null;
}
export function search(g, cid, executor, r = rng(g)) {
  const c = g.cities[cid], o = g.officers[executor];
  const preferredFaction = (id) => Object.entries(D.rules.search_preference || {}).find(([, ids]) => ids.includes(id))?.[0];
  const n = Math.min(10, c.officers.length);
  const key = `${Math.max(1, n)},${band(intelligence(o))},${band(effectiveVirtue(o))}`;
  const activeRow = D.search_outcomes?.[key];
  const row = Array.isArray(activeRow) && activeRow.length >= 8 ? activeRow : BASE?.search_outcomes?.[key];
  if (!Array.isArray(row) || row.length < 8) throw Error(`搜索概率表缺少有效结果行：${key}`);
  awardDomesticExperience(g, executor);
  const full = c.officers.length >= cityOfficerLimit(c.id);
  const visited = sanguSearchVisit(g, cid);
  if (visited != null) return { ok: true, msg: `${name(visited)} 感于三顾之诚，愿意出仕`, joined: visited };
  const foundEquipment = searchEquipment(g, c.faction, o, r);
  if (foundEquipment != null) return { ok: true, msg: `发现了${D.equipment[foundEquipment].name}`, equipment: foundEquipment };
  let res = row[r(8)];
  let cand = null;
  if (!full && (res === 5 || res === 6 || res === 7)) {
    cand = searchCandidate(g, cid);
    if (cand == null) { do res = [1, 1, 2, 2, 8, 8, 8, 8][r(8)]; while (res >= 5); }
    // Only an entry of the city's table meets the preference table; a 下野 officer from the ronin scan keeps 5 or 6 (D50)
    else if ((res === 5 || res === 6) && g.officers[cand].status === UNAPPEARED && preferOf(g, cand) != null) res = 7;
  }
  if (full) while (res >= 5) res = row[r(8)];
  if (res >= 5 && res <= 7) {
    const t = g.officers[cand];
    if (res === 5) { join(g, cid, cand); return { ok: true, msg: `${name(cand)} 愿意出仕`, joined: cand }; }
    if (res === 6) return { ok: true, offer: cand, price: Math.floor((t.hp + warStat(t) + intelligence(t)) / 3), msg: `${name(cand)} 要求 ${Math.floor((t.hp + warStat(t) + intelligence(t)) / 3)} 金` };
    const pf = preferredFaction(cand);
    const accept = pf != null && c.faction === Number(pf) ? r(16) >= 2 : r(16) >= 13;
    if (accept) { join(g, cid, cand); return { ok: true, msg: `${name(cand)} 被您的仁德打动，愿意出仕`, joined: cand }; }
    return { ok: true, msg: `${name(cand)} 拒绝了出仕`, refused: cand };
  }
  const extra = () => { let v; do v = r(256); while (v >= 41); return v; };
  if (res === 1) { const v = 30 + extra(); c.gold += v; return { ok: true, msg: `发现了金 ${v}` }; }
  if (res === 2) { const v = 50 + extra(); c.rice += v; return { ok: true, msg: `发现了米 ${v}` }; }
  if (res === 3) { const v = 80 + extra(); c.gold += v; return { ok: true, msg: `发现了大量的金 ${v}` }; }
  if (res === 4) { const v = 1 + r(3); c.treasure = Math.min(99, c.treasure + v); return { ok: true, msg: `发现了宝物 ${v} 件` }; }
  if (res === 8) return { ok: true, msg: '什么也没有找到' };
  const t = g.officers[cand];
  if (res === 5) { join(g, cid, cand); return { ok: true, msg: `${name(cand)} 愿意出仕`, joined: cand }; }
  if (res === 6) return { ok: true, offer: cand, price: Math.floor((t.hp + t.war + t.int) / 3), msg: `${name(cand)} 要求 ${Math.floor((t.hp + t.war + t.int) / 3)} 金` };
  const pf = preferOf(g, cand);
  const accept = c.faction === pf ? r(16) >= 2 : r(16) >= 13;
  if (accept) { join(g, cid, cand); return { ok: true, msg: `${name(cand)} 被您的仁德打动，愿意出仕`, joined: cand }; }
  return { ok: true, msg: `${name(cand)} 拒绝了出仕`, refused: cand };
}
export function sanguSearchVisit(g, cid) {
  const c = g.cities[cid];
  if (!g.sangu || c.officers.length >= cityOfficerLimit(c.id)) return null;
  const head = queueHead(g, searchQueue(cid));
  if (!head?.ready) return null;
  const visits = g.visits ||= {};
  visits[head.id] = (visits[head.id] || 0) + 1;
  if (visits[head.id] < SANGU_VISITS) return null;
  join(g, cid, head.id);
  return head.id;
}
export function searchCandidate(g, cid) {
  const city = g.cities[cid];
  if (!city || city.officers.length >= cityOfficerLimit(city.id)) return null;
  const faction = city.faction;
  let fallback = null;
  for (const id of searchQueue(cid)) {
    const o = g.officers[id];
    if (D.officers[id].year > g.year) break;
    if (o.status !== UNAPPEARED) continue;
    const preferred = preferOf(g, id);
    if (!g.sangu && preferred != null && preferred !== faction) {
      fallback ??= id;
      continue;
    }
    return id;
  }
  if (fallback != null) return fallback;
  const near = [cid, ...roads(cid)];
  return g.officers.find((o, id) => D.officers[id] && o?.id === id
    && o.status === RONIN && near.includes(o.loc))?.id ?? null;
}
export function hire(g, cid, id, price) {
  const c = g.cities[cid];
  if (c.gold < price) return { ok: false, msg: '金不足' };
  c.gold -= price; join(g, cid, id);
  return { ok: true, msg: `${name(id)} 出仕`, joined: id };
}
function join(g, cid, id) {
  const c = g.cities[cid], o = g.officers[id];
  if (g.visits) delete g.visits[id];
  if (o.status === RONIN) o.loyalty = recruitLoyalty(effectiveVirtue(g.officers[g.factions[c.faction].ruler]), o.loyalty);
  o.status = SERVING; c.officers.push(id);
}

// ---------- Save / load (numbered slots) ----------
// The original kept a single record; here slots 1–SLOTS each hold a whole game. A record from before slots
// (stored under KEY itself) moves into the first empty slot the first time the slots are read.
// Each slot keeps the record it held before the last write under `:bak`, and a slot that no longer parses or
// checks out (a cut-off write, a hand edit) loads that one instead; restored() tells the game so it can say so.
// g.version is the record's layout: MIGRATIONS[n] lifts a version-n record to n + 1 when it loads, and a record
// written by a newer release is refused rather than misread.
function normalizeEquipmentState(g) {
  if (!Array.isArray(g.factions) || !Array.isArray(g.officers)) return;
  g.individualMobility ??= false;
  g.searchableAfterLoss ||= {};
  g.specialItemOwners ||= {};
  g.equipmentSearchPity ||= {};
  g.treasureShopBought ||= {};
  g.treasureShopUniqueBought ||= {};
  for (const faction of g.factions) faction.specialInventory ||= {};
  const armor = armorCatalog();
  for (const o of g.officers) {
    let slots;
    if (!Array.isArray(o.gear)) {
      slots = [Number.isInteger(o.weapon) && D.equipment[o.weapon] ? o.weapon : null, null];
      const oldArmor = armor[o.armor]?.id;
      if (oldArmor != null) slots.push(oldArmor);
    } else slots = o.gear;
    const normalized = [null, null], city = officerCity(g, o.id), faction = city?.faction;
    for (const eq of slots) {
      if (!Number.isInteger(eq) || !D.equipment[eq]) continue;
      const slot = equipmentClass(eq) === 'weapon' ? 0 : 1, current = normalized[slot];
      if (current == null) normalized[slot] = eq;
      else if (!D.equipment[current].special && D.equipment[eq].special) {
        retireEquipment(g, o.id, current, faction, city?.id);
        normalized[slot] = eq;
      } else retireEquipment(g, o.id, eq, faction, city?.id);
    }
    setEquipmentSlots(o, normalized);
    for (const eq of equipmentSlots(o)) if (eq != null && D.equipment[eq]?.special && D.equipment[eq]?.unique
      && g.specialItemOwners[eq] == null) g.specialItemOwners[eq] = o.id;
  }
}
function migrateRenamedHalberdState(g) {
  const halberd = D?.equipment?.[21];
  if (halberd?.name !== '大戟' || halberd.special || !Array.isArray(g.factions) || !Array.isArray(g.cities)) return;
  g.searchableAfterLoss ||= {};
  g.specialItemOwners ||= {};
  g.treasureShopBought ||= {};
  g.treasureShopUniqueBought ||= {};
  for (const faction of g.factions) {
    if (!faction) continue;
    const count = faction.specialInventory?.[21];
    if (Number.isInteger(count) && count > 0) {
      const city = g.cities.find((candidate) => candidate?.faction === faction.id);
      if (city) city.gold += count * Math.floor(halberd.price / 2);
    }
    if (faction.specialInventory) delete faction.specialInventory[21];
    delete g.treasureShopBought?.[faction.id]?.[21];
  }
  delete g.searchableAfterLoss[21];
  delete g.specialItemOwners[21];
  delete g.treasureShopUniqueBought[21];
}
export const SLOTS = 8, SAVE_VERSION = 3;
const MIGRATIONS = {
  1(g) {
    g.disasterMode = 'standard';
    g.disasterHistory = blankDisasterHistory(g.cities.length);
  },
  2(g) { normalizeEquipmentState(g); },
};
// Browser saves use localStorage; desktop saves use a file-backed store scoped to the current data pack.
const LEGACY_SAVE_KEY = 'haou-hd2d-save';
let KEY = LEGACY_SAVE_KEY, QUICK_KEY = `${KEY}:quick`, QUICK_BAK = `${QUICK_KEY}:bak`, AUTO_KEY = `${KEY}:auto`;
const slotKey = (n) => `${KEY}:${n}`, bakKey = (n) => `${KEY}:${n}:bak`;
const desktopSaveStorage = () => globalThis.window?.desktop?.saveStorage;
const storageId = () => D?.pack?.id ?? '@base';
function storedGet(key) {
  const storage = desktopSaveStorage();
  if (!storage) return localStorage.getItem(key);
  const id = storageId(), value = storage.getItem(id, key);
  if (value != null) return value;
  const legacy = localStorage.getItem(key);
  if (legacy == null) return null;
  storage.setItem(id, key, legacy);
  localStorage.removeItem(key);
  return legacy;
}
function storedSet(key, value) {
  const storage = desktopSaveStorage();
  if (storage) storage.setItem(storageId(), key, value);
  else localStorage.setItem(key, value);
}
function storedRemove(key) {
  const storage = desktopSaveStorage();
  if (storage) storage.removeItem(storageId(), key);
  else localStorage.removeItem(key);
  try { localStorage.removeItem(key); } catch {}
}
const keys = () => {
  const k = D?.pack ? `${LEGACY_SAVE_KEY}@${D.pack.id}` : LEGACY_SAVE_KEY;
  if (k !== KEY) { KEY = k; QUICK_KEY = `${KEY}:quick`; QUICK_BAK = `${QUICK_KEY}:bak`; AUTO_KEY = `${KEY}:auto`; }
};
const currentArchiveName = () => D?.pack?.name ?? '标准存档';
const majorOf = (v) => Number(String(v ?? '').split('.')[0]);
export const samePack = (g) => (g.pack?.id ?? null) === (D?.pack?.id ?? null) && (!g.pack || majorOf(g.pack.version) === majorOf(D.pack.version));
function migratePackCities(g) {
  if (!D?.pack || g.pack?.id !== D.pack.id
    || majorOf(D.pack.version) !== majorOf(g.pack?.version)
    || !Array.isArray(g.cities) || g.cities.length >= D.cities.length) return;
  const count = g.cities.length;
  if (count < BASE_CITY_COUNT || count > D.cities.length) return;
  const history = g.disasterHistory, added = D.cities.length - count;
  if (!history || ['last', 'flood', 'snow'].some((key) => !Array.isArray(history[key]) || history[key].length !== count)
    || !Array.isArray(history.lastKind) || history.lastKind.length !== count) return;
  const addedCities = D.cities.slice(count).map((city) => {
    const state = cityState(city);
    if (D.pack.id === 'three-kingdoms-test' && city.name === '幽暗城') {
      state.faction = NONE;
      state.officers = [];
    }
    return state;
  });
  g.cities.push(...addedCities);
  for (const key of ['last', 'flood', 'snow']) history[key].push(...Array(added).fill(DISASTER_NEVER));
  history.lastKind.push(...Array(added).fill(null));
}
function migratePackOfficers(g) {
  const pack = D?.pack;
  if (!pack || g.pack?.id !== pack.id
    || majorOf(pack.version) !== majorOf(g.pack?.version)
    || !Array.isArray(g.officers)) return;
  // Compatible pack revisions append officers, so an older record's missing tail can be initialized safely.
  const count = g.officers.length - (g.clones?.length ?? 0);
  const officers = D.officers.filter((o) => o && !o.clone);
  if (count < BASE_OFFICER_COUNT || count > officers.length) return;
  const clones = g.clones ?? [];
  if (officers.length <= count || officers.some((o, i) => o.id !== i)
    || !Array.isArray(g.officers) || !Array.isArray(g.cities) || !g.cities.every((c) => Array.isArray(c?.officers))
    || !Array.isArray(g.factions) || !g.factions.every((f) => f && typeof f === 'object')
    || !Array.isArray(clones) || g.officers.length !== count + clones.length
    || clones.some((id, i) => id !== count + i || !g.officers[id])) return;

  const added = officers.slice(count), cloneIds = new Set(clones), shift = (id) => cloneIds.has(id) ? id + added.length : id;
  g.officers.splice(count, 0, ...added.map(officerState));
  for (const id of clones) g.officers[id + added.length].id = id + added.length;
  if (g.clones) g.clones = clones.map((id) => id + added.length);
  for (const city of g.cities) city.officers = city.officers.map(shift);
  for (const faction of g.factions) {
    if (faction.ruler != null) faction.ruler = shift(faction.ruler);
    if (faction.fallen != null) faction.fallen = shift(faction.fallen);
  }
  for (const [eq, owner] of Object.entries(g.specialItemOwners || {})) g.specialItemOwners[eq] = shift(owner);
  placeAddedInitialOfficers(g, added);
  if (pack.id !== 'unpack-expansion') g.pack.version = pack.version;
}
function reconcileModFactionOfficers(g) {
  if (!Array.isArray(g.factions) || !Array.isArray(g.officers) || !Array.isArray(g.cities)
    || !g.cities.every((city) => Array.isArray(city?.officers))) return;
  for (const faction of g.factions) {
    if (!faction || faction.id < FIRST_MOD_FACTION) continue;
    const owned = g.cities.filter((city) => city.faction === faction.id);
    if (!owned.length) continue;
    const initial = (D?.officers ?? []).filter((officer) => officer?.appear === 'initial'
      && D.cities[officer.city]?.faction === faction.id)
      .sort((a, b) => Number(b.id === faction.ruler) - Number(a.id === faction.ruler));
    for (const base of initial) {
      const officer = g.officers[base.id];
      if (officer?.status !== RONIN || officer.loc !== base.city) continue;
      for (const city of g.cities) city.officers = city.officers.filter((id) => id !== base.id);
      const city = owned.find((candidate) => candidate.id === faction.city && candidate.officers.length < cityOfficerLimit(candidate.id))
        ?? owned.find((candidate) => candidate.officers.length < cityOfficerLimit(candidate.id));
      if (!city) continue;
      city.officers.push(base.id);
      officer.status = SERVING; officer.loc = city.id;
      if (base.id === faction.ruler) {
        city.officers = [base.id, ...city.officers.filter((id) => id !== base.id)];
        faction.city = city.id;
      }
    }
  }
}
function reconcilePastAutoOfficers(g) {
  if (!Array.isArray(g.officers) || !Array.isArray(g.factions) || !Array.isArray(g.cities)
    || !g.cities.every((city) => Array.isArray(city?.officers)) || !D?.officers) return;

  const autoFaction = (id) => {
    const entry = Object.entries(D.join_table ?? {}).find(([, ids]) => ids.includes(id));
    if (entry) return Number(entry[0]);
    return D.officers[id]?.faction != null ? Number(D.officers[id].faction) : null;
  };
  const random = rng(g);
  for (const base of D.officers) {
    if (!base) continue;
    const factionId = base.appear === 'automatic_faction' ? autoFaction(base.id) : null;
    if (factionId == null || !Number.isInteger(base.year) || base.year > g.year) continue;
    const officer = g.officers[base.id];
    if (!officer || officer.status !== UNAPPEARED) continue;

    const faction = g.factions[factionId];
    if (faction?.ruler != null && g.officers[faction.ruler]?.status !== DEAD) continue;

    const cityId = Number.isInteger(base.city) && g.cities[base.city]
      ? base.city
      : Number.isInteger(faction?.city) && g.cities[faction.city]
        ? faction.city
        : null;
    officer.status = RONIN;
    officer.loc = cityId != null
      ? cityId
      : g.cities.length ? g.cities[random(g.cities.length)].id : null;
  }
}
function migratePackFactions(g) {
  const pack = D?.pack;
  if (!pack || g.pack?.id !== pack.id
    || majorOf(pack.version) !== majorOf(g.pack?.version)
    || (pack.id !== 'unpack-expansion' && pack.version === g.pack.version)
    || !Array.isArray(g.factions) || g.factions.length >= D.factions.length
    || !Array.isArray(g.aiCursor) || g.aiCursor.length !== g.factions.length) return;
  const count = g.factions.length;
  const factions = D.factions, oldFactions = g.factions;
  if (factions.some((f, i) => f?.id !== i)
    || oldFactions.some((f, i) => f?.id !== i || !Array.isArray(f.alliance))) return;
  g.factions = factions.map((f, i) => i < count
    ? { ...oldFactions[i], alliance: Array.from({ length: factions.length }, (_, j) => oldFactions[i].alliance[j] ?? 0) }
    : { id: f.id, ruler: pack.id === 'three-kingdoms-test' && ['暗夜精灵', '遗忘者', '暴风城'].includes(f.name) ? null : f.ruler,
      city: pack.id === 'three-kingdoms-test' && ['暗夜精灵', '遗忘者', '暴风城'].includes(f.name) || f.ruler == null ? null : D.officers[f.ruler]?.city,
      ai: !(pack.id === 'three-kingdoms-test' && ['暗夜精灵', '遗忘者', '暴风城'].includes(f.name)) && f.id !== g.player, alliance: Array(factions.length).fill(0), specialInventory: {} });
  g.aiCursor.push(...Array(factions.length - count).fill(0));
}
function stampUnpackVersion(g) {
  const expected = D?.officers?.filter((o) => o && !o.clone).length, clones = g.clones ?? [];
  if (D?.pack?.id === 'unpack-expansion' && g.pack?.id === 'unpack-expansion'
    && UNPACK_OFFICER_COUNTS.has(g.pack.version) && majorOf(D.pack.version) === majorOf(g.pack.version)
    && g.cities?.length === D.cities.length && expected != null
    && Array.isArray(clones) && g.officers?.length === expected + clones.length
    && g.factions?.length === D.factions.length && g.aiCursor?.length === D.factions.length
    && clones.every((id, i) => id === expected + i)) g.pack.version = D.pack.version;
}
// Why a record cannot be played with the data in use, for the load screen and the editor (null when it can).
export function packMismatch(g) {
  if (!g || typeof g !== 'object' || samePack(g)) return null;
  if (!g.pack) return '这是本体（未装数据包）的记录';
  if (!D?.pack || g.pack.id !== D.pack.id) return `这是数据包「${g.pack.id}」的记录`;
  return `这是数据包「${g.pack.id}」${g.pack.version} 版的记录，与当前 ${D.pack.version} 版的主版本号不同`;
}
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const read = (k) => { try { return parse(storedGet(k)); } catch { return null; } };
function integratedExpansionRaw(slot, backup = false) {
  if (D?.pack?.id !== 'unpack-expansion') return null;
  try {
    return localStorage.getItem(`${LEGACY_SAVE_KEY}:${slot}${backup ? ':bak' : ''}`)
      ?? (!backup && slot === 1 ? localStorage.getItem(LEGACY_SAVE_KEY) : null);
  } catch { return null; }
}
export function upgrade(g) {
  if (!g || typeof g !== 'object') return null;
  try { g.version ??= 1; while (g.version < SAVE_VERSION) MIGRATIONS[g.version++](g); } catch { return null; }
  g.sabotageState ??= { month: Number.isInteger(g.year) && Number.isInteger(g.month) ? campaignMonth(g) : 0, sources: {}, targets: {} };
  g.marketDisruptions ??= {};
  g.cityProtections ??= {};
  try { normalizeEquipmentState(g); } catch { return null; }
  migrateRenamedHalberdState(g);
  migratePackCities(g);
  migratePackFactions(g);
  migratePackOfficers(g);
  reconcileModFactionOfficers(g);
  applyHiddenFactionState(g);
  reconcilePastAutoOfficers(g);
  if (Array.isArray(g.factions) && Array.isArray(g.cities)) {
    for (const city of g.cities) if (Array.isArray(city?.officers)) rulerFirst(g, city);
  }
  stampUnpackVersion(g);
  const ok = g.version === SAVE_VERSION && Number.isInteger(g.year) && Number.isInteger(g.month) && Number.isInteger(g.player)
    && typeof g.individualMobility === 'boolean'
    && Array.isArray(g.officers) && g.officers.length >= (D?.officers?.filter((o) => o && !o.clone).length ?? 0)
    && Array.isArray(g.factions) && g.factions.length === (D?.factions.length ?? 7)
    && Array.isArray(g.cities) && g.cities.length === (D?.cities.length ?? 30)
    && g.cities.every((c) => Array.isArray(c?.officers) && (c.faction === NONE || !!g.factions[c.faction]))
    && g.officers.every((o) => Array.isArray(o.gear) && o.gear.length === 2 && o.gear.every((id) => id == null || (Number.isInteger(id) && !!D.equipment[id]))
      && o.gear.filter((id) => id != null && D.equipment[id].kind === 'weapon').length <= 1
      && o.gear.filter((id) => id != null && D.equipment[id].kind !== 'weapon').length <= 1)
    && g.factions.every((f) => f.specialInventory && typeof f.specialInventory === 'object' && !Array.isArray(f.specialInventory)
      && Object.entries(f.specialInventory).every(([id, count]) => D.equipment[Number(id)]?.special && Number.isInteger(count) && count > 0))
    && g.searchableAfterLoss && typeof g.searchableAfterLoss === 'object' && !Array.isArray(g.searchableAfterLoss)
      && Object.entries(g.searchableAfterLoss).every(([id, unlocked]) => D.equipment[Number(id)]?.special && unlocked === true)
    && g.specialItemOwners && typeof g.specialItemOwners === 'object' && !Array.isArray(g.specialItemOwners)
      && Object.entries(g.specialItemOwners).every(([id, owner]) => D.equipment[Number(id)]?.special && D.equipment[Number(id)]?.unique
        && Number.isInteger(owner) && !!g.officers[owner])
    && g.equipmentSearchPity && typeof g.equipmentSearchPity === 'object' && !Array.isArray(g.equipmentSearchPity)
      && Object.entries(g.equipmentSearchPity).every(([faction, count]) => Number.isInteger(Number(faction)) && !!g.factions[Number(faction)]
        && Number.isInteger(count) && count >= 0 && count <= EQUIPMENT_S_RANK_PITY)
    && g.treasureShopBought && typeof g.treasureShopBought === 'object' && !Array.isArray(g.treasureShopBought)
      && Object.entries(g.treasureShopBought).every(([faction, items]) => Number.isInteger(Number(faction)) && !!g.factions[Number(faction)]
        && items && typeof items === 'object' && !Array.isArray(items)
        && Object.entries(items).every(([id, bought]) => D.equipment[Number(id)]?.special && bought === true))
    && g.treasureShopUniqueBought && typeof g.treasureShopUniqueBought === 'object' && !Array.isArray(g.treasureShopUniqueBought)
      && Object.entries(g.treasureShopUniqueBought).every(([id, bought]) => D.equipment[Number(id)]?.special
        && D.equipment[Number(id)]?.unique && D.equipment[Number(id)]?.rarity === 'S' && bought === true)
    && g.sabotageState && Number.isInteger(g.sabotageState.month)
      && g.sabotageState.sources && typeof g.sabotageState.sources === 'object' && !Array.isArray(g.sabotageState.sources)
      && Object.entries(g.sabotageState.sources).every(([id, used]) => Number.isInteger(Number(id)) && !!g.cities[Number(id)] && used === true)
      && g.sabotageState.targets && typeof g.sabotageState.targets === 'object' && !Array.isArray(g.sabotageState.targets)
      && Object.entries(g.sabotageState.targets).every(([id, count]) => Number.isInteger(Number(id)) && !!g.cities[Number(id)] && Number.isInteger(count) && count > 0)
    && g.marketDisruptions && typeof g.marketDisruptions === 'object' && !Array.isArray(g.marketDisruptions)
      && Object.entries(g.marketDisruptions).every(([id, effect]) => Number.isInteger(Number(id)) && !!g.cities[Number(id)]
        && Number.isInteger(effect?.until) && Number.isInteger(effect?.reduction) && effect.reduction > 0 && effect.reduction <= 30)
    && g.cityProtections && typeof g.cityProtections === 'object' && !Array.isArray(g.cityProtections)
      && Object.entries(g.cityProtections).every(([id, until]) => Number.isInteger(Number(id)) && !!g.cities[Number(id)] && Number.isInteger(until))
    && ['standard', 'inevitable'].includes(g.disasterMode)
    && g.disasterHistory && ['last', 'flood', 'snow'].every((key) => Array.isArray(g.disasterHistory[key]) && g.disasterHistory[key].length === g.cities.length
      && g.disasterHistory[key].every(Number.isInteger))
    && Array.isArray(g.disasterHistory.lastKind) && g.disasterHistory.lastKind.length === g.cities.length
      && g.disasterHistory.lastKind.every((kind) => kind == null || ['drought', 'flood', 'locust', 'snow', 'plague', 'riot'].includes(kind))
    && samePack(g);
  return ok ? g : null;
}
const fromBak = new WeakMap();
const reportedFallbacks = new Set();
export const restored = (g) => fromBak.has(g);
export const restoredReason = (g) => fromBak.get(g) ?? null;
function recordReadIssue(raw) {
  const record = parse(raw);
  return packMismatch(record)
    ?? (Number.isInteger(record?.version) && record.version > SAVE_VERSION
      ? '记录由更新版本创建'
      : '主记录未通过当前存档读取校验');
}
function markRestored(g, slot, raw, reason = recordReadIssue(raw)) {
  fromBak.set(g, reason);
  if (!desktopSaveStorage()) return;
  const token = `${storageId()}:${slot}:${parse(raw)?.savedAt ?? 'missing'}`;
  if (reportedFallbacks.has(token)) return;
  reportedFallbacks.add(token);
  console.error(`Save slot ${slot} in pack ${storageId()} rejected its primary record: ${reason}; loaded backup.`);
}
const storedRaw = (key) => { try { return storedGet(key); } catch { return null; } };
function migrate() {
  keys();
  try {
    const old = storedGet(KEY); if (!old) return;
    for (let n = 1; n <= SLOTS; n++) if (!storedGet(slotKey(n))) { storedSet(slotKey(n), old); storedRemove(KEY); return; }
  } catch {}
}
let lastSaveFailure = null;
export const saveFailure = () => lastSaveFailure;
export function save(g, slot = g.slot ?? 1) {
  lastSaveFailure = null;
  keys();
  const k = slotKey(slot), backupKey = bakKey(slot);
  let previous, previousBackup, backupAttempted = false, primaryAttempted = false;
  try {
    const snapshot = {
      ...g, slot, savedAt: Date.now(), version: SAVE_VERSION,
      pack: D?.pack ? { id: D.pack.id, version: D.pack.version } : null,
      packName: currentArchiveName(),
    };
    const raw = JSON.stringify(snapshot);
    if (!upgrade(parse(raw))) {
      lastSaveFailure = '存档校验失败：本次记录已损坏，未保存，原记录保留。请查看启动日志 startup.log（首行含完整路径）。';
      if (desktopSaveStorage()) console.error(`Save slot ${slot} in pack ${storageId()} rejected before writing: ${lastSaveFailure}`);
      return false;
    }

    previous = storedGet(k);
    previousBackup = storedGet(backupKey);
    if (previous && upgrade(parse(previous))) {
      backupAttempted = true;
      storedSet(backupKey, previous);
    }
    primaryAttempted = true;
    storedSet(k, raw);
    const readBack = storedGet(k);
    if (readBack !== raw || !upgrade(parse(readBack))) throw new Error('written record failed read-back validation');

    Object.assign(g, { slot: snapshot.slot, savedAt: snapshot.savedAt, version: snapshot.version, pack: snapshot.pack, packName: snapshot.packName });
    return true;
  } catch {
    let rollbackFailed = false;
    try {
      if (primaryAttempted) {
        if (previous == null) storedRemove(k); else storedSet(k, previous);
      }
    } catch { rollbackFailed = true; }
    try {
      if (backupAttempted) {
        if (previousBackup == null) storedRemove(backupKey); else storedSet(backupKey, previousBackup);
      }
    } catch { rollbackFailed = true; }
    lastSaveFailure = rollbackFailed
      ? '存档校验失败，且无法恢复原记录。请勿关闭游戏，查看启动日志 startup.log（首行含完整路径）。'
      : '存档写入或读回校验失败：本次记录未确认保存，原记录已保留。请查看启动日志 startup.log（首行含完整路径）。';
    if (desktopSaveStorage()) console.error(`Save slot ${slot} in pack ${storageId()} failed: ${lastSaveFailure}`);
    return false;
  }
}
// The phone's 自动续玩 (src/app.js): the campaign as it stood when the page went out of sight, kept apart from the eight records
// and the quick one. It is written when the page is hidden and dropped when the page comes back, so it only outlives a page the
// system threw away; continuing from it takes it. It is no record: nothing is spent, and it cannot be loaded a second time.
export function saveAuto(g) { keys(); try { storedSet(AUTO_KEY, JSON.stringify({ ...g, pack: D?.pack ? { id: D.pack.id, version: D.pack.version } : null, packName: currentArchiveName(), savedAt: Date.now(), version: SAVE_VERSION })); return true; } catch { return false; } }
export function loadAuto() { keys(); const g = upgrade(read(AUTO_KEY)); if (g) { registerClones(g); g.auto = true; } return g; }
export function dropAuto() { keys(); try { storedRemove(AUTO_KEY); } catch {} }
// Why a numbered slot that holds something gives no record (load returns null): incompatible or damaged.
// null for an empty slot. The load and save lists show it, so a record is never taken for an empty place and written over unawares.
export function unreadable(slot) {
  migrate();
  const raw = storedRaw(slotKey(slot));
  if (!raw) {
    const legacyRaw = integratedExpansionRaw(slot) ?? integratedExpansionRaw(slot, true);
    if (!legacyRaw) return null;
    if (load(slot)) return null;
    if (D?.pack?.id === 'unpack-expansion') return '旧版内置扩展存档与当前边疆扩展包不兼容';
    return '记录已损坏或与当前数据包不兼容';
  }
  if (!raw || load(slot)) return null;
  const g = parse(raw);
  return packMismatch(g) ?? (Number.isInteger(g?.version) && g.version > SAVE_VERSION ? '这是更新版本的游戏的记录' : '记录已损坏');
}
export function load(slot) {
  migrate();
  let raw = null; try { raw = storedGet(slotKey(slot)); } catch {}
  let g = upgrade(parse(raw));
  if (!g && raw && (g = upgrade(read(bakKey(slot))))) markRestored(g, slot, raw);
  if (!g && !raw && D?.pack) {
    let backup = null; try { backup = storedGet(bakKey(slot)); } catch {}
    if (backup && (g = upgrade(parse(backup)))) markRestored(g, slot, backup, '主记录缺失，当前读取的是备份记录');
  }
  if (!g && !raw) {
    g = importIntegratedExpansionRecord(parse(integratedExpansionRaw(slot)));
    if (!g && (g = importIntegratedExpansionRecord(parse(integratedExpansionRaw(slot, true))))) {
      markRestored(g, slot, null, '主记录缺失，当前读取的是旧版扩展备份');
    }
  }
  if (g) { g.slot = slot; registerClones(g); }
  return g;
}
// The quick record is separate from the eight numbered records. Its owner identifies a campaign, not a
// ruler or a month: two games started with the same ruler must still ask before replacing one another.
const newQuickId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
// The title and editor immediately dereference the player's ruler and city. A parsed JSON object that
// lacks either is damaged, even if the generic legacy record check accepts its arrays.
function quickUpgrade(g) {
  g = upgrade(g); if (!g) return null;
  const originalOfficers = D?.officers?.filter((o) => o && !o.clone).length;
  if (!originalOfficers || g.officers.length < originalOfficers
    || !Number.isInteger(g.month) || g.month < 0 || g.month >= 12
    || !Number.isInteger(g.level) || !D.rules.income_ab[g.level]
    || !Number.isInteger(g.order) || !D.rules.turn_orders[g.order]
    || !Number.isInteger(g.turnIdx) || g.turnIdx < -1 || g.turnIdx >= g.factions.length
    || (g.current != null && (!Number.isInteger(g.current) || !g.factions[g.current]))
    || !Number.isInteger(g.books) || g.books < 0
    || !Array.isArray(g.aiCursor) || g.aiCursor.length < g.factions.length || g.aiCursor.some((i) => !Number.isInteger(i) || i < 0 || i > g.cities.length)) return null;
  const f = g.factions[g.player], ruler = f?.ruler, city = f?.city;
  if (g.clones != null && !Array.isArray(g.clones)) return null;
  const clones = new Set(g.clones ?? []);
  const known = (id) => Number.isInteger(id) && !!g.officers[id] && !!(D?.officers?.[id] || clones.has(id));
  if (!known(ruler) || !Number.isInteger(city) || !g.cities[city]) return null;
  // The HUD, turn loop and editor iterate every officer/faction and dereference each city's roster.
  if (g.officers.some((o, i) => !o || o.id !== i || !known(i))) return null;
  if (g.factions.length !== D?.factions?.length || g.factions.some((fac, i) => !fac || fac.id !== i || !Array.isArray(fac.alliance) || fac.alliance.length < g.factions.length
    || (fac.ruler != null && (!known(fac.ruler) || !Number.isInteger(fac.city) || !g.cities[fac.city])) || (fac.fallen != null && !known(fac.fallen)))) return null;
  if (g.cities.some((c, i) => c.id !== i || !Number.isInteger(c.faction) || (c.faction !== NONE && !g.factions[c.faction]) || c.officers.some((id) => !known(id)))) return null;
  return g;
}
export function importIntegratedExpansionRecord(record) {
  const legacyPackVersion = legacyIntegratedPackVersion(record);
  if (D?.pack?.id !== 'unpack-expansion' || majorOf(D.pack.version) !== 1 || !isLegacyIntegratedExpansionRecord(record)
    || D.cities.length < LEGACY_UNPACK_CITY_COUNT + 4 || D.factions.length < LEGACY_UNPACK_FACTION_COUNT + 1
    || D.officers.filter((officer) => officer && !officer.clone).length < LEGACY_UNPACK_OFFICER_COUNT
    || !Array.isArray(record.aiCursor) || record.aiCursor.length !== LEGACY_UNPACK_FACTION_COUNT
    || !Number.isInteger(record.player) || record.player < 0 || record.player >= LEGACY_UNPACK_FACTION_COUNT
    || (record.current != null && (!Number.isInteger(record.current) || record.current < 0 || record.current >= LEGACY_UNPACK_FACTION_COUNT))
    || record.factions.some((f, i) => f?.id !== i || !Array.isArray(f.alliance) || f.alliance.length !== LEGACY_UNPACK_FACTION_COUNT)
    || record.cities.some((c, i) => c?.id !== i || !Number.isInteger(c.faction) || c.faction < 0 || c.faction > 14)) return null;

  const g = structuredClone(record), moveFaction = (id) => id >= 7 ? id + 1 : id;
  if (g.version === 21) {
    const faction = g.factions[7], city = g.cities[30], ruler = D.factions[8]?.ruler, ids = D.cities[30]?.officers;
    if (faction && faction.ruler == null && faction.fallen == null && city?.faction === 14 && !city.officers.length) {
      if (ruler == null || !Array.isArray(ids) || ids.some((id) => !D.officers[id])) return null;
      faction.ruler = ruler; faction.city = city.id; city.faction = 7; city.officers = [...ids];
      for (const id of ids) {
        const o = D.officers[id];
        g.officers[id] = { id, hp: o.hp, war: o.war, int: o.int, loyalty: o.loyalty, virtue: o.virtue, exp: o.exp,
          soldiers: o.soldiers, weapon: o.weapon, armor: o.armor, level: o.level, army: o.army,
          status: o.appear === 'initial' ? SERVING : o.appear === 'ronin' ? RONIN : UNAPPEARED, loc: o.city };
      }
    }
  }
  if (g.version <= 22) for (const officer of g.officers) if (officer?.weapon === NUCLEAR_MANUAL_ID) {
    const base = D.officers[officer.id];
    if (base) {
      officer.war = Math.max(base.war, officer.war - 10);
      officer.int = Math.max(base.int, officer.int);
    }
  }
  g.player = moveFaction(g.player);
  if (g.current != null) g.current = moveFaction(g.current);
  g.factions = g.factions.map((f, i) => ({
    ...f, id: moveFaction(i), alliance: [...f.alliance.slice(0, 7), 0, ...f.alliance.slice(7)],
  }));
  g.factions.splice(7, 0, { id: 7, ruler: null, city: null, ai: true, alliance: Array(15).fill(0) });
  g.aiCursor.splice(7, 0, 0);
  for (const city of g.cities) city.faction = city.faction === 14 ? NONE : moveFaction(city.faction);
  g.pack = { id: D.pack.id, version: legacyPackVersion };
  migratePackCities(g);
  migratePackFactions(g);
  migratePackOfficers(g);
  reconcileModFactionOfficers(g);
  stampUnpackVersion(g);
  g.version = SAVE_VERSION;
  return quickUpgrade(g);
}
// The raw value is also a change token while an overwrite confirmation is open in another tab.
function integratedExpansionQuickRaw(backup = false) {
  if (D?.pack?.id !== 'unpack-expansion') return null;
  try { return localStorage.getItem(`${LEGACY_SAVE_KEY}:quick${backup ? ':bak' : ''}`); } catch { return null; }
}
export function quickToken() {
  keys();
  try {
    const raw = storedGet(QUICK_KEY);
    if (raw) return raw;
    const legacy = integratedExpansionQuickRaw();
    const imported = importIntegratedExpansionRecord(parse(legacy));
    return imported ? legacy : undefined;
  } catch { return undefined; }
}
export function hasQuick() { return !!quickToken(); }
export function saveQuick(g) {
  keys();
  try {
    const id = g.quickId || newQuickId();
    const text = JSON.stringify({ ...g, pack: D?.pack ? { id: D.pack.id, version: D.pack.version } : null, packName: currentArchiveName(), quickId: id, savedAt: Date.now(), version: SAVE_VERSION });
    if (!quickUpgrade(parse(text))) return false;
    const prev = storedGet(QUICK_KEY);
    if (prev && quickUpgrade(parse(prev))) storedSet(QUICK_BAK, prev);
    storedSet(QUICK_KEY, text);
    g.quickId = id; // never change the running game or its current numbered slot on a failed write
    return true;
  } catch { return false; }
}
// Every game/editor writer checks and writes inside the same origin-wide lock. A token check outside
// the lock alone cannot protect two tabs that both see the empty slot at the same instant.
export async function saveQuickChecked(g, expected, { isCurrent = () => true, onSaved = () => {} } = {}) {
  keys();
  const locks = globalThis.navigator?.locks;
  if (!locks?.request) return 'unavailable';
  const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 5000);
  try {
    return await locks.request(QUICK_KEY, { signal: abort.signal }, () => {
      const token = quickToken();
      if (token === undefined) return 'failed';
      if (token !== expected) return 'changed';
      if (!isCurrent()) return 'cancelled';
      if (!saveQuick(g)) return 'failed';
      try { onSaved(quickToken()); } catch { /* the record was already written */ }
      return 'saved';
    });
  } catch (err) { return err?.name === 'AbortError' ? 'busy' : 'failed'; }
  finally { clearTimeout(timer); }
}
export function loadQuick() {
  keys();
  let raw = null; try { raw = storedGet(QUICK_KEY); } catch {}
  const currentRaw = raw;
  if (!raw) raw = integratedExpansionQuickRaw();
  if (!raw) return null;
  const parsed = parse(raw);
  // An unknown future layout is not a damaged record: do not silently offer an older backup in its place.
  if (currentRaw && Number.isInteger(parsed?.version) && parsed.version > SAVE_VERSION) return null;
  let g = currentRaw ? quickUpgrade(parsed) : importIntegratedExpansionRecord(parsed), backup = false;
  if (!g && currentRaw && (g = quickUpgrade(read(QUICK_BAK)))) backup = true;
  if (!g && !currentRaw) {
    g = importIntegratedExpansionRecord(parse(integratedExpansionQuickRaw(true)));
    if (g) backup = true;
  }
  // The numbered slot saved in the snapshot may since have been replaced by another campaign. A manual
  // save after loading must ask before overwriting it, just as for any other occupied slot.
  return g && loadSnapshot(g, { quick: true, backup });
}
// Reconstitute the record the player confirmed after a page restart, retaining backup diagnostics.
export function loadSnapshot(g, { quick = false, backup = false } = {}) {
  g = quick ? quickUpgrade(g) : upgrade(g); if (!g) return null;
  if (quick) g.slot = null;
  if (backup) fromBak.set(g, '主记录读取校验失败，当前读取的是备份记录');
  registerClones(g);
  return g;
}
// 阿会喃 copies made by the 原版漏洞 mode (core/ahuinan.js) are officers past the original 237. Each borrows officer
// 0's static entry (name, portrait, army, appearance) under its own id, so every lookup by id keeps working.
export function registerClones(g) {
  if (D) for (const id of g.clones ?? []) D.officers[id] = { ...D.officers[0], id, clone: true, year: g.officers[id]?.debut ?? g.year };
  return g;
}
// Every slot in order, null where empty; latest() is the one saved most recently (a migrated record has no time).
export function saves() { migrate(); return Array.from({ length: SLOTS }, (_, i) => load(i + 1)); }
export function latest(list = saves()) { return list.filter(Boolean).sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0] ?? null; }
// A resumed game draws a fresh seed, so loading the same record and doing the same thing does not replay the
// same events. The original's random cursor drifted with idle frames instead (waiting changed the outcome);
// that is not copied, as it teaches load-wait-retry. The saved seed is kept for reproducing a report.
export function reseed(g, seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0) { g.savedSeed = g.seed; g.seed = seed; return g; }

// ---------- Diplomacy (5.6, player side) ----------
// 同盟 (`bank25` proposal), 诱纳 and 离间 (`$D036` → `$E843`) all make the original's percent roll: table bytes from the
// moving cursor, those of 100 and over thrown away (core/origrng.js), which comes under p more often than p in 100.
export function allianceOffer(g, cid, actor, target) {
  const r = rng(g), me = g.cities[cid].faction, a = g.officers[actor], tr = g.officers[g.factions[target].ruler];
  const t = Math.max(intelligence(a) + effectiveVirtue(a) - intelligence(tr), 0);
  let p = Math.floor(t / 4) + Math.max(citiesOf(g, me).length - citiesOf(g, target).length, 0);
  if (p & 128) p = 0;
  if (roll100(r) >= p) return { ok: true, msg: `${factionName(g, target)}拒绝了同盟` };
  const c = g.cities[cid], thr = c.gold > c.rice ? 3 : c.gold === c.rice ? 5 : 7;
  return { ok: true, quote: 4 * (100 - p), kind: r(10) < thr ? 'gold' : 'rice', target, msg: `${factionName(g, target)}愿意结盟` };
}
export function payAlliance(g, cid, target, kind, amount) {
  const c = g.cities[cid], me = c.faction;
  if (c[kind] < amount) return { ok: false, msg: `${kind === 'gold' ? '金' : '米'}不足，同盟未成`, noBook: true };
  c[kind] -= amount;
  const dst = officerCity(g, g.factions[target].ruler);
  if (dst) dst[kind] += amount;
  g.factions[me].alliance[target] = 12; g.factions[target].alliance[me] = 12;
  return { ok: true, msg: `与${factionName(g, target)}结成同盟（12个月）`, noBook: true };
}
// 废除同盟 (bank 28 $CD0A→$CEAD→$CEC7): an ally chosen under 同盟 skips the envoy and asks only for the book;
// 是 clears both sides' timers through $D508 and nothing else — no envoy, payment, loyalty or reply. $0473=$80
// skips the officer picture ($D186), so the result is the bare message $44.
export function breakAlliance(g, me, target) {
  g.factions[me].alliance[target] = 0; g.factions[target].alliance[me] = 0;
  return { ok: true, msg: `与${factionName(g, target)}的同盟已经废除`, plain: true };
}
const LURE = [[30, 5000, 250], [40, 4000, 450], [50, 3000, 900], [60, 2000, 1300], [70, 1000, 2000], [75, 0, 2400]];
export function lure(g, cid, actor, id) {
  if (isFictional(id, g)) return { ok: false, msg: '异族武将不可笼络' };
  const r = rng(g), c = g.cities[cid], a = g.officers[actor], o = g.officers[id];
  if (c.officers.length >= cityOfficerLimit(c.id)) return { ok: false, msg: `本城武将已满${cityOfficerLimit(c.id)}人` };
  if (isRuler(g, id)) return { ok: false, msg: '无法诱纳君主' };
  const row = LURE.find(([l]) => o.loyalty <= l);
  const p = row ? Math.floor((intelligence(a) * effectiveVirtue(a) + row[1] + 100 * (a.level - 1)) / row[2]) : 0;
  if (roll100(r) >= p) return { ok: true, msg: `诱纳${name(id)}失败`, failed: true };
  const from = officerCity(g, id);
  from.officers = from.officers.filter((x) => x !== id); if (!from.officers.length) { from.faction = NONE; from.delegated = false; }
  c.officers.push(id); o.loyalty = recruitLoyalty(effectiveVirtue(g.officers[g.factions[c.faction].ruler]), o.loyalty);
  return { ok: true, msg: `${name(id)}接受诱纳，加入我军`, joined: id };
}
export function sow(g, actor, id) {
  if (isFictional(id, g)) return { ok: false, msg: '异族武将不可离间' };
  const r = rng(g), a = g.officers[actor], o = g.officers[id];
  if (isRuler(g, id)) return { ok: false, msg: '无法离间君主' };
  const p = Math.floor((((intelligence(a) + effectiveVirtue(a)) & 255) * Math.max(98 - o.loyalty, 0)) / 100);
  if (roll100(r) >= p) return { ok: true, msg: `离间${name(id)}失败`, failed: true };
  const loss = Math.floor(intelligence(a) / 20) + (r(256) & 3);
  if (!loss) return { ok: true, msg: `离间${name(id)}失败`, failed: true };
  o.loyalty = Math.max(0, o.loyalty - loss);
  return { ok: true, gain: loss, msg: `${name(id)}忠诚 −${loss}（现${o.loyalty}）` };
}

export const needsPackAdoption = () => false;
export const adoptBaseRecord = () => null;
export const restartWithRecord = async () => null;