using System.Collections.Generic;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Research;
using UnityEngine;

namespace SnowTD.World
{
    public enum CacheKind { WeaponCase, Stash }

    /// <summary>
    /// Something worth finding in a house: an army gun case (a gun and some rounds for it) or a small safe with a
    /// blueprint. The hero opens it by holding F for a few seconds — prying the case with the crowbar, working the
    /// safe by hand — and the noise carries. A found gun goes into a free slot or to the squad's arsenal.
    /// </summary>
    public sealed class LootCache : MonoBehaviour, IWorkTarget
    {
        static readonly List<LootCache> AllList = new List<LootCache>();

        [SerializeField] CacheKind kind;
        [SerializeField] WeaponDefinition weapon;
        [SerializeField] AmmoType ammo;
        [SerializeField, Min(0)] int ammoCount;
        [Tooltip("Research node whose blueprint lies inside (stash).")]
        [SerializeField] string blueprint;
        [SerializeField, Min(0.1f)] float seconds = 3f;
        [SerializeField, Min(0f)] float noiseRadius = 8f;
        [SerializeField] SpriteRenderer art;

        float _work, _noiseTimer;

        public static IReadOnlyList<LootCache> All => AllList;
        public CacheKind Kind => kind;
        public WeaponDefinition Weapon => weapon;
        public string Blueprint => blueprint;
        public bool IsOpen { get; private set; }
        public Vector2 Position => transform.position;
        public float Progress01 => Mathf.Clamp01(_work / seconds);
        public PawnTool Tool => kind == CacheKind.WeaponCase ? PawnTool.Crowbar : PawnTool.Hands;
        public string Label => kind == CacheKind.WeaponCase ? "оружейный ящик" : "тайник";

        void OnEnable() => AllList.Add(this);
        void OnDisable() => AllList.Remove(this);

        /// <summary>Sets the contents (editor setup, map generator, tests).</summary>
        public void Configure(CacheKind cacheKind, WeaponDefinition gun, AmmoType rounds, int roundCount, string blueprintNode, SpriteRenderer sprite = null)
        {
            kind = cacheKind;
            weapon = gun;
            ammo = rounds;
            ammoCount = roundCount;
            blueprint = blueprintNode;
            if (sprite != null) art = sprite;
        }

        /// <summary>Nearest unopened cache within <paramref name="radius"/>.</summary>
        public static LootCache Nearest(Vector2 from, float radius)
        {
            LootCache best = null;
            float bestD = radius * radius;
            foreach (var c in AllList)
            {
                if (c.IsOpen) continue;
                float d = (c.Position - from).sqrMagnitude;
                if (d < bestD) { bestD = d; best = c; }
            }
            return best;
        }

        /// <summary>Seconds of the hero's work; opens the cache for <paramref name="opener"/> when done (returns true).</summary>
        public bool Work(float dt, GameObject opener)
        {
            if (IsOpen) return false;
            _work += dt;
            _noiseTimer -= dt;
            if (_noiseTimer <= 0f) { _noiseTimer = 2f; NoiseEvents.Emit(Position, noiseRadius); }
            if (_work < seconds) return false;
            Open(opener);
            return true;
        }

        void Open(GameObject opener)
        {
            RestoreOpen();
            var hero = opener != null ? opener.GetComponent<PlayerWeapons>() : null;
            if (ammo != null && ammoCount > 0 && hero != null) hero.Ammo.Add(ammo, ammoCount); // before the gun, so it loads
            if (weapon != null)
            {
                bool inHand = hero != null ? hero.Found(weapon) : StoreOnly(weapon);
                Notifications.Post(inHand ? $"Найдено: {weapon.displayName} — в руках" : $"Найдено: {weapon.displayName} — в арсенал отряда (V)", NoticeKind.Good);
            }
            if (!string.IsNullOrEmpty(blueprint))
            {
                Workshop.Current.AddBlueprint(blueprint);
                var node = TechTree.Node(blueprint);
                Notifications.Post($"Найден чертёж: {(node != null ? node.Name : blueprint)}. Исследовать на верстаке (K)", NoticeKind.Good);
            }
            if (weapon == null && string.IsNullOrEmpty(blueprint)) Notifications.Post($"{char.ToUpper(Label[0])}{Label.Substring(1)} пуст");
        }

        /// <summary>Open and empty; the loot went to whoever opened it.</summary>
        public void RestoreOpen()
        {
            IsOpen = true;
            if (art != null) art.color = new Color(0.6f, 0.6f, 0.6f, 1f);
        }

        static bool StoreOnly(WeaponDefinition gun)
        {
            Arsenal.Store(gun);
            return false;
        }

        public void Struck(Vector2 from)
        {
            if (art != null) HitShake.Jolt(art.transform, kind == CacheKind.WeaponCase ? 0.02f : 0.01f);
        }
    }
}
