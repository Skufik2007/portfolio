using System.Collections.Generic;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// The wall of the night arena: a soft band along its edge that turns solid a few cells out, so nothing beyond
    /// can be seen, with drifting puffs (fog) or wind-driven flakes (blizzard) inside the band. Fades in at nightfall
    /// and out at dawn. Textures are generated at start; the material is the project's unlit sprite material.
    /// </summary>
    public sealed class ArenaEdgeView : MonoBehaviour
    {
        const float Inner = 3f;     // soft start inside the arena
        const float Fade = 6f;      // fully opaque this far outside
        const float Beyond = 70f;   // solid cover past the fade
        const float FadeSeconds = 2f;

        [SerializeField] Material unlit;
        [SerializeField, Min(0)] int motes = 220;

        // Unlit, so it ignores the night lighting: kept close to the dark blue of the lit snow at night, a shade
        // darker for fog and a shade paler for blizzard, so the wall reads as night murk rather than a glow.
        static readonly Color FogColor = new Color(0.10f, 0.12f, 0.17f);
        static readonly Color SnowColor = new Color(0.20f, 0.23f, 0.30f);

        readonly SpriteRenderer[] _bands = new SpriteRenderer[4];
        readonly SpriteRenderer[] _solid = new SpriteRenderer[4];
        readonly List<(SpriteRenderer sr, Vector2 velocity)> _motes = new List<(SpriteRenderer, Vector2)>();
        Sprite _gradient, _square, _dot;
        DefenseZone _zone;
        float _alpha;
        bool _blizzard;
        RectInt _arena;
        System.Random _rng = new System.Random(5);

        void Awake()
        {
            _gradient = MakeGradient();
            _square = Sprite.Create(Texture2D.whiteTexture, new Rect(0, 0, 4, 4), new Vector2(0.5f, 0.5f), 4f);
            _dot = MakeDot();
            for (int i = 0; i < 4; i++)
            {
                _bands[i] = Renderer($"Band{i}", _gradient, SortingOrders.ArenaEdge);
                _solid[i] = Renderer($"Solid{i}", _square, SortingOrders.ArenaEdge);
            }
            for (int i = 0; i < motes; i++) _motes.Add((Renderer($"Mote{i}", _dot, SortingOrders.ArenaEdge + 1), Vector2.zero));
            SetAlpha(0f);
        }

        void Start()
        {
            _zone = DefenseZone.Current;
            if (_zone != null) _zone.Changed += OnZoneChanged;
        }

        void OnDestroy() { if (_zone != null) _zone.Changed -= OnZoneChanged; }

        SpriteRenderer Renderer(string name, Sprite sprite, int order)
        {
            var go = new GameObject(name);
            go.transform.SetParent(transform, false);
            var sr = go.AddComponent<SpriteRenderer>();
            sr.sprite = sprite;
            sr.sortingOrder = order;
            if (unlit != null) sr.sharedMaterial = unlit;
            sr.enabled = false;
            return sr;
        }

        void OnZoneChanged()
        {
            if (!_zone.Active) return;
            _arena = _zone.Arena;
            _blizzard = _zone.EdgeKind == NightEdgeKind.Blizzard;
            Layout();
        }

        void Layout()
        {
            var a = _arena;
            float len = Mathf.Max(a.width, a.height) + 2f * (Fade + Beyond);
            float thick = Inner + Fade;
            Vector2 c = a.center;
            // North, east, south, west: the gradient sprite's alpha rises along its local +Y, which points outward.
            Place(_bands[0], new Vector2(c.x, a.yMax - Inner + thick * 0.5f), 0f, len, thick);
            Place(_bands[1], new Vector2(a.xMax - Inner + thick * 0.5f, c.y), -90f, len, thick);
            Place(_bands[2], new Vector2(c.x, a.yMin + Inner - thick * 0.5f), 180f, len, thick);
            Place(_bands[3], new Vector2(a.xMin + Inner - thick * 0.5f, c.y), 90f, len, thick);
            Place(_solid[0], new Vector2(c.x, a.yMax + Fade + Beyond * 0.5f), 0f, len, Beyond);
            Place(_solid[1], new Vector2(a.xMax + Fade + Beyond * 0.5f, c.y), -90f, len, Beyond);
            Place(_solid[2], new Vector2(c.x, a.yMin - Fade - Beyond * 0.5f), 180f, len, Beyond);
            Place(_solid[3], new Vector2(a.xMin - Fade - Beyond * 0.5f, c.y), 90f, len, Beyond);

            for (int i = 0; i < _motes.Count; i++) _motes[i] = (_motes[i].sr, Respawn(_motes[i].sr));
        }

        static void Place(SpriteRenderer sr, Vector2 center, float angle, float length, float thickness)
        {
            sr.transform.SetPositionAndRotation(center, Quaternion.Euler(0f, 0f, angle));
            sr.transform.localScale = new Vector3(length, thickness, 1f);
        }

        /// <summary>Puts a mote somewhere in the edge band and returns its velocity.</summary>
        Vector2 Respawn(SpriteRenderer sr)
        {
            var a = _arena;
            int side = _rng.Next(4);
            float along = (float)_rng.NextDouble();
            float depth = -Inner + (float)_rng.NextDouble() * (Inner + Fade);
            Vector2 p = side switch
            {
                0 => new Vector2(a.xMin + along * a.width, a.yMax + depth),
                1 => new Vector2(a.xMax + depth, a.yMin + along * a.height),
                2 => new Vector2(a.xMin + along * a.width, a.yMin - depth),
                _ => new Vector2(a.xMin - depth, a.yMin + along * a.height),
            };
            sr.transform.position = p;
            float size = _blizzard ? 0.12f + (float)_rng.NextDouble() * 0.12f : 2.5f + (float)_rng.NextDouble() * 2.5f;
            sr.transform.localScale = Vector3.one * size;
            return _blizzard
                ? new Vector2(-6f, -3.5f) * (0.7f + (float)_rng.NextDouble() * 0.6f)
                : new Vector2((float)_rng.NextDouble() - 0.5f, (float)_rng.NextDouble() - 0.5f) * 0.5f;
        }

        bool InBand(Vector2 p)
        {
            var a = _arena;
            bool outer = p.x > a.xMin - Fade && p.x < a.xMax + Fade && p.y > a.yMin - Fade && p.y < a.yMax + Fade;
            bool inner = p.x > a.xMin + Inner && p.x < a.xMax - Inner && p.y > a.yMin + Inner && p.y < a.yMax - Inner;
            return outer && !inner;
        }

        void Update()
        {
            bool on = _zone != null && _zone.Active;
            float target = on ? 1f : 0f;
            if (Mathf.Approximately(_alpha, target) && !on) return;
            _alpha = Mathf.MoveTowards(_alpha, target, Time.deltaTime / FadeSeconds);
            SetAlpha(_alpha);

            for (int i = 0; i < _motes.Count; i++)
            {
                var (sr, v) = _motes[i];
                Vector2 p = (Vector2)sr.transform.position + v * Time.deltaTime;
                if (!InBand(p)) { _motes[i] = (sr, Respawn(sr)); continue; }
                sr.transform.position = p;
            }
        }

        void SetAlpha(float alpha)
        {
            var baseColor = _blizzard ? SnowColor : FogColor;
            bool visible = alpha > 0.001f;
            foreach (var sr in _bands) { sr.enabled = visible; sr.color = new Color(baseColor.r, baseColor.g, baseColor.b, alpha); }
            foreach (var sr in _solid) { sr.enabled = visible; sr.color = new Color(baseColor.r, baseColor.g, baseColor.b, alpha); }
            var mote = _blizzard ? new Color(0.62f, 0.67f, 0.76f, 0.6f * alpha) : new Color(baseColor.r + 0.06f, baseColor.g + 0.06f, baseColor.b + 0.07f, 0.35f * alpha);
            foreach (var (sr, _) in _motes) { sr.enabled = visible; sr.color = mote; }
        }

        /// <summary>1×1 unit, transparent at the bottom, opaque at the top (eased), so a band reads as fog thickening outward.</summary>
        static Sprite MakeGradient()
        {
            var tex = new Texture2D(64, 64, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear };
            for (int y = 0; y < 64; y++)
            {
                float t = y / 63f;
                var c = new Color(1f, 1f, 1f, t * t * (3f - 2f * t));
                for (int x = 0; x < 64; x++) tex.SetPixel(x, y, c);
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, 64, 64), new Vector2(0.5f, 0.5f), 64f); // 1 × 1 unit before scaling
        }

        static Sprite MakeDot()
        {
            const int n = 16;
            var tex = new Texture2D(n, n, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear };
            for (int y = 0; y < n; y++)
            for (int x = 0; x < n; x++)
            {
                float d = Vector2.Distance(new Vector2(x + 0.5f, y + 0.5f), new Vector2(n * 0.5f, n * 0.5f)) / (n * 0.5f);
                tex.SetPixel(x, y, new Color(1f, 1f, 1f, Mathf.Clamp01(1f - d) * Mathf.Clamp01(1f - d)));
            }
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, n, n), new Vector2(0.5f, 0.5f), n);
        }
    }
}
