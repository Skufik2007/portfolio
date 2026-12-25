using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.Allies
{
    /// <summary>
    /// The squad: spawns the starting survivors at the base, recruits new ones up to the squad limit (spec §8.1),
    /// spawns radio squads, and credits zombie kills to the ally that fired the last shot.
    /// </summary>
    public sealed class AllyRoster : MonoBehaviour
    {
        [SerializeField] Ally prefab;
        [SerializeField] AllyDefinition[] startingSurvivors = System.Array.Empty<AllyDefinition>();
        [Tooltip("Permanent survivors in the squad at most (radio squads do not count).")]
        [SerializeField, Min(1)] int maxSquad = 5;
        [SerializeField] Transform spawnCenter;

        public static AllyRoster Instance { get; private set; }
        public int MaxSquad => maxSquad;

        public int SquadCount
        {
            get
            {
                int n = 0;
                foreach (var a in Ally.All) if (!a.IsTemporary && !a.IsDead) n++;
                return n;
            }
        }

        void Awake() => Instance = this;
        void OnDestroy() { if (Instance == this) Instance = null; }

        void Start()
        {
            Vector2 c = spawnCenter != null ? (Vector2)spawnCenter.position : (Vector2)transform.position;
            for (int i = 0; i < startingSurvivors.Length && !SnowTD.Saves.SaveSystem.Restoring; i++) // a saved squad comes back by itself
                Recruit(startingSurvivors[i], c + new Vector2(-1.5f + i * 1.5f, -1.2f));
            if (ZombieManager.Instance != null) ZombieManager.Instance.Killed += OnKilled;
        }

        void OnDisable()
        {
            if (ZombieManager.Instance != null) ZombieManager.Instance.Killed -= OnKilled;
        }

        /// <summary>Adds a permanent survivor if the squad has room.</summary>
        public Ally Recruit(AllyDefinition def, Vector2 position)
        {
            if (def == null || SquadCount >= maxSquad) return null;
            var ally = Spawn(def, position, -1f, null);
            // On the journey a survivor arrives with the gun they carried out of the last location.
            if (Location.Active && SnowTD.Combat.Arsenal.AllyCarried.TryGetValue(def.name, out var carried)) ally.Arm(carried);
            Notifications.Post($"В отряде: {def.displayName} ({AllyDefinition.SkillName(def.skill)})", NoticeKind.Good);
            return ally;
        }

        /// <summary>Spawns a temporary radio-squad member that leaves through <paramref name="exit"/> after its time.</summary>
        public Ally SpawnTemporary(AllyDefinition def, Vector2 position, float seconds, Vector2 exit) => Spawn(def, position, seconds, exit);

        /// <summary>A permanent survivor from a saved run: no greeting, no squad limit.</summary>
        public Ally SpawnSaved(AllyDefinition def, Vector2 position) => Spawn(def, position, -1f, null);

        Ally Spawn(AllyDefinition def, Vector2 position, float seconds, Vector2? exit)
        {
            var ally = Instantiate(prefab, position, Quaternion.identity);
            ally.Init(def, seconds, exit);
            return ally;
        }

        void OnKilled(Zombie z)
        {
            if (z.LastAttacker != null && z.LastAttacker.TryGetComponent(out Ally ally) && !ally.IsDead) ally.AddKill();
        }
    }
}
