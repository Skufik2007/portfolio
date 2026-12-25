using System.Linq;
using NUnit.Framework;
using SnowTD.EditorTools;

namespace SnowTD.Tests
{
    public class CreditsTextTests
    {
        [Test]
        public void Credits_CarryTheLicencesThatMustTravelWithTheGame()
        {
            string text = CreditsText.Compose();
            StringAssert.Contains("Andreas Pardeike", text);
            StringAssert.Contains("Fuu Chan", text);
            StringAssert.Contains("TMC", text);
            Assert.AreEqual(2, text.Split(new[] { "Permission is hereby granted" }, System.StringSplitOptions.None).Length - 1, "both MIT texts in full");
        }

        [Test]
        public void Credits_ListEverySoundSourceOnce()
        {
            var sounds = CreditsText.Sounds().ToList();
            Assert.Greater(sounds.Count, 20);
            CollectionAssert.AllItemsAreUnique(sounds);
        }
    }
}
