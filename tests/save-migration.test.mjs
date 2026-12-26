import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { migrateLegacySaveStores } = require('../desktop/save-migration.js');

test('migrates valid pack stores into the current profile without replacing existing keys', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'save-migration-'));
  const legacy = path.join(root, 'legacy');
  const current = path.join(root, 'current');
  try {
    mkdirSync(path.join(legacy, 'three-kingdoms-test'), { recursive: true });
    mkdirSync(path.join(current, 'three-kingdoms-test'), { recursive: true });
    writeFileSync(path.join(legacy, 'three-kingdoms-test', 'records.json'), JSON.stringify({ old: 'legacy', shared: 'older' }));
    writeFileSync(path.join(current, 'three-kingdoms-test', 'records.json'), JSON.stringify({ shared: 'current' }));
    mkdirSync(path.join(legacy, 'NotAPack'));
    writeFileSync(path.join(legacy, 'NotAPack', 'records.json'), JSON.stringify({ ignored: 'not a pack' }));

    const events = [];
    assert.equal(migrateLegacySaveStores(legacy, current, (line) => events.push(line)), 1);
    assert.deepEqual(JSON.parse(readFileSync(path.join(current, 'three-kingdoms-test', 'records.json'), 'utf8')), {
      old: 'legacy',
      shared: 'current',
    });
    assert.equal(events.length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('does not create a destination from an invalid legacy store', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'save-migration-'));
  const legacy = path.join(root, 'legacy');
  const current = path.join(root, 'current');
  try {
    mkdirSync(path.join(legacy, 'three-kingdoms-test'), { recursive: true });
    writeFileSync(path.join(legacy, 'three-kingdoms-test', 'records.json'), '{broken');
    assert.throws(() => migrateLegacySaveStores(legacy, current), SyntaxError);
    assert.equal(readFileSync(path.join(legacy, 'three-kingdoms-test', 'records.json'), 'utf8'), '{broken');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
