using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Text;
using Unity.Profiling;
using UnityEngine;
using UnityEngine.Profiling;
using UnityEngine.SceneManagement;

namespace SnowTD.Core
{
    /// <summary>
    /// Dev tool for frame-time checks of a development build. Inactive unless the build is launched with
    /// <c>-snowtd-perf &lt;folder&gt;</c>: it plays «Лесной хутор» through day, a camera pan and a night horde,
    /// writes frame stats to <c>perf.txt</c> and a profiler capture per segment (<c>*.raw</c>), and quits.
    /// </summary>
    public sealed class DevPerfProbe : MonoBehaviour
    {
        const string Flag = "-snowtd-perf";
        const float SegmentSeconds = 12f;

        string _folder;
        readonly StringBuilder _report = new();

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void Boot()
        {
            string folder = ReadFolderArg();
            if (folder == null) return;
            var go = new GameObject("DevPerfProbe");
            DontDestroyOnLoad(go);
            SnowTD.Saves.SaveSystem.Enabled = false; // a probe must not touch the player's run
            go.AddComponent<DevPerfProbe>()._folder = folder;
        }

        static string ReadFolderArg()
        {
            var args = System.Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == Flag) return args[i + 1];
            return null;
        }

        IEnumerator Start()
        {
            Directory.CreateDirectory(_folder);
            _report.AppendLine($"vSyncCount {QualitySettings.vSyncCount}, targetFrameRate {Application.targetFrameRate}, " +
                               $"screen {Screen.width}x{Screen.height} @ {Screen.currentResolution.refreshRateRatio.value:0.#} Hz, " +
                               $"quality {QualitySettings.names[QualitySettings.GetQualityLevel()]}");
            yield return new WaitUntil(() => SceneManager.GetActiveScene().name == SceneNames.MainMenu);
            yield return new WaitForSecondsRealtime(2f);
            yield return Measure("menu", 5f);

            SceneManager.LoadScene(SceneNames.Forest);
            yield return new WaitUntil(() => SceneManager.GetActiveScene().name == SceneNames.Forest);
            yield return new WaitForSecondsRealtime(3f);
            yield return Measure("forest_day_idle", SegmentSeconds);

            var cam = Camera.main;
            var rig = cam != null ? cam.GetComponent<SnowTD.World.CameraRig>() : null;
            if (cam != null)
            {
                if (rig != null) rig.enabled = false;
                Vector3 from = cam.transform.position;
                // Pan east and back across the village at running speed, so new ground and trees come into view.
                IEnumerator Pan()
                {
                    float t = 0f;
                    while (t < SegmentSeconds)
                    {
                        t += Time.unscaledDeltaTime;
                        float x = Mathf.PingPong(t * 8f, 40f);
                        cam.transform.position = from + new Vector3(x, 0f, 0f);
                        yield return null;
                    }
                }
                StartCoroutine(Pan());
                yield return Measure("forest_day_pan", SegmentSeconds);
                cam.transform.position = from;
                if (rig != null) rig.enabled = true;
            }

            var build = Building.BuildModeController.Instance;
            var hero = FindFirstObjectByType<SnowTD.Characters.PlayerController>();
            if (build != null && hero != null)
            {
                var fire = Vector2Int.FloorToInt(hero.transform.position) + new Vector2Int(0, 3);
                build.BuildNow(build.CatalogItem("Build_CampCore"), fire);
                yield return null;
                yield return null;
                build.BuildNow(build.CatalogItem("Build_Stockpile"), fire + new Vector2Int(1, 0));
            }
            var clock = SnowTD.World.DayNightController.Instance;
            if (clock != null)
            {
                for (int i = 0; i < 4 && !clock.IsNight; i++) clock.SkipPhase();
                var zombies = SnowTD.AI.ZombieManager.Instance;
                float waited = 0f;
                while (waited < 40f && (zombies == null || zombies.AliveCount < 40))
                {
                    waited += Time.unscaledDeltaTime;
                    yield return null;
                }
                yield return Measure("forest_night_horde", SegmentSeconds * 2f);
            }

            File.WriteAllText(Path.Combine(_folder, "perf.txt"), _report.ToString());
            Application.Quit();
        }

        IEnumerator Measure(string segment, float seconds)
        {
            var draws = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Draw Calls Count");
            var batches = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Batches Count");
            var setPass = ProfilerRecorder.StartNew(ProfilerCategory.Render, "SetPass Calls Count");
            var gcAlloc = ProfilerRecorder.StartNew(ProfilerCategory.Memory, "GC Allocated In Frame");
            var mainThread = ProfilerRecorder.StartNew(ProfilerCategory.Internal, "Main Thread", 1);
            int gcBefore = System.GC.CollectionCount(0);

            Profiler.logFile = Path.Combine(_folder, segment);
            Profiler.enableBinaryLog = true;
            Profiler.enabled = true;

            var frames = new List<float>(4096);
            var mains = new List<float>(4096);
            long drawSum = 0, batchSum = 0, setPassSum = 0, allocSum = 0, allocMax = 0;
            float t = 0f;
            yield return null;
            while (t < seconds)
            {
                float dt = Time.unscaledDeltaTime;
                t += dt;
                frames.Add(dt * 1000f);
                if (mainThread.Valid) mains.Add(mainThread.LastValue * 1e-6f);
                drawSum += draws.LastValue;
                batchSum += batches.LastValue;
                setPassSum += setPass.LastValue;
                allocSum += gcAlloc.LastValue;
                allocMax = System.Math.Max(allocMax, gcAlloc.LastValue);
                yield return null;
            }

            Profiler.enabled = false;
            Profiler.enableBinaryLog = false;
            Profiler.logFile = "";
            int n = frames.Count;
            int alive = SnowTD.AI.ZombieManager.Instance != null ? SnowTD.AI.ZombieManager.Instance.AliveCount : 0;
            _report.AppendLine($"== {segment}: {n} frames in {t:0.0} s, zombies {alive}");
            _report.AppendLine($"   frame ms: {Stats(frames)}; over 25 ms: {Count(frames, 25f)}, over 50 ms: {Count(frames, 50f)}");
            if (mains.Count > 0) _report.AppendLine($"   main thread ms: {Stats(mains)}");
            _report.AppendLine($"   avg per frame: draw calls {(draws.Valid ? drawSum / n : -1)}, batches {(batches.Valid ? batchSum / n : -1)}, " +
                               $"setpass {(setPass.Valid ? setPassSum / n : -1)}, GC alloc {(gcAlloc.Valid ? allocSum / n / 1024f : -1):0.0} KB " +
                               $"(max {allocMax / 1024f:0.0} KB), GC gen0 runs {System.GC.CollectionCount(0) - gcBefore}");
            draws.Dispose(); batches.Dispose(); setPass.Dispose(); gcAlloc.Dispose(); mainThread.Dispose();
        }

        static int Count(List<float> v, float over)
        {
            int c = 0;
            foreach (float x in v) if (x > over) c++;
            return c;
        }

        static string Stats(List<float> v)
        {
            var s = new List<float>(v);
            s.Sort();
            float sum = 0f;
            foreach (float x in s) sum += x;
            float P(float q) => s[Mathf.Clamp(Mathf.RoundToInt(q * (s.Count - 1)), 0, s.Count - 1)];
            return $"avg {sum / s.Count:0.00}, p50 {P(0.5f):0.00}, p95 {P(0.95f):0.00}, p99 {P(0.99f):0.00}, max {s[s.Count - 1]:0.00}";
        }
    }
}
