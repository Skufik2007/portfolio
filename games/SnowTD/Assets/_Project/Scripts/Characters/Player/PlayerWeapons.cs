using System.Collections.Generic;
using SnowTD.Combat;
using SnowTD.Core;
using UnityEngine;
using UnityEngine.InputSystem;

namespace SnowTD.Characters
{
    /// <summary>
    /// The hero's four weapon slots: firing real projectiles from the (lean-shifted) view origin, fire modes,
    /// tactical (tap R) / fast (hold R) reloads, ammo type switching (T), spread, bloom and recoil.
    /// </summary>
    [RequireComponent(typeof(PlayerController))]
    public sealed class PlayerWeapons : MonoBehaviour
    {
        const float FastReloadHoldSeconds = 0.3f;
        const float SwitchSeconds = 0.35f;
        const float MuzzleDistance = 0.55f;

        [SerializeField] LoadoutConfig loadout;
        [SerializeField] InputActionAsset actions;

        PlayerController _player;
        readonly WeaponDefinition[] _slots = new WeaponDefinition[4];
        readonly WeaponState[] _states = new WeaponState[4];
        readonly SpreadModel[] _spreads = new SpreadModel[4];
        readonly List<AmmoType> _ammoScratch = new List<AmmoType>();
        System.Random _rng;

        InputAction _fire, _reload, _fireMode, _cycleAmmo;
        readonly InputAction[] _slotActions = new InputAction[4];
        float _reloadHeld = -1f;
        float _switchTimer;

        public AmmoPouch Ammo { get; } = new AmmoPouch();
        public int CurrentSlot { get; private set; }
        public WeaponDefinition CurrentWeapon => _slots[CurrentSlot];
        public WeaponState CurrentState => _states[CurrentSlot];
        /// <summary>Trigger pulls that fired, all guns together.</summary>
        public int ShotsFired { get; private set; }
        public float CurrentSpreadDegrees { get; private set; }
        public bool IsSwitching => _switchTimer > 0f;
        public WeaponDefinition SlotWeapon(int slot) => _slots[slot];

        void Awake()
        {
            _player = GetComponent<PlayerController>();
            _rng = new System.Random();
            var map = actions.FindActionMap(InputDefinition.PlayerMap, true);
            _fire = map.FindAction(InputDefinition.Fire, true);
            _reload = map.FindAction(InputDefinition.Reload, true);
            _fireMode = map.FindAction(InputDefinition.FireMode, true);
            _cycleAmmo = map.FindAction(InputDefinition.CycleAmmo, true);
            for (int i = 0; i < 4; i++) _slotActions[i] = map.FindAction(InputDefinition.WeaponSlots[i], true);

            // On the journey the hero arrives with what he carried out of the last location.
            var carried = Location.Active && Arsenal.HeroCarried != null ? Arsenal.HeroCarried : null;
            for (int i = 0; i < 4; i++) _slots[i] = carried != null ? (i < carried.Count ? carried[i] : null) : (loadout.weapons.Length > i ? loadout.weapons[i] : null);
            RefillFromLoadout();
            for (int i = 0; i < 4; i++) SetSlot(i, _slots[i]);
            CurrentSlot = FirstOccupiedSlot();
            ShowWeapon();
        }

        /// <summary>The guns in the four slots (empty slots skipped), for the caravan.</summary>
        public List<WeaponDefinition> Carried()
        {
            var list = new List<WeaponDefinition>();
            foreach (var w in _slots) if (w != null) list.Add(w);
            return list;
        }

        public bool Has(WeaponDefinition weapon)
        {
            foreach (var w in _slots) if (w == weapon) return true;
            return false;
        }

        /// <summary>
        /// On the journey only calibres of guns in hand are carried and topped up (a found rifle does not come with
        /// a pouch of its rounds); the test map keeps the full loadout.
        /// </summary>
        bool Wanted(AmmoType type)
        {
            if (!Location.Active) return true;
            foreach (var w in _slots) if (w != null && w.stats.caliber == type.caliber) return true;
            return false;
        }

        /// <summary>
        /// A gun found on the way: into a free slot when the hero has none like it (returns true), otherwise to the
        /// squad's arsenal (false).
        /// </summary>
        public bool Found(WeaponDefinition weapon)
        {
            int slot = FirstEmptySlot();
            if (weapon == null || Has(weapon) || slot < 0)
            {
                Arsenal.Store(weapon);
                return false;
            }
            SetSlot(slot, weapon);
            return true;
        }

        /// <summary>Restores carried ammo to at least the loadout amounts (supply crate).</summary>
        public void RefillFromLoadout()
        {
            foreach (var stack in loadout.ammo)
            {
                if (stack.type == null || !Wanted(stack.type)) continue;
                int missing = stack.count - Ammo.Count(stack.type);
                if (missing > 0) Ammo.Add(stack.type, missing);
            }
        }

        /// <summary>Tops carried rounds up to the loadout amounts from the base's cartridges (camp on the journey); returns rounds taken.</summary>
        public int RefillFrom(SnowTD.Economy.ResourceBank bank)
        {
            int taken = 0;
            foreach (var stack in loadout.ammo)
            {
                if (stack.type == null || !Wanted(stack.type)) continue;
                int missing = stack.count - Ammo.Count(stack.type);
                if (missing <= 0) continue;
                int got = bank.Take(SnowTD.Economy.ResourceType.Ammo, missing);
                if (got > 0) Ammo.Add(stack.type, got);
                taken += got;
            }
            return taken;
        }

        /// <summary>Puts a weapon into the current slot (loaded with a full magazine) and returns the one it replaced.</summary>
        public WeaponDefinition TakeWeapon(WeaponDefinition weapon, AmmoType bonusAmmo, int bonusCount)
        {
            if (bonusAmmo != null) Ammo.Add(bonusAmmo, bonusCount);
            int slot = FirstEmptySlot();
            if (slot < 0) slot = CurrentSlot;
            var old = _slots[slot];
            if (old != null && _states[slot] != null) Ammo.Add(_states[slot].LoadedAmmo, _states[slot].Magazine);
            SetSlot(slot, weapon);
            Equip(slot);
            return old;
        }

        void SetSlot(int slot, WeaponDefinition weapon)
        {
            _slots[slot] = weapon;
            if (weapon == null) { _states[slot] = null; _spreads[slot] = null; return; }
            var ammo = DefaultAmmo(weapon.stats.caliber);
            int mag = ammo != null ? Ammo.Take(ammo, weapon.stats.magazineSize) : 0;
            _states[slot] = new WeaponState(weapon.stats, ammo, mag);
            _spreads[slot] = new SpreadModel(weapon.stats);
        }

        public void Capture(SnowTD.Saves.HeroSave save)
        {
            for (int i = 0; i < _slots.Length; i++)
                save.guns.Add(_slots[i] == null ? new SnowTD.Saves.GunSave { weapon = string.Empty, ammo = string.Empty } : new SnowTD.Saves.GunSave
                {
                    weapon = _slots[i].name, ammo = SnowTD.Saves.SaveCatalog.Id(_states[i].LoadedAmmo), magazine = _states[i].Magazine, mode = (int)_states[i].Mode,
                });
            save.slot = CurrentSlot;
            foreach (var kv in Ammo.All) save.rounds.Add(new SnowTD.Saves.CountSave(kv.Key.name, kv.Value));
        }

        /// <summary>Hands back the saved guns exactly as they were loaded; nothing is drawn from the pouch.</summary>
        public void Restore(SnowTD.Saves.HeroSave save, SnowTD.Saves.SaveCatalog catalog)
        {
            Ammo.Clear();
            foreach (var r in save.rounds) Ammo.Add(catalog.Ammo(r.id), r.count);
            for (int i = 0; i < _slots.Length; i++)
            {
                var gun = i < save.guns.Count ? save.guns[i] : default;
                var weapon = catalog.Weapon(gun.weapon);
                _slots[i] = weapon;
                _states[i] = weapon != null ? new WeaponState(weapon.stats, catalog.Ammo(gun.ammo), gun.magazine) : null;
                _states[i]?.SetMode((FireMode)gun.mode);
                _spreads[i] = weapon != null ? new SpreadModel(weapon.stats) : null;
            }
            CurrentSlot = save.slot >= 0 && save.slot < _slots.Length && _slots[save.slot] != null ? save.slot : FirstOccupiedSlot();
            _switchTimer = 0f;
            ShowWeapon();
        }

        AmmoType DefaultAmmo(Caliber caliber)
        {
            Ammo.TypesFor(caliber, _ammoScratch);
            foreach (var type in _ammoScratch) if (Ammo.Count(type) > 0) return type;
            if (_ammoScratch.Count > 0) return _ammoScratch[0];
            // A gun whose rounds the hero has never carried yet still knows what it takes.
            foreach (var stack in loadout.ammo) if (stack.type != null && stack.type.caliber == caliber) return stack.type;
            return null;
        }

        void Equip(int slot)
        {
            if (_slots[slot] == null) return;
            CurrentState?.CancelReload();
            CurrentSlot = slot;
            _switchTimer = SwitchSeconds;
            ShowWeapon();
        }

        void ShowWeapon()
        {
            var pawn = _player.Pawn;
            if (pawn != null) pawn.SetWeapon(CurrentWeapon != null ? CurrentWeapon.heldSprite : null, CurrentWeapon != null ? CurrentWeapon.motion : null);
        }

        int FirstOccupiedSlot()
        {
            for (int i = 0; i < 4; i++) if (_slots[i] != null) return i;
            return 0;
        }

        int FirstEmptySlot()
        {
            for (int i = 0; i < 4; i++) if (_slots[i] == null) return i;
            return -1;
        }

        void Update()
        {
            float dt = Time.deltaTime;
            if (dt <= 0f) return; // paused

            for (int i = 0; i < 4; i++)
                if (_slotActions[i].WasPressedThisFrame() && _slots[i] != null && i != CurrentSlot) Equip(i);

            for (int i = 0; i < 4; i++)
            {
                _states[i]?.Tick(i == CurrentSlot ? dt : 0f, Ammo);
                _spreads[i]?.Tick(dt);
            }

            var state = CurrentState;
            var spread = _spreads[CurrentSlot];
            if (state == null) return;
            var pawn = _player.Pawn;
            if (pawn != null) pawn.SetReload(state.IsReloading, state.ReloadProgress01, state.Stats.singleRoundReload);

            CurrentSpreadDegrees = spread.Current(_player.Speed01, _player.IsSprinting, _player.IsCrouched, _player.IsAiming) * _player.SpreadModifier;

            if (_switchTimer > 0f) { _switchTimer -= dt; return; }

            // Build mode owns LMB/RMB/R; the hero still fights on his own in command mode.
            bool building = SnowTD.Core.InputFocus.WorldBlocked;
            if (building && _player.DirectControl) return;
            if (!building)
            {
                HandleReloadInput(state);
                if (_fireMode.WasPressedThisFrame()) state.CycleFireMode();
                if (_cycleAmmo.WasPressedThisFrame()) CycleAmmo(state);
            }

            // Outside direct control the commander holds the trigger; every held frame counts as a fresh press,
            // so semi-automatic weapons fire as fast as their rate of fire allows.
            bool pressed = _player.DirectControl ? _fire.WasPressedThisFrame() : _player.CommandFire;
            bool held = _player.DirectControl ? _fire.IsPressed() : _player.CommandFire;
            int shots = _player.IsSprinting || _player.IsDazed ? 0 : state.Trigger(pressed, held);
            for (int s = 0; s < shots; s++) Shoot(state, spread);
            if (shots == 0 && state.DryFired && state.Magazine == 0)
            {
                if (pressed) SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.EmptyClick, transform.position);
                state.StartReload(ReloadKind.Tactical, Ammo);
            }
        }

        void HandleReloadInput(WeaponState state)
        {
            if (_reload.WasPressedThisFrame()) _reloadHeld = 0f;
            if (_reloadHeld < 0f) return;

            if (_reload.IsPressed())
            {
                _reloadHeld += Time.deltaTime;
                if (_reloadHeld >= FastReloadHoldSeconds)
                {
                    state.StartReload(ReloadKind.Fast, Ammo);
                    _reloadHeld = -1f;
                }
            }
            else
            {
                state.StartReload(ReloadKind.Tactical, Ammo);
                _reloadHeld = -1f;
            }
        }

        void CycleAmmo(WeaponState state)
        {
            Ammo.TypesFor(state.Stats.caliber, _ammoScratch);
            if (_ammoScratch.Count < 2) return;
            int start = _ammoScratch.IndexOf(state.LoadedAmmo);
            for (int i = 1; i < _ammoScratch.Count; i++)
            {
                var next = _ammoScratch[(start + i + _ammoScratch.Count) % _ammoScratch.Count];
                if (state.ChangeAmmo(next, Ammo)) return;
            }
        }

        void Shoot(WeaponState state, SpreadModel spread)
        {
            ShotsFired++;
            var stats = state.Stats;
            Vector2 origin = _player.ViewOrigin;
            Vector2 toAim = _player.AimPoint - origin;
            if (toAim.sqrMagnitude < 0.04f) toAim = FacingVector();
            float baseAngle = Mathf.Atan2(toAim.y, toAim.x) * Mathf.Rad2Deg + spread.RecoilAngle;
            Vector2 aimDir = Dir(baseAngle);

            // The muzzle may not poke through a wall the hero stands against.
            Vector2 muzzle = origin + aimDir * MuzzleDistance;
            var block = Physics2D.Linecast(transform.position, muzzle, Layers.ObstaclesMask);
            if (block.collider != null) muzzle = block.point - aimDir * 0.02f;

            float cone = CurrentSpreadDegrees;
            float shotAngle = baseAngle + Gaussianish() * cone;
            for (int p = 0; p < stats.pelletsPerShot; p++)
            {
                float angle = shotAngle + (stats.pelletsPerShot > 1 ? Gaussianish() * stats.pelletSpread : 0f);
                ProjectileSystem.Instance?.Fire(muzzle, Dir(angle), state.LoadedAmmo, stats.damageMultiplier,
                    stats.muzzleVelocity, stats.range, gameObject);
            }

            spread.OnShot((float)(_rng.NextDouble() * 2.0 - 1.0));
            var pawn = _player.Pawn;
            if (pawn != null) pawn.Fire();
            else FxPool.SpawnGlow(muzzle, new Color(1f, 0.85f, 0.45f, 1f), 0.25f, 0.45f, 0.06f);
            FxPool.LightBurst(muzzle, new Color(1f, 0.75f, 0.4f), 3.5f, 1.2f, 0.07f);
            CameraShake.Request(transform.position, stats.cameraShake);
            NoiseEvents.Emit(muzzle, stats.noiseRadius);
        }

        Vector2 FacingVector()
        {
            float rad = (_player.FacingDegrees + 90f) * Mathf.Deg2Rad;
            return new Vector2(Mathf.Cos(rad), Mathf.Sin(rad));
        }

        static Vector2 Dir(float degrees)
        {
            float rad = degrees * Mathf.Deg2Rad;
            return new Vector2(Mathf.Cos(rad), Mathf.Sin(rad));
        }

        /// <summary>Value in [-1, 1] biased toward 0 (average of two uniforms), so most shots land near the centre.</summary>
        float Gaussianish() => (float)((_rng.NextDouble() + _rng.NextDouble()) - 1.0);
    }
}
