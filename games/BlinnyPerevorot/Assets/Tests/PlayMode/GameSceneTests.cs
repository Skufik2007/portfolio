using System.Collections;
using Blinny.Game;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace Blinny.Tests
{
    public class GameSceneTests
    {
        [UnityTest]
        public IEnumerator MainScene_FlippingOptimalPath_WinsLevel()
        {
            PlayerPrefs.SetInt("blinny.level", 12); // burnt mode, 4 pancakes
            SceneManager.LoadScene("Main");
            yield return null;

            var game = Object.FindAnyObjectByType<GameController>();
            Assert.IsNotNull(game, "GameController missing from Main scene");
            Assert.AreEqual(4, GameObject.Find("Stack").transform.childCount);

            int guard = 0;
            while (!game.Session.IsWon && guard++ < 20)
            {
                game.Flip(game.Session.Hint());
                yield return new WaitWhile(() => game.Busy);
            }

            Assert.IsTrue(game.Session.IsWon);
            Assert.AreEqual(game.Session.Level.Optimal, game.Session.Moves);
            Assert.AreEqual(4, GameObject.Find("Stack").transform.childCount, "pancakes leaked or lost during flips");
            PlayerPrefs.DeleteKey("blinny.level");
        }
    }
}
