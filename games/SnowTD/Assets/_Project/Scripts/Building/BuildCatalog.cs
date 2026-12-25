using System;
using UnityEngine;

namespace SnowTD.Building
{
    /// <summary>What the build menu offers, in display order.</summary>
    [CreateAssetMenu(menuName = "SnowTD/Building/Build Catalog", fileName = "BuildCatalog")]
    public sealed class BuildCatalog : ScriptableObject
    {
        public BuildableDefinition[] items = Array.Empty<BuildableDefinition>();

        public static string CategoryName(BuildCategory c) => c switch
        {
            BuildCategory.Walls => "Стены",
            BuildCategory.Defense => "Оборона",
            BuildCategory.Traps => "Ловушки",
            BuildCategory.Light => "Свет и энергия",
            _ => "База",
        };
    }
}
