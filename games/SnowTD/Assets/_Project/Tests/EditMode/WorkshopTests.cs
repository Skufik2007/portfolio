using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using SnowTD.Building;
using SnowTD.Economy;
using SnowTD.Research;
using UnityEditor;

namespace SnowTD.Tests
{
    /// <summary>Stage 11: the research tree, the bench's one-job-at-a-time work, crafting queue, costs and refunds.</summary>
    public class WorkshopTests
    {
        static ResourceBank Rich()
        {
            var bank = new ResourceBank();
            foreach (ResourceType t in System.Enum.GetValues(typeof(ResourceType))) bank.Add(t, 500);
            return bank;
        }

        [Test]
        public void Tree_IdsUnique_ParentsAndRecipesExist()
        {
            var ids = TechTree.Nodes.Select(n => n.Id).ToList();
            Assert.AreEqual(ids.Count, ids.Distinct().Count());
            foreach (var n in TechTree.Nodes)
            {
                if (n.Parent != null) Assert.IsNotNull(TechTree.Node(n.Parent), n.Id);
                if (n.Recipe != null) Assert.IsNotNull(TechTree.Recipe(n.Recipe), n.Id);
                Assert.Greater(n.Seconds, 0f);
            }
            foreach (var r in TechTree.Recipes)
                if (r.RequiresTech != null) Assert.AreEqual(r.Id, TechTree.Node(r.RequiresTech).Recipe, $"{r.Id} is opened by its node");
        }

        [Test]
        public void Tree_BuildablesExistInTheCatalog_AndTheStartSetStaysOpen()
        {
            var catalog = AssetDatabase.LoadAssetAtPath<BuildCatalog>("Assets/_Project/Data/Building/BuildCatalog.asset");
            Assert.IsNotNull(catalog);
            var names = new HashSet<string>(catalog.items.Where(i => i != null).Select(i => i.name));
            foreach (var n in TechTree.Nodes)
                foreach (var b in n.Buildables) Assert.IsTrue(names.Contains(b), $"{n.Id} opens unknown {b}");
            foreach (var open in new[] { "Build_CampCore", "Build_Stockpile", "Build_Workbench", "Build_WallWood", "Build_Door", "Build_Sandbags", "Build_Spikes", "Build_TurretMG" })
                Assert.IsNull(TechTree.NodeFor(open), $"{open} is known from the start");
        }

        [Test]
        public void Research_PaysOnStart_RefundsOnCancel()
        {
            var shop = new Workshop();
            var bank = Rich();
            var metal = TechTree.Node("metal");
            int comp = bank.Get(ResourceType.Components);
            Assert.IsTrue(shop.StartResearch(metal, bank));
            Assert.AreEqual(comp - 5, bank.Get(ResourceType.Components));
            Assert.AreEqual(TechState.Active, shop.StateOf(metal));
            shop.CancelResearch(bank);
            Assert.AreEqual(comp, bank.Get(ResourceType.Components));
            Assert.IsNull(shop.Active);
        }

        [Test]
        public void Research_NeedsParent_Blueprint_FreeBench_AndResources()
        {
            var shop = new Workshop();
            var bank = Rich();
            Assert.AreEqual(TechState.Locked, shop.StateOf(TechTree.Node("wire")));
            Assert.IsFalse(shop.StartResearch(TechTree.Node("wire"), bank));
            shop.Grant("tshot");
            Assert.AreEqual(TechState.NeedsBlueprint, shop.StateOf(TechTree.Node("tsnip")));
            shop.AddBlueprint("tsnip");
            Assert.AreEqual(TechState.Available, shop.StateOf(TechTree.Node("tsnip")));

            Assert.IsTrue(shop.StartResearch(TechTree.Node("metal"), bank));
            StringAssert.Contains("занят", shop.WhyNot(TechTree.Node("molot"), bank), "one research at a time");
            Assert.AreEqual("не хватает ресурсов", new Workshop().WhyNot(TechTree.Node("metal"), new ResourceBank()));
        }

        [Test]
        public void Work_FinishesResearchFirst_ThenCraftsTheQueue()
        {
            var shop = new Workshop();
            var bank = Rich();
            var researched = new List<string>();
            shop.Researched += n => researched.Add(n.Id);
            shop.StartResearch(TechTree.Node("molot"), bank); // 45 s
            Assert.AreEqual(2, shop.Enqueue(TechTree.Recipe("ammo"), 2, bank)); // 10 s each
            int ammo = bank.Get(ResourceType.Ammo);

            shop.Work(40f, bank);
            Assert.IsEmpty(researched, "not done yet");
            Assert.AreEqual(ammo, bank.Get(ResourceType.Ammo), "the queue waits for the research");
            shop.Work(10f, bank); // 5 s finish the research, 5 s go into the first batch
            CollectionAssert.AreEqual(new[] { "molot" }, researched);
            Assert.AreEqual(5f, shop.Queue[0].Progress, 1e-4f, "leftover time carries over");
            shop.Work(15f, bank);
            Assert.AreEqual(ammo + 40, bank.Get(ResourceType.Ammo));
            Assert.IsFalse(shop.HasWork);
        }

        [Test]
        public void Crafting_UnknownRecipeRefused_QueuePaysAndRefunds()
        {
            var shop = new Workshop();
            var bank = Rich();
            var grenade = TechTree.Recipe("grenade");
            Assert.AreEqual(0, shop.Enqueue(grenade, 1, bank), "needs the «Граната» research");
            shop.Grant("gren");
            int powder = bank.Get(ResourceType.Powder);
            Assert.AreEqual(3, shop.Enqueue(grenade, 3, bank));
            Assert.AreEqual(powder - 6, bank.Get(ResourceType.Powder));
            shop.Dequeue(1, bank);
            Assert.AreEqual(powder - 4, bank.Get(ResourceType.Powder));
            Assert.AreEqual(2, shop.Queue.Count);

            var poor = new ResourceBank();
            poor.Add(ResourceType.Powder, 4);
            poor.Add(ResourceType.Scrap, 10);
            poor.Add(ResourceType.Components, 10);
            Assert.AreEqual(2, shop.Enqueue(grenade, 5, poor), "only what can be paid for goes in");
        }

        [Test]
        public void Effects_PressHalvesCartridges_Bench2SpeedsUp_PackingLiftsTheCaravan()
        {
            var shop = new Workshop();
            var ammo = TechTree.Recipe("ammo");
            Assert.AreEqual(10f, shop.RecipeSeconds(ammo));
            shop.Grant("press");
            Assert.AreEqual(5f, shop.RecipeSeconds(ammo));
            Assert.AreEqual(15f, shop.RecipeSeconds(TechTree.Recipe("components")), "only cartridges");

            Assert.AreEqual(1f, shop.SpeedMultiplier);
            shop.Grant(TechTree.Bench2);
            Assert.AreEqual(1.5f, shop.SpeedMultiplier);
            var bank = Rich();
            shop.StartResearch(TechTree.Node("metal"), bank); // 60 s
            shop.Work(40f, bank);
            Assert.IsTrue(shop.IsDone("metal"), "40 s at ×1.5 = 60 s of work");

            Assert.AreEqual(1f, new Workshop().CaravanMultiplier);
            shop.Grant("pack");
            Assert.AreEqual(1.2f, shop.CaravanMultiplier, 1e-5f);
        }

        [Test]
        public void TestMap_KeepsEverythingOpen()
        {
            // No Location in an edit-mode test: the journey's locks do not apply.
            Assert.IsTrue(Workshop.BuildableOpen("Build_TurretAT"));
            Assert.IsTrue(Workshop.RecipeOpen(TechTree.Recipe("grenade")));
        }
    }
}
