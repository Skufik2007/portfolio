using System.Collections.Generic;
using SnowTD.Combat;
using SnowTD.Core;
using UnityEngine;
using UnityEngine.InputSystem;

namespace SnowTD.Characters
{
    /// <summary>G throws the selected grenade at the cursor; the mouse wheel cycles grenade types (in direct control — otherwise it zooms).</summary>
    [RequireComponent(typeof(PlayerController))]
    public sealed class PlayerGrenades : MonoBehaviour
    {
        [SerializeField] LoadoutConfig loadout;
        [SerializeField] InputActionAsset actions;
        [SerializeField] GrenadeProjectile grenadePrefab;
        [SerializeField, Min(0f)] float throwCooldown = 0.8f;

        PlayerController _player;
        InputAction _throw, _cycle;
        readonly List<GrenadeDefinition> _types = new List<GrenadeDefinition>();
        readonly Dictionary<GrenadeDefinition, int> _counts = new Dictionary<GrenadeDefinition, int>();
        float _cooldown;

        public int SelectedIndex { get; private set; }
        /// <summary>Thrown so far.</summary>
        public int Thrown { get; private set; }
        public GrenadeDefinition Selected => _types.Count > 0 ? _types[SelectedIndex] : null;
        public int Count(GrenadeDefinition type) => type != null && _counts.TryGetValue(type, out int n) ? n : 0;

        void Awake()
        {
            _player = GetComponent<PlayerController>();
            var map = actions.FindActionMap(InputDefinition.PlayerMap, true);
            _throw = map.FindAction(InputDefinition.Grenade, true);
            _cycle = map.FindAction(InputDefinition.GrenadeCycle, true);
            foreach (var stack in loadout.grenades)
                if (stack.type != null && !_types.Contains(stack.type)) _types.Add(stack.type);
            RefillFromLoadout();
        }

        public void RefillFromLoadout()
        {
            foreach (var stack in loadout.grenades)
                if (stack.type != null) _counts[stack.type] = Mathf.Max(Count(stack.type), stack.count);
        }

        /// <summary>Tops frag grenades and Molotovs up to the loadout from the base's crafted stock; returns how many were taken.</summary>
        public int RefillFrom(SnowTD.Economy.ResourceBank bank)
        {
            int taken = 0;
            foreach (var stack in loadout.grenades)
            {
                if (stack.type == null) continue;
                var resource = stack.type.kind switch
                {
                    GrenadeKind.Frag => SnowTD.Economy.ResourceType.Grenades,
                    GrenadeKind.Incendiary => SnowTD.Economy.ResourceType.Molotovs,
                    _ => (SnowTD.Economy.ResourceType?)null,
                };
                int missing = stack.count - Count(stack.type);
                if (resource == null || missing <= 0) continue;
                int got = bank.Take(resource.Value, missing);
                _counts[stack.type] = Count(stack.type) + got;
                taken += got;
            }
            return taken;
        }

        public void Capture(SnowTD.Saves.HeroSave save)
        {
            foreach (var type in _types) save.grenades.Add(new SnowTD.Saves.CountSave(type.name, Count(type)));
            save.grenade = SelectedIndex;
        }

        public void Restore(SnowTD.Saves.HeroSave save, SnowTD.Saves.SaveCatalog catalog)
        {
            foreach (var stack in save.grenades)
            {
                var type = catalog.Grenade(stack.id);
                if (type == null) continue;
                if (!_types.Contains(type)) _types.Add(type);
                _counts[type] = Mathf.Max(0, stack.count);
            }
            SelectedIndex = Mathf.Clamp(save.grenade, 0, Mathf.Max(0, _types.Count - 1));
        }

        void Update()
        {
            if (Time.deltaTime <= 0f) return;
            if (_cooldown > 0f) _cooldown -= Time.deltaTime;

            float scroll = _cycle.ReadValue<Vector2>().y;
            if (_player.DirectControl && _types.Count > 1 && Mathf.Abs(scroll) > 0.01f)
                SelectedIndex = (SelectedIndex + (scroll > 0f ? -1 : 1) + _types.Count) % _types.Count;

            if (_throw.WasPressedThisFrame() && !SnowTD.Core.InputFocus.WorldBlocked) TryThrow();
        }

        void TryThrow()
        {
            var type = Selected;
            if (type == null || _cooldown > 0f || Count(type) <= 0) return;

            Vector2 origin = _player.ViewOrigin;
            Vector2 toTarget = _player.CursorPoint - origin;
            if (toTarget.sqrMagnitude < 0.01f) return;
            Vector2 dir = toTarget.normalized;

            // Spawn just in front of the hero but never on the far side of a wall.
            Vector2 spawn = origin + dir * 0.45f;
            var block = Physics2D.Linecast(transform.position, spawn, Layers.ObstaclesMask);
            if (block.collider != null) spawn = block.point - dir * 0.15f;

            var grenade = Instantiate(grenadePrefab, spawn, Quaternion.identity);
            grenade.Launch(type, dir, toTarget.magnitude, gameObject);
            _counts[type] = Count(type) - 1;
            Thrown++;
            _cooldown = throwCooldown;
        }
    }
}
