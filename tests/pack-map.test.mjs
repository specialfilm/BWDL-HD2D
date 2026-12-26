// A data pack on the 战略地图 (docs/战略地图数据包扩展设计_2026-11-17.md, 第 2 期): the test pack (tools/fixtures/packs/test-faction,
// served as mods/test-faction) adds three towns, six roads and a ninth house, 越. Its towns stand on the 3D sand table and the 2D
// map, its house can be played, a war on a new town is fought on the borrowed battlefield, and its records keep to their own slots.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startGame, newCampaign, skipIntro, openSystemMenu } from './game.mjs';

const FIX = new URL('../tools/fixtures/packs/test-faction/', import.meta.url);
const servePack = (ctx) => ctx.route(/\/mods\/test-faction\/[a-z]+\.json$/, (r) => {
  const f = new URL(r.request().url().split('/').pop(), FIX);
  return fs.existsSync(f) ? r.fulfill({ path: fileURLToPath(f), contentType: 'application/json' }) : r.fulfill({ status: 404 });
});
const EXPANSION = new URL('../mods/unpack-expansion/', import.meta.url);
const MAP_TEST = new URL('../mods/three-kingdoms-test/', import.meta.url);
const serveExpansion = (seen) => async (ctx) => {
  await ctx.route(/\/mods\/unpack-expansion\/[a-z-]+\.json$/, (r) => {
    const f = new URL(r.request().url().split('/').pop(), EXPANSION);
    return fs.existsSync(f) ? r.fulfill({ path: fileURLToPath(f), contentType: 'application/json' }) : r.fulfill({ status: 404 });
  });
};
const serveMapTest = (seen) => async (ctx) => {
  await ctx.route(/\/mods\/three-kingdoms-test\/[a-z-]+\.json$/, (r) => {
    const f = new URL(r.request().url().split('/').pop(), MAP_TEST);
    return fs.existsSync(f) ? r.fulfill({ path: fileURLToPath(f), contentType: 'application/json' }) : r.fulfill({ status: 404 });
  });
};

let game;
before(async () => { game = await startGame(); });
after(() => game?.close());

// Every city on screen once the view is brought to it, at a finite place.
const everyCityShown = (page) => page.evaluate(async () => {
  const { g, strategy } = window.__game, out = [];
  for (const c of g.cities) {
    strategy.focusCity(c.id);
    await new Promise((r) => setTimeout(r, 400));
    const p = strategy.screenOfCity(c.id);
    if (!(p && Number.isFinite(p.x) && p.x > 0 && p.y > 0 && p.x < innerWidth && p.y < innerHeight)) out.push(c.id);
  }
  return out;
});

test('the sand table: 越 is played, its towns stand on the board and its land is tinted', async () => {
  const page = await game.open('&pack=test-faction', { setup: servePack });
  await newCampaign(page, '勾践');
  const r = await page.evaluate(() => {
    const { g, G } = window.__game;
    return { cities: g.cities.length, player: g.player, pack: g.pack, home: G.cityName(g.factions[g.player].city), mine: g.cities.filter((c) => c.faction === 8).length };
  });
  assert.deepEqual(r, { cities: 33, player: 8, pack: { id: 'test-faction', version: '1.2.0' }, home: '会稽', mine: 3 });
  assert.deepEqual(await everyCityShown(page), []);
  assert.deepEqual(page.errors, []);
});

test('the 2D map: a tag and a seat for every city, the new ones included', async () => {
  const page = await game.open('&flat&pack=test-faction', { setup: servePack });
  await newCampaign(page, '刘备');
  const tags = await page.evaluate(() => document.querySelectorAll('.flatstrategy .labels .ctag').length);
  assert.equal(tags, 33);
  assert.deepEqual(await everyCityShown(page), []);
  assert.deepEqual(page.errors, []);
});

test('银月城 uses the large Japanese city template on both maps', async () => {
  const seen3d = [], page = await game.open('&pack=unpack-expansion', { setup: serveExpansion(seen3d) });
  const city = await page.evaluate(() => {
    const { G, strategy } = window.__game, d = G.data(), c = d.cities.find((x) => x.name === '银月城');
    let cityY = null;
    strategy.scene.traverse((o) => {
      if (o.isCSS2DObject && o.element.querySelector('.ctag')?.dataset.cityId === String(c.id)) cityY = o.parent.position.y;
    });
    return {
      cityId: c.id,
      coords: [c.lon, c.lat],
      cityY,
      tier: c.tier, style: c.style, like: d.cities[c.like].name,
      stats: [c.pop, c.land, c.industry, c.gov], facilities: c.facilities,
      map: JSON.stringify(d.maps[c.id]) === JSON.stringify(d.maps[c.like]),
      deployment: JSON.stringify(d.deploy[c.id]) === JSON.stringify(d.deploy[c.like]),
      road: c.roads.map((id) => d.cities[id].name).sort(),
    };
  });
  const { cityId, cityY, ...details } = city;
  assert.deepEqual(details, {
    coords: [140.5, 25.34],
    tier: 'major', style: 'japan', like: '建业',
    stats: [500, 500, 500, 70],
    facilities: { weapons: true, school: true, market: true, hospital: true },
    map: true, deployment: true, road: ['那霸', '邪马台'],
  });
  assert.deepEqual(page.errors, []);
  await page.close();

  const seen2d = [], flat = await game.open('&flat&pack=unpack-expansion', { setup: serveExpansion(seen2d) });
  assert.deepEqual(flat.errors, []);
  await flat.close();
});

test('Silvermoon is included in the three kingdoms map pack', async () => {
  const seen3d = [], page = await game.open('&pack=three-kingdoms-test', { setup: serveMapTest(seen3d) });
  const city = await page.evaluate(() => {
    const { G, strategy } = window.__game, d = G.data(), c = d.cities.find((x) => x.name === '银月城');
    return {
      cityId: c.id, version: d.pack.version, coords: [c.lon, c.lat], tier: c.tier, style: c.style,
      like: d.cities[c.like].name, stats: [c.pop, c.land, c.industry, c.gov], ambience: c.ambience,
      ignoreTerrainConflicts: c.ignoreTerrainConflicts,
      map: JSON.stringify(d.maps[c.id]) === JSON.stringify(d.maps[c.like]),
      deployment: JSON.stringify(d.deploy[c.id]) === JSON.stringify(d.deploy[c.like]),
      roads: c.roads.map((id) => d.cities[id].name).sort(),
    };
  });
  assert.deepEqual(city, {
    cityId: 65, version: '1.10', coords: [102.39, 42.8326], tier: 'major', style: 'japan',
    like: '建业', stats: [500, 500, 500, 70], ambience: undefined,
    ignoreTerrainConflicts: true, map: true, deployment: true,
    roads: ['河湟', '单于庭', '西凉'],
  });
  assert.deepEqual(page.errors, []);
  await page.close();

  const seen2d = [], flat = await game.open('&flat&pack=three-kingdoms-test', { setup: serveMapTest(seen2d) });
  assert.deepEqual(flat.errors, []);
  await flat.close();
});

test('a war on a new town is fought on the battlefield it borrows', async () => {
  const page = await game.open('&pack=test-faction', { setup: servePack });
  await page.evaluate(async () => { (await import('./src/pace.js')).setPace(4); (await import('./src/vignette.js')).setVignettes(false); });
  await newCampaign(page, '孙策');
  const war = await page.evaluate(() => {
    const { g, G, debug } = window.__game, to = 30; // 会稽, held by 越, on the road from 建业
    const home = g.cities.find((c) => c.faction === g.player && c.officers.length && G.roads(c.id).includes(to))?.id;
    if (home == null) return { road: false };
    for (const id of [...g.cities[home].officers, ...g.cities[to].officers]) g.officers[id].soldiers ||= 500;
    const ids = g.cities[home].officers.slice(0, 3);
    debug.fieldWar(debug.setupWar(g, { from: home, to, ids, commander: ids[0], gold: 100, rice: 400 }), 'att');
    return { road: true, field: G.cityName(G.fieldArtOf(to)) };
  });
  assert.deepEqual(war, { road: true, field: '建安' });
  await page.waitForFunction(() => window.__game.war?.finishDeploy && document.body.dataset.screen === 'war', null, { timeout: 30000 });
  const f = await page.evaluate(() => {
    const { war, G } = window.__game, f = war.field, D = G.data(), like = D.cities[30].like;
    return { city: f.war.city, map: JSON.stringify(f.map) === JSON.stringify(D.maps[like]), att: f.units.filter((u) => u.side === 'att').length, def: f.units.filter((u) => u.side === 'def').length };
  });
  assert.equal(f.city, 30);
  assert.ok(f.map, 'the war map is 建安\'s');
  assert.ok(f.att > 0 && f.def > 0, JSON.stringify(f));
  assert.deepEqual(page.errors, []);
});

test('a pack\'s record keeps to its own slots, and loads back on the pack only', async () => {
  const page = await game.open('&pack=test-faction', { setup: servePack });
  await newCampaign(page, '勾践');
  const saved = await page.evaluate(() => { const { g, G } = window.__game; G.save(g, 1); return Object.keys(localStorage).filter((k) => k.startsWith('haou-hd2d-save')); });
  assert.deepEqual(saved, ['haou-hd2d-save@test-faction:1']);
  const record = await page.evaluate(() => localStorage.getItem('haou-hd2d-save@test-faction:1'));
  assert.equal(JSON.parse(record).packName, '测试势力');
  await openSystemMenu(page);
  await page.locator('.sysmenu-list button', { hasText: '读取进度' }).click();
  const archive = page.locator('.shade .slot', { hasText: '记录一' });
  await archive.waitFor();
  assert.match(await archive.innerText(), /测试势力/);
  await page.locator('.shade .btn', { hasText: '取消' }).click();
  const seed = (ctx) => ctx.addInitScript((s) => localStorage.setItem('haou-hd2d-save@test-faction:1', s), record);

  // The base game sees no record.
  const base = await game.open('&pack=none', { setup: seed });
  await skipIntro(base);
  assert.equal(await base.getByText('继续记录').count(), 0);

  // The pack continues it, on 越's turn with the three towns.
  const back = await game.open('&pack=test-faction', { setup: async (ctx) => { await servePack(ctx); await seed(ctx); } });
  await skipIntro(back);
  await back.getByText('继续记录').click();
  await back.waitForFunction(() => document.body.dataset.screen === 'strategy' && window.__game.g?.current === window.__game.g.player, null, { timeout: 60000 });
  assert.deepEqual(await back.evaluate(() => { const g = window.__game.g; return [g.player, g.cities.length, g.pack.id]; }), [8, 33, 'test-faction']);
  assert.deepEqual([...base.errors, ...back.errors], []);
});
