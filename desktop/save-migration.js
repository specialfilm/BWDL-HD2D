const { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const isPackId = (id) => id === '@base' || /^[a-z0-9][a-z0-9-]{0,39}$/.test(id);

function readStore(file) {
  const records = JSON.parse(readFileSync(file, 'utf8'));
  if (!records || typeof records !== 'object' || Array.isArray(records)) throw new Error(`Invalid save store: ${file}`);
  return records;
}

function migrateLegacySaveStores(legacyRoot, userDataRoot, log = () => {}) {
  if (path.resolve(legacyRoot) === path.resolve(userDataRoot) || !existsSync(legacyRoot)) return 0;
  let migrated = 0;
  for (const entry of readdirSync(legacyRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !isPackId(entry.name)) continue;
    const source = path.join(legacyRoot, entry.name, 'records.json');
    if (!existsSync(source)) continue;
    const legacy = readStore(source);
    const destination = path.join(userDataRoot, entry.name, 'records.json');
    const current = existsSync(destination) ? readStore(destination) : {};
    const merged = { ...legacy, ...current };
    const added = Object.keys(legacy).filter((key) => !Object.hasOwn(current, key));
    if (!added.length) continue;

    const dir = path.dirname(destination);
    const temp = `${destination}.migrate-${process.pid}.tmp`;
    mkdirSync(dir, { recursive: true });
    try {
      writeFileSync(temp, JSON.stringify(merged));
      const verified = readStore(temp);
      if (JSON.stringify(verified) !== JSON.stringify(merged)) throw new Error(`Save migration verification failed: ${destination}`);
      renameSync(temp, destination);
      const written = readStore(destination);
      if (JSON.stringify(written) !== JSON.stringify(merged)) throw new Error(`Save migration read-back failed: ${destination}`);
    } finally {
      if (existsSync(temp)) unlinkSync(temp);
    }
    migrated += added.length;
    log(`migrated legacy save store pack=${entry.name} records=${added.length}`);
  }
  return migrated;
}

module.exports = { migrateLegacySaveStores };
