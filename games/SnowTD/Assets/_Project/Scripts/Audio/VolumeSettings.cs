using System;
using UnityEngine;

namespace SnowTD.Audio
{
    /// <summary>Master, music and effects volume (0..1), kept between runs in PlayerPrefs.</summary>
    public static class VolumeSettings
    {
        public const string MasterKey = "snowtd.volume.master", MusicKey = "snowtd.volume.music", EffectsKey = "snowtd.volume.effects";
        const float Default = 0.8f;

        public static event Action Changed;

        public static float Master { get => Read(MasterKey); set => Write(MasterKey, value); }
        public static float Music { get => Read(MusicKey); set => Write(MusicKey, value); }
        public static float Effects { get => Read(EffectsKey); set => Write(EffectsKey, value); }

        static float Read(string key) => Mathf.Clamp01(PlayerPrefs.GetFloat(key, Default));

        static void Write(string key, float value)
        {
            value = Mathf.Clamp01(value);
            if (Mathf.Approximately(PlayerPrefs.GetFloat(key, Default), value) && PlayerPrefs.HasKey(key)) return;
            PlayerPrefs.SetFloat(key, value);
            PlayerPrefs.Save();
            Changed?.Invoke();
        }
    }
}
