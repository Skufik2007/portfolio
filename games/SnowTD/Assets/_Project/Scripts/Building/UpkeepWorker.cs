using SnowTD.Characters;
using SnowTD.Core;
using SnowTD.Economy;
using UnityEngine;

namespace SnowTD.Building
{
    public enum UpkeepJob { None, Build, Refill, Repair }

    /// <summary>
    /// Hands-on base work shared by the hero and allies: raise blueprints, top up ammo/fuel from base storage, repair
    /// damage paying part of the build cost. Finds the nearest job of the allowed kinds and does it a frame at a time.
    /// </summary>
    public sealed class UpkeepWorker
    {
        float _refillCarry, _repairDebt, _warnedAt = -10f;
        readonly StructureImpact.Spot _repairSpot = new StructureImpact.Spot();

        public UpkeepJob Job { get; private set; }
        public ConstructionSite Site { get; private set; }
        public IRefillable Refillable { get; private set; }
        public IRepairable Repairable { get; private set; }

        /// <summary>Where the current job is (to walk there).</summary>
        public Vector2 JobPosition => Job switch
        {
            UpkeepJob.Build => (Vector2)Site.transform.position,
            UpkeepJob.Refill => Refillable.Position,
            UpkeepJob.Repair => Repairable.Position,
            _ => Vector2.zero,
        };

        /// <summary>What the worker holds: a hammer to build and repair, a wrench to top up.</summary>
        public PawnTool Tool => Job == UpkeepJob.Refill ? PawnTool.Wrench : PawnTool.Hammer;

        /// <summary>Hears each blow of the tool (refills make no mess).</summary>
        public IWorkTarget Feedback
        {
            get
            {
                switch (Job)
                {
                    case UpkeepJob.Build: return Site;
                    case UpkeepJob.Repair:
                        _repairSpot.Position = Repairable.Position;
                        return _repairSpot;
                    default: return null;
                }
            }
        }

        /// <summary>Picks the nearest job within <paramref name="reach"/>, in priority order build → refill → repair.</summary>
        public UpkeepJob Find(Vector2 from, float reach, bool build = true, bool refill = true, bool repair = true)
        {
            Job = UpkeepJob.None;
            Site = null; Refillable = null; Repairable = null;
            float best = reach * reach;

            if (build)
                foreach (var s in ConstructionSite.All)
                {
                    float d = ((Vector2)s.transform.position - from).sqrMagnitude;
                    if (d < best) { best = d; Site = s; Job = UpkeepJob.Build; }
                }
            if (Job != UpkeepJob.None) return Job;

            var bank = BaseStorage.Instance != null ? BaseStorage.Instance.Bank : null;
            if (refill)
                foreach (var r in Upkeep.Refillables)
                {
                    if (r.RefillCurrent >= r.RefillCapacity || bank == null || bank.Get(r.RefillResource) <= 0) continue;
                    float d = (r.Position - from).sqrMagnitude;
                    if (d < best) { best = d; Refillable = r; Job = UpkeepJob.Refill; }
                }
            if (Job != UpkeepJob.None) return Job;

            if (repair)
                foreach (var r in Upkeep.Repairables)
                {
                    if (r.CurrentHealth <= 0f || r.CurrentHealth >= r.MaxHealth) continue;
                    float d = (r.Position - from).sqrMagnitude;
                    if (d < best) { best = d; Repairable = r; Job = UpkeepJob.Repair; }
                }
            return Job;
        }

        /// <summary>Does <paramref name="dt"/> seconds of the current job; returns false once it is finished or gone.</summary>
        public bool Work(float dt, float buildSpeed, float refillPerSecond, float repairPerSecond)
        {
            switch (Job)
            {
                case UpkeepJob.Build:
                    if (Site == null) return false;
                    if (Site.AddWork(dt * buildSpeed)) { Site = null; Job = UpkeepJob.None; return false; }
                    return true;
                case UpkeepJob.Refill:
                    return Refill(dt, refillPerSecond);
                case UpkeepJob.Repair:
                    return Repair(dt, repairPerSecond);
                default:
                    return false;
            }
        }

        bool Refill(float dt, float perSecond)
        {
            var bank = BaseStorage.Instance != null ? BaseStorage.Instance.Bank : null;
            var r = Refillable;
            if (bank == null || r == null || r.RefillCurrent >= r.RefillCapacity || bank.Get(r.RefillResource) <= 0) return false;
            _refillCarry += perSecond * dt;
            int want = Mathf.FloorToInt(_refillCarry);
            if (want <= 0) return true;
            _refillCarry -= want;
            int amount = BuildMath.RefillAmount(r.RefillCapacity, r.RefillCurrent, Mathf.Min(want, bank.Get(r.RefillResource)));
            if (amount > 0) r.Refill(bank.Take(r.RefillResource, amount));
            return r.RefillCurrent < r.RefillCapacity;
        }

        /// <summary>Repairs in small steps, paying the main resource of the build cost; without it the repair stalls.</summary>
        bool Repair(float dt, float perSecond)
        {
            var r = Repairable;
            if (r == null || r.CurrentHealth <= 0f || r.CurrentHealth >= r.MaxHealth) return false;
            float heal = Mathf.Min(perSecond * dt, r.MaxHealth - r.CurrentHealth);
            var def = r.Buildable;
            if (def != null && def.cost.Length > 0 && BaseStorage.Instance != null)
            {
                var main = def.cost[0];
                _repairDebt += main.amount * def.repairCostFraction * heal / r.MaxHealth;
                int pay = Mathf.FloorToInt(_repairDebt);
                if (pay > 0)
                {
                    if (BaseStorage.Instance.Bank.Take(main.type, pay) < pay)
                    {
                        if (Time.unscaledTime - _warnedAt > 4f)
                        {
                            _warnedAt = Time.unscaledTime;
                            Notifications.Post($"Для ремонта не хватает: {ResourceNames.Short(main.type)}", NoticeKind.Warning);
                        }
                        _repairDebt = 0f;
                        return false;
                    }
                    _repairDebt -= pay;
                }
            }
            r.Repair(heal);
            return r.CurrentHealth < r.MaxHealth;
        }
    }
}
