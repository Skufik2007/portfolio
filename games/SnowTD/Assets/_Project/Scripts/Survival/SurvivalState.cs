using UnityEngine;

namespace SnowTD.Survival
{
    /// <summary>What a zombie hit did to the body (for notifications).</summary>
    [System.Flags]
    public enum WoundResult { None = 0, Bleeding = 1, Fracture = 2, Infected = 4 }

    /// <summary>
    /// The light survival model of one character (spec §6): body temperature, bleeding, broken bones, bite infection
    /// and hunger, plus the medkits that treat them (one medkit treats everything). Produces movement and aim penalties and
    /// damage over time; never touches Unity objects, so it is fully testable. <see cref="Survivor"/> drives it.
    /// </summary>
    public sealed class SurvivalState
    {
        readonly SurvivalConfig _c;
        float _medkitLeft, _medkitRate;

        public BodyTemperature Temperature { get; }
        public bool Bleeding { get; private set; }
        public bool Fracture { get; private set; }
        /// <summary>0…100; death at 100.</summary>
        public float Infection { get; private set; }
        /// <summary>0…100; 100 = full.</summary>
        public float Hunger { get; private set; } = 100f;
        /// <summary>Medkits carried.</summary>
        public int Medkits { get; private set; }
        /// <summary>Used since the scene started (the count carried can be topped up in the same frame).</summary>
        public int MedkitsUsed { get; private set; }
        public int MaxMedkits => _c.carryMedkits;
        public bool InfectionFatal => Infection >= 100f;

        public SurvivalState(SurvivalConfig config)
        {
            _c = config;
            Medkits = Mathf.Min(config.startingMedkits, config.carryMedkits);
            Temperature = new BodyTemperature(config);
        }

        /// <summary>Movement multiplier from cold and a broken leg.</summary>
        public float SpeedMultiplier
        {
            get
            {
                float m = Temperature.Stage switch
                {
                    ColdStage.Frostbitten => _c.frostbiteSpeed,
                    ColdStage.Chilled => _c.chillSpeed,
                    _ => 1f,
                };
                if (Fracture) m *= _c.fractureSpeed;
                return m;
            }
        }

        /// <summary>Aim spread multiplier from shivering hands.</summary>
        public float SpreadMultiplier => Temperature.Stage switch
        {
            ColdStage.Frostbitten => _c.frostbiteSpread,
            ColdStage.Chilled => _c.chillSpread,
            _ => 1f,
        };

        public bool CanSprint => !Fracture;

        /// <summary>A zombie's blow landed: maybe a bleeding wound, a broken bone, an infecting bite.</summary>
        public WoundResult OnZombieHit(float damage, System.Random rng)
        {
            var result = WoundResult.None;
            if (!Bleeding && rng.NextDouble() < _c.bleedChance) { Bleeding = true; result |= WoundResult.Bleeding; }
            if (!Fracture && damage >= _c.fractureMinDamage && rng.NextDouble() < _c.fractureChance) { Fracture = true; result |= WoundResult.Fracture; }
            if (rng.NextDouble() < _c.infectChance)
            {
                Infection = Mathf.Min(100f, Infection + Mathf.Lerp(_c.infectPerBite.x, _c.infectPerBite.y, (float)rng.NextDouble()));
                result |= WoundResult.Infected;
            }
            return result;
        }

        /// <summary>Advances everything; returns damage taken this tick and how much the medkit heals.</summary>
        public float Tick(float dt, float heat01, bool night, float coldMultiplier, out float heal)
        {
            Temperature.Tick(dt, heat01, night, coldMultiplier);
            if (Infection > 0f) Infection = Mathf.Min(100f, Infection + _c.infectionGrowth * dt);
            if (_c.hungerEnabled) Hunger = Mathf.Max(0f, Hunger - _c.hungerPerSecond * dt);

            heal = 0f;
            if (_medkitLeft > 0f)
            {
                float step = Mathf.Min(_medkitLeft, _medkitRate * dt);
                _medkitLeft -= step;
                heal = step;
            }

            float damage = 0f;
            if (Bleeding) damage += _c.bleedDamagePerSecond * dt;
            if (Temperature.Stage == ColdStage.Frostbitten) damage += _c.frostbiteDamagePerSecond * dt;
            if (_c.hungerEnabled && Hunger <= 0f) damage += _c.starvingDamagePerSecond * dt;
            return damage;
        }

        /// <summary>Whether a medkit would do anything right now (no wasting one on a healthy body).</summary>
        public bool NeedsMedkit(float health01) => health01 < 0.99f || Bleeding || Fracture || Infection > 0f;

        /// <summary>
        /// Uses a medkit if carried and needed: stops bleeding, sets a broken bone, clears infection and restores
        /// health over a few seconds. Returns true on success.
        /// </summary>
        public bool UseMedkit(float health01)
        {
            if (Medkits <= 0 || !NeedsMedkit(health01)) return false;
            Medkits--;
            MedkitsUsed++;
            Bleeding = Fracture = false;
            Infection = 0f;
            _medkitLeft += _c.medkitHeal;
            _medkitRate = _c.medkitHeal / _c.medkitSeconds;
            return true;
        }

        /// <summary>How many medkits short of the carry limit.</summary>
        public int MedkitsMissing => Mathf.Max(0, _c.carryMedkits - Medkits);

        public void AddMedkits(int count) => Medkits = Mathf.Min(_c.carryMedkits, Medkits + Mathf.Max(0, count));

        /// <summary>Eats a meal; returns true if hungry enough to bother.</summary>
        public bool Eat(float amount)
        {
            if (!_c.hungerEnabled || Hunger >= 100f) return false;
            Hunger = Mathf.Min(100f, Hunger + amount);
            return true;
        }

        /// <summary>A medic's field dressing: stops the bleeding and splints a broken bone.</summary>
        public bool TreatWounds()
        {
            if (!Bleeding && !Fracture) return false;
            Bleeding = Fracture = false;
            return true;
        }

        public SnowTD.Saves.BodySave Capture() => new SnowTD.Saves.BodySave
        {
            celsius = Temperature.Celsius, bleeding = Bleeding, fracture = Fracture, infection = Infection, hunger = Hunger,
            medkits = Medkits, medkitLeft = _medkitLeft, medkitRate = _medkitRate,
        };

        public void Restore(SnowTD.Saves.BodySave save)
        {
            Temperature.Set(save.celsius);
            Bleeding = save.bleeding;
            Fracture = save.fracture;
            Infection = Mathf.Clamp(save.infection, 0f, 100f);
            Hunger = Mathf.Clamp(save.hunger, 0f, 100f);
            Medkits = Mathf.Clamp(save.medkits, 0, _c.carryMedkits);
            _medkitLeft = Mathf.Max(0f, save.medkitLeft);
            _medkitRate = Mathf.Max(0f, save.medkitRate);
        }

        /// <summary>Respawn: a fresh body with the kit it had.</summary>
        public void Revive()
        {
            Temperature.Set(_c.normalTemperature);
            Bleeding = Fracture = false;
            Infection = 0f;
            Hunger = Mathf.Max(Hunger, 60f);
            _medkitLeft = 0f;
        }
    }
}
