using System;

namespace SnowTD.Characters
{
    /// <summary>
    /// Pure stamina simulation: drains while sprinting, regenerates after a short delay.
    /// Once fully drained, sprinting is locked until stamina recovers to the restart threshold.
    /// </summary>
    public sealed class StaminaModel
    {
        readonly float _max;
        readonly float _drainPerSecond;
        readonly float _regenPerSecond;
        readonly float _regenDelay;
        readonly float _restartThreshold;

        float _sinceLastUse;

        public float Current { get; private set; }
        public float Max => _max;
        public float Normalized => _max > 0f ? Current / _max : 0f;
        public bool IsExhausted { get; private set; }

        public StaminaModel(float max, float drainPerSecond, float regenPerSecond, float regenDelay, float restartThreshold)
        {
            if (max <= 0f) throw new ArgumentOutOfRangeException(nameof(max));
            _max = max;
            _drainPerSecond = Math.Max(0f, drainPerSecond);
            _regenPerSecond = Math.Max(0f, regenPerSecond);
            _regenDelay = Math.Max(0f, regenDelay);
            _restartThreshold = Math.Clamp(restartThreshold, 0f, max);
            Current = max;
            _sinceLastUse = _regenDelay;
        }

        /// <summary>Advances the simulation. Returns true if sprinting is allowed this tick.</summary>
        public bool Tick(float deltaTime, bool wantsSprint)
        {
            if (deltaTime <= 0f) return wantsSprint && !IsExhausted && Current > 0f;

            if (IsExhausted && Current >= _restartThreshold)
                IsExhausted = false;

            bool sprinting = wantsSprint && !IsExhausted && Current > 0f;
            if (sprinting)
            {
                Current = Math.Max(0f, Current - _drainPerSecond * deltaTime);
                _sinceLastUse = 0f;
                if (Current <= 0f) IsExhausted = true;
                return true;
            }

            _sinceLastUse += deltaTime;
            if (_sinceLastUse >= _regenDelay)
                Current = Math.Min(_max, Current + _regenPerSecond * deltaTime);
            return false;
        }

        /// <summary>Spends a lump of stamina (melee, shove). Returns false if there was not enough.</summary>
        public bool TrySpend(float amount)
        {
            if (amount < 0f || Current < amount) return false;
            Current -= amount;
            _sinceLastUse = 0f;
            if (Current <= 0f) IsExhausted = true;
            return true;
        }
    }
}
