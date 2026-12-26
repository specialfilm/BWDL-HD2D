const fs = require('fs');
const path = require('path');

const MOD_DIR = 'c:/temp/hd2dbwdl/threekindoms/hd2d-mvp/mods/three-kingdoms-test';

function readJSON(p) {
  let raw = fs.readFileSync(p, 'utf8');
  if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1);
  return JSON.parse(raw);
}
function writeJSON(p, data) {
  const json = JSON.stringify(data, null, 4);
  fs.writeFileSync(p, json, 'utf8');
  console.log('Wrote:', p);
}

// CORRECT mappings!
// weapon: 装备表完整 id (0-23)
// armor: armorCatalog 数组索引 (0-7)
const EQ = {
  weapon: { '剑': 2, '眉尖刀': 9, '飞剑': 1, '刀': 8, '矛': 16 },
  armor:  { '纶巾': 0, '笼手': 1, '兜': 2, '硬皮': 3, '鹤氅': 4, '甲胄': 5 },
};

// ============ Rebuild officers.json ============
const officers = readJSON(path.join(MOD_DIR, 'officers.json'));

// Remove all previously added entries (they're at the end, from index 263 onwards)
// Let's find how many we added
const BEFORE_ADD_COUNT = 263; // original add count before my additions
officers.add = officers.add.slice(0, BEFORE_ADD_COUNT);
console.log('Trimmed add back to', officers.add.length);

// Remove previously added edit entries for 张楚 张宁 (they're at the end of edit[])
// Actually let's rebuild edit[] from scratch - keep original 83, add 张楚/张宁
officers.edit = officers.edit.slice(0, 83);
console.log('Trimmed edit back to', officers.edit.length);

// Now add correct edit for 张楚 and 张宁
officers.edit.push(
  { officer: '张楚', city: '长沙', soldiers: 500, loyalty: 98, appear: 'initial' },
  { officer: '张宁', city: '长沙', soldiers: 500, loyalty: 97, appear: 'initial' },
);
console.log('Added 张楚/张宁 edits. Edit count:', officers.edit.length);

// Now build new officers with CORRECT mappings
// Template names must be from base game (orig: true in officerRef)
const newOfficers = [
  {
    name: '凌操', hp: 87, war: 82, int: 49, loyalty: 82, virtue: 51,
    exp: 0, soldiers: 0, weapon: EQ.weapon['眉尖刀'], armor: EQ.armor['硬皮'],
    level: 1, army: '水', year: 190, death: 228, gender: 'male',
    city: '建业', appear: 'search', art: 600,
  },
  {
    name: '祢衡', hp: 80, war: 31, int: 90, loyalty: 70, virtue: 78,
    exp: 0, soldiers: 0, weapon: EQ.weapon['飞剑'], armor: EQ.armor['纶巾'],
    level: 1, army: '水', year: 189, death: 205, gender: 'male',
    city: '北海', appear: 'search', art: 601,
  },
  {
    name: '鲍信', hp: 71, war: 67, int: 74, loyalty: 65, virtue: 78,
    exp: 0, soldiers: 0, weapon: EQ.weapon['矛'], armor: EQ.armor['兜'],
    level: 1, army: '平', year: 189, death: 192, gender: 'male',
    city: '北海', appear: 'search', art: 602,
  },
  // 张角 (君主): 剑=2, 鹤氅=4(armor index)
  {
    name: '张角', hp: 74, war: 58, int: 94, loyalty: 100, virtue: 78,
    exp: 0, soldiers: 1000, weapon: EQ.weapon['剑'], armor: EQ.armor['鹤氅'],
    level: 1, army: '平', year: 189, death: 190, gender: 'male',
    city: '长沙', appear: 'initial', art: 610,
  },
  // 管亥: 刀=8, 硬皮=3
  {
    name: '管亥', hp: 92, war: 88, int: 48, loyalty: 85, virtue: 45,
    exp: 0, soldiers: 800, weapon: EQ.weapon['刀'], armor: EQ.armor['硬皮'],
    level: 1, army: '平', year: 189, death: 190, gender: 'male',
    city: '长沙', appear: 'initial', art: 611,
  },
  // 张曼成: 刀=8, 硬皮=3
  {
    name: '张曼成', hp: 86, war: 81, int: 59, loyalty: 94, virtue: 58,
    exp: 0, soldiers: 500, weapon: EQ.weapon['刀'], armor: EQ.armor['硬皮'],
    level: 1, army: '平', year: 189, death: 190, gender: 'male',
    city: '长沙', appear: 'initial', art: 612,
  },
  // 韩暹: 矛=16, 硬皮=3
  {
    name: '韩暹', hp: 81, war: 74, int: 56, loyalty: 92, virtue: 50,
    exp: 0, soldiers: 300, weapon: EQ.weapon['矛'], armor: EQ.armor['硬皮'],
    level: 1, army: '山', year: 189, death: 199, gender: 'male',
    city: '长沙', appear: 'initial', art: 613,
  },
  // 张宝 (太守): 矛=16, 兜=2
  {
    name: '张宝', hp: 82, war: 85, int: 70, loyalty: 98, virtue: 65,
    exp: 0, soldiers: 1000, weapon: EQ.weapon['矛'], armor: EQ.armor['兜'],
    level: 1, army: '平', year: 189, death: 190, gender: 'male',
    city: '武陵', appear: 'initial', art: 614,
  },
  // 张梁: 矛=16, 兜=2
  {
    name: '张梁', hp: 80, war: 62, int: 82, loyalty: 97, virtue: 68,
    exp: 0, soldiers: 1000, weapon: EQ.weapon['矛'], armor: EQ.armor['兜'],
    level: 1, army: '平', year: 189, death: 190, gender: 'male',
    city: '武陵', appear: 'initial', art: 615,
  },
  // 波才: 刀=8, 硬皮=3
  {
    name: '波才', hp: 90, war: 78, int: 63, loyalty: 92, virtue: 60,
    exp: 0, soldiers: 800, weapon: EQ.weapon['刀'], armor: EQ.armor['硬皮'],
    level: 1, army: '平', year: 189, death: 190, gender: 'male',
    city: '武陵', appear: 'initial', art: 616,
  },
  // 赵弘: 矛=16, 硬皮=3
  {
    name: '赵弘', hp: 84, war: 69, int: 62, loyalty: 90, virtue: 57,
    exp: 0, soldiers: 500, weapon: EQ.weapon['矛'], armor: EQ.armor['硬皮'],
    level: 1, army: '平', year: 189, death: 190, gender: 'male',
    city: '武陵', appear: 'initial', art: 617,
  },
  // 眭固: 刀=8, 兜=2
  {
    name: '眭固', hp: 85, war: 67, int: 54, loyalty: 91, virtue: 52,
    exp: 0, soldiers: 300, weapon: EQ.weapon['刀'], armor: EQ.armor['兜'],
    level: 1, army: '山', year: 189, death: 199, gender: 'male',
    city: '武陵', appear: 'initial', art: 618,
  },
  // 张燕: 刀=8, 兜=2
  {
    name: '张燕', hp: 83, war: 82, int: 71, loyalty: 91, virtue: 64,
    exp: 0, soldiers: 400, weapon: EQ.weapon['刀'], armor: EQ.armor['兜'],
    level: 1, army: '山', year: 189, death: 222, gender: 'male',
    city: '武陵', appear: 'initial', art: 619,
  },
];

officers.add.push(...newOfficers);
console.log(`Added ${newOfficers.length} new officers. Total add: ${officers.add.length}`);

// ============ Rebuild factions.json ============
const factions = readJSON(path.join(MOD_DIR, 'factions.json'));

// Remove previously added 张角 faction (it was at the end)
const BEFORE_FACTION_ADD = 26;
factions.add = factions.add.slice(0, BEFORE_FACTION_ADD);
console.log('Trimmed factions add back to', factions.add.length);

factions.add.push({
  name: '张角',
  ruler: '张角',
  like: 1,
  colors: {
    flag: '#d4a017',
    land: '#e8c547'
  },
  succession: ['张楚', '张宁']
});
console.log('Added 张角 faction. Total:', factions.add.length);

// ============ Fix cities.json ============
const cities = readJSON(path.join(MOD_DIR, 'cities.json'));

// Trim edit back to original (before my additions)
// 武陵 was already in edit[] before, let's check
// 长沙 was also there before... let's find original count
const originalEditCount = cities.edit.length; // just check what it currently is
// Actually let's just find and fix the entries
// Remove the one I added (武陵 is already there, I need to just fix the faction)

// Let's find all edit entries and fix
console.log('Cities edit count:', cities.edit.length);

// Find 长沙 in edit
const changshaEdit = cities.edit.find(c => (c.city || c.name) === '长沙');
if (changshaEdit) {
  changshaEdit.faction = '张角';
  console.log('Fixed 长沙 faction = 张角');
} else {
  cities.edit.push({ city: '长沙', faction: '张角' });
}

// Find 武陵 in edit - need to use correct reference name!
// The error says "武陵不存在于原版" - this means in edit, we need to reference
// the city name as it appears in base OR in cities.add
// Let's check what 武陵's original name was in the base or pack
const wulingEdit = cities.edit.find(c => (c.city || c.name) === '武陵');
if (wulingEdit) {
  // 武陵 was originally called "衡阳" in the edit - let's check
  console.log('Found existing 武陵 entry:', JSON.stringify(wulingEdit));
  wulingEdit.faction = '张角';
  // Also need to make sure city field matches properly
  // Since 武陵 was renamed from 衡阳, the edit uses "衡阳" as city reference
} else {
  // Maybe 武陵 is already an add entry?
  const wulingAdd = cities.add.find(c => c.name === '武陵');
  if (wulingAdd) {
    console.log('武陵 is in ADD, setting faction there');
    wulingAdd.faction = '张角';
  } else {
    // Try adding with correct reference name
    cities.edit.push({ city: '武陵', faction: '张角' });
  }
}

console.log('Final cities edit:');
for (const c of cities.edit) {
  if (c.name === '武陵' || c.city === '武陵' || c.name === '衡阳' || c.city === '衡阳') {
    console.log('  ', JSON.stringify(c));
  }
}

writeJSON(path.join(MOD_DIR, 'officers.json'), officers);
writeJSON(path.join(MOD_DIR, 'factions.json'), factions);
writeJSON(path.join(MOD_DIR, 'cities.json'), cities);

console.log('\n=== ALL DONE ===');