using System.IO;
using SnowTD.AI;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.UI;
using SnowTD.World;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.Rendering.Universal;
using UnityEngine.SceneManagement;
using UnityEngine.Tilemaps;
using UnityEngine.UIElements;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Builds the stage-1 project content through the Editor API (no hand-written scene YAML):
    /// sprite import settings, tiles, configs, input asset, player prefab, Boot/MainMenu/TestMap scenes.
    /// Safe to re-run: assets are updated in place, scenes are regenerated.
    /// Batch: -executeMethod SnowTD.EditorTools.ProjectSetup.RunAllAndExit
    /// </summary>
    public static class ProjectSetup
    {
        const string Root = "Assets/_Project";
        const string SpritesDir = Root + "/Art/Sprites";
        const string TilesDir = Root + "/Art/Tiles";
        const string ConfigDir = Root + "/Data/Config";
        const string PrefabsDir = Root + "/Prefabs";
        const string ScenesDir = Root + "/Scenes";
        const string SettingsDir = Root + "/Settings";
        const string UiDir = Root + "/UI";
        const string InputPath = SettingsDir + "/SnowTDControls.inputactions";
        const int PixelsPerUnit = 64;

        static readonly Color SnowBackground = new Color32(0xe6, 0xec, 0xf0, 0xff);
        static readonly Color NightBackground = new Color32(0x0b, 0x14, 0x26, 0xff);

        [MenuItem("SnowTD/Rebuild Stage Content")]
        public static void RunAll()
        {
            ConfigureSprites();
            AtmosphereContentSetup.CreateAssets();
            TerrainContentSetup.ConfigureImports();
            TerrainContentSetup.ConfigureSorting();
            ZombielandContentSetup.ConfigureImports();
            PawnContentSetup.ConfigureImports();
            PawnContentSetup.ConfigureWeaponImports();
            PawnContentSetup.CreateSpriteSet();
            var input = WriteInputAsset();
            var playerConfig = LoadOrCreate<PlayerConfig>($"{ConfigDir}/PlayerConfig.asset");
            LoadOrCreate<CameraConfig>($"{ConfigDir}/CameraConfig.asset");
            CreateTiles();
            CreatePanelSettings();

            CombatContentSetup.ConfigurePhysics();
            var unlit = CombatContentSetup.UnlitMaterial();
            var ammo = CombatContentSetup.CreateAmmo();
            var weapons = CombatContentSetup.CreateWeapons();
            PawnContentSetup.AssignHeldSprites();
            CombatContentSetup.ApplyWeaponMotion(weapons);
            PawnContentSetup.MeasureHeldSprites();
            var grenades = CombatContentSetup.CreateGrenades();
            var loadout = CombatContentSetup.CreateLoadout(ammo, weapons, grenades);
            CombatContentSetup.CreateJourneyLoadout(ammo, weapons, grenades);
            CombatContentSetup.BuildPrefabs(unlit);
            ZombieContentSetup.CreateFlowConfig();
            ZombieContentSetup.CreateTypes();
            ZombieContentSetup.BuildPrefabs(unlit);
            var zombieland = ZombielandContentSetup.CreateSpriteSet();
            ZombielandContentSetup.UpdateZombiePrefab(zombieland);
            ZombielandContentSetup.BuildPrefabs(zombieland);
            ZombielandContentSetup.CreateTypes();
            ZombielandContentSetup.AssignLooks();
            DayNightContentSetup.CreateConfigs();
            JourneyContentSetup.CreateConfigs();
            ZombielandContentSetup.AddToWaves();
            DayNightContentSetup.UpdatePrefabs();
            SurvivalContentSetup.CreateConfigs();
            SurvivalContentSetup.UpdatePrefabs();
            AlliesContentSetup.CreateContent();
            AlliesContentSetup.BuildPrefabs();
            ResourceContentSetup.BuildPrefabs();
            ResourceContentSetup.BuildCachePrefabs();
            ResourceContentSetup.BuildStorePrefabs();
            TurretContentSetup.BuildPrefabs(TurretContentSetup.CreateTypes());
            BuildingContentSetup.CreateContent(unlit);
            AudioContentSetup.ConfigureImports();
            AudioContentSetup.CreateBank();
            AudioContentSetup.AssignWeaponSounds();
            SaveContentSetup.CreateCatalog();

            BuildPlayerPrefab(playerConfig, input, loadout);
            TerrainContentSetup.BuildTreePrefabs();
            HouseContentSetup.BuildWallShadowTile();
            HouseContentSetup.BuildLifePrefabs();
            AssetDatabase.SaveAssets();

            // NewScene unloads unused assets, so each scene builder re-loads what it references by path.
            BuildBootScene();
            BuildMainMenuScene();
            BuildTestMapScene();
            BuildForestScene();
            RegisterBuildScenes();

            if (AssetDatabase.LoadAssetAtPath<SceneAsset>("Assets/Scenes/SampleScene.unity") != null)
                AssetDatabase.DeleteAsset("Assets/Scenes");

            AssetDatabase.SaveAssets();
            VerifyScenes();
            Debug.Log("[ProjectSetup] Stage content rebuilt.");
        }

        /// <summary>Reopens the saved scenes and fails loudly if any serialized reference was lost.</summary>
        static void VerifyScenes()
        {
            EditorSceneManager.OpenScene($"{ScenesDir}/{SceneNames.MainMenu}.unity");
            Require(Object.FindFirstObjectByType<UIDocument>().panelSettings, "MainMenu UIDocument.panelSettings");

            EditorSceneManager.OpenScene($"{ScenesDir}/{SceneNames.TestMap}.unity");
            Require(new SerializedObject(Object.FindFirstObjectByType<CameraRig>()).FindProperty("config").objectReferenceValue, "CameraRig.config");
            Require(new SerializedObject(Object.FindFirstObjectByType<PauseMenuController>()).FindProperty("actions").objectReferenceValue, "PauseMenu.actions");
            foreach (var doc in Object.FindObjectsByType<UIDocument>(FindObjectsSortMode.None))
                Require(doc.panelSettings, $"{doc.name} UIDocument.panelSettings");
            RequireField<HudController>("weapons");
            RequireField<ProjectileSystem>("tracerMaterial");
            RequireField<BloodFx>("dripSprite");
            RequireField<GrenadeFxLibrary>("smokePrefab");
            RequireField<PlayerWeapons>("loadout");
            RequireField<PlayerGrenades>("grenadePrefab");
            RequireField<FlowFieldService>("ground");
            RequireField<ZombieManager>("prefab");
            RequireField<ZombieSpawner>("player");
            RequireField<SnowTD.Building.BuildModeController>("catalog");
            RequireField<SnowTD.Building.BuildModeController>("sitePrefab");
            RequireField<BuildHudController>("builder");
            RequireField<SnowTD.Survival.Survivor>("config");
            RequireField<SnowTD.World.GroundSurface>("ground");
            RequireField<SnowTD.World.WeatherController>("config");
            RequireField<FxPool>("glowMaterial");
            RequireField<SnowTD.World.AtmosphereController>("config");
            RequireField<SnowTD.World.AtmosphereController>("sun");
            RequireField<SnowTD.World.SnowOverlay>("litSnow");
            RequireField<Breath>("steam");
            if (Object.FindFirstObjectByType<SnowTD.World.ForestWind>() == null) throw new System.InvalidOperationException("No wind for the trees on the test map");
            RequireField<SurvivalHudController>("survivor");
            RequireField<SnowTD.Allies.AllyRoster>("prefab");
            RequireField<SnowTD.Allies.RadioController>("config");
            RequireField<AlliesHudController>("actions");
            if (Object.FindFirstObjectByType<SnowTD.Economy.BaseStorage>() == null) throw new System.InvalidOperationException("No base storage on the test map");
            if (Object.FindFirstObjectByType<BaseCore>() == null) throw new System.InvalidOperationException("No base core on the test map");
            if (Object.FindObjectsByType<SnowTD.Defense.Turret>(FindObjectsSortMode.None).Length != 2)
                throw new System.InvalidOperationException("Expected two turrets on the test map");
            RequireField<SnowTD.Defense.Turret>("definition");
            if (Object.FindFirstObjectByType<WallHealthMap>() == null) throw new System.InvalidOperationException("Walls have no WallHealthMap");
            if (Object.FindObjectsByType<WeaponPickup>(FindObjectsSortMode.None).Length != 2)
                throw new System.InvalidOperationException("Expected two weapon pickups on the test map");
            var ground = GameObject.Find("Grid/Ground").GetComponent<Tilemap>();
            if (ground.GetUsedTilesCount() == 0) throw new System.InvalidOperationException("TestMap ground tilemap is empty");
            var playerSo = new SerializedObject(Object.FindFirstObjectByType<PlayerController>());
            Require(playerSo.FindProperty("config").objectReferenceValue, "PlayerController.config");
            Require(playerSo.FindProperty("actions").objectReferenceValue, "PlayerController.actions");
        }

        static void RequireField<T>(string field) where T : Object
        {
            var obj = Object.FindFirstObjectByType<T>() ?? throw new System.InvalidOperationException($"No {typeof(T).Name} in scene");
            Require(new SerializedObject(obj).FindProperty(field).objectReferenceValue, $"{typeof(T).Name}.{field}");
        }

        static void Require(Object value, string what)
        {
            if (value == null) throw new System.InvalidOperationException($"[ProjectSetup] Missing reference: {what}");
        }

        public static void RunAllAndExit()
        {
            try { RunAll(); EditorApplication.Exit(0); }
            catch (System.Exception e) { Debug.LogException(e); EditorApplication.Exit(1); }
        }

        // ---------- assets ----------

        static void ConfigureSprites()
        {
            foreach (var guid in AssetDatabase.FindAssets("t:Texture2D", new[] { SpritesDir }))
            {
                var path = AssetDatabase.GUIDToAssetPath(guid);
                if (path.Contains("/Pawn/") || path.Contains("/Weapons/")) continue; // PawnContentSetup.ConfigureImports / ConfigureWeaponImports
                if (TerrainContentSetup.IsTerrainArt(path)) continue; // TerrainContentSetup.ConfigureImports
                if (ZombielandContentSetup.IsZombielandArt(path)) continue; // ZombielandContentSetup.ConfigureImports
                var importer = (TextureImporter)AssetImporter.GetAtPath(path);
                importer.textureType = TextureImporterType.Sprite;
                importer.spriteImportMode = SpriteImportMode.Single;
                importer.spritePixelsPerUnit = PixelsPerUnit;
                importer.filterMode = FilterMode.Bilinear;
                importer.mipmapEnabled = false;
                importer.alphaIsTransparency = true;
                importer.wrapMode = TextureWrapMode.Clamp;
                importer.textureCompression = TextureImporterCompression.Uncompressed;
                var settings = new TextureImporterSettings();
                importer.ReadTextureSettings(settings);
                settings.spriteMeshType = SpriteMeshType.FullRect;
                settings.spriteAlignment = (int)SpriteAlignment.Center;
                importer.SetTextureSettings(settings);
                importer.SaveAndReimport();
            }
        }

        /// <summary>Only the controls: a new action does not need the scenes rebuilt.</summary>
        [MenuItem("SnowTD/Rebuild Input Asset")]
        public static void RebuildInput() => WriteInputAsset();

        static InputActionAsset WriteInputAsset()
        {
            var asset = InputDefinition.CreateAsset();
            File.WriteAllText(InputPath, asset.ToJson());
            Object.DestroyImmediate(asset);
            AssetDatabase.ImportAsset(InputPath, ImportAssetOptions.ForceUpdate);
            return AssetDatabase.LoadAssetAtPath<InputActionAsset>(InputPath);
        }

        static T LoadOrCreate<T>(string path) where T : ScriptableObject
        {
            var existing = AssetDatabase.LoadAssetAtPath<T>(path);
            if (existing != null) return existing;
            var created = ScriptableObject.CreateInstance<T>();
            AssetDatabase.CreateAsset(created, path);
            return created;
        }

        static Sprite Sprite(string name)
        {
            var sprite = AssetDatabase.LoadAssetAtPath<Sprite>($"{SpritesDir}/{name}.png");
            if (sprite == null) throw new FileNotFoundException($"Sprite '{name}' missing — run Tools/render-sprites.ps1");
            return sprite;
        }

        sealed class TileSet
        {
            public TileBase Snow, SnowDeep, Path, Dirt, Ice, Floor, WallWood, WallMetal, WallBrick, FloorRuin, WallWoodRuin, WallBrickRuin;
        }

        static TileSet CreateTiles()
        {
            return new TileSet
            {
                Snow = TerrainContentSetup.Tile("tile_snow", Tile.ColliderType.None),
                SnowDeep = TerrainContentSetup.Tile("tile_snow_deep", Tile.ColliderType.None),
                Path = TerrainContentSetup.Tile("tile_path", Tile.ColliderType.None),
                Dirt = TerrainContentSetup.Tile("tile_dirt", Tile.ColliderType.None),
                Ice = TerrainContentSetup.Tile("tile_ice", Tile.ColliderType.None),
                Floor = TerrainContentSetup.Tile("tile_floor", Tile.ColliderType.None),
                WallWood = TerrainContentSetup.Tile("wall_wood", Tile.ColliderType.Grid, connected: true),
                WallMetal = TerrainContentSetup.Tile("wall_metal", Tile.ColliderType.Grid, connected: true),
                WallBrick = TerrainContentSetup.Tile("wall_brick", Tile.ColliderType.Grid, connected: true),
                FloorRuin = TerrainContentSetup.Tile("tile_floor_ruin", Tile.ColliderType.None),
                WallWoodRuin = TerrainContentSetup.Tile("wall_wood_ruin", Tile.ColliderType.Grid, connected: true),
                WallBrickRuin = TerrainContentSetup.Tile("wall_brick_ruin", Tile.ColliderType.Grid, connected: true),
            };
        }

        static PanelSettings CreatePanelSettings()
        {
            const string themePath = UiDir + "/SnowTDTheme.tss";
            if (!File.Exists(themePath))
            {
                File.WriteAllText(themePath, "@import url(\"unity-theme://default\");\n");
                AssetDatabase.ImportAsset(themePath);
            }
            var panel = LoadOrCreate<PanelSettings>($"{SettingsDir}/SnowTDPanelSettings.asset");
            panel.themeStyleSheet = AssetDatabase.LoadAssetAtPath<ThemeStyleSheet>(themePath);
            panel.scaleMode = PanelScaleMode.ScaleWithScreenSize;
            panel.referenceResolution = new Vector2Int(1920, 1080);
            panel.screenMatchMode = PanelScreenMatchMode.MatchWidthOrHeight;
            panel.match = 0.5f;
            EditorUtility.SetDirty(panel);
            return panel;
        }

        static GameObject BuildPlayerPrefab(PlayerConfig config, InputActionAsset input, LoadoutConfig loadout)
        {
            var root = new GameObject("Player") { layer = Layers.Player };
            var rb = root.AddComponent<Rigidbody2D>();
            rb.gravityScale = 0f;
            rb.freezeRotation = true;
            rb.collisionDetectionMode = CollisionDetectionMode2D.Continuous;
            rb.interpolation = RigidbodyInterpolation2D.Interpolate;
            root.AddComponent<CircleCollider2D>().radius = 0.32f;

            var visual = new GameObject("Visual").transform;
            visual.SetParent(root.transform, false);
            var pawn = PawnContentSetup.AttachPawn(visual, Load<PawnSpriteSet>(PawnContentSetup.SpriteSetPath), PawnContentSetup.HeroLook);
            AtmosphereContentSetup.AddBreath(pawn);

            var controller = root.AddComponent<PlayerController>();
            var so = new SerializedObject(controller);
            so.FindProperty("config").objectReferenceValue = config;
            so.FindProperty("actions").objectReferenceValue = input;
            so.FindProperty("visualRoot").objectReferenceValue = visual;
            so.FindProperty("pawn").objectReferenceValue = pawn;
            so.ApplyModifiedPropertiesWithoutUndo();

            root.AddComponent<Health>();
            root.AddComponent<Bleeder>();
            SetRefs(root.AddComponent<PlayerWeapons>(), ("loadout", loadout), ("actions", input));
            SetRefs(root.AddComponent<PlayerGrenades>(), ("loadout", loadout), ("actions", input),
                ("grenadePrefab", Load<GameObject>($"{PrefabsDir}/Grenade.prefab").GetComponent<GrenadeProjectile>()));
            SetRefs(root.AddComponent<PlayerInteractor>(), ("actions", input));
            SetRefs(root.AddComponent<HeroCommander>(), ("actions", input));
            SetRefs(root.AddComponent<PlayerBuilder>(), ("actions", input));
            SurvivalContentSetup.AddToPlayer(root, input);
            // No shadow caster on the hero: the flashlight shines from inside his collider and would be blocked.

            var prefab = PrefabUtility.SaveAsPrefabAsset(root, $"{PrefabsDir}/Player.prefab");
            Object.DestroyImmediate(root);
            return prefab;
        }

        static Transform SpriteChild(string name, Transform parent, Sprite sprite, int order)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var sr = go.AddComponent<SpriteRenderer>();
            sr.sprite = sprite;
            sr.sortingOrder = order;
            return go.transform;
        }

        // ---------- scenes ----------

        static Scene NewScene() => EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

        static Camera AddCamera(Color background, float size)
        {
            var go = new GameObject("Main Camera") { tag = "MainCamera" };
            go.transform.position = new Vector3(0f, 0f, -10f);
            var cam = go.AddComponent<Camera>();
            cam.orthographic = true;
            cam.orthographicSize = size;
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = background;
            go.AddComponent<UniversalAdditionalCameraData>();
            return cam;
        }

        static Light2D AddGlobalLight(float intensity)
        {
            var light = new GameObject("Global Light 2D").AddComponent<Light2D>();
            light.lightType = Light2D.LightType.Global;
            light.intensity = intensity;
            light.color = Color.white;
            return light;
        }

        static void AddUi(string name, PanelSettings panel, string uxml, int sortingOrder)
        {
            var go = new GameObject(name);
            var doc = go.AddComponent<UIDocument>();
            doc.panelSettings = panel;
            doc.visualTreeAsset = AssetDatabase.LoadAssetAtPath<VisualTreeAsset>($"{UiDir}/{uxml}");
            doc.sortingOrder = sortingOrder;
        }

        static void BuildBootScene()
        {
            NewScene();
            AddCamera(NightBackground, 5f);
            new GameObject("Boot").AddComponent<BootLoader>();
            new GameObject("DevScreenshot").AddComponent<DevScreenshot>();
            EditorSceneManager.SaveScene(SceneManager.GetActiveScene(), $"{ScenesDir}/{SceneNames.Boot}.unity");
        }

        static void SetRefs(Object target, params (string field, Object value)[] refs)
        {
            var so = new SerializedObject(target);
            foreach (var (field, value) in refs)
            {
                var prop = so.FindProperty(field) ?? throw new System.ArgumentException($"{target.GetType().Name}.{field} not found");
                prop.objectReferenceValue = value;
            }
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        static T Load<T>(string path) where T : Object
        {
            var asset = AssetDatabase.LoadAssetAtPath<T>(path);
            if (asset == null) throw new FileNotFoundException($"{typeof(T).Name} not found at {path}");
            return asset;
        }

        static void BuildMainMenuScene()
        {
            NewScene();
            var panel = Load<PanelSettings>($"{SettingsDir}/SnowTDPanelSettings.asset");
            AddCamera(NightBackground, 5f);
            AddUi("MainMenuUI", panel, "MainMenu.uxml", 0);
            GameObject.Find("MainMenuUI").AddComponent<MainMenuController>();
            EditorSceneManager.SaveScene(SceneManager.GetActiveScene(), $"{ScenesDir}/{SceneNames.MainMenu}.unity");
        }

        /// <summary>What differs between maps; everything else in a playable scene is shared.</summary>
        sealed class WorldSpec
        {
            public string Scene;
            public float HalfSize;
            public Vector3 PlayerSpawn;
            public Vector2 CorePosition;
            public Vector2[] Lamps = System.Array.Empty<Vector2>();
            public string GroundDir;
            public System.Action<Tilemap, Tilemap, Transform, GameObject[], TileSet> Paint;
            /// <summary>Map-specific objects once the player exists (shooting range, scavenging props…).</summary>
            public System.Action<GameObject, Transform> Extras;
            public bool Defenses;
            /// <summary>Journey location: no camp until the player lights one, endless clock, night arena, the road on.</summary>
            public bool Journey;
            public Vector2 LeavePoint;
        }

        static void BuildTestMapScene() => BuildWorldScene(new WorldSpec
        {
            Scene = SceneNames.TestMap,
            HalfSize = TestMapLayout.HalfSize,
            PlayerSpawn = TestMapLayout.PlayerSpawn,
            CorePosition = TestMapLayout.CorePosition,
            Lamps = TestMapLayout.LampPositions,
            GroundDir = Root + "/Art/Generated/TestMapGround",
            Paint = (ground, walls, trees, treePrefabs, tiles) => TestMapLayout.Paint(ground, walls, trees, treePrefabs, tiles.Snow, tiles.SnowDeep,
                tiles.Path, tiles.Dirt, tiles.Ice, tiles.WallWood, tiles.WallMetal),
            Extras = (player, trees) => { BuildShootingRange(player); ResourceContentSetup.PlaceOnTestMap(trees); },
            Defenses = true,
        });

        /// <summary>«Лесной хутор»: the first journey location — big, forested, an abandoned village, no camp until the player lights one.</summary>
        static void BuildForestScene()
        {
            ForestMapLayout.Props props = null;
            BuildWorldScene(new WorldSpec
            {
                Scene = SceneNames.Forest,
                HalfSize = ForestMapLayout.HalfSize,
                PlayerSpawn = ForestMapLayout.PlayerSpawn,
                Journey = true,
                LeavePoint = ForestMapLayout.LeavePoint,
                GroundDir = Root + "/Art/Generated/ForestGround",
                Paint = (ground, walls, trees, treePrefabs, tiles) => props = ForestMapLayout.Paint(ground, walls, trees, treePrefabs, tiles.Snow,
                    tiles.SnowDeep, tiles.Path, tiles.Dirt, tiles.Ice, tiles.Floor, tiles.FloorRuin, tiles.WallWood, tiles.WallBrick,
                    tiles.WallWoodRuin, tiles.WallBrickRuin),
                Extras = (player, trees) =>
                {
                    var root = new GameObject("Village").transform;
                    foreach (var (prefab, position, angle) in props.Items) Place(prefab, position, angle, root);
                    foreach (var c in props.Caches)
                        ResourceContentSetup.FillCache(Place(c.kind == CacheKind.WeaponCase ? ResourceContentSetup.WeaponCase : ResourceContentSetup.Stash, c.position, 0f, root),
                            c.kind, c.weapon, c.ammo, c.rounds, c.blueprint);
                    if (props.Store.HasValue)
                        ResourceContentSetup.FillStore(Place(ResourceContentSetup.SteelDoor, props.Store.Value.door, props.Store.Value.angle, root), props.Store.Value.guards);
                    foreach (var crate in props.ArmyCrates) Place(ResourceContentSetup.ArmyCrate, crate, 0f, root);
                    var rescue = AddSurvivorRescue(props.Hideouts);
                    // On the journey the hero sets out with a pistol and a shotgun; the rest is found.
                    var journey = Load<LoadoutConfig>(CombatContentSetup.JourneyLoadoutPath);
                    SetRefs(player.GetComponent<PlayerWeapons>(), ("loadout", journey));
                    SetRefs(player.GetComponent<PlayerGrenades>(), ("loadout", journey));
                    HouseContentSetup.BuildHouses(props.Houses, player.transform, rescue, Root + "/Art/Generated/ForestRoofs",
                        Load<Material>(CombatContentSetup.UnlitMaterialPath));
                },
            });
        }

        static void BuildWorldScene(WorldSpec spec)
        {
            NewScene();
            var tiles = CreateTiles();
            var playerPrefab = Load<GameObject>($"{PrefabsDir}/Player.prefab");
            var treePrefabs = TerrainContentSetup.LoadTreePrefabs();
            var cameraConfig = Load<CameraConfig>($"{ConfigDir}/CameraConfig.asset");
            var panel = Load<PanelSettings>($"{SettingsDir}/SnowTDPanelSettings.asset");
            var input = Load<InputActionAsset>(InputPath);
            var unlit = Load<Material>(CombatContentSetup.UnlitMaterialPath);
            var globalLight = AddGlobalLight(1f);

            var grid = new GameObject("Grid").AddComponent<Grid>();
            var ground = TilemapLayer("Ground", grid.transform, SortingOrders.Ground, false);
            var walls = TilemapLayer("Walls", grid.transform, SortingOrders.Walls, true);
            walls.gameObject.layer = Layers.Obstacles;
            LightingSetup.CastShadow(walls.gameObject); // fires, lamps and the flashlight throw wall shadows
            var wallSurfaces = walls.gameObject.AddComponent<TileSurfaceMap>();
            var wsSo = new SerializedObject(wallSurfaces);
            var entries = wsSo.FindProperty("entries");
            entries.arraySize = 5;
            WriteTileSurface(entries.GetArrayElementAtIndex(0), tiles.WallWood, 2f, 3f);
            WriteTileSurface(entries.GetArrayElementAtIndex(1), tiles.WallMetal, 4f, 6f);
            WriteTileSurface(entries.GetArrayElementAtIndex(2), tiles.WallBrick, 5f, 8f);
            WriteTileSurface(entries.GetArrayElementAtIndex(3), tiles.WallWoodRuin, 2f, 3f);
            WriteTileSurface(entries.GetArrayElementAtIndex(4), tiles.WallBrickRuin, 5f, 8f);
            wsSo.ApplyModifiedPropertiesWithoutUndo();
            var treesRoot = new GameObject("Trees").transform;

            spec.Paint(ground, walls, treesRoot, treePrefabs, tiles);
            HouseContentSetup.AddWallShadows(walls);
            GroundBaker.Bake(ground, new[]
            {
                (tiles.Snow, "tile_snow", false), (tiles.SnowDeep, "tile_snow_deep", false), (tiles.Path, "tile_path", false),
                (tiles.Dirt, "tile_dirt", false), (tiles.Ice, "tile_ice", false), (tiles.Floor, "tile_floor", true),
                (tiles.FloorRuin, "tile_floor_ruin", false),
            }, spec.GroundDir);

            var bounds = new GameObject("MapBounds") { layer = Layers.Obstacles }.AddComponent<EdgeCollider2D>();
            float h = spec.HalfSize;
            bounds.points = new[] { new Vector2(-h, -h), new Vector2(-h, h), new Vector2(h, h), new Vector2(h, -h), new Vector2(-h, -h) };

            var player = (GameObject)PrefabUtility.InstantiatePrefab(playerPrefab);
            player.transform.position = spec.PlayerSpawn;
            var controller = player.GetComponent<PlayerController>();
            var playerWeapons = player.GetComponent<PlayerWeapons>();

            var systems = new GameObject("CombatSystems");
            SetRefs(systems.AddComponent<ProjectileSystem>(), ("tracerMaterial", AtmosphereContentSetup.Glow));
            SetRefs(systems.AddComponent<FxPool>(), ("dotSprite", Sprite("fx_dot")), ("unlitMaterial", unlit),
                ("softSprite", Sprite("fx_soft")), ("glowMaterial", AtmosphereContentSetup.Glow));
            SetRefs(systems.AddComponent<CasingPool>(), ("brassSprite", Sprite("Fx/casing_brass")),
                ("shellSprite", Sprite("Fx/casing_shell")), ("magazineSprite", Sprite("Fx/magazine")));
            CombatContentSetup.AddBloodFx(systems, AtmosphereContentSetup.Glow);
            SetRefs(systems.AddComponent<GrenadeFxLibrary>(),
                ("firePrefab", Load<GameObject>($"{PrefabsDir}/FireArea.prefab").GetComponent<FireArea>()),
                ("smokePrefab", Load<GameObject>($"{PrefabsDir}/SmokeCloud.prefab").GetComponent<SmokeCloud>()));

            var crosshair = new GameObject("Crosshair");
            var line = crosshair.AddComponent<LineRenderer>();
            line.sharedMaterial = unlit;
            line.startWidth = line.endWidth = 0.035f;
            line.sortingOrder = SortingOrders.Overlay;
            SetRefs(crosshair.AddComponent<Crosshair>(), ("player", controller), ("weapons", playerWeapons),
                ("commander", player.GetComponent<HeroCommander>()));

            spec.Extras?.Invoke(player, treesRoot);
            BuildHorde(player, ground, walls, tiles, spec.Journey ? (Vector2?)null : spec.CorePosition, spec.Defenses);

            var cam = AddCamera(SnowBackground, cameraConfig.orthographicSize);
            cam.transform.position = new Vector3(spec.PlayerSpawn.x, spec.PlayerSpawn.y, -10f);
            var rig = cam.gameObject.AddComponent<CameraRig>();
            var rigSo = new SerializedObject(rig);
            rigSo.FindProperty("config").objectReferenceValue = cameraConfig;
            rigSo.FindProperty("target").objectReferenceValue = player.GetComponent<PlayerController>();
            rigSo.FindProperty("actions").objectReferenceValue = input;
            rigSo.ApplyModifiedPropertiesWithoutUndo();

            var playerSo = new SerializedObject(player.GetComponent<PlayerController>());
            playerSo.FindProperty("viewCamera").objectReferenceValue = cam;
            playerSo.ApplyModifiedPropertiesWithoutUndo();
            SetRefs(player.GetComponent<HeroCommander>(), ("viewCamera", cam));

            AddUi("HUD", panel, "Hud.uxml", 5);
            SetRefs(GameObject.Find("HUD").AddComponent<HudController>(), ("player", controller), ("weapons", playerWeapons),
                ("grenades", player.GetComponent<PlayerGrenades>()), ("interactor", player.GetComponent<PlayerInteractor>()),
                ("playerHealth", player.GetComponent<Health>()));

            AddUi("PauseUI", panel, "PauseMenu.uxml", 10);
            var pause = GameObject.Find("PauseUI").AddComponent<PauseMenuController>();
            var pauseSo = new SerializedObject(pause);
            pauseSo.FindProperty("actions").objectReferenceValue = input;
            pauseSo.ApplyModifiedPropertiesWithoutUndo();

            DayNightContentSetup.BuildScene(globalLight, player, panel, spec.Lamps,
                spec.Journey ? JourneyContentSetup.ForestDayNightPath : DayNightContentSetup.DayNightPath);
            BuildingContentSetup.BuildScene(player, cam, input, panel, walls, unlit, startingStock: !spec.Journey);
            SurvivalContentSetup.BuildScene(player, ground, panel, tiles.Snow, tiles.SnowDeep, tiles.Path, tiles.Dirt, tiles.Ice, tiles.Floor, tiles.FloorRuin);
            AtmosphereContentSetup.BuildScene(cam);
            var core = Object.FindFirstObjectByType<BaseCore>();
            AlliesContentSetup.BuildScene(cam, input, panel, core != null ? core.transform : player.transform);
            if (spec.Journey) JourneyContentSetup.BuildScene(panel, unlit, spec.LeavePoint);

            EditorSceneManager.SaveScene(SceneManager.GetActiveScene(), $"{ScenesDir}/{spec.Scene}.unity");
        }

        static void WriteTileSurface(SerializedProperty entry, TileBase tile, float armor, float thickness)
        {
            entry.FindPropertyRelative("tile").objectReferenceValue = tile;
            var s = entry.FindPropertyRelative("surface");
            s.FindPropertyRelative("armorClass").floatValue = armor;
            s.FindPropertyRelative("thickness").floatValue = thickness;
            s.FindPropertyRelative("isFlesh").boolValue = false;
        }

        /// <summary>«Выживший в беде» on a journey map: who can be found, what they bring, where they hole up.</summary>
        static SurvivorRescue AddSurvivorRescue(System.Collections.Generic.List<Vector2> hideouts)
        {
            var events = new GameObject("MapEvents").AddComponent<SurvivorRescue>();
            var so = new SerializedObject(events);
            var who = so.FindProperty("survivors");
            string[] names = { "Survivor_Belova", "Survivor_Gusev" };
            who.arraySize = names.Length;
            for (int i = 0; i < names.Length; i++) who.GetArrayElementAtIndex(i).objectReferenceValue = Load<SnowTD.Allies.AllyDefinition>($"Assets/_Project/Data/Allies/{names[i]}.asset");
            var bps = so.FindProperty("blueprints");
            bps.arraySize = 2;
            bps.GetArrayElementAtIndex(0).stringValue = "tflame";
            bps.GetArrayElementAtIndex(1).stringValue = string.Empty;
            so.FindProperty("walker").objectReferenceValue = Load<ZombieDefinition>("Assets/_Project/Data/Zombies/Zombie_Walker.asset");
            so.FindProperty("runner").objectReferenceValue = Load<ZombieDefinition>("Assets/_Project/Data/Zombies/Zombie_Runner.asset");
            so.FindProperty("sprites").objectReferenceValue = Load<PawnSpriteSet>(PawnContentSetup.SpriteSetPath);
            var spots = so.FindProperty("houseSpots");
            spots.arraySize = hideouts.Count;
            for (int i = 0; i < hideouts.Count; i++) spots.GetArrayElementAtIndex(i).vector2Value = hideouts[i];
            so.ApplyModifiedPropertiesWithoutUndo();
            return events;
        }

        static GameObject Place(string prefab, Vector2 position, float rotation = 0f, Transform parent = null)
        {
            var go = (GameObject)PrefabUtility.InstantiatePrefab(Load<GameObject>($"{PrefabsDir}/{prefab}.prefab"), parent);
            go.transform.SetPositionAndRotation(position, Quaternion.Euler(0f, 0f, rotation));
            return go;
        }

        /// <summary>
        /// Range east of the base: a breakable fence line, flesh and armored dummies, a three-dummy row for
        /// multi-penetration, and dummies hidden behind metal and wooden back-stops. Spare weapons and an ammo box in the base.
        /// </summary>
        static void BuildShootingRange(GameObject player)
        {
            var range = new GameObject("ShootingRange").transform;
            for (int y = -2; y <= 2; y++) Place("Fence", new Vector2(12.5f, y + 0.5f), 90f, range);

            Place("TrainingDummy", new Vector2(16.5f, 2.5f), 0f, range);
            Place("TrainingDummy", new Vector2(16.5f, 0.5f), 0f, range);
            Place("ArmoredDummy", new Vector2(16.5f, -1.5f), 0f, range);
            for (int i = 0; i < 3; i++) Place("TrainingDummy", new Vector2(15.5f + i * 0.9f, -4.5f), 0f, range);
            Place("TrainingDummy", new Vector2(TestMapLayout.RangePlateX + 1.5f, 0.5f), 0f, range);
            Place("TrainingDummy", new Vector2(TestMapLayout.RangePlateX + 1.5f, 5.5f), 0f, range);

            var revolver = Place("WeaponPickup", new Vector2(-4.5f, 2.5f), 0f, range);
            SetRefs(revolver.GetComponent<WeaponPickup>(), ("weapon", Load<WeaponDefinition>("Assets/_Project/Data/Weapons/Weapon_Revolver_Poloz.asset")));
            var smg = Place("WeaponPickup", new Vector2(-2.5f, 2.5f), 0f, range);
            SetRefs(smg.GetComponent<WeaponPickup>(), ("weapon", Load<WeaponDefinition>("Assets/_Project/Data/Weapons/Weapon_SMG_Shmel.asset")));
            Place("SupplyCrate", new Vector2(3.5f, 2.5f), 0f, range);
        }

        /// <summary>
        /// Stage-3 scene wiring: wall health (wood 300, metal 900), the base core, the flow-field service,
        /// the zombie manager and a test population that keeps the map busy. A journey location gets no core (the
        /// player lights the campfire) and roaming day packs instead of the population keeper.
        /// </summary>
        static void BuildHorde(GameObject player, Tilemap ground, Tilemap walls, TileSet tiles, Vector2? corePosition, bool defenses)
        {
            var wallHealth = walls.gameObject.AddComponent<WallHealthMap>();
            var whSo = new SerializedObject(wallHealth);
            var entries = whSo.FindProperty("entries");
            entries.arraySize = 5;
            entries.GetArrayElementAtIndex(0).FindPropertyRelative("tile").objectReferenceValue = tiles.WallWood;
            entries.GetArrayElementAtIndex(0).FindPropertyRelative("maxHealth").floatValue = 300f;
            entries.GetArrayElementAtIndex(1).FindPropertyRelative("tile").objectReferenceValue = tiles.WallMetal;
            entries.GetArrayElementAtIndex(1).FindPropertyRelative("maxHealth").floatValue = 900f;
            entries.GetArrayElementAtIndex(2).FindPropertyRelative("tile").objectReferenceValue = tiles.WallBrick;
            entries.GetArrayElementAtIndex(2).FindPropertyRelative("maxHealth").floatValue = 1200f;
            entries.GetArrayElementAtIndex(3).FindPropertyRelative("tile").objectReferenceValue = tiles.WallWoodRuin;
            entries.GetArrayElementAtIndex(3).FindPropertyRelative("maxHealth").floatValue = 200f;
            entries.GetArrayElementAtIndex(4).FindPropertyRelative("tile").objectReferenceValue = tiles.WallBrickRuin;
            entries.GetArrayElementAtIndex(4).FindPropertyRelative("maxHealth").floatValue = 800f;
            whSo.ApplyModifiedPropertiesWithoutUndo();

            if (corePosition.HasValue) Place("BaseCore", corePosition.Value);
            if (defenses) BuildDefenses();

            var ai = new GameObject("ZombieAI");
            SetRefs(ai.AddComponent<FlowFieldService>(), ("config", Load<FlowFieldConfig>(ZombieContentSetup.FlowConfigPath)),
                ("ground", ground), ("player", player.transform));
            SetRefs(ai.AddComponent<ZombieManager>(), ("prefab", Load<GameObject>($"{PrefabsDir}/Zombie.prefab").GetComponent<Zombie>()),
                ("toxicCloudPrefab", Load<GameObject>($"{PrefabsDir}/ToxicCloud.prefab").GetComponent<ToxicCloud>()),
                ("spitPrefab", Load<GameObject>(ZombielandContentSetup.SpitPrefabPath).GetComponent<SpitBall>()),
                ("player", player.transform));

            if (!corePosition.HasValue)
            {
                var packs = ai.AddComponent<DayPackSpawner>();
                SetRefs(packs, ("player", player.transform));
                var pso = new SerializedObject(packs);
                var kinds = pso.FindProperty("kinds");
                var weights = new (string file, float weight)[] { ("Zombie_Walker", 6f), ("Zombie_Runner", 2f), ("Zombie_Crawler", 2f) };
                kinds.arraySize = weights.Length;
                for (int i = 0; i < weights.Length; i++)
                {
                    var e = kinds.GetArrayElementAtIndex(i);
                    e.FindPropertyRelative("type").objectReferenceValue = Load<ZombieDefinition>($"Assets/_Project/Data/Zombies/{weights[i].file}.asset");
                    e.FindPropertyRelative("weight").floatValue = weights[i].weight;
                }
                pso.ApplyModifiedPropertiesWithoutUndo();
                return;
            }

            var spawner = ai.AddComponent<ZombieSpawner>();
            SetRefs(spawner, ("player", player.transform));
            var sso = new SerializedObject(spawner);
            var pop = sso.FindProperty("population");
            var counts = new (string file, int count)[]
            {
                ("Zombie_Walker", 6), ("Zombie_Runner", 2), ("Zombie_Crawler", 2), ("Zombie_Fat", 1), ("Zombie_Screamer", 1), // daytime stragglers; nights belong to the wave director
            };
            pop.arraySize = counts.Length;
            for (int i = 0; i < counts.Length; i++)
            {
                var e = pop.GetArrayElementAtIndex(i);
                e.FindPropertyRelative("type").objectReferenceValue = Load<ZombieDefinition>($"Assets/_Project/Data/Zombies/{counts[i].file}.asset");
                e.FindPropertyRelative("count").intValue = counts[i].count;
            }
            sso.ApplyModifiedPropertiesWithoutUndo();
        }

        /// <summary>Stage-4 defences: an anti-tank gun covering the south approach and a mortar inside the base.</summary>
        static void BuildDefenses()
        {
            var root = new GameObject("Defenses").transform;
            foreach (var (prefab, position, facing) in new[]
            {
                (TurretContentSetup.AtPrefab, TestMapLayout.AntiTankPosition, -90f),
                (TurretContentSetup.MortarPrefab, TestMapLayout.MortarPosition, -90f),
            })
            {
                var turret = Place(prefab, position, 0f, root);
                var so = new SerializedObject(turret.GetComponent<SnowTD.Defense.Turret>());
                so.FindProperty("restAngle").floatValue = facing;
                so.ApplyModifiedPropertiesWithoutUndo();
            }
        }

        static Tilemap TilemapLayer(string name, Transform grid, int order, bool solid)
        {
            var go = new GameObject(name);
            go.transform.SetParent(grid, false);
            var map = go.AddComponent<Tilemap>();
            go.AddComponent<TilemapRenderer>().sortingOrder = order;
            if (solid) go.AddComponent<TilemapCollider2D>();
            return map;
        }

        static void RegisterBuildScenes()
        {
            EditorBuildSettings.scenes = new[]
            {
                new EditorBuildSettingsScene($"{ScenesDir}/{SceneNames.Boot}.unity", true),
                new EditorBuildSettingsScene($"{ScenesDir}/{SceneNames.MainMenu}.unity", true),
                new EditorBuildSettingsScene($"{ScenesDir}/{SceneNames.TestMap}.unity", true),
                new EditorBuildSettingsScene($"{ScenesDir}/{SceneNames.Forest}.unity", true),
            };
        }
    }
}
