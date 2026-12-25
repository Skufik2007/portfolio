# Terrain and tree art

Both sources are CC0 1.0 (public domain): free for any use, credit not required (we credit them anyway).

## ambientCG — https://ambientcg.com (CC0, https://docs.ambientcg.com/license/)

Seamless 1K colour maps, downloaded 2026-10-19; stored downscaled to 512 px in `Tools/ArtSource/external/ambientcg`.

| Sprite | Texture |
|---|---|
| Terrain/tile_snow.png | Snow004 |
| Terrain/tile_snow_deep.png | Snow010A |
| Terrain/tile_path.png | Snow011 |
| Terrain/tile_dirt.png | Ground103 |
| Terrain/tile_ice.png | Ice003 |

## Kenney — Foliage Pack — https://kenney.nl/assets/foliage-pack (CC0)

Retina PNGs, downloaded 2026-10-19; originals and licence in `Tools/ArtSource/external/kenney`.

| Sprite | Original |
|---|---|
| Trees/tree_pine_small.png | foliagePack_027 |
| Trees/tree_pine_a.png | foliagePack_028 |
| Trees/tree_pine_b.png | foliagePack_029 |
| Trees/tree_frost_a.png | foliagePack_031 |
| Trees/tree_frost_b.png | foliagePack_032 |
| Trees/tree_bare.png | foliagePack_034 |

All are processed by `Tools/import-terrain-art.ps1`: textures are colour-graded and resampled seamlessly, trees get a
dark outline and muted foliage to match the hand-drawn pawns.

## Our own art (2026-10-22)

Walls and floors are hand-painted procedurally for this project (no third-party source):
`wall_wood`, `wall_brick`, `wall_metal`, `wall_wood_ruin`, `wall_brick_ruin`, `tile_floor`, `tile_floor_ruin`.
They are drawn by `Tools/ArtSource/wallstyles/mockup.html` and exported with `Tools/export-house-art.ps1`
(the ruin floor reuses the snow sheet above where snow lies on it).
