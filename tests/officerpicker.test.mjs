import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startGame, skipIntro } from './game.mjs';

let game;
before(async () => { game = await startGame(); });
after(() => game?.close());

test('desktop single-officer picker has a cancel button and returns null', async () => {
  const page = await game.open();
  try {
    await skipIntro(page);
    await page.evaluate(async () => {
      const { G } = window.__game, ui = await import('/hd2d-mvp/src/ui.js'), g = G.newGame(4, 1, 1);
      window.__pickResult = 'waiting';
      ui.pickOfficers(g, '选择武将', g.officers.slice(0, 4).map((o) => o.id))
        .then((result) => { window.__pickResult = result; });
    });
    const cancel = page.locator('.modal .foot .btn', { hasText: '取消' });
    await cancel.waitFor();
    assert.equal(await cancel.isVisible(), true);
    await cancel.click();
    await page.waitForFunction(() => window.__pickResult === null);
    assert.deepEqual(page.errors, []);
  } finally { await page.context().close(); }
});

test('a forced desktop single-officer picker cannot be dismissed without choosing', async () => {
  const page = await game.open();
  try {
    await skipIntro(page);
    await page.evaluate(async () => {
      const { G } = window.__game, ui = await import('/hd2d-mvp/src/ui.js'), g = G.newGame(4, 1, 1);
      window.__pickResult = 'waiting';
      ui.pickOfficers(g, '选择继承者', g.officers.slice(0, 4).map((o) => o.id), { forced: true })
        .then((result) => { window.__pickResult = result; });
    });
    await page.waitForSelector('.modal');
    assert.equal(await page.locator('.modal .foot .btn', { hasText: '取消' }).count(), 0);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.modal').count(), 1);
    await page.locator('.modal .otable-wrap tr[data-id]').first().click();
    await page.waitForFunction(() => Array.isArray(window.__pickResult));
    assert.equal((await page.evaluate(() => window.__pickResult)).length, 1);
    assert.deepEqual(page.errors, []);
  } finally { await page.context().close(); }
});
