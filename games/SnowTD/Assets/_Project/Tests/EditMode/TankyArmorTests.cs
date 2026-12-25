using NUnit.Framework;
using SnowTD.AI;

namespace SnowTD.Tests
{
    public class TankyArmorTests
    {
        static TankyArmor Fresh()
        {
            var a = new TankyArmor();
            a.Reset(300f, 150f, 400f);
            return a;
        }

        [Test]
        public void Shield_StopsEverythingFromTheFront_UntilItBreaks()
        {
            var a = Fresh();
            Assert.AreEqual(0f, a.Absorb(BodyPart.Head, true, 100f, 0.85f));
            Assert.AreEqual(300f, a.Shield, 1e-3f);
            Assert.AreEqual(50f, a.Absorb(BodyPart.Torso, true, 350f, 0.85f), 1e-3f, "overflow passes once the shield is gone");
            Assert.AreEqual(-1, a.ShieldWear);
        }

        [Test]
        public void HelmetAndSuit_CoverHeadAndTorso_LegsAreBare()
        {
            var a = Fresh();
            Assert.AreEqual(0f, a.Absorb(BodyPart.Head, false, 100f, 0.85f), "helmet");
            Assert.AreEqual(15f, a.Absorb(BodyPart.Torso, false, 100f, 0.85f), 1e-3f, "suit soaks 85%");
            Assert.AreEqual(100f, a.Absorb(BodyPart.Legs, false, 100f, 0.85f), "no leg armour");
        }

        [Test]
        public void Wear_GoesThroughFiveStates()
        {
            Assert.AreEqual(0, TankyArmor.Wear(100f, 100f));
            Assert.AreEqual(2, TankyArmor.Wear(50f, 100f));
            Assert.AreEqual(4, TankyArmor.Wear(1f, 100f));
            Assert.AreEqual(-1, TankyArmor.Wear(0f, 100f));
        }

        [Test]
        public void Blast_BattersEveryPiece()
        {
            var a = Fresh();
            float through = a.AbsorbBlast(100f);
            Assert.Less(a.Shield, 400f);
            Assert.Less(a.Helmet, 150f);
            Assert.Less(a.Suit, 300f);
            Assert.AreEqual(50f, through, 1e-3f);
        }
    }
}
