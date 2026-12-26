// Save editor rules (save-editor.html): which fields of a record can be changed and to what range. The ranges are
// the ones the game itself keeps (stats as in game-data.json, nonnegative city stores, 2000 soldiers per officer), so an
// edited record never holds a value the rules cannot produce; the original's overflows (兵力溢出 and the like) stay out.
// Only plain numbers are edited: who serves where, rulers and status are left alone, as changing them would have to
// keep cities[].officers, factions[].ruler and the officer's status in step.
// Editing 体力 changes current 体力. Its cap stays at least the ROM template's value; raising current 体力 above
// that cap raises it as needed, and equipment bonuses are applied by game.js maxHp.
import {
  DEAD, SPECIAL_WEAPON_IDS, SECRET_BOOK_ID, FIRE_GOD_BOOK_ID, GOLDEN_PLUM_ID,
  NUCLEAR_MANUAL_ID, DEMON_DANCE_ID, maxHp, data, packMismatch, setWeapon, setSpecialEquipmentOwner, equipmentSlots, setEquipmentSlots,
  clearSpecialEquipmentOwner,
} from './game.js';
import { OFFICER_NUM } from './pack.js';

// 体力 as the editor shows and compares it: current / cap, so a change to either one counts.
export const hpText = (o) => `${o.hp}/${maxHp(o)}`;

export const OFFICER_FIELDS = [
  ['war', '武力', 1, 99], ['int', '智', 1, 255], ['virtue', '人德', 1, 99], ['hp', '体力', 1, 99], ['loyalty', '忠诚', 0, 100],
  ['level', '等级', 1, 8], ['exp', '经验', 0, 49999], ['soldiers', '兵数', 0, 2000], ['weapon', '武器', 0, Math.max(...SPECIAL_WEAPON_IDS)], ['armor', '防具', 0, 7],
];
// A pack's 100 ceiling applies to 武力、人德、体力; 智力 stays editable to 255 in the record editor.
// Read when called, as the pack loads after this module.
const PACK_STATS = ['war', 'virtue', 'hp'];
export const officerFields = () => (data()?.pack
  ? OFFICER_FIELDS.map((f) => (PACK_STATS.includes(f[0]) ? [f[0], f[1], f[2], OFFICER_NUM[f[0]][1]] : f)) : OFFICER_FIELDS);
export const CITY_FIELDS = [
  ['gold', '金', 0, Number.MAX_SAFE_INTEGER], ['rice', '米', 0, Number.MAX_SAFE_INTEGER], ['pop', '人口', 0, 9999], ['reserve', '后备兵', 0, 9999],
  ['land', '土地', 0, 999], ['industry', '产业', 0, 999], ['disaster', '防灾', 0, 99], ['gov', '统治', 0, 99], ['treasure', '宝', 0, 99],
];
export const ALLIANCE_MAX = 12; // months, as 同盟 sets it
export const BOOKS_MAX = 100;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v))));
const field = (list, key) => list.find(([k]) => k === key);
const weaponMax = () => Math.max(...SPECIAL_WEAPON_IDS, ...(data()?.equipment ?? []).filter((e) => e.kind === 'weapon').map((e) => e.id));
const EQUIPMENT_CATEGORIES = ['刀', '剑', '枪', '防具', '书籍', '名马', '法器'];
const RARITY_ORDER = { standard: 0, B: 1, A: 2, S: 3 };
export function equipmentGroups(equipment) {
  const groups = new Map(EQUIPMENT_CATEGORIES.map((category) => [category, []]));
  for (const e of equipment) {
    const category = e.cat === '铠甲' ? '防具' : (e.cat || (e.kind === 'weapon' ? '其他武器' : '防具'));
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(e);
  }
  return [...groups].filter(([, items]) => items.length).map(([category, items]) => ({
    label: `${category}类`, kind: items[0].kind === 'weapon' ? 'weapon' : 'armor',
    items: [...items].sort((a, b) => (RARITY_ORDER[a.rarity || 'standard'] ?? 4) - (RARITY_ORDER[b.rarity || 'standard'] ?? 4)
      || a.id - b.id),
  }));
}
export const weaponGroups = (equipment) => equipmentGroups(equipment).filter(({ kind }) => kind === 'weapon');

export function setEditorEquipment(g, id, eq) {
  const o = g?.officers?.[id], e = data()?.equipment[eq];
  if (!o || !Number.isInteger(eq) || !e) return null;
  const kind = e.kind === 'weapon' ? 'weapon' : 'armor', slots = equipmentSlots(o);
  const at = slots.findIndex((item) => item != null && (data().equipment[item]?.kind === 'weapon' ? 'weapon' : 'armor') === kind);
  const slot = at >= 0 ? at : slots.findIndex((item) => item == null);
  if (slot < 0) return null;
  if (slots[slot] != null && slots[slot] !== eq) clearSpecialEquipmentOwner(g, slots[slot], id);
  slots[slot] = eq;
  setEquipmentSlots(o, slots); setSpecialEquipmentOwner(g, eq, id); g.edited = true;
  return eq;
}

// Each returns the value actually stored, or null when the field cannot be edited there.
export function setOfficer(g, id, key, v) {
  const f = field(officerFields(), key), o = g.officers[id];
  if (!f || !o || !Number.isFinite(Number(v))) return null;
  if (o.status === DEAD && key === 'hp') return null; // a dead officer keeps hp 0
  const value = clamp(v, f[2], key === 'weapon' ? weaponMax() : f[3]);
  if (key === 'weapon' && data()?.equipment[value]?.kind !== 'weapon') return null;
  if (key === 'weapon') setWeapon(g, id, value);
  else o[key] = value;
  if (key === 'hp' && o.hp > maxHp(o, id)) o.maxHp = o.hp;
  g.edited = true;
  return o[key];
}
export function setCity(g, cid, key, v) {
  const f = field(CITY_FIELDS, key), c = g.cities[cid];
  if (!f || !c || !Number.isFinite(Number(v))) return null;
  c[key] = clamp(v, f[2], f[3]); g.edited = true;
  return c[key];
}
export function setBooks(g, v) {
  if (!g || (typeof v !== 'number' && typeof v !== 'string') || (typeof v === 'string' && !v.trim())) return null;
  const books = Number(v);
  if (!Number.isInteger(books) || books < 0 || books > BOOKS_MAX) return null;
  g.books = books; g.edited = true;
  return books;
}
export function setDate(g, year, month) {
  if (!g || [year, month].some((v) => (typeof v !== 'number' && typeof v !== 'string')
    || (typeof v === 'string' && !v.trim()) || !Number.isSafeInteger(Number(v)))) return null;
  year = Number(year); month = Number(month);
  if (year < 189 || month < 1 || month > 12) return null;
  g.year = year; g.month = month - 1; g.edited = true;
  return { year, month };
}
// Alliances are always kept on both sides, as payAlliance and breakAlliance do.
export function setAlliance(g, a, b, v) {
  if (a === b || !g.factions[a] || !g.factions[b] || !Number.isFinite(Number(v))) return null;
  const t = clamp(v, 0, ALLIANCE_MAX);
  g.factions[a].alliance[b] = t; g.factions[b].alliance[a] = t; g.edited = true;
  return t;
}

// A pasted or imported record: enough shape to be a game the editor and the game can open.
export function checkRecord(g) {
  if (!g || typeof g !== 'object') return '不是记录';
  if (!Array.isArray(g.officers) || !Array.isArray(g.cities) || !Array.isArray(g.factions)) return '缺少武将、城市或势力';
  const n = data()?.cities.length ?? 30; // 30, or the pack's count (core/pack.js)
  if (g.cities.length !== n) return `城市数为 ${g.cities.length}，应为 ${n}`;
  const other = packMismatch(g); if (other) return other;
  if (g.cities.some((c) => !Array.isArray(c.officers))) return '城市名册损坏';
  return null;
}

// 原版漏洞 switches kept on the record (g.bugs) and 王莆's owner for the 阿会喃 bug (core/ahuinan.js).
export const BUGS = [['ahuinan', '阿会喃复制（王莆）']];
export function setBug(g, key, on) {
  if (!BUGS.some(([k]) => k === key)) return null;
  if (key === 'ahuinan' && on && data()?.pack) return null; // its table bytes past city 29 are the original's map alone
  g.bugs = { ...(g.bugs ?? {}), [key]: !!on }; g.edited = true;
  return g.bugs[key];
}
export function setPhantomOwner(g, f) {
  f = Number(f);
  if (!g.factions[f] || g.factions[f].ruler == null) return null;
  g.phantom = { ...(g.phantom ?? {}), owner: f }; g.edited = true;
  return f;
}
