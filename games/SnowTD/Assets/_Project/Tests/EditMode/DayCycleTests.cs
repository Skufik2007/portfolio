using System;
using System.Collections.Generic;
using NUnit.Framework;
using SnowTD.World;

namespace SnowTD.Tests
{
    /// <summary>Phase sequencing, day counting, completion and edge cases of the day/night clock.</summary>
    public class DayCycleTests
    {
        // Morning 5 s, Day 20 s, Evening 10 s, Night 30 s: one full day is 65 s.
        static DayCycleTimings Timings(int days = 2) => new DayCycleTimings(5f, 20f, 10f, 30f, days);

        static DayCycle Create(int days = 2) => new DayCycle(Timings(days));

        [Test]
        public void Constructor_Default_StartsMorningDayOne()
        {
            var c = Create();
            Assert.AreEqual(DayPhase.Morning, c.Phase);
            Assert.AreEqual(1, c.Day);
            Assert.AreEqual(0f, c.PhaseElapsed, 1e-4f);
            Assert.IsFalse(c.LocationComplete);
        }

        [Test]
        public void Tick_MorningEnds_EntersDayAndRaisesPhaseChanged()
        {
            var c = Create();
            var changes = new List<(DayPhase, int)>();
            c.PhaseChanged += (p, d) => changes.Add((p, d));

            c.Tick(5f);

            Assert.AreEqual(DayPhase.Day, c.Phase);
            Assert.AreEqual(1, c.Day);
            CollectionAssert.AreEqual(new[] { (DayPhase.Day, 1) }, changes);
        }

        [Test]
        public void Tick_FullCycle_VisitsPhasesInOrderWithDayNumbers()
        {
            var c = Create();
            var changes = new List<(DayPhase, int)>();
            c.PhaseChanged += (p, d) => changes.Add((p, d));

            c.Tick(5f);
            c.Tick(20f);
            c.Tick(10f);
            c.Tick(30f);

            var expected = new[]
            {
                (DayPhase.Day, 1),
                (DayPhase.Evening, 1),
                (DayPhase.Night, 1),
                (DayPhase.Morning, 2),
            };
            CollectionAssert.AreEqual(expected, changes);
            Assert.AreEqual(DayPhase.Morning, c.Phase);
            Assert.AreEqual(2, c.Day);
        }

        [Test]
        public void UntilDark_InMorning_CountsRemainingMorningDayAndEvening()
        {
            var c = Create();
            Assert.AreEqual(35f, c.UntilDark, 1e-4f);

            c.Tick(2f);
            Assert.AreEqual(33f, c.UntilDark, 1e-4f);
        }

        [Test]
        public void UntilDark_InDay_CountsRemainingDayAndEvening()
        {
            var c = Create();
            c.Tick(5f);
            Assert.AreEqual(30f, c.UntilDark, 1e-4f);

            c.Tick(4f);
            Assert.AreEqual(26f, c.UntilDark, 1e-4f);
        }

        [Test]
        public void UntilDark_InEvening_EqualsRemainingEvening()
        {
            var c = Create();
            c.Tick(29f);
            Assert.AreEqual(DayPhase.Evening, c.Phase);
            Assert.AreEqual(6f, c.UntilDark, 1e-4f);
        }

        [Test]
        public void UntilDark_AtNight_IsZero()
        {
            var c = Create();
            c.Tick(35f);
            Assert.AreEqual(DayPhase.Night, c.Phase);
            Assert.AreEqual(0f, c.UntilDark, 1e-4f);
        }

        [Test]
        public void UntilDark_InSecondDayMorning_IncludesLaterDayPhases()
        {
            var c = Create();
            c.Tick(66f);
            Assert.AreEqual(DayPhase.Morning, c.Phase);
            Assert.AreEqual(2, c.Day);
            Assert.AreEqual(34f, c.UntilDark, 1e-4f);
        }

        [Test]
        public void Tick_LargeDelta_CrossesPhasesWithCorrectOverflow()
        {
            var c = Create();
            var changes = new List<(DayPhase, int)>();
            c.PhaseChanged += (p, d) => changes.Add((p, d));

            c.Tick(73f);

            // Day 1 (65 s) + day 2 morning (5 s) = 70 s, leaving 3 s into day 2 Day.
            Assert.AreEqual(DayPhase.Day, c.Phase);
            Assert.AreEqual(2, c.Day);
            Assert.AreEqual(3f, c.PhaseElapsed, 1e-4f);
            Assert.AreEqual(5, changes.Count);
        }

        [Test]
        public void IsFinalNight_OnlyTrueOnNightOfLastDay()
        {
            var c = Create(2);

            c.Tick(40f); // night 1 runs 35..65
            Assert.AreEqual(DayPhase.Night, c.Phase);
            Assert.AreEqual(1, c.Day);
            Assert.IsFalse(c.IsFinalNight);

            c.Tick(65f); // 105: night 2 runs 100..130
            Assert.AreEqual(DayPhase.Night, c.Phase);
            Assert.AreEqual(2, c.Day);
            Assert.IsTrue(c.IsFinalNight);
        }

        [Test]
        public void Tick_PastFinalNight_CompletesLocationAndFiresOnce()
        {
            var c = Create(2);
            int completed = 0;
            c.Completed += () => completed++;

            c.Tick(500f);

            Assert.IsTrue(c.LocationComplete);
            Assert.AreEqual(1, completed);
        }

        [Test]
        public void TickAndSkip_AfterCompletion_ChangeNothing()
        {
            var c = Create(2);
            int completed = 0;
            int changes = 0;
            c.Completed += () => completed++;
            c.PhaseChanged += (p, d) => changes++;

            c.Tick(130f);
            Assert.IsTrue(c.LocationComplete);
            Assert.AreEqual(1, completed);

            var phase = c.Phase;
            var day = c.Day;
            var elapsed = c.PhaseElapsed;
            int changesBefore = changes;

            c.Tick(50f);
            c.Skip();
            c.Tick(1f);

            Assert.AreEqual(1, completed);
            Assert.AreEqual(changesBefore, changes);
            Assert.AreEqual(phase, c.Phase);
            Assert.AreEqual(day, c.Day);
            Assert.AreEqual(elapsed, c.PhaseElapsed, 1e-4f);
            Assert.IsTrue(c.LocationComplete);
        }

        [Test]
        public void Skip_InMorning_JumpsOnePhaseAndResetsElapsed()
        {
            var c = Create();
            var changes = new List<(DayPhase, int)>();
            c.PhaseChanged += (p, d) => changes.Add((p, d));
            c.Tick(3f);

            c.Skip();

            Assert.AreEqual(DayPhase.Day, c.Phase);
            Assert.AreEqual(1, c.Day);
            Assert.AreEqual(0f, c.PhaseElapsed, 1e-4f);
            CollectionAssert.AreEqual(new[] { (DayPhase.Day, 1) }, changes);
        }

        [Test]
        public void Constructor_NegativeDays_Throws()
        {
            Assert.Throws<ArgumentOutOfRangeException>(() => new DayCycle(Timings(-1)));
        }

        [Test]
        public void Endless_NeverCompletes()
        {
            var c = new DayCycle(new DayCycleTimings(1, 1, 1, 1, 0));
            bool done = false;
            c.Completed += () => done = true;
            c.Tick(1000f);
            Assert.IsFalse(done);
            Assert.IsFalse(c.LocationComplete);
            Assert.Greater(c.Day, 100);
        }

        [Test]
        public void Endless_HasNoFinalNight()
        {
            var c = new DayCycle(new DayCycleTimings(1, 1, 1, 1, 0));
            c.Skip(); c.Skip(); c.Skip();
            Assert.AreEqual(DayPhase.Night, c.Phase);
            Assert.IsFalse(c.IsFinalNight);
        }
    }
}
