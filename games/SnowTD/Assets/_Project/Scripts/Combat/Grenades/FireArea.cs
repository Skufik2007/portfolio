using System.Collections.Generic;
using SnowTD.Core;
using UnityEngine;
using UnityEngine.Rendering.Universal;

namespace SnowTD.Combat
{
    /// <summary>Burning pool left by a molotov: damages and ignites everything standing in it, flickers and glows.</summary>
    public sealed class FireArea : MonoBehaviour
    {
        const float TickSeconds = 0.25f;

        [SerializeField] Light2D glow;

        GrenadeDefinition _def;
        GameObject _source;
        float _age, _tick, _flameTimer;
        readonly Collider2D[] _overlap = new Collider2D[32];
        readonly HashSet<Component> _seen = new HashSet<Component>();

        public void Begin(GrenadeDefinition def, GameObject source)
        {
            _def = def;
            _source = source;
            if (glow != null) glow.pointLightOuterRadius = def.radius * 2f;
            SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.FirePool, transform.position);
        }

        void Update()
        {
            if (_def == null) return;
            float dt = Time.deltaTime;
            _age += dt;
            if (_age >= _def.areaSeconds) { Destroy(gameObject); return; }

            float fade = 1f - Mathf.Clamp01((_age - (_def.areaSeconds - 1f)) / 1f);
            if (glow != null) glow.intensity = (0.9f + Mathf.PerlinNoise(_age * 8f, 0f) * 0.6f) * fade;

            _flameTimer -= dt;
            if (_flameTimer <= 0f)
            {
                _flameTimer = 0.06f;
                Vector2 p = (Vector2)transform.position + Random.insideUnitCircle * _def.radius * 0.85f;
                var c = Random.value < 0.5f ? new Color(1f, 0.54f, 0.12f, 0.9f) : new Color(1f, 0.83f, 0.3f, 0.9f);
                FxPool.SpawnGlow(p, c, 0.25f, 0.05f, 0.45f);
            }

            _tick -= dt;
            if (_tick > 0f) return;
            _tick = TickSeconds;

            var filter = new ContactFilter2D { useLayerMask = true, layerMask = Layers.ExplosionTargetMask, useTriggers = false };
            int count = Physics2D.OverlapCircle(transform.position, _def.radius, filter, _overlap);
            _seen.Clear();
            for (int i = 0; i < count; i++)
            {
                var col = _overlap[i];
                var target = col.GetComponentInParent<IDamageable>();
                if (target is Component c && _seen.Add(c) && target.IsAlive)
                    target.TakeDamage(new DamageInfo(_def.areaDamagePerSecond * TickSeconds, DamageKind.Fire,
                        col.transform.position, Vector2.zero, _source, _def.igniteSeconds));
            }
        }
    }
}
