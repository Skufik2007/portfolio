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
using SnowTD.Saves;
using SnowTD.Tutorial;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;
using UnityEngine.UIElements;

namespace SnowTD.Tests
{
    /// <summary>First-day hints and the demo's last screen on «Лесной хутор».</summary>
    public class DemoTests
    {
        int _hintsPref;
        VisualElement _hud;
        PlayerController _hero;

        [SetUp]
        public void SetUp()
        {
            _hintsPref = PlayerPrefs.GetInt(HintSettings.Key, 1);
            HintSettings.Enabled = true;
            NewJourney.Reset();
            SaveSystem.Delete();
        }

        [UnityTearDown]
        public IEnumerator TearDown()
        {
            Time.timeScale = 1f;
            PlayerPrefs.SetInt(HintSettings.Key, _hintsPref);
            SaveSystem.Delete();
            NewJourney.Reset();
            yield return null;
        }

        IEnumerator Load(string scene)
        {
            SceneManager.LoadScene(scene);
            yield return null;
            yield return null;
            yield return null;
            Find();
        }

        void Find()
        {
            _hero = Object.FindFirstObjectByType<PlayerController>();
            _hud = Object.FindFirstObjectByType<SnowTD.UI.WorldHudController>().GetComponent<UIDocument>().rootVisualElement;
        }

        static string CurrentId => HintsController.Instance.Book.Current?.Id;

        static IEnumerator Until(System.Func<bool> done, float seconds, string what)
        {
            float end = Time.time + seconds;
            while (!done() && Time.time < end) yield return null;
            Assert.IsTrue(done(), $"{what}; the hint on screen is {CurrentId ?? "none"}");
        }

        void MoveHero(Vector2 to)
        {
            _hero.GetComponent<Rigidbody2D>().position = to;
            _hero.transform.position = to;
        }

        static void Click(VisualElement root, string name)
        {
            var b = root.Q<Button>(name);
            using (var e = ClickEvent.GetPooled()) { e.target = b; b.SendEvent(e); }
        }

        bool CardShown => _hud.Q("hint-card").resolvedStyle.display == DisplayStyle.Flex;

        IEnumerator Camp()
        {
            var build = BuildModeController.Instance;
            var fire = Vector2Int.FloorToInt(_hero.transform.position) + new Vector2Int(0, 3);
            Assert.IsTrue(build.BuildNow(build.CatalogItem("Build_CampCore"), fire));
            yield return null;
            yield return null;
        }

        [UnityTest]
        public IEnumerator Hints_FollowTheFirstDay_AndGoIntoTheSave()
        {
            yield return Load(SceneNames.Forest);
            yield return Until(() => CurrentId == "move", 5f, "the first hint");
            yield return null;
            Assert.IsTrue(CardShown);
            StringAssert.Contains("WASD", _hud.Q<Label>("hint-text").text);
            Assert.AreEqual(1f, Time.timeScale);
            Assert.IsFalse(InputFocus.WorldBlocked);
            Assert.IsTrue(_hud.Q("hint-card").Query<VisualElement>().ToList().All(e => e.pickingMode == PickingMode.Ignore), "clicks go through the card");
            Assert.IsTrue(DayNightController.Instance.Paused, "the clock waits for the camp");

            var start = (Vector2)_hero.transform.position;
            for (int i = 1; i <= 16; i++) { MoveHero(start + new Vector2(i % 2 == 0 ? 0f : 0.9f, 0f)); yield return null; }
            yield return Until(() => CurrentId == "camp", 5f, "after walking");

            yield return Camp();
            yield return Until(() => CurrentId == "stockpile", 6f, "after the fire is lit");
            Assert.IsTrue(HintsController.Instance.Book.IsFinished("raise"));

            // Something pressing takes over and the planned hint waits.
            var body = _hero.GetComponent<SnowTD.Survival.Survivor>().State;
            var rng = new System.Random(1);
            for (int i = 0; i < 50 && body.Infection <= 0f; i++) body.OnZombieHit(1f, rng);
            Assert.Greater(body.Infection, 0f);
            yield return Until(() => CurrentId == "medkit", 4f, "a wound");
            Assert.IsTrue(_hero.GetComponent<SnowTD.Survival.Survivor>().UseMedkit());
            yield return Until(() => CurrentId == "stockpile", 6f, "after the medkit");

            HintsController.Instance.Book.Hide();
            Assert.IsTrue(HintsController.Instance.Book.IsFinished("stockpile"));

            var save = RunSaver.Instance.Capture();
            CollectionAssert.IsSubsetOf(new[] { "move", "camp", "raise", "medkit", "stockpile" }, save.hints);
            save.day = 2;
            Assert.IsTrue(SaveSystem.Write(save));
            Assert.IsTrue(SaveSystem.Continue());
            yield return null;
            yield return null;
            yield return null;
            Find();
            CollectionAssert.IsSubsetOf(save.hints, HintsController.Instance.Book.Finished);
            yield return new WaitForSeconds(2f);
            Assert.AreNotEqual("move", CurrentId);
        }

        [UnityTest]
        public IEnumerator Evening_WarnsAboutTheArena()
        {
            yield return Load(SceneNames.Forest);
            yield return Camp();
            for (int i = 0; i < 4 && DayNightController.Instance.Cycle.Phase != DayPhase.Evening; i++) DayNightController.Instance.SkipPhase();
            yield return Until(() => CurrentId == "night", 5f, "the first evening");
            DayNightController.Instance.SkipPhase();
            yield return Until(() => HintsController.Instance.Book.IsFinished("night"), 3f, "nightfall");
        }

        [UnityTest]
        public IEnumerator Hints_SwitchedOff_StayHidden_AndTheTestMapHasNone()
        {
            yield return Load(SceneNames.Forest);
            yield return Until(() => CurrentId == "move", 5f, "the first hint");
            yield return null;
            Assert.IsTrue(CardShown);
            HintSettings.Enabled = false;
            yield return null;
            yield return null;
            Assert.IsFalse(CardShown);
            yield return new WaitForSeconds(1f);
            Assert.IsFalse(CardShown);

            yield return Load(SceneNames.TestMap);
            Assert.IsNull(HintsController.Instance);
            HintSettings.Enabled = true;
            yield return new WaitForSeconds(1f);
            Assert.IsFalse(CardShown);
        }

        [UnityTest]
        public IEnumerator Settings_HaveTheHintSwitch()
        {
            SceneManager.LoadScene(SceneNames.MainMenu);
            yield return null;
            yield return null;
            var toggle = Object.FindFirstObjectByType<SnowTD.UI.MainMenuController>().GetComponent<UIDocument>().rootVisualElement.Q<Toggle>("hints-toggle");
            Assert.IsTrue(toggle.value);
            toggle.value = false;
            yield return null;
            Assert.IsFalse(HintSettings.Enabled);
        }

        [UnityTest]
        public IEnumerator Departure_ShowsTheDemoEnding_AndANewRunStartsClean()
        {
            yield return Load(SceneNames.Forest);
            yield return Camp();
            BaseStorage.Instance.Bank.Add(ResourceType.Wood, 20);
            Location.Instance.Restore(3);
            WaveDirector().RestoreKills(17);
            LeavePoint.Instance.Depart();
            yield return null;
            yield return null;
            Assert.AreEqual(DisplayStyle.Flex, _hud.Q("demo-overlay").resolvedStyle.display);
            Assert.AreNotEqual(DisplayStyle.Flex, _hud.Q("end-overlay").resolvedStyle.display, "not the general screen");
            var values = _hud.Q("demo-stats").Query<Label>(className: "demo-value").ToList().Select(l => l.text).ToList();
            Assert.AreEqual("3", values[0]);
            Assert.AreEqual(string.Join(", ", JourneyState.Survivors), values[1]);
            Assert.AreEqual(LeavePoint.Describe(JourneyState.Cargo), values[2]);
            Assert.AreEqual("17", values[3]);

            Click(_hud, "demo-new");
            yield return null;
            yield return null;
            yield return null;
            Assert.AreEqual(SceneNames.Forest, SceneManager.GetActiveScene().name);
            Assert.IsEmpty(JourneyState.Survivors);
            Assert.AreEqual(0, JourneyState.LocationsCleared);
            Assert.IsNull(BaseCore.Current);
            Assert.AreEqual(1f, Time.timeScale);
        }

        static SnowTD.Waves.WaveDirector WaveDirector() => SnowTD.Waves.WaveDirector.Instance;

        [UnityTest]
        public IEnumerator Defeat_KeepsItsOwnScreen()
        {
            yield return Load(SceneNames.Forest);
            yield return Camp();
            var core = BaseCore.Current.Health;
            core.TakeDamage(new DamageInfo(core.Max * 2f, DamageKind.Melee, core.transform.position, Vector2.zero, null));
            yield return null;
            yield return null;
            Assert.AreEqual(SessionResult.Defeat, GameSession.Instance.Result);
            Assert.AreEqual(DisplayStyle.Flex, _hud.Q("end-overlay").resolvedStyle.display);
            Assert.AreNotEqual(DisplayStyle.Flex, _hud.Q("demo-overlay").resolvedStyle.display);
        }
    }
}
