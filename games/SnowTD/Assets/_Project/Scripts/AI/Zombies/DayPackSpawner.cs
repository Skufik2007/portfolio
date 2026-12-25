using System;
using System.Collections.Generic;
using UnityEngine;

namespace SnowTD.AI
{
    /// <summary>
    /// Daytime skirmishes on a journey location: every so often a pack of 1–10 zombies turns up out of sight of the
    /// hero (and never inside the base's build zone), up to a cap of roamers. Rests through dusk and night, when the
    /// horde comes instead.
    /// </summary>
    public sealed class DayPackSpawner : MonoBehaviour
    {
        [Serializable]
        public struct Kind
        {
            public ZombieDefinition type;
            [Min(0f)] public float weight;
        }

        [SerializeField] Kind[] kinds = Array.Empty<Kind>();
        [SerializeField] Transform player;
        [SerializeField, Min(1)] int cap = 25;
        [SerializeField, Min(1f)] float minDelay = 40f;
        [SerializeField, Min(1f)] float maxDelay = 80f;
        [SerializeField, Min(1f)] float minDistance = 22f;
        [SerializeField, Min(1f)] float maxDistance = 40f;
        [SerializeField] int seed = 23;

        readonly List<Zombie> _owned = new List<Zombie>();
        System.Random _rng;
        float _timer;

        public bool Paused { get; set; }
        public float MinDistance => minDistance;
        public float MaxDistance => maxDistance;

        void Awake()
        {
            _rng = new System.Random(seed);
            _timer = DayPackPlanner.NextDelay(_rng, minDelay * 0.5f, maxDelay * 0.5f); // the first pack comes sooner
        }

        void Update()
        {
            if (Paused || Time.deltaTime <= 0f) return;
            _timer -= Time.deltaTime;
            if (_timer > 0f) return;
            _timer = DayPackPlanner.NextDelay(_rng, minDelay, maxDelay);
            SpawnNow();
        }

        /// <summary>Sends one pack now (the timer, the debug menu and tests); returns how many zombies came.</summary>
        public int SpawnNow()
        {
            var manager = ZombieManager.Instance;
            var service = FlowFieldService.Instance;
            if (manager == null || service == null || player == null) return 0;
            _owned.RemoveAll(z => z == null || !z.IsAlive || !z.gameObject.activeInHierarchy);
            int size = Mathf.Min(DayPackPlanner.GroupSize(_rng), cap - _owned.Count);
            if (size <= 0 || !TryPickCenter(service, out Vector2 center)) return 0;

            int spawned = 0;
            for (int i = 0; i < size; i++)
            {
                var type = PickType();
                if (type == null) break;
                Vector2 p = center;
                for (int attempt = 0; attempt < 8; attempt++)
                {
                    var c = center + new Vector2((float)_rng.NextDouble() * 4f - 2f, (float)_rng.NextDouble() * 4f - 2f);
                    if (Open(service, c)) { p = c; break; }
                }
                _owned.Add(manager.Spawn(type, p));
                spawned++;
            }
            return spawned;
        }

        bool TryPickCenter(FlowFieldService service, out Vector2 center)
        {
            Vector2 hero = player.position;
            var core = BaseCore.Current;
            for (int attempt = 0; attempt < 48; attempt++)
            {
                float angle = (float)_rng.NextDouble() * Mathf.PI * 2f;
                float dist = minDistance + (float)_rng.NextDouble() * (maxDistance - minDistance);
                center = hero + new Vector2(Mathf.Cos(angle), Mathf.Sin(angle)) * dist;
                if (!Open(service, center)) continue;
                if (core != null && core.BuildZone.Contains(Vector2Int.FloorToInt(center))) continue;
                return true;
            }
            center = default;
            return false;
        }

        static bool Open(FlowFieldService service, Vector2 p)
        {
            int idx = service.IndexOf(p);
            return idx >= 0 && !service.Grid.IsBlocked(idx) && !service.Grid.IsBreakable(idx);
        }

        ZombieDefinition PickType()
        {
            float total = 0f;
            foreach (var k in kinds) if (k.type != null) total += k.weight;
            if (total <= 0f) return null;
            float roll = (float)_rng.NextDouble() * total;
            foreach (var k in kinds)
            {
                if (k.type == null) continue;
                roll -= k.weight;
                if (roll <= 0f) return k.type;
            }
            return kinds[kinds.Length - 1].type;
        }
    }
}
