using System.Collections.Generic;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// Short reactions of static props to blows: a jolt (fading jitter) for walls, wrecks and crates, a sway (soft
    /// spring around the pivot) for trees and barrels. One runner for the whole map, created on first use, so
    /// thousands of props need no Update of their own. The prop is put back exactly where it was.
    /// </summary>
    public sealed class HitShake : MonoBehaviour
    {
        const float SwayStiffness = 60f, SwayDamping = 2.4f;

        sealed class Entry
        {
            public Transform Target;
            public Vector3 BasePosition;
            public Quaternion BaseRotation;
            public float JoltLeft, JoltSeconds, JoltAmplitude;
            public float Angle, AngularVelocity;
        }

        static HitShake _instance;
        readonly List<Entry> _entries = new List<Entry>();

        public static int ActiveCount => _instance != null ? _instance._entries.Count : 0;

        /// <summary>Fading random jitter of up to <paramref name="amplitude"/> world units.</summary>
        public static void Jolt(Transform target, float amplitude, float seconds = 0.15f)
        {
            if (target == null) return;
            var e = Instance.Get(target);
            e.JoltAmplitude = Mathf.Max(e.JoltLeft > 0f ? e.JoltAmplitude : 0f, amplitude); // a stronger blow wins
            e.JoltSeconds = e.JoltLeft = seconds;
        }

        /// <summary>Kicks a swaying spring around the pivot; + turns counter-clockwise.</summary>
        public static void Sway(Transform target, float degreesPerSecond)
        {
            if (target == null) return;
            Instance.Get(target).AngularVelocity += degreesPerSecond;
        }

        /// <summary>Puts the prop back at once (it is about to be swapped, felled or destroyed).</summary>
        public static void Release(Transform target)
        {
            if (_instance == null || target == null) return;
            var list = _instance._entries;
            for (int i = list.Count - 1; i >= 0; i--)
            {
                if (list[i].Target != target) continue;
                Restore(list[i]);
                list.RemoveAt(i);
            }
        }

        static HitShake Instance
        {
            get
            {
                if (_instance == null) _instance = new GameObject("HitShake").AddComponent<HitShake>();
                return _instance;
            }
        }

        Entry Get(Transform target)
        {
            foreach (var e in _entries) if (e.Target == target) return e;
            var entry = new Entry { Target = target, BasePosition = target.localPosition, BaseRotation = target.localRotation };
            _entries.Add(entry);
            return entry;
        }

        static void Restore(Entry e)
        {
            if (e.Target == null) return;
            e.Target.localPosition = e.BasePosition;
            e.Target.localRotation = e.BaseRotation;
        }

        void LateUpdate()
        {
            float dt = Time.deltaTime;
            for (int i = _entries.Count - 1; i >= 0; i--)
            {
                var e = _entries[i];
                if (e.Target == null) { _entries.RemoveAt(i); continue; }

                Vector3 offset = Vector3.zero;
                if (e.JoltLeft > 0f)
                {
                    e.JoltLeft -= dt;
                    float k = Mathf.Max(0f, e.JoltLeft) / Mathf.Max(0.001f, e.JoltSeconds) * e.JoltAmplitude;
                    offset = new Vector3(Random.Range(-k, k), Random.Range(-k, k) * 0.5f, 0f);
                }
                for (float left = Mathf.Min(dt, 0.1f); left > 0f; left -= 0.02f)
                {
                    float h = Mathf.Min(0.02f, left);
                    e.AngularVelocity += (-e.Angle * SwayStiffness - e.AngularVelocity * SwayDamping) * h;
                    e.Angle += e.AngularVelocity * h;
                }

                bool still = e.JoltLeft <= 0f && Mathf.Abs(e.Angle) < 0.05f && Mathf.Abs(e.AngularVelocity) < 0.5f;
                if (still)
                {
                    Restore(e);
                    _entries.RemoveAt(i);
                    continue;
                }
                e.Target.localPosition = e.BasePosition + offset;
                e.Target.localRotation = e.BaseRotation * Quaternion.Euler(0f, 0f, e.Angle);
            }
        }
    }
}
