import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MVP = fileURLToPath(new URL('..', import.meta.url));
const SRC_BASE = 'C:/temp/三国志武将/待定';
const AI_DIR = path.join(MVP, 'assets/ai');

const jsonF = (p) => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
const writeJson = (p, d) => fs.writeFileSync(p, JSON.stringify(d, null, 2) + '\n', 'utf8');

const ID_MAP = [
  { name: '凌操',    id: 500, srcName: '凌操' },
  { name: '祢衡',    id: 501, srcName: '祢衡' },
  { name: '鲍信',    id: 502, srcName: '鲍信' },
  { name: '张角',    id: 503, srcName: '张角' },
  { name: '管亥',    id: 504, srcName: '管亥' },
  { name: '张曼成',  id: 505, srcName: '张曼城' },
  { name: '韩暹',    id: 506, srcName: '韩暹' },
  { name: '张宝',    id: 507, srcName: '张宝' },
  { name: '张梁',    id: 508, srcName: '张梁' },
  { name: '波才',    id: 509, srcName: '波才' },
  { name: '赵弘',    id: 510, srcName: '赵弘' },
  { name: '眭固',    id: 511, srcName: '眭固' },
  { name: '张燕',    id: 512, srcName: '张燕' },
];

const FACES_MAP = ['calm', 'joy', 'grief', 'angry'];

// ============== FACES ==============
const facesDir = path.join(AI_DIR, 'faces');
const facesIdxPath = path.join(facesDir, 'index.json');
let facesIdx = jsonF(facesIdxPath);

console.log('=== FACES ===');
for (const entry of ID_MAP) {
  const srcDir = path.join(SRC_BASE, 'faces');
  for (let i = 0; i < 4; i++) {
    const srcFile = path.join(srcDir, `${entry.srcName}${i + 1}.webp`);
    if (!fs.existsSync(srcFile)) {
      console.log(`  SKIP faces: ${entry.name} face ${i+1} not found at ${srcFile}`);
      continue;
    }
    const newName = `${entry.id}-${FACES_MAP[i]}.webp`;
    const dstFile = path.join(facesDir, newName);
    fs.copyFileSync(srcFile, dstFile);
    if (!facesIdx.includes(newName)) facesIdx.push(newName);
    console.log(`  faces: ${entry.name}(${entry.srcName}) → ${newName} ✓`);
  }
}
writeJson(facesIdxPath, facesIdx);
console.log('Faces index updated, total:', facesIdx.length);

// ============== PORTRAITS ==============
const portraitsDir = path.join(AI_DIR, 'portraits');
const portraitsIdxPath = path.join(portraitsDir, 'index.json');
let portraitsIdx = jsonF(portraitsIdxPath);

console.log('\n=== PORTRAITS ===');
for (const entry of ID_MAP) {
  const srcDir = path.join(SRC_BASE, 'portraits');
  let srcFile = path.join(srcDir, `${entry.srcName}.webp`);
  if (!fs.existsSync(srcFile)) {
    const mp4 = path.join(srcDir, `${entry.srcName}.MP4`);
    if (fs.existsSync(mp4)) srcFile = mp4;
    else {
      console.log(`  SKIP portraits: ${entry.name} not found`);
      continue;
    }
  }
  const ext = path.extname(srcFile);
  const newName = `${entry.id}${ext}`;
  const dstFile = path.join(portraitsDir, newName);
  fs.copyFileSync(srcFile, dstFile);
  if (!portraitsIdx.includes(newName)) portraitsIdx.push(newName);
  console.log(`  portraits: ${entry.name} → ${newName} ✓`);
}
writeJson(portraitsIdxPath, portraitsIdx);
console.log('Portraits index updated, total:', portraitsIdx.length);

// ============== HALFBODY ==============
console.log('\n=== HALFBODY ===');
const halfSrcDir = path.join(SRC_BASE, 'halfbody');
if (fs.existsSync(halfSrcDir) && fs.readdirSync(halfSrcDir).length > 0) {
  const halfDir = path.join(AI_DIR, 'halfbody');
  const halfIdxPath = path.join(halfDir, 'index.json');
  let halfIdx = jsonF(halfIdxPath);
  for (const entry of ID_MAP) {
    let srcFile = path.join(halfSrcDir, `${entry.srcName}.webp`);
    if (!fs.existsSync(srcFile)) {
      const mp4 = path.join(halfSrcDir, `${entry.srcName}.MP4`);
      if (fs.existsSync(mp4)) srcFile = mp4;
      else {
        console.log(`  SKIP halfbody: ${entry.name} not found`);
        continue;
      }
    }
    const ext = path.extname(srcFile);
    const newName = `${entry.id}${ext}`;
    const dstFile = path.join(halfDir, newName);
    fs.copyFileSync(srcFile, dstFile);
    if (!halfIdx.includes(newName)) halfIdx.push(newName);
    console.log(`  halfbody: ${entry.name} → ${newName} ✓`);
  }
  writeJson(halfIdxPath, halfIdx);
  console.log('Halfbody index updated, total:', halfIdx.length);
} else {
  console.log('  halfbody source dir is empty, skipping');
}

// ============== MISSING ==============
console.log('\n=== 缺失武将（无头像文件）===');
console.log('张楚 (id=295) - faces/portraits/halfbody 源目录均无文件');
console.log('张宁 (id=297) - faces/portraits/halfbody 源目录均无文件');
console.log('\n=== DONE ===');