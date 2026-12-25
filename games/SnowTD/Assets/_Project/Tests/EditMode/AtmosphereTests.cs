using NUnit.Framework;
using SnowTD.World;
using UnityEngine;

namespace SnowTD.Tests
{
    /// <summary>Looks of the day: the low sun, no steps between the phases, the storm by day and by night.</summary>
    public class AtmosphereTests
    {
        AtmosphereConfig _looks;
        DayNightConfig _clock;

        [SetUp]
        public void SetUp()
        {
            _looks = ScriptableObject.CreateInstance<AtmosphereConfig>();
            _clock = ScriptableObject.CreateInstance<DayNightConfig>();
        }

        [TearDown]
        public void TearDown()
        {
            Object.DestroyImmediate(_looks);
            Object.DestroyImmediate(_clock);
        }

        AtmosphereLook Calm(DayPhase phase, float phase01) => _looks.Calm(phase, phase01, _clock.dawnLinger);

        [Test]
        public void Morning_HasALowWarmSunOnTheLeft()
        {
            var look = Calm(DayPhase.Morning, 0.5f);
            Assert.Greater(look.sunIntensity, 0.4f, "the sun is up");
            Assert.Less(look.sunOffset.x, 0f, "on the left");
            Assert.Greater(look.sunOffset.y, 0f, "over the view");
            Assert.Greater(look.sunColor.r, look.sunColor.b * 1.5f, "warm");
        }

        [Test]
        public void Evening_SunIsOnTheRightAndRedder()
        {
            var dusk = Calm(DayPhase.Evening, 0f);
            Assert.Greater(dusk.sunIntensity, 0.2f, "still up when the evening begins");
            Assert.Greater(dusk.sunOffset.x, 0f, "on the right");
            Assert.Less(dusk.sunColor.g, Calm(DayPhase.Morning, 0f).sunColor.g, "redder than the dawn");
        }

        [Test]
        public void SettingSun_StaysOnItsSide()
        {
            var half = Calm(DayPhase.Evening, 0.5f);
            var dusk = Calm(DayPhase.Evening, 0f);
            Assert.Less(half.sunIntensity, dusk.sunIntensity, "it fades");
            Assert.Greater(half.sunIntensity, 0f);
            Assert.AreEqual(dusk.sunOffset.x, half.sunOffset.x, 1e-3f, "without sliding over the sky toward a moment that has no sun");
            Assert.AreEqual(dusk.sunColor.r, half.sunColor.r, 1e-3f, "or losing its colour");
        }

        [Test]
        public void NoonAndNight_HaveNoLowSun()
        {
            Assert.AreEqual(0f, Calm(DayPhase.Day, 0.5f).sunIntensity, 1e-4f, "noon");
            Assert.AreEqual(0f, Calm(DayPhase.Night, 0.5f).sunIntensity, 1e-4f, "night");
        }

        [Test]
        public void Phases_FlowIntoOneAnother()
        {
            AssertSame(Calm(DayPhase.Morning, 1f), Calm(DayPhase.Day, 0f), "morning to day");
            AssertSame(Calm(DayPhase.Day, 1f), Calm(DayPhase.Evening, 0f), "day to evening");
            AssertSame(Calm(DayPhase.Evening, 1f), Calm(DayPhase.Night, 0f), "evening to night");
        }

        [Test]
        public void MorningLight_LingersIntoTheDay()
        {
            _clock.LightAt(DayPhase.Morning, 1f, out _, out float dawn);
            _clock.LightAt(DayPhase.Day, 0f, out _, out float first);
            Assert.AreEqual(dawn, first, 1e-4f, "the day begins in the morning light");
            _clock.LightAt(DayPhase.Day, _clock.dawnLinger * 0.5f, out _, out float half);
            Assert.That(half, Is.GreaterThan(dawn).And.LessThan(_clock.dayIntensity), "brightens slowly");
            _clock.LightAt(DayPhase.Day, _clock.dawnLinger, out var colour, out float full);
            Assert.AreEqual(_clock.dayIntensity, full, 1e-4f, "full daylight after that");
            Assert.AreEqual(_clock.dayColor.b, colour.b, 1e-4f);
            Assert.AreEqual(0f, Calm(DayPhase.Day, _clock.dawnLinger).sunIntensity, 1e-4f, "and the low sun is gone with it");
        }

        [Test]
        public void LowSun_NeverAddsUpToABurntSky()
        {
            foreach (var phase in new[] { DayPhase.Morning, DayPhase.Day, DayPhase.Evening })
                for (float t = 0f; t <= 1f; t += 0.02f)
                {
                    _clock.LightAt(phase, t, out var sky, out float intensity);
                    var look = Calm(phase, t);
                    float green = sky.g * intensity + look.sunColor.g * look.sunIntensity;
                    Assert.Less(green, 1.25f, $"{phase} {t:0.00}: snow under the sun turns into a white blot");
                }
        }

        [Test]
        public void Storm_HasNoSun_AndIsDarkerByNight()
        {
            var day = _looks.Storm(1f);
            var night = _looks.Storm(0f);
            Assert.AreEqual(0f, day.sunIntensity);
            Assert.AreEqual(0f, night.sunIntensity);
            AssertSame(_looks.stormDay, day, "noon");
            AssertSame(_looks.stormNight, night, "midnight");
            float between = _looks.Storm(0.5f).vignetteColor.b;
            Assert.That(between, Is.GreaterThan(night.vignetteColor.b).And.LessThan(day.vignetteColor.b), "between the two at dusk");
        }

        static void AssertSame(AtmosphereLook a, AtmosphereLook b, string what)
        {
            Assert.AreEqual(a.bloomThreshold, b.bloomThreshold, 1e-3f, what + ": glow threshold");
            Assert.AreEqual(a.bloomIntensity, b.bloomIntensity, 1e-3f, what + ": glow");
            Assert.AreEqual(a.vignetteIntensity, b.vignetteIntensity, 1e-3f, what + ": vignette");
            Assert.AreEqual(a.vignetteColor.b, b.vignetteColor.b, 1e-3f, what + ": vignette colour");
            Assert.AreEqual(a.exposure, b.exposure, 1e-3f, what + ": exposure");
            Assert.AreEqual(a.contrast, b.contrast, 1e-3f, what + ": contrast");
            Assert.AreEqual(a.saturation, b.saturation, 1e-3f, what + ": saturation");
            Assert.AreEqual(a.highlightTint.b, b.highlightTint.b, 1e-3f, what + ": tint");
            Assert.AreEqual(a.sunIntensity, b.sunIntensity, 1e-3f, what + ": sun");
        }
    }
}
