// The 战略地图's information, as 阿拉神丁@qq laid it out (2026-11-19, docs/玩家反馈汇总与修复判断_2026-11-19_v0.3.8_战略界面信息.md): city tags give the
// name in its owner's ink and no rival's officer count; the city panel gives 武将 and 正规军, the 市集 and its prices on the tooltip;
// the standings sit over the log, a ruler there shows his land alone, the log folds to its newest line; 侦察, 出阵 and 运输 pick
// on the map without a list for the mouse, the keys and the pad keeping theirs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startGame, newCampaign, cmd } from './game.mjs';

let game, page;
before(async () => { game = await startGame({ width: 1440, height: 900 }); page = await game.open(); await newCampaign(page, '孙策'); }, { timeout: 180000 });
after(() => game?.close());

const clickCity = (id) => page.evaluate((id) => [...document.querySelectorAll('.ctag')].find((e) => e.firstChild?.textContent === window.__game.G.cityName(id)).click(), id);

test('a tag names its city in the owner\'s ink; a rival\'s officer count is gone, 无主 stays in sight', async () => {
  const r = await page.evaluate(() => {
    const { g, G } = window.__game, tag = (c) => [...document.querySelectorAll('.ctag')].find((e) => e.firstChild?.textContent === G.cityName(c.id));
    const own = g.cities.find((c) => c.faction === g.player), foe = g.cities.find((c) => c.faction !== g.player && c.faction !== G.NONE && c.officers.length), none = g.cities.find((c) => c.faction === G.NONE);
    const look = (c) => { const el = tag(c), s = el.querySelector('small'); return { text: s.textContent, shown: getComputedStyle(s).display !== 'none', far: el.classList.contains('far'), ink: getComputedStyle(el).color }; };
    return { own: look(own), foe: look(foe), none: look(none), n: own.officers.length };
  });
  assert.equal(r.own.text, `孙策·${r.n}将`);
  assert.ok(!r.foe.text.includes('将'), r.foe.text);
  assert.equal(r.own.shown, false); assert.equal(r.foe.shown, false, 'the owner shows only when pointed at');
  assert.equal(r.none.text, '无主'); assert.equal(r.none.shown, !r.none.far, 'in sight, but for the names-only far form');
  assert.notEqual(r.own.ink, r.foe.ink, 'each house its own ink');
});

test('the city panel gives 武将 and 正规军, and the 市集 keeps its prices on the tooltip', async () => {
  const want = await page.evaluate(() => { const { g, G } = window.__game, c = g.cities[g.factions[g.player].city]; return { id: c.id, n: c.officers.length, troops: G.troopsOf(g, c) }; });
  await clickCity(want.id);
  const stat = (k) => page.locator(`.citypanel .stats > div[data-k="${k}"] b`).textContent();
  assert.equal(Number(await stat('武将')), want.n);
  assert.equal(Number(await stat('正规军')), want.troops);
  const facs = await page.locator('.citypanel .facs').textContent();
  assert.ok(!facs.includes('米价') && !facs.includes('米市'), facs);
  const market = await page.evaluate((id) => window.__game.G.data().cities[id].facilities.market, want.id);
  if (market) assert.match(await page.locator('.citypanel .facs i', { hasText: '市集' }).getAttribute('title'), /100金买米\d+/);
  // a rival not scouted: neither the numbers nor the count
  const foe = await page.evaluate(() => { const { g, G } = window.__game; return g.cities.find((c) => c.faction !== g.player && c.faction !== G.NONE && c.officers.length).id; });
  await clickCity(foe);
  assert.equal(await page.locator('.citypanel .stats').count(), 0);
  assert.match(await page.locator('.citypanel').textContent(), /使用「侦察」可查看详细情报/);
  // the hover tip keeps the same secret, and gives it once the city is scouted
  await page.evaluate((id) => window.__game.strategy.focusCity(id), foe); await page.waitForTimeout(2500);
  const at = await page.evaluate((id) => window.__game.strategy.screenOfCity(id), foe);
  await page.mouse.move(at.x - 30, at.y + 20); await page.mouse.move(at.x, at.y + 4, { steps: 3 });
  await page.locator('#tip').waitFor({ state: 'visible', timeout: 5000 });
  const txt = await page.locator('#tip').textContent();
  assert.ok(txt.includes('未侦察') && !/\d将/.test(txt), txt);
  await page.evaluate((id) => { const { g } = window.__game; (g.scouted ||= {})[id] = g.year * 12 + g.month; }, foe);
  await clickCity(foe);
  assert.equal(Number(await stat('武将')), await page.evaluate((id) => window.__game.g.cities[id].officers.length, foe), 'a scouted rival gives 武将 too');
  await clickCity(want.id);
});

test('capped city stats turn green and command books show remaining over total', async () => {
  const saved = await page.evaluate(() => {
    const { g, G } = window.__game, cid = g.factions[g.player].city, c = g.cities[cid];
    const values = { land: c.land, industry: c.industry, pop: c.pop, gov: c.gov, disaster: c.disaster };
    c.land = G.developmentCap('land'); c.industry = G.developmentCap('industry'); c.pop = G.developmentCap('pop');
    c.gov = 100; c.disaster = 99; window.__game.debug.hud();
    const stats = [...document.querySelectorAll('.citypanel .stats > div[data-k]')];
    const expectedColor = (() => {
      const sample = document.createElement('span'); sample.style.color = 'var(--good)';
      document.body.append(sample); const color = getComputedStyle(sample).color; sample.remove(); return color;
    })();
    const books = document.querySelector('.topbar .books + b');
    return {
      cid, values, expectedColor,
      full: stats.filter((row) => ['人口', '土地', '产业', '统治', '防灾'].includes(row.dataset.k))
        .map((row) => [row.dataset.k, row.classList.contains('full'), getComputedStyle(row.querySelector('b')).color]),
      books: { text: books.textContent, total: books.dataset.total },
    };
  });
  try {
    assert.deepEqual(saved.full.map(([key, full]) => [key, full]), [
      ['人口', true], ['土地', true], ['产业', true], ['统治', true], ['防灾', true],
    ]);
    assert.ok(saved.full.every(([, , color]) => color === saved.expectedColor), JSON.stringify(saved.full));
    assert.match(saved.books.text, /^\d+\/\d+$/);
    assert.equal(saved.books.text.split('/')[1], saved.books.total);
  } finally {
    await page.evaluate(({ cid, values }) => {
      Object.assign(window.__game.g.cities[cid], values); window.__game.debug.hud();
    }, saved);
  }
});

test('the officer sheet keeps portrait art undistorted and aligns it with square equipment and radar', async () => {
  const { cid, id } = await page.evaluate(() => {
    const { g } = window.__game, cid = g.factions[g.player].city;
    return { cid, id: g.cities[cid].officers[0] };
  });
  await clickCity(cid);
  await page.locator(`.citypanel .roster [data-id="${id}"]`).click();
  await page.waitForSelector('.modal .ocard .ocard-tab-panel[data-view="equipment"]');
  const layout = await page.evaluate(() => {
    const card = document.querySelector('.modal .ocard'), art = card.querySelector(':scope > img, :scope > video, :scope > .ocard-art-empty, :scope > .ocard-art-media');
    const media = art.matches('img, video') ? art : art.querySelector('img, video');
    const slots = [...card.querySelectorAll('.ocard-equip-slot')].map((slot) => {
      const rect = slot.getBoundingClientRect(); return { width: rect.width, height: rect.height, bottom: rect.bottom };
    });
    const portrait = art.getBoundingClientRect();
    return {
      slots, portraitBottom: portrait.bottom, objectFit: getComputedStyle(media).objectFit,
      radar: !!card.querySelector('.ocard-radar'), books: document.querySelector('.topbar .books + b')?.textContent,
    };
  });
  assert.equal(layout.radar, true);
  assert.equal(layout.objectFit, 'contain');
  assert.equal(layout.slots.length, 2);
  assert.ok(layout.slots.every(({ width, height }) => Math.abs(width - height) <= 1), JSON.stringify(layout.slots));
  assert.ok(Math.abs(layout.portraitBottom - layout.slots[1].bottom) <= 1, JSON.stringify(layout));
  assert.match(layout.books, /^\d+\/\d+$/);
  await page.keyboard.press('Escape');
});

test('the army tab explains special troop damage and damage reduction bonuses', async () => {
  const saved = await page.evaluate(() => {
    const { g, G } = window.__game, city = g.cities[g.factions[g.player].city], id = city.officers[0];
    const officer = G.data().officers[id], faction = G.data().factions[city.faction];
    const snapshot = (value) => value === undefined ? undefined : structuredClone(value);
    const troops = snapshot(officer.troops), roster = snapshot(faction.battleRoster);
    officer.troops = { soldier: 'ashigaru', cavalry: 'steppe' };
    return { cid: city.id, id, factionId: city.faction, troops, roster };
  });
  const openArmy = async () => {
    await clickCity(saved.cid);
    await page.locator(`.citypanel .roster [data-id="${saved.id}"]`).click();
    await page.locator('.ocard-tabs [role="tab"]', { hasText: '军队' }).click();
  };
  const bonuses = () => page.locator('.ocard-unit').evaluateAll((cards) => Object.fromEntries(cards.map((card) => [
    card.querySelector('b').textContent, card.querySelector('.ocard-unit-bonus')?.textContent ?? '',
  ])));
  try {
    await openArmy();
    let shown = await bonuses();
    assert.match(shown['步兵'], /伤害 \+20%/);
    assert.match(shown['骑兵'], /伤害 \+20%/);
    assert.doesNotMatch(shown['步兵'], /较普通同类兵/);

    await page.keyboard.press('Escape');
    await page.evaluate((factionId) => {
      const { G } = window.__game, faction = G.data().factions[factionId];
      faction.battleRoster = {
        field: ['angel', 'crusader', 'archer', 'crossbowman', 'paladin', 'griffin', 'golddragon', 'druid', 'zombie', 'vampire'],
        city: ['angel', 'crusader', 'archer', 'crossbowman', 'paladin', 'griffin', 'golddragon', 'druid', 'zombie', 'vampire'],
      };
    }, saved.factionId);
    await openArmy();
    shown = await bonuses();
    assert.match(shown['天使'], /伤害 \+80%/);
    assert.match(shown['天使'], /所受伤害 -33%/);
    assert.match(shown['十字军'], /伤害 \+20%/);
    assert.match(shown['十字军'], /所受伤害 -25%/);
  } finally {
    if (await page.locator('.modal .ocard').count()) await page.keyboard.press('Escape');
    await page.evaluate(({ id, factionId, troops, roster }) => {
      const { G } = window.__game, officer = G.data().officers[id], faction = G.data().factions[factionId];
      if (troops === undefined) delete officer.troops; else officer.troops = troops;
      if (roster === undefined) delete faction.battleRoster; else faction.battleRoster = roster;
    }, { id: saved.id, factionId: saved.factionId, troops: saved.troops, roster: saved.roster });
  }
});

test('the standings sit over the log, which folds to its newest line and is remembered folded', async () => {
  await page.evaluate(() => { for (const t of ['一', '二', '三']) window.__game.debug.addLog(`第${t}条`); window.__game.debug.hud(); });
  const order = await page.evaluate(() => [...document.querySelector('.rightcol').children].map((e) => e.className));
  assert.match(order[0], /legend/); assert.match(order[1], /logwrap/);
  await page.locator('.logfold').click();
  const shown = () => page.evaluate(() => [...document.querySelectorAll('.logbox p')].filter((p) => p.offsetParent).map((p) => p.textContent));
  assert.deepEqual(await shown(), ['第三条']);
  assert.equal(await page.evaluate(() => localStorage.getItem('hd2d-log-fold')), '1');
  await page.evaluate(() => { window.__game.debug.addLog('第四条'); window.__game.debug.hud(); });
  assert.deepEqual(await shown(), ['第四条'], 'still folded after the HUD is drawn again');
  await page.locator('.logfold').click();
  assert.ok((await shown()).length >= 4);
});

test('the log records which city an officer joined a faction in', async () => {
  const joined = await page.evaluate(async () => {
    const { g, G, io } = window.__game;
    const city = g.cities.find((c) => c.faction !== g.player && c.faction !== G.NONE);
    const officer = g.factions[city.faction].ruler;
    await io.event({ type: 'join', id: officer, city: city.id, faction: city.faction });
    return { officer: G.data().officers[officer].name, city: G.cityName(city.id), faction: G.factionName(g, city.faction) };
  });
  assert.equal(await page.locator('.logbox p').first().textContent(),
    `${joined.officer}在${joined.city}城投靠${joined.faction}势力`);
});

test('the faction standings fold and retain their state after the HUD is redrawn', async () => {
  assert.equal(await page.locator('.legenditems').getAttribute('hidden'), '');
  assert.equal(await page.locator('.legendfold').getAttribute('aria-expanded'), 'false', 'the standings start folded');
  const ids = await page.locator('.legend .lg').evaluateAll((buttons) => buttons.map((b) => Number(b.dataset.f)));
  const foreign = await page.evaluate(() => [...window.__game.G.FOREIGN_FACTIONS]);
  const firstForeign = ids.findIndex((id) => foreign.includes(id));
  assert.ok(firstForeign >= 0, 'foreign factions are shown');
  assert.ok(ids.slice(firstForeign).every((id) => foreign.includes(id)), 'all foreign factions follow the ordinary factions');
  await page.locator('.legendfold').click();
  assert.equal(await page.locator('.legenditems').getAttribute('hidden'), null);
  assert.equal(await page.evaluate(() => localStorage.getItem('hd2d-faction-fold')), '0');
  await page.evaluate(() => window.__game.debug.hud());
  assert.equal(await page.locator('.legenditems').getAttribute('hidden'), null);
  assert.equal(await page.locator('.legendfold').getAttribute('aria-expanded'), 'true');
  await page.locator('.legendfold').click();
  assert.equal(await page.locator('.legenditems').getAttribute('hidden'), '');
  assert.equal(await page.evaluate(() => localStorage.getItem('hd2d-faction-fold')), '1');
  await page.evaluate(() => window.__game.debug.hud());
  assert.equal(await page.locator('.legenditems').getAttribute('hidden'), '');
  assert.equal(await page.locator('.legendfold').getAttribute('aria-expanded'), 'false');
});

test('a ruler in the standings shows his land alone, without touching the 势力 setting', async () => {
  const before = await page.evaluate(() => localStorage.getItem('hd2d-territory'));
  const lg = page.locator('.legend .lg').nth(1), f = Number(await lg.getAttribute('data-f'));
  await lg.click();
  assert.deepEqual(await page.evaluate(() => [window.__game.strategy.territoryOn, window.__game.strategy.territoryOnly]), [true, f]);
  assert.equal(await page.locator('.legend .lg.only').count(), 1);
  assert.equal(await page.locator('.terrbtn').getAttribute('aria-pressed'), 'false');
  await lg.click();
  assert.equal(await page.evaluate(() => window.__game.strategy.territoryOnly), null);
  assert.equal(await page.evaluate(() => localStorage.getItem('hd2d-territory')), before);
  await lg.click(); await page.locator('.terrbtn').click(); // 势力 from one ruler's view: every house's
  assert.deepEqual(await page.evaluate(() => [window.__game.strategy.territoryOn, window.__game.strategy.territoryOnly]), [true, null]);
  assert.equal(await page.locator('.terrbtn').getAttribute('aria-pressed'), 'true');
  await page.locator('.terrbtn').click();
  assert.deepEqual(page.errors, []);
});

test('出阵 picks on the map without a list for the mouse; the keys bring the list back', async () => {
  const own = await page.evaluate(() => window.__game.g.factions[window.__game.g.player].city);
  await clickCity(own);
  await page.mouse.move(700, 500); await page.mouse.move(710, 505);
  await cmd(page, '军', '出阵');
  await page.waitForSelector('.mappick.nolist');
  const names = () => page.evaluate(() => [...document.querySelectorAll('.mappick .chips .btn')].filter((b) => b.offsetParent).map((b) => b.textContent));
  assert.deepEqual((await names()).map((t) => t.replace(/Esc$/, '')), ['取消']);
  assert.match(await page.locator('.mappick').textContent(), /点选地图上发光的城市/);
  await page.keyboard.press('Tab');
  const listed = await names();
  assert.ok(listed.length > 1 && listed.every((t) => !/\d将/.test(t)), listed.join(' | '));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.mappick'));
});

// 调遣 (once 移动, 2026-11-20) picks as 出阵 does: no list for the mouse; a city already at 10 does not glow, and the room the
// one picked has left is told when the officers are chosen. Last here: it fills a neighbour and empties another.
test('调遣 picks on the map without a list; a full city does not glow; the officer picker tells the room left', async () => {
  const [own, full, open] = await page.evaluate(() => {
    const { g, G } = window.__game, own = g.factions[g.player].city, [a, b] = G.roads(own);
    const spare = g.cities.filter((c) => c.id !== own && c.id !== a && c.id !== b).flatMap((c) => c.officers).slice(0, 10);
    Object.assign(g.cities[a], { faction: g.player, officers: spare }); Object.assign(g.cities[b], { faction: G.NONE, officers: [] });
    window.__game.strategy.refresh(g); return [own, a, b];
  });
  await clickCity(own);
  await page.mouse.move(700, 500); await page.mouse.move(710, 505);
  await cmd(page, '军', '调遣');
  await page.waitForSelector('.mappick.nolist');
  assert.match(await page.locator('.mappick h4').textContent(), /移动到哪座城池？/);
  assert.match(await page.locator('.mappick').textContent(), /点选地图上发光的城市/);
  const glow = await page.evaluate(() => [...document.querySelectorAll('.ctag.cand')].map((e) => e.firstChild.textContent));
  const nameOf = (id) => page.evaluate((id) => window.__game.G.cityName(id), id);
  assert.ok(glow.includes(await nameOf(open)), glow.join(' | '));
  assert.ok(!glow.includes(await nameOf(full)), `${await nameOf(full)} has 10 and must not glow`);
  await page.keyboard.press('Tab'); // the keys bring the list back, with the count
  const chip = page.locator('.mappick .chips .btn', { hasText: await nameOf(open) });
  assert.match(await chip.textContent(), /0\/10/);
  await chip.focus(); await page.keyboard.press('Enter'); // a keys player's pick (a mouse click would hide the list again)
  await page.waitForSelector('.modal');
  assert.match(await page.locator('.modal').first().textContent(), new RegExp(`选择调往${await nameOf(open)}的武将（还可进 10 人）`));
  await page.keyboard.press('Escape');
  assert.deepEqual(page.errors, []);
});

test('the advisor popup and right log report a ready search-queue officer', async () => {
  const expected = await page.evaluate(() => {
    const { g, G } = window.__game;
    const backup = {
      year: g.year,
      delegatedHires: g.delegatedHires,
      officers: g.officers.map((officer) => ({
        status: officer.status, loc: officer.loc, hasLoc: Object.prototype.hasOwnProperty.call(officer, 'loc'),
      })),
      cities: g.cities.map((city) => [...city.officers]),
    };
    g.delegatedHires = [];
    g.year = 300;
    for (const officer of g.officers) if (officer.status === G.UNAPPEARED || officer.status === G.RONIN) officer.status = G.DEAD;
    const target = G.citiesOf(g, g.player).find((city) => city.officers.length < 10
      && G.searchQueue(city.id).some((id) => G.debutInfo(id).year <= g.year));
    if (!target) throw new Error('test needs a player city with room and a search queue');
    const queueHead = G.searchQueue(target.id).find((id) => G.debutInfo(id).year <= g.year);
    if (queueHead == null) throw new Error('test needs an unrevealed officer in the target search queue');
    g.officers[queueHead].status = G.UNAPPEARED;
    if (!G.cityTalent(g, target.id).head?.ready) throw new Error('test needs a ready search-queue head');
    const advisor = G.citiesOf(g, g.player).flatMap((city) => city.officers).map((id) => g.officers[id])
      .filter((officer) => officer?.status === G.SERVING)
      .sort((a, b) => G.intelligence(b) - G.intelligence(a))[0];
    if (!advisor) throw new Error('test setup did not create an advisor report');
    return {
      advisor: G.name(advisor.id), target: target.id, targetName: G.cityName(target.id), candidate: G.name(queueHead), backup,
    };
  });
  const reports = page.locator('.logbox p').filter({ hasText: '军师提示' });
  const firstReportCount = await reports.count();
  await page.evaluate(() => { void window.__game.io.playerTurn(); });
  const prompt = page.locator('.modal[data-dialog-title="军师提示"]');
  await prompt.waitFor();
  await page.waitForFunction((count) => [...document.querySelectorAll('.logbox p')].filter((el) => el.textContent.includes('军师提示')).length > count, firstReportCount);
  const promptText = await prompt.textContent(), logText = await reports.first().textContent();
  for (const text of [promptText, logText]) {
    assert.ok(text.includes(expected.advisor), text);
    assert.ok(text.includes(expected.targetName), text);
    assert.ok(text.includes(expected.candidate), text);
    assert.ok(text.includes('可寻访'), text);
  }
  await prompt.locator('.btn.primary').click();
  await page.evaluate((backup) => {
    const { g } = window.__game;
    g.year = backup.year;
    if (backup.delegatedHires === undefined) delete g.delegatedHires;
    else g.delegatedHires = backup.delegatedHires;
    g.officers.forEach((officer, id) => {
      officer.status = backup.officers[id].status;
      if (backup.officers[id].hasLoc) officer.loc = backup.officers[id].loc;
      else delete officer.loc;
    });
    g.cities.forEach((city, id) => { city.officers = backup.cities[id]; });
  }, expected.backup);
  assert.deepEqual(page.errors, []);
});

test('the delegation button is transparent while off and uses the seasonal active color', async () => {
  const state = await page.evaluate(() => {
    const { g, G, strategy } = window.__game;
    const ruler = g.factions[g.player].ruler;
    const city = G.citiesOf(g, g.player).find((c) => c.officers.includes(ruler));
    if (!city) throw new Error('test needs a player city with a governor');
    const state = { city: city.id, month: g.month, delegated: city.delegated };
    city.delegated = false; g.month = 0; strategy.refresh(g);
    return state;
  });
  await clickCity(state.city);
  const toggle = page.locator('.citypanel .delegation-toggle');
  const off = await page.evaluate((cityId) => {
    const button = document.querySelector('.citypanel .delegation-toggle');
    const hint = [...document.querySelectorAll('.citypanel header .hint')].find((item) => item.textContent.includes('君主所在'));
    const tag = [...document.querySelectorAll('.ctag')].find((item) => item.firstChild?.textContent === window.__game.G.cityName(cityId));
    return { text: button.textContent, bg: getComputedStyle(button).backgroundColor, color: getComputedStyle(button).color,
      hintColor: getComputedStyle(hint).color, marker: tag.querySelector('.ctag-delegated-mark')?.textContent ?? null };
  }, state.city);
  assert.equal(off.text, '委任');
  assert.equal(off.bg, 'rgba(0, 0, 0, 0)');
  assert.equal(off.color, off.hintColor);
  assert.equal(off.marker, null);
  for (const month of [0, 3, 6, 9]) {
    await page.evaluate((m) => { const { g, strategy } = window.__game; g.month = m; strategy.refresh(g); }, month);
    const color = await page.evaluate(() => {
      const button = document.querySelector('.citypanel .delegation-toggle');
      const hint = [...document.querySelectorAll('.citypanel header .hint')].find((item) => item.textContent.includes('君主所在'));
      return [getComputedStyle(button).color, getComputedStyle(hint).color];
    });
    assert.equal(color[0], color[1]);
  }
  await toggle.click();
  for (const [month, background] of [[0, 'rgb(255, 179, 71)'], [3, 'rgb(255, 179, 71)'], [6, 'rgb(51, 153, 255)'], [9, 'rgb(255, 179, 71)']]) {
    await page.evaluate((m) => { const { g, strategy } = window.__game; g.month = m; strategy.refresh(g); }, month);
    const active = await page.evaluate((cityId) => {
      const { g, G, strategy } = window.__game;
      const button = document.querySelector('.citypanel .delegation-toggle');
      const hint = [...document.querySelectorAll('.citypanel header .hint')].find((item) => item.textContent.includes('君主所在'));
      const tag = [...document.querySelectorAll('.ctag')].find((item) => item.firstChild?.textContent === G.cityName(cityId));
      const city = g.cities[cityId], wasDelegated = city.delegated;
      city.delegated = false; strategy.refresh(g);
      const normalTagStyle = getComputedStyle(tag);
      const normalTagBg = normalTagStyle.backgroundColor, normalTagColor = normalTagStyle.color;
      const normalTagStripe = normalTagStyle.borderLeftColor, normalTagBorderLeftWidth = Number.parseFloat(normalTagStyle.borderLeftWidth);
      city.delegated = wasDelegated; strategy.refresh(g);
      const tagStyle = getComputedStyle(tag);
      return { text: button.textContent, bg: getComputedStyle(button).backgroundColor,
        color: getComputedStyle(button).color, hintColor: getComputedStyle(hint).color,
        tagBg: tagStyle.backgroundColor, normalTagBg, tagColor: tagStyle.color, normalTagColor,
        outlineColor: tagStyle.outlineColor, outlineWidth: Number.parseFloat(tagStyle.outlineWidth),
        tagBorderLeftWidth: Number.parseFloat(tagStyle.borderLeftWidth), normalTagBorderLeftWidth,
        tagStripe: tagStyle.borderLeftColor, normalTagStripe,
        delegated: tag.classList.contains('delegated'), marker: tag.querySelector('.ctag-delegated-mark')?.textContent };
    }, state.city);
    assert.equal(active.text, '委任中');
    assert.equal(active.bg, background);
    assert.equal(active.color, active.hintColor);
    assert.equal(active.tagBg, active.normalTagBg);
    assert.equal(active.tagColor, active.normalTagColor);
    assert.equal(active.outlineColor, 'rgb(255, 220, 77)');
    assert.equal(active.outlineWidth, 3);
    assert.ok(active.tagBorderLeftWidth >= active.normalTagBorderLeftWidth);
    assert.equal(active.tagStripe, active.normalTagStripe);
    assert.equal(active.delegated, true);
    assert.equal(active.marker, '委');
  }
  await toggle.click();
  if (state.delegated) await toggle.click();
  await page.evaluate((m) => { const { g, strategy } = window.__game; g.month = m; strategy.refresh(g); }, state.month);
});

test('end-of-turn delegation uses the same visible strategy plaque as AI turns', async () => {
  const state = await page.evaluate(() => {
    const { g, G, io } = window.__game, city = G.citiesOf(g, g.player)[0];
    const old = { delegated: g.cities.map((c) => !!c.delegated), officers: [...city.officers] };
    for (const c of g.cities) c.delegated = false;
    city.delegated = true; city.officers = [];
    void io.afterPlayerTurn(g.player);
    return { city: city.id, old };
  });
  const plaque = page.locator('.aiturn');
  await plaque.waitFor();
  assert.match(await plaque.textContent(), /势力委任中/);
  await page.waitForTimeout(100);
  assert.equal(await plaque.count(), 1);
  await plaque.waitFor({ state: 'detached', timeout: 5000 });
  await page.evaluate(({ cityId, old }) => {
    const { g, strategy } = window.__game;
    g.cities.forEach((city, id) => { city.delegated = old.delegated[id]; });
    g.cities[cityId].officers = old.officers;
    strategy.refresh(g);
  }, { cityId: state.city, old: state.old });
});
