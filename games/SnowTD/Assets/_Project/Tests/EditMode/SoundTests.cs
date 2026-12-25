using NUnit.Framework;
using SnowTD.Audio;
using UnityEngine;

namespace SnowTD.Tests
{
    /// <summary>Stage 12a: how far sounds carry, the voice pool's limits and the saved volume.</summary>
    public class SoundTests
    {
        [Test]
        public void Attenuation_FullNear_SilentFar_FallsInBetween()
        {
            Assert.AreEqual(1f, SoundMath.Attenuation(0f, 10f, 30f));
            Assert.AreEqual(1f, SoundMath.Attenuation(10f, 10f, 30f));
            Assert.AreEqual(0f, SoundMath.Attenuation(30f, 10f, 30f));
            Assert.AreEqual(0f, SoundMath.Attenuation(80f, 10f, 30f));
            float mid = SoundMath.Attenuation(20f, 10f, 30f), later = SoundMath.Attenuation(25f, 10f, 30f);
            Assert.That(mid, Is.InRange(0.1f, 0.5f));
            Assert.Less(later, mid);
        }

        [Test]
        public void Pan_FollowsTheSide_AndNeverFillsOneEar()
        {
            Assert.AreEqual(0f, SoundMath.Pan(0f, 12f));
            Assert.Greater(SoundMath.Pan(6f, 12f), 0f);
            Assert.Less(SoundMath.Pan(-6f, 12f), 0f);
            Assert.AreEqual(SoundMath.MaxPan, SoundMath.Pan(100f, 12f), 1e-5f);
            Assert.Less(SoundMath.MaxPan, 1f);
        }

        [Test]
        public void Voices_OverTheLimit_TheOldestOfTheSameSoundIsReplaced()
        {
            var v = new SoundVoices(8, 40);
            int a = v.Take(SoundId.ShotRifle, 0.7f, 1f, 2, 0f, 0f);
            int b = v.Take(SoundId.ShotRifle, 0.7f, 1f, 2, 0f, 0.1f);
            int c = v.Take(SoundId.ShotRifle, 0.7f, 1f, 2, 0f, 0.2f);
            Assert.AreNotEqual(a, b);
            Assert.AreEqual(a, c, "the third shot takes the first one's voice");
            Assert.AreEqual(2, v.Playing(SoundId.ShotRifle, 0.25f));
        }

        [Test]
        public void Voices_Cooldown_BlocksAQuickRepeat()
        {
            var v = new SoundVoices(8, 40);
            Assert.GreaterOrEqual(v.Take(SoundId.Hurt, 0.7f, 0.5f, 2, 0.45f, 0f), 0);
            Assert.AreEqual(-1, v.Take(SoundId.Hurt, 0.7f, 0.5f, 2, 0.45f, 0.2f));
            Assert.GreaterOrEqual(v.Take(SoundId.Hurt, 0.7f, 0.5f, 2, 0.45f, 0.5f), 0);
        }

        [Test]
        public void Voices_PoolFull_ALouderSoundReplacesTheQuietest_AQuieterOneIsDropped()
        {
            var v = new SoundVoices(2, 40);
            v.Take(SoundId.Footstep, 0.2f, 5f, 4, 0f, 0f);
            v.Take(SoundId.ZombieGroan, 0.5f, 5f, 4, 0f, 0f);
            Assert.AreEqual(-1, v.Take(SoundId.Crow, 0.1f, 5f, 4, 0f, 0.1f), "quieter than everything playing");
            Assert.GreaterOrEqual(v.Take(SoundId.Explosion, 1f, 5f, 4, 0f, 0.1f), 0);
            Assert.AreEqual(0, v.Playing(SoundId.Footstep, 0.2f), "the footstep was the quietest");
            Assert.AreEqual(1, v.Playing(SoundId.ZombieGroan, 0.2f));
        }

        [Test]
        public void Voices_FinishedSlots_AreFreeAgain()
        {
            var v = new SoundVoices(1, 40);
            int s = v.Take(SoundId.Click, 0.5f, 0.1f, 1, 0f, 0f);
            Assert.IsTrue(v.IsBusy(s, 0.05f));
            Assert.IsFalse(v.IsBusy(s, 0.2f));
            Assert.AreEqual(s, v.Take(SoundId.Footstep, 0.1f, 0.1f, 1, 0f, 0.2f));
        }

        [Test]
        public void Volume_IsClamped_AndKept()
        {
            float saved = VolumeSettings.Music;
            try
            {
                VolumeSettings.Music = 1.7f;
                Assert.AreEqual(1f, VolumeSettings.Music);
                VolumeSettings.Music = 0.25f;
                Assert.AreEqual(0.25f, PlayerPrefs.GetFloat(VolumeSettings.MusicKey), 1e-5f);
            }
            finally { VolumeSettings.Music = saved; }
        }
    }
}
