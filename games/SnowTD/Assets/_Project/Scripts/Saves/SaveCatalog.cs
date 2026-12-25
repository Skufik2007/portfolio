using System;
using SnowTD.AI;
using SnowTD.Allies;
using SnowTD.Combat;
using UnityEngine;

namespace SnowTD.Saves
{
    /// <summary>
    /// Every asset a save may name, so a build can find it again: guns, rounds, grenades, people, zombies. Lives in
    /// Resources, rebuilt by SaveContentSetup. Buildings come from the build menu's own catalog.
    /// </summary>
    public sealed class SaveCatalog : ScriptableObject
    {
        public const string ResourcePath = "SaveCatalog";

        public WeaponDefinition[] weapons = Array.Empty<WeaponDefinition>();
        public AmmoType[] ammo = Array.Empty<AmmoType>();
        public GrenadeDefinition[] grenades = Array.Empty<GrenadeDefinition>();
        public AllyDefinition[] allies = Array.Empty<AllyDefinition>();
        public ZombieDefinition[] zombies = Array.Empty<ZombieDefinition>();

        static SaveCatalog _loaded;

        public static SaveCatalog Load()
        {
            if (_loaded == null) _loaded = Resources.Load<SaveCatalog>(ResourcePath);
            return _loaded != null ? _loaded : throw new InvalidOperationException("Resources/SaveCatalog is missing: run SnowTD/Rebuild Stage Content");
        }

        public WeaponDefinition Weapon(string id) => Find(weapons, id);
        public AmmoType Ammo(string id) => Find(ammo, id);
        public GrenadeDefinition Grenade(string id) => Find(grenades, id);
        public AllyDefinition Ally(string id) => Find(allies, id);
        public ZombieDefinition Zombie(string id) => Find(zombies, id);

        static T Find<T>(T[] items, string id) where T : UnityEngine.Object
        {
            if (string.IsNullOrEmpty(id)) return null;
            foreach (var item in items) if (item != null && item.name == id) return item;
            Debug.LogWarning($"[SaveCatalog] no {typeof(T).Name} named '{id}'");
            return null;
        }

        /// <summary>The name an asset is saved under; empty for none.</summary>
        public static string Id(UnityEngine.Object asset) => asset != null ? asset.name : string.Empty;
    }
}
