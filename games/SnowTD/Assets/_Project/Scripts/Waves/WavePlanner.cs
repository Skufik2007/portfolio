using System;
using System.Collections.Generic;

namespace SnowTD.Waves
{
    public enum Compass { North, East, South, West }

    /// <summary>One zombie type the director can buy with threat budget.</summary>
    public readonly struct WaveEntry
    {
        public readonly float Cost;
        public readonly float Weight;
        public readonly int MinNight;
        public readonly bool Special;

        public WaveEntry(float cost, float weight, int minNight, bool special)
        {
            Cost = cost;
            Weight = weight;
            MinNight = minNight;
            Special = special;
        }
    }

    /// <summary>Numbers that shape a night. Mirrors <see cref="WaveDirectorConfig"/> so planning stays pure.</summary>
    public struct WaveRules
    {
        public float BaseBudget;
        public float BudgetPerNight;
        public float FinalNightMultiplier;
        public int WavesPerNight;
        public int MinDirections;
        public int MaxDirections;
        public int MaxPerWave;
        /// <summary>Relative size of each wave inside a night (build-up → peak). Cycled if there are more waves.</summary>
        public float[] WaveShape;
        /// <summary>Fraction of the night before the first wave and after the last one.</summary>
        public float LeadIn;
        public float Tail;
    }

    public sealed class WavePlan
    {
        public Compass Direction;
        public float StartTime;
        public float Budget;
        public readonly List<int> Spawns = new List<int>();
    }

    public sealed class NightPlan
    {
        public int Night;
        public float Budget;
        public readonly List<WavePlan> Waves = new List<WavePlan>();
        public readonly List<Compass> Directions = new List<Compass>();
    }

    /// <summary>
    /// Wave director maths: threat budget grows with the night number, difficulty and location; each wave buys zombies
    /// by weight within its share of the budget, comes from one of the night's 2–4 directions, and waves are spaced
    /// build-up → peak with breathers in between. Pure C#: deterministic for a given seed.
    /// </summary>
    public static class WavePlanner
    {
        public static float Budget(in WaveRules r, int night, bool finalNight, float difficulty, float location, float adapt) =>
            Math.Max(0f, (r.BaseBudget + r.BudgetPerNight * Math.Max(0, night - 1)) * difficulty * location * adapt *
                         (finalNight ? r.FinalNightMultiplier : 1f));

        /// <summary>
        /// Director's read of how the defence is going: struggling (low health or core) → ease off,
        /// cruising (both healthy) → push harder and favour specials.
        /// </summary>
        public static float Adapt(float playerHealth01, float coreHealth01, out float specialBias)
        {
            float worst = Math.Min(playerHealth01, coreHealth01);
            if (worst < 0.4f) { specialBias = 0.6f; return 0.75f; }
            if (playerHealth01 > 0.9f && coreHealth01 > 0.9f) { specialBias = 1.8f; return 1.15f; }
            specialBias = 1f;
            return 1f;
        }

        public static NightPlan Plan(in WaveRules r, IReadOnlyList<WaveEntry> entries, int night, bool finalNight,
            float nightSeconds, float difficulty, float location, float adapt, float specialBias, Random rng)
        {
            var plan = new NightPlan { Night = night, Budget = Budget(r, night, finalNight, difficulty, location, adapt) };

            int dirs = Math.Clamp(Math.Min(r.MaxDirections, r.MinDirections + night - 1), 1, 4);
            var pool = new List<Compass> { Compass.North, Compass.East, Compass.South, Compass.West };
            for (int i = 0; i < dirs; i++)
            {
                int k = rng.Next(pool.Count);
                plan.Directions.Add(pool[k]);
                pool.RemoveAt(k);
            }

            int waves = Math.Max(1, r.WavesPerNight + (finalNight ? 1 : 0));
            float[] shape = r.WaveShape != null && r.WaveShape.Length > 0 ? r.WaveShape : new[] { 1f };
            float shapeSum = 0f;
            for (int i = 0; i < waves; i++) shapeSum += shape[i % shape.Length];

            float active = Math.Max(0f, 1f - r.LeadIn - r.Tail);
            for (int i = 0; i < waves; i++)
            {
                var wave = new WavePlan
                {
                    Direction = plan.Directions[i % plan.Directions.Count],
                    StartTime = nightSeconds * (r.LeadIn + active * (waves == 1 ? 0f : (float)i / (waves - 1))),
                    Budget = plan.Budget * shape[i % shape.Length] / shapeSum,
                };
                Buy(wave, entries, night, specialBias, r.MaxPerWave, rng);
                plan.Waves.Add(wave);
            }
            return plan;
        }

        static void Buy(WavePlan wave, IReadOnlyList<WaveEntry> entries, int night, float specialBias, int maxCount, Random rng)
        {
            float left = wave.Budget;
            var affordable = new List<int>();
            while (wave.Spawns.Count < maxCount)
            {
                affordable.Clear();
                float total = 0f;
                for (int i = 0; i < entries.Count; i++)
                {
                    var e = entries[i];
                    if (e.Cost <= 0f || e.Cost > left || e.MinNight > night || e.Weight <= 0f) continue;
                    affordable.Add(i);
                    total += WeightOf(e, specialBias);
                }
                if (affordable.Count == 0) break;

                double roll = rng.NextDouble() * total;
                int pick = affordable[affordable.Count - 1];
                foreach (int i in affordable)
                {
                    roll -= WeightOf(entries[i], specialBias);
                    if (roll <= 0) { pick = i; break; }
                }
                wave.Spawns.Add(pick);
                left -= entries[pick].Cost;
            }
        }

        static float WeightOf(in WaveEntry e, float specialBias) => e.Weight * (e.Special ? specialBias : 1f);

        public static string Name(Compass c) => c switch
        {
            Compass.North => "Север",
            Compass.East => "Восток",
            Compass.South => "Юг",
            _ => "Запад",
        };
    }
}
