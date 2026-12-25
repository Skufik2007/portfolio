using NUnit.Framework;
using SnowTD.World;
using UnityEngine;

namespace SnowTD.Tests
{
    public class GroundBlendTests
    {
        // 6×4 cells: left half type 0, right half type 1 (border at x = 3).
        static GroundBlend.Grid Split()
        {
            var types = new int[6 * 4];
            for (int y = 0; y < 4; y++)
            for (int x = 3; x < 6; x++) types[y * 6 + x] = 1;
            return new GroundBlend.Grid(types, 6, 4, Vector2Int.zero);
        }

        [Test]
        public void Weights_SumToOne_AndArePureInsideARegion()
        {
            var grid = Split();
            var w = new float[2];
            GroundBlend.Weights(grid, 0.6f, 2f, 0.35f, 3f, w);
            Assert.AreEqual(1f, w[0], 1e-4f, "deep inside the left region");
            GroundBlend.Weights(grid, 5.4f, 2f, 0.35f, 3f, w);
            Assert.AreEqual(1f, w[1], 1e-4f, "deep inside the right region");
            GroundBlend.Weights(grid, 3f, 1.3f, 0.35f, 3f, w);
            Assert.AreEqual(1f, w[0] + w[1], 1e-4f);
        }

        [Test]
        public void Border_IsSoft_AndWanders()
        {
            var grid = Split();
            var w = new float[2];
            int mixed = 0;
            float minCross = float.MaxValue, maxCross = float.MinValue;
            for (float y = 0.5f; y < 3.5f; y += 0.05f)
            {
                // Where does the border cross this row?
                float cross = 0f;
                for (float x = 1.5f; x < 4.5f; x += 0.01f)
                {
                    GroundBlend.Weights(grid, x, y, 0.35f, 3f, w);
                    if (w[0] > 0.1f && w[0] < 0.9f) mixed++;
                    if (cross == 0f && w[1] > 0.5f) cross = x;
                }
                minCross = Mathf.Min(minCross, cross);
                maxCross = Mathf.Max(maxCross, cross);
            }
            Assert.Greater(mixed, 0, "there is a blended band, not a hard edge");
            Assert.Greater(maxCross - minCross, 0.1f, "the border is not a straight grid line");
            Assert.Less(maxCross - minCross, 1.2f, "but it stays near the cell border");
        }

        [Test]
        public void Noise_IsDeterministicAndBounded()
        {
            for (int i = 0; i < 100; i++)
            {
                float n = GroundBlend.Noise(i * 0.37f, i * 0.73f, 5);
                Assert.That(n, Is.InRange(0f, 1f));
                Assert.AreEqual(n, GroundBlend.Noise(i * 0.37f, i * 0.73f, 5));
            }
        }
    }
}
