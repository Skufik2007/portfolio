using System;
using NUnit.Framework;
using SnowTD.Characters;

namespace SnowTD.Tests
{
    /// <summary>Drain, regen delay, exhaustion lock and lump spending of the stamina model.</summary>
    public class StaminaModelTests
    {
        const float Max = 100f, Drain = 20f, Regen = 10f, Delay = 1f, Restart = 25f;

        static StaminaModel Create() => new StaminaModel(Max, Drain, Regen, Delay, Restart);

        [Test]
        public void New_StartsFull()
        {
            var s = Create();
            Assert.AreEqual(Max, s.Current);
            Assert.AreEqual(1f, s.Normalized);
            Assert.IsFalse(s.IsExhausted);
        }

        [Test]
        public void Tick_Sprinting_DrainsByRate()
        {
            var s = Create();
            Assert.IsTrue(s.Tick(0.5f, true));
            Assert.AreEqual(Max - Drain * 0.5f, s.Current, 1e-4f);
        }

        [Test]
        public void Tick_BeforeDelay_DoesNotRegen_AfterDelay_Regens()
        {
            var s = Create();
            s.Tick(1f, true);
            float drained = s.Current;
            s.Tick(0.5f, false);
            Assert.AreEqual(drained, s.Current, 1e-4f);
            s.Tick(0.5f, false);
            Assert.Greater(s.Current, drained);
        }

        [Test]
        public void Tick_LongRest_NeverExceedsMax()
        {
            var s = Create();
            s.Tick(1f, true);
            for (int i = 0; i < 100; i++) s.Tick(1f, false);
            Assert.AreEqual(Max, s.Current);
        }

        [Test]
        public void Tick_DrainedToZero_ExhaustsAndBlocksSprint()
        {
            var s = Create();
            s.Tick(Max / Drain, true);
            Assert.AreEqual(0f, s.Current, 1e-4f);
            Assert.IsTrue(s.IsExhausted);
            Assert.IsFalse(s.Tick(0.1f, true));
        }

        [Test]
        public void Tick_RecoveredToThreshold_ClearsExhaustion()
        {
            var s = Create();
            s.Tick(Max / Drain, true);
            s.Tick(Delay, false);
            s.Tick(Restart / Regen + 0.1f, false);
            Assert.IsTrue(s.Tick(0.01f, true));
            Assert.IsFalse(s.IsExhausted);
        }

        [Test]
        public void TrySpend_EnoughStamina_SpendsAndSucceeds()
        {
            var s = Create();
            Assert.IsTrue(s.TrySpend(30f));
            Assert.AreEqual(70f, s.Current, 1e-4f);
        }

        [Test]
        public void TrySpend_NotEnoughOrNegative_Fails()
        {
            var s = Create();
            Assert.IsFalse(s.TrySpend(Max + 1f));
            Assert.IsFalse(s.TrySpend(-5f));
            Assert.AreEqual(Max, s.Current);
        }

        [Test]
        public void Constructor_NonPositiveMax_Throws()
        {
            Assert.Throws<ArgumentOutOfRangeException>(() => new StaminaModel(0f, Drain, Regen, Delay, Restart));
        }
    }
}
