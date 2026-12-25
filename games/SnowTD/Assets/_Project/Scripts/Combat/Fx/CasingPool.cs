using SnowTD.Core;
using UnityEngine;

namespace SnowTD.Combat
{
    /// <summary>
    /// Pooled spent casings and dropped magazines: they fly out of the weapon, bounce on the snow, lie a few seconds
    /// and fade. One per scene (on CombatSystems); the oldest piece is reused when the pool is full.
    /// </summary>
    public sealed class CasingPool : MonoBehaviour
    {
        const float CasingLying = 4f, MagazineLying = 8f, FadeSeconds = 0.6f;

        [SerializeField] Sprite brassSprite, shellSprite, magazineSprite;
        [SerializeField, Min(8)] int capacity = 64;
        [Tooltip("World size of the longest side per sprite (brass, shell, magazine).")]
        [SerializeField] Vector3 sizes = new Vector3(0.12f, 0.16f, 0.2f);

        struct Piece
        {
            public CasingBody Body;
            public SpriteRenderer Renderer;
            public float Life;
            public bool Active, Magazine;
        }

        Piece[] _pieces;
        int _next;

        public static CasingPool Instance { get; private set; }
        public int ActiveCount { get; private set; }
        public int MagazinesOnGround { get; private set; }

        void Awake()
        {
            Instance = this;
            _pieces = new Piece[capacity];
            for (int i = 0; i < _pieces.Length; i++)
            {
                var go = new GameObject("Casing");
                go.transform.SetParent(transform, false);
                _pieces[i].Renderer = go.AddComponent<SpriteRenderer>();
                go.SetActive(false);
            }
        }

        void OnDestroy() { if (Instance == this) Instance = null; }

        /// <summary>
        /// Throws a casing from <paramref name="port"/> (world) whose owner stands at <paramref name="groundY"/>;
        /// <paramref name="side"/> is the world direction the port faces.
        /// </summary>
        public static void Eject(Vector2 port, float groundY, Vector2 side, CasingKind kind)
        {
            var self = Instance;
            if (self == null || kind == CasingKind.None) return;
            // Lands somewhere around the feet: a little in front of or behind the shooter.
            float landY = groundY + Random.Range(-0.12f, 0.08f);
            var body = new CasingBody
            {
                Ground = new Vector2(port.x, landY),
                Height = Mathf.Max(0.05f, port.y - landY),
                Velocity = new Vector2(side.x, side.y * 0.3f) * Random.Range(0.45f, 0.7f) + new Vector2(0f, Random.Range(-0.06f, 0.06f)),
                VerticalSpeed = Random.Range(0.45f, 0.7f) + Mathf.Max(0f, side.y) * 0.3f,
                Angle = Random.Range(0f, 360f),
                Spin = (Random.value < 0.5f ? -1f : 1f) * Random.Range(600f, 1200f),
            };
            self.Spawn(body, kind == CasingKind.Shell ? self.shellSprite : self.brassSprite,
                kind == CasingKind.Shell ? self.sizes.y : self.sizes.x, CasingLying, false);
        }

        /// <summary>A magazine slipping out of the weapon at <paramref name="from"/> (world).</summary>
        public static void DropMagazine(Vector2 from, float groundY)
        {
            var self = Instance;
            if (self == null) return;
            float landY = groundY - 0.05f;
            var body = new CasingBody
            {
                Ground = new Vector2(from.x, landY),
                Height = Mathf.Max(0.05f, from.y - landY),
                Velocity = new Vector2(Random.Range(-0.08f, 0.08f), 0f),
                VerticalSpeed = 0.05f,
                Angle = Random.Range(-25f, 25f),
                Spin = Random.Range(-120f, 120f),
            };
            self.Spawn(body, self.magazineSprite, self.sizes.z, MagazineLying, true);
        }

        void Spawn(CasingBody body, Sprite sprite, float size, float lying, bool magazine)
        {
            if (sprite == null) return;
            ref var p = ref _pieces[_next];
            _next = (_next + 1) % _pieces.Length;
            p.Body = body;
            p.Magazine = magazine;
            p.Life = lying;
            p.Active = true;
            var r = p.Renderer;
            r.sprite = sprite;
            float longest = Mathf.Max(sprite.bounds.size.x, sprite.bounds.size.y);
            r.transform.localScale = Vector3.one * (size / Mathf.Max(0.001f, longest));
            r.color = Color.white;
            r.gameObject.SetActive(true);
            Place(ref p);
        }

        void Update()
        {
            float dt = Time.deltaTime;
            int active = 0, magazines = 0;
            for (int i = 0; i < _pieces.Length; i++)
            {
                ref var p = ref _pieces[i];
                if (!p.Active) continue;
                CasingMath.Step(ref p.Body, dt);
                if (p.Body.Resting)
                {
                    p.Life -= dt;
                    if (p.Life <= 0f) { p.Active = false; p.Renderer.gameObject.SetActive(false); continue; }
                    if (p.Life < FadeSeconds) p.Renderer.color = new Color(1f, 1f, 1f, p.Life / FadeSeconds);
                }
                Place(ref p);
                active++;
                if (p.Magazine) magazines++;
            }
            ActiveCount = active;
            MagazinesOnGround = magazines;
        }

        static void Place(ref Piece p)
        {
            var b = p.Body;
            var t = p.Renderer.transform;
            t.position = new Vector3(b.Ground.x, b.Ground.y + b.Height, 0f);
            t.rotation = Quaternion.Euler(0f, 0f, b.Angle);
            // In the air it sorts like a pawn standing where it will land; on the snow it lies under everyone.
            p.Renderer.sortingOrder = b.Height > 0f ? 300 - Mathf.RoundToInt(b.Ground.y * 4f) + 1 : SortingOrders.GroundDecal + 2;
        }
    }
}
