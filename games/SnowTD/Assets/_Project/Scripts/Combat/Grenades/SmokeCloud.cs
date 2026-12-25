using UnityEngine;

namespace SnowTD.Combat
{
    /// <summary>
    /// Smoke screen: a trigger on the Smoke layer that grows to the grenade radius and blocks vision raycasts
    /// (bullets ignore triggers, so they fly through). Visual is a ring of drifting grey puffs.
    /// </summary>
    [RequireComponent(typeof(CircleCollider2D))]
    public sealed class SmokeCloud : MonoBehaviour
    {
        [SerializeField] SpriteRenderer[] puffs;
        [SerializeField, Min(0.1f)] float growSeconds = 1.5f;
        [SerializeField, Min(0.1f)] float fadeSeconds = 2f;

        CircleCollider2D _collider;
        GrenadeDefinition _def;
        Vector2[] _offsets;
        float _age;

        public void Begin(GrenadeDefinition def)
        {
            _def = def;
            _collider = GetComponent<CircleCollider2D>();
            _collider.isTrigger = true;
            _collider.radius = 0.1f;
            _offsets = new Vector2[puffs.Length];
            for (int i = 0; i < puffs.Length; i++) _offsets[i] = Random.insideUnitCircle * 0.75f;
        }

        void Update()
        {
            if (_def == null) return;
            _age += Time.deltaTime;
            float total = _def.areaSeconds;
            if (_age >= total) { Destroy(gameObject); return; }

            float grow = Mathf.SmoothStep(0f, 1f, _age / growSeconds);
            float fade = 1f - Mathf.Clamp01((_age - (total - fadeSeconds)) / fadeSeconds);
            float radius = Mathf.Max(0.1f, _def.radius * grow);
            _collider.radius = fade > 0.4f ? radius : radius * fade;

            for (int i = 0; i < puffs.Length; i++)
            {
                var drift = new Vector2(Mathf.PerlinNoise(i * 3.1f, _age * 0.3f) - 0.5f, Mathf.PerlinNoise(_age * 0.3f, i * 1.7f) - 0.5f);
                puffs[i].transform.localPosition = (_offsets[i] + drift * 0.3f) * radius;
                float spriteSize = puffs[i].sprite != null ? puffs[i].sprite.bounds.size.x : 1f;
                puffs[i].transform.localScale = Vector3.one * (radius * 1.3f / spriteSize);
                puffs[i].color = new Color(0.78f, 0.8f, 0.82f, 0.85f * fade);
            }
        }
    }
}
