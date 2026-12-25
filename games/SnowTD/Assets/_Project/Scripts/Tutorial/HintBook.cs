using System;
using System.Collections.Generic;

namespace SnowTD.Tutorial
{
    /// <summary>One thing the player learns by doing it.</summary>
    public sealed class Hint
    {
        public string Id;
        public string Topic;
        /// <summary>Text with {Action} in place of keys; asked again every time, so it can follow the control mode.</summary>
        public Func<string> Text;
        /// <summary>The situation that calls for it.</summary>
        public Func<bool> When;
        /// <summary>The player has done it.</summary>
        public Func<bool> Done;
        /// <summary>Doing it counts only after the hint was shown (states that are normal most of the time, like being warm).</summary>
        public bool OnlyAfterShown;
        /// <summary>Closes by itself after this many seconds on screen, 0 = waits.</summary>
        public float Limit;
        public float ShownSeconds;
    }

    /// <summary>
    /// Decides which single hint is on screen. Hints are listed by importance: a pressing one takes the place of a
    /// planned one, which comes back later. A hint is finished when the player does the thing (even before being told)
    /// or hides it. Pure logic; <see cref="HintsController"/> supplies the situations.
    /// </summary>
    public sealed class HintBook
    {
        /// <summary>A hint whose situation has passed stays this long, so it can be read.</summary>
        public const float MinSeconds = 5f;
        /// <summary>Breather after a finished hint.</summary>
        public const float GapSeconds = 1.5f;

        readonly List<Hint> _hints;
        readonly HashSet<string> _finished = new HashSet<string>();
        float _gap, _current;

        public Hint Current { get; private set; }
        public IReadOnlyCollection<string> Finished => _finished;
        public IReadOnlyList<Hint> All => _hints;

        public HintBook(IEnumerable<Hint> hints) => _hints = new List<Hint>(hints);

        public bool IsFinished(string id) => _finished.Contains(id);

        public void Restore(IEnumerable<string> finished)
        {
            _finished.Clear();
            _finished.UnionWith(finished);
            Current = null;
        }

        /// <summary>The player does not want this one any more.</summary>
        public void Hide()
        {
            if (Current != null) Finish(Current);
        }

        public void Tick(float dt)
        {
            foreach (var h in _hints)
                if (!_finished.Contains(h.Id) && (!h.OnlyAfterShown || h.ShownSeconds > 0f) && h.Done()) Finish(h);

            if (Current != null)
            {
                Current.ShownSeconds += dt;
                _current += dt;
                if (Current.Limit > 0f && Current.ShownSeconds >= Current.Limit) Finish(Current);
            }
            if (_gap > 0f) { _gap -= dt; if (_gap > 0f) return; }

            Hint next = null;
            foreach (var h in _hints)
            {
                if (_finished.Contains(h.Id)) continue;
                bool lingering = h == Current && _current < MinSeconds;
                if (h.When() || lingering) { next = h; break; }
            }
            if (next == Current) return;
            Current = next;
            _current = 0f;
        }

        void Finish(Hint h)
        {
            _finished.Add(h.Id);
            if (h != Current) return;
            Current = null;
            _gap = GapSeconds;
        }
    }
}
