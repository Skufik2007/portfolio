using System.Linq;
using NUnit.Framework;
using SnowTD.Core;
using SnowTD.Tutorial;
using UnityEngine;

namespace SnowTD.Tests
{
    public class HintBookTests
    {
        bool _danger, _dangerDone, _planned = true, _plannedDone;

        [SetUp]
        public void SetUp() { _danger = _dangerDone = _plannedDone = false; _planned = true; }

        HintBook Book(float limit = 0f, bool afterShown = false) => new HintBook(new[]
        {
            new Hint { Id = "danger", Text = () => "", When = () => _danger, Done = () => _dangerDone, Limit = limit, OnlyAfterShown = afterShown },
            new Hint { Id = "plan", Text = () => "", When = () => _planned, Done = () => _plannedDone },
        });

        static void Run(HintBook book, float seconds) { for (float t = 0f; t < seconds; t += 0.1f) book.Tick(0.1f); }

        [Test]
        public void PressingHint_TakesOver_ThenThePlannedOneComesBack()
        {
            var book = Book();
            Run(book, 1f);
            Assert.AreEqual("plan", book.Current.Id);
            _danger = true;
            Run(book, 0.2f);
            Assert.AreEqual("danger", book.Current.Id);
            _dangerDone = true;
            Run(book, 0.2f);
            Assert.IsNull(book.Current, "a breather after a finished hint");
            Run(book, 2f);
            Assert.AreEqual("plan", book.Current.Id);
        }

        [Test]
        public void SituationPassed_HintStaysLongEnoughToRead()
        {
            var book = Book();
            _planned = false;
            _danger = true;
            Run(book, 1f);
            _danger = false;
            Run(book, 1f);
            Assert.AreEqual("danger", book.Current.Id);
            Run(book, HintBook.MinSeconds);
            Assert.IsNull(book.Current);
            Assert.IsFalse(book.IsFinished("danger"), "not learned: comes back next time");
        }

        [Test]
        public void DoneBeforeBeingTold_IsNeverShown()
        {
            var book = Book();
            _plannedDone = true;
            Run(book, 3f);
            Assert.IsNull(book.Current);
            Assert.IsTrue(book.IsFinished("plan"));
        }

        [Test]
        public void OrdinaryState_CountsOnlyAfterTheHint()
        {
            var book = Book(afterShown: true);
            _dangerDone = true; // warm all along
            Run(book, 1f);
            Assert.IsFalse(book.IsFinished("danger"));
            _dangerDone = false;
            _danger = true;
            Run(book, 1f);
            Assert.AreEqual("danger", book.Current.Id);
            _dangerDone = true;
            Run(book, 0.2f);
            Assert.IsTrue(book.IsFinished("danger"));
        }

        [Test]
        public void Hide_And_Limit_FinishTheHint()
        {
            var book = Book(limit: 3f);
            _danger = true;
            Run(book, 3.5f);
            Assert.IsTrue(book.IsFinished("danger"));
            Run(book, 2f);
            Assert.AreEqual("plan", book.Current.Id);
            book.Hide();
            Run(book, 5f);
            Assert.IsNull(book.Current);
            CollectionAssert.AreEquivalent(new[] { "danger", "plan" }, book.Finished);
        }

        [Test]
        public void Restore_DoesNotStartOver()
        {
            var book = Book();
            book.Restore(new[] { "plan" });
            Run(book, 3f);
            Assert.IsNull(book.Current);
        }

        [Test]
        public void KeyNames_FollowTheBindings()
        {
            var asset = InputDefinition.CreateAsset();
            try
            {
                Assert.AreEqual("WASD", KeyNames.Of(asset, InputDefinition.Move));
                Assert.AreEqual("ЛКМ", KeyNames.Of(asset, InputDefinition.Fire));
                Assert.AreEqual("ПКМ", KeyNames.Of(asset, InputDefinition.Aim));
                Assert.AreEqual("Shift", KeyNames.Of(asset, InputDefinition.Sprint));
                Assert.AreEqual("5", KeyNames.Of(asset, InputDefinition.QuickSlots[0]));
                var reload = asset.FindActionMap(InputDefinition.PlayerMap).FindAction(InputDefinition.Reload);
                UnityEngine.InputSystem.InputActionRebindingExtensions.ApplyBindingOverride(reload, 0, "<Keyboard>/p");
                Assert.AreEqual("[P] ок", KeyNames.Fill("{Reload} ок", asset, "[", "]"));
            }
            finally { Object.DestroyImmediate(asset); }
        }
    }
}
