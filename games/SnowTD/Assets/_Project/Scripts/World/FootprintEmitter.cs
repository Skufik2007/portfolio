using UnityEngine;

namespace SnowTD.World
{
    /// <summary>Leaves the hero's footprints in the snow, left and right in turn, one per stride, with a crunch each.</summary>
    public sealed class FootprintEmitter : MonoBehaviour
    {
        [SerializeField, Min(0.1f)] float stride = 0.5f;
        [SerializeField, Min(0.05f)] float footRadius = 0.32f;

        Vector2 _last;
        float _travel;
        bool _left;

        void Start() => _last = transform.position;

        void Update()
        {
            Vector2 p = transform.position;
            Vector2 step = p - _last;
            _last = p;
            float d = step.magnitude;
            if (d < 1e-4f || d > 2f) return; // standing, or teleported
            _travel += d;
            if (_travel < stride) return;
            _travel = 0f;
            _left = !_left;
            Footprints.Step(p, Mathf.Atan2(step.y, step.x) * Mathf.Rad2Deg, _left, footRadius);
            SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.Footstep, p);
        }
    }
}
