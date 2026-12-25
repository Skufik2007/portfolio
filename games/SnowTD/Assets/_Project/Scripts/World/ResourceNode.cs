using System;
using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Economy;
using UnityEngine;

namespace SnowTD.World
{
    public enum ResourceNodeKind { Tree, Scrap, Fuel, Container }

    /// <summary>
    /// Something on the map to gather from (spec pivot: resources between hordes): chop a tree for wood, strip a wreck
    /// or junk pile for scrap and components, drain a barrel for fuel, search a crate or cabinet for food, medicine and
    /// rounds. Work is noisy — zombies hear it. A felled tree falls away from the woodcutter, leaves a stump and frees
    /// its cell for paths; an emptied container stays as a dimmed, searched prop. Each blow of a worker's tool shows
    /// on the node (<see cref="Struck"/>): a tree sways and sheds snow and chips, a wreck shudders and sparks.
    /// </summary>
    public sealed class ResourceNode : MonoBehaviour, IWorkTarget, IWorkSound
    {
        static readonly Color WoodChip = new Color(0.79f, 0.6f, 0.38f, 1f);
        static readonly Color Paper = new Color(0.92f, 0.9f, 0.82f, 1f);
        static readonly Color FuelDrop = new Color(0.17f, 0.15f, 0.12f, 0.9f);
        static readonly Color Snow = new Color(0.95f, 0.97f, 1f, 0.7f);

        [Serializable]
        public struct Yield
        {
            public ResourceType type;
            [Min(0)] public int amount;
        }

        [SerializeField] ResourceNodeKind kind;
        [SerializeField] Yield[] yields = Array.Empty<Yield>();
        [Tooltip("Seconds of work per unit gathered.")]
        [SerializeField, Min(0.05f)] float secondsPerUnit = 1f;
        [Tooltip("Gathering is heard this far (tiles), every few seconds.")]
        [SerializeField, Min(0f)] float noiseRadius = 10f;
        [SerializeField] SpriteRenderer sprite;
        [Tooltip("Shown when depleted (stump); none = dim the sprite.")]
        [SerializeField] Sprite depletedSprite;
        [Tooltip("Collider removed when depleted (a felled tree no longer blocks).")]
        [SerializeField] Collider2D blocker;

        static readonly List<ResourceNode> Nodes = new List<ResourceNode>();
        public static IReadOnlyList<ResourceNode> All => Nodes;

        // Nodes never move, so «nearest» looks only at buckets around the point instead of every node on a 160×160 map.
        const float BucketSize = 4f;
        static readonly Dictionary<Vector2Int, List<ResourceNode>> Buckets = new Dictionary<Vector2Int, List<ResourceNode>>();

        int[] _left;
        float _work, _noiseTimer;
        Vector2 _position;
        Vector2Int _bucket;
        Vector2? _lastWorker;

        public ResourceNodeKind Kind => kind;
        public Vector2 Position => transform.position;
        public bool IsDepleted { get; private set; }

        public string Verb => kind switch
        {
            ResourceNodeKind.Tree => "Рубить",
            ResourceNodeKind.Scrap => "Разбирать",
            ResourceNodeKind.Fuel => "Сливать топливо",
            _ => "Обыскать",
        };

        /// <summary>What the worker holds for this kind of node (crates are searched by hand).</summary>
        public PawnTool Tool => kind switch
        {
            ResourceNodeKind.Tree => PawnTool.Axe,
            ResourceNodeKind.Scrap => PawnTool.Crowbar,
            ResourceNodeKind.Fuel => PawnTool.Wrench,
            _ => PawnTool.Hands,
        };

        public SnowTD.Audio.SoundId WorkSound => kind switch
        {
            ResourceNodeKind.Tree => SnowTD.Audio.SoundId.Chop,
            ResourceNodeKind.Scrap or ResourceNodeKind.Fuel => SnowTD.Audio.SoundId.Scavenge,
            _ => SnowTD.Audio.SoundId.None,
        };

        public string Label => kind switch
        {
            ResourceNodeKind.Tree => "дерево",
            ResourceNodeKind.Scrap => "лом",
            ResourceNodeKind.Fuel => "бочку",
            _ => "тайник",
        };

        /// <summary>The resource the next unit will be (first non-empty yield), or null when depleted.</summary>
        public ResourceType? Next
        {
            get
            {
                Init();
                for (int i = 0; i < _left.Length; i++) if (_left[i] > 0) return yields[i].type;
                return null;
            }
        }

        public int Remaining
        {
            get
            {
                Init();
                int n = 0;
                foreach (int v in _left) n += v;
                return n;
            }
        }

        /// <summary>Somebody has taken from it.</summary>
        public bool IsTouched
        {
            get
            {
                Init();
                for (int i = 0; i < _left.Length; i++) if (_left[i] != yields[i].amount) return true;
                return false;
            }
        }

        public int[] CaptureLeft()
        {
            Init();
            return (int[])_left.Clone();
        }

        /// <summary>Sets what is left (saved run); an empty one is already a stump, without the fall.</summary>
        public void RestoreLeft(int[] left)
        {
            Init();
            for (int i = 0; i < _left.Length && i < left.Length; i++) _left[i] = Mathf.Clamp(left[i], 0, yields[i].amount);
            if (Next != null || IsDepleted) return;
            IsDepleted = true;
            Unregister();
            ShowDepleted();
        }

        void Init()
        {
            if (_left != null) return;
            _left = new int[yields.Length];
            for (int i = 0; i < yields.Length; i++) _left[i] = yields[i].amount;
        }

        void OnEnable()
        {
            Init();
            _position = transform.position;
            if (!IsDepleted) Register();
        }

        void OnDisable() => Unregister();

        static Vector2Int BucketOf(Vector2 p) => Vector2Int.FloorToInt(p / BucketSize);

        void Register()
        {
            Nodes.Add(this);
            _bucket = BucketOf(_position);
            if (!Buckets.TryGetValue(_bucket, out var list)) Buckets[_bucket] = list = new List<ResourceNode>();
            list.Add(this);
        }

        void Unregister()
        {
            if (!Nodes.Remove(this)) return;
            if (Buckets.TryGetValue(_bucket, out var list)) list.Remove(this);
        }

        /// <summary>Sets the art and blocker (editor setup, map generator).</summary>
        public void SetVisuals(SpriteRenderer art, Sprite depleted, Collider2D blocks)
        {
            sprite = art;
            depletedSprite = depleted;
            blocker = blocks;
        }

        /// <summary>Sets what this node holds (editor setup, map generator).</summary>
        public void Configure(ResourceNodeKind nodeKind, float seconds, params Yield[] what)
        {
            kind = nodeKind;
            secondsPerUnit = seconds;
            yields = what;
            _left = null;
            Init();
        }

        /// <summary>
        /// Adds seconds of work (multiplied by skill) and puts finished units into <paramref name="carry"/>.
        /// Returns the units gathered this call; stops when the carrier is full.
        /// </summary>
        public int Work(float seconds, Carry carry)
        {
            if (IsDepleted || carry == null) return 0;
            var next = Next;
            if (next == null || carry.Room(next.Value) <= 0) return 0;

            _noiseTimer -= seconds;
            if (_noiseTimer <= 0f) { _noiseTimer = 3f; NoiseEvents.Emit(transform.position, noiseRadius); }

            _work += seconds;
            int got = 0;
            while (_work >= secondsPerUnit)
            {
                next = Next;
                if (next == null) break;
                if (carry.Add(next.Value, 1) == 0) { _work = secondsPerUnit; break; }
                _work -= secondsPerUnit;
                Take(next.Value);
                got++;
            }
            if (Next == null) Deplete();
            return got;
        }

        /// <summary>A worker's blow landed (from the tool animation).</summary>
        public void Struck(Vector2 from)
        {
            _lastWorker = from;
            if (IsDepleted || sprite == null) return;
            Vector2 pos = transform.position;
            Vector2 dir = pos - from;
            dir = dir.sqrMagnitude > 1e-6f ? dir.normalized : Vector2.right;
            Vector2 face = pos - dir * 0.3f;
            var art = sprite.transform;
            switch (kind)
            {
                case ResourceNodeKind.Tree:
                    // Sways away from the axe, chips fly back at the woodcutter, snow drops off the branches.
                    HitShake.Sway(art, (dir.x >= 0f ? -1f : 1f) * 28f);
                    BloodFx.Debris(face + Vector2.up * 0.15f, dir, 30f, WoodChip);
                    float height = sprite.bounds.size.y;
                    for (int i = 0; i < 3; i++)
                        FxPool.Spawn(pos + new Vector2(UnityEngine.Random.Range(-0.5f, 0.5f), UnityEngine.Random.Range(0.35f, 0.85f) * height), Snow, 0.06f, 0.3f, 0.7f);
                    break;
                case ResourceNodeKind.Scrap:
                    HitShake.Jolt(art, 0.025f);
                    BloodFx.Ricochet(face, dir, 0.6f);
                    BloodFx.Ricochet(face, dir, 0.4f);
                    BloodFx.Debris(face, dir, 20f, ImpactFx.Metal);
                    break;
                case ResourceNodeKind.Fuel:
                    HitShake.Sway(art, (dir.x >= 0f ? -1f : 1f) * 10f);
                    BloodFx.Drip(face, 0.6f, FuelDrop, false);
                    break;
                default:
                    // Rummaging: odds and ends tossed out toward the searcher.
                    HitShake.Jolt(art, 0.012f);
                    BloodFx.Debris(face, dir, 18f, Paper);
                    break;
            }
        }

        void Take(ResourceType type)
        {
            for (int i = 0; i < _left.Length; i++)
                if (yields[i].type == type && _left[i] > 0) { _left[i]--; return; }
        }

        void Deplete()
        {
            if (IsDepleted) return;
            IsDepleted = true;
            Unregister();
            if (sprite != null)
            {
                HitShake.Release(sprite.transform);
                if (kind == ResourceNodeKind.Tree && depletedSprite != null)
                {
                    // The crown falls away from whoever felled it (either way when nobody was swinging at it).
                    float side = _lastWorker.HasValue ? Mathf.Sign(transform.position.x - _lastWorker.Value.x) : (UnityEngine.Random.value < 0.5f ? -1f : 1f);
                    FallingTree.Spawn(sprite, side == 0f ? 1f : side);
                }
            }
            ShowDepleted();
            FxPool.Spawn(transform.position, new Color(0.85f, 0.88f, 0.9f, 0.8f), 0.3f, 1.2f, 0.4f);
        }

        void ShowDepleted()
        {
            if (sprite != null)
            {
                if (depletedSprite != null)
                {
                    sprite.sprite = depletedSprite;
                    sprite.sortingOrder = Mathf.Min(sprite.sortingOrder, SortingOrders.Walls); // a stump sits on the ground, under people
                }
                else sprite.color = new Color(0.62f, 0.62f, 0.62f, 1f);
            }
            if (blocker != null)
            {
                blocker.enabled = false;
                var caster = blocker.GetComponent<UnityEngine.Rendering.Universal.ShadowCaster2D>();
                if (caster != null) Destroy(caster); // a stump throws no tree shadow; gone for good, so shadow culling cannot switch it back on
                if (FlowFieldService.Instance != null) FlowFieldService.Instance.RescanCell(transform.position);
            }
        }

        /// <summary>Nearest node with something left within <paramref name="radius"/> of a point (optionally of one kind).</summary>
        public static ResourceNode Nearest(Vector2 from, float radius, ResourceNodeKind? only = null)
        {
            ResourceNode best = null;
            float bestD = radius * radius;
            Vector2Int min = BucketOf(from - new Vector2(radius, radius)), max = BucketOf(from + new Vector2(radius, radius));
            for (int bx = min.x; bx <= max.x; bx++)
            for (int by = min.y; by <= max.y; by++)
            {
                if (!Buckets.TryGetValue(new Vector2Int(bx, by), out var list)) continue;
                foreach (var n in list)
                {
                    if (n.IsDepleted || (only.HasValue && n.kind != only.Value)) continue;
                    float d = (n._position - from).sqrMagnitude;
                    if (d < bestD) { bestD = d; best = n; }
                }
            }
            return best;
        }
    }
}
