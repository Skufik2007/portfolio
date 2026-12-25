/** Вспомогательные фабрики для тестов. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import worldJson from '../src/data/balance/world.json';
import { WorldGrid, type MaterialDef, type SurfaceDef } from '../src/systems/world/WorldGrid';
import { parseTiledMap, type ParsedMap, type TiledMapJson } from '../src/systems/world/TiledLoader';

export function materials(): MaterialDef[] {
  return Object.entries(worldJson.materials).map(([id, m]) => ({ id, ...m }) as MaterialDef);
}

export function surfaces(): SurfaceDef[] {
  return Object.entries(worldJson.surfaces).map(([id, s]) => ({ id, ...s }) as SurfaceDef);
}

/**
 * Сетка из ASCII-схемы: '#' бетон, 'b' кирпич, 'w' дерево, 'm' тонкий металл, 'g' стекло, '*' куст, '.' пол.
 */
export function gridFromAscii(rows: string[], tileSize = 32): WorldGrid {
  const g = new WorldGrid(rows[0].length, rows.length, tileSize, materials(), surfaces());
  const mat: Record<string, string> = { '#': 'concrete', b: 'brick', w: 'wood', m: 'metal_thin', g: 'glass' };
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const i = g.idx(x, y);
      g.surface[i] = g.surfaceIndex('concrete');
      if (mat[ch]) g.wall[i] = g.materialIndex(mat[ch]) + 1;
      if (ch === '*') g.veg[i] = 1;
    }),
  );
  return g;
}

export function loadMap(file: string): ParsedMap {
  const json = JSON.parse(readFileSync(resolve(__dirname, '..', 'maps', file), 'utf8')) as TiledMapJson;
  return parseTiledMap(json, { materials: worldJson.materials, surfaces: worldJson.surfaces });
}
