using System.Collections;
using System.IO;
using System.Linq;
using NUnit.Framework;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.World;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.LowLevel;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>End-to-end shooting scenarios on the real test map, driven by simulated mouse and keyboard.</summary>
    public class ShootingRangeTests
    {
        /// <summary>Must match TestMapLayout.RangePlateX (editor-only) — column of the metal/wood back-stops.</summary>
        const float PlateX = 22f;
        static readonly string ScreenshotDir = Path.Combine(Application.dataPath, "..", "TestResults", "screens");

        Mouse _mouse;
        Keyboard _keyboard;
        PlayerController _player;
        PlayerWeapons _weapons;
        InputSettings.BackgroundBehavior _savedBackground;
        InputSettings.EditorInputBehaviorInPlayMode _savedEditorInput;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            // Batch-mode editors never have focus; keep simulated devices alive anyway.
            _savedBackground = InputSystem.settings.backgroundBehavior;
            _savedEditorInput = InputSystem.settings.editorInputBehaviorInPlayMode;
            InputSystem.settings.backgroundBehavior = InputSettings.BackgroundBehavior.IgnoreFocus;
            InputSystem.settings.editorInputBehaviorInPlayMode = InputSettings.EditorInputBehaviorInPlayMode.AllDeviceInputAlwaysGoesToGameView;
            _mouse = InputSystem.AddDevice<Mouse>("TestMouse");
            _keyboard = InputSystem.AddDevice<Keyboard>("TestKeyboard");
            SceneManager.LoadScene(SceneNames.TestMap);
            yield return null;
            yield return null;
            _player = Object.FindFirstObjectByType<PlayerController>();
            _player.GetComponent<HeroCommander>().SetDirectControl(true); // scripted input / no auto-fire from strategy mode
            // Keep the range quiet: roaming zombies would wander into the shots.
            var spawner = Object.FindFirstObjectByType<SnowTD.AI.ZombieSpawner>();
            var director = Object.FindFirstObjectByType<SnowTD.Waves.WaveDirector>();
            if (director != null) Object.Destroy(director); // it would un-pause the spawner at daybreak
            if (spawner != null) spawner.Paused = true;
            SnowTD.AI.ZombieManager.Instance?.DespawnAll();
            TestScene.RemoveAllies();
            _weapons = _player.GetComponent<PlayerWeapons>();
        }

        [UnityTearDown]
        public IEnumerator TearDown()
        {
            InputSystem.RemoveDevice(_mouse);
            InputSystem.RemoveDevice(_keyboard);
            InputSystem.settings.backgroundBehavior = _savedBackground;
            InputSystem.settings.editorInputBehaviorInPlayMode = _savedEditorInput;
            yield return null;
        }

        [UnityTest]
        public IEnumerator Rifle_OneRound_PenetratesThreeDummiesInARow()
        {
            yield return Teleport(new Vector2(11f, -4.5f));
            yield return Equip(Key.Digit3);
            var row = HealthsNear(new Vector2(16.4f, -4.5f), 1.6f);
            Assert.AreEqual(3, row.Length, "expected the three-dummy row");

            yield return Aim(new Vector2(16.4f, -4.5f), 0.6f, rmb: true);
            yield return Click(new Vector2(16.4f, -4.5f), rmb: true);
            yield return Aim(new Vector2(16.4f, -4.5f), 0.4f, rmb: true);
            Capture("rifle_penetration");

            Assert.AreEqual(29, _weapons.CurrentState.Magazine, "one round should have been fired");
            Assert.IsTrue(row.All(h => h.Current < h.Max), "a 5.45 round should pass through all three dummies");
        }

        [UnityTest]
        public IEnumerator Rifle_WoodBackstopLetsRoundsThrough_MetalStopsThem()
        {
            yield return Equip(Key.Digit3);
            var behindWood = HealthsNear(new Vector2(PlateX + 1.5f, 5.5f), 0.5f).Single();
            var behindMetal = HealthsNear(new Vector2(PlateX + 1.5f, 0.5f), 0.5f).Single();

            yield return Teleport(new Vector2(18.5f, 5.5f));
            for (int i = 0; i < 4; i++) yield return Click(behindWood.transform.position, rmb: true);
            yield return Teleport(new Vector2(18.5f, 0.5f));
            for (int i = 0; i < 4; i++) yield return Click(behindMetal.transform.position, rmb: true);
            yield return new WaitForSeconds(0.3f);

            Assert.Less(behindWood.Current, behindWood.Max, "rifle rounds should pierce the wooden wall");
            Assert.AreEqual(behindMetal.Max, behindMetal.Current, "rifle rounds should not pierce sheet metal");
        }

        [UnityTest]
        public IEnumerator FragGrenade_ThrownAtRow_DamagesEveryDummy()
        {
            var target = new Vector2(16.4f, -4.5f);
            var row = HealthsNear(target, 1.6f);
            yield return Teleport(new Vector2(11f, -4.5f));
            yield return Aim(target, 0.3f);
            yield return Tap(Key.G, target);
            yield return Aim(target, 0.9f);
            Capture("frag_flight");
            yield return new WaitForSeconds(2f);
            Capture("frag_after");
            Assert.IsTrue(row.All(h => h.Current < h.Max), "every dummy in the blast radius should be hurt");
        }

        [UnityTest]
        public IEnumerator LeanRight_InOpenSpace_ShiftsViewOriginAboutOneTile()
        {
            Vector2 aim = (Vector2)_player.transform.position + Vector2.up * 5f;
            yield return Aim(aim, 0.4f);
            _keyboard.MakeCurrent();
            InputSystem.QueueStateEvent(_keyboard, new KeyboardState(Key.E));
            yield return Aim(aim, 0.5f, holdKey: Key.E);
            float shift = _player.ViewOrigin.x - _player.transform.position.x;
            InputSystem.QueueStateEvent(_keyboard, new KeyboardState());
            yield return null;
            Assert.Greater(shift, 0.8f);
        }

        [UnityTest]
        public IEnumerator RifleShot_KicksWeapon_FlashesAndThrowsCasing()
        {
            var target = new Vector2(16.4f, -4.5f);
            yield return Teleport(new Vector2(11f, -4.5f));
            yield return Equip(Key.Digit3);
            var pawn = _player.Pawn;
            var pool = CasingPool.Instance;
            Assert.IsNotNull(pool, "CombatSystems should carry the casing pool");
            yield return Aim(target, 0.3f);
            int casings = pool.ActiveCount;

            SetMouse(target, true, false);
            float recoil = 0f;
            bool flashed = false;
            for (int i = 0; i < 6; i++)
            {
                yield return null;
                recoil = Mathf.Max(recoil, pawn.RecoilPeak);
                flashed |= pawn.FlashVisible;
                if (pawn.FlashVisible) CaptureClose("rifle_shot_flash", _player.transform.position);
                if (i == 4) CaptureClose("rifle_shot_casing", _player.transform.position);
            }
            SetMouse(target, false, false);

            Assert.AreEqual(29, _weapons.CurrentState.Magazine, "one round should have been fired");
            Assert.Greater(recoil, 0.3f, "the shot should kick the weapon back");
            Assert.IsTrue(flashed, "the muzzle flash should show");
            Assert.Greater(pool.ActiveCount, casings, "a casing should fly out");
            yield return new WaitForSeconds(0.5f);
            Assert.Less(pawn.Recoil, 0.05f, "the weapon should settle back");
            Assert.IsFalse(pawn.FlashVisible);
        }

        [UnityTest]
        public IEnumerator PistolReload_LowersWeapon_AndDropsMagazine()
        {
            var target = new Vector2(16.4f, -4.5f);
            yield return Teleport(new Vector2(11f, -4.5f));
            yield return Equip(Key.Digit1);
            var pool = CasingPool.Instance;
            yield return Click(target);
            int magazines = pool.MagazinesOnGround;

            yield return Tap(Key.R, target);
            yield return Aim(target, 0.4f);
            Assert.IsTrue(_weapons.CurrentState.IsReloading);
            Assert.Greater(_player.Pawn.ReloadPose, 0.9f, "the pistol should be lowered while reloading");
            Assert.Greater(pool.MagazinesOnGround, magazines, "the empty magazine should drop on the snow");
            CaptureClose("pistol_reload", _player.transform.position);

            yield return Aim(target, 2f);
            Assert.IsFalse(_weapons.CurrentState.IsReloading);
            Assert.Less(_player.Pawn.ReloadPose, 0.05f, "the pistol should come back up");
        }

        // ---------- helpers ----------

        IEnumerator Teleport(Vector2 position)
        {
            var rb = _player.GetComponent<Rigidbody2D>();
            rb.position = position;
            rb.linearVelocity = Vector2.zero;
            _player.transform.position = position;
            yield return new WaitForSeconds(0.4f); // let the camera settle
        }

        IEnumerator Equip(Key digit)
        {
            yield return Tap(digit, _player.transform.position);
            yield return new WaitForSeconds(0.5f);
        }

        IEnumerator Tap(Key key, Vector2 aim)
        {
            InputSystem.QueueStateEvent(_keyboard, new KeyboardState(key));
            SetMouse(aim, false, false);
            yield return null;
            InputSystem.QueueStateEvent(_keyboard, new KeyboardState());
            yield return null;
        }

        IEnumerator Aim(Vector2 world, float seconds, bool rmb = false, Key? holdKey = null)
        {
            float end = Time.time + seconds;
            while (Time.time < end)
            {
                if (holdKey.HasValue) InputSystem.QueueStateEvent(_keyboard, new KeyboardState(holdKey.Value));
                SetMouse(world, false, rmb);
                yield return null;
            }
        }

        IEnumerator Click(Vector2 world, bool rmb = false)
        {
            yield return Aim(world, 0.25f, rmb);
            SetMouse(world, true, rmb);
            yield return null;
            SetMouse(world, false, rmb);
            yield return new WaitForSeconds(0.15f);
        }

        void SetMouse(Vector2 world, bool lmb, bool rmb)
        {
            var cam = Camera.main;
            Vector3 screen = cam.WorldToScreenPoint(new Vector3(world.x, world.y, 0f));
            var state = new MouseState { position = new Vector2(screen.x, screen.y) }
                .WithButton(MouseButton.Left, lmb)
                .WithButton(MouseButton.Right, rmb);
            InputSystem.QueueStateEvent(_mouse, state);
        }

        static Health[] HealthsNear(Vector2 point, float radius) =>
            Object.FindObjectsByType<Health>(FindObjectsSortMode.None)
                .Where(h => h.GetComponent<TrainingDummy>() != null && Vector2.Distance(h.transform.position, point) <= radius)
                .ToArray();

        /// <summary>Close-up around <paramref name="focus"/> (orthographic half-height <paramref name="size"/>).</summary>
        static void CaptureClose(string name, Vector2 focus, float size = 1.6f)
        {
            var cam = Camera.main;
            var t = cam.transform;
            Vector3 position = t.position;
            float saved = cam.orthographicSize;
            t.position = new Vector3(focus.x, focus.y + 0.3f, position.z);
            cam.orthographicSize = size;
            Capture(name);
            t.position = position;
            cam.orthographicSize = saved;
        }

        static void Capture(string name)
        {
            var cam = Camera.main;
            var rt = new RenderTexture(1280, 720, 24);
            var previous = cam.targetTexture;
            cam.targetTexture = rt;
            cam.Render();
            RenderTexture.active = rt;
            var tex = new Texture2D(rt.width, rt.height, TextureFormat.RGB24, false);
            tex.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0);
            tex.Apply();
            cam.targetTexture = previous;
            RenderTexture.active = null;
            Directory.CreateDirectory(ScreenshotDir);
            File.WriteAllBytes(Path.Combine(ScreenshotDir, name + ".png"), tex.EncodeToPNG());
            Object.Destroy(tex);
            rt.Release();
        }
    }
}
