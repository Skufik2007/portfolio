using System.IO;
using NUnit.Framework.Interfaces;
using SnowTD.Saves;
using SnowTD.Tests;
using UnityEngine;
using UnityEngine.TestRunner;

[assembly: TestRunCallback(typeof(SaveSandbox))]

namespace SnowTD.Tests
{
    /// <summary>
    /// Any test may pass a dawn or win on a journey map, which saves or removes the run. For the length of a test run
    /// saves live in a temp folder, so the player's own run is never touched.
    /// </summary>
    public sealed class SaveSandbox : ITestRunCallback
    {
        public static string Folder => Path.Combine(Application.temporaryCachePath, "TestSaves");

        public void RunStarted(ITest testsToRun) => SaveSystem.UseFolder(Folder);
        public void TestStarted(ITest test) => SaveSystem.UseFolder(Folder);
        public void TestFinished(ITestResult result) { }
        public void RunFinished(ITestResult testResults) => SaveSystem.UseFolder(null);
    }
}
