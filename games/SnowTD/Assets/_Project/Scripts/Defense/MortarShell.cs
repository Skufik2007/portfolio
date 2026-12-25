using SnowTD.Combat;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.Defense
{
    /// <summary>
    /// A lobbed mortar round: flies over walls on a fixed-time ballistic arc (faked top-down by lifting and growing the
    /// sprite above its ground shadow), whistles in, and blasts everything around the landing point except the player.
    /// </summary>
    public sealed class MortarShell : MonoBehaviour
    {
        [SerializeField] SpriteRenderer body;
        [SerializeField] SpriteRenderer shadow;
        [SerializeField, Min(0f)] float arcHeight = 3f;

        const int TargetMask = (1 << Layers.Enemies) | Layers.SolidMask;

        TurretDefinition _def;
        GameObject _owner;
        Vector2 _from, _to;
        float _age;

        public void Launch(TurretDefinition def, Vector2 from, Vector2 to, GameObject owner)
        {
            _def = def;
            _owner = owner;
            _from = from;
            _to = to;
            _age = 0f;
            if (body != null && def.shellSprite != null) body.sprite = def.shellSprite;
            transform.position = from;
        }

        void Update()
        {
            if (_def == null) return;
            _age += Time.deltaTime;
            float t = Mathf.Clamp01(_age / _def.shellFlightSeconds);
            Vector2 ground = Vector2.Lerp(_from, _to, t);
            transform.position = ground;

            float h = 4f * t * (1f - t) * arcHeight; // parabola, peak at mid-flight
            if (body != null)
            {
                var bt = body.transform;
                bt.localPosition = new Vector3(0f, h * 0.5f, 0f);
                bt.localScale = Vector3.one * (1f + h * 0.15f);
                // Nose follows the screen-space arc: up while climbing, down while falling.
                Vector2 travel = _to - _from;
                float climb = (1f - 2f * t) * arcHeight * 2f / Mathf.Max(0.01f, _def.shellFlightSeconds);
                Vector2 screenVel = travel / Mathf.Max(0.01f, _def.shellFlightSeconds) + new Vector2(0f, climb);
                bt.localRotation = Quaternion.Euler(0f, 0f, TurretMath.AngleOf(screenVel));
            }
            if (shadow != null)
            {
                float s = Mathf.Lerp(0.6f, 1f, 1f - h / Mathf.Max(0.01f, arcHeight));
                shadow.transform.localScale = Vector3.one * s;
                var c = shadow.color; c.a = Mathf.Lerp(0.15f, 0.45f, t); shadow.color = c;
            }

            if (t >= 1f) Detonate();
        }

        void Detonate()
        {
            Vector2 p = _to;
            AreaDamage.Explode(p, _def.shellRadius, _def.shellDamage, _def.shellPenetration, _owner, TargetMask);
            SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.Explosion, p);
            FxPool.SpawnGlow(p, new Color(1f, 0.62f, 0.25f, 0.95f), 0.6f, _def.shellRadius * 2f, 0.25f);
            FxPool.Spawn(p, new Color(0.35f, 0.36f, 0.38f, 0.8f), 1f, _def.shellRadius * 1.7f, 1.4f);
            FxPool.Spawn(p, new Color(0.92f, 0.95f, 0.98f, 0.7f), 0.8f, _def.shellRadius * 2.4f, 0.6f); // kicked-up snow
            FxPool.LightBurst(p, new Color(1f, 0.7f, 0.35f), _def.shellRadius * 2.4f, 2.8f, 0.35f);
            CameraShake.Request(p, 0.45f);
            NoiseEvents.Emit(p, 30f);
            Destroy(gameObject);
        }
    }
}
