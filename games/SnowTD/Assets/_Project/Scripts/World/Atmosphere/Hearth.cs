using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// How lived-in a house is. Someone has to stay for a moment before the lamp is lit and the stove begins to draw;
    /// once the last one has left the light is gone at once and the stove smokes on for a while. Shares are 0..1.
    /// </summary>
    public struct Hearth
    {
        public const float SettleSeconds = 3f, LampSeconds = 1.5f, KindleSeconds = 8f, DieSeconds = 20f;

        float _stay;

        public float Lamp { get; private set; }
        public float Stove { get; private set; }
        public bool Cold => Lamp <= 0f && Stove <= 0f;

        public void Tick(bool someoneInside, float dt)
        {
            _stay = someoneInside ? _stay + dt : 0f;
            bool home = _stay >= SettleSeconds;
            Lamp = Mathf.MoveTowards(Lamp, home ? 1f : 0f, dt / LampSeconds);
            Stove = Mathf.MoveTowards(Stove, home ? 1f : 0f, dt / (home ? KindleSeconds : DieSeconds));
        }
    }
}
