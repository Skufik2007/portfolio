using System;
using System.Collections.Generic;
using UnityEngine;

namespace SnowTD.Economy
{
    /// <summary>
    /// What one character carries back to base: resources by weight (wood and scrap are heavy, rounds light) up to a
    /// capacity. Emptied into base storage at the campfire. Pure data.
    /// </summary>
    public sealed class Carry
    {
        readonly int[] _amounts = new int[Enum.GetValues(typeof(ResourceType)).Length];

        public float Capacity { get; }
        public float Weight { get; private set; }
        public bool IsEmpty => Weight <= 0f;
        public bool IsFull => Weight >= Capacity - 1e-4f;

        public Carry(float capacity) => Capacity = Mathf.Max(0.1f, capacity);

        /// <summary>Weight of one unit (base storage counts units).</summary>
        public static float UnitWeight(ResourceType type) => type switch
        {
            ResourceType.Wood => 1f,
            ResourceType.Scrap => 1f,
            ResourceType.Fuel => 1f,
            ResourceType.Components => 0.5f,
            ResourceType.Medicine => 0.5f,
            ResourceType.Food => 0.5f,
            ResourceType.Powder => 0.2f,
            ResourceType.Ammo => 0.05f,
            ResourceType.Grenades => 0.5f,
            ResourceType.Molotovs => 0.5f,
            _ => 1f,
        };

        public int Get(ResourceType type) => _amounts[(int)type];

        /// <summary>How many units of a type still fit.</summary>
        public int Room(ResourceType type) => Mathf.FloorToInt((Capacity - Weight) / UnitWeight(type) + 1e-4f);

        /// <summary>Adds up to <paramref name="amount"/> units; returns how many fitted.</summary>
        public int Add(ResourceType type, int amount)
        {
            int fit = Mathf.Clamp(amount, 0, Room(type));
            _amounts[(int)type] += fit;
            Weight += fit * UnitWeight(type);
            return fit;
        }

        /// <summary>Moves everything into a bank; returns the units moved.</summary>
        public int DepositAll(ResourceBank bank)
        {
            int moved = 0;
            for (int i = 0; i < _amounts.Length; i++)
            {
                if (_amounts[i] <= 0) continue;
                bank.Add((ResourceType)i, _amounts[i]);
                moved += _amounts[i];
                _amounts[i] = 0;
            }
            Weight = 0f;
            return moved;
        }

        /// <summary>"Дерево 6, Металл 2" for the HUD; empty string when empty.</summary>
        public string Describe()
        {
            var parts = new List<string>();
            for (int i = 0; i < _amounts.Length; i++)
                if (_amounts[i] > 0) parts.Add($"{ResourceNames.Short((ResourceType)i)} {_amounts[i]}");
            return string.Join(", ", parts);
        }
    }
}
