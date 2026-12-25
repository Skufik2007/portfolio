namespace SnowTD.Audio
{
    /// <summary>
    /// Bookkeeping of the voice pool, without Unity objects: which slot a new sound takes, or none. A sound may not
    /// restart within its cooldown; past its voice limit it replaces its own oldest voice; when every slot is busy it
    /// replaces the quietest voice, if that one is quieter than itself.
    /// </summary>
    public sealed class SoundVoices
    {
        struct Slot
        {
            public SoundId Id;
            public float Start, End, Volume;
        }

        readonly Slot[] _slots;
        readonly float[] _lastStart;

        public SoundVoices(int voices, int ids)
        {
            _slots = new Slot[voices];
            for (int i = 0; i < voices; i++) _slots[i].End = float.NegativeInfinity;
            _lastStart = new float[ids];
            for (int i = 0; i < ids; i++) _lastStart[i] = float.NegativeInfinity;
        }

        public int Count => _slots.Length;

        public bool IsBusy(int slot, float now) => _slots[slot].End > now;

        public int Playing(SoundId id, float now)
        {
            int n = 0;
            foreach (var s in _slots) if (s.Id == id && s.End > now) n++;
            return n;
        }

        /// <summary>The slot for a new sound lasting <paramref name="length"/> seconds, or -1 when it is not played.</summary>
        public int Take(SoundId id, float volume, float length, int maxVoices, float cooldown, float now)
        {
            if (now - _lastStart[(int)id] < cooldown) return -1;
            int slot = -1;
            if (Playing(id, now) >= maxVoices)
            {
                float oldest = float.PositiveInfinity;
                for (int i = 0; i < _slots.Length; i++)
                    if (_slots[i].Id == id && _slots[i].End > now && _slots[i].Start < oldest) { oldest = _slots[i].Start; slot = i; }
            }
            else
            {
                for (int i = 0; i < _slots.Length && slot < 0; i++) if (_slots[i].End <= now) slot = i;
                if (slot < 0)
                {
                    float quietest = volume;
                    for (int i = 0; i < _slots.Length; i++)
                        if (_slots[i].Volume < quietest) { quietest = _slots[i].Volume; slot = i; }
                }
            }
            if (slot < 0) return -1;
            _slots[slot] = new Slot { Id = id, Start = now, End = now + length, Volume = volume };
            _lastStart[(int)id] = now;
            return slot;
        }
    }
}
