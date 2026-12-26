export const CITY_LAYOUT_PACK = 'three-kingdoms-test';
export const cityLayoutKey = (packId) => `hd2d-city-layout:${packId}`;

export function applyCityLayout(cities, saved) {
  if (!saved || ![1, 2].includes(saved.version) || !saved.positions || typeof saved.positions !== 'object') return false;
  for (const [key, pos] of Object.entries(saved.positions)) {
    const id = Number(key);
    if (!Number.isInteger(id) || !cities[id] || !Number.isFinite(pos?.lon) || !Number.isFinite(pos?.lat)) continue;
    cities[id].lon = pos.lon;
    cities[id].lat = pos.lat;
  }
  return true;
}

export function cityLayoutSnapshot(cities) {
  return {
    version: 2,
    positions: Object.fromEntries(cities.map((c) => [c.id, { lon: c.lon, lat: c.lat }])),
  };
}

export function cityLayoutBaseline(cities) {
  return cities.map((c) => ({ lon: c.lon, lat: c.lat }));
}

export function updatePackCities(source, cities, baseline) {
  const out = structuredClone(source);
  out.add ||= [];
  out.edit ||= [];
  for (const c of cities) {
    const original = baseline[c.id];
    if (!original || (Math.abs(c.lon - original.lon) < 1e-6 && Math.abs(c.lat - original.lat) < 1e-6)) continue;
    if (c.mod) {
      const row = out.add.find((v) => v.name === c.name);
      if (!row) throw new Error(`cities.json 中找不到新增城市「${c.name}」`);
      row.lon = c.lon;
      row.lat = c.lat;
    } else {
      let row = out.edit.find((v) => v.city === c.name || v.city === c.id || v.name === c.name);
      if (!row) { row = { city: c.name }; out.edit.push(row); }
      row.lon = c.lon;
      row.lat = c.lat;
    }
  }
  return out;
}

export function cityPlacementIssue({ x, z, radius, cityId, cities, boards, clearMountains = false, ignoreTerrainConflicts = false, ignorePositionValidation = false, gap = 0.65 }) {
  if (ignorePositionValidation) return null;
  if (!Number.isFinite(radius) || radius <= 0) return '无法确认城市占地尺寸，位置未保存';
  const board = boards.find((b) => {
    const box = b.meta?.box;
    return box && x >= box[0] && x <= box[1] && z >= box[2] && z <= box[3];
  });
  if (!board) return '位置超出可放置地图范围';

  const { meta, sea, heightAt } = board;
  if (!ignoreTerrainConflicts) {
    const footprint = [[0, 0], ...Array.from({ length: 12 }, (_, i) => [Math.cos(i * Math.PI / 6) * radius, Math.sin(i * Math.PI / 6) * radius])];
    if (footprint.some(([dx, dz]) => heightAt(x + dx, z + dz) < sea + 0.02)) return '城市占地压到水面，请移到陆地';

    for (const water of meta.water ?? []) {
      if (water.kind === 'sea') continue;
      for (let i = 0; i < water.v.length; i += 3) {
        if (Math.hypot(water.v[i] - x, water.v[i + 2] - z) < radius) return `城市占地压到${water.kind === 'lake' ? '湖泊' : '河流'}，请移到岸边`;
      }
    }

    if (!clearMountains) {
      for (const kind of ['range-a', 'range-b', 'massif', 'ridge']) {
        const pieces = meta.pieces?.[kind] ?? [], reach = radius + (meta.size?.[kind] ?? 0) * 0.4;
        for (let i = 0; i < pieces.length; i += 6) {
          if (Math.hypot(pieces[i] - x, pieces[i + 2] - z) < reach) return '城市会与山体穿插，请移到平地';
        }
      }
    }
  }

  for (const other of cities) {
    if (other.id === cityId) continue;
    if (Math.hypot(other.x - x, other.z - z) < radius + other.radius + gap) return `离${other.name}太近，请拉开城市间距`;
  }
  return null;
}
