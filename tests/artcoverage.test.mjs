// Check the indexed artwork supplied in the shared assets/ai folders. Runtime leaves missing officer art empty.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { prompt } from '../tools/portrait_prompts.mjs';
import { halfbodyPrompt } from '../tools/halfbody_prompts.mjs';

const MVP = fileURLToPath(new URL('..', import.meta.url));
const A = `${MVP}assets/ai`;
const D = JSON.parse(readFileSync(`${MVP}data/game-data.json`, 'utf8'));
const indexed = (group) => new Set(JSON.parse(readFileSync(`${A}/${group}/index.json`, 'utf8')).map(String));

test('every officer has portrait, halfbody and four moods', () => {
  const missing = [];
  for (const o of D.officers) {
    for (const f of [`portraits/${o.id}.webp`, `halfbody/${o.id}.webp`, ...['calm', 'angry', 'joy', 'grief'].map((m) => `faces/${o.id}-${m}.webp`)])
      if (!existsSync(`${A}/${f}`)) missing.push(f);
  }
  assert.deepEqual(missing, []);
});

test('generic heroine action strips are registered without legacy female strips', () => {
  const duel = `${A}/sprites/duel`;
  const indexed = JSON.parse(readFileSync(`${duel}/index.json`, 'utf8'));
  const extra = JSON.parse(readFileSync(`${duel}/extra.json`, 'utf8'));
  const looks = JSON.parse(readFileSync(`${A}/sprites/heroines.json`, 'utf8'));
  for (const key of ['f-spear', 'f-blade', 'f-sword']) {
    assert.ok(looks.includes(key), `${key} is registered as a generic heroine look`);
    assert.ok(extra.includes(key), `${key} has its extra action strip`);
    for (const strip of [key, `${key}-c`, `${key}-turn`])
      assert.ok(existsSync(`${duel}/${strip}.json`), `${strip}.json`);
  }
  for (const key of ['femaleattacker', 'femaledefender']) {
    assert.equal(indexed.includes(key), false, `${key} is no longer a duel strip`);
    assert.equal(extra.includes(key), false, `${key} is no longer an extra action strip`);
  }
});

test('the unpack expansion has its own indexed portrait and halfbody art', () => {
  const { add } = JSON.parse(readFileSync(`${MVP}mods/unpack-expansion/officers.json`, 'utf8'));
  const portraits = indexed('portraits'), halfbody = indexed('halfbody'), faces = indexed('faces');
  const missing = [];
  for (const [i, o] of add.entries()) {
    const id = D.officers.length + i, art = id;
    assert.equal(Object.hasOwn(o, 'like'), false, `${o.name} stores its stats directly, not through like`);
    const moods = ['calm', 'angry', 'joy', 'grief'];
    const ownArt = [`portraits/${id}.webp`, `halfbody/${id}.webp`, ...moods.map((mood) => `faces/${id}-${mood}.webp`)];
    if (ownArt.every((f) => existsSync(`${A}/${f}`))) {
      assert.ok(portraits.has(String(id)), `${id} portrait is indexed`);
      assert.ok(halfbody.has(String(id)), `${id} halfbody is indexed`);
      for (const mood of moods) assert.ok(faces.has(`${id}-${mood}`), `${id}-${mood} is indexed`);
    }
    for (const f of [`portraits/${art}.webp`, `halfbody/${art}.webp`, ...['calm', 'angry', 'joy', 'grief'].map((mood) => `faces/${art}-${mood}.webp`)])
      if (!existsSync(`${A}/${f}`)) missing.push(f);
  }
  assert.deepEqual(missing, []);
});

test('the ui never loads the original portraits', () => {
  for (const f of ['src/ui.js', 'src/app.js']) {
    const src = readFileSync(`${MVP}${f}`, 'utf8');
    assert.equal(/officers\[[^\]]+\]\.portrait|reference-assets/.test(src), false, f);
  }
});

test('portrait and halfbody prompts guard hand chirality, head-torso alignment and wide-stance polearm perspective', () => {
  for (const o of D.officers) {
    const fp = prompt(o);
    const hp = halfbodyPrompt(o);
    assert.equal(/over (his |the )?shoulder|turned slightly back/i.test(fp), false, `portrait #${o.id} look-back prompt`);
    assert.equal(/over (his |the )?shoulder|turned slightly back/i.test(hp), false, `halfbody #${o.id} look-back prompt`);
    assert.match(fp, /left\/right chirality/);
    assert.match(fp, /never twist head and torso into opposite left\/right directions/);
    assert.match(hp, /NEVER bend the far-side arm across the torso/);
  }
});
