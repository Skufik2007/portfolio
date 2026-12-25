using System;

namespace SnowTD.World
{
    public enum DayPhase { Morning, Day, Evening, Night }

    /// <summary>Durations of one location's day/night loop, in seconds of game time.</summary>
    [Serializable]
    public struct DayCycleTimings
    {
        public float morning;
        public float day;
        public float evening;
        public float night;
        public int days;

        public DayCycleTimings(float morning, float day, float evening, float night, int days)
        {
            this.morning = morning;
            this.day = day;
            this.evening = evening;
            this.night = night;
            this.days = days;
        }
    }

    /// <summary>
    /// Pure clock for a location: Morning → Day → Evening (the "dark in 60 s" warning) → Night, repeated for
    /// <see cref="DayCycleTimings.days"/> days (0 = endless). After the last night the location is complete.
    /// </summary>
    public sealed class DayCycle
    {
        readonly DayCycleTimings _t;

        public DayPhase Phase { get; private set; } = DayPhase.Morning;
        /// <summary>1-based day number; night N follows day N.</summary>
        public int Day { get; private set; } = 1;
        public float PhaseElapsed { get; private set; }
        public bool LocationComplete { get; private set; }

        public int TotalDays => _t.days;
        /// <summary>No last day: the location ends by leaving it, not by the clock.</summary>
        public bool Endless => _t.days == 0;
        public bool IsFinalNight => !Endless && Day == _t.days && Phase == DayPhase.Night;
        public float PhaseDuration => Duration(Phase);
        public float PhaseRemaining => Math.Max(0f, PhaseDuration - PhaseElapsed);
        public float Phase01 => PhaseDuration > 0f ? Math.Clamp(PhaseElapsed / PhaseDuration, 0f, 1f) : 1f;

        /// <summary>Seconds until night starts (0 during the night).</summary>
        public float UntilDark => Phase switch
        {
            DayPhase.Morning => PhaseRemaining + _t.day + _t.evening,
            DayPhase.Day => PhaseRemaining + _t.evening,
            DayPhase.Evening => PhaseRemaining,
            _ => 0f,
        };

        public event Action<DayPhase, int> PhaseChanged;
        public event Action Completed;

        public DayCycle(DayCycleTimings timings)
        {
            if (timings.days < 0) throw new ArgumentOutOfRangeException(nameof(timings), "days >= 0 (0 = endless)");
            _t = timings;
        }

        public float Duration(DayPhase p) => p switch
        {
            DayPhase.Morning => _t.morning,
            DayPhase.Day => _t.day,
            DayPhase.Evening => _t.evening,
            _ => _t.night,
        };

        public void Tick(float dt)
        {
            if (LocationComplete || dt <= 0f) return;
            PhaseElapsed += dt;
            // Loop: a large dt (or zero-length phases) can cross several phases in one tick.
            while (!LocationComplete && PhaseElapsed >= PhaseDuration)
            {
                float overflow = PhaseElapsed - PhaseDuration;
                Advance();
                PhaseElapsed = overflow;
            }
        }

        /// <summary>Jumps straight to the next phase (debug "skip", tests).</summary>
        public void Skip()
        {
            if (LocationComplete) return;
            Advance();
            PhaseElapsed = 0f;
        }

        /// <summary>Sets the clock to a saved morning without raising events: nothing dawned, the game was loaded.</summary>
        public void RestoreMorning(int day, float elapsed)
        {
            Day = Math.Max(1, day);
            Phase = DayPhase.Morning;
            PhaseElapsed = Math.Clamp(elapsed, 0f, _t.morning);
            LocationComplete = false;
        }

        void Advance()
        {
            switch (Phase)
            {
                case DayPhase.Morning: Phase = DayPhase.Day; break;
                case DayPhase.Day: Phase = DayPhase.Evening; break;
                case DayPhase.Evening: Phase = DayPhase.Night; break;
                default:
                    if (!Endless && Day >= _t.days)
                    {
                        LocationComplete = true;
                        Completed?.Invoke();
                        return;
                    }
                    Day++;
                    Phase = DayPhase.Morning;
                    break;
            }
            PhaseChanged?.Invoke(Phase, Day);
        }
    }
}
