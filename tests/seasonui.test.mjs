// The 战略地图's UI takes the season's colours (春夏秋冬, as the 季节 chip in the top bar); the war keeps its own lacquer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { startGame, newCampaign, closeMessages } from './game.mjs';

// Browsers without @property (Safari before 16.4, Firefox before 128) drop those rules: a colour defined only there leaves .panel and .btn transparent, in save-editor.html too.
test('each registered colour has the same value in :root, so the two cannot drift', () => {
  const css = readFileSync(new URL('../src/ui.css', import.meta.url), 'utf8');
  const registered = [...css.matchAll(/@property (--[\w-]+)\s*\{[^}]*initial-value:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]);
  const root = css.match(/:root\s*\{([^}]*)\}/)[1];
  const declared = Object.fromEntries([...root.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  assert.equal(registered.length, 14);
  for (const [name, value] of registered) assert.equal(declared[name], value, name);
  // Every colour the seasons change is among them, or it would not ease.
  for (const m of css.matchAll(/body\[data-screen=strategy\]\[data-season=s\d\]\s*\{([^}]*)\}/g)) for (const [, name] of m[1].matchAll(/(--[\w-]+):/g)) assert.ok(registered.some(([n]) => n === name), name);
});

let game, page;
test.before(async () => { game = await startGame({ width: 1440, height: 900 }); page = await game.open(); await newCampaign(page, '董卓'); await closeMessages(page); }, { timeout: 180000 });
test.after(async () => { await game?.close(); });

// The colours a panel is painted with, as the browser computes them.
const paint = () => page.evaluate(() => {
  const el = document.querySelector('.topbar'), css = getComputedStyle(el);
  return { panel: css.backgroundColor, rule: css.getPropertyValue('--rule').trim(), btn: css.getPropertyValue('--btn-a').trim(), season: document.body.dataset.season };
});
const toMonth = async (m) => {
  await page.evaluate((m) => { const { g, strategy } = window.__game; g.month = m; strategy.refresh(g); }, m);
  await page.waitForTimeout(2800); // the 2.5 s turn of the season
  return paint();
};

test('clicking the selected city does not restart its BGM', async () => {
  await toMonth(0);
  await page.waitForTimeout(1100);
  const tracks = await page.evaluate(() => {
    const { g, strategy, audio } = window.__game;
    const cid = g.factions[g.player].city, point = strategy.screenOfCity(cid);
    const before = { url: audio.bgm?.url, cityTrack: audio.bgmCityTrack };
    strategy.click({ x: 2 * point.x / innerWidth - 1, y: 1 - 2 * point.y / innerHeight });
    return { before, after: { url: audio.bgm?.url, cityTrack: audio.bgmCityTrack } };
  });
  assert.notEqual(tracks.before.cityTrack, null, 'the city-specific track is active');
  assert.deepEqual(tracks.after, tracks.before);
});

test('each season has its own colours, and months of one season share them', async () => {
  const seen = [];
  for (const m of [0, 3, 6, 9]) seen.push(await toMonth(m));
  assert.deepEqual(seen.map((s) => s.season), ['s0', 's1', 's2', 's3']);
  for (const k of ['panel', 'rule', 'btn']) assert.equal(new Set(seen.map((s) => s[k])).size, 4, `${k}: ${seen.map((s) => s[k])}`);
  const end = await toMonth(11);
  assert.deepEqual(end, seen[3], '十二月 is winter, as 十月');
});

test('the text stays readable on every season', async () => {
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const rgb = (s) => s.match(/[\d.]+/g).slice(0, 3).map(Number);
  for (const m of [0, 3, 6, 9]) {
    const { panel } = await toMonth(m), ink = await page.evaluate(() => getComputedStyle(document.querySelector('.topbar')).color);
    const a = lum(rgb(ink)), b = lum(rgb(panel));
    assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 7, `month ${m}: ${ink} on ${panel}`);
  }
});

test('the city roster shows equipment-adjusted war, intelligence, and virtue', async () => {
  await toMonth(0);
  const state = await page.evaluate(() => {
    const { g, G, strategy, debug } = window.__game;
    const id = Number(document.querySelector('.citypanel .roster .off').dataset.id), o = g.officers[id];
    const slots = G.equipmentSlots(o), book = G.data().equipment.find((item) => item?.effects?.virtue > 0);
    if (!book || !G.data().equipment[G.NUCLEAR_MANUAL_ID]) throw new Error('test needs a virtue book and 武力/智力-boosting book');
    G.setEquipmentSlots(o, [G.NUCLEAR_MANUAL_ID, book.id]);
    strategy.refresh(g); debug.hud();
    return { id, slots, war: G.warStat(o), intelligence: G.intelligence(o), virtue: G.effectiveVirtue(o) };
  });
  try {
    const stats = await page.locator(`.citypanel .roster .off[data-id="${state.id}"] .sub`).textContent();
    assert.ok(stats.includes(`武${state.war}`), stats);
    assert.ok(stats.includes(`智${state.intelligence}`), stats);
    assert.ok(stats.includes(`德${state.virtue}`), stats);
  } finally {
    await page.evaluate(({ id, slots }) => {
      const { g, G, strategy, debug } = window.__game;
      G.setEquipmentSlots(g.officers[id], slots);
      strategy.refresh(g); debug.hud();
    }, state);
  }
});

test('command captions and event prompts match the city data color in every season', async () => {
  for (const m of [0, 3, 6, 9]) {
    await toMonth(m);
    const colors = await page.evaluate(() => {
      const make = (cls, tag = 'span') => {
        const parent = document.createElement('div'); parent.className = cls;
        const child = document.createElement(tag); parent.append(child); document.body.append(parent);
        return { parent, child };
      };
      const cap = make('vig-cap'), more = make('vig-more'), message = make('panel msg', 'p'), toast = make('panel toast');
      const good = make('panel toast', 'strong'), bad = make('panel toast', 'em'), log = make('panel logbox', 'strong');
      const prompts = [cap.child, more.child, message.child, toast.parent, good.child, bad.child, log.child];
      const result = { city: getComputedStyle(document.querySelector('.citypanel .stats b')).color,
        prompts: prompts.map((el) => getComputedStyle(el).color) };
      for (const probe of [cap, more, message, toast, good, bad, log]) probe.parent.remove();
      return result;
    });
    assert.ok(colors.prompts.every((color) => color === colors.city), `month ${m}: ${JSON.stringify(colors)}`);
  }
});

test('the city title changes to ivory only in summer and autumn, and has shadow without outline in every season', async () => {
  const expected = ['rgb(82, 63, 46)', 'rgb(243, 233, 210)', 'rgb(243, 233, 210)', 'rgb(44, 59, 72)'];
  for (const m of [0, 3, 6, 9]) {
    await toMonth(m);
    const title = await page.locator('.citypanel header h2').evaluate((el) => {
      const css = getComputedStyle(el);
      return { color: css.color, shadow: css.textShadow, stroke: css.getPropertyValue('-webkit-text-stroke-width') };
    });
    assert.equal(title.color, expected[m / 3], `month ${m}`);
    assert.notEqual(title.shadow, 'none', `month ${m}`);
    assert.equal(title.stroke, '0px', `month ${m}`);
  }
});

test('the 人物志 plays its own music and restores the interrupted map track on close', async () => {
  await toMonth(0);
  const previous = await page.evaluate(() => {
    const { audio } = window.__game;
    return { key: audio.bgmKey, track: audio.bgmTrack };
  });
  await page.click('.wikibtn');
  await page.waitForFunction(() => window.__game.audio.bgmKey === 'bgm-userlist');
  await page.locator('.modal .foot button', { hasText: '关闭' }).click();
  await page.waitForFunction(({ key, track }) => {
    const { audio } = window.__game;
    return audio.bgmKey === key && audio.bgmTrack === track;
  }, previous);
});

test('the 人物志 武、智、德、体、忠、性别 columns cycle through forward, reverse, and default order', async () => {
  await toMonth(0);
  await page.click('.wikibtn');
  const headers = await page.locator('.wikitable thead th').allTextContents();
  assert.ok(headers.includes('寿命'));
  assert.ok(!headers.includes('来历'));
  const firstRow = page.locator('.wikitable tbody tr[data-id]').first();
  const firstId = Number(await firstRow.getAttribute('data-id'));
  const deathYear = await page.evaluate((id) => window.__game.G.data().officers[id].death, firstId);
  assert.equal(await firstRow.locator('td.lifespan').textContent(), `${deathYear}年`);
  const changed = await page.evaluate(() => {
    const { G, g } = window.__game, D = G.data();
    const rows = [...document.querySelectorAll('.wikitable tbody tr')];
    const ids = rows.slice(0, 2).map((row) => Number(row.dataset.id));
    const [low, high] = ids.map((id) => g.officers[id]);
    const fields = ['war', 'int', 'virtue', 'maxHp', 'loyalty'];
    const state = {
      ids,
      defaultOrder: rows.map((row) => Number(row.dataset.id)),
      genders: D.officers.map((o) => o.gender),
      values: ids.map((id) => {
        const o = g.officers[id];
        return { id, war: o.war, int: o.int, virtue: o.virtue, maxHp: o.maxHp, loyalty: o.loyalty };
      }),
    };
    for (const field of fields) { low[field] = -10000; high[field] = 10000; }
    for (const o of D.officers) o.gender = 'female';
    D.officers[ids[0]].gender = 'male';
    D.officers[ids[1]].gender = 'female';
    return state;
  });
  const order = () => page.locator('.wikitable tbody tr').evaluateAll((rows) => rows.map((row) => Number(row.dataset.id)));
  try {
    for (const label of ['武', '智', '德', '体', '忠', '性别']) {
      const header = page.getByRole('columnheader', { name: label, exact: true });
      await header.click();
      assert.equal((await order())[0], changed.ids[1], `${label} forward`);
      await header.click();
      assert.equal((await order())[0], changed.ids[0], `${label} reverse`);
      await header.click();
      assert.deepEqual(await order(), changed.defaultOrder, `${label} restores default`);
    }
  } finally {
    await page.evaluate(({ values, genders }) => {
      const { G, g } = window.__game, D = G.data();
      for (const value of values) {
        const o = g.officers[value.id];
        for (const key of ['war', 'int', 'virtue', 'loyalty']) o[key] = value[key];
        if (value.maxHp == null) delete o.maxHp;
        else o.maxHp = value.maxHp;
      }
      D.officers.forEach((o, id) => { o.gender = genders[id]; });
    }, changed);
    await page.locator('.modal .foot button', { hasText: '关闭' }).click();
  }
});

test('the 人物志 affiliation header reveals unappeared and ronin officers, then restores the default order', async () => {
  await toMonth(0);
  const changed = await page.evaluate(() => {
    const { g, G } = window.__game;
    const ids = g.officers.filter((o) => o.status === G.SERVING && !G.isRuler(g, o.id)).slice(0, 2).map((o) => o.id);
    if (ids.length < 2) throw new Error('test needs two serving non-ruler officers');
    const states = ids.map((id) => ({ id, status: g.officers[id].status }));
    g.officers[ids[0]].status = G.RONIN;
    g.officers[ids[1]].status = G.UNAPPEARED;
    return { states, ronin: G.RONIN, unappeared: G.UNAPPEARED, serving: G.SERVING };
  });
  try {
    await page.click('.wikibtn');
    const defaultOrder = await page.locator('.wikitable tbody tr').evaluateAll((rows) => rows.map((row) => Number(row.dataset.id)));
    const affiliation = page.locator('.wikitable thead th').filter({ hasText: '所属' });
    await affiliation.click();
    const prioritized = await page.evaluate(() => {
      const { g, G } = window.__game;
      const statuses = [...document.querySelectorAll('.wikitable tbody tr')].map((row) => g.officers[Number(row.dataset.id)].status);
      return {
        first: statuses[0],
        firstUnappeared: statuses.indexOf(G.UNAPPEARED),
        lastUnappeared: statuses.lastIndexOf(G.UNAPPEARED),
        firstRonin: statuses.indexOf(G.RONIN),
        lastRonin: statuses.lastIndexOf(G.RONIN),
        firstServing: statuses.indexOf(G.SERVING),
      };
    });
    assert.equal(prioritized.first, changed.unappeared);
    assert.ok(prioritized.lastUnappeared < prioritized.firstRonin);
    assert.ok(prioritized.lastRonin < prioritized.firstServing);
    await affiliation.click();
    const restoredOrder = await page.locator('.wikitable tbody tr').evaluateAll((rows) => rows.map((row) => Number(row.dataset.id)));
    assert.deepEqual(restoredOrder, defaultOrder);
    await page.locator('.modal .foot button', { hasText: '关闭' }).click();
  } finally {
    if (await page.locator('.modal:has(> .wiki)').count()) await page.locator('.modal .foot button', { hasText: '关闭' }).click();
    await page.evaluate((states) => { for (const { id, status } of states) window.__game.g.officers[id].status = status; }, changed.states);
  }
});

test('an officer card requests portrait video only when the optional MP4 exists', async () => {
  await toMonth(0);
  const row = page.locator('.citypanel .roster .off').first();
  const id = Number(await row.getAttribute('data-id'));
  const hasVideo = existsSync(new URL(`../assets/ai/portraits/${id}.mp4`, import.meta.url));
  const hasPortraitImage = existsSync(new URL(`../assets/ai/portraits/${id}.webp`, import.meta.url));
  const hasHalfbodyImage = existsSync(new URL(`../assets/ai/halfbody/${id}.webp`, import.meta.url));
  let videoRequests = 0;
  const countVideoRequest = (request) => { if (request.url().endsWith(`/assets/ai/portraits/${id}.mp4`)) videoRequests++; };
  page.on('request', countVideoRequest);
  await row.click();
  if (hasVideo) {
    await page.waitForFunction(() => {
      const video = document.querySelector('.ocard-art-media > video');
      return video?.readyState >= 2 && !video.paused && video.currentTime > 0.5;
    });
    const art = page.locator('.ocard-art-media > video');
    const persistentMedia = await page.locator('.ocard-art-media').elementHandle();
    const persistentVideo = await art.elementHandle();
    assert.equal(await art.evaluate((el) => el.tagName), 'VIDEO');
    const expectedPoster = hasPortraitImage ? `assets/ai/portraits/${id}.webp`
      : hasHalfbodyImage ? `assets/ai/halfbody/${id}.webp` : null;
    if (expectedPoster) {
      const poster = page.locator('.ocard-art-media > img.ocard-art-still, .ocard-art-media > img.ocard-art-halfbody');
      assert.ok((await poster.getAttribute('src')).endsWith(expectedPoster),
        'a portrait MP4 falls back to a portrait WebP, or to halfbody WebP when no portrait exists');
      await page.waitForFunction(() => {
        const image = document.querySelector('.ocard-art-media > img');
        return image?.complete && image.naturalWidth > 0;
      });
      assert.equal(await page.locator('.ocard-art-media > .ocard-art-still').evaluate((image) => getComputedStyle(image).opacity),
        '0', 'the static poster is hidden while the video plays');
    }
    const fallback = await page.locator('.ocard-art-media').evaluate((media) => {
      const video = media.querySelector('video');
      video.dispatchEvent(new Event('waiting'));
      return { ready: media.classList.contains('ready'), videoOpacity: getComputedStyle(video).opacity,
        imageOpacity: getComputedStyle(media.querySelector('img')).opacity };
    });
    assert.deepEqual(fallback, { ready: false, videoOpacity: '0', imageOpacity: '1' },
      'a stalled video reveals the static portrait instead of a black frame');
    await page.locator('.ocard-art-media > video').evaluate((video) => video.dispatchEvent(new Event('playing')));
    assert.equal(await page.locator('.ocard-art-media').evaluate((media) => media.classList.contains('ready')), true,
      'a resumed video is shown again');
    const before = await art.evaluate((video) => video.currentTime);
    await page.locator('.ocard-art-switch').click();
    await page.waitForFunction(() => document.querySelector('.ocard-art-media')?.classList.contains('halfbody'));
    assert.match(await page.locator('.ocard-art-media.halfbody img.loaded').last().getAttribute('src'), /assets\/ai\/halfbody\/\d+\.webp$/);
    await page.locator('.ocard-art-switch').click();
    await page.waitForFunction(() => !document.querySelector('.ocard-art-media')?.classList.contains('halfbody'));
    assert.equal(await persistentMedia.evaluate((media) => media.isConnected && document.querySelector('.ocard-art-media') === media),
      true, 'switching artwork keeps the media container mounted');
    assert.equal(await persistentVideo.evaluate((video) => video.isConnected && document.querySelector('.ocard-art-media > video') === video),
      true, 'switching artwork keeps the MP4 player mounted');
    const after = await page.locator('.ocard-art-media > video').evaluate((video) => video.currentTime);
    assert.ok(after < 0.2 && after < before, `portrait video restarts from the beginning (${after} after ${before})`);
    await page.waitForFunction(() => {
      const video = document.querySelector('.ocard-art-media > video');
      return video && !video.paused && video.currentTime > 0.1;
    });
    for (let cycle = 0; cycle < 2; cycle++) {
      await page.locator('.ocard-art-switch').click();
      await page.waitForFunction(() => document.querySelector('.ocard-art-media')?.classList.contains('halfbody'));
      await page.locator('.ocard-art-switch').click();
      await page.waitForFunction(() => {
        const video = document.querySelector('.ocard-art-media > video');
        return video && !video.paused && video.currentTime > 0.1;
      });
    }
    assert.ok(videoRequests > 0, 'a listed MP4 must be requested');
  } else {
    await page.waitForFunction(() => document.querySelector('.ocard-art-media') &&
      (document.querySelector('.ocard-art-media img.loaded') || !document.querySelector('.ocard-art-media.has-poster')));
    assert.equal(await page.locator('.ocard-art-media > video').count(), 0, 'a still portrait must not request a missing MP4');
    assert.equal(videoRequests, 0);
    assert.ok(await page.locator('.ocard-info').evaluate((el) => el.getBoundingClientRect().width > 260), 'the details keep their full column without a video');
    const persistentMedia = await page.locator('.ocard-art-media').elementHandle();
    await page.locator('.ocard-art-switch').click();
    await page.waitForFunction(() => document.querySelector('.ocard-art-media')?.classList.contains('halfbody'));
    if (hasHalfbodyImage) {
      const halfbodySrc = await page.locator('.ocard-art-media.halfbody img.loaded').last().getAttribute('src');
      assert.ok(halfbodySrc.endsWith(`/assets/ai/halfbody/${id}.webp`));
    }
    await page.locator('.ocard-art-switch').click();
    await page.waitForFunction(() => !document.querySelector('.ocard-art-media')?.classList.contains('halfbody'));
    assert.equal(await persistentMedia.evaluate((media) => media.isConnected && document.querySelector('.ocard-art-media') === media),
      true, 'still artwork switching keeps the media container mounted');
    await page.locator('.ocard-art-media > img').evaluateAll((images) => images.forEach((img) => img.dispatchEvent(new Event('error'))));
    await page.waitForFunction(() => !document.querySelector('.ocard-art-media')?.classList.contains('has-poster'));
    await page.waitForSelector('.ocard-art-empty');
    assert.ok(await page.locator('.ocard-info').evaluate((el) => el.getBoundingClientRect().width > 260), 'a missing portrait placeholder must not collapse the details');
  }
  page.off('request', countVideoRequest);
  await page.locator('.modal .foot button', { hasText: '关闭' }).click();
  await page.setViewportSize({ width: 576, height: 456 });
  await row.click();
  assert.equal(await page.locator('.shade > .modal:has(> .ocard)').evaluate((el) => el.scrollTop), 0, 'a narrow officer sheet opens at its top');
  await page.locator('.modal .foot button', { hasText: '关闭' }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
});

test('officer information tabs show equipped gear, white-battle troops and available strategies', async () => {
  await toMonth(0);
  const row = page.locator('.citypanel .roster .off').first(), id = Number(await row.getAttribute('data-id'));
  const expected = await page.evaluate((id) => {
    const { g, G } = window.__game, o = g.officers[id], D = G.data();
    Object.assign(o, { soldiers: 850, level: 2, war: 85, int: 85, army: '山' });
    G.setEquipmentSlots(o, [1, 24]);
    return { weapon: D.equipment[1].name, armor: D.equipment[24].name };
  }, id);
  await row.evaluate((el) => el.click());
  assert.equal(await page.locator('.ocard-tabs [role=tab]').count(), 3);
  assert.equal(await page.locator('.ocard-id').textContent(), `ID ${id}`);
  assert.notEqual(
    await page.locator('.ocard-tabs [role=tab]').nth(0).evaluate((el) => getComputedStyle(el).borderColor),
    await page.locator('.ocard-tabs [role=tab]').nth(1).evaluate((el) => getComputedStyle(el).borderColor),
    'the selected information tab has a distinct highlight',
  );
  assert.equal(await page.locator('.ocard-equip-slot').count(), 2);
  assert.equal(await page.locator('.ocard-equip-slot').nth(0).locator('b').textContent(), expected.weapon);
  assert.equal(await page.locator('.ocard-equip-slot').nth(1).locator('b').textContent(), expected.armor);
  assert.match(await page.locator('.ocard-equip-slot').nth(0).locator('img').getAttribute('src'), /\/equip\/1\.webp$/);
  assert.match(await page.locator('.ocard-equip-slot').nth(1).locator('img').getAttribute('src'), /\/equip\/24\.webp$/);
  assert.equal(await page.locator('.ocard-equip-slot').nth(0).locator('small').textContent(), '攻击4 · 重量3');
  assert.equal(await page.locator('.ocard-equip-slot').nth(1).locator('small').textContent(), '防御2 · 重量1');
  await page.locator('.ocard-attributes .meter .track i').evaluateAll((fills) => {
    fills.forEach((fill) => fill.getAnimations().forEach((animation) => animation.finish()));
  });
  const layout = await page.evaluate(() => {
    const modalStyle = getComputedStyle(document.querySelector('.shade > .modal:has(.ocard)'));
    return {
      portraitFrameSource: getComputedStyle(document.querySelector('.ocard > .ocard-art-media, .ocard > img, .ocard > video')).borderImageSource,
      portraitSize: (() => {
        const portrait = document.querySelector('.ocard > .ocard-art-media, .ocard > img, .ocard > video, .ocard > .ocard-art-empty');
        const { width, height, top, bottom } = portrait.getBoundingClientRect();
        const headerTop = document.querySelector('.ocard-info .ocard-header').getBoundingClientRect().top;
        const modal = document.querySelector('.shade > .modal:has(> .ocard)').getBoundingClientRect();
        return { width, height, top, bottom, headerTop, leftGap: portrait.getBoundingClientRect().left - modal.left, modalWidth: modal.width };
      })(),
      mainFrameSource: modalStyle.borderImageSource,
      paperBackground: modalStyle.backgroundImage,
      modalHorizontalOverflow: document.querySelector('.shade > .modal:has(> .ocard)').scrollWidth
        > document.querySelector('.shade > .modal:has(> .ocard)').clientWidth + 1,
      innerPanelSource: getComputedStyle(document.querySelector('.ocard-equip-slot')).borderImageSource,
      statRowBackground: getComputedStyle(document.querySelector('.ocard-attributes .meter')).backgroundImage,
      meterTrackBackground: getComputedStyle(document.querySelector('.ocard-attributes .meter .track')).backgroundImage,
      attributeIcons: document.querySelectorAll('.ocard-attributes .meter span img').length,
      attributeLabels: [...document.querySelectorAll('.ocard-attributes .meter span em')].map((label) => label.textContent),
      meterFillAccuracy: [...document.querySelectorAll('.ocard-attributes .meter .track')].reduce((maxError, track) => {
        const fill = track.querySelector('i'), style = getComputedStyle(track);
        const box = track.getBoundingClientRect(), fillBox = fill.getBoundingClientRect();
        const availableWidth = box.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        const expectedWidth = availableWidth * parseFloat(fill.style.width) / 100;
        return Math.max(maxError, Math.abs(fillBox.width - expectedWidth));
      }, 0),
      meterFillStartError: [...document.querySelectorAll('.ocard-attributes .meter .track')].reduce((maxError, track) => {
        const fill = track.querySelector('i'), style = getComputedStyle(track);
        return Math.max(maxError, Math.abs(fill.getBoundingClientRect().left - track.getBoundingClientRect().left - parseFloat(style.paddingLeft)));
      }, 0),
      officerNameColor: getComputedStyle(document.querySelector('.ocard-name')).color,
      metaTagColor: getComputedStyle(document.querySelector('.ocard-tags .tagc:not(.ocard-side)')).color,
      gearBorder: getComputedStyle(document.querySelector('.ocard-equip-slot')).borderTopWidth,
      mainDisplay: getComputedStyle(document.querySelector('.ocard-main')).display,
      mainDirection: getComputedStyle(document.querySelector('.ocard-main')).flexDirection,
      attributeWidth: document.querySelector('.ocard-attributes').getBoundingClientRect().width,
      attributeBounds: (() => {
        const { left, right } = document.querySelector('.ocard-attributes').getBoundingClientRect();
        return { left, right };
      })(),
      equipmentBounds: (() => {
        const { left, right, bottom } = document.querySelector('.ocard-tab-panel[data-view="equipment"]').getBoundingClientRect();
        return { left, right, bottom };
      })(),
      equipmentCardHeights: [...document.querySelectorAll('.ocard-equip-slot')].map((el) => el.getBoundingClientRect().height),
      equipmentCardSizes: [...document.querySelectorAll('.ocard-equip-slot')].map((el) => {
        const { width, height } = el.getBoundingClientRect();
        return { width, height };
      }),
      equipmentImageFloat: getComputedStyle(document.querySelector('.ocard-equip-icon')).float,
      attributesBottom: document.querySelector('.ocard-attributes').getBoundingClientRect().bottom,
      equipmentTop: document.querySelector('.ocard-tab-panel[data-view="equipment"]').getBoundingClientRect().top,
      actions: [...document.querySelectorAll('.ocard-actions button')].map((button) => button.textContent),
    };
  });
  assert.match(layout.portraitFrameSource, /portrait-frame\.webp/);
  assert.match(layout.mainFrameSource, /officer-frame\.webp/);
  assert.match(layout.paperBackground, /parchment\.webp/);
  assert.match(layout.innerPanelSource, /inner-panel\.webp/);
  assert.match(layout.statRowBackground, /officer-stat-row\.webp/);
  assert.match(layout.meterTrackBackground, /officer-meter-track\.webp/);
  assert.equal(layout.attributeIcons, 0);
  assert.deepEqual(layout.attributeLabels, ['体力', '武力', '智力', '人德', '忠诚']);
  assert.ok(layout.meterFillAccuracy <= 0.1, `progress fill width matches the actual inner slot: ${layout.meterFillAccuracy}px`);
  assert.ok(layout.meterFillStartError <= 0.1, `progress fill starts at the inner slot edge: ${layout.meterFillStartError}px`);
  assert.equal(layout.metaTagColor, layout.officerNameColor);
  assert.equal(layout.modalHorizontalOverflow, false);
  assert.ok(Math.abs(layout.portraitSize.bottom - layout.equipmentBounds.bottom) < 2,
    'the portrait frame bottom aligns with the equipment panel');
  assert.ok(Math.abs(layout.portraitSize.top - layout.portraitSize.headerTop) < 2,
    'the portrait frame stays aligned to the top of the officer information');
  assert.equal(layout.gearBorder, '12px');
  assert.equal(layout.mainDisplay, 'flex');
  assert.equal(layout.mainDirection, 'column');
  assert.ok(layout.attributeWidth <= 760, 'attribute meters fit within the widened officer sheet');
  assert.ok(Math.abs(layout.attributeBounds.left - layout.equipmentBounds.left) < 2, 'equipment panels start at the attribute edge');
  assert.ok(Math.abs(layout.attributeBounds.right - layout.equipmentBounds.right) < 2, 'equipment panels end at the attribute edge');
  assert.ok(layout.equipmentCardHeights.every((height) => height >= 240));
  assert.ok(layout.equipmentCardSizes.every(({ width, height }) => Math.abs(width - height) <= 1),
    'equipment frames stay square');
  assert.ok(layout.portraitSize.width >= 280, 'the portrait frame is wider than before');
  assert.ok(layout.portraitSize.leftGap >= 50, 'the portrait frame remains inset from the window edge');
  assert.ok(layout.portraitSize.modalWidth >= 1200, 'the officer window expands with the portrait');
  assert.equal(layout.equipmentImageFloat, 'left');
  assert.ok(layout.equipmentTop >= layout.attributesBottom, 'equipment slots sit below the attribute values');
  assert.deepEqual(layout.actions, ['换装', '关闭']);
  const tabDimensions = () => page.locator('.ocard-tabs [role=tab]').evaluateAll((tabs) => tabs.map((tab) => {
    const { width, height } = tab.getBoundingClientRect();
    return { width, height };
  }));
  const equipmentTabDimensions = await tabDimensions();
  assert.ok(equipmentTabDimensions.every((size) => size.width === equipmentTabDimensions[0].width
    && size.height === equipmentTabDimensions[0].height));
  const equipmentContentDimensions = await page.locator('.ocard-equip-preview').evaluate((el) => {
    const { width, left, right } = el.getBoundingClientRect();
    return {
      width,
      left,
      right,
      height: el.closest('.ocard-tab-panel').getBoundingClientRect().height,
      slotWidths: [...el.querySelectorAll('.ocard-equip-slot')].map((slot) => slot.getBoundingClientRect().width),
    };
  });
  assert.ok(Math.abs(equipmentContentDimensions.width - layout.attributeWidth) < 2);
  assert.ok(Math.abs(equipmentContentDimensions.left - layout.attributeBounds.left) < 2);
  assert.ok(Math.abs(equipmentContentDimensions.right - layout.attributeBounds.right) < 2);
  assert.ok(equipmentContentDimensions.height >= 240);
  assert.ok(equipmentContentDimensions.slotWidths.every((width) => Math.abs(width - equipmentContentDimensions.height) <= 1),
    'the widened equipment frames remain square');
  const seasonal = await page.evaluate(() => ({
    modal: getComputedStyle(document.querySelector('.shade > .modal:has(.ocard)')).backgroundColor,
    city: getComputedStyle(document.querySelector('.citypanel')).backgroundColor,
  }));
  assert.equal(seasonal.modal, seasonal.city);

  await page.getByRole('tab', { name: '军队' }).click();
  assert.deepEqual(await tabDimensions(), equipmentTabDimensions);
  assert.equal(await page.locator('.ocard-tab-panel').evaluate((el) => getComputedStyle(el).borderWidth), '0px');
  assert.equal(await page.locator('.ocard-army-type b').textContent(), '山军');
  const armyContentDimensions = await page.locator('.ocard-army-view').evaluate((el) => ({
    width: el.closest('.ocard-tab-panel').getBoundingClientRect().width,
    bounds: (() => {
      const { left, right } = el.closest('.ocard-tab-panel').getBoundingClientRect();
      return { left, right };
    })(),
    unitGridBounds: (() => {
      const { left, right } = el.querySelector('.ocard-unit-grid').getBoundingClientRect();
      return { left, right };
    })(),
    attributeBounds: (() => {
      const { left, right } = document.querySelector('.ocard-attributes').getBoundingClientRect();
      return { left, right };
    })(),
    height: el.closest('.ocard-tab-panel').getBoundingClientRect().height,
    background: getComputedStyle(el.closest('.ocard-tab-panel')).backgroundColor,
    separator: getComputedStyle(el.querySelector('.ocard-army-type')).borderBottomWidth,
    unitWidths: [...el.querySelectorAll('.ocard-unit')].map((unit) => unit.getBoundingClientRect().width),
  }));
  assert.ok(Math.abs(armyContentDimensions.width - layout.attributeWidth) < 2);
  assert.ok(Math.abs(armyContentDimensions.bounds.left - armyContentDimensions.attributeBounds.left) < 2);
  assert.ok(Math.abs(armyContentDimensions.bounds.right - armyContentDimensions.attributeBounds.right) < 2);
  assert.ok(Math.abs(armyContentDimensions.unitGridBounds.left - armyContentDimensions.attributeBounds.left) < 2);
  assert.ok(Math.abs(armyContentDimensions.unitGridBounds.right - armyContentDimensions.attributeBounds.right) < 2);
  assert.ok(armyContentDimensions.height < 270, 'the army panel fits its contents without excess height');
  assert.equal(armyContentDimensions.background, 'rgba(0, 0, 0, 0)');
  assert.equal(armyContentDimensions.separator, '0px');
  assert.ok(armyContentDimensions.unitWidths.every((width) => Math.abs(width - (armyContentDimensions.width - 16) / 3) < 1));
  const troopFrameSources = await page.locator('.ocard-unit').evaluateAll((items) => items.map((item) => getComputedStyle(item).borderImageSource));
  assert.equal(troopFrameSources.length, 3);
  assert.ok(troopFrameSources.every((source) => /inner-panel\.webp/.test(source)));
  const troopRows = await page.locator('.ocard-unit').allTextContents();
  assert.match(troopRows[0], /骑兵1队94兵/);
  assert.match(troopRows[1], /步兵4队380兵/);
  assert.match(troopRows[2], /弓兵4队376兵/);
  await page.waitForFunction(() => [...document.querySelectorAll('.ocard-unit img')].every((img) => img.complete && img.naturalWidth > 0));
  const firstTroopThumb = await page.locator('.ocard-unit img').first().evaluate((img) => ({
    src: img.getAttribute('src'),
    width: img.getBoundingClientRect().width,
    viewport: img.parentElement.getBoundingClientRect().width,
    overflow: getComputedStyle(img.parentElement).overflow,
  }));
  assert.match(firstTroopThumb.src, /sprites\/troops\/attacker-cavalry\.png$/);
  assert.equal(firstTroopThumb.overflow, 'hidden');
  assert.ok(firstTroopThumb.width > firstTroopThumb.viewport, 'the thumbnail shows one frame instead of shrinking the whole strip');

  await page.getByRole('tab', { name: '技能' }).click();
  assert.deepEqual(await tabDimensions(), equipmentTabDimensions);
  await page.waitForFunction(() => {
    const portrait = document.querySelector('.ocard-art-media > img.loaded, .ocard-art-media > video');
    return portrait?.tagName === 'IMG' ? portrait.complete && portrait.naturalWidth > 0 : portrait?.videoWidth > 0;
  });
  assert.ok(await page.locator('.ocard-skill').count() >= 2);
  assert.equal(await page.locator('.ocard-skill small').count(), 0);
  assert.ok(await page.locator('.ocard-skill-title b').allTextContents().then((names) => names.includes('火计')));
  assert.doesNotMatch(await page.locator('.ocard-skill').first().textContent(), /机动力/);
  await page.waitForFunction(() => {
    const scene = document.querySelector('.ocard-skill-scene');
    return scene?.tagName === 'VIDEO' ? scene.videoWidth > 0 : scene?.classList.contains('ocard-skill-story');
  });
  const skillLayout = await page.evaluate(() => {
    const card = document.querySelector('.ocard'), upper = document.querySelector('.ocard-skill-upper');
    const description = document.querySelector('.ocard-skill-description'), portrait = document.querySelector('.ocard > .ocard-art-media, .ocard > img, .ocard > video');
    const scene = document.querySelector('.ocard-skill-scene'), video = scene?.tagName === 'VIDEO' ? scene : null;
    const header = document.querySelector('.ocard-header');
    const portraitBox = portrait.getBoundingClientRect(), upperBox = upper.getBoundingClientRect(), descriptionBox = description.getBoundingClientRect();
    const cardBox = card.getBoundingClientRect(), sceneBox = scene.getBoundingClientRect();
    const preview = document.querySelector('.ocard-skill-preview'), previewBox = preview.getBoundingClientRect();
    const previewStyle = getComputedStyle(preview);
    return {
      attributes: getComputedStyle(document.querySelector('.ocard-attributes')).display,
      upperBesidePortrait: upperBox.left > portraitBox.left && upperBox.right <= cardBox.right + 1,
      descriptionAlignedWithUpper: Math.abs(descriptionBox.left - upperBox.left) < 2 && Math.abs(descriptionBox.right - upperBox.right) < 2,
      descriptionBelow: descriptionBox.top >= upperBox.bottom - 2,
      portraitTopMatchesHeader: Math.abs(portraitBox.top - header.getBoundingClientRect().top) < 2,
      portraitTopAligned: getComputedStyle(portrait).alignSelf === 'stretch',
      portraitBottomAligned: Math.abs(portraitBox.bottom - descriptionBox.bottom) <= 2,
      portraitExpanded: portraitBox.width >= 280,
      upperAreaBounded: upperBox.height >= 260 && upperBox.height <= 280,
      descriptionHeight: descriptionBox.height,
      upperWidth: upperBox.width,
      previewHeight: previewBox.height,
      sceneInsidePreview: sceneBox.top >= previewBox.top + parseFloat(previewStyle.borderTopWidth) + parseFloat(previewStyle.paddingTop) - 1
        && sceneBox.bottom <= previewBox.bottom - parseFloat(previewStyle.borderBottomWidth) - parseFloat(previewStyle.paddingBottom) + 1,
      sceneBorder: getComputedStyle(scene).borderWidth,
      scenePreload: video?.getAttribute('preload'),
      sceneStoryFallback: getComputedStyle(scene).backgroundImage,
      skillListWidth: document.querySelector('.ocard-skill-list').getBoundingClientRect().width,
      previewFrameSource: getComputedStyle(document.querySelector('.ocard-skill-preview')).borderImageSource,
      listFrameSource: getComputedStyle(document.querySelector('.ocard-skill-list')).borderImageSource,
      skillIdleBackground: getComputedStyle(document.querySelector('.ocard-skill:not(.on)')).backgroundImage,
      skillActiveBackground: getComputedStyle(document.querySelector('.ocard-skill.on')).backgroundImage,
      skillActivePaddingLeft: getComputedStyle(document.querySelector('.ocard-skill.on')).paddingLeft,
      descriptionFrameSource: getComputedStyle(description).borderImageSource,
      sceneAnimation: getComputedStyle(scene.closest('.ocard-skill-media')?.querySelector('.ocard-skill-story') ?? scene).animationName,
      videoSrc: video?.getAttribute('src'),
      videoSilentLoop: !video || (video.muted && video.loop && !video.autoplay),
    };
  });
  assert.equal(skillLayout.attributes, 'none');
  assert.equal(skillLayout.upperBesidePortrait, true);
  assert.equal(skillLayout.descriptionAlignedWithUpper, true);
  assert.equal(skillLayout.descriptionBelow, true);
  assert.equal(skillLayout.portraitTopMatchesHeader, true);
  assert.equal(skillLayout.portraitTopAligned, true);
  assert.equal(skillLayout.portraitBottomAligned, true);
  assert.equal(skillLayout.portraitExpanded, true);
  assert.equal(skillLayout.upperAreaBounded, true);
  assert.ok(skillLayout.upperWidth <= 760);
  assert.ok(Math.abs(skillLayout.previewHeight - 270) <= 5);
  assert.ok(skillLayout.skillListWidth >= 300);
  assert.ok(Math.abs(skillLayout.descriptionHeight - 120) <= 5);
  assert.equal(skillLayout.sceneInsidePreview, true);
  assert.equal(skillLayout.sceneBorder, '0px');
  assert.match(skillLayout.previewFrameSource, /inner-panel\.webp/);
  assert.match(skillLayout.listFrameSource, /inner-panel\.webp/);
  assert.match(skillLayout.skillIdleBackground, /officer-skill-item\.webp/);
  assert.match(skillLayout.skillActiveBackground, /officer-skill-item-active\.webp/);
  assert.ok(parseFloat(skillLayout.skillActivePaddingLeft) >= 48);
  assert.match(skillLayout.descriptionFrameSource, /inner-panel\.webp/);
  assert.equal(skillLayout.sceneAnimation, 'ocard-skill-story');
  assert.match(skillLayout.videoSrc, /st-fire\/story\.mp4$/);
  assert.equal(skillLayout.videoSilentLoop, true);
  assert.equal(skillLayout.scenePreload, 'auto', 'skill preview preloads its first frame instead of metadata only');
  assert.match(skillLayout.sceneStoryFallback, /st-fire\/story\.webp/, 'skill preview keeps the storyboard visible until the MP4 first frame is ready');
  assert.match(await page.locator('.ocard-skill-description').textContent(), /机动力消耗.*效果：.*施放条件：/s);
  const tabColors = await page.locator('.ocard-tabs .btn:not(.on)').first().evaluate((el) => getComputedStyle(el).borderTopColor);
  assert.match(tabColors, /133,\s*92,\s*48/);
  const firstDescription = await page.locator('.ocard-skill-description').textContent();
  const cardHeightBeforeSkillSelection = await page.locator('.ocard').evaluate((el) => el.getBoundingClientRect().height);
  const skillList = page.locator('.ocard-skill-list-items');
  assert.ok(await skillList.evaluate((el) => el.scrollHeight > el.clientHeight), 'the skills list can scroll');
  await skillList.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  const scrollBefore = await skillList.evaluate((el) => el.scrollTop);
  const dialog = page.locator('.shade > .modal:has(> .ocard)');
  const dialogScrollBefore = await dialog.evaluate((el) => el.scrollTop);
  await page.locator('.ocard-skill').last().click();
  const cardHeightAfterSkillSelection = await page.locator('.ocard').evaluate((el) => el.getBoundingClientRect().height);
  assert.ok(Math.abs(cardHeightAfterSkillSelection - cardHeightBeforeSkillSelection) <= 1,
    'selecting another skill keeps the officer card at the same height');
  assert.notEqual(await page.locator('.ocard-skill-description').textContent(), firstDescription);
  assert.equal(await page.locator('.ocard-skill').last().getAttribute('aria-pressed'), 'true');
  assert.notEqual(await page.locator('.ocard-skill').last().evaluate((el) => getComputedStyle(el).backgroundColor),
    await page.locator('.ocard-skill').first().evaluate((el) => getComputedStyle(el).backgroundColor));
  assert.equal(await skillList.evaluate((el) => el.scrollTop), scrollBefore, 'selecting a skill keeps the list at the same scroll position');
  assert.equal(await dialog.evaluate((el) => el.scrollTop), dialogScrollBefore, 'selecting a skill keeps the dialog at the same scroll position');
  assert.deepEqual(await page.locator('.ocard-actions button').allTextContents(), ['换装', '关闭']);
  const originalViewport = page.viewportSize();
  await page.setViewportSize({ width: 800, height: 720 });
  const compactLayout = await page.evaluate(() => {
    const modal = document.querySelector('.shade > .modal:has(> .ocard)');
    const tabs = [...modal.querySelectorAll('.ocard-tabs [role=tab]')].map((tab) => {
      const { width, height } = tab.getBoundingClientRect();
      return { width, height };
    });
    return {
      horizontalOverflow: modal.scrollWidth > modal.clientWidth + 1,
      tabs,
      skillListWidth: modal.querySelector('.ocard-skill-list').getBoundingClientRect().width,
    };
  });
  assert.equal(compactLayout.horizontalOverflow, false);
  assert.ok(compactLayout.skillListWidth >= 210);
  assert.ok(compactLayout.tabs.every((size) => size.width === compactLayout.tabs[0].width
    && size.height === compactLayout.tabs[0].height));
  await page.setViewportSize(originalViewport);
  await page.getByRole('button', { name: '换装' }).click();
  assert.equal(await page.locator('.ocard-tab-panel').getAttribute('data-view'), 'equipment');
  assert.equal(await page.locator('.ocard-inventory').count(), 1);
  assert.match(await page.locator('.ocard-inventory').evaluate((el) => getComputedStyle(el).borderImageSource), /inner-panel\.webp/);
  assert.match(await page.locator('.ocard-inventory-close').evaluate((el) => getComputedStyle(el).borderTopColor), /156,\s*116,\s*69/);
  assert.ok(await page.locator('.ocard-attributes').evaluate((el) => el.getBoundingClientRect().width <= 760),
    'the 换装 list fits within the widened information panel');
  const openEquipmentLayout = await page.evaluate(() => {
    const bounds = (selector) => {
      const { left, right, top, bottom, width, height } = document.querySelector(selector).getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const slots = [...document.querySelectorAll('.ocard-equip-slot')].map((slot) => {
      const { left, right, top, bottom, width, height } = slot.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    });
    return {
      attributes: bounds('.ocard-attributes'),
      tabs: bounds('.ocard-tabs'),
      panel: bounds('.ocard-tab-panel[data-view="equipment"]'),
      preview: bounds('.ocard-equip-preview'),
      inventory: bounds('.ocard-inventory'),
      slots,
    };
  });
  assert.equal(openEquipmentLayout.slots.length, 2);
  assert.ok(Math.abs(openEquipmentLayout.slots[0].left - openEquipmentLayout.slots[1].left) < 1,
    'equipment frames are stacked in one column');
  assert.ok(openEquipmentLayout.slots[1].top >= openEquipmentLayout.slots[0].bottom,
    'the second equipment frame sits below the first');
  assert.ok(openEquipmentLayout.inventory.width > openEquipmentLayout.preview.width,
    'the inventory uses the wider remaining column');
  assert.ok(Math.abs(openEquipmentLayout.panel.right - openEquipmentLayout.attributes.right) < 2,
    'the equipment and inventory panel ends at the attribute edge');
  assert.ok(Math.abs(openEquipmentLayout.panel.right - openEquipmentLayout.tabs.right) < 2,
    'the equipment and inventory panel ends at the tab edge');
  await page.setViewportSize({ width: 1320, height: 660 });
  const compactEquipmentLayout = await page.evaluate(() => {
    const bounds = (selector) => {
      const { bottom, height } = document.querySelector(selector).getBoundingClientRect();
      return { bottom, height };
    };
    return {
      viewportHeight: innerHeight,
      modal: bounds('.shade > .modal:has(> .ocard)'),
      preview: bounds('.ocard-equip-preview'),
      inventory: bounds('.ocard-inventory'),
      inventoryList: bounds('.ocard-inventory-list'),
      slots: [...document.querySelectorAll('.ocard-equip-slot')].map((slot) => {
        const { bottom, height } = slot.getBoundingClientRect();
        return { bottom, height };
      }),
    };
  });
  assert.ok(compactEquipmentLayout.slots.every(({ height }) => height <= 190),
    'equipment frames are shortened in a low-height window');
  assert.ok(Math.abs(compactEquipmentLayout.preview.bottom - compactEquipmentLayout.inventory.bottom) < 2,
    'the equipment frames and inventory share a bottom edge');
  assert.ok(compactEquipmentLayout.inventoryList.bottom <= compactEquipmentLayout.inventory.bottom
    && compactEquipmentLayout.inventory.bottom - compactEquipmentLayout.inventoryList.bottom < 30,
  'the inventory list reaches close to the equipment frames’ bottom');
  assert.ok(compactEquipmentLayout.modal.bottom < compactEquipmentLayout.viewportHeight - 8,
    'the officer dialog keeps a small gap above the window bottom');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('.modal .foot button', { hasText: '关闭' }).click();
});

test("the army thumbnails use the officer faction's available troop looks", async () => {
  await toMonth(0);
  const row = page.locator('.citypanel .roster .off').first(), id = Number(await row.getAttribute('data-id'));
  const original = await page.evaluate((id) => {
    const { g, G } = window.__game, faction = G.factionOf(g, id), data = G.data().factions[faction];
    const hadTroops = Object.hasOwn(data, 'troops'), troops = data.troops;
    data.troops = { cavalry: 'elephant', soldier: 'hillman' };
    return { faction, hadTroops, troops };
  }, id);
  const card = page.locator('.shade > .modal:has(> .ocard)');
  try {
    await row.click();
    await page.getByRole('tab', { name: '军队' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('.ocard-unit img')].every((img) => img.complete && img.naturalWidth > 0));
    const sources = await page.locator('.ocard-unit img').evaluateAll((imgs) => imgs.map((img) => img.getAttribute('src')));
    assert.match(sources[0], /sprites\/troops\/attacker-elephant\.png$/);
    assert.match(sources[1], /sprites\/troops\/attacker-hillman\.png$/);
    assert.match(sources[2], /sprites\/troops\/attacker-archer\.png$/);
  } finally {
    if (await card.count()) await page.locator('.modal .foot button', { hasText: '关闭' }).click();
    await page.evaluate(({ faction, hadTroops, troops }) => {
      const data = window.__game.G.data().factions[faction];
      if (hadTroops) data.troops = troops; else delete data.troops;
    }, original);
  }
});

test('the gear sidebar lists only unequipped stock, equips on one click and closes independently', async () => {
  await toMonth(0);
  const row = page.locator('.citypanel .roster .off').first(), id = Number(await row.getAttribute('data-id'));
  const sample = await page.evaluate((id) => {
    const { g, G } = window.__game, f = G.factionOf(g, id), D = G.data();
    const other = g.officers.findIndex((o, n) => n !== id && o.status === G.SERVING && G.factionOf(g, n) === f);
    const worn = D.equipment.findIndex((e) => e.special && e.kind === 'weapon');
    const alreadyWorn = new Set(g.officers.flatMap((o) => G.equipmentSlots(o).filter((item) => item != null)));
    const available = D.equipment.findIndex((e, n) => n > worn && e.special && e.kind !== 'weapon' && e.effects?.intelligence > 0 && !alreadyWorn.has(n));
    if (other < 0 || worn < 0 || available < 0) throw new Error('test needs a serving faction officer, special weapon and unequipped intelligence book');
    const intelligence = G.intelligence(g.officers[id]) + D.equipment[available].effects.intelligence;
    G.setEquipmentSlots(g.officers[other], [worn, null]);
    G.addSpecialInventory(g, f, worn);
    G.addSpecialInventory(g, f, available);
    return { worn: D.equipment[worn].name, available: D.equipment[available].name, availableId: available, availableCategory: D.equipment[available].cat, availableRarity: D.equipment[available].rarity, intelligence };
  }, id);
  await row.click();
  await page.getByRole('button', { name: '换装' }).click();
  assert.equal(await page.locator('.ocard-inventory-item').filter({ hasText: sample.worn }).count(), 0, 'gear worn by another officer is not offered');
  const item = page.locator('.ocard-inventory-item').filter({ hasText: sample.available });
  assert.equal(await item.count(), 1);
  assert.equal(await item.locator('.ocard-inventory-category').textContent(), `类别：${sample.availableCategory} · 等级 ${sample.availableRarity}`);
  await item.click();
  const equipped = await page.evaluate(({ id, availableId }) => window.__game.G.equipmentOfKind(window.__game.g.officers[id], 'armor') === availableId, { id, availableId: sample.availableId });
  assert.equal(equipped, true, 'one click equips the item in the matching slot');
  const gearHeaders = await page.locator('.ocard-equip-kind').allTextContents();
  assert.ok(gearHeaders.some((text) => text.includes(`${sample.availableCategory} · ${sample.availableRarity}级`)));
  const displayedIntelligence = Number((await page.locator('.ocard-attributes .meter.int b').textContent()).split('/')[0]);
  assert.equal(displayedIntelligence, sample.intelligence, 'the officer card refreshes stat bonuses as soon as the book is equipped');
  assert.equal(await page.locator('.ocard-inventory').count(), 1, 'the sidebar stays open after equipping');
  await page.locator('.ocard-inventory-close').click();
  assert.equal(await page.locator('.ocard-inventory').count(), 0);
  assert.equal(await page.locator('.ocard').count(), 1, 'closing the sidebar leaves the officer sheet open');
  await page.locator('.modal .foot button', { hasText: '关闭' }).click();
});

test('the war screen keeps every colour of the lacquer, whatever the month', async () => {
  await toMonth(3);
  const war = await page.evaluate(() => {
    document.body.dataset.screen = 'war';
    const css = getComputedStyle(document.body), probe = document.createElement('i'); document.body.append(probe);
    const out = Object.fromEntries(['--panel', '--lacquer', '--lacquer2', '--gold2', '--rule', '--btn-a', '--btn-b', '--btn-hi-a', '--btn-hi-b', '--btn-on', '--tag-bg', '--th-bg', '--menu-bg'].map((k) => {
      probe.style.color = css.getPropertyValue(k); return [k, getComputedStyle(probe).color];
    }));
    probe.remove(); document.body.dataset.screen = 'strategy';
    return out;
  });
  assert.deepEqual(war, {
    '--panel': 'rgba(22, 15, 10, 0.9)', '--lacquer': 'rgb(26, 18, 12)', '--lacquer2': 'rgb(36, 24, 15)', '--gold2': 'rgb(138, 106, 52)', '--rule': 'rgb(90, 68, 40)',
    '--btn-a': 'rgb(58, 42, 26)', '--btn-b': 'rgb(36, 24, 15)', '--btn-hi-a': 'rgb(76, 56, 32)', '--btn-hi-b': 'rgb(44, 30, 18)', '--btn-on': 'rgb(90, 58, 28)',
    '--tag-bg': 'rgba(18, 12, 8, 0.72)', '--th-bg': 'rgb(30, 21, 13)', '--menu-bg': 'rgba(14, 10, 8, 0.92)',
  });
});

test('a new season eases in, and a season already set does not', async () => {
  await toMonth(3);
  const turning = () => page.evaluate(() => document.body.classList.contains('season-turning'));
  await page.evaluate(() => { const { g, strategy } = window.__game; g.month = 4; strategy.refresh(g); });
  assert.equal(await turning(), false, 'another month of the same season');
  await page.evaluate(() => { const { g, strategy } = window.__game; g.month = 6; strategy.refresh(g); });
  assert.equal(await turning(), true, 'the season changed');
  await page.waitForTimeout(2800);
  assert.equal(await turning(), false, 'the easing is over');
});
