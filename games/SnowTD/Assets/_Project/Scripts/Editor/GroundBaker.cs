using System.Collections.Generic;
using System.IO;
using SnowTD.Core;
using SnowTD.World;
using UnityEditor;
using UnityEditor.U2D.Sprites;
using UnityEngine;
using UnityEngine.Tilemaps;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Bakes a ground tilemap into a few large sprites with soft, wandering borders between ground types
    /// (<see cref="GroundBlend"/>). The tilemap stays in the scene for gameplay (flow field bounds), only its renderer
    /// is switched off. The chunks use the normal lit sprite material, so day/night lighting works as before.
    /// </summary>
    public static class GroundBaker
    {
        const int CellPixels = 64;
        const int ChunkCells = 8; // 512-px chunks
        const float Warp = 0.35f;
        const float Sharpness = 3f;
        // Each chunk is baked with a border of real neighbouring pixels; the sprite uses only the inner 512 px, so
        // bilinear filtering and block compression at chunk edges see the right colours and no seam appears.
        const int Pad = 4;

        /// <param name="terrains">
        /// Each ground tile, the 512-px seamless sheet it is painted with (Art/Sprites/Terrain), and whether it is hard-edged:
        /// man-made floors keep crisp cell edges and never blend with snow.
        /// </param>
        public static void Bake(Tilemap ground, IReadOnlyList<(TileBase tile, string sheet, bool hard)> terrains, string outDir)
        {
            ground.CompressBounds();
            var bounds = ground.cellBounds;
            var index = new Dictionary<TileBase, int>();
            for (int i = 0; i < terrains.Count; i++) index[terrains[i].tile] = i;

            var types = new int[bounds.size.x * bounds.size.y];
            for (int y = 0; y < bounds.size.y; y++)
            for (int x = 0; x < bounds.size.x; x++)
            {
                var tile = ground.GetTile(new Vector3Int(bounds.xMin + x, bounds.yMin + y, 0));
                types[y * bounds.size.x + x] = tile != null && index.TryGetValue(tile, out int t) ? t : 0;
            }
            var grid = new GroundBlend.Grid(types, bounds.size.x, bounds.size.y, new Vector2Int(bounds.xMin, bounds.yMin));

            var sheets = new Color32[terrains.Count][];
            int sheetSize = 0;
            for (int i = 0; i < terrains.Count; i++)
            {
                var tex = new Texture2D(2, 2);
                tex.LoadImage(File.ReadAllBytes($"Assets/_Project/Art/Sprites/Terrain/{terrains[i].sheet}.png"));
                sheets[i] = tex.GetPixels32();
                sheetSize = tex.width;
                Object.DestroyImmediate(tex);
            }

            if (Directory.Exists(outDir)) AssetDatabase.DeleteAsset(outDir);
            Directory.CreateDirectory(outDir);

            var root = new GameObject("GroundBaked").transform;
            int chunksX = Mathf.CeilToInt(bounds.size.x / (float)ChunkCells);
            int chunksY = Mathf.CeilToInt(bounds.size.y / (float)ChunkCells);
            int inner = ChunkCells * CellPixels;
            int size = inner + Pad * 2;
            var pixels = new Color32[size * size];
            var weights = new float[terrains.Count];
            var hard = new bool[terrains.Count];
            for (int i = 0; i < terrains.Count; i++) hard[i] = terrains[i].hard;
            var files = new List<(string path, Vector2 position)>();

            for (int cy = 0; cy < chunksY; cy++)
            for (int cx = 0; cx < chunksX; cx++)
            {
                int cellX0 = bounds.xMin + cx * ChunkCells, cellY0 = bounds.yMin + cy * ChunkCells;
                for (int py = 0; py < size; py++)
                for (int px = 0; px < size; px++)
                {
                    int gx = cellX0 * CellPixels + px - Pad, gy = cellY0 * CellPixels + py - Pad; // global pixel, rows bottom-up
                    float wx = (gx + 0.5f) / CellPixels, wy = (gy + 0.5f) / CellPixels;
                    int own = grid.At(Mathf.FloorToInt(wx), Mathf.FloorToInt(wy));
                    if (hard[own]) { System.Array.Clear(weights, 0, weights.Length); weights[own] = 1f; }
                    else
                    {
                        GroundBlend.Weights(grid, wx, wy, Warp, Sharpness, weights);
                        float sum = 0f;
                        for (int t = 0; t < weights.Length; t++) { if (hard[t]) weights[t] = 0f; sum += weights[t]; }
                        if (sum <= 1e-5f) { System.Array.Clear(weights, 0, weights.Length); weights[own] = 1f; }
                        else for (int t = 0; t < weights.Length; t++) weights[t] /= sum;
                    }
                    int sx = ((gx % sheetSize) + sheetSize) % sheetSize, sy = ((gy % sheetSize) + sheetSize) % sheetSize;
                    float r = 0f, g = 0f, b = 0f;
                    for (int t = 0; t < weights.Length; t++)
                    {
                        float w = weights[t];
                        if (w <= 0f) continue;
                        var c = sheets[t][sy * sheetSize + sx];
                        r += c.r * w; g += c.g * w; b += c.b * w;
                    }
                    // Broad, gentle brightness drift (±4%) so the 8-cell repeat of a texture does not show as a pattern.
                    float drift = 1f + (GroundBlend.Noise(wx * 0.11f, wy * 0.11f, 71) - 0.5f) * 0.08f;
                    r *= drift; g *= drift; b *= drift;
                    pixels[py * size + px] = new Color32((byte)Mathf.Clamp(r, 0, 255), (byte)Mathf.Clamp(g, 0, 255), (byte)Mathf.Clamp(b, 0, 255), 255);
                }
                var chunk = new Texture2D(size, size, TextureFormat.RGB24, false);
                chunk.SetPixels32(pixels);
                string path = $"{outDir}/ground_{cx}_{cy}.jpg";
                File.WriteAllBytes(path, chunk.EncodeToJPG(90));
                Object.DestroyImmediate(chunk);
                files.Add((path, new Vector2(cellX0, cellY0)));
            }

            AssetDatabase.Refresh();
            var factory = new SpriteDataProviderFactories();
            factory.Init();
            foreach (var (path, position) in files)
            {
                var importer = (TextureImporter)AssetImporter.GetAtPath(path);
                importer.textureType = TextureImporterType.Sprite;
                importer.spriteImportMode = SpriteImportMode.Multiple;
                importer.spritePixelsPerUnit = CellPixels;
                importer.mipmapEnabled = false;
                importer.filterMode = FilterMode.Bilinear;
                importer.wrapMode = TextureWrapMode.Clamp;
                importer.maxTextureSize = 1024;
                importer.textureCompression = TextureImporterCompression.Compressed; // DXT1: big maps have hundreds of chunks
                var settings = new TextureImporterSettings();
                importer.ReadTextureSettings(settings);
                settings.spriteMeshType = SpriteMeshType.FullRect;
                importer.SetTextureSettings(settings);
                importer.SaveAndReimport();
                var provider = factory.GetSpriteEditorDataProviderFromObject(importer);
                provider.InitSpriteEditorDataProvider();
                string spriteName = Path.GetFileNameWithoutExtension(path);
                var rect = new SpriteRect
                {
                    name = spriteName, rect = new Rect(Pad, Pad, inner, inner),
                    alignment = SpriteAlignment.BottomLeft, pivot = Vector2.zero, spriteID = GUID.Generate(),
                };
                provider.SetSpriteRects(new[] { rect });
                provider.GetDataProvider<ISpriteNameFileIdDataProvider>().SetNameFileIdPairs(new[] { new SpriteNameFileIdPair(rect.name, rect.spriteID) });
                provider.Apply();
                importer.SaveAndReimport();

                var sr = new GameObject(Path.GetFileNameWithoutExtension(path)).AddComponent<SpriteRenderer>();
                sr.transform.SetParent(root, false);
                sr.transform.position = position;
                sr.transform.localScale = new Vector3(1.003f, 1.003f, 1f); // a hair of overlap closes sub-pixel cracks between chunks
                sr.sprite = AssetDatabase.LoadAssetAtPath<Sprite>(path);
                sr.sortingOrder = SortingOrders.Ground;
            }
            ground.GetComponent<TilemapRenderer>().enabled = false;
        }
    }
}
