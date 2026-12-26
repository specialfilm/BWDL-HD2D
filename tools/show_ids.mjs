import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withBaseMap, mergePack, PACK_FILES } from '../src/core/pack.js';

const MVP = fileURLToPath(new URL('..', import.meta.url));
const MODS = path.join(MVP, 'mods');
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
const base = withBaseMap(json(path.join(MVP, 'data/game-data.json')), json(path.join(MVP, 'data/base-map.json')));

const packDir = path.join(MODS, 'three-kingdoms-test');
const pack = {};
for (const file of PACK_FILES) {
  const p = path.join(packDir, file);
  if (fs.existsSync(p)) pack[file] = json(p);
}

const { data: D, errors } = mergePack(base, pack, {});
if (errors.length) { console.log('ERRORS:', errors); process.exit(1); }

const newNames = ['凌操','祢衡','鲍信','张角','管亥','张曼成','韩暹','张宝','张梁','波才','赵弘','眭固','张燕','张楚','张宁'];
console.log('=== 武将 ID 列表 ===');
for (const name of newNames) {
  const o = D.officers.find(o => o.name === name);
  if (o) console.log(o.id + '\t' + name + '\tcity=' + o.city + '\tfaction=' + o.faction + '\tappear=' + o.appear);
  else console.log('NOT FOUND: ' + name);
}
const changsha = D.cities.find(c => c.name === '长沙');
const wuling = D.cities.find(c => c.name === '武陵');
console.log('\n长沙 faction:', changsha?.faction);
console.log('武陵 faction:', wuling?.faction);
const zc = D.officers.find(o => o.name === '张楚');
const zn = D.officers.find(o => o.name === '张宁');
console.log('\n张楚:', JSON.stringify({id:zc?.id, city:zc?.city, soldiers:zc?.soldiers, loyalty:zc?.loyalty}));
console.log('张宁:', JSON.stringify({id:zn?.id, city:zn?.city, soldiers:zn?.soldiers, loyalty:zn?.loyalty}));
console.log('\nTotal officers:', D.officers.length);
console.log('Total factions:', D.factions.length);