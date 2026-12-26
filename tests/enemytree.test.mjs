// 离间 / 诱纳 target tree: foreign factions are shown without protected officers, cities fold, and the last target's city reopens.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startGame, newCampaign, cmd } from './game.mjs';

let game, page;
before(async () => {
  game = await startGame(); page = await game.open();
  await page.evaluate(async () => { (await import('./src/pace.js')).setPace(4); (await import('./src/vignette.js')).setVignettes(false); });
  await newCampaign(page);
  await page.waitForFunction(() => !document.querySelector('.banner'), null, { timeout: 20000 });
  await page.evaluate(() => { window.__game.g.books = 12; });
});
after(() => game?.close());

const cancel = () => page.keyboard.press('Escape');
const openCities = () => page.locator('.shade .tc[open]').evaluateAll((n) => n.map((x) => Number(x.dataset.city)));

test('foreign factions show without protected officers; cities fold and the last target reopens for the other command', async () => {
  await cmd(page, '谋', '离间');
  await page.locator('.otree').waitFor();
  assert.deepEqual(await openCities(), [], 'no city opens with its table the first time');
  const groups = await page.locator('.otree .tf').evaluateAll((nodes) => nodes.map((node) => Number(node.dataset.f)));
  const activeForeign = await page.evaluate(() => window.__game.g.factions
    .filter((f) => f.ruler != null && f.id !== window.__game.g.player && window.__game.G.FOREIGN_FACTIONS.has(f.id)).map((f) => f.id));
  assert.ok(groups.length > 0, 'regular enemy factions are listed');
  assert.ok(activeForeign.every((id) => groups.includes(id)), 'active foreign factions appear in the target tree');
  const protectedIds = await page.evaluate(() => window.__game.g.officers
    .filter((o) => window.__game.G.isFictional(o.id, window.__game.g)).map((o) => o.id));
  const visibleIds = await page.locator('.otree tr[data-id]').evaluateAll((nodes) => nodes.map((node) => Number(node.dataset.id)));
  assert.ok(protectedIds.every((id) => !visibleIds.includes(id)), 'protected foreign officers are not selectable');
  const seasonColors = await page.evaluate(() => {
    const body = document.body, original = body.dataset.season;
    const faction = document.querySelector('.otree .tf > summary'), city = document.querySelector('.otree .tc > summary');
    const colors = ['s0', 's1', 's2', 's3'].map((season) => {
      body.dataset.season = season;
      return [getComputedStyle(faction).color, getComputedStyle(city).color];
    });
    if (original == null) delete body.dataset.season;
    else body.dataset.season = original;
    return colors;
  });
  assert.ok(seasonColors.every(([ruler, city]) => ruler === city), `city names should match the ruler color in all seasons: ${JSON.stringify(seasonColors)}`);
  const cities = page.locator('.shade .tc:has(tr[data-id]) > summary'), n = await cities.count();
  assert.ok(n >= 3, 'several enemy cities to fold');
  await cities.nth(0).click(); await cities.nth(n - 1).click();
  await page.waitForTimeout(50);
  const last = await page.locator('.shade .tc:has(tr[data-id])').nth(n - 1).getAttribute('data-city');
  assert.deepEqual(await openCities(), [Number(last)], 'opening a city folds the one open before');
  // The lowest city's first officer who is not a ruler: picked, then the executor list given up.
  const row = page.locator('.shade .tc[open] tr[tabindex][data-id]').first(), mark = Number(await row.getAttribute('data-id'));
  await row.click();
  await page.locator('.modal').filter({ hasText: '派谁执行' }).waitFor();
  await cancel();
  await page.waitForFunction(() => !document.querySelector('.shade'));

  await cmd(page, '谋', '诱纳');
  await page.locator('.otree').waitFor();
  assert.deepEqual(await openCities(), [Number(last)], 'his city is the one open');
  const focused = page.locator(`.shade tr[data-id="${mark}"]`);
  await page.waitForFunction((id) => document.activeElement?.dataset?.id === String(id), mark);
  assert.match(await focused.textContent(), /上次/);
  await page.waitForFunction((id) => { // scrolled there a frame after the dialog opens
    const r = document.querySelector(`.shade tr[data-id="${id}"]`), a = r.getBoundingClientRect(), b = r.closest('.otree').getBoundingClientRect();
    return a.top >= b.top && a.bottom <= b.bottom;
  }, mark, { timeout: 3000 });
  await cancel();
  assert.deepEqual(page.errors ?? [], []);
});
