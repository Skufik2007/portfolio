using System.IO;
using System.Linq;
using SnowTD.AI;
using SnowTD.Allies;
using SnowTD.Combat;
using SnowTD.Saves;
using UnityEditor;
using UnityEngine;

namespace SnowTD.EditorTools
{
    /// <summary>Stage 12b: the list of assets a saved run may name, in Resources so a player build finds them.</summary>
    public static class SaveContentSetup
    {
        public const string CatalogPath = "Assets/_Project/Resources/" + SaveCatalog.ResourcePath + ".asset";

        [MenuItem("SnowTD/Rebuild Save Catalog")]
        public static void CreateCatalog()
        {
            Directory.CreateDirectory(Path.GetDirectoryName(CatalogPath));
            var catalog = AssetDatabase.LoadAssetAtPath<SaveCatalog>(CatalogPath);
            if (catalog == null)
            {
                catalog = ScriptableObject.CreateInstance<SaveCatalog>();
                AssetDatabase.CreateAsset(catalog, CatalogPath);
            }
            catalog.weapons = All<WeaponDefinition>();
            catalog.ammo = All<AmmoType>();
            catalog.grenades = All<GrenadeDefinition>();
            catalog.allies = All<AllyDefinition>();
            catalog.zombies = All<ZombieDefinition>();
            EditorUtility.SetDirty(catalog);
            AssetDatabase.SaveAssets();
            Debug.Log($"[SaveContentSetup] {catalog.weapons.Length} guns, {catalog.ammo.Length} rounds, {catalog.grenades.Length} grenades, " +
                      $"{catalog.allies.Length} people, {catalog.zombies.Length} zombies");
        }

        static T[] All<T>() where T : ScriptableObject =>
            AssetDatabase.FindAssets($"t:{typeof(T).Name}", new[] { "Assets/_Project/Data" })
                .Select(AssetDatabase.GUIDToAssetPath).OrderBy(p => p, System.StringComparer.Ordinal)
                .Select(AssetDatabase.LoadAssetAtPath<T>).Where(a => a != null).ToArray();
    }
}
