using System.Collections;
using System.Linq;
using NUnit.Framework;
using SnowTD.Audio;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Defense;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>Stage 12a: the sound bank is complete, guns and turrets have their sounds, the music follows the scene and the night.</summary>
    public class AudioTests
    {
        [UnityTearDown]
        public IEnumerator TearDown()
        {
            Time.timeScale = 1f;
            InputFocus.Clear();
            yield return null;
        }

        static IEnumerator Load(string scene)
        {
            SceneManager.LoadScene(scene);
            yield return null;
            yield return null;
        }

        [UnityTest]
        public IEnumerator Bank_EverySoundHasClips_AndTheLoopsAndMusicAreThere()
        {
            yield return Load(SceneNames.MainMenu);
            var system = SoundSystem.Instance;
            Assert.IsNotNull(system, "the sound system comes up with the first scene");
            var bank = system.Bank;
            foreach (SoundId id in System.Enum.GetValues(typeof(SoundId)))
            {
                if (id == SoundId.None) continue;
                var e = bank.Get(id);
                Assert.IsNotNull(e, $"{id} in the bank");
                Assert.IsNotEmpty(e.clips, $"{id} has clips");
                Assert.IsTrue(e.clips.All(c => c != null), $"{id} clips present");
            }
            Assert.IsNotEmpty(bank.windDay);
            Assert.IsNotEmpty(bank.blizzard);
            Assert.IsNotEmpty(bank.nightBed);
            Assert.IsNotEmpty(bank.campfire);
            Assert.IsNotEmpty(bank.menuMusic);
            Assert.IsNotEmpty(bank.nightMusic);
            Assert.IsNotNull(bank.dawn);
            Assert.AreEqual(1, Object.FindObjectsByType<AudioListener>(FindObjectsSortMode.None).Length, "exactly one listener");
        }

        [UnityTest]
        public IEnumerator WeaponsAndTurrets_HaveTheirSounds()
        {
            yield return Load(SceneNames.TestMap);
            foreach (var w in Resources.FindObjectsOfTypeAll<WeaponDefinition>())
            {
                Assert.AreNotEqual(SoundId.None, w.motion.shot, $"{w.name} shot");
                Assert.AreNotEqual(SoundId.None, w.motion.reload, $"{w.name} reload");
            }
            foreach (var t in Resources.FindObjectsOfTypeAll<TurretDefinition>())
                if (!t.name.Contains("Spotlight")) Assert.AreNotEqual(SoundId.None, t.fireSound, t.name);
        }

        [UnityTest]
        public IEnumerator HeroShot_StartsItsSound()
        {
            yield return Load(SceneNames.Forest);
            var hero = Object.FindFirstObjectByType<PlayerController>();
            var system = SoundSystem.Instance;
            int before = system.Started;
            hero.Pawn.Fire();
            Assert.Greater(system.Started, before);
            Assert.AreEqual(SoundId.ShotPistol, system.LastStarted, "the journey starts with the pistol in hand");
        }

        [UnityTest]
        public IEnumerator Music_MenuThemes_ThenSilentDay_ThenNightTheme()
        {
            yield return Load(SceneNames.MainMenu);
            var music = Object.FindFirstObjectByType<MusicPlayer>();
            Assert.IsTrue(music.IsMenuMusic);

            yield return Load(SceneNames.TestMap);
            Assert.IsFalse(music.IsMenuMusic);
            Assert.IsFalse(music.IsNightMusic);
            var clock = DayNightController.Instance;
            for (int i = 0; i < 4 && clock.Phase != DayPhase.Night; i++) clock.SkipPhase();
            yield return null;
            Assert.AreEqual(DayPhase.Night, clock.Phase);
            Assert.IsTrue(music.IsNightMusic);
        }
    }
}
