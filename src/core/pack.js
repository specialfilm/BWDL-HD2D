// 数据包 (docs/战略地图数据包扩展设计_2026-11-17.md): a mod is a folder of JSON under mods/<id>/ that adds cities, roads,
// factions and officers to the game's data, or changes the opening state of the original ones. It is merged here into
// one object of the same shape as data/game-data.json before setData; the rules read only the merged object.
// Pure data (no DOM, no three.js), so tools/check_pack.mjs runs the very same merge and checks in node.
//
// With no pack the merge never runs: the data is game-data.json plus the hand-kept map fields of data/base-map.json,
// and every rule, draw and record stays as before (AGENTS.md rule 4).
import { ensureEquipmentCatalog } from './equipment-catalog.js';
import { CITY_LAYOUT_PACK } from '../citylayout.js';
import { normalizeTerrainLayout } from '../terrainlayout.js';

export const PACK_FORMAT = 1; // pack.json "game": the layout of the files below
export const PACK_FILES = ['cities.json', 'roads.json', 'factions.json', 'officers.json', 'equipment.json', 'terrain-layout.json', 'rules.json', 'officer-biographies.json']; // all optional; pack.json is required
export const PACK_OFFICER_BIO_MAX = 548; // highest officer id a pack's officer-biographies.json may key (original 0–236 keep theirs in data/officer-biographies.json)
export const FIRST_MOD_FACTION = 8; // id 7 remains NONE; territory colors expand for the added factions
const NONE = 7;
export const TIERS = ['capital', 'major', 'county', 'pass'];
// The building style a new city's sand-table model is drawn in (docs/城池风格模型_方案_2026-11-22.md): looks only, no rule
// reads it, so it is not in the save format. han is the default and is left out of the merged record.
export const STYLES = ['han', 'japan', 'korea'];
// The troop looks a new faction's 白兵 squads may wear in place of an original kind's (docs/扩展兵种_方案_2026-11-24.md).
// Hillman/ashigaru looks also boost infantry damage against infantry; the pictures
// (assets/ai/sprites/troops/<side>-<look>[-v2][-turn]) ship with the open-source repository, not in the release packages
// (desktop/build-app.mjs): without them a squad wears its original kind's look.
export const TROOP_LOOKS = { soldier: ['hillman', 'ashigaru'], cavalry: ['elephant', 'steppe', 'unicorn'] };
// A faction's optional ten-slot roster preserves the listed prefix as soldiers fall; unit IDs keep their base combat kind
// and may define damage modifiers relative to ordinary units of that kind.
export const BATTLE_ROSTER_UNITS = Object.freeze({
  archer: { kind: 'arc', look: 'heroesarcher', attack: 1, damageTaken: 1 },
  highelf: { kind: 'arc', look: 'heroesarcher', attack: 1.1, damageTaken: 1 },
  phantomarcher: { kind: 'arc', look: 'phantomarcher', attack: 1.2, damageTaken: 1 },
  crossbowman: { kind: 'arc', look: 'crossbowman', attack: 1.1, damageTaken: 1 },
  druid: { kind: 'arc', look: 'druid', attack: 1.2, damageTaken: 1 },
  angel: { kind: 'cav', look: 'angel', attack: 1.5, damageTaken: 2 / 3 },
  paladin: { kind: 'cav', look: 'paladin', attack: 1.2, damageTaken: 0.75 },
  griffin: { kind: 'cav', look: 'griffin', attack: 1.2, damageTaken: 0.75 },
  axeman: { kind: 'inf', look: 'axeman', attack: 1, damageTaken: 1 },
  crusader: { kind: 'inf', look: 'crusader', attack: 1, damageTaken: 0.75 },
  lich: { kind: 'arc', look: 'lich', attack: 1.2, damageTaken: 1 },
  ghost: { kind: 'arc', look: 'ghost', attack: 1.1, damageTaken: 1 },
  unicorn: { kind: 'cav', look: 'unicorn', attack: 1.2, damageTaken: 0.75 },
  golddragon: { kind: 'cav', look: 'golddragon', attack: 1.5, damageTaken: 2 / 3 },
  pegasus: { kind: 'cav', look: 'pegasus', attack: 1.2, damageTaken: 0.75 },
  centaur: { kind: 'cav', look: 'centaur', attack: 1.1, damageTaken: 0.85 },
  bonedragon: { kind: 'cav', look: 'bonedragon', attack: 1.5, damageTaken: 2 / 3 },
  blackknight: { kind: 'cav', look: 'knight', attack: 1.2, damageTaken: 0.75 },
  vampire: { kind: 'cav', look: 'vampire', attack: 1.1, damageTaken: 0.85 },
  dwarf: { kind: 'inf', look: 'dwarf', attack: 1, damageTaken: 1 },
  treant: { kind: 'inf', look: 'treant', attack: 1, damageTaken: 0.75 },
  zombie: { kind: 'inf', look: 'zombie', attack: 1, damageTaken: 0.75 },
  skeleton: { kind: 'inf', look: 'skeleton', attack: 1, damageTaken: 1 },
});
// The women generals' battle looks a new officer may wear (tools/heroine_prompts.mjs, one per weapon class): battle appearance
// only, no rule reads them and they are not in the save format. Painted art is looked up by officer ID; legacy `like` is
// a data template, not an image selector. The pictures (assets/ai/sprites/{officers,duel,march}/<look>*, listed in sprites/heroines.json)
// ship with the open-source repository, not in the release packages (desktop/build-app.mjs).
export const HEROINE_LOOKS = { 'f-spear': 'spear', 'f-blade': 'blade', 'f-sword': 'sword' };
export const weaponClassOf = (weapon) => ['sword', 'blade', 'spear'][Math.floor(weapon / 8)];
// The battle look of an officer with no strips of his own: his side's generic general (`attacker` / `defender`, the glaive) in the
// weapon class he holds at that moment — `<side>-spear` or `<side>-sword` for the other two (equipment 0–7 剑, 8–15 刀, 16–23 枪,
// the groups the 单挑 hit table reads). A weapon he buys or wins changes it from the next view built; a missing set falls back to
// the glaive in the views.
export const genericArt = (look, weapon) => { const c = weaponClassOf(weapon); return c && c !== 'blade' ? `${look}-${c}` : look; };
export const MIN_CITY_GAP = 0.9; // board units; x is 0.9 per degree of longitude
const FIELD_FACILITIES = [['market', '米店'], ['weapons', '武器店'], ['hospital', '病院']];
const FIELD_PLAIN = 2; // PLAIN terrain

function fieldVillages(base, like, facilities, map) {
  const wanted = FIELD_FACILITIES.filter(([facility]) => facilities?.[facility] === true).map(([, kind]) => kind);
  const villages = (base.villages[String(like)] ?? []).filter((v) => wanted.includes(v.kind)).map((v) => structuredClone(v));
  const used = new Set(villages.map((v) => `${v.x},${v.y}`));
  const centerX = (map[0].length - 1) / 2, centerY = (map.length - 1) / 2;

  for (const kind of wanted) {
    if (villages.some((v) => v.kind === kind)) continue;
    const canonical = new Set(Object.values(base.villages).flat()
      .filter((v) => v.kind === kind).map((v) => `${v.x},${v.y}`));
    const candidates = map.flatMap((row, y) => row.flatMap((terrain, x) =>
      terrain === FIELD_PLAIN && !used.has(`${x},${y}`) ? [{ x, y, canonical: canonical.has(`${x},${y}`) }] : []));
    candidates.sort((a, b) => {
      const gap = (p) => villages.length
        ? Math.min(...villages.map((v) => (v.x - p.x) ** 2 + (v.y - p.y) ** 2))
        : 0;
      return Number(b.canonical) - Number(a.canonical)
        || gap(b) - gap(a)
        || ((a.x - centerX) ** 2 + (a.y - centerY) ** 2) - ((b.x - centerX) ** 2 + (b.y - centerY) ** 2)
        || a.y - b.y || a.x - b.x;
    });
    const spot = candidates[0];
    if (!spot) return { villages, missing: kind };
    villages.push({ kind, x: spot.x, y: spot.y });
    used.add(`${spot.x},${spot.y}`);
  }
  return { villages };
}

// The map fields of the original 30 (data/base-map.json) go onto game-data.json's cities by id.
const MAP_FIELDS = ['lon', 'lat', 'seat', 'tier', 'bank', 'fort'];
export function withBaseMap(d, base) {
  ensureEquipmentCatalog(d);
  for (const s of base.cities) for (const k of MAP_FIELDS) if (s[k] !== undefined) d.cities[s.id][k] = s[k];
  return d;
}

// ---------- Field checks ----------
// Names reach the page as text in some places and as markup in others (city tags, notices): no markup characters at all.
const SAFE_NAME = /^[^<>&"'`\\\u0000-\u001f\u007f]{1,12}$/u, SAFE_TEXT = /^[^<>&"'`\\\u0000-\u001f\u007f]{0,200}$/u;
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/, VERSION = /^\d{1,4}\.\d{1,4}(\.\d{1,4})?$/, COLOR = /^#[0-9a-fA-F]{6}$/;
const CITY_NUM = { gold: [0, Number.MAX_SAFE_INTEGER], rice: [0, Number.MAX_SAFE_INTEGER], pop: [0, 9999], land: [0, 999], industry: [0, 999], disaster: [0, 99], gov: [0, 100], reserve: [0, 10000], treasure: [0, 99], bgm: [1, 99], officer_limit: [10, 20] };
export const OFFICER_NUM = { hp: [1, 100], war: [1, 100], int: [1, 100], loyalty: [1, 100], virtue: [1, 100], exp: [0, 49999], soldiers: [0, 2000],
  weapon: [0, 74], armor: [0, 74], level: [1, 9], year: [189, 300], death: [189, 400] };
const ART_NUM = { art: [0, 9999] };
const BIRTH_NUM = { birth: [100, 300] };
const AMBIENCE = new Set(['ocean', 'wind', 'valley', 'stream']);
const CITY_ADD = new Set(['name', 'lon', 'lat', 'seat', 'tier', 'style', 'like', 'calamity', 'ignore_terrain_conflicts', 'faction', 'search', 'terrain', 'ambience', 'seasonal_latitude', ...Object.keys(CITY_NUM), 'facilities', 'rice_rate', 'shop', 'field_shop', 'ai_shop', 'note']);
const CITY_EDIT = new Set(['city', 'name', 'lon', 'lat', 'faction', 'search', 'terrain', ...Object.keys(CITY_NUM), 'note']);
const OFFICER_ADD = new Set(['name', 'like', 'look', 'troops', 'gear', 'city', 'appear', 'faction', 'army', 'gender', 'fictional', ...Object.keys(OFFICER_NUM), ...Object.keys(ART_NUM), ...Object.keys(BIRTH_NUM), 'note']);
const OFFICER_EDIT = new Set(['officer', 'city', 'appear', 'year', 'troops', 'gear', ...Object.keys(OFFICER_NUM), 'army', 'governor', 'note']);
const FACTION_ADD = new Set(['name', 'ruler', 'like', 'colors', 'troops', 'battleRoster', 'succession', 'join', 'prefer', 'note']);
const FACTION_EDIT = new Set(['faction', 'ruler', 'succession', 'name', 'note']);
const META = new Set(['id', 'name', 'version', 'author', 'game', 'regions', 'description']);

// The longitude and latitude a seat may take: the original board (src/worldmap.js LON0…LAT1), or a declared region's box.
export const BASE_BOX = { lon: [97.5, 125], lat: [20, 43] };

// The boards the regions a pack names stand on, [[board, { lon, lat }]] in the order named; a board inside another's box (east
// inside japan's) is left to that one, which has the same land.
export function regionBoards(regions, index = {}) {
  const all = regions.flatMap((r) => { const e = index?.[r]; return !e ? [] : e.boards ? Object.entries(e.boards) : [[r, e]]; });
  const inside = (a, b) => a.lon[0] >= b.lon[0] && a.lon[1] <= b.lon[1] && a.lat[0] >= b.lat[0] && a.lat[1] <= b.lat[1];
  return all.filter(([n, b], i) => all.findIndex(([m]) => m === n) === i && !all.some(([m, c]) => m !== n && inside(b, c) && !(inside(c, b) && m > n)));
}

// pack: { meta: pack.json, cities, roads, factions, officers } as parsed (missing files undefined).
// opts.regions: the official extension regions open to packs (assets/ai/sandtable/regions/index.json): { name: { lon: [w, e], lat: [s, n] } }
// for a region that is one board of its name, or { name: { boards: { board: { lon, lat }, … } } } for one opened as several boards
// together (japan: the north strip and the east of the table to 46°N, so the table stays one rectangle; regionBoards).
// Returns { data, errors }: data is null when anything is wrong (the game then never starts on half a pack).
export function mergePack(base, pack, opts = {}) {
  const errors = [], err = (where, msg) => errors.push(`${where}：${msg}`);
  const d = ensureEquipmentCatalog(structuredClone(base));
  if (pack.rules && typeof pack.rules === 'object') Object.assign(d.rules, pack.rules);
  const meta = pack?.meta;
  if (!meta || typeof meta !== 'object') return { data: null, errors: ['pack.json：缺少或不是 JSON 对象'] };
  let terrainLayout;
  if (pack['terrain-layout'] !== undefined) {
    if (meta.id !== CITY_LAYOUT_PACK) err('terrain-layout.json', `仅「${CITY_LAYOUT_PACK}」支持地物布置`);
    else {
      try { terrainLayout = normalizeTerrainLayout(pack['terrain-layout']); }
      catch (error) { err('terrain-layout.json', error.message); }
    }
  }
  for (const k of Object.keys(meta)) if (!META.has(k)) err('pack.json', `不认识的字段 ${k}`);
  if (!SLUG.test(meta.id ?? '')) err('pack.json', 'id 只能用小写字母、数字和 -，以字母或数字开头，最长 40');
  if (!SAFE_NAME.test(meta.name ?? '')) err('pack.json', 'name 必填，1–12 字，不能含 < > & " \' ` \\');
  if (!VERSION.test(meta.version ?? '')) err('pack.json', 'version 写成 主.次 或 主.次.修，例如 1.0.0');
  if (meta.author != null && !SAFE_TEXT.test(meta.author)) err('pack.json', 'author 含不允许的字符');
  if (meta.description != null && !SAFE_TEXT.test(meta.description)) err('pack.json', 'description 含不允许的字符或超过 200 字');
  if (meta.game !== PACK_FORMAT) err('pack.json', `game 应为 ${PACK_FORMAT}（本体数据包格式版本）`);
  const regions = meta.regions ?? [];
  if (!Array.isArray(regions) || regions.some((r) => typeof r !== 'string')) err('pack.json', 'regions 应为地块名的数组');
  else for (const r of regions) if (!opts.regions?.[r]) err('pack.json', `regions 里的「${r}」不是已开放的官方扩展地块`);
  const boards = Array.isArray(regions) ? regionBoards(regions, opts.regions) : [];
  const boxes = [BASE_BOX, ...boards.map(([, b]) => b)];

  const list = (file, v, shape) => {
    if (v == null) return shape === 'object' ? {} : [];
    if (shape === 'object' ? (typeof v !== 'object' || Array.isArray(v)) : !Array.isArray(v)) { err(file, shape === 'object' ? '应为 JSON 对象' : '应为 JSON 数组'); return shape === 'object' ? {} : []; }
    return v;
  };
  const citiesFile = list('cities.json', pack.cities, 'object'), officersFile = list('officers.json', pack.officers, 'object'), equipFile = list('equipment.json', pack.equipment, 'object');
  for (const k of Object.keys(citiesFile)) if (!['add', 'edit'].includes(k)) err('cities.json', `只能有 add 和 edit，不认识 ${k}`);
  for (const k of Object.keys(officersFile)) if (!['add', 'edit'].includes(k)) err('officers.json', `只能有 add 和 edit，不认识 ${k}`);
  for (const k of Object.keys(equipFile)) if (!['add', 'edit'].includes(k)) err('equipment.json', `只能有 add 和 edit，不认识 ${k}`);
  const addCities = list('cities.json add', citiesFile.add), editCities = list('cities.json edit', citiesFile.edit);
  const addOfficers = list('officers.json add', officersFile.add), editOfficers = list('officers.json edit', officersFile.edit);
  const addEquips = list('equipment.json add', equipFile.add), editEquips = list('equipment.json edit', equipFile.edit);
  const factionFile = Array.isArray(pack.factions) ? { add: pack.factions } : list('factions.json', pack.factions, 'object');
  const addFactions = list('factions.json add', factionFile.add), editFactions = list('factions.json edit', factionFile.edit);
  for (const k of Object.keys(factionFile)) if (!['add', 'edit'].includes(k)) err('factions.json', `不认识的字段 ${k}`);
  const roadFile = Array.isArray(pack.roads) ? { add: pack.roads } : list('roads.json', pack.roads, 'object');
  for (const k of Object.keys(roadFile)) if (!['add', 'remove', 'replace'].includes(k)) err('roads.json', `不认识的字段 ${k}`);
  const addRoads = list('roads.json add', roadFile.add), removeRoads = list('roads.json remove', roadFile.remove), replaceRoads = list('roads.json replace', roadFile.replace);
  const unknown = (where, o, allowed) => { for (const k of Object.keys(o)) if (!allowed.has(k)) err(where, `不认识的字段 ${k}`); };
  const isObj = (o) => o && typeof o === 'object' && !Array.isArray(o);
  const nums = (where, o, spec) => {
    for (const [k, [lo, hi]] of Object.entries(spec)) if (o[k] !== undefined && !(Number.isInteger(o[k]) && o[k] >= lo && o[k] <= hi)) err(where, `${k} 应为 ${lo}–${hi} 的整数`);
  };
  const validateTerrain = (where, terrain) => {
    if (terrain == null) return;
    const terrainKeys = new Set(['flat_radius', 'blend_radius', 'clear_mountains', 'ground_fill']);
    if (!isObj(terrain)) { err(where, 'terrain 应为地形调整对象'); return; }
    unknown(`${where} terrain`, terrain, terrainKeys);
    if ((terrain.flat_radius === undefined) !== (terrain.blend_radius === undefined)) {
      err(where, 'terrain.flat_radius 和 terrain.blend_radius 必须同时填写');
    }
    for (const k of ['flat_radius', 'blend_radius']) {
      if (terrain[k] !== undefined && (typeof terrain[k] !== 'number' || !Number.isFinite(terrain[k]) || terrain[k] < 0.1 || terrain[k] > 2)) {
        err(where, `terrain.${k} 应为 0.1–2 的数字`);
      }
    }
    if (terrain.clear_mountains !== undefined && typeof terrain.clear_mountains !== 'boolean') err(where, 'terrain.clear_mountains 应为 true 或 false');
    if (terrain.ground_fill !== undefined && (terrain.flat_radius === undefined || terrain.blend_radius === undefined)) {
      err(where, 'terrain.ground_fill 需要 flat_radius 和 blend_radius');
    }
    if (terrain.ground_fill !== undefined && terrain.ground_fill !== 'seasonal') err(where, 'terrain.ground_fill 只能是 seasonal');
  };
  const validateTroops = (where, troops) => {
    if (troops == null) return;
    const how = Object.entries(TROOP_LOOKS).map(([k, v]) => `"${k}": ${v.map((x) => `"${x}"`).join(' / ')}`).join('，');
    if (!isObj(troops) || !Object.keys(troops).length) err(where, `troops 应为 { 兵种: 外观 }，可写 ${how}`);
    else for (const [k, v] of Object.entries(troops)) if (!TROOP_LOOKS[k]?.includes(v)) err(where, `troops 的 "${k}": ${JSON.stringify(v)} 不认识，可写 ${how}`);
  };

  // Troop looks ({ soldier: 'ashigaru', cavalry: 'steppe' }, TROOP_LOOKS) on a new faction or on an officer, new or original.
  const checkTroops = (where, t) => {
    if (t == null) return;
    const how = Object.entries(TROOP_LOOKS).map(([k, v]) => `"${k}": ${v.map((x) => `"${x}"`).join(' / ')}`).join('，');
    if (!isObj(t) || !Object.keys(t).length) err(where, `troops 应为 { 兵种: 外观 }，可写 ${how}`);
    else for (const [k, v] of Object.entries(t)) if (!TROOP_LOOKS[k]?.includes(v)) err(where, `troops 的 "${k}": ${JSON.stringify(v)} 不认识，可写 ${how}`);
  };
  const checkBattleRoster = (where, roster) => {
    if (roster == null) return;
    if (!isObj(roster) || !Array.isArray(roster.field)) {
      err(where, 'battleRoster 应包含 field 十队编成，可选 city 十队编成');
      return;
    }
    for (const key of Object.keys(roster)) if (!['field', 'city', 'originCity'].includes(key)) err(where, `battleRoster 不认识 "${key}"，只能写 field、city 或 originCity`);
    if (roster.originCity != null && (typeof roster.originCity !== 'string'
      || (!cityByName.has(roster.originCity) && !addCities.some((city) => city?.name === roster.originCity)))) {
      err(where, 'battleRoster.originCity 应为有效城市名');
    }
    for (const [mode, units] of Object.entries(roster)) {
      if (mode === 'originCity') continue;
      if (!Array.isArray(units) || units.length !== 10) {
        err(where, `battleRoster.${mode} 应恰好列出 10 个单位`);
        continue;
      }
      for (const unit of units) if (typeof unit !== 'string' || !Object.hasOwn(BATTLE_ROSTER_UNITS, unit)) {
        err(where, `battleRoster.${mode} 包含不认识的单位 ${JSON.stringify(unit)}；可用：${Object.keys(BATTLE_ROSTER_UNITS).join('、')}`);
      }
    }
  };

  // ---------- Names and references ----------
  const nOfficers = base.officers.length, nCities = base.cities.length, nFactions = base.factions.length;
  const originalCityByName = new Map(base.cities.map((c) => [c.name, c.id])), cityByName = new Map(originalCityByName);
  const officerByName = new Map(base.officers.map((o) => [o.name, o.id]));
  const factionByName = new Map(base.factions.map((f) => [f.name, f.id]));
  // A reference is an id (number) or a name (string); `orig` limits it to the original data.
  const ref = (where, what, v, byName, count, { orig = false, origCount = count } = {}) => {
    const id = typeof v === 'number' ? v : byName.get(v);
    if (!Number.isInteger(id) || id < 0 || id >= (orig ? origCount : count) || (what === '势力' && id === NONE)) { err(where, `${what}「${v}」不存在${orig ? '于原版' : ''}`); return null; }
    return id;
  };

  // A pack may rename or move an original city for this merged game only; the base data remains untouched.
  const editCityIds = [];
  editCities.forEach((c, i) => {
    const where = `cities.json edit[${i}]${c?.city != null ? ` ${c.city}` : ''}`;
    if (!isObj(c)) { editCityIds.push(null); return err(where, '应为 JSON 对象'); }
    unknown(where, c, CITY_EDIT); nums(where, c, CITY_NUM);
    validateTerrain(where, c.terrain);
    const id = c.city == null ? (err(where, 'city 必填'), null) : ref(where, '城', c.city, originalCityByName, nCities, { orig: true, origCount: nCities });
    editCityIds.push(id);
    if (id == null) return;
    const rec = d.cities[id];
    if (c.name !== undefined) {
      if (!SAFE_NAME.test(c.name)) err(where, 'name 应为 1–12 字且不能含 < > & " \' ` \\');
      else rec.name = c.name;
    }
    if (('lon' in c) !== ('lat' in c)) err(where, 'lon、lat 必须同时填写');
    else if (c.lon !== undefined) {
      if (typeof c.lon !== 'number' || typeof c.lat !== 'number' || !Number.isFinite(c.lon) || !Number.isFinite(c.lat)) err(where, 'lon、lat 应为有限数字');
      else if (!boxes.some((b) => c.lon >= b.lon[0] && c.lon <= b.lon[1] && c.lat >= b.lat[0] && c.lat <= b.lat[1])) err(where, `经纬度 ${c.lon}, ${c.lat} 落在原版沙盘${regions.length ? '和所声明地块' : ''}之外`);
      else { rec.lon = c.lon; rec.lat = c.lat; rec.mapEdited = true; }
    }
  });
  const officerCount = nOfficers + addOfficers.length;

  const cityCount = nCities + addCities.length;

  // ---------- Equipment: edit originals, add new ones ----------
  const EQUIP_FIELDS = new Set(['name', 'kind', 'cat', 'atk', 'dfn', 'weight', 'price', 'exclusive', 'rarity', 'searchable', 'special', 'unique', 'rulerOnly', 'effects', 'specialEffect']);
  const EQUIP_EDIT = new Set(['id', ...EQUIP_FIELDS]);
  const EQUIP_KINDS = new Set(['weapon', 'armor']);
  const EQUIP_CATS = new Set(['剑', '刀', '枪', '防具', '法器', '书籍', '名马']);
  const EQUIP_RARITIES = new Set(['B', 'A', 'S']);
  const EQUIP_EFFECTS = new Set(['archerFire', 'archerRange', 'mobility', 'intelligence', 'war', 'virtue', 'virtueSet', 'healFullNextMonth', 'domesticMultiplier', 'experienceMultiplier', 'domesticExperience', 'troopDamageMultiplier', 'cavalryDamageMultiplier', 'monthlyRecruitChance', 'fieldStrategySuccessMultiplier', 'fieldStrategyCostReduction', 'capturedLoyalty', 'strategyDefeatHeal', 'iceRingDoubleDamage']);
  const equipmentExtras = (where, src, rec) => {
    if (src.rarity !== undefined) {
      if (src.rarity == null || EQUIP_RARITIES.has(src.rarity)) rec.rarity = src.rarity;
      else err(where, 'rarity 只能是 B、A、S 或 null');
    }
    for (const key of ['searchable', 'special', 'unique']) if (src[key] !== undefined) {
      if (typeof src[key] === 'boolean') rec[key] = src[key];
      else err(where, `${key} 应为布尔值`);
    }
    if (src.rulerOnly !== undefined) {
      if (typeof src.rulerOnly === 'boolean') rec.rulerOnly = src.rulerOnly;
      else err(where, 'rulerOnly 应为布尔值');
    }
    if (src.specialEffect !== undefined) {
      if (typeof src.specialEffect === 'string' && SAFE_TEXT.test(src.specialEffect)) rec.specialEffect = src.specialEffect;
      else err(where, 'specialEffect 应为不含标记的 0–200 字文本');
    }
    if (src.effects !== undefined) {
      if (!isObj(src.effects)) { err(where, 'effects 应为对象'); return; }
      for (const [key, value] of Object.entries(src.effects)) {
        if (!EQUIP_EFFECTS.has(key)) err(where, `effects 不认识 ${key}`);
        else if (key === 'healFullNextMonth' || key === 'archerFire' || key === 'domesticExperience' || key === 'strategyDefeatHeal' || key === 'iceRingDoubleDamage') {
          if (typeof value !== 'boolean') err(where, `effects.${key} 应为布尔值`); else (rec.effects ??= {})[key] = value;
        } else if (key === 'virtueSet') {
          if (!Number.isInteger(value) || value < 0 || value > 100) err(where, `effects.virtueSet 应为 0–100 的整数`);
          else (rec.effects ??= {})[key] = value;
        } else if (key === 'experienceMultiplier' || key === 'troopDamageMultiplier' || key === 'cavalryDamageMultiplier' || key === 'fieldStrategySuccessMultiplier') {
          if (!Number.isFinite(value) || value < 1 || value > 5) err(where, `effects.${key} 应为 1–5 的倍数`);
          else (rec.effects ??= {})[key] = value;
        } else if (!Number.isInteger(value) || value < 0 || value > 99) err(where, `effects.${key} 应为 0–99 的整数`);
        else (rec.effects ??= {})[key] = value;
      }
    }
  };
  const nEquipBase = d.equipment.length;
  editEquips.forEach((e, i) => {
    const where = `equipment.json edit[${i}]${e?.id != null ? ` id=${e.id}` : ''}`;
    if (!isObj(e)) return err(where, '应为 JSON 对象');
    if (e.id == null) return err(where, 'id 必填：原版装备编号');
    if (!Number.isInteger(e.id) || e.id < 0 || e.id >= nEquipBase) return err(where, `id ${e.id} 超出原版范围 0–${nEquipBase - 1}`);
    unknown(where, e, EQUIP_EDIT);
    const rec = d.equipment[e.id];
    if (e.name !== undefined) { if (!SAFE_NAME.test(e.name)) err(where, 'name 应为 1–12 字'); else rec.name = e.name; }
    if (e.kind !== undefined) { if (!EQUIP_KINDS.has(e.kind)) err(where, 'kind 只能是 weapon 或 armor'); else rec.kind = e.kind; }
    if (e.cat !== undefined) { if (!EQUIP_CATS.has(e.cat)) err(where, 'cat 应为 剑/刀/枪/防具/法器/书籍/名马'); else rec.cat = e.cat; }
    if (e.atk !== undefined) { if (!Number.isInteger(e.atk) || e.atk < 0 || e.atk > 99) err(where, 'atk 应为 0–99'); else rec.atk = e.atk; }
    if (e.dfn !== undefined) { if (!Number.isInteger(e.dfn) || e.dfn < 0 || e.dfn > 99) err(where, 'dfn 应为 0–99'); else rec.dfn = e.dfn; }
    if (e.weight !== undefined) { if (!Number.isInteger(e.weight) || e.weight < 0 || e.weight > 99) err(where, 'weight 应为 0–99'); else rec.weight = e.weight; }
    if (e.price !== undefined) { if (!Number.isInteger(e.price) || e.price < 0 || e.price > 9999) err(where, 'price 应为 0–9999'); else rec.price = e.price; }
    equipmentExtras(where, e, rec);
    if (e.exclusive !== undefined) {
      const ex = typeof e.exclusive === 'number' ? e.exclusive : (officerByName.get(e.exclusive) ?? -1);
      if (!Number.isInteger(ex) || ex < 0 || ex >= officerCount) err(where, 'exclusive 应为武将 id 或名字');
      else rec.exclusive = ex;
    }
  });
  addEquips.forEach((e, i) => {
    const where = `equipment.json add[${i}]${e?.name ? ` ${e.name}` : ''}`;
    if (!isObj(e)) return err(where, '应为 JSON 对象');
    unknown(where, e, EQUIP_FIELDS);
    if (!SAFE_NAME.test(e.name ?? '')) err(where, 'name 必填，1–12 字');
    if (!EQUIP_KINDS.has(e.kind)) err(where, 'kind 必填，只能是 weapon 或 armor');
    if (!EQUIP_CATS.has(e.cat)) err(where, 'cat 必填，应为 剑/刀/枪/防具/法器/书籍/名马');
    if (!Number.isInteger(e.atk) || e.atk < 0 || e.atk > 99) err(where, 'atk 应为 0–99');
    if (!Number.isInteger(e.dfn) || e.dfn < 0 || e.dfn > 99) err(where, 'dfn 应为 0–99');
    if (!Number.isInteger(e.weight) || e.weight < 0 || e.weight > 99) err(where, 'weight 应为 0–99');
    if (!Number.isInteger(e.price) || e.price < 0 || e.price > 9999) err(where, 'price 应为 0–9999');
    const id = d.equipment.length;
    const rec = { id, name: e.name, kind: e.kind, cat: e.cat, atk: e.atk, dfn: e.dfn, weight: e.weight, price: e.price };
    equipmentExtras(where, e, rec);
    if (e.exclusive !== undefined) {
      const ex = typeof e.exclusive === 'number' ? e.exclusive : (officerByName.get(e.exclusive) ?? -1);
      if (!Number.isInteger(ex) || ex < 0 || ex >= officerCount) err(where, 'exclusive 应为武将 id 或名字');
      else rec.exclusive = ex;
    }
    d.equipment.push(rec);
  });
  const weapons = d.equipment.filter((e) => e.kind === 'weapon'), armors = d.equipment.filter((e) => e.kind !== 'weapon');
  OFFICER_NUM.weapon = [0, Math.max(0, ...weapons.map((e) => e.id))];
  OFFICER_NUM.armor = [0, Math.max(0, armors.length - 1)];

  cityByName.clear();
  for (const c of d.cities) {
    if (cityByName.has(c.name)) err('cities.json edit', `城名「${c.name}」重复`);
    else cityByName.set(c.name, c.id);
  }

  // ---------- Factions: the 7 originals, a placeholder at NONE, then the pack's from 8 ----------
  addFactions.forEach((f, i) => {
    const where = `factions.json [${i}]${f?.name ? ` ${f.name}` : ''}`;
    if (!isObj(f)) return err(where, '应为 JSON 对象');
    unknown(where, f, FACTION_ADD);
    if (!SAFE_NAME.test(f.name ?? '')) err(where, 'name 必填，1–12 字，不能含 < > & " \' ` \\');
    else if (factionByName.has(f.name)) err(where, `势力名「${f.name}」重复`);
    else factionByName.set(f.name, FIRST_MOD_FACTION + i);
    if (!isObj(f.colors) || !COLOR.test(f.colors.flag ?? '') || !COLOR.test(f.colors.land ?? '')) err(where, 'colors 应为 { "flag": "#rrggbb", "land": "#rrggbb" }（旗帜色、领地色）');
    checkTroops(where, f.troops);
    checkBattleRoster(where, f.battleRoster);
  });
  const factionCount = Math.max(nFactions, FIRST_MOD_FACTION + addFactions.length);
  const factionRef = (where, v) => (v == null ? NONE : ref(where, '势力', v, factionByName, factionCount, {}));

  // ---------- Officers: new ones after the 237 ----------
  const newOfficers = [];
  addOfficers.forEach((o, i) => {
    const id = nOfficers + i, where = `officers.json add[${i}]${o?.name ? ` ${o.name}` : ''}`;
    if (!isObj(o)) { err(where, '应为 JSON 对象'); newOfficers.push(null); return; }
    unknown(where, o, OFFICER_ADD);
    validateTroops(where, o.troops);
    if (!SAFE_NAME.test(o.name ?? '')) err(where, 'name 必填，1–12 字，不能含 < > & " \' ` \\');
    else if (officerByName.has(o.name)) err(where, `武将名「${o.name}」与已有武将重复`);
    else officerByName.set(o.name, id);
    newOfficers.push(o);
  });
  const officerRef = (where, v, orig) => ref(where, '武将', v, officerByName, officerCount, { orig, origCount: nOfficers });

  // ---------- Cities: new ones after the 30 ----------
  addCities.forEach((c, i) => {
    const id = nCities + i, where = `cities.json add[${i}]${c?.name ? ` ${c.name}` : ''}`;
    if (!isObj(c)) return err(where, '应为 JSON 对象');
    if (!SAFE_NAME.test(c.name ?? '')) err(where, 'name 必填，1–12 字，不能含 < > & " \' ` \\');
    else if (cityByName.has(c.name)) err(where, `城名「${c.name}」重复`);
    else cityByName.set(c.name, id);
  });
  const cityRef = (where, v, orig) => ref(where, '城', v, cityByName, cityCount, { orig, origCount: nCities });

  // Factions into the data (their rulers and lists are checked once officers and cities are placed).
  if (addFactions.length) {
    d.factions.push({ id: NONE, name: '', ruler: null, placeholder: true });
    addFactions.forEach((f, i) => {
      const id = FIRST_MOD_FACTION + i, where = `factions.json [${i}] ${f?.name ?? ''}`;
      if (!isObj(f)) return;
      const like = f.like == null ? null : ref(where, '势力', f.like, factionByName, nFactions, { orig: true, origCount: nFactions });
      if (f.like == null) err(where, 'like 必填：借用哪个原版势力的 AI 参数（0–6 或君主名）');
      d.factions.push({
        id, name: f.name, ruler: null, like: like ?? 0, colors: { flag: f.colors?.flag, land: f.colors?.land },
        ...(f.troops === undefined ? {} : { troops: structuredClone(f.troops) }),
        ...(f.battleRoster === undefined ? {} : { battleRoster: structuredClone(f.battleRoster) }),
      });
      const L = like ?? 0;
      if (f.name === '张角') {
        for (const row of d.rules.turn_orders) {
          const sjIdx = row.indexOf(3);
          if (sjIdx >= 0) row.splice(sjIdx + 1, 0, id);
          else row.push(id);
        }
      } else {
        for (const row of d.rules.turn_orders) row.push(id); // after the originals, by number (design §5.2)
      }
      for (const e of base.rules.ai_dispatch) if (e.faction_id === L) d.rules.ai_dispatch.push({ ...structuredClone(e), faction_id: id });
      const th = d.rules.ai_domestic.faction_development_threshold_out_of_80; th[NONE] ??= 0; th[id] = th[L];
    });
  }


  // `like` is retained for older packs as a data template; new packs can provide every stat directly.
  newOfficers.forEach((o, i) => {
    const id = nOfficers + i, where = `officers.json add[${i}]${o?.name ? ` ${o.name}` : ''}`;
    if (!o) { d.officers.push({ ...structuredClone(base.officers[0]), id, name: `#${id}`, art: 0 }); return; }
    nums(where, o, { ...OFFICER_NUM, ...ART_NUM, ...BIRTH_NUM });
    const like = o.like == null ? null : officerRef(where, o.like, true);
    const L = like == null ? null : base.officers[like], appear = o.appear ?? 'initial';
    if (o.like == null) for (const k of ['hp', 'war', 'int', 'loyalty', 'virtue', 'exp', 'soldiers', 'level', 'death', 'gender'])
      if (o[k] === undefined) err(where, `${k} 必填：未使用 like 属性模板时需显式提供`);
    if (!['initial', 'search', 'join', 'automatic_faction', 'hidden', 'ronin'].includes(appear)) err(where, 'appear 只能是 initial、search、automatic_faction（旧别名 join）、hidden 或 ronin');
    if (o.army != null && !['平', '山', '水'].includes(o.army)) err(where, 'army 只能是 平、山、水');
    if (o.look != null && !Object.hasOwn(HEROINE_LOOKS, o.look)) err(where, `look ${JSON.stringify(o.look)} 不认识，可写 ${Object.keys(HEROINE_LOOKS).map((k) => `"${k}"`).join(' / ')}`);
    const pick = (k) => (o[k] !== undefined ? o[k] : L?.[k]);
    let gear;
    if (o.gear !== undefined) {
      const valid = Array.isArray(o.gear) && o.gear.length === 2
        && o.gear.every((eq) => eq === null || (Number.isInteger(eq) && eq >= 0 && eq < d.equipment.length));
      if (!valid) err(where, 'gear 应为 [武器装备编号, 防具装备编号]，每项为有效装备编号或 null');
      else if (o.gear[0] != null && d.equipment[o.gear[0]].kind !== 'weapon') err(where, 'gear 第1项必须是武器');
      else if (o.gear[1] != null && d.equipment[o.gear[1]].kind === 'weapon') err(where, 'gear 第2项必须是防具');
      else gear = [...o.gear];
    }
    const rec = {
      id, name: o.name, jp: o.name, hp: pick('hp'), war: pick('war'), int: pick('int'), loyalty: pick('loyalty'), virtue: pick('virtue'), exp: pick('exp'),
      soldiers: pick('soldiers'), weapon: o.weapon ?? 1, armor: o.armor ?? 2, level: pick('level'), army: o.army ?? '平',
      appear: { initial: 'initial', search: 'search_city', join: 'automatic_faction', automatic_faction: 'automatic_faction', hidden: 'hidden', ronin: 'ronin' }[appear] ?? 'initial',
      year: o.year ?? 189, city: null, faction: null, death: pick('death'), gender: o.gender ?? L?.gender,
      birth: o.birth ?? L?.birth, fictional: o.fictional ?? false, portrait: L?.portrait, profile: L?.profile, art: o.art ?? id, mod: true,
    };
    if (gear) rec.gear = gear;
    if (o.troops !== undefined) rec.troops = structuredClone(o.troops);
    if (Object.hasOwn(HEROINE_LOOKS, o.look ?? '')) rec.look = o.look; // looks only: no rule reads it
    checkTroops(where, o.troops); if (isObj(o.troops)) rec.troops = { ...o.troops }; // the squads he leads, looks only too
    if (rec.death < rec.year) err(where, `death（${rec.death}）早于登场年 year（${rec.year}）`);
    if (appear === 'join' || appear === 'automatic_faction') { if (o.city != null) err(where, `appear 为 ${appear} 时不写 city：他出仕到势力君主所在城`); rec.faction = factionRef(where, o.faction ?? null); if (o.faction == null) err(where, `appear 为 ${appear} 时 faction 必填`); }
    else if (appear === 'hidden') {
      if (o.city != null || o.faction != null) err(where, 'appear 为 hidden 时不写 city 或 faction');
    } else { if (o.faction != null) err(where, 'faction 只用于 appear 为 join；开局所属由所在城决定'); rec.city = o.city == null ? (err(where, 'city 必填'), null) : cityRef(where, o.city); }
    d.officers.push(rec);
  });

  const bioFile = list('officer-biographies.json', pack['officer-biographies'], 'object');
  const officerBiographies = {};
  for (const [key, text] of Object.entries(bioFile)) {
    const id = Number(key);
    if (!/^\d+$/.test(key) || !Number.isInteger(id) || id < nOfficers || id > PACK_OFFICER_BIO_MAX) {
      err('officer-biographies.json', `键「${key}」应为数据包武将的 ID（${nOfficers}–${PACK_OFFICER_BIO_MAX} 的整数）`);
    } else if (id >= d.officers.length) {
      err('officer-biographies.json', `武将 ${id} 不在本数据包中`);
    } else if (typeof text !== 'string' || !text.trim()) {
      err('officer-biographies.json', `武将 ${id} 的生平应为非空文本`);
    } else if (!SAFE_TEXT.test(text)) {
      err('officer-biographies.json', `武将 ${id} 的生平含不允许的字符`);
    } else {
      officerBiographies[id] = text.trim();
    }
  }
  d.officerBiographies = officerBiographies;

  // New cities borrow the map and formations from `like`; battlefield facilities follow each city's own facilities.
  addCities.forEach((c, i) => {
    const id = nCities + i, where = `cities.json add[${i}]${c?.name ? ` ${c.name}` : ''}`;
    if (!isObj(c)) { d.cities.push({ ...structuredClone(base.cities[0]), id, name: `#${id}`, faction: NONE, officers: [], roads: [] }); return; }
    unknown(where, c, CITY_ADD); nums(where, c, CITY_NUM);
    const like = c.like == null ? (err(where, 'like 必填：借用哪座原版城的战争地图、布阵和村庄'), 0) : (cityRef(where, c.like, true) ?? 0);
    const L = base.cities[like];
    if (!(typeof c.lon === 'number' && typeof c.lat === 'number')) err(where, 'lon、lat 必填（治所经纬度）');
    else if (!boxes.some((b) => c.lon >= b.lon[0] && c.lon <= b.lon[1] && c.lat >= b.lat[0] && c.lat <= b.lat[1])) err(where, `经纬度 ${c.lon}, ${c.lat} 落在原版沙盘${regions.length ? '和所声明地块' : ''}之外`);
    if (!TIERS.includes(c.tier)) err(where, `tier 只能是 ${TIERS.join(' / ')}`);
    if (c.style != null && !STYLES.includes(c.style)) err(where, `style 只能是 ${STYLES.join(' / ')} 或不写（han）`);
    if (c.seat != null && !SAFE_TEXT.test(c.seat)) err(where, 'seat 含不允许的字符');
    if (c.calamity != null) {
      const calamities = Array.isArray(c.calamity) ? c.calamity : [c.calamity];
      if (calamities.some((kind) => !['drought', 'flood', 'snow'].includes(kind))) err(where, 'calamity 只能是 drought（旱）、flood（水）、snow（雪）或不写');
      if (new Set(calamities).size !== calamities.length) err(where, 'calamity 不能重复指定同一种灾害');
    }
    if (c.ignore_terrain_conflicts !== undefined && typeof c.ignore_terrain_conflicts !== 'boolean') err(where, 'ignore_terrain_conflicts 应为 true 或 false');
    if (c.ambience !== undefined && (!Array.isArray(c.ambience) || c.ambience.some((kind) => !AMBIENCE.has(kind)) || new Set(c.ambience).size !== c.ambience.length)) {
      err(where, 'ambience 应为不重复的 ocean、wind、valley、stream 标签数组');
    }
    if (c.seasonal_latitude !== undefined && !(Number.isFinite(c.seasonal_latitude) && c.seasonal_latitude >= 0 && c.seasonal_latitude <= 90)) {
      err(where, 'seasonal_latitude 应为 0–90 的数字');
    }
    validateTerrain(where, c.terrain);
    const rec = { ...structuredClone(L), id, name: c.name, faction: factionRef(where, c.faction ?? null), officers: [], roads: [],
      lon: c.lon, lat: c.lat, seat: c.seat ?? c.name, tier: c.tier, like, mod: true };
    if (c.ignore_terrain_conflicts === true) rec.ignoreTerrainConflicts = true;
    delete rec.bank; delete rec.fort;
    delete rec.ambience; delete rec.seasonalLatitude; delete rec.bgm;
    if (Array.isArray(c.ambience)) rec.ambience = [...c.ambience];
    if (c.seasonal_latitude !== undefined) rec.seasonalLatitude = c.seasonal_latitude;
    if (c.terrain !== undefined) rec.terrain = structuredClone(c.terrain);
    if (c.style != null && c.style !== 'han' && STYLES.includes(c.style)) rec.style = c.style;
    for (const k of Object.keys(CITY_NUM)) if (c[k] !== undefined) rec[k] = c[k];
    for (const k of ['facilities', 'rice_rate', 'shop', 'field_shop', 'ai_shop']) if (c[k] !== undefined) rec[k] = structuredClone(c[k]);
    if (c.facilities !== undefined && (!isObj(c.facilities) || Object.keys(c.facilities).some((k) => !['weapons', 'school', 'market', 'hospital'].includes(k) || typeof c.facilities[k] !== 'boolean'))) err(where, 'facilities 应为 { weapons, school, market, hospital } 的 true/false');
    if (c.rice_rate !== undefined && !(Array.isArray(c.rice_rate) && c.rice_rate.length === 2 && c.rice_rate.every((v) => Number.isInteger(v) && v >= 0 && v <= 255))) err(where, 'rice_rate 应为 [卖价, 买价]，0–255');
    for (const k of ['shop', 'field_shop', 'ai_shop']) if (c[k] !== undefined && !(Array.isArray(c[k]) && c[k].every((v) => Number.isInteger(v) && v >= 0 && v < d.equipment.length))) err(where, `${k} 应为装备编号的数组`);
    d.cities.push(rec);
    const map = structuredClone(base.maps[like]);
    d.maps.push(map);
    d.deploy[String(id)] = structuredClone(base.deploy[String(like)]);
    const field = fieldVillages(base, like, rec.facilities, map);
    if (field.missing) err(where, `没有可放置${field.missing}的战场平地`);
    d.villages[String(id)] = field.villages;
    for (const kind of (Array.isArray(c.calamity) ? c.calamity : c.calamity ? [c.calamity] : [])) {
      (d.rules[`${kind}_cities`] ??= []).push(id); // the original tables keep their cities and order
    }
    if (c.search != null) {
      if (!Array.isArray(c.search)) err(where, 'search 应为武将的数组');
      else d.search_table[String(id)] = c.search.map((v) => officerRef(`${where} search`, v)).filter((v) => v != null);
    }
  });

  // Edits of the original cities' opening state.
  editCities.forEach((c, i) => {
    const where = `cities.json edit[${i}]${c?.city != null ? ` ${c.city}` : ''}`;
    if (!isObj(c)) return;
    const id = editCityIds[i];
    if (id == null) return;
    const rec = d.cities[id];
    for (const k of Object.keys(CITY_NUM)) if (c[k] !== undefined) rec[k] = c[k];
    if ('faction' in c) rec.faction = factionRef(where, c.faction);
    if ('search' in c) {
      if (c.search == null) delete d.search_table[String(id)];
      else if (!Array.isArray(c.search)) err(where, 'search 应为武将的数组或 null');
      else d.search_table[String(id)] = c.search.map((v) => officerRef(`${where} search`, v)).filter((v) => v != null);
    }
    if (c.terrain !== undefined) rec.terrain = structuredClone(c.terrain);
  });

  // Road replacement first drops the old adjacency of each named city; all roads remain undirected.
  const replaced = new Map();
  replaceRoads.forEach((r, i) => {
    const where = `roads.json replace[${i}]`;
    if (!isObj(r)) return err(where, '应为 { "city": "城名", "roads": ["邻城"] }');
    unknown(where, r, new Set(['city', 'roads']));
    const id = r.city == null ? (err(where, 'city 必填'), null) : cityRef(where, r.city);
    if (id == null) return;
    if (replaced.has(id)) return err(where, `${d.cities[id].name} 重复指定`);
    if (!Array.isArray(r.roads)) return err(where, 'roads 应为城市名数组');
    const neighbors = [], seen = new Set();
    for (const v of r.roads) {
      const n = cityRef(where, v);
      if (n == null) continue;
      if (n === id) { err(where, '道路两端是同一座城'); continue; }
      if (seen.has(n)) { err(where, `${d.cities[n].name} 重复`); continue; }
      seen.add(n); neighbors.push(n);
    }
    replaced.set(id, neighbors);
  });
  for (const c of d.cities) c.roads = c.roads.filter((n) => !replaced.has(c.id) && !replaced.has(n));
  const connect = (a, b) => {
    if (!d.cities[a].roads.includes(b)) d.cities[a].roads.push(b);
    if (!d.cities[b].roads.includes(a)) d.cities[b].roads.push(a);
  };
  for (const [a, neighbors] of replaced) for (const b of neighbors) connect(a, b);
  const roadPairs = (items, mode) => items.forEach((r, i) => {
    const where = `roads.json ${mode}[${i}]`;
    if (!Array.isArray(r) || r.length !== 2) return err(where, '每条路写成 ["城A", "城B"]');
    const [a, b] = r.map((v) => cityRef(where, v));
    if (a == null || b == null) return;
    if (a === b) return err(where, '道路两端是同一座城');
    const exists = d.cities[a].roads.includes(b);
    if (mode === 'remove') {
      if (!exists) return err(where, `${d.cities[a].name}–${d.cities[b].name} 没有可删除的路`);
      d.cities[a].roads = d.cities[a].roads.filter((n) => n !== b);
      d.cities[b].roads = d.cities[b].roads.filter((n) => n !== a);
    } else {
      if (exists) return err(where, `${d.cities[a].name}–${d.cities[b].name} 已经有路`);
      connect(a, b);
    }
  });
  roadPairs(removeRoads, 'remove');
  roadPairs(addRoads, 'add');

  // Officers onto their cities: the new initial ones, then any original moved by an edit.
  newOfficers.forEach((o, i) => {
    const rec = d.officers[nOfficers + i];
    if (!o || rec.city == null) return;
    const city = d.cities[rec.city];
    rec.faction = city.faction === NONE ? null : city.faction;
    if (rec.appear === 'initial') {
      city.officers.push(rec.id);
    }
    else if (rec.appear === 'search_city') (d.search_table[String(rec.city)] ??= []).includes(rec.id) || d.search_table[String(rec.city)].push(rec.id);
  });
  editOfficers.forEach((o, i) => {
    const where = `officers.json edit[${i}]${o?.officer != null ? ` ${o.officer}` : ''}`;
    if (!isObj(o)) return err(where, '应为 JSON 对象');
    unknown(where, o, OFFICER_EDIT); nums(where, o, OFFICER_NUM);
    validateTroops(where, o.troops);
    const id = o.officer == null ? (err(where, 'officer 必填'), null) : officerRef(where, o.officer, true);
    if (id == null) return;
    const rec = d.officers[id];
    if (o.gear !== undefined) {
      const validGear = Array.isArray(o.gear) && o.gear.length === 2
        && o.gear.every((eq) => eq === null || (Number.isInteger(eq) && eq >= 0 && eq < d.equipment.length));
      if (!validGear) err(where, 'gear 应为 [武器装备编号, 防具装备编号]，每项为有效装备编号或 null');
      else if (o.gear[0] != null && d.equipment[o.gear[0]].kind !== 'weapon') err(where, 'gear 第1项必须是武器');
      else if (o.gear[1] != null && d.equipment[o.gear[1]].kind === 'weapon') err(where, 'gear 第2项必须是防具');
      else rec.gear = [...o.gear];
    }
    if (o.army != null && !['平', '山', '水'].includes(o.army)) err(where, 'army 只能是 平、山、水');
    const APPEAR_MAP = { initial: 'initial', search: 'search_city', search_city: 'search_city', join: 'automatic_faction', automatic_faction: 'automatic_faction' };
    if (o.appear !== undefined && !APPEAR_MAP[o.appear]) err(where, 'appear 只能是 initial、search（或 search_city）、join（或 automatic_faction）');
    if (o.year !== undefined && (!Number.isInteger(o.year) || o.year < 189 || o.year > 255)) err(where, 'year 应为 189–255 的整数');
    for (const k of Object.keys(OFFICER_NUM)) if (o[k] !== undefined && k !== 'year') rec[k] = o[k];
    if (o.army !== undefined) rec.army = o.army;
    if (o.year !== undefined) rec.year = o.year;
    checkTroops(where, o.troops);
    if (o.troops !== undefined && isObj(o.troops)) rec.troops = structuredClone(o.troops);

    const newAppear = APPEAR_MAP[o.appear] ?? rec.appear;
    const newCity = o.city !== undefined ? cityRef(where, o.city) : (typeof rec.city === 'number' ? rec.city : cityRef(where, rec.city));
    if (o.city !== undefined && newCity == null) return;

    const oldCityNum = typeof rec.city === 'number' ? rec.city : cityRef(where, rec.city);
    const needMove = (o.appear !== undefined && APPEAR_MAP[o.appear] !== rec.appear) || (o.city !== undefined && newCity !== oldCityNum);

    if (needMove) {
      if (rec.appear === 'initial' && oldCityNum != null) {
        const from = d.cities[oldCityNum];
        if (from) from.officers = from.officers.filter((x) => x !== id);
      } else if (rec.appear === 'search_city' && oldCityNum != null) {
        const tbl = d.search_table[String(oldCityNum)];
        if (tbl) {
          const idx = tbl.indexOf(id);
          if (idx >= 0) {
            tbl.splice(idx, 1);
            if (!tbl.length) delete d.search_table[String(oldCityNum)];
          }
        }
      }
      if (newAppear === 'initial') {
        if (newCity == null) err(where, `appear 为 initial 的武将 city 必填`);
        else {
          d.cities[newCity].officers.push(id);
          rec.city = newCity;
          rec.faction = d.cities[newCity].faction === NONE ? null : d.cities[newCity].faction;
        }
      } else if (newAppear === 'search_city') {
        if (newCity == null) err(where, `appear 为 search_city 的武将 city 必填`);
        else {
          (d.search_table[String(newCity)] ??= []).push(id);
          rec.city = newCity;
          rec.faction = d.cities[newCity].faction === NONE ? null : d.cities[newCity].faction;
        }
      } else if (newAppear === 'automatic_faction') {
        rec.city = null;
      }
      rec.appear = newAppear;
      if (o.governor && newAppear === 'initial' && newCity != null) {
        d.cities[newCity].officers = [id, ...d.cities[newCity].officers.filter((x) => x !== id)];
      }
    } else if (o.city !== undefined && newCity != null) {
      rec.city = newCity;
      rec.faction = d.cities[newCity].faction === NONE ? null : d.cities[newCity].faction;
    }
  });
  // ---------- Faction lists and rulers ----------
  const crowned = new Set(base.factions.map((x) => x.ruler));
  addFactions.forEach((f, i) => {
    const id = FIRST_MOD_FACTION + i, where = `factions.json [${i}]${f?.name ? ` ${f.name}` : ''}`;
    if (!isObj(f)) return;
    const ruler = f.ruler == null ? (err(where, 'ruler 必填'), null) : officerRef(where, f.ruler);
    if (ruler != null) {
      const o = d.officers[ruler], c = d.cities.find((x) => x.officers.includes(ruler));
      if (crowned.has(ruler)) err(where, `${o.name} 已是别的势力的君主`);
      crowned.add(ruler);
      if (!c) err(where, `君主 ${o.name} 开局不在任何城中（应为 appear initial 并写 city）`);
      else if (c.faction !== id) err(where, `君主 ${o.name} 所在的${c.name}不属于本势力（在 cities.json 里给它写 faction）`);
      else c.officers = [ruler, ...c.officers.filter((x) => x !== ruler)]; // a ruler leads his own city (game.js crown)
      d.factions[id].ruler = ruler;
    }
    const ids = (k) => (f[k] == null ? [] : Array.isArray(f[k]) ? f[k].map((v) => officerRef(`${where} ${k}`, v)).filter((v) => v != null) : (err(where, `${k} 应为武将的数组`), []));
    d.succession[String(id)] = ids('succession');
    d.join_table[String(id)] = [...ids('join'), ...newOfficers.flatMap((o, k) => (o && d.officers[nOfficers + k].appear === 'automatic_faction' && d.officers[nOfficers + k].faction === id ? [nOfficers + k] : []))];
    const prefer = ids('prefer'); if (prefer.length) d.rules.search_preference[String(id)] = prefer;
  });
  // ---------- Edit original faction rulers and successions ----------
  const allOfficerByName = new Map(d.officers.map((o) => [o.name, o.id]));
  const editOfficerRef = (where, v) => {
    const id = typeof v === 'number' ? v : allOfficerByName.get(v);
    if (!Number.isInteger(id) || id < 0 || id >= d.officers.length) { err(where, `武将${v} 不存在`); return null; }
    return id;
  };
  editFactions.forEach((f, i) => {
    const where = `factions.json edit[${i}]${f?.faction ? ' ' + f.faction : ''}${f?.name ? ' ' + f.name : ''}`;
    if (!isObj(f)) return err(where, '应为 JSON 对象');
    unknown(where, f, FACTION_EDIT);
    const fid = f.faction != null ? ref(where, '势力', f.faction, factionByName, factionCount, { orig: true, origCount: nFactions }) : null;
    if (fid == null || fid >= nFactions) return;
    const fac = d.factions[fid];
    if (f.name != null) { if (!SAFE_NAME.test(f.name)) err(where, 'name 不合法'); else { if (factionByName.has(f.name) && factionByName.get(f.name) !== fid) err(where, `势力名${f.name} 已被占用`); else factionByName.set(f.name, fid); fac.name = f.name; } }
    if (f.ruler != null) {
      const ruler = editOfficerRef(where, f.ruler);
      if (ruler == null) return;
      const c = d.cities.find((x) => x.officers.includes(ruler));
      if (!c) err(where, `君主 ${d.officers[ruler].name} 开局不在任何城中`);
      else if (c.faction !== fid) err(where, `君主 ${d.officers[ruler].name} 所在的${c.name}不属于本势力（在 cities.json 里给它写 faction）`);
      else { c.officers = [ruler, ...c.officers.filter((x) => x !== ruler)]; fac.ruler = ruler; }
    }
    if (f.succession != null) {
      if (!Array.isArray(f.succession)) return err(where, 'succession 应为武将名数组');
      d.succession[String(fid)] = f.succession.map((v) => editOfficerRef(`${where} succession`, v)).filter((v) => v != null);
    }
  });

  // A join officer of an original faction goes onto the end of its queue.
  newOfficers.forEach((o, k) => {
    const rec = d.officers[nOfficers + k];
    if (o && rec.appear === 'automatic_faction' && rec.faction != null && rec.faction < nFactions) (d.join_table[String(rec.faction)] ??= []).push(rec.id);
  });

  // ---------- Whole-map checks ----------
  for (const c of d.cities) {
    if (c.officers.length > (c.officer_limit ?? 10)) err(`城 ${c.name}`, `开局武将 ${c.officers.length} 人，上限 ${c.officer_limit ?? 10}`);
    if (c.faction !== NONE && !c.officers.length) err(`城 ${c.name}`, '有归属却没有武将：开局就会变成无主城');
    if (c.faction === NONE && c.officers.length) err(`城 ${c.name}`, '有武将却没有归属：给它写 faction');
  }
  for (const f of d.factions) if (!f.placeholder && f.ruler != null && !d.cities.some((c) => c.faction === f.id)) err(`势力 ${f.name}`, '开局没有城');
  for (const f of base.factions) {
    const edited = editFactions.some((ef) => ef?.faction === f.name || ef?.name === f.name);
    if (edited) continue;
    const c = d.cities.find((x) => x.officers.includes(f.ruler));
    if (!c || c.faction !== f.id) err(`原版势力 ${f.name}`, `君主不在本势力的城中（他所在的城被改了归属或被挪走）`);
  }
  // Every city reachable by road from every other (an island no army can reach would never fall).
  const seen = new Set([0]), stack = [0];
  while (stack.length) for (const n of d.cities[stack.pop()].roads) if (!seen.has(n)) { seen.add(n); stack.push(n); }
  const cut = d.cities.filter((c) => !seen.has(c.id)).map((c) => c.name);
  if (cut.length) err('roads.json', `这些城与其余的城没有道路相连：${cut.join('、')}`);
  // The Three Kingdoms test board follows user-placed seats, including the 0.43-unit Jiangling–Changsha pair.
  const minCityGap = meta.id === 'three-kingdoms-test' ? 0.4 : MIN_CITY_GAP;
  // Seats apart: a new seat must meet the selected board-unit gap (x is 0.9 per degree of longitude).
  const movedOrAdded = d.cities.filter((c) => c.id >= nCities || c.mapEdited);
  const movedOrAddedIds = new Set(movedOrAdded.map((c) => c.id));
  for (const c of movedOrAdded) for (const o of d.cities) {
    if (o.id === c.id || (movedOrAddedIds.has(o.id) && o.id > c.id) || typeof c.lon !== 'number' || typeof o.lon !== 'number') continue;
    const gap = Math.hypot((c.lon - o.lon) * 0.9, c.lat - o.lat);
    if (gap < minCityGap) err(`城 ${c.name}`, `离${o.name}太近（${gap.toFixed(2)}，至少 ${minCityGap}）`);
  }
  if (errors.length) return { data: null, errors };
  d.pack = { id: meta.id, name: meta.name, version: meta.version, author: meta.author ?? '', regions: [...regions], boards: boards.map(([n]) => n),
    ...(terrainLayout ? { terrainLayout } : {}) };
  return { data: d, errors };
}

// The 主 of a version: records of a pack load while it stays the same (design §5.3).
export const major = (v) => Number(String(v ?? '').split('.')[0]);

// Browser loading: mods/<id>/pack.json and the optional files. fetchJson(url) → parsed or undefined when the file is missing.
export async function readPack(id, fetchJson) {
  if (!SLUG.test(id)) return { errors: [`数据包名「${id}」不对：只能用小写字母、数字和 -`] };
  const dir = `mods/${id}/`, files = {};
  let meta;
  try { meta = await fetchJson(`${dir}pack.json`); } catch { return { errors: [`mods/${id}/pack.json 不是合法的 JSON`] }; }
  if (meta === undefined) return { errors: [`找不到 mods/${id}/pack.json`] };
  const errors = [];
  for (const f of PACK_FILES) {
    try { files[f.replace('.json', '')] = await fetchJson(dir + f); } catch { errors.push(`mods/${id}/${f} 不是合法的 JSON`); }
  }
  if (meta?.id !== id) errors.push(`pack.json 的 id「${meta?.id}」与文件夹名「${id}」不一致`);
  return { pack: { meta, ...files }, errors };
}