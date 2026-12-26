// x/y are flat-map pixels; cityId resolves the same original seat in the 3D bake.
export const DISPLACED_TOWN_SITES = [
  { x: 908, y: 655, cityId: 6, radius: 90, worldRadius: 0.62, donors: { autumn: [1600, 700] } },
  { x: 1422, y: 922, cityId: 7, worldRadius: 0.46 },
  { x: 1023, y: 1466, cityId: 26, radius: 120, worldRadius: 1, maxElevationDelta: 0.12 },
];

export const MAX_RUNTIME_GROUND_FILLS = 8;
export const MAX_RUNTIME_GROUND_FILL_RADIUS = 160;
const runtimeGroundFills = [];
let runtimeGroundFillVersion = 0;

function normalizeRuntimeGroundFill(site) {
  const { x, y, radius, world } = site ?? {};
  if (!world || typeof world !== 'object' || Array.isArray(world)
    || ![x, y, radius, world.x, world.z, world.radius, world.y].every(Number.isFinite)
    || x < 0 || y < 0 || radius < 8 || radius > MAX_RUNTIME_GROUND_FILL_RADIUS || world.radius <= 0) {
    throw new Error('Invalid custom ground fill');
  }
  return { x, y, radius, world: { ...world } };
}

export function displacedGroundFills(meta) {
  if (!Array.isArray(meta.cities)) return [];
  return DISPLACED_TOWN_SITES.map(({ cityId, worldRadius, maxElevationDelta }) => {
    const city = meta.cities[cityId];
    if (!city || !Number.isFinite(city.x) || !Number.isFinite(city.z)) throw new Error(`Missing baked displaced-town seat ${cityId}`);
    const fill = [city.x, city.z, worldRadius, 1];
    if (maxElevationDelta) {
      if (!Number.isFinite(city.y)) throw new Error(`Missing baked displaced-town elevation ${cityId}`);
      fill.push(city.y, maxElevationDelta);
    }
    return fill;
  });
}

export function getRuntimeGroundFills() { return runtimeGroundFills.slice(); }
export function getRuntimeGroundFillVersion() { return runtimeGroundFillVersion; }

export function addRuntimeGroundFill(site) {
  if (runtimeGroundFills.length >= MAX_RUNTIME_GROUND_FILLS) throw new Error(`At most ${MAX_RUNTIME_GROUND_FILLS} custom ground fills can be active`);
  const fill = normalizeRuntimeGroundFill(site);
  runtimeGroundFills.push(fill);
  runtimeGroundFillVersion++;
  return fill;
}

export function restoreRuntimeGroundFills(sites) {
  if (!Array.isArray(sites) || sites.length > MAX_RUNTIME_GROUND_FILLS) {
    throw new Error(`At most ${MAX_RUNTIME_GROUND_FILLS} custom ground fills can be restored`);
  }
  const fills = sites.map(normalizeRuntimeGroundFill);
  runtimeGroundFills.splice(0, runtimeGroundFills.length, ...fills);
  runtimeGroundFillVersion++;
}

export function undoRuntimeGroundFill() {
  const fill = runtimeGroundFills.pop();
  if (fill) runtimeGroundFillVersion++;
  return fill ?? null;
}

export function fitFlatProjection(meta, flat, groundY, sea) {
  const A = Array.from({ length: 11 }, () => new Float64Array(12));
  const seen = new Map(flat.cities.map((city) => [city.id, city]));
  const row = (r, b) => {
    for (let i = 0; i < 11; i++) {
      for (let j = 0; j < 11; j++) A[i][j] += r[i] * r[j];
      A[i][11] += r[i] * b;
    }
  };
  let matches = 0;
  for (const city of meta.cities) {
    const picture = seen.get(city.id);
    if (!picture) continue;
    const [x, y, z, u, v] = [city.mx, city.y, city.mz, picture.cx, picture.cy];
    if (![x, y, z, u, v].every(Number.isFinite)) continue;
    row([x, y, z, 1, 0, 0, 0, 0, -u * x, -u * y, -u * z], u);
    row([0, 0, 0, 0, x, y, z, 1, -v * x, -v * y, -v * z], v);
    matches++;
  }
  if (matches < 6) throw new Error('Not enough matching city seats to map flat coordinates to 3D');
  for (let i = 0; i < 11; i++) {
    let m = i;
    for (let r = i + 1; r < 11; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    if (Math.abs(A[m][i]) < 1e-12) throw new Error('Flat-to-3D map projection is singular');
    [A[i], A[m]] = [A[m], A[i]];
    for (let r = 0; r < 11; r++) if (r !== i) {
      const f = A[r][i] / A[i][i];
      for (let j = i; j < 12; j++) A[r][j] -= f * A[i][j];
    }
  }
  const P = A.map((r, i) => r[11] / r[i]);
  const project = (x, y, z) => {
    const w = P[8] * x + P[9] * y + P[10] * z + 1;
    return [(P[0] * x + P[1] * y + P[2] * z + P[3]) / w, (P[4] * x + P[5] * y + P[6] * z + P[7]) / w];
  };
  const groundAt = (u, v) => {
    let y = sea, x = 0, z = 0;
    for (let k = 0; k < 4; k++) {
      const a = P[0] - u * P[8], b = P[2] - u * P[10], c = u - P[3] - (P[1] - u * P[9]) * y;
      const d = P[4] - v * P[8], e = P[6] - v * P[10], f = v - P[7] - (P[5] - v * P[9]) * y, det = a * e - b * d;
      if (Math.abs(det) < 1e-12) throw new Error('Flat-to-3D ground projection is singular');
      x = (c * e - b * f) / det;
      z = (a * f - c * d) / det;
      y = groundY(x, z);
    }
    return { x, y, z };
  };
  return { project, groundAt };
}

export function worldFillAtPixel(groundAt, x, y, radius) {
  const center = groundAt(x, y);
  const worldRadius = [[x - radius, y], [x + radius, y], [x, y - radius], [x, y + radius]]
    .map(([px, py]) => groundAt(px, py))
    .reduce((sum, point) => sum + Math.hypot(point.x - center.x, point.z - center.z), 0) / 4;
  if (![center.x, center.y, center.z, worldRadius].every(Number.isFinite) || worldRadius <= 0) {
    throw new Error(`Cannot map ground fill at (${x}, ${y}) to 3D`);
  }
  return { x: center.x, z: center.z, radius: worldRadius, y: center.y, maxElevationDelta: 0.12 };
}
