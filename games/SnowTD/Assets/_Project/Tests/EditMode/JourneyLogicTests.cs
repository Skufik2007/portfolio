using System.Collections.Generic;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Economy;
using SnowTD.Waves;
using SnowTD.World;
using UnityEngine;
using Compass = SnowTD.Waves.Compass;

namespace SnowTD.Tests
{
    /// <summary>Stage 9 rules without a scene: wave edges of the arena, the night edge look, day packs, caravan packing.</summary>
    public class JourneyLogicTests
    {
        [Test]
        public void WaveAnchor_SitsInsideTheEdgeBandOfTheArea()
        {
            var a = new RectInt(-32, -91, 64, 64);
            Assert.AreEqual(new Vector2(0f, -28.5f), WaveGeometry.Anchor(a, Compass.North, 0.5f, 1.5f));
            Assert.AreEqual(new Vector2(-30.5f, -91f), WaveGeometry.Anchor(a, Compass.West, 0f, 1.5f));
        }

        [Test]
        public void WaveFront_FollowsTheSideItArrivesOn()
        {
            var a = new RectInt(0, 0, 64, 40);
            Assert.AreEqual(64, WaveGeometry.SideLength(a, Compass.North));
            Assert.AreEqual(40, WaveGeometry.SideLength(a, Compass.East));
        }

        [Test]
        public void NightEdge_IsStablePerNight_AndUsesBothLooks()
        {
            Assert.AreEqual(NightEdge.Pick(5), NightEdge.Pick(5));
            bool fog = false, snow = false;
            for (int n = 1; n <= 12; n++) { if (NightEdge.Pick(n) == NightEdgeKind.Fog) fog = true; else snow = true; }
            Assert.IsTrue(fog && snow);
        }

        [Test]
        public void DayPack_IsOneToTen()
        {
            var rng = new System.Random(1);
            for (int i = 0; i < 5000; i++)
            {
                int s = DayPackPlanner.GroupSize(rng);
                Assert.GreaterOrEqual(s, 1);
                Assert.LessOrEqual(s, 10);
            }
        }

        [Test]
        public void DayPack_IsMostlySmall()
        {
            var rng = new System.Random(2);
            int small = 0;
            for (int i = 0; i < 5000; i++) if (DayPackPlanner.GroupSize(rng) <= 3) small++;
            Assert.Greater(small, 2300);
            Assert.Less(small, 3200);
        }

        [Test]
        public void DayPack_DelayStaysInRange()
        {
            var rng = new System.Random(3);
            for (int i = 0; i < 1000; i++)
            {
                float d = DayPackPlanner.NextDelay(rng, 40f, 80f);
                Assert.GreaterOrEqual(d, 40f);
                Assert.Less(d, 80f);
            }
        }

        static Dictionary<ResourceType, int> Stock(params (ResourceType t, int n)[] items)
        {
            var d = new Dictionary<ResourceType, int>();
            foreach (var (t, n) in items) d[t] = n;
            return d;
        }

        [Test]
        public void Caravan_CapacityIsPeopleTimesLoad() => Assert.AreEqual(90f, CaravanPacker.Capacity(3, 30f));

        [Test]
        public void Caravan_TakesEverything_WhenItFits()
        {
            var taken = CaravanPacker.Pack(Stock((ResourceType.Wood, 10), (ResourceType.Ammo, 100)), 30f);
            Assert.AreEqual(10, taken[ResourceType.Wood]);
            Assert.AreEqual(100, taken[ResourceType.Ammo]);
        }

        [Test]
        public void Caravan_PacksByPriority_MedicineBeforeWood()
        {
            var taken = CaravanPacker.Pack(Stock((ResourceType.Wood, 50), (ResourceType.Medicine, 10)), 20f);
            Assert.AreEqual(10, taken[ResourceType.Medicine]);
            Assert.AreEqual(15, taken[ResourceType.Wood]);
        }

        [Test]
        public void Caravan_NeverExceedsCapacity()
        {
            var taken = CaravanPacker.Pack(Stock((ResourceType.Scrap, 999), (ResourceType.Food, 999), (ResourceType.Ammo, 9999)), 60f);
            float w = 0f;
            foreach (var kv in taken) w += kv.Value * Carry.UnitWeight(kv.Key);
            Assert.LessOrEqual(w, 60f + 1e-3f);
            Assert.Greater(w, 59f, "and fills it");
        }
    }
}
