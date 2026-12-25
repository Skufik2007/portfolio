using NUnit.Framework;
using SnowTD.Defense;
using UnityEngine;

namespace SnowTD.Tests
{
    public sealed class TurretMathTests
    {
        [Test]
        public void Lead_StationaryTarget_AimsAtTarget()
        {
            var aim = TurretMath.Lead(Vector2.zero, new Vector2(10f, 0f), Vector2.zero, 50f);
            Assert.That(Vector2.Distance(aim, new Vector2(10f, 0f)), Is.LessThan(1e-4f));
        }

        [Test]
        public void Lead_CrossingTarget_ProjectileMeetsTarget()
        {
            Vector2 shooter = Vector2.zero, target = new Vector2(20f, 0f), velocity = new Vector2(0f, 3f);
            const float speed = 40f;
            var aim = TurretMath.Lead(shooter, target, velocity, speed);
            float t = aim.magnitude / speed;
            Assert.That(Vector2.Distance(target + velocity * t, aim), Is.LessThan(0.01f));
            Assert.That(aim.y, Is.GreaterThan(0f));
        }

        [Test]
        public void Lead_TargetFasterThanRoundAndFleeing_FallsBackToPosition()
        {
            var target = new Vector2(10f, 0f);
            var aim = TurretMath.Lead(Vector2.zero, target, new Vector2(20f, 0f), 5f);
            Assert.That(aim, Is.EqualTo(target));
        }

        [Test]
        public void Predict_UsesFlightTime()
        {
            Assert.That(TurretMath.Predict(new Vector2(1f, 1f), new Vector2(2f, 0f), 1.5f), Is.EqualTo(new Vector2(4f, 1f)));
        }

        [Test]
        public void InRange_RespectsMinimumAndMaximum()
        {
            Assert.That(TurretMath.InRange(4f, 3f, 10f), Is.False);  // 2 < min 3
            Assert.That(TurretMath.InRange(25f, 3f, 10f), Is.True);  // 5
            Assert.That(TurretMath.InRange(121f, 3f, 10f), Is.False); // 11 > max
        }

        [Test]
        public void AngleAndDirection_RoundTrip()
        {
            var d = TurretMath.Direction(135f);
            Assert.That(TurretMath.AngleOf(d), Is.EqualTo(135f).Within(1e-3f));
        }
    }
}
