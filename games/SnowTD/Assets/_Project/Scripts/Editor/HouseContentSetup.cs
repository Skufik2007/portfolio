using System.Collections.Generic;
using System.IO;
using SnowTD.Core;
using SnowTD.World;
using UnityEditor;
using UnityEditor.U2D.Sprites;
using UnityEngine;
using UnityEngine.Rendering.Universal;
using UnityEngine.Tilemaps;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Houses beyond their walls: the soft shadow every wall throws on the ground (a tilemap that mirrors the walls),
    /// baked roofs that hide while the hero is inside, porch steps at front doors (the door itself is under the eave),
    /// darkness over the rooms of houses that have inner doors, smoke and window light for the houses that have someone in
    /// them, and rubble round the collapsed walls of roofless ruins.
    /// Roofs and the shadow sheet are painted here, in the style of Tools/ArtSource/wallstyles/mockup.html.
    /// </summary>
    public static class HouseContentSetup
    {
        const string Root = "Assets/_Project";
        const string GeneratedDir = Root + "/Art/Generated";
        const string HouseSprites = Root + "/Art/Sprites/House";
        const string ShadowSheetPath = GeneratedDir + "/wall_shadow.png";
        const string ShadowTilePath = Root + "/Art/Tiles/wall_shadow.asset";
        const string WindowCookiePath = GeneratedDir + "/window_light.png";
        const string SmokePrefab = Root + "/Prefabs/ChimneySmoke.prefab";
        const string WindowPrefab = Root + "/Prefabs/WindowLight.prefab";
        const string RoomPrefab = Root + "/Prefabs/RoomLight.prefab";

        // ---------------------------------------------------------------- wall shadows

        const int CellPx = 64, ShadowBlock = 112, ShadowLeft = 12, ShadowTop = 10;
        static readonly Color32 ShadowColor = new Color32(22, 28, 40, 255);

        /// <summary>
        /// Paints the 16 shadow sprites (one per neighbour mask, as <see cref="TextureTile"/> numbers them) and the
        /// connected tile that lays them. Each sprite is the wall cell plus margins; only the sides with no wall next to
        /// them get shadow: long on the south, shorter on the east, a thin edge west and north (light from the north-west).
        /// </summary>
        public static TextureTile BuildWallShadowTile()
        {
            Directory.CreateDirectory(GeneratedDir);
            var tex = new Texture2D(ShadowBlock * 4, ShadowBlock * 4, TextureFormat.RGBA32, false);
            var pixels = new Color32[tex.width * tex.height];
            for (int mask = 0; mask < 16; mask++)
            {
                bool oN = (mask & TextureTile.North) == 0, oE = (mask & TextureTile.East) == 0;
                bool oS = (mask & TextureTile.South) == 0, oW = (mask & TextureTile.West) == 0;
                int bx = (mask % 4) * ShadowBlock, byTop = (mask / 4) * ShadowBlock;
                for (int py = 0; py < ShadowBlock; py++)
                for (int px = 0; px < ShadowBlock; px++)
                {
                    float fx = (px + 0.5f - ShadowLeft) / CellPx, fy = (py + 0.5f - ShadowTop) / CellPx; // fy grows southwards
                    bool inX = fx >= 0f && fx < 1f, inY = fy >= 0f && fy < 1f;
                    float sh = 0f;
                    if (!(inX && inY))
                    {
                        if (oS && inX && fy >= 1f) sh = Mathf.Max(sh, 0.42f * (1f - (fy - 1f) / 0.55f));
                        if (oE && inY && fx >= 1f) sh = Mathf.Max(sh, 0.3f * (1f - (fx - 1f) / 0.35f));
                        if (oS && oE && fx >= 1f && fy >= 1f)
                            sh = Mathf.Max(sh, 0.38f * Mathf.Max(0f, 1f - Mathf.Sqrt(Sq((fx - 1f) / 0.35f) + Sq((fy - 1f) / 0.55f))));
                        if (oW && inY && fx < 0f) sh = Mathf.Max(sh, 0.16f * (1f + fx / 0.14f));
                        if (oN && inX && fy < 0f) sh = Mathf.Max(sh, 0.14f * (1f + fy / 0.12f));
                    }
                    var c = ShadowColor;
                    c.a = (byte)Mathf.RoundToInt(Mathf.Clamp01(sh) * 255f);
                    int row = tex.height - 1 - (byTop + py); // texture rows run bottom-up
                    pixels[row * tex.width + bx + px] = c;
                }
            }
            tex.SetPixels32(pixels);
            File.WriteAllBytes(ShadowSheetPath, tex.EncodeToPNG());
            Object.DestroyImmediate(tex);
            AssetDatabase.ImportAsset(ShadowSheetPath, ImportAssetOptions.ForceUpdate);

            var importer = (TextureImporter)AssetImporter.GetAtPath(ShadowSheetPath);
            importer.textureType = TextureImporterType.Sprite;
            importer.spriteImportMode = SpriteImportMode.Multiple;
            importer.spritePixelsPerUnit = CellPx;
            importer.mipmapEnabled = false;
            importer.alphaIsTransparency = true;
            importer.filterMode = FilterMode.Bilinear;
            importer.wrapMode = TextureWrapMode.Clamp;
            importer.textureCompression = TextureImporterCompression.Uncompressed;
            var settings = new TextureImporterSettings();
            importer.ReadTextureSettings(settings);
            settings.spriteMeshType = SpriteMeshType.FullRect;
            importer.SetTextureSettings(settings);
            importer.SaveAndReimport();

            var factory = new SpriteDataProviderFactories();
            factory.Init();
            var provider = factory.GetSpriteEditorDataProviderFromObject(importer);
            provider.InitSpriteEditorDataProvider();
            var existing = new Dictionary<string, GUID>();
            foreach (var r in provider.GetSpriteRects()) existing[r.name] = r.spriteID;
            var rects = new List<SpriteRect>();
            var pivot = new Vector2((ShadowLeft + CellPx / 2f) / ShadowBlock, 1f - (ShadowTop + CellPx / 2f) / ShadowBlock); // the wall cell's centre
            for (int mask = 0; mask < 16; mask++)
            {
                string name = $"wall_shadow_{mask}";
                rects.Add(new SpriteRect
                {
                    name = name,
                    rect = new Rect((mask % 4) * ShadowBlock, (3 - mask / 4) * ShadowBlock, ShadowBlock, ShadowBlock),
                    alignment = SpriteAlignment.Custom,
                    pivot = pivot,
                    spriteID = existing.TryGetValue(name, out var id) ? id : GUID.Generate(),
                });
            }
            provider.SetSpriteRects(rects.ToArray());
            var pairs = new List<SpriteNameFileIdPair>();
            foreach (var r in rects) pairs.Add(new SpriteNameFileIdPair(r.name, r.spriteID));
            provider.GetDataProvider<ISpriteNameFileIdDataProvider>().SetNameFileIdPairs(pairs);
            provider.Apply();
            importer.SaveAndReimport();

            var sprites = new Sprite[16];
            foreach (var asset in AssetDatabase.LoadAllAssetsAtPath(ShadowSheetPath))
                if (asset is Sprite s && s.name.StartsWith("wall_shadow_")) sprites[int.Parse(s.name.Substring("wall_shadow_".Length))] = s;

            var tile = AssetDatabase.LoadAssetAtPath<TextureTile>(ShadowTilePath);
            if (tile == null)
            {
                tile = ScriptableObject.CreateInstance<TextureTile>();
                AssetDatabase.CreateAsset(tile, ShadowTilePath);
            }
            tile.sprites = sprites;
            tile.connected = true;
            tile.blockSize = 1; // one sprite per mask
            tile.colliderType = Tile.ColliderType.None;
            EditorUtility.SetDirty(tile);
            return tile;
        }

        /// <summary>Adds the wall-shadow layer under the walls of the scene being built, already filled for the editor view.</summary>
        public static void AddWallShadows(Tilemap walls)
        {
            var tile = AssetDatabase.LoadAssetAtPath<TextureTile>(ShadowTilePath)
                ?? throw new FileNotFoundException("Wall shadow tile missing — HouseContentSetup.BuildWallShadowTile runs in RunAll");
            var go = new GameObject("WallShadows");
            go.transform.SetParent(walls.transform.parent, false);
            var map = go.AddComponent<Tilemap>();
            go.AddComponent<TilemapRenderer>().sortingOrder = SortingOrders.WallShadow;
            foreach (var pos in walls.cellBounds.allPositionsWithin)
                if (walls.HasTile(pos)) map.SetTile(pos, tile);
            var so = new SerializedObject(go.AddComponent<WallShadows>());
            so.FindProperty("walls").objectReferenceValue = walls;
            so.FindProperty("shadowTile").objectReferenceValue = tile;
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        // ---------------------------------------------------------------- signs of life

        static readonly Color StoveLight = new Color(1f, 0.70f, 0.38f);

        /// <summary>What <see cref="HouseLife"/> puts into a house once someone lives there: smoke, the light of a window, the light of a room.</summary>
        public static void BuildLifePrefabs()
        {
            SavePrefab(AtmosphereContentSetup.ChimneySmoke().gameObject, SmokePrefab);
            SavePrefab(CookieLight("WindowLight", BakeWindowLight(), 1f), WindowPrefab);
            SavePrefab(CookieLight("RoomLight", Load<Sprite>($"{Root}/Art/Sprites/fx_soft.png"), 0.6f), RoomPrefab);
        }

        static void SavePrefab(GameObject go, string path)
        {
            PrefabUtility.SaveAsPrefabAsset(go, path);
            Object.DestroyImmediate(go);
        }

        /// <summary>A warm light in the shape of a drawing, without shadows.</summary>
        static GameObject CookieLight(string name, Sprite shape, float intensity)
        {
            var light = new GameObject(name).AddComponent<Light2D>();
            light.lightType = Light2D.LightType.Sprite;
            light.lightCookieSprite = shape;
            light.color = StoveLight;
            light.intensity = intensity;
            light.shadowsEnabled = false;
            return light.gameObject;
        }

        /// <summary>
        /// The light of a window on the snow: it starts at the bottom middle of the picture, widens and softens on its way up,
        /// and shows the bars of the frame.
        /// </summary>
        static Sprite BakeWindowLight()
        {
            const int width = 96, height = 112;
            const float length = height / (float)CellPx; // tiles
            var pixels = new Color32[width * height];
            for (int py = 0; py < height; py++)
            for (int px = 0; px < width; px++)
            {
                float x = Mathf.Abs((px + 0.5f - width / 2f) / CellPx), y = (py + 0.5f) / CellPx;
                float half = 0.27f + 0.13f * y, soft = 0.03f + 0.09f * y;
                float light = Fade(x, half - soft, half + soft) * (1f - Fade(y, 0f, 0.1f)) * Fade(y, 0.95f, length) * (1f - 0.35f * y / length);
                // The bars blur with the distance as well.
                float bar = Mathf.Max(Fade(x, 0f, 0.05f + 0.05f * y), Fade(Mathf.Abs(y - 0.62f), 0.01f, 0.09f));
                light *= 1f - 0.5f * bar;
                pixels[py * width + px] = new Color32(255, 255, 255, (byte)Mathf.RoundToInt(Mathf.Clamp01(light) * 255f));
            }
            Directory.CreateDirectory(GeneratedDir);
            var tex = new Texture2D(width, height, TextureFormat.RGBA32, false);
            tex.SetPixels32(pixels);
            File.WriteAllBytes(WindowCookiePath, tex.EncodeToPNG());
            Object.DestroyImmediate(tex);
            AssetDatabase.ImportAsset(WindowCookiePath, ImportAssetOptions.ForceUpdate);

            var importer = (TextureImporter)AssetImporter.GetAtPath(WindowCookiePath);
            importer.textureType = TextureImporterType.Sprite;
            importer.spriteImportMode = SpriteImportMode.Single;
            importer.spritePixelsPerUnit = CellPx;
            importer.mipmapEnabled = false;
            importer.wrapMode = TextureWrapMode.Clamp;
            importer.textureCompression = TextureImporterCompression.Uncompressed;
            var settings = new TextureImporterSettings();
            importer.ReadTextureSettings(settings);
            settings.spriteMeshType = SpriteMeshType.FullRect;
            settings.spriteAlignment = (int)SpriteAlignment.BottomCenter;
            importer.SetTextureSettings(settings);
            importer.SaveAndReimport();
            return Load<Sprite>(WindowCookiePath);
        }

        /// <summary>1 up to <paramref name="from"/>, 0 past <paramref name="to"/>, smooth between.</summary>
        static float Fade(float v, float from, float to) => 1f - Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(from, to, v));

        /// <summary>
        /// Where light falls out of a house: one window in every outer wall of every room, in the middle of what the front
        /// door leaves free. A wall that is all door and corners has none.
        /// </summary>
        public static List<HouseLife.Window> Windows(ForestMapLayout.House h)
        {
            const float clear = 0.45f; // half a window and a bit of wall
            var windows = new List<HouseLife.Window>();
            foreach (var room in h.Rooms)
            {
                Wall(Vector2Int.down, room.xMin, room.xMax);
                Wall(Vector2Int.up, room.xMin, room.xMax);
                if (room.xMin == h.Rect.xMin + 1) Wall(Vector2Int.left, room.yMin, room.yMax);
                if (room.xMax == h.Rect.xMax - 1) Wall(Vector2Int.right, room.yMin, room.yMax);
            }
            return windows;

            void Wall(Vector2Int outward, float from, float to)
            {
                float door = outward.x != 0 ? h.Door.y : h.Door.x; // its cell reaches from here one tile on
                if (outward == h.DoorOutward && door + 1f > from && door < to)
                {
                    if (door - from > to - door - 1f) to = door; else from = door + 1f;
                }
                if (to - from < clear * 2f) return;
                float along = (from + to) / 2f;
                var at = outward == Vector2Int.down ? new Vector2(along, h.Rect.yMin)
                    : outward == Vector2Int.up ? new Vector2(along, h.Rect.yMax)
                    : outward == Vector2Int.left ? new Vector2(h.Rect.xMin, along) : new Vector2(h.Rect.xMax, along);
                windows.Add(new HouseLife.Window { at = at + (Vector2)outward * Eave, angle = Vector2.SignedAngle(Vector2.up, outward) });
            }
        }

        // ---------------------------------------------------------------- houses

        /// <summary>Roofs, porches, room darkness, signs of life and ruin rubble for the planned houses of a map.</summary>
        public static void BuildHouses(IReadOnlyList<ForestMapLayout.House> houses, Transform hero, SurvivorRescue rescue, string roofDir, Material unlit)
        {
            if (Directory.Exists(roofDir)) AssetDatabase.DeleteAsset(roofDir);
            Directory.CreateDirectory(roofDir);
            var root = new GameObject("Houses").transform;
            var porch = Load<Sprite>($"{HouseSprites}/porch.png");
            var rubbleWood = Load<Sprite>($"{HouseSprites}/rubble_wood.png");
            var rubbleBrick = Load<Sprite>($"{HouseSprites}/rubble_brick.png");
            var square = Load<Sprite>($"{Root}/Art/Sprites/fx_square.png");
            var smoke = Load<GameObject>(SmokePrefab).GetComponent<ParticleSystem>();
            var windowLight = Load<GameObject>(WindowPrefab).GetComponent<Light2D>();
            var roomLight = Load<GameObject>(RoomPrefab).GetComponent<Light2D>();
            var rng = new System.Random(77);

            for (int i = 0; i < houses.Count; i++)
            {
                var h = houses[i];
                var house = new GameObject($"House_{i}").transform;
                house.SetParent(root, false);
                if (h.Ruin)
                {
                    BuildRubble(h, h.Brick ? rubbleBrick : rubbleWood, house, rng);
                    continue;
                }

                var roofSprite = BakeRoof(h, $"{roofDir}/roof_{i}.png", i);
                var roofGo = new GameObject("Roof");
                roofGo.transform.SetParent(house, false);
                roofGo.transform.position = RoofOrigin(h);
                var sr = roofGo.AddComponent<SpriteRenderer>();
                sr.sprite = roofSprite;
                sr.sortingOrder = SortingOrders.Roof;
                var roof = roofGo.AddComponent<Roof>();
                roof.Configure(sr, h.Rect, hero);
                house.gameObject.AddComponent<HouseLife>().Configure(roof, rescue, Chimney(h).position + FlueInChimney, Windows(h).ToArray(),
                    smoke, windowLight, roomLight);

                var step = new GameObject("Porch").AddComponent<SpriteRenderer>();
                step.transform.SetParent(house, false);
                var outward = (Vector2)h.DoorOutward;
                step.transform.SetPositionAndRotation(new Vector2(h.Door.x + 0.5f, h.Door.y + 0.5f) + outward * (0.5f + porch.bounds.size.y / 2f),
                    Quaternion.Euler(0f, 0f, Vector2.SignedAngle(Vector2.down, outward)));
                step.sprite = porch;
                step.sortingOrder = SortingOrders.GroundProp;

                var rooms = h.Rooms;
                if (rooms.Count < 2) continue; // a one-room house opens whole
                foreach (var room in rooms)
                {
                    var fog = new GameObject("RoomFog").AddComponent<SpriteRenderer>();
                    fog.transform.SetParent(house, false);
                    const float margin = 0.4f; // reaches half over the walls, so nothing pokes out of the dark
                    var size = new Vector2(room.width + margin * 2f, room.height + margin * 2f);
                    fog.transform.position = room.center;
                    fog.transform.localScale = new Vector3(size.x / square.bounds.size.x, size.y / square.bounds.size.y, 1f);
                    fog.sprite = square;
                    fog.sharedMaterial = unlit;
                    fog.color = new Color(0.03f, 0.035f, 0.05f, 1f);
                    fog.sortingOrder = SortingOrders.RoomFog;
                    fog.gameObject.AddComponent<RoomFog>().Configure(fog, room, hero);
                }
            }
        }

        /// <summary>Broken wall pieces on each collapsed cell, some spilled outwards into the snow.</summary>
        static void BuildRubble(ForestMapLayout.House h, Sprite sprite, Transform parent, System.Random rng)
        {
            var centre = h.Rect.center;
            foreach (var cell in h.Fallen)
            {
                var at = new Vector2(cell.x + 0.5f, cell.y + 0.5f);
                var away = (at - centre).normalized;
                Piece(at + new Vector2((float)rng.NextDouble() - 0.5f, (float)rng.NextDouble() - 0.5f) * 0.3f, 1f);
                if (rng.NextDouble() < 0.6) Piece(at + away * (0.7f + (float)rng.NextDouble() * 0.4f), 0.75f);
            }

            void Piece(Vector2 position, float scale)
            {
                var sr = new GameObject("Rubble").AddComponent<SpriteRenderer>();
                sr.transform.SetParent(parent, false);
                sr.transform.SetPositionAndRotation(position, Quaternion.Euler(0f, 0f, (float)rng.NextDouble() * 360f));
                float s = scale * (0.85f + (float)rng.NextDouble() * 0.35f);
                sr.transform.localScale = new Vector3(s, s, 1f);
                sr.sprite = sprite;
                sr.sortingOrder = SortingOrders.GroundProp;
            }
        }

        // ---------------------------------------------------------------- roofs

        const int RoofPx = 48;            // pixels per tile
        const float Eave = 0.3f;          // overhang past the walls
        static readonly Vector2 RoofShadowOffset = new Vector2(0.3f, -0.45f);
        const float RoofShadowSoft = 0.18f;

        static Vector2 RoofOrigin(ForestMapLayout.House h) =>
            new Vector2(h.Rect.xMin - Eave, h.Rect.yMin - Eave + RoofShadowOffset.y - RoofShadowSoft);

        /// <summary>A brick stack on the north slope, a quarter of the way along.</summary>
        static Rect Chimney(ForestMapLayout.House h) => new Rect(h.Rect.xMin + h.Rect.width * 0.27f, h.Rect.yMax - 1.6f, 0.62f, 0.62f);

        /// <summary>The middle of the flue, as <see cref="ChimneyPixel"/> paints it.</summary>
        static readonly Vector2 FlueInChimney = new Vector2(0.31f, 0.38f);

        /// <summary>
        /// A hip roof: four slopes, each pixel on the slope of its nearest eave, toned for light from the north-west so
        /// the roof reads as a volume. Log houses get grey corrugated шифер, brick ones red tin with rust at the seams.
        /// A chimney on the north slope; the roof's soft shadow on the snow is part of the sprite.
        /// </summary>
        static Sprite BakeRoof(ForestMapLayout.House h, string path, int seed)
        {
            float k = RoofPx / 60f; // the mock-up was tuned at 60 px per tile
            var origin = RoofOrigin(h);
            float rw = h.Rect.width + Eave * 2f, rh = h.Rect.height + Eave * 2f;
            float rx0 = h.Rect.xMin - Eave, ry0 = h.Rect.yMin - Eave;
            int texW = Mathf.CeilToInt((rw + RoofShadowOffset.x + RoofShadowSoft) * RoofPx);
            int texH = Mathf.CeilToInt((ry0 + rh - origin.y) * RoofPx);
            float W = rw * RoofPx, H = rh * RoofPx, top = Mathf.Min(W, H) / 2f;
            bool slate = !h.Brick;
            var baseCol = slate ? new Color(0x8f / 255f, 0x94 / 255f, 0x93 / 255f) : new Color(0x8a / 255f, 0x44 / 255f, 0x34 / 255f);
            var outline = new Color(0x1c / 255f, 0x1a / 255f, 0x19 / 255f);
            var snowShadow = new Color(14 / 255f, 20 / 255f, 32 / 255f);
            var chimney = Chimney(h);
            var chimneyShadow = new Rect(chimney.x + 0.13f, chimney.y - 0.17f, chimney.width, chimney.height);

            var pixels = new Color32[texW * texH];
            for (int py = 0; py < texH; py++)
            for (int px = 0; px < texW; px++)
            {
                float wx = origin.x + (px + 0.5f) / RoofPx, wy = origin.y + (py + 0.5f) / RoofPx;
                float u = (wx - rx0) * RoofPx, v = (ry0 + rh - wy) * RoofPx; // v from the top (north) edge
                Color col;
                if (u >= 0f && u < W && v >= 0f && v < H)
                {
                    col = RoofPixel(u, v, W, H, top, k, slate, baseCol, outline, seed);
                    if (chimneyShadow.Contains(new Vector2(wx, wy)) && !chimney.Contains(new Vector2(wx, wy))) col = Color.Lerp(col, snowShadow, 0.35f);
                    if (chimney.Contains(new Vector2(wx, wy))) col = ChimneyPixel(wx - chimney.x, wy - chimney.y, chimney.width, k, outline);
                }
                else
                {
                    // The roof's shadow on the ground: the roof rect shifted south-east, with a soft edge.
                    float sx0 = rx0 + RoofShadowOffset.x, sy0 = ry0 + RoofShadowOffset.y;
                    float dx = Mathf.Max(sx0 - wx, wx - (sx0 + rw), 0f), dy = Mathf.Max(sy0 - wy, wy - (sy0 + rh), 0f);
                    float a = 0.38f * Mathf.Clamp01(1f - Mathf.Sqrt(dx * dx + dy * dy) / RoofShadowSoft);
                    col = new Color(snowShadow.r, snowShadow.g, snowShadow.b, a);
                }
                pixels[py * texW + px] = col;
            }
            var tex = new Texture2D(texW, texH, TextureFormat.RGBA32, false);
            tex.SetPixels32(pixels);
            File.WriteAllBytes(path, tex.EncodeToPNG());
            Object.DestroyImmediate(tex);
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate);

            var importer = (TextureImporter)AssetImporter.GetAtPath(path);
            importer.textureType = TextureImporterType.Sprite;
            importer.spriteImportMode = SpriteImportMode.Single;
            importer.spritePixelsPerUnit = RoofPx;
            importer.mipmapEnabled = false;
            importer.alphaIsTransparency = true;
            importer.filterMode = FilterMode.Bilinear;
            importer.wrapMode = TextureWrapMode.Clamp;
            importer.maxTextureSize = 1024;
            importer.textureCompression = TextureImporterCompression.CompressedHQ;
            var settings = new TextureImporterSettings();
            importer.ReadTextureSettings(settings);
            settings.spriteMeshType = SpriteMeshType.FullRect;
            settings.spriteAlignment = (int)SpriteAlignment.BottomLeft;
            importer.SetTextureSettings(settings);
            importer.SaveAndReimport();
            return AssetDatabase.LoadAssetAtPath<Sprite>(path);
        }

        static Color RoofPixel(float u, float v, float W, float H, float top, float k, bool slate, Color baseCol, Color outline, int seed)
        {
            // Distance to each eave; the nearest one owns the pixel, the gap to the second marks the hips and ridge.
            float dn = v, ds = H - 1f - v, dw = u, de = W - 1f - u;
            char side = 'n'; float dist = dn;
            if (ds < dist) { side = 's'; dist = ds; }
            if (dw < dist) { side = 'w'; dist = dw; }
            if (de < dist) { side = 'e'; dist = de; }
            var sorted = new[] { dn, ds, dw, de };
            System.Array.Sort(sorted);
            float gap = sorted[1] - sorted[0];
            if (dist < 3f * k) return outline;
            if (gap < 2.5f * k) return baseCol * 1.3f;   // hip and ridge caps
            if (gap < 4f * k) return outline * 1.5f;
            float along = side == 'n' || side == 's' ? u : v; // parallel to the eave

            Color col;
            if (slate)
            {
                // Corrugated sheets running down the slope, overlapping in rows; staggered seams; weathering and lichen.
                float rowH = 46f * k;
                int row = Mathf.FloorToInt(dist / rowH);
                float inRow = dist - row * rowH, shift = (row & 1) == 1 ? 36f * k : 0f;
                float m = 0.86f + 0.16f * Mathf.Cos(along / (13f * k) * Mathf.PI * 2f);
                if (inRow < 3f * k) m *= 0.62f; else if (inRow < 5f * k) m *= 1.08f;
                if (Mathf.Repeat(along + shift, 72f * k) < 1.5f * k) m *= 0.85f;
                m *= 0.92f + 0.12f * Fbm(u * 0.02f / k, v * 0.02f / k, 91 + row + seed);
                col = baseCol * m;
                float lichen = Fbm(u * 0.03f / k, v * 0.03f / k, 95 + seed);
                if (lichen > 0.68f) col = Color.Lerp(col, new Color(104 / 255f, 112 / 255f, 86 / 255f), Mathf.Clamp01((lichen - 0.68f) * 4f) * 0.5f);
            }
            else
            {
                // Painted tin with standing seams down the slope, rust bleeding from the seams.
                float seam = Mathf.Repeat(along, 24f * k);
                float m = seam < 2f * k ? 1.25f : seam < 3.5f * k ? 0.6f : 0.96f + 0.06f * GroundBlend.Noise(along * 0.1f / k, dist * 0.02f / k, 97 + seed);
                col = baseCol * m;
                float rust = Fbm(u * 0.025f / k, v * 0.05f / k, 98 + seed) + (seam < 4f * k ? 0.12f : 0f);
                if (rust > 0.62f) col = Color.Lerp(col, new Color(96 / 255f, 62 / 255f, 40 / 255f), Mathf.Clamp01((rust - 0.62f) * 4f) * 0.7f);
            }
            float light = side == 'n' ? 1.14f : side == 'w' ? 0.98f : side == 'e' ? 0.8f : 0.7f;
            col *= light * (0.9f + 0.1f * dist / top);
            if (dist < 8f * k) col *= 0.8f; // gutter / eave board
            col.a = 1f;
            return col;
        }

        static Color ChimneyPixel(float x, float y, float size, float k, Color outline)
        {
            float edge = 3f * k / RoofPx;
            if (x < edge || y < edge || x > size - edge || y > size - edge) return outline;
            if (x > size * 0.25f && x < size * 0.75f && y > size * 0.4f && y < size * 0.82f) return new Color(42 / 255f, 26 / 255f, 20 / 255f); // the flue
            return y < size * 0.28f ? new Color(92 / 255f, 42 / 255f, 31 / 255f) : new Color(122 / 255f, 59 / 255f, 44 / 255f);
        }

        static float Fbm(float x, float y, int seed) =>
            GroundBlend.Noise(x, y, seed) * 0.6f + GroundBlend.Noise(x * 2.1f, y * 2.1f, seed + 7) * 0.3f + GroundBlend.Noise(x * 4.3f, y * 4.3f, seed + 13) * 0.1f;

        static float Sq(float x) => x * x;

        static T Load<T>(string path) where T : Object =>
            AssetDatabase.LoadAssetAtPath<T>(path) ?? throw new FileNotFoundException($"{path} missing — run Tools/render-sprites.ps1");
    }
}
