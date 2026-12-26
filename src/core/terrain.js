export function terraceHeightGrid(height, meta, x, z, { flatRadius, blendRadius, preserveAt = null }) {
  const [x0, , z0] = meta.box, [width, depth] = meta.grid, [dx, dz] = meta.step;
  const count = width * depth;
  if (height.length < count || !Number.isFinite(x) || !Number.isFinite(z)
    || !Number.isFinite(flatRadius) || flatRadius <= 0 || !Number.isFinite(blendRadius) || blendRadius <= 0) {
    throw new RangeError('invalid city terrace');
  }
  const out = new Uint16Array(height), edge = flatRadius + blendRadius;
  const sample = (px, pz) => {
    const fk = (px - x0) / dx, fj = (pz - z0) / dz, k = Math.floor(fk), j = Math.floor(fj), a = fk - k, b = fj - j;
    const at = (i, q) => out[Math.min(depth - 1, Math.max(0, q)) * width + Math.min(width - 1, Math.max(0, i))];
    return (at(k, j) * (1 - a) + at(k + 1, j) * a) * (1 - b) + (at(k, j + 1) * (1 - a) + at(k + 1, j + 1) * a) * b;
  };
  const level = sample(x, z), k0 = Math.max(0, Math.floor((x - edge - x0) / dx)), k1 = Math.min(width - 1, Math.ceil((x + edge - x0) / dx));
  const j0 = Math.max(0, Math.floor((z - edge - z0) / dz)), j1 = Math.min(depth - 1, Math.ceil((z + edge - z0) / dz));
  for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) {
    const px = x0 + k * dx, pz = z0 + j * dz, d = Math.hypot(px - x, pz - z);
    if (d >= edge) continue;
    if (preserveAt?.(px, pz)) continue;
    const t = Math.max(0, Math.min(1, (d - flatRadius) / blendRadius)), smooth = t * t * (3 - 2 * t);
    const i = j * width + k;
    out[i] = Math.round(level + (out[i] - level) * smooth);
  }
  return out;
}
