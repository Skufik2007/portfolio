using NUnit.Framework;
using SnowTD.Combat;

namespace SnowTD.Tests
{
    /// <summary>Armor check, thickness spending, flesh multiplier and chained penetration in PenetrationMath.Resolve.</summary>
    public class PenetrationMathTests
    {
        const float Retained = 0.6f, Blunt = 0.15f;

        static SurfaceProps Surface(float armor, float thickness, bool flesh = false) => new SurfaceProps(armor, thickness, flesh);

        [Test]
        public void Resolve_PowerBelowArmor_StopsRound()
        {
            var bullet = new BulletState(100f, 1f);
            var surface = Surface(2f, 0.5f);
            var result = PenetrationMath.Resolve(ref bullet, in surface, Retained, 1f, Blunt);
            Assert.IsFalse(result.Penetrated);
            Assert.IsFalse(result.PassedThrough);
        }

        [Test]
        public void Resolve_PowerBelowArmor_DealsBluntFraction()
        {
            var bullet = new BulletState(80f, 1f);
            var surface = Surface(2f, 0.5f);
            var result = PenetrationMath.Resolve(ref bullet, in surface, Retained, 1f, 0.25f);
            Assert.AreEqual(20f, result.DamageDealt, 1e-4f);
        }

        [Test]
        public void Resolve_PowerBelowArmor_ZeroesBullet()
        {
            var bullet = new BulletState(80f, 1f);
            var surface = Surface(2f, 0.5f);
            PenetrationMath.Resolve(ref bullet, in surface, Retained, 1f, Blunt);
            Assert.AreEqual(0f, bullet.Power, 1e-4f);
            Assert.AreEqual(0f, bullet.Damage, 1e-4f);
        }

        [Test]
        public void Resolve_PowerEqualsArmor_PassesThrough()
        {
            var bullet = new BulletState(100f, 5f);
            var surface = Surface(5f, 1f);
            var result = PenetrationMath.Resolve(ref bullet, in surface, Retained, 1f, Blunt);
            Assert.IsTrue(result.Penetrated);
            Assert.IsTrue(result.PassedThrough);
        }

        [Test]
        public void Resolve_PowerAboveArmor_DealsFullDamage()
        {
            var bullet = new BulletState(100f, 10f);
            var surface = Surface(5f, 3f);
            var result = PenetrationMath.Resolve(ref bullet, in surface, Retained, 1f, Blunt);
            Assert.AreEqual(100f, result.DamageDealt, 1e-4f);
        }

        [Test]
        public void Resolve_PassingThrough_SpendsThicknessFromPower()
        {
            var bullet = new BulletState(100f, 10f);
            var surface = Surface(5f, 3f);
            PenetrationMath.Resolve(ref bullet, in surface, Retained, 1f, Blunt);
            Assert.AreEqual(7f, bullet.Power, 1e-4f);
        }

        [Test]
        public void Resolve_PassingThrough_MultipliesDamageByRetained()
        {
            var bullet = new BulletState(100f, 10f);
            var surface = Surface(5f, 3f);
            PenetrationMath.Resolve(ref bullet, in surface, Retained, 1f, Blunt);
            Assert.AreEqual(60f, bullet.Damage, 1e-4f);
        }

        [Test]
        public void Resolve_ThicknessExhaustsPower_StopsWithoutPassing()
        {
            var bullet = new BulletState(100f, 4f);
            var surface = Surface(2f, 4f);
            var result = PenetrationMath.Resolve(ref bullet, in surface, Retained, 1f, Blunt);
            Assert.IsTrue(result.Penetrated);
            Assert.IsFalse(result.PassedThrough);
        }

        [Test]
        public void Resolve_ThicknessExhaustsPower_ZeroesBulletDamage()
        {
            var bullet = new BulletState(100f, 4f);
            var surface = Surface(2f, 4f);
            var result = PenetrationMath.Resolve(ref bullet, in surface, Retained, 1f, Blunt);
            Assert.AreEqual(100f, result.DamageDealt, 1e-4f);
            Assert.AreEqual(0f, bullet.Damage, 1e-4f);
        }

        [Test]
        public void Resolve_ThicknessExceedsPower_ClampsPowerToZero()
        {
            var bullet = new BulletState(100f, 3f);
            var surface = Surface(2f, 5f);
            PenetrationMath.Resolve(ref bullet, in surface, Retained, 1f, Blunt);
            Assert.AreEqual(0f, bullet.Power, 1e-4f);
        }

        [Test]
        public void Resolve_FleshUnarmored_AppliesFleshMultiplier()
        {
            var bullet = new BulletState(50f, 5f);
            var surface = Surface(0f, 1f, true);
            var result = PenetrationMath.Resolve(ref bullet, in surface, Retained, 2f, Blunt);
            Assert.AreEqual(100f, result.DamageDealt, 1e-4f);
        }

        [Test]
        public void Resolve_FleshWithArmor_IgnoresFleshMultiplier()
        {
            var bullet = new BulletState(50f, 5f);
            var surface = Surface(1f, 1f, true);
            var result = PenetrationMath.Resolve(ref bullet, in surface, Retained, 2f, Blunt);
            Assert.AreEqual(50f, result.DamageDealt, 1e-4f);
        }

        [Test]
        public void Resolve_NonFleshUnarmored_IgnoresFleshMultiplier()
        {
            var bullet = new BulletState(50f, 5f);
            var surface = Surface(0f, 1f, false);
            var result = PenetrationMath.Resolve(ref bullet, in surface, Retained, 2f, Blunt);
            Assert.AreEqual(50f, result.DamageDealt, 1e-4f);
        }

        [Test]
        public void Resolve_ChainThroughTwoFleshTargets_LosesDamageEachTime()
        {
            var bullet = new BulletState(100f, 10f);
            var firstTarget = Surface(0f, 1f, true);
            var secondTarget = Surface(0f, 1f, true);

            var first = PenetrationMath.Resolve(ref bullet, in firstTarget, 0.5f, 1f, Blunt);
            var second = PenetrationMath.Resolve(ref bullet, in secondTarget, 0.5f, 1f, Blunt);

            Assert.AreEqual(100f, first.DamageDealt, 1e-4f);
            Assert.AreEqual(50f, second.DamageDealt, 1e-4f);
            Assert.AreEqual(25f, bullet.Damage, 1e-4f);
            Assert.IsTrue(second.PassedThrough);
        }
    }
}
