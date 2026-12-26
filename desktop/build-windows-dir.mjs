import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
const version = pkg.devDependencies?.electron;
if (!version) throw new Error('desktop/package.json must pin an Electron version.');

const cache = join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'electron', 'Cache');
const dist = join(cache, `electron-v${version}-win32-x64`);
const installedDist = join(here, 'node_modules', 'electron', 'dist');
const hasElectron = (dir) => existsSync(join(dir, 'electron.exe'));

function runNode(script, args, env) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: here, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

let electronDist = hasElectron(installedDist) ? installedDist : dist;
if (!hasElectron(electronDist)) {
  const archiveName = `electron-v${version}-win32-x64.zip`;
  const archive = existsSync(cache)
    ? readdirSync(cache, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(cache, entry.name, archiveName))
      .find(existsSync)
    : null;
  if (!archive) {
    throw new Error(`Local Electron cache is missing ${archiveName}; this Windows directory build will not download it.`);
  }

  const staging = `${dist}.extracting`;
  if (existsSync(staging)) throw new Error(`Remove or inspect the incomplete local extraction first: ${staging}`);
  console.log(`Extracting cached Electron ${version}...`);
  mkdirSync(staging);
  const quote = (value) => `'${value.replace(/'/g, "''")}'`;
  const extraction = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command',
    `Expand-Archive -LiteralPath ${quote(archive)} -DestinationPath ${quote(staging)}`,
  ], { stdio: 'inherit' });
  if (extraction.error) throw extraction.error;
  if (extraction.status !== 0) process.exit(extraction.status ?? 1);
  if (!hasElectron(staging)) throw new Error(`Cached archive did not contain electron.exe: ${archive}`);
  renameSync(staging, dist);
  electronDist = dist;
}

const env = { ...process.env, ELECTRON_OVERRIDE_DIST_PATH: electronDist };
console.log('Building the offline game snapshot (large asset sets can take a few minutes)...');
runNode(join(here, 'build-app.mjs'), ['--include-pack-looks'], env);
console.log('Packaging the Windows directory...');
runNode(join(here, 'node_modules', 'electron-builder', 'cli.js'), [
  '--win', 'dir', '--x64', `--config.electronDist=${electronDist}`,
], env);
console.log(`Windows directory ready: ${join(here, 'release', 'win-unpacked')}`);
