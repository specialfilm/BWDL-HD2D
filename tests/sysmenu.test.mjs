// The 系统 menu at every window the desktop build allows: each row can be reached on the strategy map and in a war,
// also with both music sets installed (the shipped build), which adds the 曲目 row. It once ran off the bottom of the window.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startGame, newCampaign, closeMessages, skipIntro, openSystemSubmenu } from './game.mjs';

const SIZES = [[1600, 900], [1366, 768], [1280, 800], [1024, 600]]; // 1024x600 is the desktop window's minimum (desktop/main.js)
const ROWS = '.sysmenu-list button, .sysmenu-list label';
let game, page;

before(async () => {
  game = await startGame({ width: 1600, height: 900 });
  page = await game.open();
  await page.evaluate(() => { // the local music folders are git-ignored; the row must count whether or not they are here
    const a = window.__game.audio;
    if (a.sets.length < 2) { a.sets = [{ id: 'remix', label: '重制' }, { id: 'original', label: '原版' }]; a.set = 'remix'; }
  });
});
after(() => game?.close());

const openMenu = async () => { if (await page.locator('.sysmenu-list').isHidden()) await page.click('.sysmenu-btn'); };
const closeMenu = async () => { if (await page.locator('.sysmenu-list').isVisible()) await page.click('.sysmenu-btn'); };
// Each row wholly inside the window, on top where it stands and showing all of its text, with nothing to scroll.
const lostRows = () => page.evaluate((sel) => {
  const lost = [], list = document.querySelector('.sysmenu-list');
  for (const el of list.querySelectorAll(sel)) {
    if (el.closest('[hidden]')) continue;
    const r = el.getBoundingClientRect(), name = el.textContent.trim();
    const inside = r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;
    const top = inside && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2), hit = !!top && el.contains(top);
    if (!inside) lost.push(`${name} outside (${Math.round(r.left)},${Math.round(r.top)})-(${Math.round(r.right)},${Math.round(r.bottom)})`);
    else if (!hit) lost.push(`${name} covered by ${top?.tagName}.${top?.className} in .${top?.parentElement?.className}`);
    else if (el.scrollWidth > el.clientWidth + 1) lost.push(`${name} clipped`);
  }
  if (list.scrollHeight > list.clientHeight + 1 || list.scrollWidth > list.clientWidth + 1) lost.push('the menu needs scrolling');
  return lost;
}, ROWS);

async function everySize(rows) {
  await openMenu();
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height }); await page.waitForTimeout(150);
    assert.equal(await page.locator(ROWS).count(), rows, `${width}x${height}`);
    const column = page.locator('.sysmenu-col');
    assert.equal(await column.count(), 1, `${width}x${height}: the menu is a single column`);
    const order = await column.evaluate((col) => [...col.children].map((group) =>
      group.querySelector('.sysmenu-submenu')?.dataset.padPage ?? (group.dataset.tab === '演出' ? '游戏速度' : group.dataset.tab === '记录编辑' ? '记录编辑' : 'action')));
    const expected = ['系统设置', '音乐调整', 'action', '存储设置', 'action', '游戏设置', '其他'];
    if (await page.locator('.sysmenu-list [data-pad-page="记录编辑"]').count()) expected.push('记录编辑');
    expected.push('游戏速度');
    assert.deepEqual(order.slice(0, expected.length), expected, `${width}x${height}: menu order`);
    assert.deepEqual(await lostRows(), [], `${width}x${height}`);
    const movedRows = await page.evaluate(() => {
      const music = document.querySelector('[data-submenu="音乐调整"]');
      const track = document.querySelector('[data-track]');
      const storage = document.querySelector('[data-submenu="存储设置"]');
      const load = document.querySelector('[data-record="load"]');
      const actions = [...document.querySelectorAll('.sysmenu-stack button')];
      const title = actions.find((button) => button.textContent.trim() === '回到标题');
      const quit = actions.find((button) => button.textContent.trim().startsWith('退出游戏'));
      const bounds = (el) => el?.getBoundingClientRect();
      const a = bounds(title), b = bounds(quit);
      return {
        trackAfterMusic: !!track && !music.contains(track) && music.closest('.sysmenu-group').nextElementSibling === track.closest('.sysmenu-group'),
        loadAfterStorage: !!load && !storage.contains(load) && storage.closest('.sysmenu-group').nextElementSibling === load.closest('.sysmenu-group'),
        quitBelowTitle: !title || (!!quit && quit.parentElement === title.parentElement && a.top < b.top),
      };
    });
    assert.deepEqual(movedRows, { trackAfterMusic: true, loadAfterStorage: true, quitBelowTitle: true }, `${width}x${height}: moved rows`);
    for (const [name, targets] of [
      ['系统设置', ['镜头复位', 'HD-2D', '演出', '震屏', '战场', '地图标签', '帧率']],
      ['音乐调整', ['声音', '音乐', '音效', '背景音效']],
      ['存储设置', ['快捷存档', '快捷读档', '记录进度']],
      ['游戏设置', ['武将寿命', '战场生死', '人才寻访', '电脑进攻', '学习开关', '灾害', '记录消耗', '战场行动点', '攻城城墙战', '调整地图']],
      ['其他', ['地名', '文字', '说明']],
    ]) {
      const opener = page.locator(`[data-submenu="${name}"]`);
      await opener.click();
      assert.deepEqual(await lostRows(), [], `${width}x${height} ${name}`);
      for (const target of targets) {
        const row = page.locator('.sysmenu-submenu-panel:not([hidden]) .btn', { hasText: target }).first();
        if (await row.isVisible()) await row.click({ trial: true, timeout: 2000 });
      }
      await opener.click();
    }
  }
  await closeMenu();
}

// Below the window the desktop build allows (a browser tab can be any size) the menu scrolls, and focus brings each row into view.
async function tabThroughSmallWindow() {
  await page.setViewportSize({ width: 360, height: 300 }); await page.waitForTimeout(150);
  await openMenu();
  const box = page.locator('.sysmenu-list');
  assert.ok(await box.evaluate((l) => l.scrollHeight > l.clientHeight), 'this window is too small to show it all');
  await page.locator('.sysmenu-btn').focus();
  const n = await page.locator('.sysmenu-list button:visible, .sysmenu-list input:visible').count();
  for (let i = 0; i < n; i++) {
    await page.keyboard.press('Tab');
    const seen = await page.evaluate(() => {
      const a = document.activeElement, r = a.getBoundingClientRect(), l = a.closest('.sysmenu-list')?.getBoundingClientRect();
      return { name: a.closest('button, label')?.textContent, in: !!l && r.top >= l.top - 1 && r.bottom <= l.bottom + 1 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth };
    });
    assert.ok(seen.in, `Tab ${i + 1}: ${seen.name} is out of view`);
  }
  await closeMenu();
}

test('on the title every row is in the window', async () => {
  await skipIntro(page);
  await everySize(await (async () => { await openMenu(); return page.locator(ROWS).count(); })());
});

test('system submenus start closed and toggle on the first opening', async () => {
  const opener = page.locator('.sysmenu-list [data-submenu="系统设置"]');
  const panel = page.locator('#sysmenu-panel-系统设置');
  await openMenu();
  assert.equal(await opener.getAttribute('aria-expanded'), 'false');
  assert.equal(await panel.isHidden(), true);
  await opener.click();
  assert.equal(await opener.getAttribute('aria-expanded'), 'true');
  assert.equal(await panel.isVisible(), true);
  await opener.click();
  assert.equal(await opener.getAttribute('aria-expanded'), 'false');
  assert.equal(await panel.isHidden(), true);
  await closeMenu();
  await openMenu();
  assert.equal(await opener.getAttribute('aria-expanded'), 'false');
  assert.equal(await panel.isHidden(), true);
  await closeMenu();
});

test('wall siege is off by default and can be toggled from the system menu', async () => {
  await openSystemSubmenu(page, '游戏设置');
  const toggle = page.locator('.sysmenu-list button[role=menuitem]', { hasText: '攻城城墙战' });
  assert.equal((await toggle.textContent()).trim(), '攻城城墙战 关');
  await toggle.click();
  assert.equal((await toggle.textContent()).trim(), '攻城城墙战 开');
  assert.equal(await page.evaluate(() => localStorage.getItem('hd2d-wall-siege')), '1');
  await toggle.click();
  assert.equal((await toggle.textContent()).trim(), '攻城城墙战 关');
  assert.equal(await page.evaluate(() => localStorage.getItem('hd2d-wall-siege')), '0');
  await closeMenu();
});

test('the Three Kingdoms test pack map tools are hidden until enabled and remember the setting', async () => {
  const p = await game.open('&pack=three-kingdoms-test');
  await newCampaign(p, '刘备');
  const tools = p.locator('.map-editor-tools');
  assert.equal(await tools.isHidden(), true);
  await openSystemSubmenu(p, '游戏设置');
  let toggle = p.locator('.sysmenu-list button[role=menuitem]', { hasText: '调整地图' });
  assert.equal((await toggle.textContent()).trim(), '调整地图 关');
  await toggle.click();
  assert.equal(await tools.isVisible(), true);
  assert.equal(await p.evaluate(() => localStorage.getItem('hd2d-map-editor')), '1');
  await p.reload();
  await newCampaign(p, '刘备');
  assert.equal(await tools.isVisible(), true);
  await openSystemSubmenu(p, '游戏设置');
  toggle = p.locator('.sysmenu-list button[role=menuitem]', { hasText: '调整地图' });
  await toggle.click();
  assert.equal(await tools.isHidden(), true);
  assert.equal(await p.evaluate(() => localStorage.getItem('hd2d-map-editor')), '0');
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

test('on the strategy map every menu row fits at every window size', async () => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await newCampaign(page, '曹操');
  await page.evaluate(() => localStorage.setItem('hd2d-region-fill', '0'));
  await openSystemSubmenu(page, '游戏设置');
  const fillToggle = page.locator('.sysmenu-list button[role=menuitem]', { hasText: '地区填充' });
  assert.equal((await fillToggle.textContent()).trim(), '地区填充 关');
  const fillInputs = page.locator('.region-fill-coordinate input');
  const fillButton = page.locator('[data-region-fill-action="fill"]');
  assert.equal(await fillInputs.count(), 3);
  assert.equal(await fillInputs.first().isHidden(), true);
  assert.equal(await fillButton.isHidden(), true);
  await fillToggle.click();
  const fillRows = await page.evaluate(() => {
    const panel = document.querySelector('.sysmenu-submenu-panel:not([hidden])');
    const buttons = [...panel.querySelectorAll('button')];
    const disaster = buttons.find((button) => button.textContent.trim().startsWith('灾害'));
    const toggle = buttons.find((button) => button.textContent.trim().startsWith('地区填充'));
    const rows = [disaster, toggle, ...panel.querySelectorAll('.region-fill-coordinate, .region-fill-action')];
    return rows.map((row) => {
      const { top, bottom } = row.getBoundingClientRect();
      return { top, bottom };
    });
  });
  assert.ok(fillRows.every((row, i) => i === 0 || row.top >= fillRows[i - 1].bottom - 1), 'fill controls are vertically stacked below 灾害');
  assert.equal(await fillInputs.nth(0).inputValue(), '1023');
  assert.equal(await fillInputs.nth(1).inputValue(), '1466');
  assert.equal(await fillInputs.nth(2).inputValue(), '120');
  const cancelFillButton = page.locator('[data-region-fill-action="cancel"]');
  const saveFillButton = page.locator('[data-region-fill-action="save"]');
  await fillButton.click();
  await page.waitForFunction(async () => (await import('./src/displacedtowns.js')).getRuntimeGroundFills().length === 1, null, { timeout: 30000 });
  assert.equal(await cancelFillButton.isEnabled(), true);
  assert.equal(await saveFillButton.isEnabled(), true);
  await saveFillButton.click();
  const saved = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((item) => item.startsWith('hd2d-region-fills:'));
    return key ? localStorage.getItem(key) : null;
  });
  assert.equal(JSON.parse(saved).length, 1);
  await cancelFillButton.click();
  await page.waitForFunction(async () => (await import('./src/displacedtowns.js')).getRuntimeGroundFills().length === 0, null, { timeout: 10000 });
  assert.equal(await saveFillButton.isEnabled(), true);
  await saveFillButton.click();
  const cleared = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((item) => item.startsWith('hd2d-region-fills:'));
    return key ? localStorage.getItem(key) : null;
  });
  assert.deepEqual(JSON.parse(cleared), []);
  await fillToggle.click();
  assert.equal(await fillInputs.first().isHidden(), true);
  assert.equal(await fillButton.isHidden(), true);
  assert.equal(await cancelFillButton.isHidden(), true);
  assert.equal(await saveFillButton.isHidden(), true);
  await closeMenu();
  assert.deepEqual(page.errors, []);
  await everySize(44);
  await tabThroughSmallWindow();
  await page.setViewportSize({ width: 1600, height: 900 });
});

test('in a war every menu row (中断战斗 too) fits at every window size', async () => {
  await page.evaluate(() => {
    const { g, debug } = window.__game, c = g.cities[14], to = g.cities[12];
    for (const id of [...c.officers, ...to.officers]) g.officers[id].soldiers ||= 500;
    const ids = c.officers.slice(0, 3);
    debug.fieldWar(debug.setupWar(g, { from: 14, to: 12, ids, commander: ids[0], gold: 100, rice: 400 }), 'att');
  });
  await page.waitForFunction(() => window.__game.war?.finishDeploy && document.body.dataset.screen === 'war', null, { timeout: 30000 });
  const stop = closeMessages(page);
  try {
    await page.waitForTimeout(2500);
    await page.evaluate(() => window.__game.war.finishDeploy());
    await page.waitForFunction(() => { const f = window.__game.war.field; return f.turn === f.human && !document.querySelector('.banner, .panel.msg'); }, null, { timeout: 30000 });
  } finally { stop(); }
  await everySize(38);
  await tabThroughSmallWindow();
  assert.deepEqual(page.errors, []);
});

// A phone shows one group at a time as a two-column grid (src/phone.css): the desktop's shared rows (声音｜曲目, 地名｜欣赏模式)
// once sat in one cell there, both buttons in half of it and 曲目 Remix on two lines (2026-11-18). Each button is a whole cell.
test('phone: every row of every tab of the menu is at least one cell of its grid wide', async () => {
  const p = await game.open('&phone', { setup: (c) => c.addInitScript(() => { localStorage.setItem('hd2d-quality', 'low'); localStorage.setItem('hd2d-quality-asked', '1'); }) });
  await p.setViewportSize({ width: 727, height: 335 });
  await p.evaluate(() => { const a = window.__game.audio; if (a.sets.length < 2) { a.sets = [{ id: 'remix', label: 'Remix' }, { id: 'original', label: '原版' }]; a.set = 'remix'; } });
  await newCampaign(p, '曹操');
  await p.click('.sysmenu-btn');
  const tabs = await p.locator('.sysmenu-tabs .btn').allTextContents();
  assert.ok(['音乐调整', '存储设置', '游戏设置', '其他'].every((name) => tabs.includes(name)), tabs.join());
  for (const t of tabs) {
    await p.locator('.sysmenu-tabs .btn', { hasText: t }).click();
    const narrow = await p.evaluate(() => {
      const g = document.querySelector('.sysmenu-group.on'), cell = (g.getBoundingClientRect().width - 6) / 2;
      return [...g.querySelectorAll('.btn')].filter((b) => !b.closest('.sysrange') || b.matches('.sysrange'))
        .filter((b) => !b.closest('[hidden]'))
        .filter((b) => b.getBoundingClientRect().width < cell - 1).map((b) => `${b.textContent.trim()} ${Math.round(b.getBoundingClientRect().width)}px < ${Math.round(cell)}px`);
    });
    assert.deepEqual(narrow, [], t);
  }
  assert.ok(await p.locator('.sysmenu-group.on .btn', { hasText: '欣赏模式' }).count(), '其他 tab shows its secondary menu');
  assert.deepEqual(p.errors, []);
  await p.context().close();
});
