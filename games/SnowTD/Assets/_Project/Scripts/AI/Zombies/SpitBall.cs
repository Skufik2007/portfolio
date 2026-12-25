using SnowTD.Combat;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.AI
{
    /// <summary>
    /// A ball of goo lobbed by a spitter zombie (after Zombieland): flies in an arc, splashes the living and buildings
    /// where it lands (never other zombies) and leaves a sticky puddle that slows the hero.
    /// </summary>
    public sealed class SpitBall : MonoBehaviour
    {
        [SerializeField] SpriteRenderer body;
        [SerializeField] SpriteRenderer shadow;
        [SerializeField] GooPatch gooPrefab;
        [SerializeField, Min(0f)] float arcHeight = 2.5f;

        const int TargetMask = (1 << Layers.Player) | Layers.SolidMask;

        ZombieDefinition _def;
        Vector2 _from, _to;
        float _age;

        public void Launch(ZombieDefinition def, Vector2 from, Vector2 to)
        {
            _def = def;
            _from = from;
            _to = to;
            _age = 0f;
            transform.position = from;
        }

        void Update()
        {
            if (_def == null) return;
            _age += Time.deltaTime;
            float t = Mathf.Clamp01(_age / _def.spitFlightSeconds);
            transform.position = Vector2.Lerp(_from, _to, t);
            float h = 4f * t * (1f - t) * arcHeight;
            if (body != null)
            {
                body.transform.localPosition = new Vector3(0f, h * 0.5f, 0f);
                body.transform.Rotate(0f, 0f, 400f * Time.deltaTime);
            }
            if (shadow != null) shadow.transform.localScale = Vector3.one * Mathf.Lerp(0.6f, 0.3f, h / Mathf.Max(0.01f, arcHeight));
            if (t >= 1f) Land();
        }

        void Land()
        {
            AreaDamage.Explode(_to, _def.spitRadius, _def.spitDamage, 0f, null, TargetMask);
            SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.Spit, _to);
            if (WallHealthMap.Main != null) WallHealthMap.Main.DamageAround(_to, _def.spitRadius, _def.spitDamage);
            FxPool.Spawn(_to, new Color(0.55f, 0.6f, 0.25f, 0.9f), 0.25f, _def.spitRadius * 2f, 0.4f);
            NoiseEvents.Emit(_to, 5f);
            if (gooPrefab != null && _def.gooSeconds > 0f)
                Instantiate(gooPrefab, _to, Quaternion.Euler(0f, 0f, Random.Range(0f, 360f))).Begin(_def.spitRadius, _def.gooSeconds, _def.gooSlow);
            Destroy(gameObject);
        }
    }
}
