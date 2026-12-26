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

// Equipment id map
const EQ = {
  weapon: { '剑': 2, '眉尖刀': 9, '飞剑': 1, '刀': 8, '矛': 16 },
  armor:  { '硬皮': 27, '兜': 26, '纶巾': 24, '鹤氅': 28 },
};

// ============ 1. Edit officers.json ============
const officers = readJSON(path.join(MOD_DIR, 'officers.json'));

// 1a. Edit 张楚 and 张宁 (move to 长沙, set soldiers/loyalty, change appear to initial)
const editAdd = (officerName, newFields) => {
  // Try edit array first
  const existingEdit = officers.edit.find(e => e.officer === officerName);
  if (existingEdit) {
    Object.assign(existingEdit, newFields);
    console.log(`EDIT: ${officerName} updated in edit[]`);
  } else {
    officers.edit.push({ officer: officerName, ...newFields });
    console.log(`EDIT: ${officerName} added to edit[]`);
  }
};

editAdd('张楚', { city: '长沙', soldiers: 500, loyalty: 98, appear: 'initial' });
editAdd('张宁', { city: '长沙', soldiers: 500, loyalty: 97, appear: 'initial' });

// 1b. Add new 3 standalone officers
const newOfficers = [
  // 凌操: 87 82 49 51 82, 水军, 眉尖刀(9), 硬皮(27), 男, 建业, 190, 在野(search)
  {
    name: '凌操', like: '凌统', hp: 87, war: 82, int: 49, loyalty: 82, virtue: 51,
    exp: 0, soldiers: 0, weapon: EQ.weapon['眉尖刀'], armor: EQ.armor['硬皮'],
    level: 1, army: '水', year: 190, death: 230, gender: 'male',
    city: '建业', appear: 'search', art: 600,
  },
  // 祢衡: 80 31 90 78 70, 水军, 飞剑(1), 纶巾(24), 男, 北海, 189, 在野
  {
    name: '祢衡', like: '杨修', hp: 80, war: 31, int: 90, loyalty: 70, virtue: 78,
    exp: 0, soldiers: 0, weapon: EQ.weapon['飞剑'], armor: EQ.armor['纶巾'],
    level: 1, army: '水', year: 189, death: 205, gender: 'male',
    city: '北海', appear: 'search', art: 601,
  },
  // 鲍信: 71 67 74 78 65, 平军, 矛(16), 兜(26), 男, 北海, 189, 在野
  {
    name: '鲍信', like: '鲍忠', hp: 71, war: 67, int: 74, loyalty: 65, virtue: 78,
    exp: 0, soldiers: 0, weapon: EQ.weapon['矛'], armor: EQ.armor['兜'],
    level: 1, army: '平', year: 189, death: 192, gender: 'male',
    city: '北海', appear: 'search', art: 602,
  },
];

// 1c. Add 张角 faction officers
const zhangjiaoOfficers = [
  // 张角 (君主): 74 58 94 78 100, 平, 剑(2), 鹤氅(28), 男, 长沙, 189, 初始, 1000
  {
    name: '张角', like: '张宝', hp: 74, war: 58, int: 94, loyalty: 100, virtue: 78,
    exp: 0, soldiers: 1000, weapon: EQ.weapon['剑'], armor: EQ.armor['鹤氅'],
    level: 1, army: '平', year: 189, death: 184, gender: 'male',
    city: '长沙', appear: 'initial', art: 610,
  },
  // 管亥: 92 88 48 45 85, 平, 刀(8), 硬皮(27), 男, 长沙, 189, 初始, 800
  {
    name: '管亥', like: '管络', hp: 92, war: 88, int: 48, loyalty: 85, virtue: 45,
    exp: 0, soldiers: 800, weapon: EQ.weapon['刀'], armor: EQ.armor['硬皮'],
    level: 1, army: '平', year: 189, death: 200, gender: 'male',
    city: '长沙', appear: 'initial', art: 611,
  },
  // 张曼成: 86 81 59 58 94, 平, 刀(8), 硬皮(27), 男, 长沙, 189, 初始, 500
  {
    name: '张曼成', like: '张宝', hp: 86, war: 81, int: 59, loyalty: 94, virtue: 58,
    exp: 0, soldiers: 500, weapon: EQ.weapon['刀'], armor: EQ.armor['硬皮'],
    level: 1, army: '平', year: 189, death: 184, gender: 'male',
    city: '长沙', appear: 'initial', art: 612,
  },
  // 韩暹: 81 74 56 50 92, 山, 矛(16), 硬皮(27), 男, 长沙, 189, 初始, 300
  {
    name: '韩暹', like: '韩融', hp: 81, war: 74, int: 56, loyalty: 92, virtue: 50,
    exp: 0, soldiers: 300, weapon: EQ.weapon['矛'], armor: EQ.armor['硬皮'],
    level: 1, army: '山', year: 189, death: 199, gender: 'male',
    city: '长沙', appear: 'initial', art: 613,
  },
  // 张宝 (太守): 82 85 70 65 98, 平, 矛(16), 兜(26), 男, 武陵, 189, 初始, 1000
  {
    name: '张宝', like: '张角', hp: 82, war: 85, int: 70, loyalty: 98, virtue: 65,
    exp: 0, soldiers: 1000, weapon: EQ.weapon['矛'], armor: EQ.armor['兜'],
    level: 1, army: '平', year: 189, death: 184, gender: 'male',
    city: '武陵', appear: 'initial', art: 614,
  },
  // 张梁: 80 62 82 68 97, 平, 矛(16), 兜(26), 男, 武陵, 189, 初始, 1000
  {
    name: '张梁', like: '张角', hp: 80, war: 62, int: 82, loyalty: 97, virtue: 68,
    exp: 0, soldiers: 1000, weapon: EQ.weapon['矛'], armor: EQ.armor['兜'],
    level: 1, army: '平', year: 189, death: 184, gender: 'male',
    city: '武陵', appear: 'initial', art: 615,
  },
  // 波才: 90 78 63 60 92, 平, 刀(8), 硬皮(27), 男, 武陵, 189, 初始, 800
  {
    name: '波才', like: '波才', hp: 90, war: 78, int: 63, loyalty: 92, virtue: 60,
    exp: 0, soldiers: 800, weapon: EQ.weapon['刀'], armor: EQ.armor['硬皮'],
    level: 1, army: '平', year: 189, death: 184, gender: 'male',
    city: '武陵', appear: 'initial', art: 616,
  },
  // 赵弘: 84 69 62 57 90, 平, 矛(16), 硬皮(27), 男, 武陵, 189, 初始, 500
  {
    name: '赵弘', like: '赵忠', hp: 84, war: 69, int: 62, loyalty: 90, virtue: 57,
    exp: 0, soldiers: 500, weapon: EQ.weapon['矛'], armor: EQ.armor['硬皮'],
    level: 1, army: '平', year: 189, death: 184, gender: 'male',
    city: '武陵', appear: 'initial', art: 617,
  },
  // 眭固: 85 67 54 52 91, 山, 刀(8), 兜(26), 男, 武陵, 189, 初始, 300
  {
    name: '眭固', like: '眭固', hp: 85, war: 67, int: 54, loyalty: 91, virtue: 52,
    exp: 0, soldiers: 300, weapon: EQ.weapon['刀'], armor: EQ.armor['兜'],
    level: 1, army: '山', year: 189, death: 199, gender: 'male',
    city: '武陵', appear: 'initial', art: 618,
  },
  // 张燕: 83 82 71 64 91, 山, 刀(8), 兜(26), 男, 武陵, 189, 初始, 400
  {
    name: '张燕', like: '张辽', hp: 83, war: 82, int: 71, loyalty: 91, virtue: 64,
    exp: 0, soldiers: 400, weapon: EQ.weapon['刀'], armor: EQ.armor['兜'],
    level: 1, army: '山', year: 189, death: 222, gender: 'male',
    city: '武陵', appear: 'initial', art: 619,
  },
];

// Append all new officers
officers.add.push(...newOfficers, ...zhangjiaoOfficers);
console.log(`Added ${newOfficers.length + zhangjiaoOfficers.length} new officers. Total add: ${officers.add.length}`);

writeJSON(path.join(MOD_DIR, 'officers.json'), officers);

// ============ 2. Add 张角 faction to factions.json ============
const factions = readJSON(path.join(MOD_DIR, 'factions.json'));

// Check if 张角 already exists
const zjExists = factions.add.some(f => f.name === '张角');
if (zjExists) {
  console.log('WARNING: 张角 faction already exists!');
} else {
  const zhangjiaoFaction = {
    name: '张角',
    ruler: '张角',
    like: 1,
    colors: {
      flag: '#d4a017',
      land: '#e8c547'
    },
    succession: ['张楚', '张宁']
  };
  factions.add.push(zhangjiaoFaction);
  console.log('Added 张角 faction. Total factions: ' + factions.add.length);
}

writeJSON(path.join(MOD_DIR, 'factions.json'), factions);

// ============ 3. Assign cities to 张角 faction in cities.json ============
const cities = readJSON(path.join(MOD_DIR, 'cities.json'));

// Find/edit 长沙 and 武陵 to belong to 张角 faction
// First find existing city entries
const editCity = (cityName, factionName) => {
  // Check edit array first
  let edit = cities.edit.find(c => (c.city || c.name) === cityName);
  if (edit) {
    edit.faction = factionName;
    console.log(`CITY EDIT: ${cityName} faction set to ${factionName}`);
  } else {
    cities.edit.push({ city: cityName, faction: factionName });
    console.log(`CITY EDIT NEW: ${cityName} faction set to ${factionName}`);
  }
};

editCity('长沙', '张角');
editCity('武陵', '张角');

writeJSON(path.join(MOD_DIR, 'cities.json'), cities);

console.log('\n=== DONE ===');
console.log('Now need to update whitelist in game.js for 张角 to appear in title screen.');
console.log('New officers total add:', officers.add.length);
console.log('Factions total add:', factions.add.length);