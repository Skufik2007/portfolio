using UnityEngine;

namespace SnowTD.Combat
{
    /// <summary>Scene-level holder for lingering grenade effects (fire area, smoke cloud).</summary>
    public sealed class GrenadeFxLibrary : MonoBehaviour
    {
        [SerializeField] FireArea firePrefab;
        [SerializeField] SmokeCloud smokePrefab;

        public static GrenadeFxLibrary Instance { get; private set; }

        void Awake() => Instance = this;
        void OnDestroy() { if (Instance == this) Instance = null; }

        public void SpawnFire(GrenadeDefinition def, Vector2 position, GameObject source) =>
            Instantiate(firePrefab, position, Quaternion.identity).Begin(def, source);

        public void SpawnSmoke(GrenadeDefinition def, Vector2 position) =>
            Instantiate(smokePrefab, position, Quaternion.identity).Begin(def);
    }
}
