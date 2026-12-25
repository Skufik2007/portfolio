using NUnit.Framework;
using SnowTD.World;
using UnityEngine;

namespace SnowTD.Tests
{
    /// <summary>The overlap test behind shadow culling: which casters a light's circle reaches.</summary>
    public class ShadowCullingTests
    {
        static readonly Rect Box = Rect.MinMaxRect(0f, 0f, 2f, 1f);

        [Test]
        public void CircleInsideOrOverRect_Touches()
        {
            Assert.IsTrue(ShadowCulling.CircleTouchesRect(new Vector2(1f, 0.5f), 0.1f, Box), "centre inside");
            Assert.IsTrue(ShadowCulling.CircleTouchesRect(new Vector2(-1f, 0.5f), 1.01f, Box), "reaches the left edge");
            Assert.IsTrue(ShadowCulling.CircleTouchesRect(new Vector2(1f, 3f), 2f, Box), "edges touching count");
        }

        [Test]
        public void CircleNearACorner_UsesTrueDistance()
        {
            // The corner (2, 1) is sqrt(2) ≈ 1.414 away from (3, 2): a box test would say yes at radius 1.1.
            Assert.IsFalse(ShadowCulling.CircleTouchesRect(new Vector2(3f, 2f), 1.1f, Box));
            Assert.IsTrue(ShadowCulling.CircleTouchesRect(new Vector2(3f, 2f), 1.42f, Box));
        }

        [Test]
        public void FarCircle_DoesNotTouch()
        {
            Assert.IsFalse(ShadowCulling.CircleTouchesRect(new Vector2(30f, 0f), 10f, Box));
        }
    }
}
