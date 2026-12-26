// The strategy command menu (方案: docs/战略命令栏弹出菜单方案_2026-11-14.md): the dock is one row of groups, and a
// group opens its commands in a list above it, each row saying what the command does or why it cannot be done here.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startGame, newCampaign, closeMessages, openCmds, cmd } from './game.mjs';

let game, page, names;
before(async () => {
  game = await startGame({ width: 1440, height: 900 }); page = await game.open(); await newCampaign(page, '刘备');
  await page.waitForSelector('.dock');
  // A second city of ours next door, to change cities with.
  names = await page.evaluate(() => {
    const { g, G } = window.__game, home = g.factions[g.player].city;
    const other = G.roads(home).find((c) => g.cities[c].faction === G.NONE) ?? G.roads(home)[0];
    g.cities[other].faction = g.player; if (!g.cities[other].officers.length) { const id = g.cities[home].officers[1]; g.cities[home].officers = g.cities[home].officers.filter((x) => x !== id); g.cities[other].officers.push(id); }
    window.__game.strategy.refresh(g);
    return [G.cityName(home), G.cityName(other)];
  });
});
after(() => game?.close());

const pick = (n) => page.evaluate((n) => [...document.querySelectorAll('.ctag')].find((e) => e.textContent.includes(n)).click(), n);
const tabOn = () => page.evaluate(() => document.querySelector('.dock .tabs .btn.on')?.dataset.tab ?? null);
const shown = () => page.evaluate(() => { const a = document.querySelector('.dock .acts'); return !!a && !a.hidden; });
const rows = () => page.evaluate(() => [...document.querySelectorAll('.dock .acts .cmd')].map((r) => ({ name: r.querySelector('b').textContent, note: r.querySelector('small').textContent, off: r.disabled, free: !!r.querySelector('.free') })));
const tabBtn = (t) => page.locator(`.dock .tabs .btn[data-tab="${t}"]`);
const redraw = () => page.evaluate(() => window.__game.debug.hud());

test('the five dock buttons use loaded, accessible icons', async () => {
  await page.waitForFunction(() => [...document.querySelectorAll('.dock .tabs .btn img')].length === 5 &&
    [...document.querySelectorAll('.dock .tabs .btn img')].every((img) => img.complete && img.naturalWidth > 0));
  const icons = await page.locator('.dock .tabs .btn').evaluateAll((buttons) => buttons.map((b) => ({
    tab: b.dataset.tab, label: b.getAttribute('aria-label'), alt: b.querySelector('img')?.alt,
    text: b.querySelector('.tab-label')?.textContent, labelVisible: !!b.querySelector('.tab-label')?.getClientRects().length,
    background: getComputedStyle(b).backgroundImage, backgroundColor: getComputedStyle(b).backgroundColor,
    src: b.querySelector('img')?.getAttribute('src'), loaded: b.querySelector('img')?.naturalWidth > 0,
  })));
  assert.deepEqual(icons, [
    { tab: '城', label: '城', alt: '', text: '城', labelVisible: true, background: 'none', backgroundColor: 'rgba(0, 0, 0, 0)', src: 'assets/ai/menu/city.webp?v=2', loaded: true },
    { tab: '军', label: '军', alt: '', text: '军', labelVisible: true, background: 'none', backgroundColor: 'rgba(0, 0, 0, 0)', src: 'assets/ai/menu/army.webp?v=2', loaded: true },
    { tab: '仓', label: '仓', alt: '', text: '仓', labelVisible: true, background: 'none', backgroundColor: 'rgba(0, 0, 0, 0)', src: 'assets/ai/menu/Warehouse.webp?v=2', loaded: true },
    { tab: '町', label: '町', alt: '', text: '町', labelVisible: true, background: 'none', backgroundColor: 'rgba(0, 0, 0, 0)', src: 'assets/ai/menu/street.webp?v=2', loaded: true },
    { tab: '谋', label: '谋', alt: '', text: '谋', labelVisible: true, background: 'none', backgroundColor: 'rgba(0, 0, 0, 0)', src: 'assets/ai/menu/Diplomacy.webp?v=2', loaded: true },
  ]);
});

test('a city opens with the list closed; a group opens, swaps and closes it', async () => {
  assert.equal(await shown(), false); assert.equal(await tabOn(), null);
  assert.equal(await page.locator('.dock .hint').count(), 0, 'the hint line is gone');
  await tabBtn('町').click(); assert.equal(await tabOn(), '町'); assert.equal(await shown(), true);
  const selectedStyle = await tabBtn('町').evaluate((b) => {
    const style = getComputedStyle(b);
    return { background: style.backgroundImage, border: style.borderTopColor };
  });
  assert.match(selectedStyle.background, /^linear-gradient\(/);
  assert.equal(selectedStyle.border, 'rgb(255, 216, 144)');
  await tabBtn('军').click(); assert.equal(await tabOn(), '军', 'another group takes its place');
  await tabBtn('军').click(); assert.equal(await shown(), false, 'the same group again closes it');
});

test('autumn command labels use darker city-information colors', async () => {
  const season = await page.evaluate(() => document.body.dataset.season);
  try {
    await page.evaluate(() => { document.body.dataset.season = 's2'; });
    await openCmds(page, '城');
    const colors = await page.locator('.dock .acts .cmd').first().evaluate((button) => ({
      command: getComputedStyle(button).color,
      note: getComputedStyle(button.querySelector('small')).color,
    }));
    assert.deepEqual(colors, { command: 'rgb(46, 34, 24)', note: 'rgb(84, 66, 50)' });
  } finally {
    if (await shown()) await tabBtn('城').click();
    await page.evaluate((s) => { document.body.dataset.season = s; }, season);
  }
});

test('each row says what it does, or why it cannot be done', async () => {
  await openCmds(page, '町');
  assert.deepEqual((await rows()).map((r) => [r.name, r.note, r.off]), [
    ['米市', '买米或卖米', false], ['卖宝', '没有宝物', true], ['医馆', '没有负伤的武将', true],
    ['书馆', '此城没有书馆', true], ['武馆', '此城没有武馆', true], ['铁铺', '为武将购买武器与防具', false], ['珍宝行', '买卖可搜索珍宝', false]]);
  await openCmds(page, '军');
  assert.deepEqual((await rows()).filter((r) => r.free).map((r) => r.name), ['分兵', '任命']);
  await tabBtn('军').click();
});

test('米市 tabs preview the matching scene and open the old rice sliders', async () => {
  const preview = page.locator('.rice-market-layout .choice-preview');
  await cmd(page, '町', '米市');
  const sell = page.locator('.rice-market-tab[data-mode="sell"]');
  await sell.hover();
  await page.waitForFunction(() => {
    const box = document.querySelector('.rice-market-layout .choice-preview');
    return box?.dataset.scene === 'rice-sell' && box.querySelector('canvas')?.width === 640;
  });
  await sell.click();
  await page.waitForSelector('.modal input[type="range"]');
  assert.match(await page.locator('.modal').last().textContent(), /卖100米得金/);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.modal'));

  await cmd(page, '町', '米市');
  const buy = page.locator('.rice-market-tab[data-mode="buy"]');
  await buy.hover();
  await page.waitForFunction(() => {
    const box = document.querySelector('.rice-market-layout .choice-preview');
    return box?.dataset.scene === 'rice-buy' && box.querySelector('canvas')?.width === 640;
  });
  await buy.click();
  await page.waitForSelector('.modal input[type="range"]');
  assert.match(await page.locator('.modal').last().textContent(), /100金可买米/);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.modal'));
  assert.equal(await preview.count(), 0, 'the picker closes before the original slider opens');
});

test('开发 choices are vertical and hovering shows the matching event thumbnail', async () => {
  await cmd(page, '城', '开发');
  const list = page.locator('.dev-field-list');
  assert.equal(await list.evaluate((node) => getComputedStyle(node).flexDirection), 'column');
  const industry = page.locator('.dev-field-option[data-k="industry"]');
  await industry.hover();
  await page.waitForFunction(() => {
    const box = document.querySelector('.dev-field-layout .choice-preview');
    return box?.dataset.scene === 'industry' && box.querySelector('canvas')?.width === 640;
  });
  await page.locator('.dev-field-option[data-k="pop"]').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.modal')].some((dialog) => dialog.textContent.includes('选择执行的武将')));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.modal'));
});

test('capped development fields and domestic commands are disabled with reasons', async () => {
  const saved = await page.evaluate(() => {
    const { g, G } = window.__game, cid = g.factions[g.player].city, c = g.cities[cid];
    const values = { land: c.land, industry: c.industry, pop: c.pop, disaster: c.disaster, books: g.books };
    c.land = G.developmentCap('land'); c.industry = Math.max(0, G.developmentCap('industry') - 1);
    c.pop = Math.max(0, G.developmentCap('pop') - 1); c.disaster = 99; g.books = Math.max(1, g.books);
    window.__game.debug.hud();
    return { cid, values };
  });
  try {
    await openCmds(page, '城');
    let rows = await page.evaluate(() => [...document.querySelectorAll('.dock .acts .cmd')].map((button) => ({
      name: button.querySelector('b').textContent, note: button.querySelector('small').textContent, disabled: button.disabled,
    })));
    assert.deepEqual(rows.find((row) => row.name === '防灾'), { name: '防灾', note: '防灾已满', disabled: true });
    assert.equal(rows.find((row) => row.name === '开发').disabled, false);
    await page.locator('.dock .acts .cmd').filter({ hasText: '开发' }).evaluate((button) => button.click());
    const fields = await page.locator('.dev-field-option').evaluateAll((buttons) => buttons.map((button) => ({
      name: button.dataset.k, disabled: button.disabled, reason: button.querySelector('.dev-field-limit')?.textContent ?? '',
    })));
    assert.deepEqual(fields, [
      { name: 'land', disabled: true, reason: '土地已达到上限' },
      { name: 'industry', disabled: false, reason: '' },
      { name: 'pop', disabled: false, reason: '' },
    ]);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.modal'));

    await page.evaluate(() => {
      const { g, G } = window.__game, c = g.cities[g.factions[g.player].city];
      c.land = G.developmentCap('land'); c.industry = G.developmentCap('industry'); c.pop = G.developmentCap('pop');
      window.__game.debug.hud();
    });
    await openCmds(page, '城');
    rows = await page.evaluate(() => [...document.querySelectorAll('.dock .acts .cmd')].map((button) => ({
      name: button.querySelector('b').textContent, note: button.querySelector('small').textContent, disabled: button.disabled,
    })));
    assert.deepEqual(rows.find((row) => row.name === '开发'), { name: '开发', note: '土地、产业、人口均已达到上限', disabled: true });
  } finally {
    await page.keyboard.press('Escape');
    await page.evaluate(({ cid, values }) => {
      const { g } = window.__game, c = g.cities[cid], { books, ...cityValues } = values;
      Object.assign(c, cityValues); g.books = books; window.__game.debug.hud();
    }, saved);
  }
});

test('reward selection excludes officers with loyalty 90 or higher', async () => {
  const saved = await page.evaluate(() => {
    const { g } = window.__game, cid = g.factions[g.player].city, c = g.cities[cid];
    const loyalty = Object.fromEntries(c.officers.map((id) => [id, g.officers[id].loyalty]));
    c.officers.forEach((id, i) => { g.officers[id].loyalty = i === 1 ? 89 : 90; });
    const books = g.books; g.books = Math.max(1, g.books);
    window.__game.debug.hud();
    return { cid, loyalty, eligible: c.officers[1], books };
  });
  try {
    await cmd(page, '仓', '赏赐');
    const ids = await page.locator('.modal .otable tbody tr[data-id]').evaluateAll((rows) => rows.map((row) => Number(row.dataset.id)));
    assert.deepEqual(ids, [saved.eligible]);
  } finally {
    await page.keyboard.press('Escape');
    await page.evaluate(({ cid, loyalty, books }) => {
      const { g } = window.__game;
      for (const [id, value] of Object.entries(loyalty)) g.officers[id].loyalty = value;
      g.books = books; window.__game.debug.hud();
    }, saved);
  }
});

test('武馆 is shown with the 书馆 city facility and has a working animation preview', async () => {
  const previous = await page.evaluate(() => {
    const { g, G } = window.__game, cid = g.factions[g.player].city, c = g.cities[cid];
    const school = G.data().cities[cid].facilities.school;
    G.data().cities[cid].facilities.school = true; c.gold = 500; g.books = 5;
    g.officers[c.officers[0]].war = 50;
    window.__game.debug.hud();
    return { cid, school };
  });
  try {
    assert.match(await page.locator('.citypanel .facs').textContent(), /书馆.*武馆|武馆.*书馆/);
    await openCmds(page, '町');
    const martial = page.locator('.dock .acts .cmd', { hasText: '武馆' });
    assert.equal(await martial.isDisabled(), false);
    await martial.hover();
    await page.waitForSelector('.cmd-preview.on canvas');
    assert.deepEqual(await page.locator('.cmd-preview.on canvas').evaluate((canvas) => [canvas.width, canvas.height]), [640, 426]);
  } finally {
    await page.evaluate(({ cid, school }) => {
      const { G } = window.__game;
      G.data().cities[cid].facilities.school = school;
      window.__game.debug.hud();
    }, previous);
  }
});

test('no row\'s note is cut short, in any group', async () => {
  for (const t of ['城', '军', '仓', '町', '谋']) {
    await openCmds(page, t);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.dock .acts .cmd small')].filter((s) => s.scrollWidth > s.clientWidth).map((s) => s.textContent)), [], t);
  }
  await tabBtn('町').click();
});

// The menu as 阿拉神丁@qq laid it out (2026-11-18): one character for a group, two for most commands; 珍宝行 keeps its requested name.
test('the groups and their commands', async () => {
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.dock .tabs .btn')].map((b) => b.textContent)), ['城', '军', '仓', '町', '谋']);
  const lists = {};
  for (const t of ['城', '军', '仓', '町', '谋']) { await openCmds(page, t); lists[t] = (await rows()).map((r) => r.name); }
  assert.deepEqual(lists, { 城: ['开发', '防灾', '搜索', '记录'], 军: ['出阵', '移动', '征兵', '分兵', '侦察', '任命'], 仓: ['运输', '赏赐', '赈济'], 町: ['米市', '卖宝', '医馆', '书馆', '武馆', '铁铺', '珍宝行'], 谋: ['同盟', '笼络', '离间', '破坏', '防护', '唤灵'] });
  assert.ok(Object.values(lists).flat().every((a) => a.length === 2 || a === '珍宝行'), 'commands fit the menu labels');
  await tabBtn('谋').click();
});

test('唤灵 shows dead officers beside their shared character sheets', async () => {
  const saved = await page.evaluate(() => {
    const { g, G } = window.__game, c = g.cities[g.factions[g.player].city];
    const id = G.data().officers.findIndex((officer) => officer.name === '关羽');
    const cities = g.cities.map((city) => [...city.officers]);
    const officer = { ...g.officers[id] };
    if (Array.isArray(officer.gear)) officer.gear = [...officer.gear];
    const gold = c.gold, books = g.books;
    for (const city of g.cities) city.officers = city.officers.filter((officerId) => officerId !== id);
    Object.assign(g.officers[id], { status: G.DEAD, hp: 0 });
    c.gold = 9999; g.books = 5; window.__game.debug.hud();
    return { id, cities, officer, gold, books, cid: c.id, fee: G.summonFee(id) };
  });
  try {
    await cmd(page, '谋', '唤灵'); await page.waitForSelector('.summon-layout');
    const row = page.locator(`.summon-roster tbody tr[data-id="${saved.id}"]`);
    assert.equal(await row.count(), 1);
    assert.equal(await row.locator('td.nm em').textContent(), `费用 ${saved.fee}金`);
    assert.match(await page.locator('.summon-profile .ocard-name').textContent(), /关羽/);
    assert.match(await page.locator('.summon-profile .ocard-name').textContent(), new RegExp(`ID ${saved.id}`));
    assert.equal(await page.locator('.summon-profile .ocard-tabs').count(), 0, 'summon profile has no army or skill tabs');
    assert.equal(await page.locator('.summon-profile .summon-attributes .meter').count(), 5);
    assert.equal(await page.locator('.summon-profile .summon-equipment-slot').count(), 2);
    const summonLayout = await page.evaluate(() => ({
      attributesWidth: document.querySelector('.summon-attributes').getBoundingClientRect().width,
      equipmentWidth: document.querySelector('.summon-equipment').getBoundingClientRect().width,
      portraitLeft: document.querySelector('.summon-profile .summon-card > img, .summon-profile .summon-card > video, .summon-profile .summon-card > .ocard-art-empty').getBoundingClientRect().left,
      equipmentLeft: document.querySelector('.summon-equipment').getBoundingClientRect().left,
      attributesRight: document.querySelector('.summon-attributes').getBoundingClientRect().right,
      equipmentRight: document.querySelector('.summon-equipment').getBoundingClientRect().right,
      actionsRight: document.querySelector('.summon-dialog + .foot .btn.primary').getBoundingClientRect().right,
      rosterBottom: document.querySelector('.summon-roster').getBoundingClientRect().bottom,
      equipmentBottom: document.querySelector('.summon-equipment-slot:last-child').getBoundingClientRect().bottom,
      equipment: [...document.querySelectorAll('.summon-equipment-slot')].map((slot) => {
        const { width, height } = slot.getBoundingClientRect();
        return { width, height, frame: getComputedStyle(slot).borderImageSource };
      }),
    }));
    assert.ok(summonLayout.attributesWidth <= 421, 'the summon attribute meters stay compact');
    assert.ok(summonLayout.equipmentWidth <= 560, 'the square equipment row stays compact');
    assert.ok(Math.abs(summonLayout.portraitLeft - summonLayout.equipmentLeft) <= 1, 'equipment aligns with the portrait left edge');
    assert.ok(Math.abs(summonLayout.attributesRight - summonLayout.equipmentRight) <= 1, 'equipment and compact attributes share a right edge');
    assert.ok(Math.abs(summonLayout.actionsRight - summonLayout.equipmentRight) <= 1, 'summon actions align with the equipment right edge');
    assert.ok(summonLayout.equipment.every(({ width, height }) => Math.abs(width - height) <= 1), 'summon equipment slots are square');
    assert.ok(Math.abs(summonLayout.rosterBottom - summonLayout.equipmentBottom) <= 1, 'the roster bottom aligns with the equipment boxes');
    assert.ok(summonLayout.equipment.every(({ frame }) => /inner-panel\.webp/.test(frame)), 'summon equipment uses the standard frame');
    assert.equal(await page.locator('.summon-roster .otable thead th').count(), 2, 'the roster only shows selection and officer name');
    assert.equal(await page.locator('.summon-roster .otable tbody tr').first().locator('td').count(), 2);
    const rosterOverflow = await page.locator('.summon-roster .otable-wrap').evaluate((el) => el.scrollWidth > el.clientWidth + 1);
    assert.equal(rosterOverflow, false, 'the summon roster does not scroll horizontally');
    await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.summon-layout'));
  } finally {
    if (await page.locator('.summon-layout').count()) {
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('.summon-layout'));
    }
    await page.evaluate(({ id, cities, officer, gold, books, cid }) => {
      const { g } = window.__game;
      g.cities.forEach((city, index) => { city.officers = cities[index]; });
      Object.assign(g.officers[id], officer); g.cities[cid].gold = gold; g.books = books;
      window.__game.debug.hud();
    }, saved);
  }
});

test('唤灵 waits for confirmation on a joyful return notice naming the destination city', async () => {
  const saved = await page.evaluate(() => {
    const { g, G } = window.__game, cid = g.factions[g.player].city, c = g.cities[cid];
    const id = G.data().officers.findIndex((officer) => officer.name === '关羽');
    const cities = g.cities.map((city) => [...city.officers]), officer = { ...g.officers[id] };
    if (Array.isArray(officer.gear)) officer.gear = [...officer.gear];
    const gold = c.gold, books = g.books;
    for (const city of g.cities) city.officers = city.officers.filter((officerId) => officerId !== id);
    Object.assign(g.officers[id], { status: G.DEAD, hp: 0 });
    c.gold = 9999; g.books = 5; window.__game.debug.hud();
    return { id, cid, cityName: G.cityName(cid), cities, officer, gold, books };
  });
  const returnDialog = page.locator('.shade > .modal[data-dialog-title="唤灵成功"]');
  try {
    await cmd(page, '谋', '唤灵');
    await page.waitForSelector('.summon-layout');
    await page.locator(`.summon-roster tbody tr[data-id="${saved.id}"]`).click();
    await page.locator('.summon-dialog .btn.primary').click();
    await page.waitForFunction(() => document.querySelector('.shade > .modal')?.textContent.includes('召回关羽'));
    await page.locator('.shade > .modal .btn.primary').click();
    await returnDialog.waitFor();
    assert.match(await returnDialog.locator('.summon-return p').textContent(), new RegExp(`关羽应召归来，已加入本势力，现驻守于${saved.cityName}。`));
    assert.match(await returnDialog.locator('.summon-return img').getAttribute('src'), new RegExp(`faces/${saved.id}-joy\\.webp`));
    assert.equal(await returnDialog.getByRole('button', { name: '确认' }).count(), 1);
    await page.waitForTimeout(300);
    assert.equal(await returnDialog.count(), 1, 'the notice remains until confirmed');
    assert.equal(await page.evaluate((id) => window.__game.g.officers[id].status, saved.id), await page.evaluate(() => window.__game.G.SERVING));
    await returnDialog.getByRole('button', { name: '确认' }).click();
    await returnDialog.waitFor({ state: 'detached' });
  } finally {
    if (await returnDialog.count()) await returnDialog.getByRole('button', { name: '确认' }).click();
    for (let attempt = 0; attempt < 4 && await page.locator('.shade > .modal').count(); attempt++) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
    }
    await page.evaluate(({ id, cid, cities, officer, gold, books }) => {
      const { g } = window.__game;
      g.cities.forEach((city, index) => { city.officers = cities[index]; });
      Object.assign(g.officers[id], officer); g.cities[cid].gold = gold; g.books = books;
      window.__game.debug.hud();
    }, saved);
  }
});

test('珍宝行 preview follows the selected buy and sell equipment', async () => {
  const saved = await page.evaluate(() => {
    const { g, G } = window.__game, faction = g.player, cid = g.factions[faction].city;
    const item = G.treasureShopItems(g, faction).find((entry) => entry.rarity === 'B' && !entry.unique && G.treasureShopPrice(entry.id) <= 6000);
    if (!item) throw new Error('test needs a purchasable B-rank treasure');
    const fac = g.factions[faction], hadInventory = Object.hasOwn(fac, 'specialInventory');
    const inventory = { ...(fac.specialInventory || {}) }, gold = g.cities[cid].gold, books = g.books;
    const weapons = G.data().cities[cid].facilities.weapons;
    fac.specialInventory = { [item.id]: 3 };
    G.data().cities[cid].facilities.weapons = false;
    g.cities[cid].gold = 5000; g.books = 5; window.__game.debug.hud();
    return {
      faction, cid,
      item: { id: item.id, name: item.name, cat: item.cat, rarity: item.rarity, buyPrice: G.treasureShopPrice(item.id), sellPrice: G.treasureShopSellPrice(item.id) },
      hadInventory, inventory, gold, books, weapons,
    };
  });
  try {
    await cmd(page, '町', '珍宝行'); await page.waitForSelector('.jewel-preview');
    const layout = await page.evaluate(() => {
      const modal = document.querySelector('.modal:has(.jewel-layout)'), list = document.querySelector('.jewel-list');
      const left = document.querySelector('.jewel-list-panel').getBoundingClientRect();
      const right = document.querySelector('.jewel-detail').getBoundingClientRect();
      const note = document.querySelector('.jewel-note').getBoundingClientRect();
      return {
        modalOverflow: getComputedStyle(modal).overflowY,
        modalContentFits: modal.scrollHeight <= modal.clientHeight,
        listOverflow: getComputedStyle(list).overflowY,
        listNeedsScroll: list.scrollHeight > list.clientHeight,
        detailRatio: right.width / (left.width + right.width),
        detailBottom: right.bottom,
        noteTop: note.top,
      };
    });
    assert.equal(layout.modalOverflow, 'hidden', 'only the item list scrolls');
    assert.equal(layout.modalContentFits, true, 'the dialog content fits without outer scrolling');
    assert.equal(layout.listOverflow, 'auto');
    assert.equal(layout.listNeedsScroll, true, 'the long item list scrolls inside its own panel');
    assert.ok(layout.detailRatio > 0.58 && layout.detailRatio < 0.62, 'the detail panel takes about 60% of the layout');
    assert.ok(layout.detailBottom <= layout.noteTop, 'the details panel does not overlap the shop note');
    const select = async (selling = false) => {
      const row = page.locator(`.jewel-row[data-eq="${saved.item.id}"]`);
      assert.equal(await row.locator('.jewel-row-name').textContent(), saved.item.name);
      assert.equal(await row.locator('.jewel-row-icon').getAttribute('src'), `assets/ai/icon/equip/${saved.item.id}.webp`);
      assert.equal(await row.locator('.jewel-rarity').textContent(), `${saved.item.rarity}级`);
      assert.equal(await row.locator('.jewel-price').textContent(), `${selling ? saved.item.sellPrice : saved.item.buyPrice}金`);
      await page.locator(`.jewel-row[data-eq="${saved.item.id}"]`).click();
      await page.waitForFunction((id) => document.querySelector('.jewel-preview img')?.getAttribute('src') === `assets/ai/icon/equip/${id}.webp`, saved.item.id);
      assert.equal(await page.locator('.jewel-preview img').getAttribute('alt'), saved.item.name);
      assert.equal(await page.locator('.jewel-preview-name').textContent(), saved.item.name);
      assert.equal(await page.locator('.jewel-preview-meta').textContent(), `${saved.item.rarity}级 · 类别：${saved.item.cat}`);
      assert.ok(await page.locator('.jewel-attribute').count() > 0, 'the details panel shows equipment attributes');
      assert.equal(await row.getAttribute('aria-pressed'), 'true', 'the selected row is highlighted');
    };
    await select();
    const quantity = page.getByLabel('购买数量');
    await quantity.fill('2');
    assert.equal(await page.locator('.jewel-foot .btn.primary').textContent(), '购买 2 件');
    assert.match(await page.locator('.jewel-wallet').textContent(), new RegExp(`本次总价 ${saved.item.buyPrice * 2}金`));
    const buyMaximum = Number((await page.locator('.jewel-quantity-max').textContent()).match(/\d+/)[0]);
    await page.getByRole('button', { name: '最大购买数量' }).click();
    assert.equal(await quantity.inputValue(), String(buyMaximum));
    assert.equal(await page.locator('.jewel-foot .btn.primary').textContent(), `购买 ${buyMaximum} 件`);
    await page.locator('.jewel-tab').nth(1).click();
    await select(true);
    await page.getByLabel('出售数量').fill('2');
    assert.equal(await page.locator('.jewel-foot .btn.primary').textContent(), '出售 2 件');
    assert.match(await page.locator('.jewel-wallet').textContent(), new RegExp(`本次收入 ${saved.item.sellPrice * 2}金`));
    await page.getByRole('button', { name: '最大出售数量' }).click();
    assert.equal(await page.getByLabel('出售数量').inputValue(), '3');
    assert.equal(await page.locator('.jewel-foot .btn.primary').textContent(), '出售 3 件');
    await page.locator('.jewel-foot').getByRole('button', { name: '取消' }).click();
    await page.waitForFunction(() => !document.querySelector('.jewel-preview'));
  } finally {
    if (await page.locator('.jewel-preview').count()) {
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('.jewel-preview'));
    }
    await page.evaluate(({ faction, cid, hadInventory, inventory, gold, books, weapons }) => {
      const { g, G } = window.__game, fac = g.factions[faction];
      if (hadInventory) fac.specialInventory = inventory; else delete fac.specialInventory;
      G.data().cities[cid].facilities.weapons = weapons;
      g.cities[cid].gold = gold; g.books = books; window.__game.debug.hud();
    }, saved);
  }
});

test('the key 5 opens 谋, and LB / RB go round all five', async () => {
  await page.keyboard.press('5'); assert.equal(await tabOn(), '谋');
  await page.evaluate(() => window.__game.debug.cycleDock(1)); assert.equal(await tabOn(), '城', 'RB from 谋 goes round to 城');
  await page.evaluate(() => window.__game.debug.cycleDock(-1)); assert.equal(await tabOn(), '谋', 'and LB back');
  await page.evaluate(() => window.__game.debug.cycleDock(-1)); assert.equal(await tabOn(), '町');
  await cmd(page, '城', '记录'); await page.waitForSelector('.modal');
  assert.match(await page.locator('.modal').first().textContent(), /记录/);
  await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.modal'));
  await page.keyboard.press('Escape');
});

// 征兵 says how many more the city's officers could lead (2000 each, less what they have and the reserve), and starts there.
test('征兵 tells the shortfall and starts the slider on it', async () => {
  const want = await page.evaluate(() => {
    const { g } = window.__game, c = g.cities[g.factions[g.player].city];
    c.gold = 5000; c.reserve = 300; c.officers.forEach((id, i) => { g.officers[id].soldiers = i ? 2000 : 450; });
    window.__game.debug.hud(); return { n: c.officers.length, need: c.officers.length * 2000 - 2000 * (c.officers.length - 1) - 450 - 300 };
  });
  await cmd(page, '军', '征兵'); await page.waitForSelector('.modal');
  const hint = await page.locator('.modal p.hint').first().textContent();
  assert.match(hint, new RegExp(`城中${want.n}将可带兵 ${want.n * 2000}，现有 ${want.n * 2000 - want.need}（含预备兵 300），还需征兵 ${want.need}`), hint);
  assert.equal(await page.locator('.modal input[type=range]').first().inputValue(), String(Math.ceil(want.need / 100)));
  await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.modal'));
  await page.keyboard.press('Escape');
});

test('Esc and a press outside close it; the dialog of a command does not', async () => {
  await openCmds(page, '城'); await page.keyboard.press('Escape'); assert.equal(await shown(), false, 'Esc');
  await openCmds(page, '城'); await page.locator('.topbar .date').click(); assert.equal(await shown(), false, 'a press elsewhere'); // (a press on the bare map puts the city itself away)
  await cmd(page, '城', '开发'); await page.waitForSelector('.modal');
  await page.locator('.modal').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.modal'));
  assert.equal(await tabOn(), '城'); assert.equal(await shown(), true, 'still open after the command was put off');
});

test('the same city keeps the group through a redraw; another city closes it', async () => {
  await openCmds(page, '町'); await redraw();
  assert.equal(await tabOn(), '町'); assert.equal(await shown(), true);
  await pick(names[1]); assert.equal(await shown(), false); assert.equal(await tabOn(), null);
  await pick(names[0]); assert.equal(await shown(), false);
});

test('books 0: every row but 分兵 and 任命 is off, with the reason', async () => {
  await page.evaluate(() => { window.__game.g.books = 0; }); await redraw();
  await openCmds(page, '城'); assert.ok((await rows()).every((r) => r.off && r.note === '命令书已用完'), JSON.stringify(await rows()));
  await openCmds(page, '军'); assert.deepEqual((await rows()).filter((r) => !r.off).map((r) => r.name), ['分兵', '任命']);
  await page.evaluate(() => { window.__game.g.books = 3; }); await redraw();
});

// Where the keys are: a command's row, 'tab:町' for a group's button, else null.
const focus = () => page.evaluate(() => { const a = document.activeElement; return a?.closest('.dock .acts') ? a.querySelector('b').textContent : a?.closest('.dock .tabs') ? `tab:${a.dataset.tab}` : null; });

test('keys: 1–5 toggle a group, arrows walk the rows, Esc hands the focus back to the group', async () => {
  await page.keyboard.press('4'); assert.equal(await tabOn(), '町'); assert.equal(await focus(), '米市');
  await page.keyboard.press('ArrowDown'); assert.equal(await focus(), '铁铺', 'commands that cannot be done are passed over');
  await page.keyboard.press('ArrowDown'); assert.equal(await focus(), '珍宝行');
  await page.keyboard.press('ArrowDown'); assert.equal(await focus(), '米市', 'round to the first');
  await page.keyboard.press('ArrowUp'); assert.equal(await focus(), '珍宝行');
  await page.keyboard.press('Escape'); assert.equal(await shown(), false); assert.equal(await focus(), 'tab:町');
  await page.keyboard.press('4'); await page.keyboard.press('4'); assert.equal(await shown(), false, 'the same key closes it');
});

test('the focus comes back to the command after its dialog', async () => {
  await page.keyboard.press('1'); assert.equal(await focus(), '开发');
  await page.keyboard.press('Enter'); await page.waitForSelector('.modal');
  await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.modal'));
  assert.equal(await focus(), '开发'); assert.equal(await tabOn(), '城');
  await redraw(); assert.equal(await focus(), '开发', 'and stays on it when the HUD is drawn again');
  await page.keyboard.press('Escape');
});

test('a click on a group does not move the focus into its list', async () => {
  await tabBtn('城').click(); assert.equal(await focus(), 'tab:城'); // (else the first row's still would come up unasked)
  await tabBtn('城').click();
});

test('opened by the mouse, ↑ or ↓ on the group goes into its list', async () => {
  await tabBtn('町').click(); await page.keyboard.press('ArrowUp'); assert.equal(await focus(), '珍宝行', '↑ to the row nearest the button');
  await page.keyboard.press('Escape'); await tabBtn('町').click();
  await page.keyboard.press('ArrowDown'); assert.equal(await focus(), '米市');
  await page.keyboard.press('Escape');
});

// A map pick and the 系统 menu are not dialogs with a shade: the group keys must not work under them either (review, 2026-11-14).
test('1–5 do nothing while a command picks a city on the map, or under the 系统 menu', async () => {
  await cmd(page, '军', '调遣'); await page.waitForSelector('.mappick');
  await page.keyboard.press('1');
  assert.equal(await tabOn(), '军', 'the list stays as it was'); assert.equal(await focus(), null, 'and the keys stay with the picker');
  await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.mappick'));
  assert.equal(await shown(), true); assert.equal(await tabOn(), '军');
  await page.getByRole('button', { name: '☰ 系统', exact: true }).click(); // (a press elsewhere: the list closes)
  await page.keyboard.press('1'); assert.equal(await shown(), false, 'no group opens under the 系统 menu');
  await page.getByRole('button', { name: '☰ 系统', exact: true }).click();
});

// A command whose result is told in a window draws the HUD again under that window: the focus goes back to the row once
// the window is gone (review, 2026-11-14).
test('the HUD drawn again under a window: the focus is back on the command when the window goes', async () => {
  await page.keyboard.press('1'); await page.keyboard.press('ArrowDown'); assert.equal(await focus(), '防灾');
  await page.evaluate(() => { const d = document.createElement('div'); d.id = 'fake-window'; document.querySelector('#ui-top').append(d); window.__game.debug.hud(); });
  await page.waitForTimeout(50); assert.equal(await focus(), null, 'not under the window');
  await page.evaluate(() => document.querySelector('#fake-window').remove());
  await page.waitForFunction(() => document.activeElement?.closest('.dock .acts'));
  assert.equal(await focus(), '防灾');
  await page.keyboard.press('Escape');
});

// Last: the other factions play a month.
test('new month: the list is closed when the turn comes back', async () => {
  await openCmds(page, '城');
  const month = await page.evaluate(() => window.__game.g.month);
  // Ended without a pointer (as Y held on a pad): a press on the button would close the list by itself.
  await page.evaluate(() => document.querySelector('.endturn .btn').click());
  await page.locator('.shade .btn.primary', { hasText: '确定' }).waitFor();
  await page.evaluate(() => [...document.querySelectorAll('.shade .btn.primary')].find((b) => b.textContent.includes('确定')).click());
  const stop = closeMessages(page, { aiTurns: true });
  try { await page.waitForFunction((m) => { const g = window.__game.g; return g.month !== m && g.current === g.player && !document.querySelector('.aiturn, .panel.msg') && document.querySelector('.dock'); }, month, { timeout: 90000 }); } finally { stop(); }
  assert.equal(await shown(), false); assert.equal(await tabOn(), null);
});
