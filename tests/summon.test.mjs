import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../src/core/game.js';

const D = JSON.parse(readFileSync(new URL('../data/game-data.json', import.meta.url)));
G.setData(D);
const GUAN_YU = D.officers.findIndex((officer) => officer.name === '关羽');

function deadOfficer() {
  const g = G.newGame(4, 1, 1), cid = g.factions[g.player].city, c = g.cities[cid];
  for (const city of g.cities) city.officers = city.officers.filter((id) => id !== GUAN_YU);
  Object.assign(g.officers[GUAN_YU], { status: G.DEAD, hp: 0, soldiers: 1200 });
  G.setEquipmentSlots(g.officers[GUAN_YU], [D.equipment.find((item) => item.kind === 'weapon').id, D.equipment.find((item) => item.kind !== 'weapon').id]);
  c.gold = 9999;
  return { g, cid, c };
}

test('唤灵 charges the stat-scaled fee and returns the dead officer as an unequipped, loyal subordinate', () => {
  const { g, cid, c } = deadOfficer(), o = g.officers[GUAN_YU], fee = 3000 + 20 * (o.war + o.int);
  g.factions[g.player].ruler = GUAN_YU;
  const result = G.summonOfficer(g, cid, GUAN_YU);
  assert.deepEqual(result, { ok: true, cost: fee, msg: '关羽应召归来，已加入本势力。' });
  assert.equal(G.summonFee(GUAN_YU), fee);
  assert.equal(c.gold, 9999 - fee);
  assert.equal(o.status, G.SERVING);
  assert.equal(o.loc, cid);
  assert.equal(o.loyalty, 90);
  assert.equal(o.soldiers, 0);
  assert.equal(o.hp, G.maxHp(o));
  assert.equal(o.summoned, true);
  assert.deepEqual(G.equipmentSlots(o), [null, null]);
  assert.ok(c.officers.includes(GUAN_YU));
  assert.equal(g.cities.filter((city) => city.officers.includes(GUAN_YU)).length, 1);
  assert.equal(G.isRuler(g, GUAN_YU), false);
  assert.notEqual(g.factions[g.player].ruler, GUAN_YU, 'a former ruler is demoted and the surviving faction keeps a ruler');
  assert.equal(JSON.parse(JSON.stringify(g)).officers[GUAN_YU].summoned, true);
});

test('唤灵 rejects unaffordable, full-city and living-officer attempts without charging', () => {
  const { g, cid, c } = deadOfficer(), fee = G.summonFee(GUAN_YU);
  c.gold = fee - 1;
  assert.deepEqual(G.summonOfficer(g, cid, GUAN_YU), { ok: false, msg: `金不足，需要 ${fee} 金` });
  assert.equal(c.gold, fee - 1);
  c.gold = 9999;
  c.officers.push(...Array(10 - c.officers.length).fill(c.officers[0]));
  assert.deepEqual(G.summonOfficer(g, cid, GUAN_YU), { ok: false, msg: '当前城市已满10人' });
  assert.equal(c.gold, 9999);
  c.officers.length = 1;
  g.officers[GUAN_YU].status = G.SERVING;
  assert.deepEqual(G.summonOfficer(g, cid, GUAN_YU), { ok: false, msg: '此武将无法唤灵' });
  assert.equal(c.gold, 9999);
});

test('唤灵武将不再因原始寿命自然死亡', () => {
  const { g, cid } = deadOfficer();
  assert.equal(G.summonOfficer(g, cid, GUAN_YU).ok, true);
  const previousDeath = D.officers[GUAN_YU].death;
  try {
    D.officers[GUAN_YU].death = g.year - 6;
    const mortal = structuredClone(g);
    mortal.officers[GUAN_YU].summoned = false;
    assert.ok(G.naturalDeaths(mortal, g.player).includes(GUAN_YU), 'the same officer would otherwise pass the maximum age-death roll');
    assert.ok(!G.naturalDeaths(g, g.player).includes(GUAN_YU));
    assert.equal(g.officers[GUAN_YU].status, G.SERVING);
  } finally {
    D.officers[GUAN_YU].death = previousDeath;
  }
});
