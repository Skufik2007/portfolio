using System.Collections.Generic;
using System.Linq;
using System.Text;
using SnowTD.AI;
using UnityEngine;

namespace SnowTD.Tests
{
    /// <summary>
    /// Finds zombies that neither move nor strike for a long time although they have somewhere to go. Call Sample every
    /// frame; every new case is described once in Cases.
    /// </summary>
    public sealed class StallWatch
    {
        public const float Seconds = 20f;

        sealed class Track { public Vector2 From; public float Since, LastAttackTimer; public bool Reported; public ZombieDefinition Kind; }

        readonly Dictionary<Zombie, Track> _tracks = new Dictionary<Zombie, Track>();
        public readonly List<string> Cases = new List<string>();
        public Zombie Last { get; private set; }

        /// <summary>True when a new case was found in this frame.</summary>
        public bool Sample()
        {
            bool found = false;
            foreach (var z in ZombieManager.Instance.Active)
            {
                if (!z.IsAlive) { _tracks.Remove(z); continue; }
                Vector2 p = z.transform.position;
                if (!_tracks.TryGetValue(z, out var t) || t.Kind != z.Definition) _tracks[z] = t = new Track { From = p, Since = Time.time, Kind = z.Definition };
                bool struck = z.AttackTimer > t.LastAttackTimer + 0.01f; // reset by a blow
                t.LastAttackTimer = z.AttackTimer;
                if (struck || (p - t.From).sqrMagnitude > 1f || z.State == ZombieState.Stunned)
                {
                    t.From = p;
                    t.Since = Time.time;
                    t.Reported = false;
                    continue;
                }
                if (t.Reported || Time.time - t.Since < Seconds) continue;
                t.Reported = true;
                Cases.Add(Describe(z));
                Last = z;
                found = true;
            }
            return found;
        }

        static string Describe(Zombie z)
        {
            var flow = FlowFieldService.Instance;
            Vector2 p = z.transform.position;
            var field = z.State == ZombieState.Chase ? (z.Target != null ? flow.FieldTo(z.Target.transform.position) : flow.PlayerField)
                : z.State == ZombieState.Investigate ? flow.FieldTo(z.TargetPoint) : flow.CoreField;
            int here = flow.IndexOf(p);
            var s = new StringBuilder();
            s.Append($"{z.Definition.displayName} at {p.x:0.00},{p.y:0.00} state {z.State} hp {z.Health.Current:0} attackTimer {z.AttackTimer:0.00} rage {z.IsRaging} crawling {z.IsCrawling} speed {z.Body.linearVelocity.magnitude:0.00} target {z.TargetPoint}");
            if (field != null && here >= 0)
            {
                int next = field.Next(here);
                flow.TryStep(field, p, out var dir, out var blocker);
                s.Append($" | field value {field.Integration(here):0.0} next {(next >= 0 ? flow.CenterOf(next).ToString() : "none")} breakable {(next >= 0 && flow.Grid.IsBreakable(next))} dir {dir}");
                s.Append(blocker != null ? $" blocker at {blocker.Position} distance {Vector2.Distance(blocker.Position, p):0.000} health {blocker.Health:0}" : " no blocker");
            }
            else s.Append(" | no field here");
            int near = ZombieManager.Instance.Active.Count(o => o != z && o.IsAlive && ((Vector2)o.transform.position - p).sqrMagnitude < 1.2f * 1.2f);
            s.Append($" | zombies within 1.2: {near}");
            var hits = Physics2D.OverlapCircleAll(p, 0.6f).Where(c => c.gameObject != z.gameObject && c.GetComponentInParent<Zombie>() == null && !c.isTrigger).Select(c => c.name).Distinct();
            s.Append($" | touching: {string.Join(", ", hits)}");
            return s.ToString();
        }
    }
}
