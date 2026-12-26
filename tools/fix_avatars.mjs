import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MVP = fileURLToPath(new URL('..', import.meta.url));
const SRC_BASE = 'C:/temp/三国志武将/待定';

const jsonF = (p) => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
const writeJson = (p, d) => fs.writeFileSync(p, JSON.stringify(d, null, 2) + '\n', 'utf8');

// CORRECT mapping: art value = file name key!
// art is what the game uses to find portrait/face files
const MAPPINGS = [
  { name: '凌操',    art: 600, srcName: '凌操' },
  { name: '祢衡',    art: 601, srcName: '祢衡' },
  { name: '鲍信',    art: 602, srcName: '鲍信' },
  { name: '张角',    art: 610, srcName: '张角' },
  { name: '管亥',    art: 611, srcName: '管亥' },
  { name: '张曼成',  art: 612, srcName: '张曼城' },
  { name: '韩暹',    art: 613, srcName: '韩暹' },
  { name: '张宝',    art: 614, srcName: '张宝' },
  { name: '张梁',    art: 615, srcName: '张梁' },
  { name: '波才',    art: 616, srcName: '波才' },
  { name: '赵弘',    art: 617, srcName: '赵弘' },
  { name: '眭固',    art: 618, srcName: '眭固' },
  { name: '张燕',    art: 619, srcName: '张燕' },
];

const FACES_EMOJI = ['calm', 'joy', 'grief', 'angry'];
const AI_DIR = path.join(MVP, 'assets', 'ai');

// ============= CLEAN UP WRONG FILES FIRST =============
const WRONG_IDS = [500,501,502,503,504,505,506,507,508,509,510,511,512];
console.log('=== Cleaning up wrong (id-named) files ===');
for (const id of WRONG_IDS) {
  for (const ext of ['webp', 'MP4']) {
    const f = path.join(AI_DIR, 'portraits', `${id}.${ext}`);
    if (fs.existsSync(f)) { fs.unlinkSync(f); console.log(`  DEL portraits: ${id}.${ext}`); }
  }
  for (const emoji of FACES_EMOJI) {
    const f = path.join(AI_DIR, 'faces', `${id}-${emoji}.webp`);
    if (fs.existsSync(f)) { fs.unlinkSync(f); }
  }
}

// ============== FACES (art-emotion.webp) ==============
console.log('\n=== FACES (art-emotion.webp) ===');
const facesDir = path.join(AI_DIR, 'faces');
const facesIdxPath = path.join(facesDir, 'index.json');
let facesIdx = jsonF(facesIdxPath);

// Remove wrong entries from index
facesIdx = facesIdx.filter(f => !f.match(/^(50[0-9]|51[0-2])-/));

for (const m of MAPPINGS) {
  for (let i = 0; i < 4; i++) {
    const src = path.join(SRC_BASE, 'faces', `${m.srcName}${i + 1}.webp`);
    const newName = `${m.art}-${FACES_EMOJI[i]}.webp`;
    if (!fs.existsSync(src)) {
      console.log(`  SKIP: ${m.name} face ${i+1} not found`);
      continue;
    }
    fs.copyFileSync(src, path.join(facesDir, newName));
    if (!facesIdx.includes(newName)) facesIdx.push(newName);
    console.log(`  ${m.name}(${m.srcName}) ${i+1} → ${newName} ✓`);
  }
}
writeJson(facesIdxPath, facesIdx);
console.log('Faces index total:', facesIdx.length);

// ============== PORTRAITS (art.webp) ==============
console.log('\n=== PORTRAITS (art.webp) ===');
const portraitsDir = path.join(AI_DIR, 'portraits');
const portraitsIdxPath = path.join(portraitsDir, 'index.json');
let portraitsIdx = jsonF(portraitsIdxPath);

portraitsIdx = portraitsIdx.filter(f => !f.match(/^50[0-9]\.|^51[0-2]\./));

for (const m of MAPPINGS) {
  let src = path.join(SRC_BASE, 'portraits', `${m.srcName}.webp`);
  if (!fs.existsSync(src)) {
    const mp4 = path.join(SRC_BASE, 'portraits', `${m.srcName}.MP4`);
    if (fs.existsSync(mp4)) src = mp4;
    else { console.log(`  SKIP: ${m.name} portrait not found`); continue; }
  }
  const ext = path.extname(src);
  const newName = `${m.art}${ext}`;
  fs.copyFileSync(src, path.join(portraitsDir, newName));
  if (!portraitsIdx.includes(newName)) portraitsIdx.push(newName);
  console.log(`  ${m.name} → ${newName} ✓`);
}
writeJson(portraitsIdxPath, portraitsIdx);
console.log('Portraits index total:', portraitsIdx.length);

// ============== HALFBODY (art.webp) ==============
console.log('\n=== HALFBODY (art.webp) ===');
const halfSrcDir = path.join(SRC_BASE, 'halfbody');
if (fs.existsSync(halfSrcDir) && fs.readdirSync(halfSrcDir).length > 0) {
  const halfDir = path.join(AI_DIR, 'halfbody');
  const halfIdxPath = path.join(halfDir, 'index.json');
  let halfIdx = jsonF(halfIdxPath);
  halfIdx = halfIdx.filter(f => !f.match(/^50[0-9]\.|^51[0-2]\./));

  for (const m of MAPPINGS) {
    let src = path.join(halfSrcDir, `${m.srcName}.webp`);
    if (!fs.existsSync(src)) {
      const mp4 = path.join(halfSrcDir, `${m.srcName}.MP4`);
      if (fs.existsSync(mp4)) src = mp4;
      else continue;
    }
    const ext = path.extname(src);
    const newName = `${m.art}${ext}`;
    fs.copyFileSync(src, path.join(halfDir, newName));
    if (!halfIdx.includes(newName)) halfIdx.push(newName);
    console.log(`  ${m.name} → ${newName} ✓`);
  }
  writeJson(halfIdxPath, halfIdx);
  console.log('Halfbody index total:', halfIdx.length);
} else {
  console.log('  halfbody source empty, skip');
}

// ============= SYNC TO DESKTOP =============
console.log('\n=== SYNC to desktop/app ===');
const desktopAI = path.join(MVP, 'desktop', 'app', 'assets', 'ai');
const subDirs = ['faces', 'portraits', 'halfbody'];
for (const sub of subDirs) {
  const src = path.join(AI_DIR, sub);
  const dst = path.join(desktopAI, sub);
  if (!fs.existsSync(dst)) continue;
  // Delete wrong files first
  for (const id of WRONG_IDS) {
    for (const ext of ['webp', 'MP4']) {
      const f = path.join(dst, `${id}.${ext}`);
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
    for (const emoji of FACES_EMOJI) {
      const f = path.join(dst, `${id}-${emoji}.webp`);
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }
  // Copy correct files (art-based)
  const artSet = new Set(MAPPINGS.map(m => m.art));
  for (const file of fs.readdirSync(src)) {
    if (file === 'index.json') { fs.copyFileSync(path.join(src, file), path.join(dst, file)); continue; }
    // Copy any file whose name starts with an art value
    const base = file.replace(/\.[^.]+$/, '');
    const artMatch = base.match(/^(\d+)/);
    if (artMatch && artSet.has(parseInt(artMatch[1], 10))) {
      fs.copyFileSync(path.join(src, file), path.join(dst, file));
    }
  }
  console.log(`  SYNC: ${sub}`);
}

console.log('\n=== DONE ===');