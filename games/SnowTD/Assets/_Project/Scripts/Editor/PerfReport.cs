using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using UnityEditor;
using UnityEditor.Profiling;
using UnityEditorInternal;
using UnityEngine;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Summarises the profiler captures written by <c>DevPerfProbe</c>: per segment, the markers with the most
    /// self and total time on the main and render threads, and what the slowest frames spent their time on.
    /// Batch: -executeMethod SnowTD.EditorTools.PerfReport.AnalyzeAndExit -snowtd-perf &lt;folder&gt;
    /// </summary>
    public static class PerfReport
    {
        static readonly string[] Threads = { "Main Thread", "Render Thread" };

        public static void AnalyzeAndExit()
        {
            int code = 0;
            try { Analyze(ReadFolderArg()); }
            catch (System.Exception e) { Debug.LogException(e); code = 1; }
            EditorApplication.Exit(code);
        }

        static string ReadFolderArg()
        {
            var args = System.Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == "-snowtd-perf") return args[i + 1];
            throw new System.ArgumentException("-snowtd-perf <folder> is required");
        }

        static void Analyze(string folder)
        {
            var report = new StringBuilder();
            foreach (string raw in Directory.GetFiles(folder, "*.raw").OrderBy(p => File.GetLastWriteTimeUtc(p)))
            {
                if (!ProfilerDriver.LoadProfile(raw, false)) { report.AppendLine($"== {raw}: failed to load"); continue; }
                int first = ProfilerDriver.firstFrameIndex, last = ProfilerDriver.lastFrameIndex;
                report.AppendLine($"== {Path.GetFileNameWithoutExtension(raw)}: frames {first}..{last}");
                foreach (string thread in Threads) Summarise(thread, first, last, report);
                Spikes(first, last, report);
            }
            File.WriteAllText(Path.Combine(folder, "markers.txt"), report.ToString());
            Debug.Log($"[PerfReport] written {Path.Combine(folder, "markers.txt")}");
        }

        static int ThreadIndex(int frame, string name)
        {
            for (int i = 0; i < 128; i++)
            {
                using var view = ProfilerDriver.GetHierarchyFrameDataView(frame, i, HierarchyFrameDataView.ViewModes.MergeSamplesWithTheSameName,
                    HierarchyFrameDataView.columnDontSort, false);
                if (view == null || !view.valid) return -1;
                if (view.threadName == name) return i;
            }
            return -1;
        }

        static void Summarise(string thread, int first, int last, StringBuilder report)
        {
            var self = new Dictionary<string, double>();
            var total = new Dictionary<string, double>();
            var calls = new Dictionary<string, double>();
            int frames = 0;
            double frameMs = 0;
            for (int f = first; f <= last; f++)
            {
                int index = ThreadIndex(f, thread);
                if (index < 0) continue;
                using var view = ProfilerDriver.GetHierarchyFrameDataView(f, index, HierarchyFrameDataView.ViewModes.MergeSamplesWithTheSameName,
                    HierarchyFrameDataView.columnDontSort, false);
                frames++;
                frameMs += view.frameTimeMs;
                Walk(view, view.GetRootItemID(), self, total, calls, new List<int>());
            }
            if (frames == 0) { report.AppendLine($"   [{thread}] not captured"); return; }
            report.AppendLine($"   [{thread}] {frames} frames, avg frame {frameMs / frames:0.00} ms");
            report.AppendLine("     self ms/frame:");
            foreach (var kv in self.OrderByDescending(kv => kv.Value).Take(25))
                report.AppendLine($"       {kv.Value / frames,7:0.000}  {kv.Key}  (calls/frame {calls[kv.Key] / frames:0.#})");
            report.AppendLine("     total ms/frame:");
            foreach (var kv in total.OrderByDescending(kv => kv.Value).Take(30))
                report.AppendLine($"       {kv.Value / frames,7:0.000}  {kv.Key}");
        }

        static void Walk(HierarchyFrameDataView view, int id, Dictionary<string, double> self, Dictionary<string, double> total,
            Dictionary<string, double> calls, List<int> buffer)
        {
            var children = new List<int>();
            view.GetItemChildren(id, children);
            foreach (int child in children)
            {
                string name = view.GetItemName(child);
                Add(self, name, view.GetItemColumnDataAsFloat(child, HierarchyFrameDataView.columnSelfTime));
                Add(total, name, view.GetItemColumnDataAsFloat(child, HierarchyFrameDataView.columnTotalTime));
                Add(calls, name, view.GetItemColumnDataAsFloat(child, HierarchyFrameDataView.columnCalls));
                Walk(view, child, self, total, calls, buffer);
            }
        }

        static void Add(Dictionary<string, double> d, string key, double v) => d[key] = d.TryGetValue(key, out double old) ? old + v : v;

        /// <summary>The ten slowest main-thread frames and their five heaviest self-time markers.</summary>
        static void Spikes(int first, int last, StringBuilder report)
        {
            var slow = new List<(int frame, float ms)>();
            for (int f = first; f <= last; f++)
            {
                int index = ThreadIndex(f, Threads[0]);
                if (index < 0) continue;
                using var view = ProfilerDriver.GetHierarchyFrameDataView(f, index, HierarchyFrameDataView.ViewModes.MergeSamplesWithTheSameName,
                    HierarchyFrameDataView.columnDontSort, false);
                slow.Add((f, view.frameTimeMs));
            }
            report.AppendLine("   slowest frames:");
            foreach (var (frame, ms) in slow.OrderByDescending(s => s.ms).Take(10))
            {
                var self = new Dictionary<string, double>();
                using (var view = ProfilerDriver.GetHierarchyFrameDataView(frame, ThreadIndex(frame, Threads[0]),
                           HierarchyFrameDataView.ViewModes.MergeSamplesWithTheSameName, HierarchyFrameDataView.columnDontSort, false))
                    Walk(view, view.GetRootItemID(), self, new Dictionary<string, double>(), new Dictionary<string, double>(), new List<int>());
                string top = string.Join(", ", self.OrderByDescending(kv => kv.Value).Take(5).Select(kv => $"{kv.Key} {kv.Value:0.0}"));
                report.AppendLine($"     #{frame} {ms:0.0} ms: {top}");
            }
        }
    }
}
