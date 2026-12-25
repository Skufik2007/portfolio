using SnowTD.Combat;
using SnowTD.World;
using UnityEngine;

namespace SnowTD.Characters
{
    /// <summary>
    /// Steam from the mouth of a living person in the cold: a small cloud every few seconds, more often while they run and
    /// for some time after. The dead and the zombies breathe none.
    /// </summary>
    public sealed class Breath : MonoBehaviour
    {
        // Seconds from one breath to the next, standing and out of breath; how fast one gets there and recovers.
        const float RestPeriod = 3.2f, RunPeriod = 1.2f, TireSeconds = 4f, RecoverSeconds = 8f;
        const int Puffs = 5;
        const float PuffStep = 0.09f, Push = 0.42f;
        const float Opacity = 0.6f;

        [SerializeField] PawnRenderer pawn;
        [Tooltip("Emits nothing by itself.")]
        [SerializeField] ParticleSystem steam;

        Health _health;
        float _effort, _cycle, _wait;
        int _left;

        public ParticleSystem Steam => steam;

        void Awake()
        {
            _health = GetComponentInParent<Health>();
            _cycle = Random.value; // a squad does not breathe in step
        }

        void LateUpdate()
        {
            if (_health != null && !_health.IsAlive) { _left = 0; return; }
            float dt = Time.deltaTime;
            _effort = Mathf.MoveTowards(_effort, pawn.Motion, dt / (pawn.Motion > _effort ? TireSeconds : RecoverSeconds));
            _cycle += dt / Mathf.Lerp(RestPeriod, RunPeriod, _effort);
            if (_cycle >= 1f) { _cycle = Mathf.Repeat(_cycle, 1f); _left = Puffs; _wait = 0f; }
            if (_left == 0) return;

            CampfireFx.DriveSmoke(steam, Color.white, Opacity);
            for (_wait -= dt; _left > 0 && _wait <= 0f; _wait += PuffStep, _left--)
                steam.Emit(new ParticleSystem.EmitParams
                {
                    position = pawn.Mouth + Random.insideUnitCircle * 0.02f,
                    velocity = pawn.LookDirection * (Push * Random.Range(0.7f, 1.2f)),
                }, 1);
        }
    }
}
