using NUnit.Framework;
using SnowTD.Combat;
using UnityEngine;

namespace SnowTD.Tests
{
    public sealed class BloodMathTests
    {
        [Test]
        public void EffectiveDamage_DoublesHeadshots_CapsAt100_IgnoresScratches()
        {
            Assert.AreEqual(60f, BloodMath.EffectiveDamage(30f, true));
            Assert.AreEqual(100f, BloodMath.EffectiveDamage(80f, true));
            Assert.AreEqual(0f, BloodMath.EffectiveDamage(5f, false), "at or below one particle's worth: no spray");
        }

        [Test]
        public void ParticleCount_OnePer5Damage_ScaledByMultiplier()
        {
            Assert.AreEqual(0, BloodMath.ParticleCount(0f));
            Assert.AreEqual(6, BloodMath.ParticleCount(30f));
            Assert.AreEqual(12, BloodMath.ParticleCount(30f, 2f));
        }

        [Test]
        public void TravelFactor_FullAt30Damage()
        {
            Assert.AreEqual(0.5f, BloodMath.TravelFactor(15f), 1e-5f);
            Assert.AreEqual(1f, BloodMath.TravelFactor(90f));
        }

        [Test]
        public void SkidFactor_IsFrameRateIndependent()
        {
            float oneStep = BloodMath.SkidFactor(BloodMath.SkidFlesh, 1f / 30f);
            float twoSteps = BloodMath.SkidFactor(BloodMath.SkidFlesh, 1f / 60f) * BloodMath.SkidFactor(BloodMath.SkidFlesh, 1f / 60f);
            Assert.AreEqual(oneStep, twoSteps, 1e-5f);
            Assert.AreEqual(BloodMath.SkidFlesh, BloodMath.SkidFactor(BloodMath.SkidFlesh, 1f / 60f), 1e-5f);
        }

        [Test]
        public void Arc_ZeroAtEnds_OneAtMiddle()
        {
            Assert.AreEqual(0f, BloodMath.Arc(0f));
            Assert.AreEqual(1f, BloodMath.Arc(0.5f), 1e-5f);
            Assert.AreEqual(0f, BloodMath.Arc(1f), 1e-5f);
        }

        [Test]
        public void Rotate_TurnsCounterClockwise()
        {
            var v = BloodMath.Rotate(Vector2.right, 90f);
            Assert.AreEqual(0f, v.x, 1e-5f);
            Assert.AreEqual(1f, v.y, 1e-5f);
        }

        [Test]
        public void BleedFromDamage_FullHealthHitIs200Percent()
        {
            Assert.AreEqual(2f, BloodMath.BleedFromDamage(100f, 100f), 1e-5f);
            Assert.AreEqual(0.5f, BloodMath.BleedFromDamage(25f, 100f), 1e-5f);
            Assert.AreEqual(0f, BloodMath.BleedFromDamage(-5f, 100f));
        }
    }
}
