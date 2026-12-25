using System.Collections;
using System.IO;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Economy;
using SnowTD.Tutorial;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;
using UnityEngine.UIElements;

namespace SnowTD.Tests
{
    /// <summary>
    /// Not a check: takes the hints and the end screens with the whole HUD in two sizes into TestResults/demo-shots.
    /// Run explicitly: -testFilter SnowTD.Tests.DemoShots
    /// </summary>
    [Explicit("Takes screenshots, run on request")]
    public class DemoShots
    {
        static readonly string Dir = Path.Combine(Application.dataPath, "..", "TestResults", "demo-shots");
        static readonly Vector2Int[] Sizes = { new Vector2Int(1920, 1080), new Vector2Int(1280, 720) };

        int _pref;

        [SetUp]
        public void SetUp() { _pref = PlayerPrefs.GetInt(HintSettings.Key, 1); HintSettings.Enabled = true; NewJourney.Reset(); }

        [TearDown]
        public void TearDown() { PlayerPrefs.SetInt(HintSettings.Key, _pref); Time.timeScale = 1f; NewJourney.Reset(); }

        /// <summary>The camera and every UI panel drawn into one picture.</summary>
        public static IEnumerator Shoot(string name)
        {
            Directory.CreateDirectory(Dir);
            var cam = Camera.main;
            var panels = Object.FindObjectsByType<UIDocument>(FindObjectsSortMode.None).Select(d => d.panelSettings).Where(p => p != null).Distinct().ToList();
            foreach (var size in Sizes)
            {
                var rt = new RenderTexture(size.x, size.y, 24);
                rt.Create();
                if (cam != null) cam.targetTexture = rt;
                foreach (var p in panels) p.targetTexture = rt;
                for (int i = 0; i < 6; i++) yield return null;
                RenderTexture.active = rt;
                var tex = new Texture2D(size.x, size.y, TextureFormat.RGB24, false);
                tex.ReadPixels(new Rect(0, 0, size.x, size.y), 0, 0);
                tex.Apply();
                RenderTexture.active = null;
                File.WriteAllBytes(Path.Combine(Dir, $"{name}_{size.y}.png"), tex.EncodeToPNG());
                foreach (var p in panels) p.targetTexture = null;
                if (cam != null) cam.targetTexture = null;
                Object.Destroy(tex);
                rt.Release();
            }
        }

        static IEnumerator Hint(string id)
        {
            float end = Time.time + 12f;
            while (HintsController.Instance.Book.Current?.Id != id && Time.time < end) yield return null;
            if (HintsController.Instance.Book.Current?.Id != id) Debug.LogWarning($"SHOT no hint {id}, on screen {HintsController.Instance.Book.Current?.Id}");
            yield return Shoot("hint_" + id);
        }

        static void Pack(PlayerController hero)
        {
            var walker = Resources.FindObjectsOfTypeAll<ZombieDefinition>().First(d => d.displayName == "Ходок");
            for (int i = 0; i < 6; i++) ZombieManager.Instance.Spawn(walker, (Vector2)hero.transform.position + new Vector2(-9f, i - 2f));
        }

        [UnityTest, Timeout(600000)]
        public IEnumerator Record()
        {
            SceneManager.LoadScene(SceneNames.MainMenu);
            yield return null;
            yield return null;
            var menu = Object.FindFirstObjectByType<SnowTD.UI.MainMenuController>().GetComponent<UIDocument>().rootVisualElement;
            menu.Q("main-panel").style.display = DisplayStyle.None;
            menu.Q("settings-panel").style.display = DisplayStyle.Flex;
            yield return Shoot("settings");

            SceneManager.LoadScene(SceneNames.Forest);
            for (int i = 0; i < 4; i++) yield return null;
            var book = HintsController.Instance.Book;
            var hero = Object.FindFirstObjectByType<PlayerController>();
            var build = BuildModeController.Instance;
            yield return Hint("move");
            hero.GetComponent<HeroCommander>().SetDirectControl(true);
            yield return Shoot("hint_move_direct");
            book.Hide();
            yield return new WaitForSeconds(2f);
            build.Open();
            yield return Hint("camp");
            build.Close();
            var fire = Vector2Int.FloorToInt(hero.transform.position) + new Vector2Int(0, 3);
            build.BuildNow(build.CatalogItem("Build_CampCore"), fire);
            yield return Hint("stockpile");
            Assert.IsTrue(build.BuildNow(build.CatalogItem("Build_Stockpile"), fire + new Vector2Int(1, 0)) || build.BuildNow(build.CatalogItem("Build_Stockpile"), fire + new Vector2Int(-3, 0)), "the storehouse");
            yield return Hint("gather");

            Pack(hero);
            yield return Hint("shoot");
            book.Hide();
            Pack(hero);
            Pack(hero);
            yield return Hint("grenade");
            ZombieManager.Instance.DespawnAll();
            book.Hide();
            var rng = new System.Random(1);
            var body = hero.GetComponent<SnowTD.Survival.Survivor>().State;
            for (int i = 0; i < 50 && body.Infection <= 0f; i++) body.OnZombieHit(1f, rng);
            yield return Hint("medkit");
            book.Hide();
            for (int i = 0; i < 4 && DayNightController.Instance.Cycle.Phase != DayPhase.Evening; i++) DayNightController.Instance.SkipPhase();
            yield return Hint("night");

            BaseStorage.Instance.Bank.Add(ResourceType.Wood, 60);
            BaseStorage.Instance.Bank.Add(ResourceType.Food, 20);
            Location.Instance.Restore(3);
            SnowTD.Waves.WaveDirector.Instance.RestoreKills(143);
            LeavePoint.Instance.Depart();
            yield return Shoot("demo_end");
        }
    }
}
