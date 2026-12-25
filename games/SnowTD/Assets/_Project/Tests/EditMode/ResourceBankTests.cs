using System.Collections.Generic;
using NUnit.Framework;
using SnowTD.Economy;

namespace SnowTD.Tests
{
    /// <summary>Stock changes, affordability, all-or-nothing spending, refunds and cost labels of the resource bank.</summary>
    public class ResourceBankTests
    {
        static List<ResourceAmount> Costs(params ResourceAmount[] items) => new List<ResourceAmount>(items);

        [Test]
        public void Add_Amount_IncreasesStock()
        {
            var bank = new ResourceBank();
            bank.Add(ResourceType.Wood, 5);
            bank.Add(ResourceType.Wood, 3);
            Assert.AreEqual(8, bank.Get(ResourceType.Wood));
        }

        [Test]
        public void Add_Amount_FiresChangedOnce()
        {
            var bank = new ResourceBank();
            int changes = 0;
            bank.Changed += () => changes++;
            bank.Add(ResourceType.Scrap, 4);
            Assert.AreEqual(1, changes);
        }

        [Test]
        public void Add_NonPositiveAmount_IsIgnoredSilently()
        {
            var bank = new ResourceBank();
            int changes = 0;
            bank.Changed += () => changes++;
            bank.Add(ResourceType.Fuel, 0);
            bank.Add(ResourceType.Fuel, -3);
            Assert.AreEqual(0, bank.Get(ResourceType.Fuel));
            Assert.AreEqual(0, changes);
        }

        [Test]
        public void CanAfford_EnoughStock_ReturnsTrue()
        {
            var bank = new ResourceBank();
            bank.Add(ResourceType.Wood, 5);
            Assert.IsTrue(bank.CanAfford(Costs(new ResourceAmount(ResourceType.Wood, 5))));
        }

        [Test]
        public void CanAfford_NotEnoughStock_ReturnsFalse()
        {
            var bank = new ResourceBank();
            bank.Add(ResourceType.Wood, 4);
            Assert.IsFalse(bank.CanAfford(Costs(new ResourceAmount(ResourceType.Wood, 5))));
        }

        [Test]
        public void CanAfford_DuplicateEntries_SumsPerType()
        {
            var bank = new ResourceBank();
            bank.Add(ResourceType.Wood, 5);
            var costs = Costs(
                new ResourceAmount(ResourceType.Wood, 3),
                new ResourceAmount(ResourceType.Wood, 3));
            Assert.IsFalse(bank.CanAfford(costs));
        }

        [Test]
        public void CanAfford_NullOrEmptyCosts_ReturnsTrue()
        {
            var bank = new ResourceBank();
            Assert.IsTrue(bank.CanAfford(null));
            Assert.IsTrue(bank.CanAfford(Costs()));
        }

        [Test]
        public void TrySpend_NotAffordable_ChangesNothing()
        {
            var bank = new ResourceBank();
            bank.Add(ResourceType.Wood, 5);
            bank.Add(ResourceType.Scrap, 0);
            int changes = 0;
            bank.Changed += () => changes++;
            var costs = Costs(
                new ResourceAmount(ResourceType.Wood, 3),
                new ResourceAmount(ResourceType.Scrap, 1));

            Assert.IsFalse(bank.TrySpend(costs));
            Assert.AreEqual(5, bank.Get(ResourceType.Wood));
            Assert.AreEqual(0, bank.Get(ResourceType.Scrap));
            Assert.AreEqual(0, changes);
        }

        [Test]
        public void TrySpend_Affordable_SubtractsAndFiresChangedOnce()
        {
            var bank = new ResourceBank();
            bank.Add(ResourceType.Wood, 10);
            bank.Add(ResourceType.Scrap, 6);
            int changes = 0;
            bank.Changed += () => changes++;
            var costs = Costs(
                new ResourceAmount(ResourceType.Wood, 4),
                new ResourceAmount(ResourceType.Scrap, 2));

            Assert.IsTrue(bank.TrySpend(costs));
            Assert.AreEqual(6, bank.Get(ResourceType.Wood));
            Assert.AreEqual(4, bank.Get(ResourceType.Scrap));
            Assert.AreEqual(1, changes);
        }

        [Test]
        public void TrySpend_NullOrEmptyCosts_ReturnsTrueWithoutChange()
        {
            var bank = new ResourceBank();
            bank.Add(ResourceType.Food, 2);
            int changes = 0;
            bank.Changed += () => changes++;

            Assert.IsTrue(bank.TrySpend(null));
            Assert.IsTrue(bank.TrySpend(Costs()));
            Assert.AreEqual(2, bank.Get(ResourceType.Food));
            Assert.AreEqual(0, changes);
        }

        [Test]
        public void Take_MoreThanAvailable_TakesOnlyAvailable()
        {
            var bank = new ResourceBank();
            bank.Add(ResourceType.Ammo, 7);
            Assert.AreEqual(7, bank.Take(ResourceType.Ammo, 20));
            Assert.AreEqual(0, bank.Get(ResourceType.Ammo));
        }

        [Test]
        public void Take_LessThanAvailable_TakesRequested()
        {
            var bank = new ResourceBank();
            bank.Add(ResourceType.Ammo, 7);
            Assert.AreEqual(3, bank.Take(ResourceType.Ammo, 3));
            Assert.AreEqual(4, bank.Get(ResourceType.Ammo));
        }

        [Test]
        public void Take_EmptyStock_ReturnsZeroSilently()
        {
            var bank = new ResourceBank();
            int changes = 0;
            bank.Changed += () => changes++;
            Assert.AreEqual(0, bank.Take(ResourceType.Medicine, 5));
            Assert.AreEqual(0, changes);
        }

        [Test]
        public void Take_NegativeRequest_TakesNothing()
        {
            var bank = new ResourceBank();
            bank.Add(ResourceType.Powder, 4);
            Assert.AreEqual(0, bank.Take(ResourceType.Powder, -2));
            Assert.AreEqual(4, bank.Get(ResourceType.Powder));
        }

        [Test]
        public void Add_RefundFraction_FloorsPerEntry()
        {
            var bank = new ResourceBank();
            int changes = 0;
            bank.Changed += () => changes++;
            var costs = Costs(
                new ResourceAmount(ResourceType.Wood, 5),
                new ResourceAmount(ResourceType.Scrap, 3));

            bank.Add(costs, 0.5f);

            Assert.AreEqual(2, bank.Get(ResourceType.Wood));
            Assert.AreEqual(1, bank.Get(ResourceType.Scrap));
            Assert.AreEqual(1, changes);
        }

        [Test]
        public void Add_RefundFractionRoundsEntriesToZero_SkipsThemSilently()
        {
            var bank = new ResourceBank();
            int changes = 0;
            bank.Changed += () => changes++;

            bank.Add(Costs(new ResourceAmount(ResourceType.Wood, 1)), 0.5f);

            Assert.AreEqual(0, bank.Get(ResourceType.Wood));
            Assert.AreEqual(0, changes);
        }

        [Test]
        public void Join_MultipleCosts_FormatsWithMiddleDot()
        {
            var costs = Costs(
                new ResourceAmount(ResourceType.Wood, 4),
                new ResourceAmount(ResourceType.Scrap, 2));
            Assert.AreEqual("Дерево 4 · Металл 2", ResourceNames.Join(costs));
        }

        [Test]
        public void Join_EmptyOrNull_ReturnsFree()
        {
            Assert.AreEqual("бесплатно", ResourceNames.Join(Costs()));
            Assert.AreEqual("бесплатно", ResourceNames.Join(null));
        }
    }
}
