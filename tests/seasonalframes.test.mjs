import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/ui.css', import.meta.url), 'utf8');
const frames = css.slice(css.indexOf('/* Seasonal picture frames'), css.indexOf('/* ---------- Title ---------- */'));

function webpDimensions(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
  assert.equal(bytes.toString('ascii', 12, 16), 'VP8X');
  return [1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3)];
}

test('seasonal frame images fit their panels without cropping', () => {
  assert.equal((frames.match(/background-size:\s*100%\s*auto;/g) || []).length, 1);
  assert.equal((frames.match(/background-size:\s*100%\s*100%;/g) || []).length, 1);
  assert.equal((frames.match(/background-position:\s*center top;/g) || []).length, 2);
  assert.doesNotMatch(frames, /background-size:\s*cover/);
  assert.doesNotMatch(frames.slice(0, frames.indexOf(' .dock {')), /aspect-ratio/);
  assert.match(frames, /aspect-ratio:\s*52\s*\/\s*11;/);
  assert.match(frames, /padding:\s*10px\s+18px;/);

  const expected = [];
  for (const season of ['spring', 'summer', 'autumn', 'winter']) {
    for (const [type, dimensions] of [['citypanel', [768, 1024]], ['command', [3328, 704]]]) {
      const file = `${season}-${type}-frame.webp`;
      expected.push(file);
      assert.match(frames, new RegExp(file.replaceAll('.', '\\.') + '\\?v=1'));
      const bytes = readFileSync(new URL(`../assets/ai/ui/${file}`, import.meta.url));
      assert.deepEqual(webpDimensions(bytes), dimensions, file);
    }
  }
  const used = [...frames.matchAll(/url\(\.\.\/assets\/ai\/ui\/([^?]+\.webp)\?v=1\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(used, expected.sort());
});
