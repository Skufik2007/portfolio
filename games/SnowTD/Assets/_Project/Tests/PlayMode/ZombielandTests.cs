using System.Collections;
using System.IO;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Defense;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>Zombieland models and behaviours on the real test map.</summary>
    public class ZombielandTests
    {
        static readonly string ScreenshotDir = Path.Combine(Application.dataPath, "..", "TestResults", "screens");

        ZombieManager _manager;
        PlayerController _player;
        Health _playerHealth;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            SceneManager.LoadScene(Core.SceneNames.TestMap);
            yield return null;
            yield return null;
            _manager = ZombieManager.Instance;
            _player = Object.FindFirstObjectByType<PlayerController>();
            _playerHealth = _player.GetComponent<Health>();
            _player.GetComponent<HeroCommander>().SetDirectControl(true);
            var director = Object.FindFirstObjectByType<SnowTD.Waves.WaveDirector>();
            if (director != null) Object.Destroy(director);
            Object.FindFirstObjectByType<ZombieSpawner>().Paused = true;
            _manager.DespawnAll();
            TestScene.RemoveAllies();
            yield return null;
        }

        static ZombieDefinition Type(string name) => Resources.FindObjectsOfTypeAll<ZombieDefinition>().First(d => d.displayName == name);

        IEnumerator Teleport(Vector2 p)
        {
            _player.GetComponent<Rigidbody2D>().position = p;
            _player.transform.position = p;
            yield return null;
        }

        IEnumerator WaitUntil(System.Func<bool> condition, float seconds)
        {
            float end = Time.time + seconds;
            while (Time.time < end && !condition()) yield return null;
        }

        static void HoldStill(Zombie z) => z.Health.Stun(30f);

        [UnityTest]
        public IEnumerator Lineup_EveryTypeUsesZombielandArt()
        {
            string[] names = { "Ходок", "Бегун", "Толстяк", "Крикун", "Танк", "Шахтёр", "Электрик", "Альбинос", "Ядовитый", "Смертник", "Плевун" };
            yield return Teleport(new Vector2(-12f, 22f));
            var cam = Camera.main;
            cam.GetComponent<SnowTD.World.CameraRig>().enabled = false;
            cam.transform.position = new Vector3(0.5f, -14f, -10f);
            cam.orthographicSize = 3.6f;
            for (int i = 0; i < names.Length; i++)
            {
                var z = _manager.Spawn(Type(names[i]), new Vector2(-5.5f + i * 1.15f, -14.5f));
                z.Facing = 180f; // facing the camera (south)
                HoldStill(z);
                Assert.IsTrue(z.Pawn.IsZombieland || z.Definition.special == ZombieSpecial.Spitter, names[i]);
            }
            yield return new WaitForSeconds(0.3f);
            foreach (var z in _manager.Active) z.Pawn.SetLookDirection(Vector2.down);
            yield return null;
            Capture("zombieland_lineup");
        }

        [UnityTest]
        public IEnumerator Tanky_ShieldStopsFrontalFire_BackIsExposed()
        {
            yield return Teleport(new Vector2(-12f, 22f));
            var z = _manager.Spawn(Type("Танк"), new Vector2(0.5f, -14.5f));
            z.Facing = -90f; // looking east (+x)
            HoldStill(z);
            yield return null;
            float hp = z.Health.Current;
            for (int i = 0; i < 3; i++)
                z.Health.TakeDamage(new DamageInfo(60f, DamageKind.Bullet, (Vector2)z.transform.position + Vector2.right * 0.3f, Vector2.left, null));
            Assert.AreEqual(hp, z.Health.Current, 0.01f, "front shots hit the shield");
            Assert.Less(z.Armor.Shield, Type("Танк").shieldHealth);

            for (int i = 0; i < 12 && z.Health.Current >= hp; i++)
                z.Health.TakeDamage(new DamageInfo(60f, DamageKind.Bullet, (Vector2)z.transform.position + Vector2.left * 0.3f, Vector2.right, null));
            Assert.Less(z.Health.Current, hp, "shots from behind get through sooner or later");
        }

        [UnityTest]
        public IEnumerator Electrifier_ShortsOutATurret()
        {
            var turret = Object.FindObjectsByType<Turret>(FindObjectsSortMode.None).First(t => t.Definition.fireKind == TurretFireKind.Direct);
            yield return Teleport(new Vector2(-12f, 22f));
            turret.SetSwitchedOn(false); // jamming works on a switched-off gun too; this keeps it from shooting the zombie first
            _manager.Spawn(Type("Электрик"), (Vector2)turret.transform.position + new Vector2(0f, -2.5f));
            yield return WaitUntil(() => turret.IsJammed, 6f);
            Assert.IsTrue(turret.IsJammed, "turret jammed");
            Assert.IsFalse(turret.Powered);
        }

        [UnityTest]
        public IEnumerator Albino_MakesTheHeroRetch()
        {
            yield return Teleport(new Vector2(-8f, -14f));
            var z = _manager.Spawn(Type("Альбинос"), new Vector2(-6.5f, -14f));
            z.State = ZombieState.Chase;
            z.TargetPoint = _player.transform.position;
            z.MemoryTimer = 10f;
            z.SpecialTimer = 0f;
            yield return WaitUntil(() => _player.IsDazed, 4f);
            Assert.IsTrue(_player.IsDazed);
        }

        [UnityTest]
        public IEnumerator Bomber_RunsInAndBlowsUp()
        {
            yield return Teleport(new Vector2(-8f, -16f));
            var z = _manager.Spawn(Type("Смертник"), new Vector2(-8f, -21f));
            float hp = _playerHealth.Current;
            yield return WaitUntil(() => !z.IsAlive, 10f);
            Assert.IsFalse(z.IsAlive, "the bomber went off");
            Assert.Less(_playerHealth.Current, hp, "the blast hurt the hero");
        }

        [UnityTest]
        public IEnumerator Spitter_LobsGooAtTheHero()
        {
            yield return Teleport(new Vector2(-8f, -14f));
            var z = _manager.Spawn(Type("Плевун"), new Vector2(-8f, -22f));
            z.SpecialTimer = 0.2f;
            float hp = _playerHealth.Current;
            yield return WaitUntil(() => _playerHealth.Current < hp || Object.FindFirstObjectByType<GooPatch>() != null, 8f);
            Assert.IsTrue(_playerHealth.Current < hp || Object.FindFirstObjectByType<GooPatch>() != null, "spit landed near the hero");
        }

        [UnityTest]
        public IEnumerator Miner_DigsThroughTheBaseWall()
        {
            var walls = WallHealthMap.Main;
            var cell = new Vector2Int(0, 5); // north wall of the base, straight between the spawn and the core
            Assert.IsTrue(walls.HasWall(cell));
            float before = walls.HealthAt(cell);
            yield return Teleport(new Vector2(-24f, -24f));
            _manager.Spawn(Type("Шахтёр"), new Vector2(0.5f, 8.5f));
            yield return WaitUntil(() => !walls.HasWall(cell) || walls.HealthAt(cell) < before * 0.5f, 25f);
            Assert.IsTrue(!walls.HasWall(cell) || walls.HealthAt(cell) < before * 0.5f, "the miner tears into the wall on its straight line");
        }

        [UnityTest]
        public IEnumerator Herd_WandererJoinsAChasingNeighbour()
        {
            yield return Teleport(new Vector2(-24f, -24f));
            var walker = Type("Ходок");
            var leader = _manager.Spawn(walker, new Vector2(-6f, 14f));
            var follower = _manager.Spawn(walker, new Vector2(-4f, 14f));
            var goal = new Vector2(-6f, 20f);
            leader.State = ZombieState.Chase;
            leader.TargetPoint = goal;
            leader.MemoryTimer = 30f;
            follower.State = ZombieState.Wander;
            yield return WaitUntil(() => follower.State == ZombieState.Investigate, 3f);
            Assert.AreEqual(ZombieState.Investigate, follower.State);
            Assert.Less(Vector2.Distance(follower.TargetPoint, goal), 0.5f, "it heads where the leader was going");
        }

        [UnityTest]
        public IEnumerator Scream_SendsNeighboursIntoARage()
        {
            yield return Teleport(new Vector2(-8f, -14f));
            var screamer = _manager.Spawn(Type("Крикун"), new Vector2(-8f, -18f));
            screamer.Facing = 0f; // looking north at the hero
            var walker = _manager.Spawn(Type("Ходок"), new Vector2(-12f, -21f));
            walker.Facing = 180f;
            yield return WaitUntil(() => walker.IsRaging, 3f);
            Assert.IsTrue(walker.IsRaging);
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
