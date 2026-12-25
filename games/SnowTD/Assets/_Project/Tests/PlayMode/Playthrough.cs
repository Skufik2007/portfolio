using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Allies;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Defense;
using SnowTD.Economy;
using SnowTD.Research;
using SnowTD.Saves;
using SnowTD.Survival;
using SnowTD.Tutorial;
using SnowTD.World;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.LowLevel;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;
using UnityEngine.UIElements;
using Object = UnityEngine.Object;

namespace SnowTD.Tests
{
    /// <summary>
    /// Not a check: plays the demo from a new run to its end with a player's own commands (move orders, keys, paid
    /// blueprints) as three kinds of player and writes what happened each night to TestResults/playthrough.
    /// Run explicitly: -testFilter SnowTD.Tests.Playthrough.Prepared (Weak, Passive). A script is not a person: it
    /// measures numbers, not fun or clarity.
    /// </summary>
    [Explicit("Plays the whole demo, run on request")]
    public class Playthrough
    {
        sealed class Style
        {
            public string Name;
            public bool Builds = true;
            public int Trees, Metal, Crates, Walls, Turrets;
            public bool Research, Explores, SquadWorks, Upkeep, Grenades, Reload;
        }

        static readonly string Dir = Path.Combine(Application.dataPath, "..", "TestResults", "playthrough");

        Style _style;
        Keyboard _keyboard;
        Mouse _mouse;
        InputSettings.BackgroundBehavior _savedBackground;
        InputSettings.EditorInputBehaviorInPlayMode _savedEditorInput;
        int _savedHints;

        PlayerController _hero;
        HeroCommander _commander;
        Health _heroHealth;
        Survivor _survivor;
        PlayerBuilder _builder;
        PlayerGrenades _grenades;
        BuildModeController _build;
        Vector2 _camp;

        // ---------- record ----------

        readonly StringBuilder _report = new StringBuilder();
        readonly Dictionary<string, int> _killed = new Dictionary<string, int>();
        readonly Dictionary<string, int> _seen = new Dictionary<string, int>();
        readonly HashSet<string> _hintsShown = new HashSet<string>();
        readonly List<string> _notices = new List<string>();
        readonly List<string> _errors = new List<string>();
        readonly List<float> _frames = new List<float>();
        readonly HashSet<string> _blocked = new HashSet<string>();
        StallWatch _stalls;
        float _heroDamage, _allyDamage, _lastReal, _nextHeal;
        int _wallsLost, _peak, _grenadesAtStart, _shots;
        int _stallsReported, _shotsTaken, _farStalls;
        string _lastHint;
        readonly Dictionary<Health, float> _health = new Dictionary<Health, float>();

        static bool Over => GameSession.Instance == null || GameSession.Instance.Result != SessionResult.Playing;
        static DayNightController Clock => DayNightController.Instance;
        static ResourceBank Bank => BaseStorage.Instance.Bank;

        void Line(string text) { _report.AppendLine(text); Debug.Log("PLAY " + text); File.WriteAllText(Path.Combine(Dir, _style.Name + ".md"), _report.ToString()); }

        [SetUp]
        public void SetUp()
        {
            Directory.CreateDirectory(Dir);
            _savedBackground = InputSystem.settings.backgroundBehavior;
            _savedEditorInput = InputSystem.settings.editorInputBehaviorInPlayMode;
            InputSystem.settings.backgroundBehavior = InputSettings.BackgroundBehavior.IgnoreFocus;
            InputSystem.settings.editorInputBehaviorInPlayMode = InputSettings.EditorInputBehaviorInPlayMode.AllDeviceInputAlwaysGoesToGameView;
            _keyboard = InputSystem.AddDevice<Keyboard>("BotKeyboard");
            _mouse = InputSystem.AddDevice<Mouse>("BotMouse");
            _savedHints = PlayerPrefs.GetInt(HintSettings.Key, 1);
            HintSettings.Enabled = true;
            LogAssert.ignoreFailingMessages = true; // errors go into the report instead of stopping the run
            Application.logMessageReceived += OnLog;
            Notifications.Posted += OnNotice;
        }

        [TearDown]
        public void TearDown()
        {
            Time.captureDeltaTime = 0f;
            Time.timeScale = 1f;
            Application.logMessageReceived -= OnLog;
            Notifications.Posted -= OnNotice;
            LogAssert.ignoreFailingMessages = false;
            PlayerPrefs.SetInt(HintSettings.Key, _savedHints);
            InputSystem.RemoveDevice(_keyboard);
            InputSystem.RemoveDevice(_mouse);
            InputSystem.settings.backgroundBehavior = _savedBackground;
            InputSystem.settings.editorInputBehaviorInPlayMode = _savedEditorInput;
            NewJourney.Reset();
            SaveSystem.Delete();
        }

        void OnLog(string text, string stack, LogType type)
        {
            if (type != LogType.Error && type != LogType.Exception && type != LogType.Assert) return;
            if (_errors.Count < 20) _errors.Add(text + " @ " + stack.Split('\n').FirstOrDefault());
        }

        void OnNotice(string text, NoticeKind kind) => _notices.Add($"day {(Clock != null ? Clock.Day : 0)} {(Clock != null ? Clock.Phase.ToString() : "")}: {text}");

        void Find()
        {
            _hero = Object.FindFirstObjectByType<PlayerController>();
            _commander = _hero.GetComponent<HeroCommander>();
            _heroHealth = _hero.GetComponent<Health>();
            _survivor = _hero.GetComponent<Survivor>();
            _builder = _hero.GetComponent<PlayerBuilder>();
            _grenades = _hero.GetComponent<PlayerGrenades>();
            _build = BuildModeController.Instance;
            _stalls = new StallWatch();
            _stallsReported = 0;
            _health.Clear();
            ZombieManager.Instance.Killed += z => Add(_killed, z.Definition.displayName);
            WallHealthMap.Main.WallDestroyed += _ => _wallsLost++;
        }

        static void Add(Dictionary<string, int> d, string key) { d.TryGetValue(key, out int n); d[key] = n + 1; }
        static string Show(Dictionary<string, int> d) => d.Count == 0 ? "none" : string.Join(", ", d.OrderByDescending(k => k.Value).Select(k => $"{k.Key} {k.Value}"));

        // ---------- every frame ----------

        /// <summary>One frame of the game with everything watched; presses 5 when hurt, as anybody would.</summary>
        IEnumerator Frame(params Key[] keys)
        {
            var pressed = new List<Key>(keys);
            var body = _survivor.State;
            bool hurt = body.Bleeding || body.Fracture || body.Infection > 0f || _heroHealth.Normalized < 0.5f;
            if (hurt && body.Medkits > 0 && _heroHealth.IsAlive && Time.time > _nextHeal && _style.Builds) { pressed.Add(Key.Digit5); _nextHeal = Time.time + 2f; }
            InputSystem.QueueStateEvent(_keyboard, new KeyboardState(pressed.ToArray()));
            yield return null;
            if (_hero == null || ZombieManager.Instance == null) yield break;
            float now = Time.realtimeSinceStartup;
            if (Clock.IsNight && _lastReal > 0f) _frames.Add(now - _lastReal);
            _lastReal = now;
            _peak = Mathf.Max(_peak, ZombieManager.Instance.AliveCount);
            Loss(_heroHealth, ref _heroDamage);
            float quarter = Mathf.Ceil(_heroHealth.Normalized * 4f) / 4f;
            if (quarter < _heroMark) Line($"- HERO {_heroHealth.Normalized:P0}: day {Clock.Day} {Clock.Phase} {Clock.Cycle.PhaseElapsed:0} s, {Vector2.Distance(_hero.transform.position, _camp):0} cells from the fire, threats within 6: {ZombieManager.Instance.Active.Count(z => z.IsAlive && Vector2.Distance(z.transform.position, _hero.transform.position) < 6f)}, storage ammo {Bank.Get(ResourceType.Ammo)}");
            _heroMark = quarter;
            WatchCamp();
            foreach (var a in Ally.All) if (!a.IsTemporary) Loss(a.Health, ref _allyDamage);
            string hint = HintsController.Instance != null && HintsController.Instance.Visible ? HintsController.Instance.Book.Current?.Id : null;
            if (hint != null && hint != _lastHint && _hintsShown.Add(hint)) Line($"- hint `{hint}`: day {Clock.Day} {Clock.Phase}, {Clock.Cycle.PhaseElapsed:0} s");
            _lastHint = hint;
            if (_stalls.Sample() && _shotsTaken < 12 && Vector2.Distance(_stalls.Last.transform.position, _camp) <= 14f)
            {
                _shotsTaken++;
                var z = _stalls.Last;
                Picture($"{_style.Name}-stall-{_shotsTaken}", z.transform.position);
            }
            while (_stallsReported < _stalls.Cases.Count)
            {
                string text = _stalls.Cases[_stallsReported++];
                // The dead round the survivor's house wait there by design; the base is what matters.
                if (BaseCore.Current != null && _stalls.Last != null && Vector2.Distance(_stalls.Last.transform.position, _camp) > 14f) { _farStalls++; continue; }
                Line($"- STALL day {Clock.Day} {Clock.Phase}: {text}");
            }
        }

        float _campMark = 1f, _heroMark = 1f;

        /// <summary>Writes down who is at the campfire each time it loses another sixth of its health.</summary>
        void WatchCamp()
        {
            var core = BaseCore.Current;
            if (core == null) return;
            float now = core.Health.Normalized;
            if (now > _campMark) _campMark = now;
            if (now > _campMark - 0.166f && (now > 0f || _campMark <= 0f)) return;
            _campMark = now;
            Vector2 at = core.transform.position;
            var near = new Dictionary<string, int>();
            foreach (var z in ZombieManager.Instance.Active) if (z.IsAlive && Vector2.Distance(z.transform.position, at) < 4f) Add(near, z.Definition.displayName);
            string squad = string.Join(", ", Ally.All.Where(a => !a.IsTemporary).Select(a => $"{Vector2.Distance(a.Position, at):0}{(a.IsDowned ? " down" : "")}"));
            Line($"- CAMP {now:P0}: day {Clock.Day} {Clock.Phase} {Clock.Cycle.PhaseElapsed:0} s, within 4 cells: {Show(near)}; alive on the map {ZombieManager.Instance.AliveCount}; hero {Vector2.Distance(_hero.transform.position, at):0} cells away, squad {squad}; turrets {string.Join(", ", Turret.All.Select(t => $"{t.Ammo} rounds, {Vector2.Distance(t.transform.position, at):0} away"))}");
            foreach (var z in ZombieManager.Instance.Active)
            {
                if (!z.IsAlive || Vector2.Distance(z.transform.position, at) > 4f) continue;
                string sight = $"hero {Between(_hero.transform.position, z)}";
                foreach (var a in Ally.All) sight += $", ally {Between(a.Position, z)}";
                foreach (var t in Turret.All) sight += $", turret {Between(t.transform.position, z)}";
                Line($"  - {z.Definition.displayName} at {(Vector2)z.transform.position - at} from the fire, {z.State}: {sight}");
            }
            if (_campPictures++ < 4) Picture($"{_style.Name}-camp-{_campPictures}", at);
        }

        int _campPictures;

        /// <summary>What closes the line from a shooter to a zombie, "clear" when nothing does.</summary>
        static string Between(Vector2 from, Zombie z)
        {
            foreach (var hit in Physics2D.LinecastAll(from, z.transform.position, Layers.VisionBlockMask))
                if (hit.fraction > 0f) return $"behind {(hit.collider.transform.parent != null ? hit.collider.transform.parent.name + "/" : "")}{hit.collider.name}";
            return "clear";
        }

        void Loss(Health h, ref float total)
        {
            if (h == null) return;
            if (_health.TryGetValue(h, out float was) && h.Current < was) total += was - h.Current;
            _health[h] = h.Current;
        }

        static void Picture(string name, Vector2 at)
        {
            var cam = Camera.main;
            var rt = new RenderTexture(1280, 720, 24);
            var target = cam.targetTexture;
            var place = cam.transform.position;
            float size = cam.orthographicSize;
            cam.transform.position = new Vector3(at.x, at.y, place.z);
            cam.orthographicSize = 7f;
            cam.targetTexture = rt;
            cam.Render();
            RenderTexture.active = rt;
            var tex = new Texture2D(rt.width, rt.height, TextureFormat.RGB24, false);
            tex.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0);
            tex.Apply();
            File.WriteAllBytes(Path.Combine(Dir, name + ".png"), tex.EncodeToPNG());
            RenderTexture.active = null;
            cam.targetTexture = target;
            cam.transform.position = place;
            cam.orthographicSize = size;
            Object.Destroy(tex);
            rt.Release();
        }

        // ---------- what a player does ----------

        Zombie Threat(float radius)
        {
            Vector2 p = _hero.transform.position;
            Zombie best = null;
            float r = radius * radius;
            foreach (var z in ZombieManager.Instance.Active)
            {
                float d = ((Vector2)z.transform.position - p).sqrMagnitude;
                if (z.IsAlive && d < r) { r = d; best = z; }
            }
            return best;
        }

        /// <summary>Stand and let the hero shoot until nobody is near.</summary>
        IEnumerator Fight(float radius = 9f)
        {
            float end = Time.time + 25f;
            if (Threat(radius) == null) yield break;
            _commander.Stop();
            while (!Over && Time.time < end && Threat(radius) != null)
            {
                if (_heroHealth.Normalized < 0.45f && _camp != Vector2.zero && Vector2.Distance(_hero.transform.position, _camp) > 6f)
                {
                    if (_commander.MoveGoal == null) _commander.OrderMove(_camp + new Vector2(0f, -1.6f)); // back to the squad and the fire
                }
                yield return Frame();
            }
        }

        bool DayWork => !Over && (Clock.Paused || Clock.Phase == DayPhase.Morning || Clock.Phase == DayPhase.Day);

        IEnumerator GoTo(Vector2 point, float near = 1.4f, float seconds = 45f)
        {
            float end = Time.time + seconds;
            bool byDay = DayWork;
            _commander.OrderMove(point);
            while (!Over && Time.time < end && byDay == DayWork && Vector2.Distance(_hero.transform.position, point) > near)
            {
                if (Threat(7f) != null) { yield return Fight(); _commander.OrderMove(point); }
                else if (_commander.MoveGoal == null) _commander.OrderMove(point);
                yield return Frame();
            }
            _commander.Stop();
        }

        /// <summary>Holds F next to something until it is done.</summary>
        IEnumerator Hold(Func<bool> done, float seconds)
        {
            float end = Time.time + seconds;
            bool byDay = DayWork;
            while (!Over && Time.time < end && byDay == DayWork && !done())
            {
                if (Threat(5f) != null) yield return Fight(7f);
                yield return Frame(Key.F);
            }
            yield return Frame();
        }

        /// <summary>Pays for a blueprint and lays it, as a click in the build menu does, then builds it by hand.</summary>
        IEnumerator Put(string item, Vector2Int cell, bool byHand = true)
        {
            var def = _build.CatalogItem(item);
            if (!BuildPlacement.Unlocked(def) || !BuildPlacement.Offered(def)) yield break;
            if (!BuildPlacement.CanPlace(def, cell, 0, out string why)) { _blocked.Add($"{item}: {why}"); yield break; }
            if (!Bank.TrySpend(def.cost)) { _blocked.Add($"{item}: не хватает ресурсов"); yield break; }
            var site = _build.LaySite(def, cell, 0);
            if (!byHand) yield break;
            yield return GoTo(BuildMath.Center(cell, def.footprint, 0), 1.7f);
            yield return Hold(() => site == null, def.buildSeconds + 8f);
        }

        IEnumerator Gather(ResourceNodeKind kind, int trips, Vector2? around = null)
        {
            Vector2 center = around ?? _camp;
            float reach = around.HasValue ? 9f : 38f;
            for (int i = 0; i < trips && DayWork; i++)
            {
                while (DayWork && !_builder.Backpack.IsFull)
                {
                    var node = ResourceNode.All.Where(n => !n.IsDepleted && n.Kind == kind && n.Next.HasValue && _builder.Backpack.Room(n.Next.Value) > 0
                                                            && ((Vector2)n.Position - center).magnitude < reach && !_skip.Contains(n))
                        .OrderBy(n => (n.Position - (Vector2)_hero.transform.position).sqrMagnitude).FirstOrDefault();
                    if (node == null) break;
                    yield return GoTo(node.Position, 1.8f, 30f);
                    float before = _builder.Backpack.Weight;
                    yield return Hold(() => node == null || node.IsDepleted || _builder.Backpack.IsFull || !DayWork, 25f);
                    if (_builder.Backpack.Weight <= before) _skip.Add(node); // out of reach
                }
                var drop = Stockpile.NearestDrop(_hero.transform.position);
                if (drop == null || _builder.Backpack.IsEmpty) break;
                yield return GoTo(drop.position, 2.2f, 60f);
                yield return Frame();
            }
        }

        readonly HashSet<ResourceNode> _skip = new HashSet<ResourceNode>();

        Vector2Int CampCell => BaseCore.Current.Cell;

        /// <summary>First free cell for a building around the fire, ring by ring.</summary>
        Vector2Int? Free(string item, int from, int to)
        {
            var def = _build.CatalogItem(item);
            for (int r = from; r <= to; r++)
            for (int x = -r; x <= r; x++)
            for (int y = -r; y <= r; y++)
            {
                if (Mathf.Max(Mathf.Abs(x), Mathf.Abs(y)) != r) continue;
                var c = CampCell + new Vector2Int(x, y);
                if (BuildPlacement.CanPlace(def, c, 0, out _)) return c;
            }
            return null;
        }

        IEnumerator Found()
        {
            var def = _build.CatalogItem("Build_CampCore");
            var start = Vector2Int.FloorToInt(_hero.transform.position);
            Vector2Int? spot = null;
            for (int r = 3; r < 30 && spot == null; r++)
            for (int x = -r; x <= r && spot == null; x++)
            for (int y = -r; y <= r && spot == null; y++)
                if (Mathf.Max(Mathf.Abs(x), Mathf.Abs(y)) == r && BuildPlacement.CanPlace(def, start + new Vector2Int(x, y), 0, out _)) spot = start + new Vector2Int(x, y);
            Assert.IsNotNull(spot, "a place for the camp");
            yield return Put("Build_CampCore", spot.Value);
            for (int i = 0; i < 5; i++) yield return Frame();
            Assert.IsNotNull(BaseCore.Current, "the camp is lit");
            _camp = BaseCore.Current.transform.position;
            foreach (var kind in ResourceNode.All.Where(n => !n.IsDepleted).GroupBy(n => n.Kind))
                Line($"- on the map: {kind.Key} {kind.Count()}, within 38 cells {kind.Count(n => (n.Position - _camp).magnitude < 38f)}, nearest {kind.Min(n => (n.Position - _camp).magnitude):0}");
            Line($"- caches {LootCache.All.Count}, within 38 cells {LootCache.All.Count(c => (c.Position - _camp).magnitude < 38f)}");
            Line($"- camp at {_camp}, clock at {GameSession.Instance.PlaySeconds:0} s of play");
        }

        /// <summary>Picks up what a day needs: repairs, ammunition into turrets.</summary>
        IEnumerator Upkeep()
        {
            foreach (var t in Turret.All.ToList())
            {
                if (Over || t == null || !t.IsOperational) continue;
                bool worn = t.CurrentHealth < t.MaxHealth * 0.9f, low = t.RefillCapacity > 0 && t.Ammo < t.RefillCapacity * 0.8f;
                if (!worn && !low) continue;
                yield return GoTo(t.transform.position, 1.7f, 20f);
                yield return Hold(() => t == null || !t.IsOperational || (t.Ammo >= t.RefillCapacity && t.CurrentHealth >= t.MaxHealth) || Bank.Get(t.RefillResource) == 0, 12f);
            }
        }

        IEnumerator Day()
        {
            int day = Clock.Day;
            if (!_style.Builds) yield break;
            if (Stockpile.All.Count == 0 && Free("Build_Stockpile", 2, 5) is { } store) yield return Put("Build_Stockpile", store);

            if (_style.SquadWorks)
            {
                var squad = Ally.All.Where(a => !a.IsTemporary && !a.IsDowned).ToList();
                for (int i = 0; i < squad.Count; i++)
                {
                    var kind = i % 2 == 0 ? ResourceNodeKind.Tree : ResourceNodeKind.Scrap;
                    var node = ResourceNode.All.Where(n => !n.IsDepleted && n.Kind == kind && (n.Position - _camp).magnitude < 35f).OrderBy(n => (n.Position - _camp).sqrMagnitude).FirstOrDefault();
                    if (node != null) squad[i].OrderGather(node);
                }
            }

            yield return Turrets(day);
            yield return Gather(ResourceNodeKind.Tree, _style.Trees);
            yield return Walls(_style.Walls);
            yield return Gather(ResourceNodeKind.Container, _style.Crates);
            yield return Gather(ResourceNodeKind.Scrap, _style.Metal);
            if (_style.Research && BaseCore.Current.Level == 1 && BaseCore.Current.TryUpgrade()) Line($"- day {day}: the fire is level 2");
            if (_style.Explores) yield return Explore(day);
            yield return Turrets(day);
            if (_style.Research) yield return Bench();
            yield return Walls(_style.Walls);
        }

        IEnumerator Turrets(int day)
        {
            int want = _style.Turrets * day;
            while (DayWork && Turret.All.Count(t => t.IsOperational) < want)
            {
                string item = Workshop.BuildableOpen("Build_TurretShotgun") && Turret.All.Count % 2 == 1 ? "Build_TurretShotgun" : "Build_TurretMG";
                if (!Bank.CanAfford(_build.CatalogItem(item).cost) || !(Free(item, 3, 5) is { } cell)) yield break;
                int before = Turret.All.Count;
                yield return Put(item, cell);
                if (Turret.All.Count == before) yield break;
            }
            yield return Upkeep();
        }

        /// <summary>A ring round the fire with a gap in the middle of each side.</summary>
        IEnumerator Walls(int count)
        {
            int r = BaseLevels.ZoneSize(BaseCore.Current.Level) / 2; // the edge of the build zone
            string item = Workshop.BuildableOpen("Build_WallMetal") && Bank.Get(ResourceType.Scrap) > 60 ? "Build_WallMetal" : "Build_WallWood";
            var def = _build.CatalogItem(item);
            var ring = new List<Vector2Int>();
            for (int i = -r; i <= r; i++)
            {
                if (Mathf.Abs(i) <= 1) continue;
                ring.Add(CampCell + new Vector2Int(i, -r)); ring.Add(CampCell + new Vector2Int(i, r));
                ring.Add(CampCell + new Vector2Int(-r, i)); ring.Add(CampCell + new Vector2Int(r, i));
            }
            var free = ring.Distinct().Where(c => BuildPlacement.CanPlace(def, c, 0, out _)).OrderBy(c => Mathf.Atan2(c.y - CampCell.y, c.x - CampCell.x)).Take(count).ToList();
            foreach (var c in free)
            {
                if (!DayWork || !Bank.CanAfford(def.cost)) yield break;
                yield return Put(item, c);
            }
        }

        IEnumerator Bench()
        {
            if (Workbench.Nearest(_camp, 12f) == null && Free("Build_Workbench", 2, 5) is { } spot) yield return Put("Build_Workbench", spot);
            var bench = Workbench.Nearest(_camp, 12f);
            if (bench == null) yield break;
            foreach (string id in new[] { "med", "press", "tshot", "metal" })
            {
                var node = TechTree.Nodes.FirstOrDefault(n => n.Id == id);
                if (!DayWork || node == null || Workshop.Current.IsDone(id)) continue;
                if (Workshop.Current.Active == null && !Workshop.Current.StartResearch(node, Bank)) continue;
                yield return GoTo(bench.transform.position, 1.7f, 25f);
                yield return Hold(() => Workshop.Current.Active == null || !DayWork, 130f);
            }
        }

        /// <summary>The survivor under siege when there is one, otherwise the locked store, otherwise crates.</summary>
        IEnumerator Explore(int day)
        {
            var rescue = Object.FindFirstObjectByType<SurvivorRescue>();
            if (rescue != null && rescue.IsActive)
            {
                Line($"- rescue: going, {rescue.TimeLeft:0} s left");
                foreach (var a in Ally.All) if (!a.IsDowned) a.Command(AllyOrder.Follow);
                int squad = Ally.All.Count(a => !a.IsTemporary);
                float end = Time.time + 170f;
                while (DayWork && rescue.IsActive && Time.time < end) yield return GoTo(rescue.SurvivorPosition, 2.2f, 20f);
                Line($"- rescue: over, squad {squad} -> {Ally.All.Count(a => !a.IsTemporary)}");
            }
            var store = LockedStore.All.FirstOrDefault(s => !s.IsOpen);
            if (day >= 2 && store != null && DayWork && Bank.Get(ResourceType.Ammo) >= 40 && Ally.All.Count(a => !a.IsTemporary && !a.IsDowned) >= 2)
            {
                foreach (var a in Ally.All) if (!a.IsDowned) a.Command(AllyOrder.Follow);
                yield return GoTo(store.Position, 1.8f, 70f);
                yield return Hold(() => store.IsOpen || !DayWork, 60f);
                yield return Fight(12f);
                Line($"- locked store: {(store.IsOpen ? "opened" : "not opened")}");
                if (store.IsOpen) yield return Gather(ResourceNodeKind.Container, 1, store.Position);
            }
            foreach (var cache in LootCache.All.Where(c => !c.IsOpen && (c.Position - _camp).magnitude < 30f).OrderBy(c => (c.Position - _camp).sqrMagnitude).Take(2).ToList())
            {
                if (!DayWork) yield break;
                yield return GoTo(cache.Position, 1.8f, 45f);
                yield return Hold(() => cache.IsOpen || !DayWork, 25f);
            }
        }

        IEnumerator Dusk()
        {
            foreach (var a in Ally.All) if (!a.IsTemporary && !a.IsDowned && _style.Builds) a.Command(AllyOrder.Hold, _camp + new Vector2(1.5f * (a.Definition.name.GetHashCode() % 2 == 0 ? 1 : -1), -1.5f));
            if (_style.Builds) yield return GoTo(_camp + new Vector2(0f, -1.6f), 0.8f, 60f);
            if (_style.Upkeep) yield return Upkeep();
            if (_style.Builds) yield return GoTo(_camp + new Vector2(0f, -1.6f), 0.8f, 30f);
            while (!Over && !Clock.IsNight) yield return Frame();
        }

        IEnumerator Night()
        {
            int night = Clock.Day;
            _killed.Clear();
            _frames.Clear();
            _wallsLost = 0;
            _peak = 0;
            _heroDamage = _allyDamage = 0f;
            float coreLow = 1f, began = Time.time, nextLull = Time.time + 20f, nextNade = 0f;
            int structures = Structure.All.Count(s => s.Definition != null), turrets = Turret.All.Count(t => t.IsOperational);
            var before = Stock();
            var weapons = _hero.GetComponent<PlayerWeapons>();
            int shots = weapons.ShotsFired, nades = _grenades.Thrown;
            Line($"\n## Night {night}\n- start: hero {_heroHealth.Normalized:P0}, squad {Ally.All.Count(a => !a.IsTemporary && !a.IsDowned)}, turrets {turrets}, buildings {structures}, storage {before}");
            bool pictured = false;
            while (!Over && Clock.IsNight)
            {
                if (BaseCore.Current != null) coreLow = Mathf.Min(coreLow, BaseCore.Current.Health.Normalized);
                if (!pictured && ZombieManager.Instance.AliveCount >= 12) { pictured = true; Picture($"{_style.Name}-night-{night}", _camp); }
                var near = Threat(11f);
                if (_style.Grenades && near != null && Time.time > nextNade && _grenades.Selected != null && _grenades.Count(_grenades.Selected) > 0)
                {
                    Vector2 p = near.transform.position;
                    int crowd = ZombieManager.Instance.Active.Count(z => z.IsAlive && ((Vector2)z.transform.position - p).sqrMagnitude < 9f);
                    float d = Vector2.Distance(p, _hero.transform.position);
                    if (crowd >= 4 && d > 6f && Vector2.Distance(p, _camp) > 5f && Physics2D.CircleCast(_hero.transform.position, 0.3f, p - (Vector2)_hero.transform.position, d, Layers.ObstaclesMask).collider == null)
                    {
                        nextNade = Time.time + 4f;
                        Vector3 s = Camera.main.WorldToScreenPoint(p);
                        InputSystem.QueueStateEvent(_mouse, new MouseState { position = new Vector2(s.x, s.y) });
                        yield return Frame();
                        yield return Frame(Key.G);
                        yield return Frame();
                        var thrown = Object.FindFirstObjectByType<GrenadeProjectile>();
                        if (thrown != null) Line($"- grenade: hero {(Vector2)_hero.transform.position}, meant {p}, cursor {_hero.CursorPoint}, flying to {thrown.GetComponent<Rigidbody2D>().linearVelocity.normalized}");
                    }
                }
                if (_style.Upkeep && near == null && Time.time > nextLull)
                {
                    nextLull = Time.time + 15f;
                    yield return Upkeep();
                    if (!Over) yield return GoTo(_camp + new Vector2(0f, -1.6f), 0.8f, 15f);
                }
                yield return Frame(_style.Builds && Ally.All.Any(a => a.IsDowned && Vector2.Distance(a.Position, _hero.transform.position) < 2f) ? new[] { Key.F } : Array.Empty<Key>());
            }
            _frames.Sort();
            string frame = _frames.Count == 0 ? "-" : $"avg {_frames.Average() * 1000f:0.0} ms, 95% {_frames[(int)(_frames.Count * 0.95f)] * 1000f:0.0} ms, max {_frames[_frames.Count - 1] * 1000f:0.0} ms";
            Line($"- {(Over ? "ENDED: " + GameSession.Instance.Reason : "survived")} after {Time.time - began:0} s; killed: {Show(_killed)} (total {_killed.Values.Sum()}), most alive at once {_peak}, left alive {ZombieManager.Instance.AliveCount}");
            Line($"- hero lost {_heroDamage:0} hp (now {_heroHealth.Normalized:P0}); squad lost {_allyDamage:0} hp, standing {Ally.All.Count(a => !a.IsTemporary && !a.IsDowned)}; campfire lowest {coreLow:P0}");
            Line($"- lost: walls {_wallsLost}, turrets {turrets - Turret.All.Count(t => t.IsOperational)}, buildings {structures - Structure.All.Count(s => s.Definition != null)}; hero shots {weapons.ShotsFired - shots}, grenades {_grenades.Thrown - nades}");
            Line($"- storage after: {Stock()}; frame time in the editor: {frame}");
        }

        static string Stock() => string.Join(" ", ((ResourceType[])Enum.GetValues(typeof(ResourceType))).Where(t => Bank.Get(t) > 0).Select(t => $"{t}:{Bank.Get(t)}"));

        // ---------- the run ----------

        IEnumerator Play(Style style)
        {
            _style = style;
            Line($"# {style.Name}\n");
            NewJourney.Reset();
            SaveSystem.Delete();
            SceneManager.LoadScene(SceneNames.Forest);
            yield return null;
            yield return null;
            yield return null;
            Time.captureDeltaTime = 1f / 30f; // every step is 1/30 s of the game, as fast as this machine can
            Find();
            yield return Found();

            while (!Over)
            {
                yield return Day();
                while (DayWork) { yield return Frame(); if (_style.Builds) yield return Fight(); }
                if (Over) break;
                yield return Dusk();
                if (Over) break;
                yield return Night();
                if (Over) break;
                for (int i = 0; i < 5; i++) yield return Frame();
                bool saved = SaveSystem.Read().Status == SaveStatus.Ok;
                Line($"- dawn of day {Clock.Day}: saved {saved}, can leave {Location.Instance.CanLeave}");
                if (_style.Reload && Clock.Day == 2)
                {
                    var was = Stock();
                    Assert.IsTrue(SaveSystem.Continue());
                    yield return null;
                    yield return null;
                    yield return null;
                    Find();
                    _skip.Clear();
                    Line($"- reloaded at dawn: day {Clock.Day}, storage same: {was == Stock()}, hints kept: {HintsController.Instance.Book.Finished.Count}");
                }
                if (!Location.Instance.CanLeave) continue;
                foreach (var a in Ally.All) if (!a.IsDowned) a.Command(AllyOrder.Follow);
                yield return GoTo(LeavePoint.Instance.transform.position, 1.6f, 150f);
                Line($"- at the road: {Vector2.Distance(_hero.transform.position, LeavePoint.Instance.transform.position):0.0} cells away");
                LeavePoint.Instance.Depart(); // the button of the departure window
            }
            yield return null;
            yield return null;
            var hud = Object.FindFirstObjectByType<SnowTD.UI.WorldHudController>().GetComponent<UIDocument>().rootVisualElement;
            Line($"\n## End\n- {GameSession.Instance.Result}: {GameSession.Instance.Reason}; {GameSession.Instance.PlaySeconds / 60f:0} min of play");
            Line($"- demo screen {hud.Q("demo-overlay").resolvedStyle.display}, defeat screen {hud.Q("end-overlay").resolvedStyle.display}");
            Line($"- hints shown: {string.Join(", ", _hintsShown)}");
            Line($"- could not build: {string.Join("; ", _blocked)}");
            Line($"- standing still away from the camp: {_farStalls}");
            Line($"- errors in the log: {_errors.Count}");
            foreach (var e in _errors) Line("  - " + e);
            File.WriteAllLines(Path.Combine(Dir, style.Name + "-notices.txt"), _notices);
        }

        // ---------- one night behind a closed ring ----------

        /// <summary>Third-night horde against a closed 9x9 ring of wooden walls: who goes for what, every blow on a wall, the first breach.</summary>
        IEnumerator ClosedRing(string name, bool armed)
        {
            _style = new Style { Name = name };
            Line($"# {name}\n");
            NewJourney.Reset();
            SaveSystem.Delete();
            SceneManager.LoadScene(SceneNames.Forest);
            yield return null;
            yield return null;
            yield return null;
            Time.captureDeltaTime = 1f / 30f;
            Find();
            yield return Found();

            // Everybody inside, then the ring at once (free: the question is the night, not the wood).
            if (!armed) { TestScene.RemoveAllies(); Bank.Take(ResourceType.Ammo, Bank.Get(ResourceType.Ammo)); _commander.SetDirectControl(true); }
            yield return null;
            var inside = new List<Rigidbody2D> { _hero.GetComponent<Rigidbody2D>() };
            foreach (var ally in Ally.All) { ally.Command(AllyOrder.Hold, _camp + new Vector2(1.5f, -1.5f)); inside.Add(ally.GetComponent<Rigidbody2D>()); }
            for (int i = 0; i < inside.Count; i++) { Vector2 at = _camp + new Vector2(-1.5f + 1.5f * i, -1.6f); inside[i].position = at; inside[i].transform.position = at; }
            yield return null;
            if (armed)
            {
                var gun = _build.CatalogItem("Build_TurretMG");
                _build.LaySite(gun, Free("Build_TurretMG", 2, 3).Value, 0).AddWork(gun.buildSeconds + 1f);
            }
            var wall = _build.CatalogItem("Build_WallWood");
            const int r = 4;
            var ring = new List<Vector2Int>();
            for (int x = -r; x <= r; x++)
            for (int y = -r; y <= r; y++)
                if (Mathf.Max(Mathf.Abs(x), Mathf.Abs(y)) == r) ring.Add(CampCell + new Vector2Int(x, y));
            foreach (var c in ring)
            {
                if (BuildPlacement.CanPlace(wall, c, 0, out string why)) _build.LaySite(wall, c, 0).AddWork(wall.buildSeconds + 1f);
                else Line($"- no wall at {c - CampCell}: {why}");
            }
            for (int i = 0; i < 5; i++) yield return null;
            var walls = WallHealthMap.Main;
            var last = ring.Where(c => walls.HealthAt(c) > 0f).ToDictionary(c => c, c => walls.HealthAt(c));
            Line($"- ring: {last.Count} of {ring.Count} walls, {last.Values.Sum():0} health, closed: {Sealed(r)}; turrets {Turret.All.Count}, squad {Ally.All.Count}, storage {Stock()}");

            Clock.Restore(3, 0f);
            for (int i = 0; i < 4 && !Clock.IsNight; i++) { Clock.SkipPhase(); yield return null; }
            Line($"- night {Clock.Day}, waves of {string.Join(", ", SnowTD.Waves.WaveDirector.Instance.CurrentPlan.Waves.Select(w => $"{w.Spawns.Count} at {w.StartTime:0} s"))}, budget {SnowTD.Waves.WaveDirector.Instance.CurrentPlan.Budget:0}");
            Assert.IsTrue(Clock.IsNight && Clock.Day == 3);

            var goals = new Dictionary<Zombie, string>();
            var goalCount = new Dictionary<string, int>();
            var timers = new Dictionary<Zombie, float>();
            var hitsBy = new Dictionary<string, int>();
            var detail = new List<string> { "time;event;who;detail" };
            _killed.Clear();
            int hits = 0;
            float damage = 0f, firstHit = -1f, breach = -1f, nextLine = 0f, coreLow = 1f, blownDamage = 0f;
            while (!Over && Clock.IsNight)
            {
                yield return Frame();
                if (Over || ZombieManager.Instance == null) break;
                float now = Clock.Cycle.PhaseElapsed;
                var struck = new List<Zombie>();
                foreach (var z in ZombieManager.Instance.Active)
                {
                    if (!z.IsAlive) continue;
                    timers.TryGetValue(z, out float t);
                    if (z.AttackTimer > t + 0.01f) struck.Add(z);
                    timers[z] = z.AttackTimer;
                    string goal = Goal(z);
                    if (goals.TryGetValue(z, out string was) && was == goal) continue;
                    goals[z] = goal;
                    Add(goalCount, goal.Split('@')[0]);
                    detail.Add($"{now:0.0};goal;{z.Definition.displayName}#{z.GetInstanceID()};{goal}");
                }
                foreach (var c in last.Keys.ToList())
                {
                    float h = walls.HealthAt(c);
                    float lost = last[c] - h;
                    last[c] = h;
                    if (lost <= 0.01f) continue;
                    var by = struck.Where(z => Vector2.Distance(z.transform.position, new Vector2(c.x + 0.5f, c.y + 0.5f)) < 1.5f).OrderBy(z => Vector2.Distance(z.transform.position, new Vector2(c.x + 0.5f, c.y + 0.5f))).FirstOrDefault();
                    string who = by != null ? by.Definition.displayName : "blast or other";
                    if (by == null) blownDamage += lost;
                    hits++;
                    damage += lost;
                    Add(hitsBy, who);
                    if (firstHit < 0f) firstHit = now;
                    detail.Add($"{now:0.0};hit;{who};wall {c - CampCell} -{lost:0} left {h:0}");
                    if (h <= 0f && breach < 0f) { breach = now; Line($"- FIRST BREACH at {now:0} s: wall {c - CampCell} by {who}"); Picture($"{name}-breach", _camp); }
                }
                if (BaseCore.Current != null) coreLow = Mathf.Min(coreLow, BaseCore.Current.Health.Normalized);
                if (now < nextLine) continue;
                nextLine = now + 15f;
                Line($"- {now:0} s: alive {ZombieManager.Instance.AliveCount}, walls {last.Count(k => k.Value > 0f)}, health {last.Values.Sum():0}, weakest {last.Values.Where(v => v > 0f).DefaultIfEmpty(0f).Min():0}, blows {hits}; campfire {(BaseCore.Current != null ? BaseCore.Current.Health.Normalized : 0f):P0}, hero {_heroHealth.Normalized:P0}, turret rounds {Turret.All.Sum(t => t.Ammo)}, storage ammo {Bank.Get(ResourceType.Ammo)}");
            }
            Line($"\n## Result\n- {(Over ? "ENDED: " + GameSession.Instance.Reason : "night survived")}; campfire lowest {coreLow:P0}; killed {Show(_killed)} (total {_killed.Values.Sum()})");
            Line($"- first blow {firstHit:0} s, first breach {(breach < 0f ? "none" : $"{breach:0} s")}, blows {hits} for {damage:0} damage ({blownDamage:0} by blasts or unknown), by {Show(hitsBy)}; walls destroyed {last.Count(k => k.Value <= 0f)}");
            Line($"- goals chosen (each change counts): {Show(goalCount)}");
            Line($"- stalls near the camp {_stalls.Cases.Count - _farStalls}, far {_farStalls}; errors {_errors.Count}");
            foreach (var e in _errors) Line("  - " + e);
            File.WriteAllLines(Path.Combine(Dir, name + "-events.csv"), detail);
        }

        /// <summary>What a zombie is after and, when its way leads through a structure, which one.</summary>
        string Goal(Zombie z)
        {
            var flow = FlowFieldService.Instance;
            FlowField field;
            string what;
            if (z.State == ZombieState.Chase && z.Target != null) { what = z.Target == _heroHealth ? "hero" : "ally"; field = flow.FieldTo(z.Target.transform.position); }
            else if (z.State == ZombieState.Investigate) { what = "noise"; field = flow.FieldTo(z.TargetPoint); }
            else if (z.State == ZombieState.Wander) { what = "campfire"; field = flow.CoreField; }
            else return z.State.ToString();
            if (field == null || !flow.TryStep(field, z.transform.position, out _, out var blocker) || blocker == null) return what;
            return $"{what} through a wall@{blocker.Cell - CampCell}";
        }

        /// <summary>True when nothing can walk from the campfire out of the ring without breaking something.</summary>
        bool Sealed(int r)
        {
            var flow = FlowFieldService.Instance;
            var seen = new HashSet<Vector2Int> { CampCell };
            var queue = new Queue<Vector2Int>(seen);
            while (queue.Count > 0)
            {
                var c = queue.Dequeue();
                foreach (var d in new[] { Vector2Int.up, Vector2Int.down, Vector2Int.left, Vector2Int.right })
                {
                    var n = c + d;
                    int i = flow.IndexOf(new Vector2(n.x + 0.5f, n.y + 0.5f));
                    if (i < 0 || flow.Grid.IsBlocked(i) || flow.Grid.IsBreakable(i) || !seen.Add(n)) continue;
                    if (Mathf.Max(Mathf.Abs(n.x - CampCell.x), Mathf.Abs(n.y - CampCell.y)) > r) return false;
                    queue.Enqueue(n);
                }
            }
            return true;
        }

        [UnityTest, Timeout(1200000)]
        public IEnumerator ClosedRingArmed() { yield return ClosedRing("ring-armed", true); }

        [UnityTest, Timeout(1200000)]
        public IEnumerator ClosedRingNoAmmo() { yield return ClosedRing("ring-noammo", false); }

        [UnityTest, Timeout(7200000)]
        public IEnumerator Prepared()
        {
            yield return Play(new Style { Name = "prepared", Trees = 3, Metal = 2, Crates = 2, Walls = 16, Turrets = 2, Research = true, Explores = true, SquadWorks = true, Upkeep = true, Grenades = true, Reload = true });
        }

        [UnityTest, Timeout(7200000)]
        public IEnumerator Weak()
        {
            yield return Play(new Style { Name = "weak", Trees = 1, Metal = 0, Walls = 4, Turrets = 1, Upkeep = true });
        }

        [UnityTest, Timeout(7200000)]
        public IEnumerator Passive()
        {
            yield return Play(new Style { Name = "passive", Builds = false });
        }
    }
}
