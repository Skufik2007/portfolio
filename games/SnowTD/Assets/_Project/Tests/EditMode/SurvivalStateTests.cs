using NUnit.Framework;
using SnowTD.Survival;
using SnowTD.World;
using UnityEngine;

namespace SnowTD.Tests
{
    public class SurvivalStateTests
    {
        SurvivalConfig _config;

        [SetUp]
        public void SetUp() => _config = ScriptableObject.CreateInstance<SurvivalConfig>();

        [TearDown]
        public void TearDown()
        {
            Object.DestroyImmediate(_config);
            Weather.Reset();
        }

        [Test]
        public void Cold_FasterAtNightAndInABlizzard_ClothesHelp()
        {
            var day = new BodyTemperature(_config);
            var night = new BodyTemperature(_config);
            var storm = new BodyTemperature(_config);
            for (int i = 0; i < 60; i++)
            {
                day.Tick(1f, 0f, false, 1f);
                night.Tick(1f, 0f, true, 1f);
                storm.Tick(1f, 0f, true, 2.5f);
            }
            Assert.Less(day.Celsius, _config.normalTemperature);
            Assert.Less(night.Celsius, day.Celsius);
            Assert.Less(storm.Celsius, night.Celsius);
            float expectedNight = _config.normalTemperature - _config.coolingNight * 60f * (1f - _config.clothingInsulation);
            Assert.AreEqual(expectedNight, night.Celsius, 1e-3f);
        }

        [Test]
        public void Fire_WarmsBackToNormal_NotAbove()
        {
            var t = new BodyTemperature(_config);
            t.Set(33f);
            for (int i = 0; i < 200; i++) t.Tick(1f, 1f, true, 2.5f);
            Assert.AreEqual(_config.normalTemperature, t.Celsius, 1e-4f);
        }

        [Test]
        public void ColdStages_SlowAndShakeTheHero()
        {
            var s = new SurvivalState(_config);
            Assert.AreEqual(1f, s.SpeedMultiplier);
            s.Temperature.Set(34f);
            Assert.AreEqual(ColdStage.Chilled, s.Temperature.Stage);
            Assert.AreEqual(_config.chillSpeed, s.SpeedMultiplier, 1e-4f);
            Assert.AreEqual(_config.chillSpread, s.SpreadMultiplier, 1e-4f);
            s.Temperature.Set(31f);
            Assert.AreEqual(ColdStage.Frostbitten, s.Temperature.Stage);
            float damage = s.Tick(1f, 0f, false, 1f, out _);
            Assert.AreEqual(_config.frostbiteDamagePerSecond, damage, 0.01f, "frostbite hurts");
        }

        [Test]
        public void ZombieHits_CauseWounds_OneMedkitTreatsAll()
        {
            _config.bleedChance = 1f; _config.fractureChance = 1f; _config.infectChance = 1f;
            var s = new SurvivalState(_config);
            var wounds = s.OnZombieHit(25f, new System.Random(1));
            Assert.AreEqual(WoundResult.Bleeding | WoundResult.Fracture | WoundResult.Infected, wounds);
            Assert.IsTrue(s.Bleeding && s.Fracture && s.Infection > 0f);
            Assert.IsFalse(s.CanSprint, "broken leg: no sprinting");
            Assert.Less(s.SpeedMultiplier, 1f);

            int kits = s.Medkits;
            Assert.IsTrue(s.UseMedkit(0.5f));
            Assert.IsFalse(s.Bleeding); Assert.IsFalse(s.Fracture); Assert.AreEqual(0f, s.Infection);
            Assert.AreEqual(kits - 1, s.Medkits, "one medkit for all of it");
            Assert.IsFalse(s.UseMedkit(1f), "nothing left to treat: the medkit is kept");
        }

        [Test]
        public void Bleeding_Drains_MedkitHealsOverTime()
        {
            _config.bleedChance = 1f;
            var s = new SurvivalState(_config);
            s.OnZombieHit(5f, new System.Random(2));
            Assert.AreEqual(_config.bleedDamagePerSecond, s.Tick(1f, 1f, false, 1f, out _), 1e-3f);
            Assert.IsTrue(s.UseMedkit(0.4f));
            Assert.IsFalse(s.Bleeding, "a medkit also stops bleeding");
            float healed = 0f;
            for (int i = 0; i < 10; i++) { s.Tick(1f, 1f, false, 1f, out float h); healed += h; }
            Assert.AreEqual(_config.medkitHeal, healed, 0.01f);
        }

        [Test]
        public void Infection_GrowsUntilFatal()
        {
            _config.infectChance = 1f; _config.infectPerBite = new Vector2(90f, 90f);
            var s = new SurvivalState(_config);
            s.OnZombieHit(5f, new System.Random(3));
            Assert.IsFalse(s.InfectionFatal);
            for (int i = 0; i < 400 && !s.InfectionFatal; i++) s.Tick(1f, 1f, false, 1f, out _);
            Assert.IsTrue(s.InfectionFatal, "untreated infection kills");
        }

        [Test]
        public void Medkits_CarryLimit_AndRestock()
        {
            var s = new SurvivalState(_config);
            Assert.AreEqual(_config.startingMedkits, s.Medkits);
            Assert.AreEqual(_config.carryMedkits - _config.startingMedkits, s.MedkitsMissing);
            s.AddMedkits(10);
            Assert.AreEqual(_config.carryMedkits, s.Medkits, "carry limit");
            Assert.AreEqual(0, s.MedkitsMissing);
        }

        [Test]
        public void Hunger_FallsAndStarvationHurts_CanBeOff()
        {
            var s = new SurvivalState(_config);
            for (int i = 0; i < 2000; i++) s.Tick(1f, 1f, false, 1f, out _);
            Assert.AreEqual(0f, s.Hunger);
            Assert.AreEqual(_config.starvingDamagePerSecond, s.Tick(1f, 1f, false, 1f, out _), 1e-3f);
            Assert.IsTrue(s.Eat(35f));
            Assert.AreEqual(35f, s.Hunger, 1e-3f);

            _config.hungerEnabled = false;
            var off = new SurvivalState(_config);
            for (int i = 0; i < 2000; i++) off.Tick(1f, 1f, false, 1f, out _);
            Assert.AreEqual(100f, off.Hunger, "hunger can be switched off");
        }

        [Test]
        public void Weather_BlendsFromCalmToBlizzard()
        {
            var w = ScriptableObject.CreateInstance<WeatherConfig>();
            Weather.Set(w, 0f);
            Assert.AreEqual(1f, Weather.ColdMultiplier);
            Weather.Set(w, 1f);
            Assert.AreEqual(w.coldMultiplier, Weather.ColdMultiplier, 1e-4f);
            Assert.AreEqual(w.turretRange, Weather.TurretRangeMultiplier, 1e-4f);
            Weather.Set(w, 0.5f);
            Assert.AreEqual(Mathf.Lerp(1f, w.zombieSight, 0.5f), Weather.ZombieSightMultiplier, 1e-4f);
            Object.DestroyImmediate(w);
        }
    }
}
