using SnowTD.Combat;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// The crown of a felled tree going down: a copy of its sprite turns 90° about the trunk base away from the
    /// woodcutter, faster and faster, bounces once, throws snow up along the trunk, then fades. The node itself
    /// already shows the stump underneath.
    /// </summary>
    public sealed class FallingTree : MonoBehaviour
    {
        public const float FallSeconds = 0.9f, BounceSeconds = 0.25f, LieSeconds = 1.1f, FadeSeconds = 0.8f;

        SpriteRenderer _sprite;
        float _time, _side, _length;
        Color _color;
        bool _landed;

        /// <summary>Starts the fall of <paramref name="source"/>'s picture; <paramref name="side"/> +1 falls toward +X.</summary>
        public static FallingTree Spawn(SpriteRenderer source, float side)
        {
            var go = new GameObject("FallingTree");
            var t = source.transform;
            go.transform.SetPositionAndRotation(t.position, t.rotation);
            go.transform.localScale = t.lossyScale;
            var sr = go.AddComponent<SpriteRenderer>();
            sr.sprite = source.sprite;
            sr.color = source.color;
            sr.sharedMaterial = source.sharedMaterial;
            sr.sortingLayerID = source.sortingLayerID;
            sr.sortingOrder = source.sortingOrder;
            sr.flipX = source.flipX;
            var tree = go.AddComponent<FallingTree>();
            tree._sprite = sr;
            tree._side = side >= 0f ? 1f : -1f;
            tree._color = source.color;
            tree._length = sr.bounds.size.y;
            return tree;
        }

        /// <summary>0..1 share of the fall at <paramref name="t"/> seconds (accelerating, then a small bounce).</summary>
        public static float FallShare(float t)
        {
            if (t < FallSeconds) return Mathf.Pow(Mathf.Max(0f, t) / FallSeconds, 2.2f);
            if (t < FallSeconds + BounceSeconds) return 1f - 4f / 90f * Mathf.Sin(Mathf.PI * (t - FallSeconds) / BounceSeconds);
            return 1f;
        }

        void Update()
        {
            _time += Time.deltaTime;
            transform.rotation = Quaternion.Euler(0f, 0f, -_side * 90f * FallShare(_time)); // toward +X is clockwise
            if (!_landed && _time >= FallSeconds)
            {
                _landed = true;
                Vector2 basePoint = transform.position;
                for (int i = 0; i < 8; i++)
                {
                    var p = basePoint + new Vector2(_side * (0.4f + i * _length / 9f), Random.Range(-0.15f, 0.1f));
                    FxPool.Spawn(p, new Color(0.95f, 0.97f, 1f, 0.75f), 0.15f, 0.7f, 0.5f);
                }
            }
            float fade = (_time - FallSeconds - LieSeconds) / FadeSeconds;
            if (fade > 0f) _sprite.color = new Color(_color.r, _color.g, _color.b, _color.a * (1f - Mathf.Clamp01(fade)));
            if (fade >= 1f) Destroy(gameObject);
        }
    }
}
