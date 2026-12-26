// 学习开关: 原版, 禁学 and 限控 modes apply to books and martial arts for both the player and the AI.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../src/core/game.js';
import { aiDomestic } from '../src/core/ai.js';
import { startGame, skipIntro, closeMessages, openCmds, cmdRow, openSystemSubmenu } from './game.mjs';

const D = JSON.parse(readFileSync(new URL('../data/game-data.json', import.meta.url)));
G.setData(D);

test('G.study refuses while it is on', () => {
  const g = G.newGame(4, 1, 1), cid = D.cities.findIndex((c) => c.facilities.school);
  const id = g.cities[cid].officers[0] ?? g.factions[g.player].ruler;
  g.cities[cid].gold = 100; g.officers[id].int = 50; g.learningMode = 1;
  const r = G.study(g, cid, id);
  assert.equal(r.ok, false); assert.equal(g.officers[id].int, 50); assert.equal(g.cities[cid].gold, 100);
  g.learningMode = 0;
  assert.equal(G.study(g, cid, id).ok, true);
});

// The computer's domestic loop over many seeds: with the option off some officer studies, with it on none does.
const aiInt = (disabled) => {
  let raised = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const g = G.newGame(4, 1, seed); if (disabled) g.learningMode = 1;
    for (const c of g.cities) { c.gold = 999; for (const id of c.officers) g.officers[id].int = Math.max(50, Math.min(79, g.officers[id].int)); }
    const before = g.officers.map((o) => o.int);
    for (const f of [0, 1, 2, 3, 5, 6]) aiDomestic(g, f, 60);
    raised += g.officers.filter((o, i) => o.int > before[i]).length;
  }
  return raised;
};
test('the computer studies under the original rules and not when learning is disabled', () => {
  assert.ok(aiInt(false) > 0);
  assert.equal(aiInt(true), 0);
});

let game, page;
const errors = [];
const item = () => page.locator('.sysmenu-list button', { hasText: '学习开关' });
const row = () => cmdRow(page, '书馆');
test('browser', async (t) => {
  game = await startGame(); page = await game.open(); page.on('pageerror', (e) => errors.push(e.message));
  try {
    await t.test('the setup screen offers it, off; a game started with it on carries the flag', async () => {
      await skipIntro(page);
      await page.getByText('新的征程').click();
      const btn = page.locator('.setup-opts .opt', { hasText: '学习开关' });
      assert.equal(await btn.getAttribute('aria-pressed'), 'false');
      await btn.click();
      assert.equal((await btn.textContent()).trim(), '学习开关 禁学');
      assert.equal(await btn.getAttribute('aria-pressed'), 'true');
      await btn.click(); assert.equal((await btn.textContent()).trim(), '学习开关 限控');
      await btn.click(); assert.equal((await btn.textContent()).trim(), '学习开关 原版');
      await btn.click(); assert.equal((await btn.textContent()).trim(), '学习开关 禁学');
      if (process.env.NOSTUDY_SHOT) await page.screenshot({ path: `${process.env.NOSTUDY_SHOT}/setup.png` });
      await page.locator('.level', { hasText: 'LEVEL 1' }).click();
      await page.locator('.ruler', { hasText: '董卓' }).click(); await page.locator('.ruler', { hasText: '董卓' }).click();
      await page.waitForFunction(() => document.body.dataset.screen === 'strategy');
      const stop = closeMessages(page, { aiTurns: true });
      try { await page.waitForFunction(() => { const g = window.__game.g; return g.current === g.player && !document.querySelector('.aiturn, .panel.msg'); }, null, { timeout: 90000 }); } finally { stop(); }
      assert.equal(await page.evaluate(() => window.__game.g.learningMode), 1);
    });
    await t.test('书馆 is greyed out with the reason', async () => {
      await openCmds(page, '町');
      assert.equal(await row().isDisabled(), true);
      assert.match(await row().textContent(), /学习开关设为「禁学」/);
      if (process.env.NOSTUDY_SHOT) await page.screenshot({ path: `${process.env.NOSTUDY_SHOT}/dock.png` });
    });
    await t.test('☰ 系统 shows the state and switches it; the dock follows and the record keeps it', async () => {
      await openSystemSubmenu(page, '游戏设置');
      assert.equal((await item().textContent()).trim(), '学习开关 禁学');
      if (process.env.NOSTUDY_SHOT) await page.screenshot({ path: `${process.env.NOSTUDY_SHOT}/sysmenu.png` });
      assert.equal(await page.evaluate(() => { const { g, G } = window.__game; G.save(g, 3); return JSON.parse(localStorage.getItem('haou-hd2d-save:3')).learningMode; }), 1);
      await item().click();
      assert.equal((await item().textContent()).trim(), '学习开关 限控');
      assert.equal(await page.evaluate(() => window.__game.g.learningMode), 2);
      assert.equal(await page.evaluate(() => { const { g, G } = window.__game; G.save(g, 4); return JSON.parse(localStorage.getItem('haou-hd2d-save:4')).learningMode; }), 2);
      await item().click();
      assert.equal((await item().textContent()).trim(), '学习开关 原版');
      assert.equal(await page.evaluate(() => window.__game.g.learningMode), 0);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      await openCmds(page, '町');
      assert.equal(await row().isDisabled(), false);
      assert.doesNotMatch(await row().textContent(), /学习开关设为/);
      assert.deepEqual(errors, []);
    });
  } finally { await game?.close(); }
});
