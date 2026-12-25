using NUnit.Framework;
using SnowTD.AI;

namespace SnowTD.Tests
{
    /// <summary>Body-part hit selection: lateral and facing effects on head odds, and zero-weight edge cases.</summary>
    public class BodyPartModelTests
    {
        static readonly BodyPartWeights Weights = new BodyPartWeights(0.2f, 0.6f, 0.2f);

        static int CountHeads(BodyPartWeights w, float lateral, float facingDot)
        {
            int heads = 0;
            for (int i = 0; i < 1000; i++)
            {
                if (BodyPartModel.Pick(w, lateral, facingDot, i / 1000f) == BodyPart.Head) heads++;
            }
            return heads;
        }

        [Test]
        public void Pick_FrontalCentreShot_RollZeroReturnsHead()
        {
            Assert.AreEqual(BodyPart.Head, BodyPartModel.Pick(Weights, 0f, 1f, 0f));
        }

        [Test]
        public void Pick_FrontalCentreShot_RollNearOneReturnsLegs()
        {
            Assert.AreEqual(BodyPart.Legs, BodyPartModel.Pick(Weights, 0f, 1f, 0.9999f));
        }

        [Test]
        public void Pick_GrazingHit_NeverReturnsHead()
        {
            for (int i = 0; i < 100; i++)
            {
                Assert.AreNotEqual(BodyPart.Head, BodyPartModel.Pick(Weights, 1f, 1f, i / 100f));
            }
        }

        [Test]
        public void Pick_FrontalShot_HeadChanceHigherThanShotFromBehind()
        {
            int frontal = CountHeads(Weights, 0f, 1f);
            int behind = CountHeads(Weights, 0f, -1f);

            Assert.Greater(frontal, behind);
        }

        [Test]
        public void Pick_AllWeightsZero_ReturnsTorso()
        {
            var zero = new BodyPartWeights(0f, 0f, 0f);
            for (int i = 0; i < 10; i++)
            {
                Assert.AreEqual(BodyPart.Torso, BodyPartModel.Pick(zero, 0.5f, 0f, i / 10f));
            }
        }

        [Test]
        public void Pick_LegsWeightZero_NeverReturnsLegs()
        {
            var noLegs = new BodyPartWeights(0.2f, 0.6f, 0f);
            for (int i = 0; i < 1000; i++)
            {
                Assert.AreNotEqual(BodyPart.Legs, BodyPartModel.Pick(noLegs, 0.5f, 0f, i / 1000f));
            }
        }
    }
}
