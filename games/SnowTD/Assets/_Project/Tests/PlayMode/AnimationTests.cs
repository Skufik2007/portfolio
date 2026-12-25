using System.Collections;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Allies;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Economy;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;
using UnityEngine.Tilemaps;

namespace SnowTD.Tests
{
    /// <summary>Stage 10 animations in the real scene: hits and falls, zombie strikes, work with tools, felling, wall shudder.</summary>
    public class AnimationTests
    {
        PlayerController _player;
        Health _playerHealth;
        ZombieManager _manager;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            SceneManager.LoadScene(SceneNames.TestMap);
            yield return null;
            yield return null;
            _player = Object.FindFirstObjectByType<PlayerController>();
            _player.GetComponent<HeroCommander>().SetDirectControl(true);
            _playerHealth = _player.GetComponent<Health>();
            _manager = ZombieManager.Instance;
            Object.Destroy(Object.FindFirstObjectByType<SnowTD.Waves.WaveDirector>());
            Object.FindFirstObjectByType<ZombieSpawner>().Paused = true;
            foreach (var t in Object.FindObjectsByType<SnowTD.Defense.Turret>(FindObjectsSortMode.None)) t.gameObject.SetActive(false);
            _manager.DespawnAll();
            yield return null;
        }

        static ZombieDefinition Type(string displayName) =>
            Resources.FindObjectsOfTypeAll<ZombieDefinition>().First(d => d.displayName == displayName);

        static Transform Figure(PawnRenderer pawn) => pawn.transform.Find("Figure");

        IEnumerator MovePlayer(Vector2 position)
        {
            _player.GetComponent<Rigidbody2D>().position = position;
            _player.transform.position = position;
            yield return null;
        }

        IEnumerator Wait(float seconds)
        {
            float end = Time.time + seconds;
            while (Time.time < end) yield return null;
        }

        [UnityTest]
        public IEnumerator ShotZombie_IsKnockedBack_ThenFallsAwayFromTheShooter()
        {
            TestScene.RemoveAllies();
            yield return MovePlayer(new Vector2(-26.5f, -26.5f));
            var z = _manager.Spawn(Type("Ходок"), new Vector2(0.5f, -6.5f));
            yield return null;
            var figure = Figure(z.Pawn);
            float restX = figure.localPosition.x;

            // A light round from the west: the body is shoved east and springs back.
            z.Health.TakeDamage(new DamageInfo(5f, DamageKind.Melee, z.transform.position, Vector2.right, null));
            float shoved = 0f;
            float scale = z.Pawn.transform.lossyScale.x;
            for (int i = 0; i < 10; i++) { yield return null; shoved = Mathf.Max(shoved, (figure.localPosition.x - restX) * scale); }
            Assert.Greater(shoved, 0.01f, "a hit shoves the body along the blow");
            yield return Wait(0.5f);
            Assert.That(figure.localPosition.x - restX, Is.EqualTo(0f).Within(0.01f), "and it settles back");

            z.Health.TakeDamage(new DamageInfo(999f, DamageKind.Melee, z.transform.position, Vector2.right, null));
            yield return null;
            Assert.Less(Mathf.Abs(z.Pawn.FigureAngle), 45f, "the fall takes time, not one frame");
            yield return Wait(0.8f);
            Assert.That(z.Pawn.FigureAngle, Is.EqualTo(-90f).Within(2f), "shot from the west, it falls east (clockwise)");
            Assert.Greater(figure.localPosition.x * z.Pawn.transform.lossyScale.x, 0.15f, "and slides along the blow");
        }

        [UnityTest]
        public IEnumerator Zombie_WindsUpAndLungesAtTheHero()
        {
            TestScene.RemoveAllies();
            yield return MovePlayer(new Vector2(0.5f, -1.5f));
            var z = _manager.Spawn(Type("Ходок"), new Vector2(4.5f, -1.5f));
            z.Facing = 90f; // facing west, toward the player

            float start = _playerHealth.Current;
            float end = Time.time + 8f;
            while (Time.time < end && _playerHealth.Current >= start) yield return null;
            Assert.Less(_playerHealth.Current, start, "the walker reaches the hero");

            // Track the figure along the line to the hero over a few more blows: back on the wind-up, forward on the lunge.
            var figure = Figure(z.Pawn);
            float toward = float.MinValue, away = float.MaxValue;
            end = Time.time + 3f;
            while (Time.time < end && _playerHealth.IsAlive)
            {
                Vector2 dir = ((Vector2)_player.transform.position - (Vector2)z.transform.position).normalized;
                float along = Vector2.Dot((Vector2)(figure.localPosition - new Vector3(0f, figure.localPosition.y, 0f)) * z.Pawn.transform.lossyScale.x, dir);
                toward = Mathf.Max(toward, along);
                away = Mathf.Min(away, along);
                yield return null;
            }
            Assert.Greater(toward, 0.08f, "the lunge carries the body at the hero");
            Assert.Less(away, -0.02f, "the wind-up leans it back first");
        }

        [UnityTest]
        public IEnumerator Ally_ChopsWithAnAxe_AndTheTreeFallsAwayFromHim()
        {
            var kotov = Ally.All.First(a => a.DisplayName == "Сергей Котов");
            foreach (var other in Ally.All.Where(a => a != kotov).ToArray()) other.gameObject.SetActive(false);
            var tree = ResourceNode.All.Where(n => n.Kind == ResourceNodeKind.Tree)
                .OrderBy(n => Vector2.Distance(n.Position, kotov.Position)).First();
            var pawn = kotov.GetComponentInChildren<PawnRenderer>();
            var axe = Resources.FindObjectsOfTypeAll<PawnSpriteSet>().First().Tool(PawnTool.Axe);
            kotov.OrderGather(tree);

            float end = Time.time + 40f;
            while (Time.time < end && !(pawn.IsWorking && pawn.WeaponRenderer.sprite == axe)) yield return null;
            Assert.IsTrue(pawn.IsWorking, "the ally gets to work");
            Assert.AreEqual(PawnTool.Axe, pawn.WorkTool);
            Assert.AreSame(axe, pawn.WeaponRenderer.sprite, "the rifle is put away, the axe is out");

            end = Time.time + 3f;
            while (Time.time < end && HitShake.ActiveCount == 0) yield return null;
            Assert.Greater(HitShake.ActiveCount, 0, "the blows make the tree sway");

            float side = Mathf.Sign(tree.Position.x - kotov.Position.x);
            tree.Work(999f, new Carry(999f)); // the last blows
            var falling = Object.FindFirstObjectByType<FallingTree>();
            Assert.IsNotNull(falling, "the crown comes down");
            yield return Wait(FallingTree.FallSeconds + FallingTree.BounceSeconds + 0.1f);
            Assert.That(Mathf.DeltaAngle(0f, falling.transform.eulerAngles.z), Is.EqualTo(-side * 90f).Within(2f), "away from the woodcutter");
            yield return Wait(FallingTree.LieSeconds + FallingTree.FadeSeconds + 0.3f);
            Assert.IsTrue(falling == null, "then it is gone, the stump stays");
        }

        [UnityTest]
        public IEnumerator BlowOnAWall_ShakesTheTile_ThenPutsItBack()
        {
            var walls = Object.FindFirstObjectByType<WallHealthMap>();
            var tiles = walls.GetComponent<Tilemap>();
            var pos = Vector3Int.zero;
            foreach (var p in tiles.cellBounds.allPositionsWithin)
                if (tiles.HasTile(p)) { pos = p; break; }
            var cell = new Vector2Int(pos.x, pos.y);
            Vector2 center = new Vector2(cell.x + 0.5f, cell.y + 0.5f);
            StructureImpact.Hit(center, center + Vector2.left * 1.2f, 30f);
            Assert.IsTrue(walls.IsShaking(cell), "the struck tile shudders");
            yield return Wait(0.3f);
            yield return null; // the shake is ticked in LateUpdate: after one long frame the wait ends before it
            Assert.IsFalse(walls.IsShaking(cell));
            Assert.AreEqual(Matrix4x4.identity, tiles.GetTransformMatrix(pos), "and stands where it stood");
        }
    }
}
