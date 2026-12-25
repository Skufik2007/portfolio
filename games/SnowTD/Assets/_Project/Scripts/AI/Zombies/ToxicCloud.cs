using System.Collections.Generic;
using SnowTD.Combat;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.AI
{
    /// <summary>Sickly cloud left by a bloater: hurts the living (player, allies) standing in it for a few seconds.</summary>
    public sealed class ToxicCloud : MonoBehaviour
    {
        const float TickSeconds = 0.25f;

        float _radius, _seconds, _dps, _age, _tick, _puffTimer;
        readonly Collider2D[] _overlap = new Collider2D[16];
        readonly HashSet<Component> _seen = new HashSet<Component>();

        public void Begin(float radius, float seconds, float damagePerSecond)
        {
            _radius = radius;
            _seconds = seconds;
            _dps = damagePerSecond;
        }

        void Update()
        {
            if (_seconds <= 0f) return;
            float dt = Time.deltaTime;
            _age += dt;
            if (_age >= _seconds) { Destroy(gameObject); return; }

            _puffTimer -= dt;
            if (_puffTimer <= 0f)
            {
                _puffTimer = 0.12f;
                Vector2 p = (Vector2)transform.position + Random.insideUnitCircle * _radius * 0.8f;
                FxPool.Spawn(p, new Color(0.6f, 0.68f, 0.3f, 0.55f), 0.5f, 1.1f, 0.9f);
            }

            _tick -= dt;
            if (_tick > 0f) return;
            _tick = TickSeconds;
            var filter = new ContactFilter2D { useLayerMask = true, layerMask = 1 << Layers.Player, useTriggers = false };
            int n = Physics2D.OverlapCircle(transform.position, _radius, filter, _overlap);
            _seen.Clear();
            for (int i = 0; i < n; i++)
            {
                var target = _overlap[i].GetComponentInParent<IDamageable>();
                if (target is Component c && _seen.Add(c) && target.IsAlive)
                    target.TakeDamage(new DamageInfo(_dps * TickSeconds, DamageKind.Fire, c.transform.position, Vector2.zero, gameObject));
            }
        }
    }
}
