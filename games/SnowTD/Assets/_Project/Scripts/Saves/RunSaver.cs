using System;
using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Allies;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Defense;
using SnowTD.Economy;
using SnowTD.Research;
using SnowTD.Survival;
using SnowTD.Tutorial;
using SnowTD.Waves;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace SnowTD.Saves
{
    /// <summary>
    /// Added by <see cref="Location"/> to every journey map. Saves the run in the frame a night ends, once every dawn
    /// handler has run, and rebuilds a saved run in the first frame of the scene, before anything is drawn. Restoring
    /// goes around the game's own actions: nothing is paid, looted, announced or blown up a second time.
    /// </summary>
    public sealed class RunSaver : MonoBehaviour
    {
        sealed class MapStructure
        {
            public Structure Structure;
            public Vector2 Position;
        }

        readonly List<MapStructure> _mapStructures = new List<MapStructure>();
        ResourceNode[] _nodes = Array.Empty<ResourceNode>();
        RoomFog[] _rooms = Array.Empty<RoomFog>();
        PlayerController _hero;
        bool _saveDue;
        /// <summary>This scene was opened to continue a save (the scene being left also lives one more frame).</summary>
        bool _restoreDue;

        public static RunSaver Instance { get; private set; }

        void Awake() => Instance = this;

        void Start()
        {
            _restoreDue = SaveSystem.Restoring;
            // The untouched map: whatever is missing from it later was lost during the run.
            foreach (var s in Structure.All) _mapStructures.Add(new MapStructure { Structure = s, Position = s.Position });
            _nodes = FindObjectsByType<ResourceNode>(FindObjectsInactive.Include, FindObjectsSortMode.None);
            _rooms = FindObjectsByType<RoomFog>(FindObjectsInactive.Include, FindObjectsSortMode.None);
            _hero = FindFirstObjectByType<PlayerController>();
            if (DayNightController.Instance != null) DayNightController.Instance.PhaseChanged += OnPhase;
            if (GameSession.Instance != null) GameSession.Instance.Ended += OnEnded;
        }

        void OnDestroy()
        {
            if (Instance == this) Instance = null;
            if (DayNightController.Instance != null) DayNightController.Instance.PhaseChanged -= OnPhase;
            if (GameSession.Instance != null) GameSession.Instance.Ended -= OnEnded;
        }

        void OnPhase(DayPhase phase, int day) { if (phase == DayPhase.Morning && day > 1) _saveDue = true; }

        // Defeat keeps the last dawn to go back to; a finished location has nothing to go back to.
        static void OnEnded(SessionResult result, string reason) { if (result == SessionResult.Victory) SaveSystem.Delete(); }

        void LateUpdate()
        {
            if (_restoreDue) { _restoreDue = false; RestorePending(); return; }
            if (!_saveDue) return;
            _saveDue = false;
            if (!SaveSystem.Enabled || !CanSave) return;
            bool ok = SaveSystem.Write(Capture());
            Notifications.Post(ok ? "Игра сохранена" : "Не удалось сохранить игру: проверьте место на диске", ok ? NoticeKind.Info : NoticeKind.Warning);
        }

        bool CanSave => BaseCore.Current != null && BaseCore.Current.Health.IsAlive && _hero != null && _hero.GetComponent<Health>().IsAlive
                        && (GameSession.Instance == null || GameSession.Instance.Result == SessionResult.Playing);

        void RestorePending()
        {
            var save = SaveSystem.Pending;
            SaveSystem.ClearPending();
            try
            {
                Restore(save);
                if (HintsController.Instance != null) HintsController.Instance.Restore(save.hints);
                Notifications.Post($"День {save.day}. Продолжаем с рассвета", NoticeKind.Good);
            }
            catch (Exception e)
            {
                // Half a run is worse than none: back to the menu, the file stays as it is.
                Debug.LogException(e);
                SaveSystem.Problem = "Не удалось восстановить сохранение. Файл не тронут";
                SceneManager.LoadScene(SceneNames.MainMenu);
            }
        }

        // ---------- capture ----------

        public RunSave Capture()
        {
            var clock = DayNightController.Instance;
            var core = BaseCore.Current != null ? BaseCore.Current : FindFirstObjectByType<BaseCore>(); // Current only from its first frame on
            var save = new RunSave
            {
                scene = gameObject.scene.name,
                location = Location.Instance.Config.displayName,
                savedAt = DateTime.UtcNow.ToString("o", System.Globalization.CultureInfo.InvariantCulture),
                day = clock.Day,
                phaseElapsed = clock.Cycle.PhaseElapsed,
                kills = WaveDirector.Instance != null ? WaveDirector.Instance.KillsTotal : 0,
                camp = new CampSave { position = core.transform.position, health = core.Health.Current, level = core.Level },
                storage = Counts(BaseStorage.Instance.Bank.Get),
                workshop = Workshop.Current.Capture(),
                arsenal = CaptureArsenal(),
                journey = new JourneySave
                {
                    survivors = new List<string>(JourneyState.Survivors),
                    cargo = Counts(t => JourneyState.Cargo.TryGetValue(t, out int n) ? n : 0),
                    locationsCleared = JourneyState.LocationsCleared,
                },
                hero = CaptureHero(),
            };
            if (GameSession.Instance != null)
            {
                save.playSeconds = GameSession.Instance.PlaySeconds;
                save.secondLifeUsed = GameSession.Instance.SecondLifeUsed;
            }
            if (WeatherController.Instance != null) save.weather = WeatherController.Instance.Capture();
            if (RadioController.Instance != null) save.radio = RadioController.Instance.Capture();
            var rescue = FindFirstObjectByType<SurvivorRescue>();
            if (rescue != null) save.rescue = rescue.Capture();

            foreach (var a in Ally.All) if (!a.IsDead && a.Definition != null) save.allies.Add(a.Capture());
            if (ZombieManager.Instance != null)
                foreach (var z in ZombieManager.Instance.Active) if (z.IsAlive) save.zombies.Add(z.Capture());

            CaptureBuildings(save);
            CaptureMap(save);
            if (HintsController.Instance != null) save.hints.AddRange(HintsController.Instance.Book.Finished);
            return save;
        }

        HeroSave CaptureHero()
        {
            var hero = new HeroSave
            {
                position = _hero.transform.position,
                health = _hero.GetComponent<Health>().Current,
                body = _hero.GetComponent<Survivor>().State.Capture(),
                backpack = Counts(_hero.GetComponent<PlayerBuilder>().Backpack.Get),
            };
            _hero.GetComponent<PlayerWeapons>().Capture(hero);
            _hero.GetComponent<PlayerGrenades>().Capture(hero);
            return hero;
        }

        void CaptureBuildings(RunSave save)
        {
            foreach (var s in Structure.All)
                if (s.Definition != null && s.Health.IsAlive && !IsFromMap(s))
                    save.structures.Add(new StructureSave
                    {
                        definition = s.Definition.name, origin = s.Origin, rotation = s.Rotation, health = s.Health.Current, stock = StockOf(s),
                    });
            foreach (var t in Turret.All) if (t.Buildable != null) save.turrets.Add(t.Capture());
            foreach (var site in ConstructionSite.All)
                save.sites.Add(new SiteSave { definition = site.Definition.name, origin = site.Origin, rotation = site.Rotation, work = site.WorkDone });
        }

        bool IsFromMap(Structure s)
        {
            foreach (var m in _mapStructures) if (ReferenceEquals(m.Structure, s)) return true;
            return false;
        }

        static float StockOf(Structure s)
        {
            if (s.TryGetComponent(out Trap trap)) return trap.Charges;
            if (s.TryGetComponent(out Generator generator)) return generator.Fuel;
            return s.TryGetComponent(out FuelBurner burner) ? burner.Fuel : 0f;
        }

        void CaptureMap(RunSave save)
        {
            WallHealthMap.Main.CaptureChanges(save.walls);
            foreach (var m in _mapStructures)
            {
                bool gone = m.Structure == null || !m.Structure.Health.IsAlive || m.Structure.IsRemoved;
                if (gone || m.Structure.Health.Current < m.Structure.Health.Max)
                    save.mapStructures.Add(new MapStructureSave { position = m.Position, health = gone ? 0f : m.Structure.Health.Current });
            }
            foreach (var n in _nodes) if (n != null && n.IsTouched) save.nodes.Add(new NodeSave { position = n.Position, left = n.CaptureLeft() });
            foreach (var c in LootCache.All) if (c.IsOpen) save.openCaches.Add(c.Position);
            foreach (var s in LockedStore.All)
                if (s.IsOpen || s.WorkDone > 0f) save.stores.Add(new StoreSave { position = s.Position, open = s.IsOpen, work = s.WorkDone });
            foreach (var r in _rooms) if (r != null && r.Revealed) save.revealedRooms.Add(r.Room.min);
        }

        static ArsenalSave CaptureArsenal()
        {
            var save = new ArsenalSave { heroArrivedArmed = Arsenal.HeroCarried != null };
            foreach (var w in Arsenal.Weapons) save.weapons.Add(SaveCatalog.Id(w));
            if (Arsenal.HeroCarried != null) foreach (var w in Arsenal.HeroCarried) save.heroCarried.Add(SaveCatalog.Id(w));
            foreach (var kv in Arsenal.AllyCarried) save.allyCarried.Add(new AllyGunSave { ally = kv.Key, weapon = SaveCatalog.Id(kv.Value) });
            return save;
        }

        // ---------- restore ----------

        void Restore(RunSave save)
        {
            var catalog = SaveCatalog.Load();
            RestoreJourney(save, catalog);

            var clock = DayNightController.Instance;
            clock.Restore(save.day, save.phaseElapsed);
            clock.Paused = false;
            Location.Instance.Restore(save.NightsSurvived);
            if (GameSession.Instance != null) GameSession.Instance.Restore(save.playSeconds, save.secondLifeUsed);
            if (WaveDirector.Instance != null) WaveDirector.Instance.RestoreKills(save.kills);
            if (WeatherController.Instance != null) WeatherController.Instance.Restore(save.weather);
            foreach (ResourceType t in Enum.GetValues(typeof(ResourceType))) BaseStorage.Instance.Bank.Set(t, CountOf(save.storage, t));

            RestoreMap(save);
            RestoreBuildings(save);
            if (RadioController.Instance != null) RadioController.Instance.Restore(save.radio, save.camp.position);
            var rescue = FindFirstObjectByType<SurvivorRescue>();
            if (rescue != null) rescue.Restore(save.rescue);

            RestoreHero(save.hero, catalog);
            foreach (var a in save.allies) RestoreAlly(a, catalog);
            foreach (var z in save.zombies)
            {
                var def = catalog.Zombie(z.definition);
                if (def != null) ZombieManager.Instance.Spawn(def, z.position).Restore(z);
            }
            var rig = FindFirstObjectByType<CameraRig>();
            if (rig != null) rig.SnapToTarget();
        }

        static void RestoreJourney(RunSave save, SaveCatalog catalog)
        {
            var cargo = new Dictionary<ResourceType, int>();
            foreach (ResourceType t in Enum.GetValues(typeof(ResourceType)))
            {
                int n = CountOf(save.journey.cargo, t);
                if (n > 0) cargo[t] = n;
            }
            JourneyState.Restore(save.journey.survivors, cargo, save.journey.locationsCleared);
            Workshop.Current.Restore(save.workshop);

            Arsenal.Reset();
            foreach (string id in save.arsenal.weapons) Arsenal.Store(catalog.Weapon(id));
            if (save.arsenal.heroArrivedArmed)
            {
                Arsenal.HeroCarried = new List<WeaponDefinition>();
                foreach (string id in save.arsenal.heroCarried)
                {
                    var gun = catalog.Weapon(id);
                    if (gun != null) Arsenal.HeroCarried.Add(gun);
                }
            }
            foreach (var a in save.arsenal.allyCarried)
            {
                var gun = catalog.Weapon(a.weapon);
                if (gun != null) Arsenal.AllyCarried[a.ally] = gun;
            }
        }

        void RestoreMap(RunSave save)
        {
            int lost = 0;
            foreach (var w in save.walls) if (!WallHealthMap.Main.RestoreCell(w)) lost++;

            var doors = new Dictionary<Vector2Int, Structure>();
            foreach (var m in _mapStructures) if (m.Structure != null) doors[Key(m.Position)] = m.Structure;
            foreach (var d in save.mapStructures)
            {
                if (!doors.TryGetValue(Key(d.position), out var door)) lost++;
                else if (d.health > 0f) door.Health.Restore(d.health);
                else door.Remove();
            }

            var nodes = new Dictionary<Vector2Int, ResourceNode>(_nodes.Length);
            foreach (var n in _nodes) nodes[Key(n.Position)] = n;
            foreach (var n in save.nodes)
                if (nodes.TryGetValue(Key(n.position), out var node)) node.RestoreLeft(n.left); else lost++;

            var caches = new Dictionary<Vector2Int, LootCache>();
            foreach (var c in LootCache.All) caches[Key(c.Position)] = c;
            foreach (var p in save.openCaches)
                if (caches.TryGetValue(Key(p), out var cache)) cache.RestoreOpen(); else lost++;

            var stores = new Dictionary<Vector2Int, LockedStore>();
            foreach (var s in LockedStore.All) stores[Key(s.Position)] = s;
            foreach (var s in save.stores)
                if (stores.TryGetValue(Key(s.position), out var store)) store.Restore(s.open, s.work); else lost++;

            foreach (var r in _rooms) if (r != null && save.revealedRooms.Contains(r.Room.min)) r.RestoreRevealed();
            if (lost > 0) Debug.LogWarning($"[RunSaver] {lost} saved map objects are not on this map");
        }

        static void RestoreBuildings(RunSave save)
        {
            var build = BuildModeController.Instance;
            BuildableDefinition campDef = null;
            foreach (var d in build.Catalog.items) if (d != null && d.foundsBase) campDef = d;
            if (campDef == null) throw new InvalidOperationException("The build catalog has no camp");
            Instantiate(campDef.prefab, save.camp.position, Quaternion.identity).GetComponent<BaseCore>().Restore(save.camp.health, save.camp.level);

            foreach (var s in save.structures)
            {
                var def = Buildable(build, s.definition);
                if (def == null) continue;
                var go = ConstructionSite.Spawn(def, s.origin, s.rotation);
                go.GetComponent<Health>().Restore(s.health);
                if (go.TryGetComponent(out Trap trap)) trap.RestoreCharges(Mathf.RoundToInt(s.stock));
                if (go.TryGetComponent(out Generator generator)) generator.RestoreFuel(s.stock);
                if (go.TryGetComponent(out FuelBurner burner)) burner.RestoreFuel(s.stock);
            }
            foreach (var t in save.turrets)
            {
                var def = Buildable(build, t.definition);
                if (def == null) continue;
                var origin = BuildMath.OriginForCursor(t.position, def.footprint, t.rotation);
                ConstructionSite.Spawn(def, origin, t.rotation).GetComponent<Turret>().Restore(t);
            }
            foreach (var s in save.sites)
            {
                var def = Buildable(build, s.definition);
                if (def != null) build.LaySite(def, s.origin, s.rotation).AddWork(Mathf.Min(s.work, def.buildSeconds * 0.99f));
            }
        }

        static BuildableDefinition Buildable(BuildModeController build, string id)
        {
            var def = build.CatalogItem(id);
            if (def == null) Debug.LogWarning($"[RunSaver] no buildable named '{id}'");
            return def;
        }

        void RestoreHero(HeroSave save, SaveCatalog catalog)
        {
            _hero.GetComponent<Rigidbody2D>().position = save.position;
            _hero.transform.position = save.position;
            _hero.GetComponent<Health>().Restore(save.health);
            _hero.GetComponent<Survivor>().State.Restore(save.body);
            _hero.GetComponent<PlayerWeapons>().Restore(save, catalog);
            _hero.GetComponent<PlayerGrenades>().Restore(save, catalog);
            Fill(_hero.GetComponent<PlayerBuilder>().Backpack, save.backpack);
        }

        static void RestoreAlly(AllySave save, SaveCatalog catalog)
        {
            var def = catalog.Ally(save.definition);
            if (def == null) return;
            var ally = save.secondsLeft >= 0f
                ? AllyRoster.Instance.SpawnTemporary(def, save.position, Mathf.Max(0.1f, save.secondsLeft), save.exit)
                : AllyRoster.Instance.SpawnSaved(def, save.position);
            ally.Restore(save, catalog.Weapon(save.weapon), save.guards ? GuardedAt(save.guardPoint) : null);
        }

        /// <summary>What stands where an ally was told to stand guard.</summary>
        static Transform GuardedAt(Vector2 point)
        {
            foreach (var t in Turret.All) if (Key(t.Position) == Key(point)) return t.transform;
            foreach (var s in Structure.All) if (Key(s.Position) == Key(point)) return s.transform;
            var core = FindFirstObjectByType<BaseCore>();
            return core != null && Key(core.transform.position) == Key(point) ? core.transform : null;
        }

        // ---------- helpers ----------

        static Vector2Int Key(Vector2 p) => Vector2Int.RoundToInt(p * 50f);

        public static List<CountSave> Counts(Func<ResourceType, int> amount)
        {
            var list = new List<CountSave>();
            foreach (ResourceType t in Enum.GetValues(typeof(ResourceType)))
                if (amount(t) > 0) list.Add(new CountSave(t.ToString(), amount(t)));
            return list;
        }

        public static int CountOf(List<CountSave> list, ResourceType type)
        {
            string id = type.ToString();
            foreach (var c in list) if (c.id == id) return c.count;
            return 0;
        }

        public static void Fill(Carry carry, List<CountSave> list)
        {
            foreach (ResourceType t in Enum.GetValues(typeof(ResourceType))) carry.Add(t, CountOf(list, t));
        }
    }
}
