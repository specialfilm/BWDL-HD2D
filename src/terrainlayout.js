export const TERRAIN_LAYOUT_KINDS = ['tree-broad', 'tree-pine', 'range-a', 'range-b'];
export const terrainLayoutKey = (packId) => `hd2d-terrain-layout:${packId}`;

export function normalizeTerrainLayout(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.items)) throw new Error('terrain-layout.json 需要 version: 1 和 items 数组');
  const items = value.items.map((item, index) => {
    if (!item || !TERRAIN_LAYOUT_KINDS.includes(item.kind)) throw new Error(`terrain-layout.json items[${index}] 地物类型无效`);
    if (!Number.isFinite(item.lon) || item.lon < -180 || item.lon > 180 || !Number.isFinite(item.lat) || item.lat < -90 || item.lat > 90) {
      throw new Error(`terrain-layout.json items[${index}] 经纬度无效`);
    }
    const rotation = item.rotation ?? 0, scale = item.scale ?? 1;
    if (!Number.isFinite(rotation) || !Number.isFinite(scale) || scale < 0.1 || scale > 10) {
      throw new Error(`terrain-layout.json items[${index}] 旋转或缩放无效`);
    }
    return { kind: item.kind, lon: item.lon, lat: item.lat, rotation, scale };
  });
  return { version: 1, items };
}

export const terrainLayoutSnapshot = (items) => normalizeTerrainLayout({ version: 1, items });
