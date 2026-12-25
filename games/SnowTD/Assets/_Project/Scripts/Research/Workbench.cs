using System.Collections.Generic;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Core;
using SnowTD.Economy;
using UnityEngine;

namespace SnowTD.Research
{
    /// <summary>
    /// The camp's workbench: the place where the squad's <see cref="Workshop"/> gets its work done. Nothing moves
    /// unless someone stands at it (the hero holding F, an ally on the «Мастерская» order). Sawing and hammering
    /// are heard a little way off.
    /// </summary>
    public sealed class Workbench : MonoBehaviour, IWorkTarget
    {
        static readonly List<Workbench> AllList = new List<Workbench>();

        [Tooltip("Work is heard this far (tiles), every few seconds.")]
        [SerializeField, Min(0f)] float noiseRadius = 6f;

        float _noiseTimer;
        static string _worker;
        static float _workedAt = -10f;

        /// <summary>Who worked at a bench this moment (window header), null when nobody.</summary>
        public static string Worker => Time.time - _workedAt < 0.3f ? _worker : null;

        public static IReadOnlyList<Workbench> All => AllList;

        /// <summary>Someone asked for the workbench window (a click on a bench, the hotkey).</summary>
        public static event System.Action WindowRequested;
        public static void RequestWindow() => WindowRequested?.Invoke();
        public Vector2 Position => transform.position;

        void Awake() => SnowTD.Core.Layers.MakeLow(gameObject);
        void OnEnable() => AllList.Add(this);
        void OnDisable() => AllList.Remove(this);

        /// <summary>The bench whose footprint covers a world point (clicks).</summary>
        public static Workbench At(Vector2 world)
        {
            foreach (var b in AllList)
            {
                Vector2 d = world - b.Position;
                if (Mathf.Abs(d.x) <= 1f && Mathf.Abs(d.y) <= 0.5f) return b;
            }
            return null;
        }

        /// <summary>Nearest bench within <paramref name="radius"/> of a point.</summary>
        public static Workbench Nearest(Vector2 from, float radius)
        {
            Workbench best = null;
            float bestD = radius * radius;
            foreach (var b in AllList)
            {
                float d = (b.Position - from).sqrMagnitude;
                if (d < bestD) { bestD = d; best = b; }
            }
            return best;
        }

        /// <summary>Seconds of someone's work (already scaled by their skill).</summary>
        public void AddWork(float seconds, string who)
        {
            _worker = who;
            _workedAt = Time.time;
            var bank = BaseStorage.Instance != null ? BaseStorage.Instance.Bank : null;
            Workshop.Current.Work(seconds, bank);
            _noiseTimer -= seconds;
            if (_noiseTimer > 0f) return;
            _noiseTimer = 4f;
            NoiseEvents.Emit(Position, noiseRadius);
        }

        public void Struck(Vector2 from) => StructureImpact.Worked(Position, from);
    }
}
