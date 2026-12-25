using System.Collections.Generic;
using SnowTD.Core;
using UnityEngine;
using UnityEngine.Rendering.Universal;

namespace SnowTD.Combat
{
    /// <summary>
    /// Pooled short-lived visuals: impact puffs, explosion rings, muzzle flashes and light bursts.
    /// One per scene; everything else calls the static helpers.
    /// </summary>
    public sealed class FxPool : MonoBehaviour
    {
        [SerializeField] Sprite dotSprite;
        [SerializeField] Material unlitMaterial;
        [SerializeField, Min(8)] int puffCapacity = 128;
        [SerializeField, Min(2)] int lightCapacity = 16;
        [Tooltip("Soft dot of the glowing puffs.")]
        [SerializeField] Sprite softSprite;
        [Tooltip("Brighter than white, so the bloom picks it up.")]
        [SerializeField] Material glowMaterial;

        /// <summary>A soft dot looks smaller than a hard one of the same width.</summary>
        const float GlowScale = 1.5f;

        struct Puff
        {
            public SpriteRenderer Renderer;
            public Color Color;
            public float StartScale, EndScale, Life, Age;
            public bool Active;
        }

        struct Flash
        {
            public Light2D Light;
            public float Intensity, Life, Age;
            public bool Active;
        }

        Puff[] _puffs;
        Flash[] _flashes;
        int _nextPuff, _nextFlash;
        float _dotSize = 1f, _softSize = 1f;

        public static FxPool Instance { get; private set; }

        void Awake()
        {
            Instance = this;
            if (dotSprite != null) _dotSize = Mathf.Max(0.001f, dotSprite.bounds.size.x);
            if (softSprite != null) _softSize = Mathf.Max(0.001f, softSprite.bounds.size.x);
            _puffs = new Puff[puffCapacity];
            for (int i = 0; i < _puffs.Length; i++)
            {
                var go = new GameObject("Puff");
                go.transform.SetParent(transform, false);
                var sr = go.AddComponent<SpriteRenderer>();
                sr.sprite = dotSprite;
                sr.sharedMaterial = unlitMaterial;
                sr.sortingOrder = SortingOrders.Canopy + 5;
                go.SetActive(false);
                _puffs[i].Renderer = sr;
            }
            _flashes = new Flash[lightCapacity];
            for (int i = 0; i < _flashes.Length; i++)
            {
                var go = new GameObject("Flash");
                go.transform.SetParent(transform, false);
                var light = go.AddComponent<Light2D>();
                light.lightType = Light2D.LightType.Point;
                light.pointLightOuterRadius = 3f;
                light.pointLightInnerRadius = 0.2f;
                go.SetActive(false);
                _flashes[i].Light = light;
            }
        }

        void OnDestroy() { if (Instance == this) Instance = null; }

        /// <summary>Spawns a fading dot; sizes are world-space diameters in tiles.</summary>
        public static void Spawn(Vector2 position, Color color, float startSize, float endSize, float lifetime)
        {
            var self = Instance;
            if (self == null) return;
            self.Show(self.dotSprite, self.unlitMaterial, self._dotSize, position, color, startSize, endSize, lifetime);
        }

        /// <summary>
        /// A puff bright enough to glow: fire, blasts, muzzle flashes. A colour brighter than white loses its hue where it
        /// clips (orange turns lemon yellow), so its weaker channels are pressed down first.
        /// </summary>
        public static void SpawnGlow(Vector2 position, Color color, float startSize, float endSize, float lifetime)
        {
            var self = Instance;
            if (self == null) return;
            if (self.softSprite == null || self.glowMaterial == null) { Spawn(position, color, startSize, endSize, lifetime); return; }
            var deep = new Color(color.r * color.r, color.g * color.g, color.b * color.b, color.a);
            self.Show(self.softSprite, self.glowMaterial, self._softSize, position, deep, startSize * GlowScale, endSize * GlowScale, lifetime);
        }

        void Show(Sprite sprite, Material material, float spriteSize, Vector2 position, Color color, float startSize, float endSize, float lifetime)
        {
            ref var p = ref _puffs[_nextPuff];
            _nextPuff = (_nextPuff + 1) % _puffs.Length;
            p.Color = color;
            p.StartScale = startSize / spriteSize;
            p.EndScale = endSize / spriteSize;
            p.Life = Mathf.Max(0.01f, lifetime);
            p.Age = 0f;
            p.Active = true;
            p.Renderer.sprite = sprite;
            p.Renderer.sharedMaterial = material;
            p.Renderer.transform.position = position;
            p.Renderer.transform.localScale = Vector3.one * p.StartScale;
            p.Renderer.color = color;
            p.Renderer.gameObject.SetActive(true);
        }

        public static void LightBurst(Vector2 position, Color color, float radius, float intensity, float lifetime)
        {
            var self = Instance;
            if (self == null) return;
            ref var f = ref self._flashes[self._nextFlash];
            self._nextFlash = (self._nextFlash + 1) % self._flashes.Length;
            f.Intensity = intensity;
            f.Life = Mathf.Max(0.01f, lifetime);
            f.Age = 0f;
            f.Active = true;
            f.Light.transform.position = position;
            f.Light.color = color;
            f.Light.pointLightOuterRadius = radius;
            f.Light.intensity = intensity;
            f.Light.gameObject.SetActive(true);
        }

        public static void Impact(Vector2 point, bool flesh)
        {
            if (flesh) Spawn(point, new Color(0.48f, 0.17f, 0.15f, 0.9f), 0.15f, 0.45f, 0.25f);
            else Spawn(point, new Color(0.9f, 0.92f, 0.94f, 0.85f), 0.15f, 0.5f, 0.3f);
        }

        void Update()
        {
            float dt = Time.deltaTime;
            for (int i = 0; i < _puffs.Length; i++)
            {
                ref var p = ref _puffs[i];
                if (!p.Active) continue;
                p.Age += dt;
                float t = p.Age / p.Life;
                if (t >= 1f) { p.Active = false; p.Renderer.gameObject.SetActive(false); continue; }
                p.Renderer.transform.localScale = Vector3.one * Mathf.Lerp(p.StartScale, p.EndScale, t);
                var c = p.Color; c.a *= 1f - t;
                p.Renderer.color = c;
            }
            for (int i = 0; i < _flashes.Length; i++)
            {
                ref var f = ref _flashes[i];
                if (!f.Active) continue;
                f.Age += dt;
                float t = f.Age / f.Life;
                if (t >= 1f) { f.Active = false; f.Light.gameObject.SetActive(false); continue; }
                f.Light.intensity = f.Intensity * (1f - t);
            }
        }
    }
}
