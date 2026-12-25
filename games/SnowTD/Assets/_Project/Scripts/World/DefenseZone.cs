using System;
using SnowTD.AI;
using SnowTD.Allies;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// The defence stage of a journey night: the map closes in to a square arena around the campfire. Whoever is
    /// outside at nightfall is brought to its edge, zombies outside are gone, nobody of the squad leaves until dawn,
    /// and night waves form along the arena's edge. Fog or a blizzard hides what lies beyond.
    /// </summary>
    public sealed class DefenseZone : MonoBehaviour
    {
        const float KeepMargin = 0.6f;
        const float ArrivalMargin = 1.5f;

        Rigidbody2D _hero;

        public static DefenseZone Current { get; private set; }
        public bool Active { get; private set; }
        public RectInt Arena { get; private set; }
        public NightEdgeKind EdgeKind { get; private set; }
        public event Action Changed;

        void Awake() => Current = this;

        void Start()
        {
            var hero = FindFirstObjectByType<PlayerController>();
            if (hero != null) _hero = hero.GetComponent<Rigidbody2D>();
            if (DayNightController.Instance != null) DayNightController.Instance.PhaseChanged += OnPhaseChanged;
        }

        void OnDestroy()
        {
            if (Current == this) Current = null;
            if (DayNightController.Instance != null) DayNightController.Instance.PhaseChanged -= OnPhaseChanged;
        }

        void OnPhaseChanged(DayPhase phase, int day)
        {
            if (phase == DayPhase.Night) Close(day);
            else if (phase == DayPhase.Morning) Open();
        }

        /// <summary>
        /// Shrinks the location to the arena around the campfire for night <paramref name="night"/>. Idempotent: the wave
        /// director calls it before planning so waves form on the arena edge whichever nightfall handler runs first.
        /// </summary>
        public void Close(int night)
        {
            var core = BaseCore.Current;
            var flow = FlowFieldService.Instance;
            if (Active || !Location.Active || core == null || flow == null) return;

            Arena = BaseArea.Arena(core.Cell, Location.Instance.Config.arenaSize, flow.MapRect);
            EdgeKind = NightEdge.Pick(night);
            if (ZombieManager.Instance != null) ZombieManager.Instance.DespawnOutside(Arena);
            Bring(_hero, ArrivalMargin);
            foreach (var a in Ally.All) Bring(a.GetComponent<Rigidbody2D>(), ArrivalMargin);
            Active = true;
            Notifications.Post(EdgeKind == NightEdgeKind.Blizzard ? "Ночь: метель сомкнулась вокруг лагеря" : "Ночь: туман сомкнулся вокруг лагеря", NoticeKind.Warning);
            Changed?.Invoke();
        }

        public void Open()
        {
            if (!Active) return;
            Active = false;
            Changed?.Invoke();
        }

        void FixedUpdate()
        {
            if (!Active) return;
            Bring(_hero, KeepMargin);
            foreach (var a in Ally.All) Bring(a.GetComponent<Rigidbody2D>(), KeepMargin);
        }

        /// <summary>Moves a body back inside the arena when it is out (or too close to the edge).</summary>
        void Bring(Rigidbody2D body, float margin)
        {
            if (body == null) return;
            Vector2 p = body.position;
            Vector2 inside = BaseArea.ClampInside(p, Arena, margin);
            if (inside == p) return;
            body.position = inside;
            body.transform.position = inside;
        }
    }
}
