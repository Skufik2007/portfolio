using System;
using SnowTD.Economy;
using UnityEngine;
using UnityEngine.Tilemaps;

namespace SnowTD.Building
{
    public enum BuildCategory { Walls, Defense, Traps, Light, Base }

    /// <summary>
    /// One thing the player can build: wall tiles go onto the wall tilemap, everything else is a prefab with a
    /// <see cref="Structure"/> (or a turret). Costs, build time and health are data; the catalog lists what is offered.
    /// </summary>
    [CreateAssetMenu(menuName = "SnowTD/Building/Buildable", fileName = "Buildable")]
    public sealed class BuildableDefinition : ScriptableObject
    {
        public string displayName = "Постройка";
        [TextArea] public string description = "";
        public BuildCategory category;
        public Sprite icon;
        public ResourceAmount[] cost = Array.Empty<ResourceAmount>();
        [Tooltip("Seconds of the hero holding F next to the blueprint.")]
        [Min(0.1f)] public float buildSeconds = 2f;
        public Vector2Int footprint = Vector2Int.one;
        public bool rotatable;
        [Tooltip("Lights the base campfire: allowed only while there is no base; the rest of the base is built around it.")]
        public bool foundsBase;

        [Header("What gets built")]
        [Tooltip("Wall tile placed on the wall tilemap (leave empty for prefab buildings).")]
        public TileBase wallTile;
        public GameObject prefab;

        [Header("Upkeep")]
        [Tooltip("Share of the build cost spent to repair from zero to full health.")]
        [Range(0f, 1f)] public float repairCostFraction = 0.5f;
        [Tooltip("Share of the build cost returned when demolished or when its wreck is cleared.")]
        [Range(0f, 1f)] public float refundFraction = 0.5f;

        public bool IsWall => wallTile != null;
    }
}
