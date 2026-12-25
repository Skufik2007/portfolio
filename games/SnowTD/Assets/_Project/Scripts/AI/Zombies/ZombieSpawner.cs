using System;
using System.Collections.Generic;
using UnityEngine;

namespace SnowTD.AI
{
    /// <summary>
    /// Test-map population keeper: maintains a number of zombies of each type, spawning them on open cells near the
    /// map edge and away from the player. The night wave director (stage 4) will replace it for real play.
    /// </summary>
    public sealed class ZombieSpawner : MonoBehaviour
    {
        [Serializable]
        public struct Population
        {
            public ZombieDefinition type;
            [Min(0)] public int count;
        }

        [SerializeField] Population[] population = Array.Empty<Population>();
        [SerializeField] Transform player;
        [SerializeField, Min(0f)] float minDistanceFromPlayer = 16f;
        [SerializeField, Min(1)] int edgeBand = 6;
        [SerializeField, Min(0f)] float respawnDelay = 4f;
        [SerializeField] int seed = 7;

        readonly Dictionary<ZombieDefinition, List<Zombie>> _owned = new Dictionary<ZombieDefinition, List<Zombie>>();
        System.Random _rng;
        float _timer;

        public bool Paused { get; set; }

        void Start()
        {
            _rng = new System.Random(seed);
            foreach (var p in population) if (p.type != null) _owned[p.type] = new List<Zombie>();
            Refill(int.MaxValue);
        }

        void Update()
        {
            if (Paused) return;
            _timer -= Time.deltaTime;
            if (_timer > 0f) return;
            _timer = respawnDelay;
            Refill(2);
        }

        void Refill(int budget)
        {
            var manager = ZombieManager.Instance;
            var service = FlowFieldService.Instance;
            if (manager == null || service == null) return;

            foreach (var p in population)
            {
                if (p.type == null) continue;
                var list = _owned[p.type];
                list.RemoveAll(z => z == null || !z.IsAlive || z.Definition != p.type);
                while (list.Count < p.count && budget-- > 0)
                {
                    if (!TryPickCell(service, out Vector2 position)) return;
                    list.Add(manager.Spawn(p.type, position));
                }
            }
        }

        bool TryPickCell(FlowFieldService service, out Vector2 position)
        {
            var grid = service.Grid;
            for (int attempt = 0; attempt < 64; attempt++)
            {
                int x, y;
                if (_rng.Next(2) == 0) { x = _rng.Next(grid.Width); y = _rng.Next(2) == 0 ? _rng.Next(edgeBand) : grid.Height - 1 - _rng.Next(edgeBand); }
                else { y = _rng.Next(grid.Height); x = _rng.Next(2) == 0 ? _rng.Next(edgeBand) : grid.Width - 1 - _rng.Next(edgeBand); }
                int idx = grid.Index(x, y);
                if (grid.IsBlocked(idx) || grid.IsBreakable(idx)) continue;
                position = service.CenterOf(idx);
                if (player != null && Vector2.Distance(position, player.position) < minDistanceFromPlayer) continue;
                return true;
            }
            position = default;
            return false;
        }
    }
}
