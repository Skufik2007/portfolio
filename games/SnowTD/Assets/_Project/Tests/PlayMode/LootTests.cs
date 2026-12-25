using System.Collections;
using System.Linq;
using NUnit.Framework;
using SnowTD.Allies;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Research;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>Stage 11b: the journey kit, gun cases and blueprint stashes on «Лесной хутор», the squad's arsenal.</summary>
    public class LootTests
    {
        IEnumerator Load(string scene)
        {
            Workshop.Reset();
            Arsenal.Reset();
            SceneManager.LoadScene(scene);
            yield return null;
            yield return null;
        }

        [UnityTearDown]
        public IEnumerator TearDown()
        {
            Workshop.Reset();
            Arsenal.Reset();
            InputFocus.Clear();
            yield return null;
        }

        static WeaponDefinition Gun(string asset) =>
            Resources.FindObjectsOfTypeAll<WeaponDefinition>().First(w => w.name == asset);

        [UnityTest]
        public IEnumerator Journey_StartsWithPistolAndShotgun_AndCasesInTheHouses()
        {
            yield return Load(SceneNames.Forest);
            var hero = Object.FindFirstObjectByType<PlayerWeapons>();
            CollectionAssert.AreEquivalent(new[] { "Weapon_Pistol_Yorsh", "Weapon_Pump_Tundra" }, hero.Carried().Select(w => w.name).ToArray());
            var cases = LootCache.All.Where(c => c.Kind == CacheKind.WeaponCase).Select(c => c.Weapon.name).ToArray();
            // The bolt-action rifle lies behind the locked store's steel door (stage 11c).
            CollectionAssert.AreEquivalent(new[] { "Weapon_SMG_Shmel", "Weapon_Revolver_Poloz", "Weapon_Rifle_Soyka", "Weapon_Bolt_Krechet" }, cases);
            CollectionAssert.AreEquivalent(new[] { "tsnip", "tmort" }, LootCache.All.Where(c => c.Kind == CacheKind.Stash).Select(c => c.Blueprint).ToArray());
        }

        [UnityTest]
        public IEnumerator GunCase_PutsTheGunInHand_ADuplicateGoesToTheArsenal()
        {
            yield return Load(SceneNames.Forest);
            var hero = Object.FindFirstObjectByType<PlayerWeapons>();
            var smgCase = LootCache.All.First(c => c.Weapon != null && c.Weapon.name == "Weapon_SMG_Shmel");
            Assert.IsFalse(smgCase.Work(1f, hero.gameObject), "takes a few seconds");
            Assert.IsTrue(smgCase.Work(5f, hero.gameObject));
            Assert.IsTrue(smgCase.IsOpen);
            var smg = Gun("Weapon_SMG_Shmel");
            Assert.IsTrue(hero.Has(smg), "a free slot: straight into the hero's hands");
            Assert.AreEqual(0, Arsenal.Weapons.Count);
            Assert.IsNull(LootCache.Nearest(smgCase.Position, 0.1f));

            var spare = new GameObject("SpareCase").AddComponent<LootCache>();
            spare.Configure(CacheKind.WeaponCase, smg, null, 0, null);
            spare.Work(10f, hero.gameObject);
            CollectionAssert.AreEqual(new[] { smg }, Arsenal.Weapons, "the hero already has one: into the arsenal");
        }

        [UnityTest]
        public IEnumerator Stash_GivesABlueprint_ThatOpensTheNode()
        {
            yield return Load(SceneNames.Forest);
            var hero = Object.FindFirstObjectByType<PlayerWeapons>();
            var stash = LootCache.All.Single(c => c.Blueprint == "tsnip");
            Workshop.Current.Grant("tshot");
            Assert.AreEqual(TechState.NeedsBlueprint, Workshop.Current.StateOf(TechTree.Node("tsnip")));
            stash.Work(10f, hero.gameObject);
            Assert.IsTrue(Workshop.Current.HasBlueprint("tsnip"));
            Assert.AreEqual(TechState.Available, Workshop.Current.StateOf(TechTree.Node("tsnip")));
        }

        [UnityTest]
        public IEnumerator Arsenal_ArmsAnAlly_HisOldGunComesBack()
        {
            yield return Load(SceneNames.TestMap);
            var kotov = Ally.All.First(a => a.DisplayName == "Сергей Котов");
            var rifle = Gun("Weapon_Rifle_Soyka");
            var before = kotov.Weapon;
            Assert.AreNotSame(rifle, before);
            Arsenal.Store(rifle);
            Assert.IsTrue(Arsenal.Take(rifle));
            Arsenal.Store(kotov.Arm(rifle));
            Assert.AreSame(rifle, kotov.Weapon);
            Assert.AreSame(rifle.heldSprite, kotov.GetComponentInChildren<PawnRenderer>().WeaponRenderer.sprite, "he holds the new gun");
            CollectionAssert.AreEqual(new[] { before }, Arsenal.Weapons);
        }

        [UnityTest]
        public IEnumerator NextLocation_AlliesArriveWithTheGunsTheyCarried()
        {
            Workshop.Reset();
            Arsenal.Reset();
            var rifle = Gun("Weapon_Rifle_Soyka");
            Arsenal.AllyCarried["Survivor_Kotov"] = rifle; // as LeavePoint.Depart records it
            SceneManager.LoadScene(SceneNames.Forest);
            yield return null;
            yield return null;
            var kotov = Ally.All.First(a => a.DisplayName == "Сергей Котов");
            var levina = Ally.All.First(a => a.DisplayName == "Аня Левина");
            Assert.AreSame(rifle, kotov.Weapon);
            Assert.AreEqual(rifle.stats.magazineSize, kotov.Magazine, "a full magazine");
            Assert.AreSame(levina.Definition.weapon, levina.Weapon, "nothing recorded for her: her own gun");
        }
    }
}
