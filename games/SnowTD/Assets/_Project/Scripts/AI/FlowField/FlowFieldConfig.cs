using UnityEngine;

namespace SnowTD.AI
{
    [CreateAssetMenu(menuName = "SnowTD/AI/Flow Field Config", fileName = "FlowFieldConfig")]
    public sealed class FlowFieldConfig : ScriptableObject
    {
        [Tooltip("Extra path cost per point of wall health; higher = zombies prefer longer detours over breaking walls.")]
        [Min(0f)] public float breakCostPerHealth = 0.1f;
        [Tooltip("Radius used to detect static obstacles (trees, crates) in each cell.")]
        [Range(0.05f, 0.5f)] public float obstacleProbeRadius = 0.3f;
        [Tooltip("Minimum seconds between rebuilds of the field that follows the player.")]
        [Min(0.02f)] public float playerFieldInterval = 0.2f;
        [Tooltip("How many fields toward noise sources are cached at once.")]
        [Range(1, 32)] public int maxNoiseFields = 6;
    }
}
