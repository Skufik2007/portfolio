using System;
using System.Collections.Generic;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.Combat
{
    /// <summary>What happens when each grenade kind goes off. Area effects need line of sight from the blast.</summary>
    public static class GrenadeEffects
    {
        /// <summary>Raised when the player is caught by a flashbang; argument is strength 0..1.</summary>
        public static event Action<float> PlayerFlashed;

        static readonly Collider2D[] Overlap = new Collider2D[64];
        static readonly HashSet<Component> Seen = new HashSet<Component>();

        public static void Detonate(GrenadeDefinition def, Vector2 position, GameObject thrower)
        {
            NoiseEvents.Emit(position, def.noiseRadius);
            CameraShake.Request(position, def.cameraShake);
            var library = GrenadeFxLibrary.Instance;

            switch (def.kind)
            {
                case GrenadeKind.Frag:
                    AreaDamage.Explode(position, def.radius, def.damage, def.penetration, thrower);
                    SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.Explosion, position);
                    FxPool.SpawnGlow(position, new Color(1f, 0.62f, 0.25f, 0.95f), 0.6f, def.radius * 2f, 0.25f);
                    FxPool.Spawn(position, new Color(0.35f, 0.36f, 0.38f, 0.8f), 1f, def.radius * 1.6f, 1.1f);
                    FxPool.LightBurst(position, new Color(1f, 0.7f, 0.35f), def.radius * 2.2f, 2.5f, 0.35f);
                    break;
                case GrenadeKind.Incendiary:
                    if (library != null) library.SpawnFire(def, position, thrower);
                    FxPool.SpawnGlow(position, new Color(1f, 0.55f, 0.15f, 0.9f), 0.4f, def.radius * 2f, 0.3f);
                    break;
                case GrenadeKind.Flash:
                    Flash(def, position);
                    FxPool.SpawnGlow(position, new Color(1f, 1f, 0.95f, 1f), 0.6f, def.radius * 2.4f, 0.2f);
                    FxPool.LightBurst(position, Color.white, def.radius * 3f, 4f, 0.5f);
                    break;
                case GrenadeKind.Smoke:
                    if (library != null) library.SpawnSmoke(def, position);
                    break;
            }
        }

        static void Flash(GrenadeDefinition def, Vector2 position)
        {
            int count = Physics2D.OverlapCircle(position, def.radius, Filter(Layers.ExplosionTargetMask), Overlap);
            Seen.Clear();
            for (int i = 0; i < count; i++)
            {
                var col = Overlap[i];
                Vector2 point = col.ClosestPoint(position);
                if (!AreaDamage.HasLineOfSight(position, point, col)) continue;

                if (col.gameObject.layer == Layers.Player && Seen.Add(col.transform))
                {
                    float strength = 1f - Mathf.Clamp01(Vector2.Distance(position, point) / def.radius) * 0.6f;
                    PlayerFlashed?.Invoke(strength);
                }
                var receiver = col.GetComponentInParent<IStatusReceiver>();
                if (receiver is Component rc && Seen.Add(rc)) receiver.Stun(def.stunSeconds);
            }
        }

        static ContactFilter2D Filter(int mask) => new ContactFilter2D { useLayerMask = true, layerMask = mask, useTriggers = false };
    }
}
