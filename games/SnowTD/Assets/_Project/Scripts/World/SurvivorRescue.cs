using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Allies;
using SnowTD.Characters;
using SnowTD.Core;
using SnowTD.Economy;
using SnowTD.Research;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// «Выживший в беде»: on the first days of a journey location the radio picks up someone who locked themselves
    /// in a house with zombies all around. Clear the house (nobody alive within <see cref="ClearRadius"/>) and get to
    /// them in time, and they join the squad (the first one brings a blueprint); too late, and they are gone. With a
    /// full squad the rescued person shares supplies and walks on.
    /// </summary>
    public sealed class SurvivorRescue : MonoBehaviour
    {
        public const float ClearRadius = 8f, ReachRadius = 3f;

        [SerializeField] AllyDefinition[] survivors = System.Array.Empty<AllyDefinition>();
        [Tooltip("Blueprint each rescue brings, by order (empty = none).")]
        [SerializeField] string[] blueprints = System.Array.Empty<string>();
        [SerializeField] ZombieDefinition walker;
        [SerializeField] ZombieDefinition runner;
        [SerializeField] PawnSpriteSet sprites;
        [Tooltip("A floor point inside each house where someone could hole up.")]
        [SerializeField] Vector2[] houseSpots = System.Array.Empty<Vector2>();
        [SerializeField, Min(10f)] float timeLimit = 180f;
        [SerializeField, Min(0f)] float minDistanceFromCamp = 25f;
        [SerializeField] Vector2 startDelay = new Vector2(20f, 60f);

        readonly List<Zombie> _besiegers = new List<Zombie>();
        readonly HashSet<int> _usedHouses = new HashSet<int>();
        PawnRenderer _figure;
        EventMarkers.Marker _marker;
        float _startAt = -1f, _check;
        int _held;

        public bool IsActive { get; private set; }
        public float TimeLeft { get; private set; }
        public Vector2 SurvivorPosition { get; private set; }
        public AllyDefinition Current => IsActive ? survivors[_held] : null;
        public IReadOnlyList<Zombie> Besiegers => _besiegers;
        public int Held => _held;
        public IReadOnlyList<Vector2> HouseSpots => houseSpots;

        void Start()
        {
            if (DayNightController.Instance != null) DayNightController.Instance.PhaseChanged += OnPhase;
        }

        void OnDestroy()
        {
            if (DayNightController.Instance != null) DayNightController.Instance.PhaseChanged -= OnPhase;
        }

        // One call a day while someone is still out there; the radio crackles a little after the day starts.
        void OnPhase(DayPhase phase, int day)
        {
            if (phase != DayPhase.Day || IsActive || _held >= survivors.Length || !Location.Active) return;
            _startAt = Time.time + Random.Range(startDelay.x, startDelay.y);
        }

        void Update()
        {
            if (!IsActive)
            {
                if (_startAt >= 0f && Time.time >= _startAt) { _startAt = -1f; Begin(PickHouse()); }
                return;
            }
            TimeLeft -= Time.deltaTime;
            if (TimeLeft <= 0f) { Fail(); return; }
            if ((_check -= Time.deltaTime) > 0f) return;
            _check = 0.25f;
            if (Cleared() && SomeoneArrived()) Rescue();
        }

        /// <summary>Who has called so far. A call in progress is not kept: that person calls again next day.</summary>
        public SnowTD.Saves.RescueSave Capture() => new SnowTD.Saves.RescueSave { held = _held, usedHouses = new List<int>(_usedHouses) };

        public void Restore(SnowTD.Saves.RescueSave save)
        {
            _held = Mathf.Clamp(save.held, 0, survivors.Length);
            _usedHouses.Clear();
            _usedHouses.UnionWith(save.usedHouses);
        }

        int PickHouse()
        {
            Vector2 camp = BaseCore.Current != null ? (Vector2)BaseCore.Current.transform.position : Vector2.zero;
            var candidates = new List<int>();
            for (int i = 0; i < houseSpots.Length; i++)
                if (!_usedHouses.Contains(i) && (houseSpots[i] - camp).magnitude >= minDistanceFromCamp) candidates.Add(i);
            if (candidates.Count == 0)
                for (int i = 0; i < houseSpots.Length; i++) if (!_usedHouses.Contains(i)) candidates.Add(i);
            return candidates.Count > 0 ? candidates[Random.Range(0, candidates.Count)] : -1;
        }

        /// <summary>Starts the siege at house <paramref name="house"/> (also from tests); false when it cannot.</summary>
        public bool Begin(int house)
        {
            if (IsActive || house < 0 || house >= houseSpots.Length || _held >= survivors.Length) return false;
            _usedHouses.Add(house);
            IsActive = true;
            TimeLeft = timeLimit;
            SurvivorPosition = houseSpots[house];
            var def = survivors[_held];

            _figure = new GameObject($"Trapped {def.displayName}").AddComponent<PawnRenderer>();
            _figure.transform.position = SurvivorPosition; // Awake has built the layers
            _figure.Configure(sprites, def.look);
            _figure.SetLookDirection(Vector2.down);

            _besiegers.Clear();
            int count = Random.Range(6, 13);
            int runners = Random.Range(1, 3);
            for (int i = 0; i < count; i++)
            {
                var type = i < runners && runner != null ? runner : walker;
                if (type == null || ZombieManager.Instance == null) break;
                var z = ZombieManager.Instance.Spawn(type, FreeSpotAround(SurvivorPosition, 3.5f, 6.5f));
                z.State = ZombieState.Investigate;
                z.TargetPoint = SurvivorPosition;
                _besiegers.Add(z);
            }
            _marker = EventMarkers.Add(SurvivorPosition, "Выживший", urgent: true);
            Notifications.Post($"Рация: «Я в доме, вокруг зомби! Продержусь минуты три…» — {def.displayName}", NoticeKind.Danger);
            return true;
        }

        static Vector2 FreeSpotAround(Vector2 center, float min, float max)
        {
            for (int tries = 0; tries < 20; tries++)
            {
                Vector2 p = center + Random.insideUnitCircle.normalized * Random.Range(min, max);
                if (Physics2D.OverlapCircle(p, 0.35f, Layers.SolidMask) == null) return p;
            }
            return center + Vector2.down * max;
        }

        bool Cleared()
        {
            var manager = ZombieManager.Instance;
            if (manager == null) return true;
            foreach (var z in manager.Active)
                if (z.IsAlive && ((Vector2)z.transform.position - SurvivorPosition).sqrMagnitude < ClearRadius * ClearRadius) return false;
            return true;
        }

        bool SomeoneArrived()
        {
            float r2 = ReachRadius * ReachRadius;
            var hero = FindFirstObjectByType<PlayerController>();
            if (hero != null && ((Vector2)hero.transform.position - SurvivorPosition).sqrMagnitude < r2) return true;
            foreach (var a in Ally.All)
                if (!a.IsDead && !a.IsDowned && (a.Position - SurvivorPosition).sqrMagnitude < r2) return true;
            return false;
        }

        void Rescue()
        {
            var def = survivors[_held];
            string bp = _held < blueprints.Length ? blueprints[_held] : null;
            End();
            var roster = AllyRoster.Instance;
            var ally = roster != null ? roster.Recruit(def, SurvivorPosition) : null;
            if (ally != null) ally.Say("Спасибо! Я с вами");
            else
            {
                // A full squad: the rescued person leaves what they carry and walks on alone.
                if (BaseStorage.Instance != null)
                {
                    BaseStorage.Instance.Bank.Add(ResourceType.Components, 5);
                    BaseStorage.Instance.Bank.Add(ResourceType.Medicine, 2);
                }
                Notifications.Post($"{def.displayName}: «В отряде нет места — возьмите припасы». +5 компонентов, +2 медикамента", NoticeKind.Good);
            }
            if (!string.IsNullOrEmpty(bp))
            {
                Workshop.Current.AddBlueprint(bp);
                var node = TechTree.Node(bp);
                Notifications.Post($"{def.displayName} отдал чертёж: {(node != null ? node.Name : bp)}", NoticeKind.Good);
            }
        }

        void Fail()
        {
            var def = survivors[_held];
            End();
            Notifications.Post($"Рация молчит. {def.displayName} не дождался помощи", NoticeKind.Danger);
        }

        void End()
        {
            IsActive = false;
            _held++;
            if (_figure != null) Destroy(_figure.gameObject);
            if (_marker != null) EventMarkers.Remove(_marker);
            _marker = null;
            _besiegers.Clear();
        }
    }
}
