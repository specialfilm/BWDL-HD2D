import fs from 'node:fs';
import { withBaseMap, mergePack } from '../src/core/pack.js';

const MVP = path.resolve(import.meta.dirname, '..');
const MOD = MVP + '/mods/three-kingdoms-test';
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

const fac = json(MOD + '/factions.json');
console.log('factions type:', Array.isArray(fac) ? 'array' : 'object', 'keys:', Object.keys(fac));
if (fac.add) console.log('add count:', fac.add.length);
if (fac.edit) console.log('edit:', JSON.stringify(fac.edit));

const base = withBaseMap(json(MVP + '/data/game-data.json'), json(MVP + '/data/base-map.json'));
const pack = {
    meta: json(MOD + '/pack.json'),
    factions: fac,
    cities: json(MOD + '/cities.json'),
    officers: json(MOD + '/officers.json'),
    roads: json(MOD + '/roads.json'),
    equipment: json(MOD + '/equipment.json'),
};

const { data, errors } = mergePack(base, pack, { regions: [] });
if (errors.length) {
    console.log('\nERRORS (' + errors.length + '):');
    errors.forEach(e => console.log(' -', e));
} else {
    const lz = data.factions.find(f => f.name === '刘璋');
    console.log('\n刘璋势力 ruler:', lz?.ruler, data.officers[lz?.ruler]?.name);
    const cd = data.cities.find(c => c.name === '成都');
    console.log('成都 faction:', cd.faction, 'officers:', cd.officers.map(id => data.officers[id]?.name));
}
