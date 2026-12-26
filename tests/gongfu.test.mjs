import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as G from '../src/core/game.js';
import * as B from '../src/core/batch.js';
import { DO } from '../src/core/ai.js';
import { pickDomestic } from '../src/core/warlike.js';

const D = JSON.parse(readFileSync(new URL('../data/game-data.json', import.meta.url)));
G.setData(D);
const school = D.cities.findIndex((c) => c.facilities.school);
const withEntropy = (random, now, fn) => {
  const previousRandom = Math.random, previousNow = Date.now;
  Math.random = () => random; Date.now = () => now;
  try { return fn(); } finally { Math.random = previousRandom; Date.now = previousNow; }
};
function trainee(war, hp = 50) {
  const g = G.newGame(4, 1, 123), c = g.cities[school], id = g.factions[g.player].ruler;
  c.officers = [id];
  c.gold = 9999; g.officers[id].war = war; g.officers[id].hp = hp; g.officers[id].maxHp = 80;
  G.setEquipmentSlots(g.officers[id], [null, null]);
  return { g, c, id };
}

test('武馆费用及武力、体力成长范围随武力档位变化', () => {
  for (const [war, cost, low, high] of [[30, 60, 5, 9], [31, 40, 8, 12], [60, 40, 8, 12], [61, 20, 6, 10], [79, 20, 6, 10]]) {
    const { g, c, id } = trainee(war);
    const seed = g.seed;
    const result = withEntropy(0.5, 1000, () => G.gongfu(g, school, id));
    assert.equal(result.ok, true);
    assert.equal(result.cost, cost);
    assert.ok(result.gain >= low && result.gain <= high);
    assert.ok(result.hpGain >= 0 && result.hpGain <= high);
    assert.ok(result.hpGain <= Math.ceil(result.gain / 2));
    assert.equal(c.gold, 9999 - cost);
    assert.equal(g.seed, seed, 'training growth must not consume the saved game seed');
  }
});

test('武馆每次体力增长不超过本次武力增长的一半', () => {
  const { g, id } = trainee(30, 50), o = g.officers[id];
  o.maxHp = D.officers[id].hp;
  const first = withEntropy(0.99, 7000, () => G.gongfu(g, school, id));
  assert.equal(first.gain, 9);
  assert.equal(first.hpGain, 5);
  assert.equal(G.maxHp(o), D.officers[id].hp + 5);
});

test('限控模式下习武的体力上限最高到60', () => {
  const { g, c } = trainee(59, 50), id = D.officers.findIndex((o) => o.hp < 60), o = g.officers[id];
  c.officers = [id]; c.gold = 9999; g.learningMode = 2;
  o.war = 59; o.hp = 50; o.maxHp = 59;
  const result = withEntropy(0.99, 7002, () => G.gongfu(g, school, id));
  assert.equal(result.ok, true);
  assert.equal(o.maxHp, 60);
  assert.equal(G.maxHp(o), 60);
  assert.ok(result.hpGain <= Math.ceil(result.gain / 2));
  assert.equal(G.gongfu(g, school, id).msg, G.GONGFU_LIMIT, 'once war crosses 60, training is blocked');
  o.war = 59; o.hp = 50;
  const atCap = withEntropy(0.99, 7003, () => G.gongfu(g, school, id));
  assert.equal(atCap.hpGain, 0, 'training cannot raise体力 beyond the 60 cap');
  assert.equal(o.maxHp, 60);
});

test('体力达到90不再增长；武力与体力成长都不会越过各自上限', () => {
  const healthy = trainee(79, 90);
  const oldMax = G.maxHp(healthy.g.officers[healthy.id]);
  const result = withEntropy(0.99, 2000, () => G.gongfu(healthy.g, school, healthy.id));
  assert.equal(result.hpGain, 0);
  assert.equal(healthy.g.officers[healthy.id].hp, 90);
  assert.equal(G.maxHp(healthy.g.officers[healthy.id]), oldMax);
  const nearCap = trainee(79, 89);
  const highEntropy = Array.from({ length: 100 }, (_, i) => i / 100)
    .find((random) => withEntropy(random, 3000, () => G.freshRoll(5)) === 4);
  assert.notEqual(highEntropy, undefined);
  const capResult = withEntropy(highEntropy, 3000, () => G.gongfu(nearCap.g, school, nearCap.id));
  assert.equal(nearCap.g.officers[nearCap.id].war, 89);
  assert.equal(nearCap.g.officers[nearCap.id].hp, 89 + capResult.hpGain);
  assert.equal(G.maxHp(nearCap.g.officers[nearCap.id]), nearCap.g.officers[nearCap.id].hp);
  assert.ok(capResult.hpGain <= Math.ceil(capResult.gain / 2));
  assert.equal(capResult.gain, 10);
});

test('读书使用不保存到游戏进度的时间随机数', () => {
  const { g, c, id } = trainee(30);
  g.officers[id].int = 30;
  const seed = g.seed;
  const expected = withEntropy(0.25, 1234, () => 5 + G.freshRoll(5));
  const result = withEntropy(0.25, 1234, () => G.study(g, school, id));
  assert.equal(result.gain, expected);
  assert.equal(g.seed, seed);
  assert.equal(c.gold, 9969);
});

test('学习限控在智力超过60及武力60以上时阻止学习', () => {
  const { g, c, id } = trainee(60);
  g.learningMode = 2; g.officers[id].int = 61;
  const gold = c.gold, seed = g.seed;
  assert.equal(G.study(g, school, id).msg, G.STUDY_LIMIT);
  assert.equal(G.gongfu(g, school, id).msg, G.GONGFU_LIMIT);
  assert.equal(c.gold, gold); assert.equal(g.seed, seed);
  g.officers[id].int = 60; g.officers[id].war = 59;
  assert.equal(withEntropy(0.5, 4000, () => G.study(g, school, id)).ok, true);
  const trained = withEntropy(0.5, 4001, () => G.gongfu(g, school, id));
  assert.equal(trained.ok, true);
  assert.ok(g.officers[id].war >= 60);
  g.learningMode = 1;
  assert.equal(G.study(g, school, id).msg, G.NO_LEARNING);
  assert.equal(G.gongfu(g, school, id).msg, G.NO_LEARNING);
  assert.equal(G.gongfuCanLearn(g, id), false);
});

test('武馆批量学习遵守上限和确认费用估算', () => {
  const { g, c, id } = trainee(79);
  assert.deepEqual(B.gongfuNeed(g, id, true), { n: 1, gold: 20 });
  const result = withEntropy(0, 5000, () => B.gongfuRun(g, school, [id], { until: true, books: 3 }));
  assert.equal(result.books, 1);
  assert.ok(g.officers[id].war >= 80 && g.officers[id].war <= 89);
  assert.equal(c.gold, 9979);
});

test('电脑也为文官安排武艺学习', () => {
  const { g, c, id } = trainee(20);
  g.warlike = true; c.disaster = 99; c.gov = 100;
  g.officers[id].int = 90; g.officers[id].loyalty = 100;
  assert.equal(pickDomestic(g, c.faction, c, null), 'study');
  const before = g.officers[id].war;
  assert.equal(withEntropy(0.5, 6000, () => DO.study(g, c, () => 0)), true);
  assert.ok(g.officers[id].war > before);
});

test('三件书籍宝物为A级；武馆动画切片资源已登记', () => {
  for (const id of [49, 50, 53]) assert.equal(D.equipment[id].rarity, 'A', `${D.equipment[id].name} should be A`);
  assert.equal(D.equipment[53].cat, '书籍');
  assert.equal(D.equipment[53].weight, 0);
  assert.equal(D.equipment[53].effects.virtue, 10);
  const index = JSON.parse(readFileSync(new URL('../assets/ai/vignettes/index.json', import.meta.url)));
  assert.deepEqual([index.gongfu.w, index.gongfu.h, index.gongfu.story.cols, index.gongfu.story.rows], [640, 426, 3, 3]);
  assert.equal(existsSync(new URL('../assets/ai/vignettes/v2/gongfu/story.webp', import.meta.url)), true);
});

test('旧存档的两个学习字段可映射到三态开关', () => {
  assert.equal(G.learningModeOf({ noStudy: true }), 1);
  assert.equal(G.learningModeOf({ limitControl: true }), 2);
  assert.equal(G.learningModeOf({}), 0);
  assert.equal(G.learningModeOf({ learningMode: 2, noStudy: true }), 2);
});
