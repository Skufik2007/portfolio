using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.World;
using UnityEngine;

namespace SnowTD.Waves
{
    /// <summary>
    /// Night wave director. When night falls it reads how the defence is doing, plans the night with
    /// <see cref="WavePlanner"/> (budget → zombie mix → 2–4 directions → build-up/peak/breather timing), announces each
    /// wave at the map edge before it arrives, and lets it trickle in from that side. By day it lets the ambient
    /// spawner keep a few stragglers around; at night the spawner rests and only waves come.
    /// </summary>
    public sealed class WaveDirector : MonoBehaviour
    {
        [SerializeField] WaveDirectorConfig config;
        [SerializeField] Health playerHealth;
        [SerializeField] Health coreHealth;
        [SerializeField] ZombieSpawner daySpawner;
        [Tooltip("Journey locations: packs of 1–10 roaming by day instead of the test map's population keeper.")]
        [SerializeField] DayPackSpawner dayPacks;
        [SerializeField] int seed = 11;

        sealed class Pending
        {
            public WavePlan Plan;
            public bool Announced;
            public int Spawned;
            public Vector2 Anchor;
        }

        readonly List<Pending> _waves = new List<Pending>();
        readonly List<WaveEntry> _entries = new List<WaveEntry>();
        System.Random _rng;
        float _nightClock;
        int _killsTonight;

        public static WaveDirector Instance { get; private set; }
        public NightPlan CurrentPlan { get; private set; }
        public int WavesArrived { get; private set; }
        public int WavesTotal => CurrentPlan?.Waves.Count ?? 0;
        public int KillsTotal { get; private set; }
        public WaveDirectorConfig Config => config;

        /// <summary>Direction and size word of a wave that has just been announced.</summary>
        public event System.Action<Compass, string> WaveAnnounced;
        public event System.Action<Compass> WaveArrived;

        /// <summary>Seconds until the next unannounced/unarrived wave (negative when none).</summary>
        public float NextWaveIn
        {
            get
            {
                foreach (var w in _waves) if (w.Spawned == 0) return w.Plan.StartTime - _nightClock;
                return -1f;
            }
        }

        void Awake()
        {
            Instance = this;
            _rng = new System.Random(seed);
            foreach (var e in config.entries) _entries.Add(new WaveEntry(e.cost, e.weight, e.minNight, e.special));
        }

        void Start()
        {
            var dn = DayNightController.Instance;
            if (dn != null) dn.PhaseChanged += OnPhaseChanged;
            if (ZombieManager.Instance != null) ZombieManager.Instance.Killed += OnKilled;
        }

        void OnDestroy()
        {
            if (Instance == this) Instance = null;
            if (DayNightController.Instance != null) DayNightController.Instance.PhaseChanged -= OnPhaseChanged;
            if (ZombieManager.Instance != null) ZombieManager.Instance.Killed -= OnKilled;
        }

        /// <summary>Carries on the count of a saved run.</summary>
        public void RestoreKills(int total) => KillsTotal = Mathf.Max(0, total);

        void OnKilled(Zombie z) { _killsTonight++; KillsTotal++; }

        void OnPhaseChanged(DayPhase phase, int day)
        {
            // Touch the ambient spawner only at dusk (rest) and dawn (wake) so anything else that paused it stays in charge.
            if (phase == DayPhase.Evening || phase == DayPhase.Morning) ApplySpawner(phase);
            switch (phase)
            {
                case DayPhase.Evening:
                    int dusk = Mathf.RoundToInt(DayNightController.Instance.Cycle.PhaseDuration);
                    Notifications.Post(Location.Active
                        ? $"До темноты {dusk} секунд — орда пойдёт к Северску мимо лагеря, держитесь у костра"
                        : $"До темноты {dusk} секунд — возвращайтесь на базу", NoticeKind.Warning);
                    break;
                case DayPhase.Night:
                    BeginNight(day, DayNightController.Instance.Cycle.IsFinalNight);
                    break;
                case DayPhase.Morning:
                    Notifications.Post($"Ночь {day - 1} пережита. Убито заражённых: {_killsTonight}", NoticeKind.Good);
                    _waves.Clear();
                    break;
            }
        }

        void ApplySpawner(DayPhase phase)
        {
            bool rest = phase == DayPhase.Evening || phase == DayPhase.Night;
            if (daySpawner != null) daySpawner.Paused = rest;
            if (dayPacks != null) dayPacks.Paused = rest;
        }

        /// <summary>Where waves form: the night arena on a journey, otherwise the whole map.</summary>
        RectInt BattleArea()
        {
            var zone = DefenseZone.Current;
            if (zone != null && zone.Active) return zone.Arena;
            var service = FlowFieldService.Instance;
            return service != null ? service.MapRect : new RectInt(0, 0, 1, 1);
        }

        /// <summary>Plans and starts tonight's waves (called on nightfall; public for the debug menu and tests).</summary>
        public void BeginNight(int night, bool finalNight)
        {
            float player01 = playerHealth != null ? playerHealth.Normalized : 1f;
            var core = coreHealth != null ? coreHealth : (BaseCore.Current != null ? BaseCore.Current.Health : null);
            float core01 = core != null ? core.Normalized : 1f;
            float adapt = WavePlanner.Adapt(player01, core01, out float specialBias);
            float seconds = DayNightController.Instance != null ? DayNightController.Instance.Config.nightSeconds : 300f;
            // Hordes grow on the road toward Seversk.
            float location = config.locationMultiplier * (Location.Active ? Location.Instance.Config.hordeMultiplier : 1f);
            if (DefenseZone.Current != null) DefenseZone.Current.Close(night); // waves form on the arena edge

            CurrentPlan = WavePlanner.Plan(config.Rules, _entries, night, finalNight, seconds,
                config.DifficultyMultiplier, location, adapt, specialBias, _rng);
            _waves.Clear();
            foreach (var w in CurrentPlan.Waves) _waves.Add(new Pending { Plan = w, Anchor = AnchorFor(w.Direction) });
            _nightClock = 0f;
            _killsTonight = 0;
            WavesArrived = 0;
            string finalText = finalNight ? " Последняя ночь!" : string.Empty;
            Notifications.Post($"Ночь {night}. Волн: {CurrentPlan.Waves.Count}.{finalText}", finalNight ? NoticeKind.Danger : NoticeKind.Warning);
        }

        void Update()
        {
            if (_waves.Count == 0 || Time.deltaTime <= 0f) return;
            _nightClock += Time.deltaTime;

            foreach (var w in _waves)
            {
                if (!w.Announced && _nightClock >= w.Plan.StartTime - config.warningSeconds)
                {
                    w.Announced = true;
                    string size = SizeWord(w.Plan.Spawns.Count);
                    Notifications.Post($"{WavePlanner.Name(w.Plan.Direction)} — {size}", NoticeKind.Danger);
                    WaveAnnounced?.Invoke(w.Plan.Direction, size);
                }
                if (_nightClock < w.Plan.StartTime || w.Spawned >= w.Plan.Spawns.Count) continue;

                // Trickle the wave in over the arrival window.
                float t = config.arrivalSeconds <= 0f ? 1f : Mathf.Clamp01((_nightClock - w.Plan.StartTime) / config.arrivalSeconds);
                int due = Mathf.CeilToInt(t * w.Plan.Spawns.Count);
                if (w.Spawned == 0 && due > 0) { WavesArrived++; WaveArrived?.Invoke(w.Plan.Direction); }
                while (w.Spawned < due) SpawnOne(w);
            }
        }

        void SpawnOne(Pending w)
        {
            var type = config.entries[w.Plan.Spawns[w.Spawned]].type;
            w.Spawned++;
            var manager = ZombieManager.Instance;
            if (manager == null || type == null) return;
            if (TryCellNear(w.Anchor, w.Plan.Direction, out Vector2 p)) manager.Spawn(type, p);
        }

        /// <summary>Point on the battle area's edge for a direction, shifted randomly along the edge.</summary>
        Vector2 AnchorFor(Compass dir)
        {
            if (FlowFieldService.Instance == null) return Vector2.zero;
            float along = 0.5f + ((float)_rng.NextDouble() * 2f - 1f) * config.frontHalfWidth;
            return WaveGeometry.Anchor(BattleArea(), dir, along, config.edgeBand * 0.5f);
        }

        bool TryCellNear(Vector2 anchor, Compass dir, out Vector2 position)
        {
            var service = FlowFieldService.Instance;
            var g = service.Grid;
            var area = BattleArea();
            float spreadAlong = config.frontHalfWidth * WaveGeometry.SideLength(area, dir) * 0.5f;
            for (int attempt = 0; attempt < 40; attempt++)
            {
                float a = ((float)_rng.NextDouble() * 2f - 1f) * spreadAlong;
                float b = (float)_rng.NextDouble() * config.edgeBand;
                Vector2 offset = dir switch
                {
                    Compass.North => new Vector2(a, -b),
                    Compass.South => new Vector2(a, b),
                    Compass.East => new Vector2(-b, a),
                    _ => new Vector2(b, a),
                };
                int idx = service.IndexOf(anchor + offset);
                if (idx < 0 || g.IsBlocked(idx) || g.IsBreakable(idx) || !area.Contains(service.WorldCellOf(idx))) continue;
                position = service.CenterOf(idx) + new Vector2((float)_rng.NextDouble() - 0.5f, (float)_rng.NextDouble() - 0.5f) * 0.6f;
                return true;
            }
            position = anchor;
            return false;
        }

        static string SizeWord(int count) => count < 10 ? "небольшая группа" : count < 25 ? "группа" : "большая группа";
    }
}
