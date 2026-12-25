using SnowTD.Characters;
using UnityEngine;

namespace SnowTD.AI
{
    /// <summary>Sticky goo left by a spitter's shot: the hero wading through it is slowed until it dries up.</summary>
    public sealed class GooPatch : MonoBehaviour
    {
        [SerializeField] SpriteRenderer sprite;

        float _radius, _seconds, _slow, _age;
        static PlayerController _player;

        public void Begin(float radius, float seconds, float slow)
        {
            _radius = radius;
            _seconds = seconds;
            _slow = slow;
            if (sprite != null)
            {
                float native = sprite.sprite != null ? Mathf.Max(0.01f, sprite.sprite.bounds.size.x) : 1f;
                sprite.transform.localScale = Vector3.one * (radius * 2f / native);
            }
        }

        void Update()
        {
            if (_seconds <= 0f) return;
            _age += Time.deltaTime;
            if (_age >= _seconds) { Destroy(gameObject); return; }
            if (sprite != null)
            {
                var c = sprite.color;
                c.a = Mathf.Clamp01((_seconds - _age) / 1.5f) * 0.85f;
                sprite.color = c;
            }
            if (_player == null) _player = FindFirstObjectByType<PlayerController>();
            if (_player != null && ((Vector2)_player.transform.position - (Vector2)transform.position).sqrMagnitude <= _radius * _radius)
                _player.Slow(_slow, 0.25f);
        }
    }
}
