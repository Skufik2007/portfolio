using NUnit.Framework;
using SnowTD.Economy;

namespace SnowTD.Tests
{
    public class CarryTests
    {
        [Test]
        public void Weight_LimitsWhatFits()
        {
            var c = new Carry(10f);
            Assert.AreEqual(10, c.Room(ResourceType.Wood));
            Assert.AreEqual(200, c.Room(ResourceType.Ammo), "rounds are light");
            Assert.AreEqual(8, c.Add(ResourceType.Wood, 8));
            Assert.AreEqual(4, c.Room(ResourceType.Food), "half-weight items: 2 weight left = 4 units");
            Assert.AreEqual(2, c.Add(ResourceType.Scrap, 5), "only two more heavy units fit");
            Assert.IsTrue(c.IsFull);
        }

        [Test]
        public void Deposit_EmptiesIntoTheBank()
        {
            var c = new Carry(12f);
            c.Add(ResourceType.Wood, 5);
            c.Add(ResourceType.Ammo, 20);
            var bank = new ResourceBank();
            Assert.AreEqual(25, c.DepositAll(bank));
            Assert.AreEqual(5, bank.Get(ResourceType.Wood));
            Assert.AreEqual(20, bank.Get(ResourceType.Ammo));
            Assert.IsTrue(c.IsEmpty);
            Assert.AreEqual(string.Empty, c.Describe());
        }
    }
}
