using System;

namespace SnowTD.Combat
{
    /// <summary>
    /// Runtime state of one carried weapon: magazine, loaded ammo type, fire mode, rate-of-fire cooldown,
    /// burst counter and reload progress. Pure C#: the owner calls <see cref="Tick"/> then <see cref="Trigger"/> each frame.
    /// </summary>
    public sealed class WeaponState
    {
        const int MaxShotsPerFrame = 4;

        public WeaponStats Stats { get; }
        public AmmoType LoadedAmmo { get; private set; }
        public int Magazine { get; private set; }
        public FireMode Mode { get; private set; }
        public bool IsReloading { get; private set; }
        public ReloadKind CurrentReload { get; private set; }
        public int BurstRemaining { get; private set; }
        /// <summary>True for one frame when the trigger was pulled on an empty magazine.</summary>
        public bool DryFired { get; private set; }

        float _cooldown;
        float _reloadTimer;
        float _reloadDuration;

        public float ReloadProgress01 => IsReloading && _reloadDuration > 0f ? Math.Clamp(_reloadTimer / _reloadDuration, 0f, 1f) : 0f;

        public WeaponState(WeaponStats stats, AmmoType loadedAmmo, int magazine)
        {
            Stats = stats ?? throw new ArgumentNullException(nameof(stats));
            LoadedAmmo = loadedAmmo;
            Magazine = Math.Clamp(magazine, 0, stats.magazineSize);
            Mode = FirstMode(stats.fireModes);
        }

        public void Tick(float dt, AmmoPouch pouch)
        {
            DryFired = false;
            if (_cooldown > 0f) _cooldown -= dt;
            if (!IsReloading) return;

            _reloadTimer += dt;
            if (Stats.singleRoundReload)
            {
                while (IsReloading && _reloadTimer >= Stats.perRoundSeconds)
                {
                    _reloadTimer -= Stats.perRoundSeconds;
                    if (pouch.Take(LoadedAmmo, 1) == 1) Magazine++;
                    if (Magazine >= Stats.magazineSize || pouch.Count(LoadedAmmo) == 0) EndReload();
                }
                return;
            }

            if (_reloadTimer < _reloadDuration) return;
            if (CurrentReload == ReloadKind.Fast) Magazine = 0; // dropped magazine: remaining rounds are lost
            Magazine += pouch.Take(LoadedAmmo, Stats.magazineSize - Magazine);
            EndReload();
        }

        /// <summary>Returns how many shots leave the barrel this frame.</summary>
        public int Trigger(bool pressedThisFrame, bool held)
        {
            if (IsReloading)
            {
                if (Stats.singleRoundReload && pressedThisFrame && Magazine > 0) EndReload(); // pump/revolver: fire interrupts loading
                else return 0;
            }

            if (Magazine == 0)
            {
                BurstRemaining = 0;
                if (pressedThisFrame) DryFired = true;
                return 0;
            }

            if (Mode == FireMode.Burst && pressedThisFrame && BurstRemaining == 0)
                BurstRemaining = Stats.burstCount;

            bool wants = Mode switch
            {
                FireMode.Semi => pressedThisFrame,
                FireMode.Auto => held,
                FireMode.Burst => BurstRemaining > 0,
                _ => false,
            };

            int shots = 0;
            while (wants && _cooldown <= 0f && Magazine > 0 && shots < MaxShotsPerFrame)
            {
                Magazine--;
                _cooldown += Stats.SecondsPerShot;
                shots++;
                if (Mode == FireMode.Semi) wants = false;
                else if (Mode == FireMode.Burst) wants = --BurstRemaining > 0;
            }

            if (shots == 0 && _cooldown < 0f) _cooldown = 0f;
            if (Magazine == 0) BurstRemaining = 0;
            return shots;
        }

        public bool StartReload(ReloadKind kind, AmmoPouch pouch)
        {
            if (IsReloading || Magazine >= Stats.magazineSize || pouch.Count(LoadedAmmo) == 0) return false;
            CurrentReload = Stats.singleRoundReload ? ReloadKind.Tactical : kind;
            _reloadDuration = Stats.singleRoundReload ? Stats.perRoundSeconds
                : CurrentReload == ReloadKind.Fast ? Stats.fastReloadSeconds : Stats.tacticalReloadSeconds;
            _reloadTimer = 0f;
            BurstRemaining = 0;
            IsReloading = true;
            return true;
        }

        public void CancelReload() => EndReload();

        public FireMode CycleFireMode()
        {
            var order = new[] { FireMode.Semi, FireMode.Burst, FireMode.Auto };
            int start = Array.IndexOf(order, Mode);
            for (int i = 1; i <= order.Length; i++)
            {
                var next = order[(start + i) % order.Length];
                if ((Stats.fireModes & next) != 0) { Mode = next; break; }
            }
            BurstRemaining = 0;
            return Mode;
        }

        /// <summary>Sets the fire mode if the weapon has it.</summary>
        public void SetMode(FireMode mode)
        {
            if ((mode == FireMode.Semi || mode == FireMode.Burst || mode == FireMode.Auto) && (Stats.fireModes & mode) != 0) Mode = mode;
        }

        /// <summary>Unloads the magazine back into the pouch and reloads with another ammo type of the same caliber.</summary>
        public bool ChangeAmmo(AmmoType type, AmmoPouch pouch)
        {
            if (type == null || type == LoadedAmmo || type.caliber != Stats.caliber || pouch.Count(type) == 0) return false;
            EndReload();
            pouch.Add(LoadedAmmo, Magazine);
            Magazine = 0;
            LoadedAmmo = type;
            StartReload(ReloadKind.Tactical, pouch);
            return true;
        }

        void EndReload()
        {
            IsReloading = false;
            _reloadTimer = 0f;
        }

        static FireMode FirstMode(FireMode modes)
        {
            if ((modes & FireMode.Semi) != 0) return FireMode.Semi;
            if ((modes & FireMode.Burst) != 0) return FireMode.Burst;
            if ((modes & FireMode.Auto) != 0) return FireMode.Auto;
            return FireMode.Semi;
        }
    }
}
