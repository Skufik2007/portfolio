using System.Linq;
using UnityEditor;
using UnityEditor.PackageManager;
using UnityEditor.PackageManager.Requests;
using UnityEngine;

namespace ProjectBootstrap
{
    // Installs/removes the project's package set via the PackageManager Client API (headless-safe).
    // Invoke with: -batchmode -executeMethod ProjectBootstrap.PackageInstaller.Install (NO -quit)
    public static class PackageInstaller
    {
        static readonly string[] PackagesToAdd =
        {
            // "com.unity.cinemachine" — registry unreachable from this network; custom CameraRig used instead (see DESIGN_NOTES.md)
        };

        // Template defaults the game does not use.
        static readonly string[] PackagesToRemove =
        {
            "com.unity.visualscripting",
            "com.unity.multiplayer.center",
            "com.unity.collab-proxy",
        };

        const double TimeoutSeconds = 900;

        static AddAndRemoveRequest _request;
        static double _deadline;

        public static void Install()
        {
            Debug.Log($"[PackageInstaller] Adding: {string.Join(", ", PackagesToAdd)}; removing: {string.Join(", ", PackagesToRemove)}");
            _request = Client.AddAndRemove(packagesToAdd: PackagesToAdd, packagesToRemove: PackagesToRemove);
            _deadline = EditorApplication.timeSinceStartup + TimeoutSeconds;
            EditorApplication.update += Poll;
        }

        static void Poll()
        {
            if (_request == null) return;

            if (!_request.IsCompleted)
            {
                if (EditorApplication.timeSinceStartup > _deadline)
                {
                    EditorApplication.update -= Poll;
                    Debug.LogError("[PackageInstaller] Timed out waiting for UPM.");
                    EditorApplication.Exit(2);
                }
                return;
            }

            EditorApplication.update -= Poll;

            if (_request.Status == StatusCode.Success)
            {
                var names = _request.Result.Select(p => $"{p.name}@{p.version}");
                Debug.Log($"[PackageInstaller] Resolved: {string.Join(", ", names)}");
                EditorApplication.Exit(0);
            }
            else
            {
                Debug.LogError($"[PackageInstaller] Failed: {_request.Error?.message}");
                EditorApplication.Exit(1);
            }
        }
    }
}
