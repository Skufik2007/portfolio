using NUnit.Framework;
using SnowTD.Combat;
using UnityEngine;

namespace SnowTD.Tests
{
    /// <summary>Visual recoil spring and the flight of spent casings.</summary>
    public class ShootingMotionTests
    {
        static float Peak(ref RecoilSpring s, float seconds)
        {
            float peak = 0f;
            for (float t = 0f; t < seconds; t += 1f / 60f) { s.Step(1f / 60f); peak = Mathf.Max(peak, s.Value); }
            return peak;
        }

        [Test]
        public void Recoil_OneShot_KicksToAboutOne_AndSettlesQuickly()
        {
            var s = new RecoilSpring();
            s.Kick();
            float peak = Peak(ref s, 0.1f);
            Assert.That(peak, Is.InRange(0.8f, 1.3f));
            Peak(ref s, 0.3f);
            Assert.IsTrue(s.AtRest, $"should be back at rest after 0.4 s, value {s.Value}");
        }

        [Test]
        public void Recoil_BarelyOvershoots()
        {
            var s = new RecoilSpring();
            s.Kick();
            float low = 0f;
            for (int i = 0; i < 60; i++) { s.Step(1f / 60f); low = Mathf.Min(low, s.Value); }
            Assert.That(low, Is.GreaterThan(-0.05f), "the weapon should not swing forward past the hand");
        }

        [Test]
        public void Recoil_AutoFire_IsCapped()
        {
            var s = new RecoilSpring();
            float peak = 0f;
            for (int i = 0; i < 30; i++) { s.Kick(); s.Step(0.07f); peak = Mathf.Max(peak, s.Value); }
            Assert.That(peak, Is.LessThanOrEqualTo(RecoilSpring.Max));
        }

        [Test]
        public void Recoil_LowFrameRate_StaysStable()
        {
            var s = new RecoilSpring();
            s.Kick();
            for (int i = 0; i < 10; i++) s.Step(0.1f);
            Assert.IsTrue(s.AtRest, $"value {s.Value}");
        }

        [Test]
        public void Casing_FallsBouncesTwice_AndLiesStill()
        {
            var b = new CasingBody { Ground = Vector2.zero, Height = 0.4f, Velocity = new Vector2(0.5f, 0f), VerticalSpeed = 0.6f, Spin = 900f };
            float t = 0f;
            while (!b.Resting && t < 5f) { CasingMath.Step(ref b, 1f / 60f); t += 1f / 60f; }
            Assert.IsTrue(b.Resting, "should come to rest");
            Assert.That(t, Is.LessThan(1.5f), "a casing should settle within a moment");
            Assert.AreEqual(0f, b.Height);
            Assert.That(b.Bounces, Is.InRange(1, CasingMath.MaxBounces));
            Assert.That(b.Ground.x, Is.InRange(0.1f, 0.6f), "flies a short way to the side");

            var rest = b.Ground;
            CasingMath.Step(ref b, 1f);
            Assert.AreEqual(rest, b.Ground, "a resting casing does not move");
        }

        [Test]
        public void Casing_SlowTouchdown_SettlesWithoutBouncing()
        {
            var b = new CasingBody { Height = 0.001f, VerticalSpeed = -0.05f };
            for (int i = 0; i < 30 && !b.Resting; i++) CasingMath.Step(ref b, 1f / 60f);
            Assert.IsTrue(b.Resting);
            Assert.AreEqual(0, b.Bounces);
        }
    }
}
