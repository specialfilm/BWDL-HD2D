const EXISTING_SPECIAL = new Set([
  '青釭剑', '倚天剑', '七星宝剑', '龙牙刀', '关王刀', '狼牙枪', '蛇矛', '圣者之衣', '龙鳞之铠',
  '秘法书', '火神书', '金装金瓶梅', '从零教你做核弹', '遁甲天书', '方天画戟',
]);
// These legacy specials predate the rarity field; their rank is S, but they remain unsearchable.
const LEGACY_S_RANK_IDS = new Set([5, 6, 7, 14, 15, 22, 23, 30, 31, 32, 33, 34, 35, 36]);
const NON_SELLABLE_IDS = new Set([5, 6, 7, 14, 15, 22, 23, ...Array.from({ length: 37 }, (_, i) => i + 30)]);

const BOOK_EFFECTS = {
  '秘法书': '智力+10；可使用全部计略',
  '火神书': '火计、劫火、火箭效果翻倍',
  '金装金瓶梅': '智力设为255；体力上限+10（体力满时当前体力也+10）',
  '从零教你做核弹': '智力设为255；武力+10',
  '遁甲天书': '智力+10；张楚专属书籍，可在战场3×3范围释放十六天魔舞',
};

const EFFECT_DESCRIPTIONS = {
  mobility: (value) => `战场武将机动力+${value}`,
  intelligence: (value) => `智力+${value}`,
  war: (value) => `武力+${value}`,
  fieldStrategySuccessMultiplier: (value) => `战场计策成功率×${value}`,
  fieldStrategyCostReduction: (value) => `战场计策机动力消耗−${value}（最低1）`,
  virtue: (value) => `人德+${value}`,
  archerFire: () => '弓兵自动火矢',
  archerRange: () => '弓兵自动远箭',
  healFullNextMonth: () => '装备者下个月体力恢复满',
  domesticMultiplier: (value) => `内政开发、防灾、施舍效果×${value}`,
  experienceMultiplier: (value) => `经验获取×${value}`,
  domesticExperience: () => '成功执行内政后经验+2',
  capturedLoyalty: (value) => `所俘虏武将忠诚度设为${value}`,
  troopDamageMultiplier: (value) => `武将部队伤害+${Math.round((value - 1) * 100)}%`,
  cavalryDamageMultiplier: (value) => `骑兵伤害+${Math.round((value - 1) * 100)}%`,
  virtueSet: (value) => `人德设为${value}`,
  monthlyRecruitChance: (value) => `每月初有${value}%几率使在野/可登用武将自动出仕`,
  strategyDefeatHeal: () => '月神的恩赐：计谋击溃部队时恢复10%兵力',
  iceRingDoubleDamage: () => '寒冰之环造成双倍伤害',
};

const ADDITIONS = [
  { name: '火矢', kind: 'weapon', cat: '剑', atk: 11, dfn: 0, weight: 9, price: 0, rarity: 'A', searchable: true, special: true, effects: { archerFire: true } },
  { name: '长弓', kind: 'weapon', cat: '剑', atk: 11, dfn: 0, weight: 9, price: 0, rarity: 'A', searchable: true, special: true, effects: { archerRange: 6 } },
  { name: '枣红马槊', kind: 'weapon', cat: '枪', atk: 18, dfn: 0, weight: 9, price: 0, rarity: 'A', searchable: true, special: true },
  { name: '金背刀', kind: 'weapon', cat: '刀', atk: 16, dfn: 0, weight: 8, price: 0, rarity: 'A', searchable: true, special: true },
  { name: '骏马', kind: 'armor', cat: '名马', atk: 0, dfn: 10, weight: 10, price: 0, rarity: 'B', searchable: true, special: true, effects: { mobility: 2 } },
  { name: '汗血宝马', kind: 'armor', cat: '名马', atk: 0, dfn: 10, weight: 10, price: 0, rarity: 'B', searchable: true, special: true, effects: { mobility: 2 } },
  { name: '流光铠', kind: 'armor', cat: '防具', atk: 0, dfn: 12, weight: 7, price: 0, rarity: 'A', searchable: true, special: true },
  { name: '流星锤', kind: 'weapon', cat: '剑', atk: 15, dfn: 0, weight: 7, price: 0, rarity: 'A', searchable: true, special: true },
  { name: '狼牙棒', kind: 'weapon', cat: '剑', atk: 15, dfn: 0, weight: 9, price: 0, rarity: 'A', searchable: true, special: true },
  { name: '养由基弓', kind: 'weapon', cat: '剑', atk: 16, dfn: 0, weight: 7, price: 0, rarity: 'S', searchable: true, special: true, unique: true },
  { name: '古锭刀', kind: 'weapon', cat: '刀', atk: 16, dfn: 0, weight: 6, price: 0, rarity: 'S', searchable: true, special: true, unique: true },
  { name: '孟德之书', kind: 'armor', cat: '书籍', atk: 0, dfn: 0, weight: 0, price: 0, rarity: 'S', searchable: true, special: true, unique: true, effects: { intelligence: 10, troopDamageMultiplier: 1.2 } },
  { name: '伤寒杂病论', kind: 'armor', cat: '书籍', atk: 0, dfn: 0, weight: 0, price: 0, rarity: 'A', searchable: true, special: true, unique: true, effects: { healFullNextMonth: true } },
  { name: '青囊书', kind: 'armor', cat: '书籍', atk: 0, dfn: 0, weight: 0, price: 0, rarity: 'A', searchable: true, special: true, unique: true, effects: { healFullNextMonth: true } },
  { name: '荀子', kind: 'armor', cat: '书籍', atk: 0, dfn: 0, weight: 0, price: 0, rarity: 'S', searchable: true, special: true, unique: true, effects: { intelligence: 10, domesticMultiplier: 2 } },
  { name: '孟子', kind: 'armor', cat: '书籍', atk: 0, dfn: 0, weight: 0, price: 0, rarity: 'S', searchable: true, special: true, unique: true, effects: { intelligence: 10, domesticMultiplier: 2 } },
  { name: '道德经', kind: 'armor', cat: '书籍', atk: 0, dfn: 0, weight: 0, price: 0, rarity: 'A', searchable: true, special: true, unique: true, effects: { virtue: 10, domesticExperience: true } },
  { name: '春秋', kind: 'armor', cat: '书籍', atk: 0, dfn: 0, weight: 0, price: 0, rarity: 'S', searchable: true, special: true, unique: true, effects: { intelligence: 10, domesticExperience: true } },
  { name: '绝影', kind: 'armor', cat: '名马', atk: 0, dfn: 12, weight: 10, price: 0, rarity: 'S', searchable: true, special: true, unique: true, effects: { mobility: 3, cavalryDamageMultiplier: 1.2 } },
  { name: '爪黄飞电', kind: 'armor', cat: '名马', atk: 0, dfn: 12, weight: 10, price: 0, rarity: 'S', searchable: true, special: true, unique: true, effects: { mobility: 3, cavalryDamageMultiplier: 1.2 } },
  { name: '的卢', kind: 'armor', cat: '名马', atk: 0, dfn: 12, weight: 10, price: 0, rarity: 'S', searchable: true, special: true, unique: true, effects: { mobility: 3, cavalryDamageMultiplier: 1.2 } },
  { name: '赤兔', kind: 'armor', cat: '名马', atk: 0, dfn: 12, weight: 10, price: 0, rarity: 'S', searchable: true, special: true, unique: true, effects: { mobility: 4, cavalryDamageMultiplier: 1.2 } },
  { sharedId: 59, name: '方天画戟', kind: 'weapon', cat: '枪', atk: 22, dfn: 0, weight: 8, price: 0, rarity: 'S', exclusive: '吕布', special: true, unique: true, searchable: false },
  { name: '玉玺', kind: 'armor', cat: '法器', atk: 0, dfn: 10, weight: 2, price: 1000, rarity: 'S', rulerOnly: true, special: true, unique: true, searchable: false, effects: { virtueSet: 100, monthlyRecruitChance: 50 } },
  { name: '太平要术', kind: 'armor', cat: '法器', atk: 0, dfn: 0, weight: 0, price: 0, rarity: 'S', searchable: false, special: true, unique: true, effects: { intelligence: 10 }, specialEffect: '可使用召雷：消耗10行动点；5格内指定3×3范围，按火计命中率判定，城内免疫，命中后3回合每回合受到一半伤害。' },
  { name: '青藤杖', kind: 'weapon', cat: '剑', atk: 13, dfn: 0, weight: 7, price: 0, rarity: 'S', searchable: false, special: true, unique: true, specialEffect: '白兵战开始时自动获得永久士气向上；该效果不叠加，也不会被再次施放替换。' },
  { name: '斩马刀', kind: 'weapon', cat: '刀', atk: 14, dfn: 0, weight: 7, price: 0, rarity: 'B', searchable: true, special: true },
  { name: '精钢剑', kind: 'weapon', cat: '剑', atk: 14, dfn: 0, weight: 8, price: 0, rarity: 'B', searchable: true, special: true },
  { name: '破甲枪', kind: 'weapon', cat: '枪', atk: 17, dfn: 0, weight: 9, price: 0, rarity: 'B', searchable: true, special: true },
  { name: '锁子甲', kind: 'armor', cat: '防具', atk: 0, dfn: 11, weight: 10, price: 0, rarity: 'B', searchable: true, special: true },
  { sharedId: 67, name: '史记', kind: 'armor', cat: '书籍', atk: 0, dfn: 0, weight: 0, price: 0, rarity: 'S', searchable: true, special: true, unique: true, effects: { intelligence: 5, experienceMultiplier: 2 } },
  { sharedId: 68, name: '大学', kind: 'armor', cat: '书籍', atk: 0, dfn: 0, weight: 0, price: 0, rarity: 'B', searchable: true, special: true, effects: { virtue: 2, intelligence: 5 } },
  { sharedId: 69, name: '诗经', kind: 'armor', cat: '书籍', atk: 0, dfn: 0, weight: 0, price: 0, rarity: 'B', searchable: true, special: true, effects: { virtue: 5, intelligence: 2 } },
];

export function ensureEquipmentCatalog(data) {
  if (!Array.isArray(data?.equipment)) throw Error('Game data is missing its equipment list');
  for (const e of data.equipment) {
    if (e.cat === '铠甲') e.cat = '防具';
    if (Object.hasOwn(BOOK_EFFECTS, e.name)) {
      e.kind = 'armor';
      e.cat = '法器';
      e.weight = 0;
      e.specialEffect = BOOK_EFFECTS[e.name];
    }
    if (e.name === '火神书') e.effects = { ...e.effects, intelligence: 10 };
    if (EXISTING_SPECIAL.has(e.name)) {
      e.special = true;
      e.unique = true;
      e.searchable = false;
    }
    if (LEGACY_S_RANK_IDS.has(e.id)) e.rarity = 'S';
  }
  for (const spec of ADDITIONS) {
    const { sharedId, ...item } = spec;
    const existing = sharedId == null
      ? data.equipment.find((e) => e.name === item.name)
      : data.equipment[sharedId];
    const searchable = { ...item, searchRarity: item.rarity };
    if (existing) {
      if (sharedId != null && existing.name !== item.name) throw Error(`Equipment #${sharedId} is already ${existing.name}`);
      Object.assign(existing, searchable);
    } else {
      if (sharedId != null && data.equipment.length !== sharedId) throw Error(`Equipment #${sharedId} is unavailable for ${item.name}`);
      data.equipment.push({ id: data.equipment.length, ...searchable });
    }
  }
  for (const id of NON_SELLABLE_IDS) if (data.equipment[id]) data.equipment[id].special = true;
  return data;
}

export function equipmentDescription(item) {
  if (!item) return '';
  const parts = [];
  const value = item.kind === 'weapon' ? item.atk : item.dfn;
  if (value > 0) parts.push(`${item.kind === 'weapon' ? '攻击' : '防御'}${value}`);
  if (item.weight != null) parts.push(`重量${item.weight}`);
  for (const [key, amount] of Object.entries(item.effects || {})) {
    if (!amount) continue;
    const describe = EFFECT_DESCRIPTIONS[key];
    if (describe) parts.push(describe(amount));
  }
  if (item.specialEffect) parts.push(item.specialEffect);
  if (item.rulerOnly) parts.push('仅限君主装备');
  return parts.join(' · ');
}

export const EQUIPMENT_ADDITIONS = ADDITIONS;
