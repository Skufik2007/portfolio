using System.Collections.Generic;
using NUnit.Framework;
using SnowTD.Combat;
using UnityEngine;

namespace SnowTD.Tests
{
    /// <summary>Fire modes, rate of fire, reload kinds, ammo change and fire-mode cycling of WeaponState.</summary>
    public class WeaponStateTests
    {
        const float Shot = 0.1f; // 600 rounds per minute

        readonly List<AmmoType> _ammo = new List<AmmoType>();

        [TearDown]
        public void TearDown()
        {
            foreach (var a in _ammo) Object.DestroyImmediate(a);
            _ammo.Clear();
        }

        static WeaponStats MakeStats(FireMode modes = FireMode.Semi, bool singleRound = false, Caliber caliber = Caliber.Pistol9)
        {
            return new WeaponStats
            {
                roundsPerMinute = 600f,
                magazineSize = 10,
                fireModes = modes,
                caliber = caliber,
                burstCount = 3,
                tacticalReloadSeconds = 2f,
                fastReloadSeconds = 1f,
                singleRoundReload = singleRound,
                perRoundSeconds = 0.5f,
            };
        }

        AmmoType MakeAmmo(Caliber caliber = Caliber.Pistol9)
        {
            var ammo = ScriptableObject.CreateInstance<AmmoType>();
            ammo.caliber = caliber;
            _ammo.Add(ammo);
            return ammo;
        }

        static AmmoPouch PouchWith(AmmoType ammo, int count)
        {
            var pouch = new AmmoPouch();
            pouch.Add(ammo, count);
            return pouch;
        }

        [Test]
        public void Trigger_SemiPressed_FiresOneShot()
        {
            var weapon = new WeaponState(MakeStats(FireMode.Semi), MakeAmmo(), 10);
            Assert.AreEqual(1, weapon.Trigger(true, true));
            Assert.AreEqual(9, weapon.Magazine);
        }

        [Test]
        public void Trigger_SemiHeldOnly_DoesNotFire()
        {
            var weapon = new WeaponState(MakeStats(FireMode.Semi), MakeAmmo(), 10);
            Assert.AreEqual(0, weapon.Trigger(false, true));
            Assert.AreEqual(10, weapon.Magazine);
        }

        [Test]
        public void Trigger_SemiHeldAfterPress_DoesNotRepeat()
        {
            var pouch = new AmmoPouch();
            var weapon = new WeaponState(MakeStats(FireMode.Semi), MakeAmmo(), 10);
            Assert.AreEqual(1, weapon.Trigger(true, true));
            weapon.Tick(Shot, pouch);
            Assert.AreEqual(0, weapon.Trigger(false, true));
        }

        [Test]
        public void Trigger_AutoHeld_FiresAgainAfterCooldown()
        {
            var ammo = MakeAmmo();
            var pouch = PouchWith(ammo, 30);
            var weapon = new WeaponState(MakeStats(FireMode.Auto), ammo, 10);
            Assert.AreEqual(1, weapon.Trigger(true, true));
            Assert.AreEqual(0, weapon.Trigger(false, true));
            weapon.Tick(Shot, pouch);
            Assert.AreEqual(1, weapon.Trigger(false, true));
        }

        [Test]
        public void Trigger_AutoReleased_DoesNotFire()
        {
            var ammo = MakeAmmo();
            var pouch = PouchWith(ammo, 30);
            var weapon = new WeaponState(MakeStats(FireMode.Auto), ammo, 10);
            Assert.AreEqual(1, weapon.Trigger(true, true));
            weapon.Tick(Shot, pouch);
            Assert.AreEqual(0, weapon.Trigger(false, false));
        }

        [Test]
        public void Trigger_BurstPressed_FiresBurstCountShots()
        {
            var ammo = MakeAmmo();
            var pouch = PouchWith(ammo, 30);
            var weapon = new WeaponState(MakeStats(FireMode.Burst), ammo, 10);

            int total = weapon.Trigger(true, false);
            for (int i = 0; i < 5; i++)
            {
                weapon.Tick(Shot, pouch);
                total += weapon.Trigger(false, false);
            }

            Assert.AreEqual(3, total);
            Assert.AreEqual(0, weapon.BurstRemaining);
            Assert.AreEqual(7, weapon.Magazine);
        }

        [Test]
        public void Trigger_EmptyMagazinePressed_SetsDryFiredAndReturnsZero()
        {
            var weapon = new WeaponState(MakeStats(FireMode.Semi), MakeAmmo(), 0);
            Assert.AreEqual(0, weapon.Trigger(true, true));
            Assert.IsTrue(weapon.DryFired);
        }

        [Test]
        public void Tick_AfterDryFire_ClearsDryFired()
        {
            var weapon = new WeaponState(MakeStats(FireMode.Semi), MakeAmmo(), 0);
            weapon.Trigger(true, true);
            weapon.Tick(0.016f, new AmmoPouch());
            Assert.IsFalse(weapon.DryFired);
        }

        [Test]
        public void StartReload_Tactical_KeepsRoundsAndTakesOnlyDifference()
        {
            var ammo = MakeAmmo();
            var pouch = PouchWith(ammo, 30);
            var weapon = new WeaponState(MakeStats(), ammo, 4);

            Assert.IsTrue(weapon.StartReload(ReloadKind.Tactical, pouch));
            weapon.Tick(1f, pouch);
            Assert.IsTrue(weapon.IsReloading);
            Assert.AreEqual(4, weapon.Magazine);

            weapon.Tick(1f, pouch);
            Assert.IsFalse(weapon.IsReloading);
            Assert.AreEqual(10, weapon.Magazine);
            Assert.AreEqual(24, pouch.Count(ammo));
        }

        [Test]
        public void StartReload_Fast_DiscardsRoundsAndRefillsFully()
        {
            var ammo = MakeAmmo();
            var pouch = PouchWith(ammo, 30);
            var weapon = new WeaponState(MakeStats(), ammo, 4);

            Assert.IsTrue(weapon.StartReload(ReloadKind.Fast, pouch));
            weapon.Tick(0.5f, pouch);
            Assert.IsTrue(weapon.IsReloading);
            weapon.Tick(0.5f, pouch);

            Assert.IsFalse(weapon.IsReloading);
            Assert.AreEqual(10, weapon.Magazine);
            Assert.AreEqual(20, pouch.Count(ammo));
        }

        [Test]
        public void StartReload_MagazineFull_ReturnsFalse()
        {
            var ammo = MakeAmmo();
            var weapon = new WeaponState(MakeStats(), ammo, 10);
            Assert.IsFalse(weapon.StartReload(ReloadKind.Tactical, PouchWith(ammo, 30)));
            Assert.IsFalse(weapon.IsReloading);
        }

        [Test]
        public void StartReload_EmptyPouch_ReturnsFalse()
        {
            var weapon = new WeaponState(MakeStats(), MakeAmmo(), 4);
            Assert.IsFalse(weapon.StartReload(ReloadKind.Tactical, new AmmoPouch()));
            Assert.IsFalse(weapon.IsReloading);
        }

        [Test]
        public void Tick_SingleRoundReload_LoadsOneRoundPerPerRoundSeconds()
        {
            var ammo = MakeAmmo();
            var pouch = PouchWith(ammo, 30);
            var weapon = new WeaponState(MakeStats(FireMode.Semi, true), ammo, 0);

            Assert.IsTrue(weapon.StartReload(ReloadKind.Fast, pouch));
            weapon.Tick(0.5f, pouch);
            Assert.AreEqual(1, weapon.Magazine);
            Assert.AreEqual(29, pouch.Count(ammo));
            Assert.IsTrue(weapon.IsReloading);

            weapon.Tick(0.5f, pouch);
            Assert.AreEqual(2, weapon.Magazine);
            Assert.AreEqual(28, pouch.Count(ammo));
        }

        [Test]
        public void Trigger_SingleRoundReloadPressedWithRounds_InterruptsAndFires()
        {
            var ammo = MakeAmmo();
            var pouch = PouchWith(ammo, 30);
            var weapon = new WeaponState(MakeStats(FireMode.Semi, true), ammo, 0);

            weapon.StartReload(ReloadKind.Tactical, pouch);
            weapon.Tick(0.5f, pouch);
            Assert.AreEqual(1, weapon.Magazine);

            Assert.AreEqual(1, weapon.Trigger(true, true));
            Assert.IsFalse(weapon.IsReloading);
            Assert.AreEqual(0, weapon.Magazine);
        }

        [Test]
        public void Trigger_SingleRoundReloadPressedEmpty_DoesNotInterrupt()
        {
            var ammo = MakeAmmo();
            var pouch = PouchWith(ammo, 30);
            var weapon = new WeaponState(MakeStats(FireMode.Semi, true), ammo, 0);

            weapon.StartReload(ReloadKind.Tactical, pouch);
            Assert.AreEqual(0, weapon.Trigger(true, true));
            Assert.IsTrue(weapon.IsReloading);
        }

        [Test]
        public void CycleFireMode_SkipsModesNotInFireModes()
        {
            var weapon = new WeaponState(MakeStats(FireMode.Semi | FireMode.Auto), MakeAmmo(), 10);
            Assert.AreEqual(FireMode.Auto, weapon.CycleFireMode());
        }

        [Test]
        public void CycleFireMode_AtLastMode_WrapsToFirst()
        {
            var weapon = new WeaponState(MakeStats(FireMode.Semi | FireMode.Auto), MakeAmmo(), 10);
            weapon.CycleFireMode();
            Assert.AreEqual(FireMode.Semi, weapon.CycleFireMode());
        }

        [Test]
        public void ChangeAmmo_SameCaliber_ReturnsOldMagazineAndStartsReload()
        {
            var oldAmmo = MakeAmmo();
            var newAmmo = MakeAmmo();
            var pouch = PouchWith(oldAmmo, 30);
            pouch.Add(newAmmo, 10);
            var weapon = new WeaponState(MakeStats(), oldAmmo, 4);

            Assert.IsTrue(weapon.ChangeAmmo(newAmmo, pouch));
            Assert.AreSame(newAmmo, weapon.LoadedAmmo);
            Assert.AreEqual(0, weapon.Magazine);
            Assert.AreEqual(34, pouch.Count(oldAmmo));
            Assert.IsTrue(weapon.IsReloading);
        }

        [Test]
        public void ChangeAmmo_DifferentCaliber_ReturnsFalseAndKeepsAmmo()
        {
            var oldAmmo = MakeAmmo(Caliber.Pistol9);
            var rifleAmmo = MakeAmmo(Caliber.Rifle545);
            var pouch = PouchWith(oldAmmo, 30);
            pouch.Add(rifleAmmo, 10);
            var weapon = new WeaponState(MakeStats(), oldAmmo, 4);

            Assert.IsFalse(weapon.ChangeAmmo(rifleAmmo, pouch));
            Assert.AreSame(oldAmmo, weapon.LoadedAmmo);
            Assert.AreEqual(4, weapon.Magazine);
            Assert.AreEqual(10, pouch.Count(rifleAmmo));
            Assert.IsFalse(weapon.IsReloading);
        }
    }
}
