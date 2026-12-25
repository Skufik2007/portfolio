using System;
using SnowTD.AI;
using UnityEngine;

namespace SnowTD.Waves
{
    public enum Difficulty { Easy, Survival, Nightmare }

    [CreateAssetMenu(menuName = "SnowTD/Waves/Wave Director Config", fileName = "WaveDirectorConfig")]
    public sealed class WaveDirectorConfig : ScriptableObject
    {
        [Serializable]
        public struct Entry
        {
            public ZombieDefinition type;
            [Min(0.1f)] public float cost;
            [Min(0f)] public float weight;
            [Min(1)] public int minNight;
            [Tooltip("Special infected get a bias when the defence is cruising and are held back when it is struggling.")]
            public bool special;
        }

        public Entry[] entries = Array.Empty<Entry>();

        [Header("Threat budget")]
        [Min(0f)] public float baseBudget = 30f;
        [Min(0f)] public float budgetPerNight = 11f;
        [Min(1f)] public float finalNightMultiplier = 1.6f;
        [Min(0.1f)] public float locationMultiplier = 1f;
        public Difficulty difficulty = Difficulty.Survival;
        [Min(0.1f)] public float easyMultiplier = 0.7f;
        [Min(0.1f)] public float nightmareMultiplier = 1.5f;

        [Header("Pacing")]
        [Min(1)] public int wavesPerNight = 3;
        [Tooltip("Relative size of consecutive waves: build-up → peak.")]
        public float[] waveShape = { 0.22f, 0.33f, 0.45f };
        [Range(0f, 0.5f)] public float leadIn = 0.08f;
        [Range(0f, 0.5f)] public float tail = 0.25f;
        [Range(1, 4)] public int minDirections = 2;
        [Range(1, 4)] public int maxDirections = 4;
        [Min(1)] public int maxPerWave = 80;

        [Header("Arrival")]
        [Tooltip("Seconds of warning before a wave arrives (edge indicator + notification).")]
        [Min(0f)] public float warningSeconds = 12f;
        [Tooltip("A wave trickles in over this many seconds instead of popping in at once.")]
        [Min(0f)] public float arrivalSeconds = 6f;
        [Tooltip("Tiles from the map edge where a wave forms.")]
        [Min(1)] public int edgeBand = 3;
        [Tooltip("Half-width of the stretch of edge one wave arrives along, as a fraction of the map side.")]
        [Range(0.05f, 0.5f)] public float frontHalfWidth = 0.2f;

        [Header("Rules")]
        [Tooltip("Easy difficulty: the first time the hero falls they get up again at the core.")]
        public bool secondLifeOnEasy = true;

        public float DifficultyMultiplier => difficulty switch
        {
            Difficulty.Easy => easyMultiplier,
            Difficulty.Nightmare => nightmareMultiplier,
            _ => 1f,
        };

        public WaveRules Rules => new WaveRules
        {
            BaseBudget = baseBudget, BudgetPerNight = budgetPerNight, FinalNightMultiplier = finalNightMultiplier,
            WavesPerNight = wavesPerNight, MinDirections = minDirections, MaxDirections = maxDirections,
            MaxPerWave = maxPerWave, WaveShape = waveShape, LeadIn = leadIn, Tail = tail,
        };
    }
}
