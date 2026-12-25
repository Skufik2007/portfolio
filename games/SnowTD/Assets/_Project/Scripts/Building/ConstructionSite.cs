using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Defense;
using SnowTD.Economy;
using UnityEngine;

namespace SnowTD.Building
{
    /// <summary>
    /// A paid-for blueprint waiting for the hero's hands. Shows a translucent ghost and a progress bar; when the work
    /// is done it becomes the real thing (a wall tile or a prefab). Cancelling returns the full cost.
    /// </summary>
    public sealed class ConstructionSite : MonoBehaviour, IWorkTarget
    {
        static readonly List<ConstructionSite> AllSites = new List<ConstructionSite>();

        [SerializeField] SpriteRenderer ghost;
        [SerializeField] Transform progressFill;

        readonly List<Vector2Int> _cells = new List<Vector2Int>();
        float _work;

        public static IReadOnlyList<ConstructionSite> All => AllSites;
        /// <summary>A blueprint has just become the real thing.</summary>
        public static event System.Action<BuildableDefinition> Completed;
        public BuildableDefinition Definition { get; private set; }
        public Vector2Int Origin { get; private set; }
        public int Rotation { get; private set; }
        public float Progress01 => Definition != null ? Mathf.Clamp01(_work / Definition.buildSeconds) : 0f;
        /// <summary>Seconds of work put in so far.</summary>
        public float WorkDone => _work;
        public IReadOnlyList<Vector2Int> Cells => _cells;

        public void Begin(BuildableDefinition def, Vector2Int origin, int rotation)
        {
            Definition = def;
            Origin = origin;
            Rotation = rotation;
            BuildMath.Cells(origin, def.footprint, rotation, _cells);
            transform.position = BuildMath.Center(origin, def.footprint, rotation);
            if (ghost != null)
            {
                ghost.sprite = def.icon;
                ghost.color = new Color(0.55f, 0.8f, 1f, 0.5f);
                ghost.transform.localRotation = Quaternion.Euler(0f, 0f, rotation * 90f);
                var size = BuildMath.RotatedSize(def.footprint, rotation);
                float native = def.icon != null ? Mathf.Max(def.icon.bounds.size.x, def.icon.bounds.size.y) : 1f;
                ghost.transform.localScale = Vector3.one * (Mathf.Max(size.x, size.y) / Mathf.Max(0.01f, native));
            }
            UpdateBar();
        }

        void OnEnable() => AllSites.Add(this);
        void OnDisable() => AllSites.Remove(this);

        public bool Covers(Vector2Int cell) => _cells.Contains(cell);

        /// <summary>A hammer blow: dust and chips off the frame, the ghost shudders.</summary>
        public void Struck(Vector2 from)
        {
            Vector2 pos = transform.position;
            Vector2 dir = pos - from;
            dir = dir.sqrMagnitude > 1e-6f ? dir.normalized : Vector2.up;
            Vector2 face = pos - dir * 0.4f;
            FxPool.Spawn(face, new Color(0.78f, 0.74f, 0.68f, 0.55f), 0.08f, 0.45f, 0.45f);
            BloodFx.Debris(face, dir, 12f, ImpactFx.Wood);
            if (ghost != null) SnowTD.World.HitShake.Jolt(ghost.transform, 0.02f);
        }

        /// <summary>Adds seconds of work; returns true when the building is finished.</summary>
        public bool AddWork(float seconds)
        {
            _work += seconds;
            UpdateBar();
            if (_work < Definition.buildSeconds) return false;
            Complete();
            return true;
        }

        public void Cancel()
        {
            if (BaseStorage.Instance != null) BaseStorage.Instance.Bank.Add(Definition.cost);
            Destroy(gameObject);
        }

        void Complete()
        {
            if (ghost != null) SnowTD.World.HitShake.Release(ghost.transform);
            if (Definition.IsWall)
            {
                if (WallHealthMap.Main != null) WallHealthMap.Main.PlaceWall(Origin, Definition.wallTile);
            }
            else if (Definition.prefab != null)
            {
                Spawn(Definition, Origin, Rotation);
            }
            Notifications.Post($"Построено: {Definition.displayName}", NoticeKind.Good);
            Completed?.Invoke(Definition);
            FxPool.Spawn(transform.position, new Color(0.85f, 0.9f, 0.95f, 0.8f), 0.4f, 1.6f, 0.5f);
            Destroy(gameObject);
        }

        /// <summary>Puts up the finished building itself (not for walls, they are tiles).</summary>
        public static GameObject Spawn(BuildableDefinition def, Vector2Int origin, int rotation)
        {
            var go = Instantiate(def.prefab, BuildMath.Center(origin, def.footprint, rotation), Quaternion.Euler(0f, 0f, def.rotatable ? rotation * 90f : 0f));
            if (go.TryGetComponent(out Structure s)) s.Init(def, origin, rotation);
            if (go.TryGetComponent(out Turret t)) t.SetBuildable(def);
            return go;
        }

        void UpdateBar()
        {
            if (progressFill != null) progressFill.localScale = new Vector3(Progress01, 1f, 1f);
        }
    }
}
