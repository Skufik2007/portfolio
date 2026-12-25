using System.Collections.Generic;
using System.IO;
using System.Linq;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.World;
using UnityEditor;
using UnityEditor.U2D.Sprites;
using UnityEngine;
using UnityEngine.Tilemaps;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Ground, walls and trees from free CC0 art (ambientCG textures, Kenney trees; built by Tools/import-terrain-art.ps1).
    /// Terrain sheets are sliced into 64-px cells and laid by <see cref="TextureTile"/>, so a texture spans a block of cells
    /// without a visible stamp. Trees are side-view sprites standing on their trunk, in several variants.
    /// </summary>
    public static class TerrainContentSetup
    {
        const string SpritesDir = "Assets/_Project/Art/Sprites";
        const string TerrainDir = SpritesDir + "/Terrain";
        const string TreesDir = SpritesDir + "/Trees";
        const string TilesDir = "Assets/_Project/Art/Tiles";
        const string PrefabsDir = "Assets/_Project/Prefabs";
        const int CellPixels = 64;
        const float TreePixelsPerUnit = 160f; // a 388-px pine stands ~2.4 tiles tall
        public const string TreePrefab = "Tree";

        /// <summary>Tree variants: sprite, weight on the map, trunk collider radius, wood when felled, bare = a trunk without a crown.</summary>
        static readonly (string sprite, int weight, float radius, int wood, bool bare)[] Trees =
        {
            ("tree_pine_a", 5, 0.32f, 8, false), ("tree_pine_b", 4, 0.32f, 8, false), ("tree_pine_small", 3, 0.25f, 4, true),
            ("tree_frost_a", 2, 0.3f, 6, false), ("tree_frost_b", 2, 0.3f, 6, false), ("tree_bare", 1, 0.18f, 3, true),
        };

        /// <summary>
        /// Sprites on the same sorting order are drawn back to front by height on screen (custom axis Y), so a tree
        /// further south overlaps the one behind it, as side-view trees should.
        /// </summary>
        public static void ConfigureSorting()
        {
            var renderer = AssetDatabase.LoadMainAssetAtPath("Assets/Settings/Renderer2D.asset");
            if (renderer == null) return;
            var so = new SerializedObject(renderer);
            so.FindProperty("m_TransparencySortMode").intValue = (int)TransparencySortMode.CustomAxis;
            so.FindProperty("m_TransparencySortAxis").vector3Value = new Vector3(0f, 1f, 0f);
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        public static bool IsTerrainArt(string path) => path.Contains("/Terrain/") || path.Contains("/Trees/");

        public static void ConfigureImports()
        {
            var factory = new SpriteDataProviderFactories();
            factory.Init();
            foreach (var guid in AssetDatabase.FindAssets("t:Texture2D", new[] { TerrainDir }))
                SliceSheet(factory, AssetDatabase.GUIDToAssetPath(guid));
            foreach (var guid in AssetDatabase.FindAssets("t:Texture2D", new[] { TreesDir }))
                ConfigureTree(AssetDatabase.GUIDToAssetPath(guid));
        }

        static void BaseSettings(TextureImporter importer, float ppu)
        {
            importer.textureType = TextureImporterType.Sprite;
            importer.spritePixelsPerUnit = ppu;
            importer.filterMode = FilterMode.Bilinear;
            importer.mipmapEnabled = false;
            importer.alphaIsTransparency = true;
            importer.wrapMode = TextureWrapMode.Clamp;
            importer.textureCompression = TextureImporterCompression.Uncompressed;
            importer.maxTextureSize = 1024;
        }

        /// <summary>Cuts a terrain sheet into cells named name_row_col (row 0 at the top), keeping sprite IDs stable across runs.</summary>
        static void SliceSheet(SpriteDataProviderFactories factory, string path)
        {
            var importer = (TextureImporter)AssetImporter.GetAtPath(path);
            BaseSettings(importer, CellPixels);
            importer.spriteImportMode = SpriteImportMode.Multiple;
            var settings = new TextureImporterSettings();
            importer.ReadTextureSettings(settings);
            settings.spriteMeshType = SpriteMeshType.FullRect;
            settings.spriteExtrude = 0;
            importer.SetTextureSettings(settings);
            importer.SaveAndReimport();

            var texture = AssetDatabase.LoadAssetAtPath<Texture2D>(path);
            int block = texture.width / CellPixels;
            string name = Path.GetFileNameWithoutExtension(path);

            var provider = factory.GetSpriteEditorDataProviderFromObject(importer);
            provider.InitSpriteEditorDataProvider();
            var existing = provider.GetSpriteRects().ToDictionary(r => r.name, r => r.spriteID);
            var rects = new List<SpriteRect>();
            for (int row = 0; row < block; row++)
            for (int col = 0; col < block; col++)
            {
                string cell = $"{name}_{row}_{col}";
                rects.Add(new SpriteRect
                {
                    name = cell,
                    rect = new Rect(col * CellPixels, (block - 1 - row) * CellPixels, CellPixels, CellPixels),
                    alignment = SpriteAlignment.Center,
                    pivot = new Vector2(0.5f, 0.5f),
                    spriteID = existing.TryGetValue(cell, out var id) ? id : GUID.Generate(),
                });
            }
            provider.SetSpriteRects(rects.ToArray());
            provider.GetDataProvider<ISpriteNameFileIdDataProvider>()
                .SetNameFileIdPairs(rects.Select(r => new SpriteNameFileIdPair(r.name, r.spriteID)).ToList());
            provider.Apply();
            importer.SaveAndReimport();
        }

        static void ConfigureTree(string path)
        {
            var importer = (TextureImporter)AssetImporter.GetAtPath(path);
            BaseSettings(importer, TreePixelsPerUnit);
            importer.spriteImportMode = SpriteImportMode.Single;
            importer.SaveAndReimport();
            var texture = AssetDatabase.LoadAssetAtPath<Texture2D>(path);
            var settings = new TextureImporterSettings();
            importer.ReadTextureSettings(settings);
            settings.spriteMeshType = SpriteMeshType.Tight;
            settings.spriteAlignment = (int)SpriteAlignment.Custom;
            settings.spritePivot = new Vector2(0.5f, 8f / texture.height); // trunk base (outline padding below it)
            importer.SetTextureSettings(settings);
            importer.SaveAndReimport();
        }

        /// <summary>The block's cells in row-major order from the top-left, as <see cref="TextureTile"/> expects.</summary>
        public static Sprite[] Cells(string sheet)
        {
            var path = $"{TerrainDir}/{sheet}.png";
            var sprites = AssetDatabase.LoadAllAssetsAtPath(path).OfType<Sprite>().ToDictionary(s => s.name);
            if (sprites.Count == 0) throw new FileNotFoundException($"Terrain sheet '{sheet}' missing — run Tools/import-terrain-art.ps1");
            int block = Mathf.RoundToInt(Mathf.Sqrt(sprites.Count));
            var list = new Sprite[block * block];
            for (int row = 0; row < block; row++)
            for (int col = 0; col < block; col++)
                list[row * block + col] = sprites[$"{sheet}_{row}_{col}"];
            return list;
        }

        /// <summary>One cell of a terrain sheet, e.g. for a build-menu icon (for a wall: a free-standing block).</summary>
        public static Sprite Icon(string sheet) => Cells(sheet)[0];

        /// <summary>Creates or updates the texture tile for a sheet (an older plain Tile at the same path is replaced). Walls are <paramref name="connected"/>.</summary>
        public static TextureTile Tile(string sheet, Tile.ColliderType collider, bool connected = false)
        {
            Directory.CreateDirectory(TilesDir);
            var path = $"{TilesDir}/{sheet}.asset";
            var tile = AssetDatabase.LoadAssetAtPath<TextureTile>(path);
            if (tile == null)
            {
                if (AssetDatabase.LoadMainAssetAtPath(path) != null) AssetDatabase.DeleteAsset(path);
                tile = ScriptableObject.CreateInstance<TextureTile>();
                AssetDatabase.CreateAsset(tile, path);
            }
            tile.sprites = Cells(sheet);
            tile.connected = connected;
            tile.blockSize = Mathf.RoundToInt(Mathf.Sqrt(tile.sprites.Length)) / (connected ? 4 : 1); // connected sheets: 4×4 mask blocks
            tile.colliderType = collider;
            EditorUtility.SetDirty(tile);
            return tile;
        }

        /// <summary>Builds one prefab per tree variant; returns them weighted (a variant appears weight times).</summary>
        public static GameObject[] BuildTreePrefabs()
        {
            var weighted = new List<GameObject>();
            var shadowSprite = AssetDatabase.LoadAssetAtPath<Sprite>($"{SpritesDir}/contact_shadow.png"); // 2×1 units, soft edge
            var stump = AssetDatabase.LoadAssetAtPath<Sprite>($"{SpritesDir}/stump.png");
            foreach (var (spriteName, weight, radius, wood, bare) in Trees)
            {
                var sprite = AssetDatabase.LoadAssetAtPath<Sprite>($"{TreesDir}/{spriteName}.png")
                    ?? throw new FileNotFoundException($"Tree sprite '{spriteName}' missing — run Tools/import-terrain-art.ps1");
                var root = new GameObject(TreePrefab) { layer = Layers.Obstacles };
                root.AddComponent<CircleCollider2D>().radius = radius;
                root.AddComponent<StaticSurface>(); // thick trunk: stops pistol rounds, rifles barely pass
                LightingSetup.CastShadow(root);

                var shadow = new GameObject("Shadow").AddComponent<SpriteRenderer>();
                shadow.transform.SetParent(root.transform, false);
                shadow.transform.localPosition = new Vector3(0.05f, -0.22f, 0f); // under the trunk base
                shadow.transform.localScale = new Vector3(radius * 2.3f, radius * 1.8f, 1f);
                shadow.sprite = shadowSprite;
                shadow.color = new Color(0.08f, 0.12f, 0.18f, 0.35f);
                shadow.sortingOrder = SortingOrders.GroundDecal;

                var body = new GameObject("Sprite").AddComponent<SpriteRenderer>();
                body.transform.SetParent(root.transform, false);
                body.transform.localPosition = new Vector3(0f, -0.2f, 0f);
                body.sprite = sprite;
                body.sharedMaterial = bare ? AtmosphereContentSetup.TreeStiff : AtmosphereContentSetup.TreeSoft; // both sway in the wind
                body.sortingOrder = SortingOrders.Canopy;

                // Felling it gives wood and leaves a stump that no longer blocks paths.
                var node = root.AddComponent<ResourceNode>();
                node.Configure(ResourceNodeKind.Tree, 1.2f, new ResourceNode.Yield { type = SnowTD.Economy.ResourceType.Wood, amount = wood });
                node.SetVisuals(body, stump, root.GetComponent<CircleCollider2D>());

                string file = $"{PrefabsDir}/{TreePrefab}_{spriteName}.prefab";
                var prefab = PrefabUtility.SaveAsPrefabAsset(root, file);
                Object.DestroyImmediate(root);
                for (int i = 0; i < weight; i++) weighted.Add(prefab);
            }
            // The old single tree prefab is superseded by the variants.
            if (AssetDatabase.LoadMainAssetAtPath($"{PrefabsDir}/{TreePrefab}.prefab") != null) AssetDatabase.DeleteAsset($"{PrefabsDir}/{TreePrefab}.prefab");
            return weighted.ToArray();
        }

        /// <summary>The weighted variant list for scene builders (after <see cref="BuildTreePrefabs"/>).</summary>
        public static GameObject[] LoadTreePrefabs()
        {
            var weighted = new List<GameObject>();
            foreach (var (spriteName, weight, _, _, _) in Trees)
            {
                var prefab = AssetDatabase.LoadAssetAtPath<GameObject>($"{PrefabsDir}/{TreePrefab}_{spriteName}.prefab")
                    ?? throw new FileNotFoundException($"Tree prefab for '{spriteName}' missing");
                for (int i = 0; i < weight; i++) weighted.Add(prefab);
            }
            return weighted.ToArray();
        }
    }
}
