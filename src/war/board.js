// The war map's board (split out of src/warview.js, docs/战场3D拆分实施计划_2026-11-13.md): the scene and its lights, the month's
// light, sky and weather, the cell ↔ world conversions and heights, the terrain and its painted plates, the set dressing and woods,
// the water and the village signs. With ctx.flat it builds none of the 3D scene, only placeholders (still) for what the rest reads.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from '../pixel.js';
import { backdrop, lightShafts } from '../fx.js';
import { buildTerrain, dressBoard, calmTextures, deepWaterTex, vnoise } from '../diorama.js';
import { MAT } from '../structures.js';
import { seasonalize } from '../seasons.js';
import { warGround, bakePlate, paintTerrain, paintedWater, plantWoods } from '../warplate.js';
import { seasonEnv } from '../seasonenv.js';
import { seeThrough } from '../seethrough.js';
import { W, H, FOREST, SAND, PLAIN, RIVER, MOUNT, CASTLE } from '../core/field.js';
import { factionColor } from '../core/game.js';
import { WATER_Y, PITCH, KIND, PLATE_M, PLATE_PX, DIRS, woodsOf, keySun, phase, WAR_RAIN } from './shared.js';

// The siege wall's two AI-made photos, preloaded once and cached. wall-brick.webp = the wall's brick face,
// wall-top.webp = the walkway's paving slab. seasonalize() later CLONES every material (seasons.js
// seasonalRoof), so the photos must be on the material before the clone — hence the async patch walks
// siegeWall and rewrites the maps on whichever instance a mesh actually ended up using (marked below).
let wallSideTex = null, wallTopTex = null;
let wallTexP = null;
function wallTextures() {
  if (wallTexP) return wallTexP;
  wallTexP = new Promise((resolve) => {
    const loader = new THREE.TextureLoader();
    let left = 2;
    const done = () => { if (--left === 0) resolve(); };
    loader.load('assets/ai/wall/wall-brick.webp', (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      // The brick photo holds ~10 rows; on a 0.65-high wall they'd compress into flat bands, so crop the
      // height to ~3.5 rows (square-ish stones).
      t.repeat.set(2, 0.35); wallSideTex = t; done();
    }, undefined, done);
    loader.load('assets/ai/wall/wall-top.webp', (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      t.repeat.set(3, 1.2); wallTopTex = t; done();
    }, undefined, done);
  });
  return wallTexP;
}
// E/W runs are thin-in-X, long-in-Z boxes; their long side UVs already match N/S runs (u along the wall), so
// only their top face needs a 90°-rotated clone to keep the paving grain parallel to the wall.
function ewTex(tex) {
  const c = tex.clone();
  c.center.set(0.5, 0.5); c.rotation = Math.PI / 2; c.needsUpdate = true;
  return c;
}

export function makeBoard(wv) {
  const { ctx, field, T0 } = wv; let tp = T0;
  const { audio, ui, sprites } = ctx;
  const map = field.map, human = field.human;
  const scene = new THREE.Scene();
  // Haze in the month's colour (seasonenv.js): the board is clear, the surrounding country fades out over its outer half.
  scene.fog = new THREE.Fog('#c9d4dc', 48, 100); // further out than the old dusk haze: a pale month fog washes out sooner
  const camera = new THREE.PerspectiveCamera(28, 1, 0.5, 200);
  // A key light low enough for long shadows over a cooler sky fill, so the light models the blocks and
  // sprites; colour and strength come from the month (seasonenv.js), the angle stays the war map's.
  const sun = new THREE.DirectionalLight('#ffc884', 3.4);
  sun.position.set(-20, 13, 9); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 16, bottom: -16, near: 1, far: 70 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  const back = new THREE.DirectionalLight('#8fb0e0', 0.45); back.position.set(14, 9, -16);
  const hemi = new THREE.HemisphereLight('#90a8c8', '#3a2c1e', 0.5);
  scene.add(sun, back, hemi);
  // The month and the battlefield's latitude (seasonenv.js): light, sky, fog and weather now; the ground,
  // trees and set pieces are recoloured once the board is built (seasonalize below).
  // A calm board (A2): quieter ground and woods, no blossom on the trees (petals still drift in spring).
  // The war map is read cell by cell for minutes on end, so its rain is light (jason at depot heights@小红书, 2026-11-13: the storm
  // months' streaks stood over the whole board): WAR_RAIN draws fewer, shorter, fainter streaks and a soft flash. The wet ground,
  // the grey light and the month's rain level (where.weather, which the range fill reads) still say it is raining.
  const env = seasonEnv(scene, { sun, back, hemi, sunK: 0.95, hemiK: 1.15, snowH: 0.9, patch: 0.3, calm: 1, bloom: 0, ring: [90, 4], weather: WAR_RAIN });
  const where = env.set({ month: field.g.month, city: field.war.city });
  // The key light: a warm, pale low sun on a clear day, the month's own grey light in a rainy, stormy or snowing one (keySun).
  { const k = keySun(field.g.month); sun.color.copy(k.color); sun.intensity = k.intensity; }
  // The painted materials (src/warplate.js), loaded by app.js before the battle; without them (a test that
  // builds the view directly) the board falls back to the tile textures and the 3D woods.
  const G = warGround(field.g.month, field.war.city);
  // The flat painted map (ctx.flat, src/warmap2d.js) shows none of the 3D scene: it draws the board from its own picture and the
  // generals from their views here (flatState). So its war builds only what that reads and what the rules' play moves: the
  // generals, the range and route cells, the camera (PERF-03, 2026-11-07); not the ground plates, the terrain mesh, the dressing,
  // woods, water, sky, shafts and see-through, which were most of the 3D build (about 500 ms of a cold flat entry).
  const flat = !!(G && ctx.flat);

  const wx = (x) => x - W / 2 + 0.5, wz = (y) => y - H / 2 + 0.5;
  const terr = (x, y) => map[y][x];
  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  // The board stands in tiers (war-3d Task 8): plain, sand, wood and village ground 0.3, the river bed 0.05 below it, a hill a
  // flat mesa one step (0.75) above the plain at its rim and a second step above that where all four neighbours are hill too, the
  // castle on a plinth. The rules never read these heights.
  const TIER = 0.75, PLAIN_Y = 0.3, CASTLE_Y = 0.8;
  const hillCell = (x, y) => terr(Math.max(0, Math.min(W - 1, x)), Math.max(0, Math.min(H - 1, y))) === MOUNT; // the range runs on past the board's edge
  const mountH = (x, y) => PLAIN_Y + TIER * (DIRS.every(([dx, dy]) => hillCell(x + dx, y + dy)) ? 2 : 1);
  const topY = (x, y) => [PLAIN_Y, PLAIN_Y, PLAIN_Y, WATER_Y, mountH(x, y), CASTLE_Y][terr(x, y)];

  // --- Diorama: merged bevelled terrain, then set dressing (src/diorama.js) ---
  const TOP = ['forest', 'sand', 'grass', 'bed', 'hill', 'stone'], SIDE = ['earth', 'dirt', 'earth', 'earth', G ? 'tier' : 'rock', 'wall'];
  // A hill's top: heights at the cell's centre, edge midpoints and corners are the means of the hill cells that
  // meet there, but a point that touches any other ground sits at the hill's foot (FOOT, just above the plain),
  // so a range slopes down to the plain instead of standing on a cliff. Joined smoothly within each quarter,
  // with a little noise so a range does not read as a pyramid; shared points give shared heights.
  const FOOT = 0.33;
  const hv = (x, y) => (inside(x, y) && terr(x, y) === MOUNT ? mountH(x, y) : inside(x, y) ? FOOT : null);
  const mean = (...v) => { const k = v.filter((a) => a != null); return k.includes(FOOT) ? FOOT : k.reduce((a, b) => a + b, 0) / k.length; };
  function hillAt(x, y) {
    const c = mountH(x, y), e = (dx, dy) => mean(c, hv(x + dx, y + dy)), k = (dx, dy) => mean(c, hv(x + dx, y), hv(x, y + dy), hv(x + dx, y + dy));
    const P = [[k(-1, -1), e(0, -1), k(1, -1)], [e(-1, 0), c, e(1, 0)], [k(-1, 1), e(0, 1), k(1, 1)]];
    return (fx, fz) => {
      const i = fx < 0.5 ? 0 : 1, j = fz < 0.5 ? 0 : 1, u = fx * 2 - i, v = fz * 2 - j;
      const s = (t) => t * t * (3 - 2 * t), su = s(u), sv = s(v);
      const h = (P[j][i] * (1 - su) + P[j][i + 1] * su) * (1 - sv) + (P[j + 1][i] * (1 - su) + P[j + 1][i + 1] * su) * sv;
      return h + (vnoise((x + fx) * 2.1, (y + fz) * 2.1, 5) - 0.5) * 0.16 * Math.min(1, (h - FOOT) * 3);
    };
  }
  const boardCell = (x, y) => {
    const t = terr(x, y), h = t === RIVER ? 0.05 : topY(x, y);
    // Hills are rock and moss: snow comes from the month and the battlefield's latitude (seasons.js), so a
    // tropical 交州 range stays bare while the 幽州 hills whiten from 十月.
    // Painted, a hill is a rock mesa (A2): flat tops stepping up toward the middle of a range, cliff faces
    // between, the corners rounded (buildTerrain roundCliffs); the castle stays square.
    if (G) return { h, top: 'plate', side: SIDE[t], kind: KIND[t], square: t === CASTLE };
    return { h, top: TOP[t], side: SIDE[t], ...(t === MOUNT ? { hAt: hillAt(x, y) } : {}) };
  };
  // Landscape around the board (APRON cells deep): not playable, the same ground level at the edge so the
  // map reads as a window onto a wider country. Edge terrain carries on outward (woods stay woods, rivers run
  // straight on past the edge), then rolling terraces rise into hills and peaks toward the rim; the light
  // dims with distance so the board stays the subject, and the haze swallows the far edge.
  const APRON = 14, seed = field.war.city * 13 + 7;
  const apron = (x, y) => {
    const cx = Math.max(0, Math.min(W - 1, x)), cy = Math.max(0, Math.min(H - 1, y)), d = Math.max(cx - x, x - cx, cy - y, y - cy);
    const t0 = terr(cx, cy), straight = cx === x || cy === y, n = vnoise(x * 0.18, y * 0.18, seed), m = vnoise(x * 0.07, y * 0.07, seed + 1);
    // A clear step down in light at the board's edge, then a slow fade outward: the board is the lit stage (A2).
    const shade = Math.max(0.15, 0.27 - (d - 1) * 0.03);
    // A river carries on only where it meets the edge head-on (it flows in from beyond), not where it runs along it.
    const ox = cx !== x ? 0 : 1, oy = cy !== y ? 0 : 1, inward = [cx - (x < cx ? -1 : x > cx ? 1 : 0), cy - (y < cy ? -1 : y > cy ? 1 : 0)];
    const along = (k) => { const ax = cx + ox * k, ay = cy + oy * k; return inside(ax, ay) && terr(ax, ay) === RIVER; };
    const far = G ? (Math.max(cx - x, x - cx, cy - y, y - cy) <= PLATE_M ? 'plate' : 'far') : null;
    if (t0 === RIVER && straight && inside(...inward) && terr(...inward) === RIVER && !(along(1) && along(-1)))
      return { h: 0.05, top: far ?? 'bed', side: 'earth', shade, river: true, kind: 'river' };
    const rise = Math.max(0, d - 4) * (0.1 + m * 0.2), hill = Math.floor(rise * (0.6 + n * 0.8) / 0.22) * 0.22;
    // A range at the edge runs on outward (painted: level for two cells, so no cliff stands along the board's edge).
    const h = (t0 === MOUNT && d < 3 ? topY(cx, cy) * (G && d <= 2 ? 1 : 1 - d * 0.15) : 0.3) + hill;
    const kind = h > 1.2 || (t0 === MOUNT && d < 3) ? 'rock' : (t0 === FOREST && d < 3) || n > 0.62 ? 'forest' : t0 === SAND && d < 2 ? 'sand' : 'grass';
    const paint = kind === 'rock' ? 'hill' : kind === 'grass' && d > 2 && vnoise(x * 0.35, y * 0.35, seed + 2) > 0.5 ? 'fields' : kind;
    return { h, top: far ?? kind, side: kind === 'rock' ? (G ? 'tier' : 'rock') : kind === 'sand' ? 'dirt' : 'earth', shade, d, kind, ...(G ? { paint } : {}) };
  };
  // Lay the whole grid out once: buildTerrain asks for each cell and its neighbours many times over.
  tp = phase('war:env', tp);
  const GW = W + APRON * 2, GH = H + APRON * 2, grid = [], ringCells = [];
  for (let Y = 0; Y < GH; Y++) for (let X = 0; X < GW; X++) {
    const x = X - APRON, y = Y - APRON;
    if (inside(x, y)) grid.push(boardCell(x, y));
    else { const c = apron(x, y); grid.push(c); ringCells.push({ x, y, ...c }); }
  }
  // The plates' footprints in world space: the board and PLATE_M cells round it, and the whole country.
  const PB = { x0: -PLATE_M, y0: -PLATE_M, w: W + PLATE_M * 2, h: H + PLATE_M * 2 }, PA = { x0: -APRON, y0: -APRON, w: GW, h: GH };
  const uvIn = (P) => (px, pz) => [(px - (P.x0 - W / 2)) / P.w, 1 - (pz - (P.y0 - H / 2)) / P.h];
  const uvB = uvIn(PB), uvA = uvIn(PA);
  // Painted, the tops are 'plate' / 'far' and the mesa faces 'tier', which the calm set has no tile for: paintTerrain below swaps
  // those materials for the plates, so they start with no map (null, not undefined: three.js warns on an undefined parameter).
  const calm = calmTextures(), TX = G ? { ...calm, top: { ...calm.top, plate: null, far: null }, side: { ...calm.side, tier: null } } : calm;
  const tiles = flat ? new THREE.Group() : buildTerrain({ W: GW, H: GH, wx: (x) => wx(x - APRON), wz: (y) => wz(y - APRON), cell: (X, Y) => grid[Y * GW + X], textures: TX, roundBanks: true,
    ...(G ? { roundCliffs: true, wobble: 0.16, uvOf: (px, pz, c) => (c.top === 'plate' ? uvB : uvA)(px, pz) } : {}) });
  tp = phase('war:terrain', tp);
  if (G && !flat) {
    const at = (x, y) => (x < -APRON || y < -APRON || x >= W + APRON || y >= H + APRON ? null : grid[(y + APRON) * GW + x + APRON]);
    const kindAt = (x, y) => { const c = at(x, y); return c ? c.paint ?? c.kind : null; };
    // Worn ground: round the castle and the villages, where the armies and the townsfolk walk.
    const towns = [...(field.map.flatMap((row, y) => row.flatMap((t, x) => (t === CASTLE ? [[x, y, 1]] : [])))), ...field.villages.map((v) => [v.x, v.y, 0.6])];
    const near = (x, y) => Math.max(0, ...towns.map(([tx, ty, k]) => k * Math.max(0, 1 - Math.hypot(x - tx, y - ty) / 2.6)));
    const playable = (x, y) => inside(x, y) && terr(x, y) !== RIVER;
    const seed = field.war.city * 7 + 3;
    // all the plates read besides the materials (bakePlate keeps the picture for the next battle here)
    const plateKey = `${field.war.city}|${JSON.stringify(field.map)}|${JSON.stringify(field.villages.map((v) => [v.x, v.y]))}`;
    paintTerrain(tiles, G, {
      plate: bakePlate(G, { ...PB, px: PLATE_PX, kind: kindAt, near, grid: playable, seed, key: plateKey }),
      far: bakePlate(G, { ...PA, px: 16, kind: kindAt, near, seed, key: plateKey }),
    });
  }
  scene.add(tiles);
  tp = phase('war:bakePlate', tp);
  const r = rng(field.war.city * 97 + 13), billboards = [];
  const spot = (x, y) => ({ x: wx(x), z: wz(y), h: topY(x, y) });
  const S = { plains: [], forests: [], sands: [], mountains: [], banks: [], castle: null, outskirts: [], villages: [] };
  const vset = new Set(field.villages.map((v) => `${v.x},${v.y}`));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = terr(x, y); if (t === RIVER) continue;
    if (vset.has(`${x},${y}`)) continue; // houses and their clutter fill village cells
    ({ [PLAIN]: S.plains, [FOREST]: S.forests, 1: S.sands, [MOUNT]: S.mountains }[t])?.push(spot(x, y));
    for (const [dx, dy] of DIRS) if (inside(x + dx, y + dy) && terr(x + dx, y + dy) === RIVER && t !== CASTLE && t !== MOUNT) S.banks.push({ ...spot(x, y), dx, dy });
    if (t === CASTLE) S.castle = spot(x, y);
    // Open ground around the castle gets the odd farmhouse (the town outside the walls).
    else if ((t === PLAIN || t === 1) && [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => inside(x + dx, y + dy) && terr(x + dx, y + dy) === CASTLE))) S.outskirts.push(spot(x, y));
  }
  for (const v of field.villages) S.villages.push({ ...spot(v.x, v.y), kind: v.kind });
  // The surrounding country gets a light pass: trees in its woods, rocks on its hills, grass only near the board.
  S.wildForests = []; S.wildRocks = [];
  for (const c of ringCells) {
    const sp = { x: wx(c.x), z: wz(c.y), h: c.h };
    if (c.kind === 'forest') S.wildForests.push({ ...sp, shade: c.shade });
    else if (c.kind === 'rock') { if (c.d < 10) S.wildRocks.push(sp); }
    else if (c.kind === 'grass' && c.d < 3) S.plains.push(sp);
  }
  // The gate faces the side the defenders deploy on (the nearer axis toward their middle).
  if (S.castle) {
    const def = field.units.filter((u) => u.side === 'def' && !(wx(u.x) === S.castle.x && wz(u.y) === S.castle.z));
    if (def.length) {
      const dx = def.reduce((a, u) => a + wx(u.x), 0) / def.length - S.castle.x, dz = def.reduce((a, u) => a + wz(u.y), 0) / def.length - S.castle.z;
      S.castle.facing = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? Math.PI / 2 : -Math.PI / 2) : dz > 0 ? 0 : Math.PI;
    }
  }
  S.castleColor = factionColor(field.faction('def')) ?? '#5a5a66'; // roofs glazed in the holder's colour, as on the strategy map
  const before = new Set(scene.children);
  const dressing = flat ? { billboards: [], lights: [], labels: [], update() {} } : dressBoard(scene, S, field.war.city * 31 + 5, { calm: true, painted: !!G });
  const woods = G && !flat && plantWoods(scene, G, woodsOf(S, rng(field.war.city * 53 + 1)), PITCH, field.war.city);
  const mergeInto = (target, sources, exclude) => {
    const inv = target.matrixWorld.clone().invert();
    const buckets = new Map(), m4 = new THREE.Matrix4();
    for (const root of sources) root.traverse((m) => {
      if (!m.isMesh || m.isInstancedMesh || exclude.has(m) || Array.isArray(m.material) || !m.material) return;
      const hasCol = !!m.geometry.attributes.color;
      const key = `${m.material.uuid}|${m.castShadow ? 1 : 0}|${m.receiveShadow ? 1 : 0}|${hasCol ? 1 : 0}`;
      if (!buckets.has(key)) buckets.set(key, { mat: m.material, cast: m.castShadow, recv: m.receiveShadow, hasCol, list: [] });
      buckets.get(key).list.push(m);
    });
    for (const bucket of buckets.values()) {
      if (bucket.list.length < 2) continue;
      const geos = [];
      for (const m of bucket.list) {
        const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        m4.multiplyMatrices(inv, m.matrixWorld);
        geo.applyMatrix4(m4);
        const pos = geo.attributes.position;
        if (m4.determinant() < 0 && pos) {
          const swap = (attr, i1, i2) => {
            if (!attr) return;
            for (let c = 0; c < attr.itemSize; c++) {
              const a = i1 * attr.itemSize + c, b = i2 * attr.itemSize + c, tmp = attr.array[a];
              attr.array[a] = attr.array[b]; attr.array[b] = tmp;
            }
          };
          for (let i = 0; i + 2 < pos.count; i += 3) {
            swap(pos, i + 1, i + 2);
            swap(geo.attributes.normal, i + 1, i + 2);
            swap(geo.attributes.uv, i + 1, i + 2);
            swap(geo.attributes.color, i + 1, i + 2);
          }
          geo.computeVertexNormals();
        }
        if (!geo.attributes.normal) geo.computeVertexNormals();
        if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
        for (const name of Object.keys(geo.attributes)) {
          if (name !== 'position' && name !== 'normal' && name !== 'uv' && !(bucket.hasCol && name === 'color')) geo.deleteAttribute(name);
        }
        geos.push(geo);
        const parent = m.parent;
        if (parent) {
          if (m.name) {
            const marker = new THREE.Object3D();
            marker.name = m.name; marker.position.copy(m.position); marker.rotation.copy(m.rotation); marker.scale.copy(m.scale); parent.add(marker);
          }
          parent.remove(m);
        }
      }
      const merged = mergeGeometries(geos, false);
      for (const geo of geos) geo.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, bucket.mat);
      mesh.castShadow = bucket.cast; mesh.receiveShadow = bucket.recv;
      target.add(mesh);
    }
  };
  if (!flat) {
    scene.updateMatrixWorld(true);
    const exclude = new Set(dressing.flags || []);
    const initial = scene.children.filter((o) => !before.has(o) && o !== woods);
    const castle = initial.find((o) => o.userData.landmark === 'castle');
    const villages = initial.filter((o) => o.userData.landmark === 'village');
    const cottages = initial.filter((o) => !o.userData.landmark && o.isGroup);
    if (castle) mergeInto(castle, [castle], exclude);
    if (villages.length > 0) mergeInto(villages[0], villages, exclude);
    if (cottages.length > 1) {
      const cottageBatch = new THREE.Group();
      scene.add(cottageBatch);
      cottageBatch.updateMatrixWorld(true);
      mergeInto(cottageBatch, cottages, exclude);
      for (const cottage of cottages) {
        let hasMesh = false;
        cottage.traverse((object) => { if (object.isMesh || object.isSprite) hasMesh = true; });
        if (!hasMesh) scene.remove(cottage);
      }
    }
  }
  // --- The siege wall, built after the reference picture: four continuous wall runs, narrow body, layered corner towers.
  // Every face (walkway top, wall sides, merlons, tower keeps) uses a CLONE of MAT.stone carrying the AI brick/slab
  // photos. seasonalize() patches snow on up-facing pixels only, so the wall reads as brick with snow on its tops.
  const WALL_W = 0.7, WALL_H = 0.65;
  const MERLON_W = 0.3, MERLON_H = 0.26, MERLON_D = 0.2;
  const TOWER_BASE_W = 1.05, TOWER_PLATFORM_H = 0.08, TOWER_PLATFORM_W = 1.13;
  const TOWER_KEEP_H = 0.38, TOWER_KEEP_W = 0.62;
  const TOWER_H = WALL_H + TOWER_PLATFORM_H + TOWER_KEEP_H;
  const walkY = (x, y) => {
    if (!field.isWallCell?.(x, y)) return topY(x, y);
    return PLAIN_Y + WALL_H;
  };
  let siegeWall = null;
  if (!flat && field.wallSiege?.hp > 0 && field.wallCells?.length) {
    siegeWall = new THREE.Group(); siegeWall.userData.landmark = 'siege-wall'; scene.add(siegeWall);
    const { x: cx, y: cy } = field.siegeCenter;
    const base = PLAIN_Y;
    // Brick sides + stone-slab top from the AI-made photos (cached at module level). No season mark:
    // seasonalize() patches seasonalRoof onto these, so snow settles only on up-facing pixels — walkway
    // tops and merlons get snow, the wall sides stay brick, like the reference picture.
    // BoxGeometry maps every long side's u-axis to the wall's horizontal length and v to vertical, for both
    // orientations — so the brick side texture needs NO rotation on E/W runs; only the top face needs it.
    const wallMat = MAT.stone.clone();
    wallMat.userData.wallSide = true;
    if (wallSideTex) wallMat.map = wallSideTex;
    const topMat = MAT.stone.clone();
    topMat.userData.wallTop = true;
    if (wallTopTex) topMat.map = wallTopTex;
    // The top (+y) face maps u→world-x, v→world-z on BOTH box orientations; on E/W runs the wall runs along
    // world-z, so the slab's long axis must be rotated 90° to run along the wall.
    const topMatEW = MAT.stone.clone();
    topMatEW.userData.wallTopEW = true;
    if (wallTopTex) topMatEW.map = ewTex(wallTopTex);
    // If the photos were not cached yet, patch them in once loaded — on whatever material instance the
    // meshes actually ended up using after seasonalize() cloned them (the userData markers survive clone).
    if (!wallSideTex || !wallTopTex) {
      wallTextures().then(() => {
        siegeWall.traverse((o) => {
          if (!o.isMesh) return;
          for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
            if (m.userData.wallSide && wallSideTex) { m.map = wallSideTex; m.needsUpdate = true; }
            else if (m.userData.wallTop && wallTopTex) { m.map = wallTopTex; m.needsUpdate = true; }
            else if (m.userData.wallTopEW && wallTopTex) { m.map = ewTex(wallTopTex); m.needsUpdate = true; }
            else if (m.userData.towerWall && wallSideTex) { m.map = wallSideTex.clone(); m.map.repeat.set(0.7, 0.35); m.needsUpdate = true; }
            else if (m.userData.towerTop && wallTopTex) { m.map = wallTopTex.clone(); m.map.repeat.set(2.5, 2.5); m.needsUpdate = true; }
          }
        });
      });
    }
    // BoxGeometry material order: [+x, -x, +y, -y, +z, -z] — brick sides, slab top.
    const wallMats = [wallMat, wallMat, topMat, wallMat, wallMat, wallMat];
    const wallMatsEW = [wallMat, wallMat, topMatEW, wallMat, wallMat, wallMat];
    // Corner towers are 1.05-square vs the wall's 3×0.7; sharing the same repeat squashes their bricks
    // into thin vertical strips. Scale the repeat by size so tower bricks match the wall's brick size.
    const towerWallMat = MAT.stone.clone();
    towerWallMat.userData.towerWall = true;
    const towerTopMat = MAT.stone.clone();
    towerTopMat.userData.towerTop = true;
    const applyTowerTex = () => {
      if (wallSideTex) { towerWallMat.map = wallSideTex.clone(); towerWallMat.map.repeat.set(0.7, 0.35); towerWallMat.needsUpdate = true; }
      if (wallTopTex) { towerTopMat.map = wallTopTex.clone(); towerTopMat.map.repeat.set(2.5, 2.5); towerTopMat.needsUpdate = true; }
    };
    applyTowerTex();
    const towerMats = [towerWallMat, towerWallMat, towerTopMat, towerWallMat, towerWallMat, towerWallMat];
    const addMesh = (geometry, mats, x, y, z) => {
      const m = new THREE.Mesh(geometry, mats);
      m.position.set(wx(x), y, wz(z)); m.castShadow = m.receiveShadow = true; m.userData.landmark = 'siege-wall';
      m.userData.wallSiege = true; // seasonalize() routes these through seasonalWall (mix snow, not paint)
      siegeWall.add(m);
      return m;
    };
    // Four continuous wall runs, each 3 cells long.
    const wallNS = new THREE.BoxGeometry(3, WALL_H, WALL_W);
    const wallEW = new THREE.BoxGeometry(WALL_W, WALL_H, 3);
    addMesh(wallNS, wallMats, cx, base + WALL_H / 2, cy - 2);  // north
    addMesh(wallNS, wallMats, cx, base + WALL_H / 2, cy + 2);  // south
    addMesh(wallEW, wallMatsEW, cx - 2, base + WALL_H / 2, cy);  // west
    addMesh(wallEW, wallMatsEW, cx + 2, base + WALL_H / 2, cy);  // east
    // Merlons along inner and outer edge — brick texture, no paint-white.
    const merlonNS = new THREE.BoxGeometry(MERLON_W, MERLON_H, MERLON_D);
    const merlonEW = new THREE.BoxGeometry(MERLON_D, MERLON_H, MERLON_W);
    const merlonTop = base + WALL_H + MERLON_H / 2 - 0.01, e = WALL_W / 2 - MERLON_D / 2;
    for (const px of [-1.35, -0.9, -0.45, 0, 0.45, 0.9, 1.35]) {
      addMesh(merlonNS, wallMat, cx + px, merlonTop, cy - 2 - e);
      addMesh(merlonNS, wallMat, cx + px, merlonTop, cy - 2 + e);
      addMesh(merlonNS, wallMat, cx + px, merlonTop, cy + 2 - e);
      addMesh(merlonNS, wallMat, cx + px, merlonTop, cy + 2 + e);
    }
    for (const pz of [-1.35, -0.9, -0.45, 0, 0.45, 0.9, 1.35]) {
      addMesh(merlonEW, wallMat, cx - 2 - e, merlonTop, cy + pz);
      addMesh(merlonEW, wallMat, cx - 2 + e, merlonTop, cy + pz);
      addMesh(merlonEW, wallMat, cx + 2 - e, merlonTop, cy + pz);
      addMesh(merlonEW, wallMat, cx + 2 + e, merlonTop, cy + pz);
    }
    // Four corner towers: keep rises FROM the wall top (base + WALL_H = 0.65), not from ground.
    // Merlon top = 0.91. Arrow slits sit ABOVE merlon top, in the upper half of the keep.
    // Corner plinths: the 4 wall runs leave a 1-cell gap at each corner (they don't meet), so each corner
    // needs a solid 1×1 plinth from ground to wall-top, which the tapered keep then sits on.
    const plinthGeo = new THREE.BoxGeometry(1, WALL_H, 1);
    const WALL_TOP = base + WALL_H;
    const TOWER_H = 0.75;
    const BOT_R = 0.62, TOP_R = 0.46; // 4-segment cylinder, rotateY(45°) = square cross-section
    const keepGeo = new THREE.CylinderGeometry(TOP_R, BOT_R, TOWER_H, 4, 1, true);
    keepGeo.rotateY(Math.PI / 4);
    const keepCY = WALL_TOP + TOWER_H / 2;
    const halfBot = (BOT_R * Math.SQRT2) / 2;
    const halfTop = (TOP_R * Math.SQRT2) / 2;
    const halfAt = (t) => halfBot + (halfTop - halfBot) * t; // t:0=wall top → 1=keep top
    // Arrow slits: 品字形 above merlon top (0.91). tU/tD measured from wall-top upward.
    const slitMat = new THREE.MeshStandardMaterial({ color: '#1f1710', roughness: 0.95, metalness: 0 });
    slitMat.userData.season = true;
    const slitNS = new THREE.BoxGeometry(0.045, 0.15, 0.015);
    const slitEW = new THREE.BoxGeometry(0.015, 0.15, 0.045);
    const tU = 0.72, tD = 0.52; // upper slit at 72%, lower pair at 52% of keep height
    const yU = WALL_TOP + TOWER_H * tU, yD = WALL_TOP + TOWER_H * tD;
    const hU = halfAt(tU), hD = halfAt(tD), slitOff = 0.1;
    // Horizontal belt lines (砖缝/三层隔断): two thin rings along the taper.
    const beltH = 0.035, beltT = 0.045;
    // Crenellated rim platform on top.
    const rimW = 0.07, rimH = 0.1;
    const topSide = halfTop * 2;
    const rimNS = new THREE.BoxGeometry(topSide + rimW * 2, rimH, rimW);
    const rimEW = new THREE.BoxGeometry(rimW, rimH, topSide + rimW * 2);
    const rimY = WALL_TOP + TOWER_H + rimH / 2 - 0.02;
    const halfRim = (topSide + rimW * 2) / 2;
    // Flat stone-slab platform on top of the keep (square UV, shows brick joints) — covers the open keep top.
    const platformGeo = new THREE.BoxGeometry(topSide, 0.04, topSide);
    const platformMats = [towerWallMat, towerWallMat, towerTopMat, towerWallMat, towerWallMat, towerWallMat];
    const platformY = WALL_TOP + TOWER_H - 0.02;
    const corners = [[cx - 2, cy - 2], [cx + 2, cy - 2], [cx - 2, cy + 2], [cx + 2, cy + 2]];
    for (const [tx, ty] of corners) {
      addMesh(plinthGeo, wallMats, tx, base + WALL_H / 2, ty);
      addMesh(keepGeo, towerMats, tx, keepCY, ty);
      addMesh(platformGeo, platformMats, tx, platformY, ty);
      // Two horizontal belt lines at 30% and 62% of keep height
      for (const t of [0.3, 0.62]) {
        const by = WALL_TOP + TOWER_H * t;
        const hw = halfAt(t) + beltT / 2 + 0.005;
        const sideLen = halfAt(t) * 2 + beltT;
        addMesh(new THREE.BoxGeometry(sideLen, beltH, beltT), towerWallMat, tx, by, ty - hw);
        addMesh(new THREE.BoxGeometry(sideLen, beltH, beltT), towerWallMat, tx, by, ty + hw);
        addMesh(new THREE.BoxGeometry(beltT, beltH, sideLen), towerWallMat, tx - hw, by, ty);
        addMesh(new THREE.BoxGeometry(beltT, beltH, sideLen), towerWallMat, tx + hw, by, ty);
      }
      // 品字形 slits on N/S faces
      addMesh(slitNS, slitMat, tx, yU, ty - hU - 0.005);
      addMesh(slitNS, slitMat, tx - slitOff, yD, ty - hD - 0.005);
      addMesh(slitNS, slitMat, tx + slitOff, yD, ty - hD - 0.005);
      addMesh(slitNS, slitMat, tx, yU, ty + hU + 0.005);
      addMesh(slitNS, slitMat, tx - slitOff, yD, ty + hD + 0.005);
      addMesh(slitNS, slitMat, tx + slitOff, yD, ty + hD + 0.005);
      // 品字形 slits on E/W faces
      addMesh(slitEW, slitMat, tx - hU - 0.005, yU, ty);
      addMesh(slitEW, slitMat, tx - hD - 0.005, yD, ty - slitOff);
      addMesh(slitEW, slitMat, tx - hD - 0.005, yD, ty + slitOff);
      addMesh(slitEW, slitMat, tx + hU + 0.005, yU, ty);
      addMesh(slitEW, slitMat, tx + hD + 0.005, yD, ty - slitOff);
      addMesh(slitEW, slitMat, tx + hD + 0.005, yD, ty + slitOff);
      // Crenellated rim platform
      addMesh(rimNS, towerWallMat, tx, rimY, ty - halfRim + rimW / 2);
      addMesh(rimNS, towerWallMat, tx, rimY, ty + halfRim - rimW / 2);
      addMesh(rimEW, towerWallMat, tx - halfRim + rimW / 2, rimY, ty);
      addMesh(rimEW, towerWallMat, tx + halfRim - rimW / 2, rimY, ty);
    }
  }
  // Everything the dressing stood up (castle, villages, cottages, trees, rocks, grass) thins out in front of a general (src/seethrough.js):
  // cleared over him with a soft blended rim; the castle and the village houses only thin to 0.45 of their picture, so a keep still reads as a keep.
  const dressed = scene.children.filter((o) => !before.has(o)), LANDMARK_KEEP = 0.45, DRESS_KEEP = 0;
  const cutout = flat ? Object.assign(() => {}, { rects: () => [] }) : seeThrough(dressed, { keep: (o) => (o.userData.landmark ? LANDMARK_KEEP : DRESS_KEEP) });
  for (const b of dressing.billboards) billboards.push(b);
  tp = phase('war:dressing', tp);
  const still = { update() {} };
  const sky = flat ? still : backdrop(scene, { radius: 34, y: -2.6, tint: '#d8dce0', ridges: ['#6a7a8c', '#8292a4', '#a2b0be'] }), shafts = flat ? still : lightShafts(scene, 7, [W, H]);
  if (!flat) env.backdrop(sky);
  const waterTex = flat ? new THREE.Texture() : G ? paintedWater(G, GW, GH) : deepWaterTex().clone();
  if (!flat) {
    waterTex.needsUpdate = true;
    if (!G) waterTex.repeat.set(W / 2 + APRON, H / 2 + APRON);
    // Matte water: one flat plane under a low sun, so anything glossier mirrors the sun as a blown-out white patch on whatever river lies opposite the eye.
    const water = new THREE.Mesh(new THREE.PlaneGeometry(W + APRON * 2, H + APRON * 2), new THREE.MeshStandardMaterial({ map: waterTex, transparent: true, opacity: 0.92, roughness: 0.85, metalness: 0.05, emissive: '#0a3452', emissiveIntensity: 0.32 }));
    water.rotation.x = -Math.PI / 2; water.position.y = WATER_Y; water.receiveShadow = true; water.userData.water = true; scene.add(water);
  }
  // Trees and rocks beyond the board dim with the apron ground (seasons.js s_stage).
  const [ax, bx, az, bz] = [wx(-0.5), wx(W - 0.5), wz(-0.5), wz(H - 0.5)];
  where.stage = [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)];
  if (!flat) seasonalize(scene, where); // before the units: generals keep their own colours
  tp = phase('war:water+season', tp);
  const torches = dressing.lights;
  let vsignW = 0; const vsigns = []; // each village sign's element and its cell's centre: a sign over a cell on screen is kept on screen too
  const VICON = { 米店: '米', 武器店: '武', 病院: '医' };
  if (!flat) field.villages.forEach((v, i) => { // the flat map draws its own village signs
    const el = document.createElement('div'); el.className = 'vtag'; el.textContent = VICON[v.kind] || '村';
    // A wooden plaque hung 0.4 over the main roof's ridge (0.45 over the cell's top), always facing the screen.
    const lab = new CSS2DObject(el); lab.position.set(dressing.labels[i].x, topY(v.x, v.y) + 0.85, dressing.labels[i].z); scene.add(lab);
    vsigns.push({ el, lab, cell: new THREE.Vector3(wx(v.x), topY(v.x, v.y), wz(v.y)), w: 0, h: 0 });
  });
  // dispose()'s walk of the scene (the entry's, after the units' and before release()): the labels' elements and the lights' shadow maps, and the sky.
  function disposeBoard() {
    scene.traverse((o) => { if (o.isCSS2DObject) o.element.remove(); o.shadow?.dispose(); }); // a light's shadow map is a render target of its own
    if (scene.background?.isTexture) scene.background.dispose(); // the sky (seasonenv.js)
  }
  // vsignW is reassigned later (the units' tag layout): it is read and written as wv.vsignW from here on, never copied.
  return { audio, ui, sprites, map, human, scene, camera, sun, back, hemi, env, where, G, flat, wx, wz, terr, inside, hillCell, topY, walkY,
    APRON, GW, GH, grid, tiles, r, billboards, S, dressing, woods, siegeWall, dressed, LANDMARK_KEEP, cutout, still, sky, shafts, waterTex, torches,
    vsignW, vsigns, VICON, disposeBoard };
}