using NUnit.Framework;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.World;

namespace SnowTD.Tests
{
    /// <summary>Curves of the stage 10 pawn animations: strikes, knock, falls, getting up, work swings.</summary>
    public class PawnMotionTests
    {
        [Test]
        public void Strike_LeansBackThenLungesPastTheStartAndSettles()
        {
            var s = PawnMotion.Melee(ZombieBody.Male);
            float back = PawnMotion.MeleeOffset(s, 1f, 10f, 0f, out float leanBack);
            Assert.That(back, Is.EqualTo(-s.Back).Within(1e-4f), "full wind-up leans back");
            Assert.Less(leanBack, 0f);
            float peak = PawnMotion.MeleeOffset(s, 0f, s.Lunge - 1e-4f, 1f, out float leanPeak);
            Assert.That(peak, Is.EqualTo(s.Reach).Within(0.01f), "the blow lands at full reach");
            Assert.Greater(leanPeak, 6f);
            float settled = PawnMotion.MeleeOffset(s, 0f, s.Lunge + s.Return + 0.01f, 1f, out _);
            Assert.That(settled, Is.EqualTo(0f).Within(1e-4f));
        }

        [Test]
        public void Strike_FirstBlowWithoutWindUp_StartsFromStanding()
        {
            var s = PawnMotion.Melee(ZombieBody.Male);
            Assert.That(PawnMotion.MeleeOffset(s, 0f, 0f, 0f, out float lean), Is.EqualTo(0f).Within(1e-4f));
            Assert.That(lean, Is.EqualTo(0f).Within(1e-4f));
        }

        [Test]
        public void HeavyZombies_WindUpLongerAndReachFurther()
        {
            var normal = PawnMotion.Melee(ZombieBody.Male);
            var hulk = PawnMotion.Melee(ZombieBody.Hulk);
            Assert.Greater(hulk.Windup, normal.Windup);
            Assert.Greater(hulk.Reach, PawnMotion.Melee(ZombieBody.Fat).Reach);
            Assert.Greater(PawnMotion.Melee(ZombieBody.Fat).Reach, normal.Reach);
        }

        [Test]
        public void Knock_GrowsWithDamage_BlastsShoveHardest()
        {
            float rifle = PawnMotion.KnockDistance(32f, DamageKind.Bullet);
            float bolt = PawnMotion.KnockDistance(95f, DamageKind.Bullet);
            Assert.Less(rifle, bolt);
            Assert.That(bolt, Is.EqualTo(0.12f).Within(1e-4f));
            Assert.Greater(PawnMotion.KnockDistance(10f, DamageKind.Explosion), bolt);
        }

        [Test]
        public void FallSlide_ShotgunAndSniperFurther_BlastFurthest()
        {
            Assert.That(PawnMotion.FallSlide(32f, false), Is.EqualTo(0.25f));
            Assert.That(PawnMotion.FallSlide(8 * 14f, false), Is.EqualTo(0.55f), "a full buckshot blast");
            Assert.That(PawnMotion.FallSlide(95f, false), Is.EqualTo(0.55f));
            Assert.That(PawnMotion.FallSlide(10f, true), Is.EqualTo(0.8f));
        }

        [Test]
        public void Fall_AcceleratesBouncesAndRests()
        {
            Assert.That(PawnMotion.FallShare(0f), Is.EqualTo(0f));
            float early = PawnMotion.FallShare(PawnMotion.FallSeconds * 0.5f);
            Assert.That(early, Is.EqualTo(0.25f).Within(1e-4f), "half the time, a quarter of the way: it speeds up");
            float bounce = PawnMotion.FallShare(PawnMotion.FallSeconds + PawnMotion.BounceSeconds * 0.5f);
            Assert.Less(bounce, 1f);
            Assert.Greater(bounce, 0.9f);
            Assert.That(PawnMotion.FallShare(5f), Is.EqualTo(1f));
        }

        [Test]
        public void Rise_GoesFromLyingToStanding()
        {
            Assert.That(PawnMotion.RiseShare(0f), Is.EqualTo(1f));
            Assert.That(PawnMotion.RiseShare(PawnMotion.RiseSeconds), Is.EqualTo(0f).Within(1e-5f));
        }

        [Test]
        public void Swing_RaisesTheToolThenBringsItDownAtTheImpact()
        {
            foreach (var tool in new[] { PawnTool.Axe, PawnTool.Hammer, PawnTool.Crowbar })
            {
                float rest = PawnMotion.SwingAngle(tool, 0f);
                float impact = PawnMotion.SwingAngle(tool, PawnMotion.SwingImpact(tool));
                float raised = float.MaxValue;
                for (float t = 0f; t < PawnMotion.SwingImpact(tool); t += 0.01f) raised = System.Math.Min(raised, PawnMotion.SwingAngle(tool, t));
                Assert.Less(raised, rest - 30f, $"{tool} is raised before the blow");
                Assert.Greater(impact, rest, $"{tool} comes down past the rest angle");
                Assert.That(PawnMotion.SwingAngle(tool, PawnMotion.SwingPeriod(tool)), Is.EqualTo(rest).Within(0.01f), $"{tool} loops");
            }
        }

        [Test]
        public void Swing_HandsHoldNoTool_ButTheBodyBobs()
        {
            Assert.That(PawnMotion.SwingAngle(PawnTool.Hands, 0.3f), Is.EqualTo(0f));
            Assert.AreNotEqual(PawnMotion.WorkLean(PawnTool.Hands, 0.2f, 0f), PawnMotion.WorkLean(PawnTool.Hands, 0.6f, 0f));
        }

        [Test]
        public void WorkLean_BackWhileRaised_ForwardOnTheBlow()
        {
            var axe = PawnTool.Axe;
            Assert.Less(PawnMotion.WorkLean(axe, 0.36f, 0f), 0f);
            Assert.Greater(PawnMotion.WorkLean(axe, PawnMotion.SwingImpact(axe), 1f), 3f);
        }

        [Test]
        public void FallingTree_AcceleratesAndLandsFlat()
        {
            Assert.Less(FallingTree.FallShare(FallingTree.FallSeconds * 0.5f), 0.5f);
            Assert.That(FallingTree.FallShare(FallingTree.FallSeconds + FallingTree.BounceSeconds + 0.1f), Is.EqualTo(1f));
        }
    }
}
