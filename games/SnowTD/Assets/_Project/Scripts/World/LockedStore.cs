using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// «Запертый склад»: a house with a steel door zombies cannot break. The hero pries it open with the crowbar
    /// (hold F, long and loud — the noise draws every zombie around); the guards inside come for him the moment it
    /// gives. The loot (a gun case, a blueprint stash, an army crate) lies inside. A mark shows once the hero is near.
    /// </summary>
    public sealed class LockedStore : MonoBehaviour, IWorkTarget
    {
        static readonly List<LockedStore> AllList = new List<LockedStore>();

        [SerializeField, Min(1f)] float seconds = 40f;
        [SerializeField, Min(0f)] float noiseRadius = 25f;
        [SerializeField, Min(0f)] float noticeRadius = 12f;
        [SerializeField] ZombieDefinition guard;
        [SerializeField] Vector2[] guardSpots = System.Array.Empty<Vector2>();
        [SerializeField] Collider2D blocker;
        [SerializeField] SpriteRenderer art;

        float _work, _noiseTimer, _look;
        EventMarkers.Marker _marker;

        public static IReadOnlyList<LockedStore> All => AllList;
        public bool IsOpen { get; private set; }
        public Vector2 Position => transform.position;
        public float Progress01 => Mathf.Clamp01(_work / seconds);
        /// <summary>Seconds of prying put in so far.</summary>
        public float WorkDone => _work;
        public IReadOnlyList<Vector2> GuardSpots => guardSpots;

        void OnEnable() => AllList.Add(this);

        void OnDisable()
        {
            AllList.Remove(this);
            if (_marker != null) EventMarkers.Remove(_marker);
            _marker = null;
        }

        /// <summary>Nearest locked door within <paramref name="radius"/>.</summary>
        public static LockedStore Nearest(Vector2 from, float radius)
        {
            LockedStore best = null;
            float bestD = radius * radius;
            foreach (var s in AllList)
            {
                if (s.IsOpen) continue;
                float d = (s.Position - from).sqrMagnitude;
                if (d < bestD) { bestD = d; best = s; }
            }
            return best;
        }

        void Update()
        {
            if (IsOpen || _marker != null || (_look -= Time.deltaTime) > 0f) return;
            _look = 0.5f;
            var hero = FindFirstObjectByType<PlayerController>();
            if (hero == null || ((Vector2)hero.transform.position - Position).sqrMagnitude > noticeRadius * noticeRadius) return;
            _marker = EventMarkers.Add(Position, "Запертый склад", urgent: false);
            Notifications.Post("Запертый склад: стальная дверь. Вскрыть монтировкой — долго и шумно (F)");
        }

        /// <summary>Seconds of prying; opens the door for <paramref name="opener"/> when done (returns true).</summary>
        public bool Work(float dt, GameObject opener)
        {
            if (IsOpen) return false;
            _work += dt;
            _noiseTimer -= dt;
            if (_noiseTimer <= 0f) { _noiseTimer = 3f; NoiseEvents.Emit(Position, noiseRadius); }
            if (_work < seconds) return false;
            Open(opener);
            return true;
        }

        void Open(GameObject opener)
        {
            ShowOpen();
            if (_marker != null) EventMarkers.Remove(_marker);
            _marker = null;
            var target = opener != null ? opener.GetComponent<Health>() : null;
            if (guard != null && ZombieManager.Instance != null)
                foreach (var spot in guardSpots)
                {
                    var z = ZombieManager.Instance.Spawn(guard, spot);
                    z.State = ZombieState.Chase;
                    z.Target = target;
                    z.TargetPoint = Position;
                    z.MemoryTimer = 10f;
                }
            Notifications.Post(guardSpots.Length > 0 ? "Дверь склада поддалась — внутри охрана!" : "Дверь склада поддалась", NoticeKind.Danger);
        }

        void ShowOpen()
        {
            IsOpen = true;
            if (blocker != null) blocker.enabled = false;
            if (art != null) art.enabled = false;
            if (FlowFieldService.Instance != null) FlowFieldService.Instance.RescanCell(Position);
        }

        /// <summary>A saved door: half pried, or open with its guards already dealt with.</summary>
        public void Restore(bool open, float work)
        {
            _work = work;
            if (open) ShowOpen();
        }

        public void Struck(Vector2 from)
        {
            if (art != null) HitShake.Jolt(art.transform, 0.02f);
            SnowTD.Combat.BloodFx.Ricochet(Position, Position - from, 0.5f);
        }
    }
}
