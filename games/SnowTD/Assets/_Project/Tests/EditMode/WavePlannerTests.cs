using System;
using System.Collections.Generic;
using NUnit.Framework;
using SnowTD.Waves;

namespace SnowTD.Tests
{
    /// <summary>Budget, adaptation and seeded night planning of the wave director.</summary>
    public class WavePlannerTests
    {
        const float NightSeconds = 100f;

        static WaveRules Rules() => new WaveRules
        {
            BaseBudget = 20f,
            BudgetPerNight = 10f,
            FinalNightMultiplier = 1.5f,
            WavesPerNight = 3,
            MinDirections = 2,
            MaxDirections = 4,
            MaxPerWave = 60,
            WaveShape = new[] { 0.2f, 0.3f, 0.5f },
            LeadIn = 0.1f,
            Tail = 0.1f,
        };

        // Index 0 walker, 1 runner, 2 fat (from night 2), 3 screamer.
        static List<WaveEntry> Entries() => new List<WaveEntry>
        {
            new WaveEntry(1f, 10f, 1, false),
            new WaveEntry(2f, 4f, 1, false),
            new WaveEntry(5f, 2f, 2, true),
            new WaveEntry(4f, 1f, 1, true),
        };

        static NightPlan PlanWith(WaveRules r, int night, bool finalNight = false, int seed = 5) =>
            WavePlanner.Plan(r, Entries(), night, finalNight, NightSeconds, 1f, 1f, 1f, 1f, new System.Random(seed));

        static NightPlan PlanNight(int night, bool finalNight = false, int seed = 5) =>
            PlanWith(Rules(), night, finalNight, seed);

        static float Spent(WavePlan wave)
        {
            var entries = Entries();
            float total = 0f;
            foreach (int i in wave.Spawns) total += entries[i].Cost;
            return total;
        }

        [Test]
        public void Budget_FirstNight_IsBaseBudget()
        {
            Assert.AreEqual(20f, WavePlanner.Budget(Rules(), 1, false, 1f, 1f, 1f), 1e-4f);
        }

        [Test]
        public void Budget_LaterNight_GrowsByBudgetPerNight()
        {
            Assert.AreEqual(40f, WavePlanner.Budget(Rules(), 3, false, 1f, 1f, 1f), 1e-4f);
        }

        [Test]
        public void Budget_Modifiers_MultiplyDifficultyLocationAndAdapt()
        {
            // Night 2 = 30, times 2 * 0.5 * 1.5.
            Assert.AreEqual(45f, WavePlanner.Budget(Rules(), 2, false, 2f, 0.5f, 1.5f), 1e-4f);
        }

        [Test]
        public void Budget_FinalNight_AppliesFinalNightMultiplier()
        {
            Assert.AreEqual(45f, WavePlanner.Budget(Rules(), 2, true, 1f, 1f, 1f), 1e-4f);
        }

        [Test]
        public void Budget_NegativeDifficulty_ClampsToZero()
        {
            Assert.AreEqual(0f, WavePlanner.Budget(Rules(), 2, false, -1f, 1f, 1f), 1e-4f);
        }

        [Test]
        public void Adapt_LowPlayerHealth_EasesOff()
        {
            float bias;
            float adapt = WavePlanner.Adapt(0.3f, 1f, out bias);

            Assert.AreEqual(0.75f, adapt, 1e-4f);
            Assert.Less(bias, 1f);
        }

        [Test]
        public void Adapt_LowCoreHealth_EasesOff()
        {
            float bias;
            float adapt = WavePlanner.Adapt(1f, 0.2f, out bias);

            Assert.AreEqual(0.75f, adapt, 1e-4f);
            Assert.Less(bias, 1f);
        }

        [Test]
        public void Adapt_BothHealthy_PushesHarderWithSpecials()
        {
            float bias;
            float adapt = WavePlanner.Adapt(1f, 0.95f, out bias);

            Assert.AreEqual(1.15f, adapt, 1e-4f);
            Assert.Greater(bias, 1f);
        }

        [Test]
        public void Adapt_Middling_IsNeutral()
        {
            float bias;
            float adapt = WavePlanner.Adapt(0.6f, 0.95f, out bias);

            Assert.AreEqual(1f, adapt, 1e-4f);
            Assert.AreEqual(1f, bias, 1e-4f);
        }

        [Test]
        public void Plan_NightOne_HasWavesPerNightWaves()
        {
            Assert.AreEqual(3, PlanNight(1).Waves.Count);
        }

        [Test]
        public void Plan_FinalNight_AddsOneExtraWave()
        {
            Assert.AreEqual(4, PlanNight(2, true).Waves.Count);
        }

        [TestCase(1, 2)]
        [TestCase(2, 3)]
        [TestCase(3, 4)]
        [TestCase(9, 4)]
        public void Plan_NightNumber_SetsDirectionCount(int night, int expected)
        {
            Assert.AreEqual(expected, PlanNight(night).Directions.Count);
        }

        [Test]
        public void Plan_Directions_AreDistinct()
        {
            var plan = PlanNight(4);
            Assert.AreEqual(plan.Directions.Count, new HashSet<Compass>(plan.Directions).Count);
        }

        [Test]
        public void Plan_WaveDirection_IsOneOfPlanDirections()
        {
            var plan = PlanNight(3, true);
            foreach (var wave in plan.Waves)
                Assert.Contains(wave.Direction, plan.Directions);
        }

        [Test]
        public void Plan_StartTimes_AscendingWithinNight()
        {
            var plan = PlanNight(3, true);
            float previous = 0f;
            foreach (var wave in plan.Waves)
            {
                Assert.GreaterOrEqual(wave.StartTime, 0f);
                Assert.LessOrEqual(wave.StartTime, NightSeconds);
                Assert.GreaterOrEqual(wave.StartTime, previous);
                previous = wave.StartTime;
            }
        }

        [Test]
        public void Plan_StartTimes_SpreadAcrossActiveWindow()
        {
            var plan = PlanNight(2);
            Assert.AreEqual(10f, plan.Waves[0].StartTime, 1e-4f);
            Assert.AreEqual(90f, plan.Waves[plan.Waves.Count - 1].StartTime, 1e-4f);
        }

        [Test]
        public void Plan_WaveSpend_NeverExceedsWaveBudget()
        {
            for (int seed = 1; seed <= 20; seed++)
            {
                var plan = PlanNight(4, true, seed);
                foreach (var wave in plan.Waves)
                    Assert.LessOrEqual(Spent(wave), wave.Budget + 1e-4f, $"seed {seed}");
            }
        }

        [Test]
        public void Plan_WaveBudgets_FollowShapeBuildUpToPeak()
        {
            var plan = PlanNight(2);
            Assert.AreEqual(30f, plan.Budget, 1e-4f);
            Assert.AreEqual(6f, plan.Waves[0].Budget, 1e-3f);
            Assert.AreEqual(9f, plan.Waves[1].Budget, 1e-3f);
            Assert.AreEqual(15f, plan.Waves[2].Budget, 1e-3f);
        }

        [Test]
        public void Plan_Night1_NeverBuysFat()
        {
            int totalSpawns = 0;
            for (int seed = 1; seed <= 50; seed++)
            {
                var plan = PlanNight(1, false, seed);
                foreach (var wave in plan.Waves)
                {
                    totalSpawns += wave.Spawns.Count;
                    Assert.IsFalse(wave.Spawns.Contains(2), $"fat bought on night 1, seed {seed}");
                }
            }
            Assert.Greater(totalSpawns, 0);
        }

        [Test]
        public void Plan_SameSeed_ProducesIdenticalSpawns()
        {
            var a = PlanNight(3, true, 5);
            var b = PlanNight(3, true, 5);

            CollectionAssert.AreEqual(a.Directions, b.Directions);
            Assert.AreEqual(a.Waves.Count, b.Waves.Count);
            for (int i = 0; i < a.Waves.Count; i++)
            {
                Assert.AreEqual(a.Waves[i].Direction, b.Waves[i].Direction);
                CollectionAssert.AreEqual(a.Waves[i].Spawns, b.Waves[i].Spawns);
            }
        }

        [Test]
        public void Plan_MaxPerWave_CapsSpawnCount()
        {
            var r = Rules();
            r.MaxPerWave = 3;
            r.BaseBudget = 1000f;

            var plan = PlanWith(r, 2);

            foreach (var wave in plan.Waves)
                Assert.AreEqual(3, wave.Spawns.Count);
        }
    }
}
