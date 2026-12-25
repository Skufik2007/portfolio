using System;
using NUnit.Framework;
using SnowTD.Combat;

namespace SnowTD.Tests
{
    /// <summary>Bloom, aim/crouch/sprint spread, recoil recovery, and grenade launch, falloff and flight time math.</summary>
    public class SpreadAndGrenadeTests
    {
        static WeaponStats MakeStats() => new WeaponStats
        {
            baseSpread = 2.5f,
            moveSpreadAdd = 3f,
            sprintSpreadAdd = 9f,
            aimSpreadMultiplier = 0.45f,
            crouchSpreadMultiplier = 0.75f,
            bloomPerShot = 1.2f,
            bloomMax = 8f,
            bloomRecoveryPerSecond = 10f,
            recoilKick = 1.5f,
            recoilRecoveryPerSecond = 12f,
        };

        [Test]
        public void OnShot_Repeated_IncreasesBloomPerShot()
        {
            var model = new SpreadModel(MakeStats());
            model.OnShot(0f);
            model.OnShot(0f);
            Assert.AreEqual(2.4f, model.Bloom, 1e-4f);
        }

        [Test]
        public void OnShot_ManyShots_BloomCapsAtMax()
        {
            var model = new SpreadModel(MakeStats());
            for (int i = 0; i < 20; i++) model.OnShot(0f);
            Assert.AreEqual(8f, model.Bloom, 1e-4f);
        }

        [Test]
        public void Tick_Bloom_RecoversPerSecond()
        {
            var model = new SpreadModel(MakeStats());
            for (int i = 0; i < 10; i++) model.OnShot(0f);
            model.Tick(0.5f);
            Assert.AreEqual(3f, model.Bloom, 1e-4f);
        }

        [Test]
        public void Tick_BloomLongRest_NeverNegative()
        {
            var model = new SpreadModel(MakeStats());
            model.OnShot(0f);
            model.Tick(10f);
            Assert.AreEqual(0f, model.Bloom, 1e-4f);
        }

        [Test]
        public void Current_Aiming_MultipliesByAimMultiplier()
        {
            var model = new SpreadModel(MakeStats());
            Assert.AreEqual(2.5f * 0.45f, model.Current(0f, false, false, true), 1e-4f);
        }

        [Test]
        public void Current_Crouching_MultipliesByCrouchMultiplier()
        {
            var model = new SpreadModel(MakeStats());
            Assert.AreEqual(2.5f * 0.75f, model.Current(0f, false, true, false), 1e-4f);
        }

        [Test]
        public void Current_AimingAndCrouching_MultiplyTogether()
        {
            var model = new SpreadModel(MakeStats());
            Assert.AreEqual(2.5f * 0.45f * 0.75f, model.Current(0f, false, true, true), 1e-4f);
        }

        [Test]
        public void Current_Sprinting_AddsSprintSpreadAdd()
        {
            var model = new SpreadModel(MakeStats());
            Assert.AreEqual(2.5f + 9f, model.Current(0f, true, false, false), 1e-4f);
        }

        [Test]
        public void Current_WithBloom_AddsBloom()
        {
            var model = new SpreadModel(MakeStats());
            model.OnShot(0f);
            Assert.AreEqual(2.5f + 1.2f, model.Current(0f, false, false, false), 1e-4f);
        }

        [Test]
        public void OnShot_PositiveSide_KicksRecoilByHalfRecoilKick()
        {
            var model = new SpreadModel(MakeStats());
            model.OnShot(0.5f);
            Assert.AreEqual(0.75f, model.RecoilAngle, 1e-4f);
        }

        [Test]
        public void OnShot_NegativeSide_KicksOppositeDirection()
        {
            var model = new SpreadModel(MakeStats());
            model.OnShot(-1f);
            Assert.AreEqual(-1.5f, model.RecoilAngle, 1e-4f);
        }

        [Test]
        public void OnShot_ManyShots_RecoilCapsAtSixKicks()
        {
            var model = new SpreadModel(MakeStats());
            for (int i = 0; i < 20; i++) model.OnShot(1f);
            Assert.AreEqual(9f, model.RecoilAngle, 1e-4f);
        }

        [Test]
        public void Tick_RecoilAngle_RecoversToExactlyZero()
        {
            var model = new SpreadModel(MakeStats());
            model.OnShot(1f);
            model.Tick(1f);
            Assert.AreEqual(0f, model.RecoilAngle, 1e-4f);
        }

        [Test]
        public void LaunchSpeed_ValidInput_IsDistanceTimesDamping()
        {
            Assert.AreEqual(20f, GrenadeMath.LaunchSpeed(10f, 2f), 1e-4f);
        }

        [Test]
        public void LaunchSpeed_NegativeDistance_ClampsToZero()
        {
            Assert.AreEqual(0f, GrenadeMath.LaunchSpeed(-5f, 2f), 1e-4f);
        }

        [Test]
        public void Falloff_InsideCore_ReturnsFullDamage()
        {
            Assert.AreEqual(100f, GrenadeMath.Falloff(100f, 2f, 10f), 1e-4f);
        }

        [Test]
        public void Falloff_AtRadius_ReturnsZero()
        {
            Assert.AreEqual(0f, GrenadeMath.Falloff(100f, 10f, 10f), 1e-4f);
        }

        [Test]
        public void Falloff_BeyondRadius_ReturnsZero()
        {
            Assert.AreEqual(0f, GrenadeMath.Falloff(100f, 15f, 10f), 1e-4f);
        }

        [Test]
        public void Falloff_HalfwayBetweenCoreAndEdge_ReturnsHalfDamage()
        {
            // core = 3, edge = 10, midpoint = 6.5 -> 100 * (1 - (6.5 - 3) / (10 - 3)) = 50
            Assert.AreEqual(50f, GrenadeMath.Falloff(100f, 6.5f, 10f), 1e-4f);
        }

        [Test]
        public void FlightTime_ValidDamping_IsPositive()
        {
            float time = GrenadeMath.FlightTime(2f);
            Assert.Greater(time, 0f);
            Assert.AreEqual((float)Math.Log(20.0) / 2f, time, 1e-4f);
        }
    }
}
