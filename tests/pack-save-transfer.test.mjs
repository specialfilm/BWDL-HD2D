import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startGame } from './game.mjs';

let game;
before(async () => { game = await startGame(); });
after(() => game?.close());

test('switching data packs restores only that pack’s eight slots and quick save', async () => {
  const page = await game.open();
  const saveRecords = (firstYear) => {
    const { G } = window.__game;
    for (let slot = 1; slot <= G.SLOTS; slot++) {
      const g = G.newGame(1, 1, slot); g.year = firstYear + slot;
      G.save(g, slot);
    }
    const quick = G.newGame(1, 1, 9); quick.year = firstYear + 20;
    G.saveQuick(quick);
  };
  const snapshot = () => ({
    years: window.__game.G.saves().map((g) => g?.year ?? null),
    quick: window.__game.G.loadQuick()?.year ?? null,
  });
  const switchPack = async (id) => {
    const url = new URL(page.url());
    url.searchParams.set('pack', id);
    await page.goto(url.href);
    await page.waitForFunction(() => window.__game?.debug, null, { timeout: 60000 });
  };

  try {
    await page.evaluate(saveRecords, 180);
    await switchPack('unpack-expansion');
    assert.deepEqual(await page.evaluate(snapshot), { years: Array(8).fill(null), quick: null });
    await page.evaluate(saveRecords, 200);

    await switchPack('none');
    assert.deepEqual(await page.evaluate(snapshot), {
      years: Array.from({ length: 8 }, (_, i) => 181 + i), quick: 200,
    });
    await switchPack('unpack-expansion');
    assert.deepEqual(await page.evaluate(snapshot), {
      years: Array.from({ length: 8 }, (_, i) => 201 + i), quick: 220,
    });
    assert.deepEqual(page.errors, []);
  } finally { await page.close(); }
});
