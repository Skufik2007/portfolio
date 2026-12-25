using System.IO;
using NUnit.Framework;
using SnowTD.Saves;
using UnityEngine;

namespace SnowTD.Tests
{
    /// <summary>Stage 12b: the save file on disk, in a temp folder of its own.</summary>
    public class SaveFileTests
    {
        string _folder, _path;

        [SetUp]
        public void SetUp()
        {
            _folder = Path.Combine(Application.temporaryCachePath, "SaveFileTests_" + System.Guid.NewGuid().ToString("N"));
            _path = Path.Combine(_folder, "run.save");
        }

        [TearDown]
        public void TearDown() { if (Directory.Exists(_folder)) Directory.Delete(_folder, true); }

        static RunSave Sample(int day = 3)
        {
            var save = new RunSave { scene = "Forest", location = "Лесной хутор", day = day, phaseElapsed = 0.125f, playSeconds = 1234.567f, kills = 41 };
            save.camp = new CampSave { position = new Vector2(80.5f, 60.5f), health = 731.3f, level = 2 };
            save.hero.health = 63.21f;
            save.hero.position = new Vector2(81.234567f, 59.876543f);
            save.hero.guns.Add(new GunSave { weapon = "Weapon_Pump_Tundra", ammo = "Ammo_12g_Buck", magazine = 4, mode = 1 });
            save.hero.guns.Add(new GunSave { weapon = "", ammo = "" });
            save.hero.rounds.Add(new CountSave("Ammo_12g_Buck", 17));
            save.allies.Add(new AllySave { definition = "Survivor_Kotov", downed = true, downSeconds = 12.5f });
            save.walls.Add(new WallSave { cell = new Vector2Int(-3, 7) });
            save.nodes.Add(new NodeSave { position = new Vector2(10.5f, 4.5f), left = new[] { 0, 2 } });
            save.radio.drones.Add(33.5f);
            save.revealedRooms.Add(new Vector2Int(5, 6));
            return save;
        }

        static string Json(RunSave s) => JsonUtility.ToJson(s);

        [Test]
        public void RoundTrip_KeepsEverything()
        {
            SaveFile.Write(_path, Sample());
            var read = SaveFile.Read(_path);
            Assert.AreEqual(SaveStatus.Ok, read.Status);
            Assert.IsFalse(read.FromSpare);
            Assert.AreEqual(Json(Sample()), Json(read.Save));
            Assert.AreEqual("Лесной хутор", read.Save.location);
            Assert.AreEqual(81.234567f, read.Save.hero.position.x);
            Assert.AreEqual(2, read.Save.NightsSurvived);
        }

        [Test]
        public void Missing_IsNoSave()
        {
            Assert.AreEqual(SaveStatus.None, SaveFile.Read(_path).Status);
        }

        [Test]
        public void SecondWrite_KeepsThePreviousDawnAsASpare_AndNoTempFile()
        {
            SaveFile.Write(_path, Sample(2));
            SaveFile.Write(_path, Sample(3));
            Assert.AreEqual(3, SaveFile.Read(_path).Save.day);
            Assert.AreEqual(2, SaveFile.Decode(File.ReadAllText(_path + SaveFile.SpareSuffix)).Save.day);
            Assert.IsFalse(File.Exists(_path + SaveFile.TempSuffix));
        }

        [TestCase("truncated")]
        [TestCase("flipped")]
        [TestCase("empty")]
        [TestCase("garbage")]
        public void DamagedFile_IsRefused_AndTheSpareTakesOver(string damage)
        {
            SaveFile.Write(_path, Sample(2));
            string text = File.ReadAllText(_path);
            string bad = damage switch
            {
                "truncated" => text.Substring(0, text.Length / 2),
                "flipped" => text.Replace("\"kills\":41", "\"kills\":99"),
                "empty" => string.Empty,
                _ => "{ это не сохранение }",
            };
            Assert.AreNotEqual(text, bad);
            File.WriteAllText(_path, bad);
            Assert.AreEqual(SaveStatus.Damaged, SaveFile.Read(_path).Status, "no spare yet");

            File.WriteAllText(_path, text);
            SaveFile.Write(_path, Sample(3));
            File.WriteAllText(_path, bad);
            var read = SaveFile.Read(_path);
            Assert.AreEqual(SaveStatus.Ok, read.Status);
            Assert.IsTrue(read.FromSpare);
            Assert.AreEqual(2, read.Save.day);
        }

        [Test]
        public void WritingOverADamagedFile_DoesNotLoseTheGoodSpare()
        {
            SaveFile.Write(_path, Sample(2));
            SaveFile.Write(_path, Sample(3));
            File.WriteAllText(_path, "torn");
            SaveFile.Write(_path, Sample(4));
            Assert.AreEqual(4, SaveFile.Read(_path).Save.day);
            Assert.AreEqual(2, SaveFile.Decode(File.ReadAllText(_path + SaveFile.SpareSuffix)).Save.day);
        }

        [TestCase(RunSave.Version + 1)]
        [TestCase(0)]
        public void OtherVersion_IsIncompatible(int version)
        {
            Directory.CreateDirectory(_folder);
            File.WriteAllText(_path, SaveFile.Encode(Sample(), version));
            Assert.AreEqual(SaveStatus.Incompatible, SaveFile.Read(_path).Status);
        }

        [Test]
        public void SaveWithoutARun_IsRefused()
        {
            Assert.AreEqual(SaveStatus.Damaged, SaveFile.Decode(SaveFile.Encode(new RunSave())).Status);
        }

        [Test]
        public void Delete_RemovesTheSpareToo()
        {
            SaveFile.Write(_path, Sample(2));
            SaveFile.Write(_path, Sample(3));
            SaveFile.Delete(_path);
            Assert.AreEqual(SaveStatus.None, SaveFile.Read(_path).Status);
            Assert.IsEmpty(Directory.GetFiles(_folder));
        }
    }
}
