using System.Linq;
using NUnit.Framework;
using SnowTD.Characters;
using SnowTD.Core;
using UnityEngine;
using UnityEngine.InputSystem;

namespace SnowTD.Tests
{
    /// <summary>Movement math and the default input action layout.</summary>
    public class MovementAndInputTests
    {
        static readonly MovementParams P = new MovementParams(3f, 2f, 0.5f, 0.75f);

        [Test]
        public void ComputeSpeed_Modes_ApplyMultipliers()
        {
            Assert.AreEqual(3f, MovementMath.ComputeSpeed(P, false, false, false), 1e-4f);
            Assert.AreEqual(6f, MovementMath.ComputeSpeed(P, true, false, false), 1e-4f);
            Assert.AreEqual(1.5f, MovementMath.ComputeSpeed(P, false, true, false), 1e-4f);
            Assert.AreEqual(2.25f, MovementMath.ComputeSpeed(P, false, false, true), 1e-4f);
        }

        [Test]
        public void ComputeSpeed_CrouchAndSprint_CrouchWins()
        {
            Assert.AreEqual(1.5f, MovementMath.ComputeSpeed(P, true, true, false), 1e-4f);
        }

        [Test]
        public void ClampInput_ShortVector_Unchanged_LongVector_Normalized()
        {
            Assert.AreEqual(new Vector2(0.3f, 0.4f), MovementMath.ClampInput(new Vector2(0.3f, 0.4f)));
            Assert.AreEqual(1f, MovementMath.ClampInput(new Vector2(1f, 1f)).magnitude, 1e-4f);
        }

        [Test]
        public void FacingAngle_CardinalDirections_MatchUpFacingSprite()
        {
            Assert.AreEqual(0f, Mathf.DeltaAngle(0f, MovementMath.FacingAngle(Vector2.up)), 1e-4f);
            Assert.AreEqual(0f, Mathf.DeltaAngle(-90f, MovementMath.FacingAngle(Vector2.right)), 1e-4f);
            Assert.AreEqual(0f, Mathf.DeltaAngle(90f, MovementMath.FacingAngle(Vector2.left)), 1e-4f);
            Assert.AreEqual(0f, MovementMath.FacingAngle(Vector2.zero));
        }

        [Test]
        public void LeanOffset_FacingUp_ShiftsSideways()
        {
            Vector2 right = MovementMath.LeanOffset(0f, 1f, 1f);
            Vector2 left = MovementMath.LeanOffset(0f, -1f, 1f);
            Assert.AreEqual(1f, right.x, 1e-4f); Assert.AreEqual(0f, right.y, 1e-4f);
            Assert.AreEqual(-1f, left.x, 1e-4f); Assert.AreEqual(0f, left.y, 1e-4f);
        }

        [Test]
        public void LeanOffset_LeanBeyondRange_IsClamped()
        {
            Assert.AreEqual(2f, MovementMath.LeanOffset(0f, 5f, 2f).magnitude, 1e-4f);
        }

        [Test]
        public void CreateAsset_ContainsAllActionsAndDefaults()
        {
            var asset = InputDefinition.CreateAsset();
            try
            {
                var map = asset.FindActionMap(InputDefinition.PlayerMap);
                Assert.IsNotNull(map);
                var names = new[]
                {
                    InputDefinition.Move, InputDefinition.Look, InputDefinition.Sprint, InputDefinition.Crouch,
                    InputDefinition.LeanLeft, InputDefinition.LeanRight, InputDefinition.Fire, InputDefinition.Aim,
                    InputDefinition.Reload, InputDefinition.FireMode, InputDefinition.Grenade, InputDefinition.GrenadeCycle,
                    InputDefinition.Interact, InputDefinition.Inventory, InputDefinition.BuildMode, InputDefinition.AlliesMenu,
                    InputDefinition.Pause, InputDefinition.TacticalPause, InputDefinition.DebugMenu, InputDefinition.HideHint,
                }.Concat(InputDefinition.WeaponSlots).Concat(InputDefinition.QuickSlots);
                foreach (var n in names) Assert.IsNotNull(map.FindAction(n), n);
                Assert.AreEqual("<Keyboard>/leftShift", map.FindAction(InputDefinition.Sprint).bindings[0].path);
            }
            finally { Object.DestroyImmediate(asset); }
        }

        [Test]
        public void CreateAsset_JsonRoundTrip_KeepsActions()
        {
            var asset = InputDefinition.CreateAsset();
            InputActionAsset copy = null;
            try
            {
                copy = InputActionAsset.FromJson(asset.ToJson());
                Assert.AreEqual(asset.FindActionMap(InputDefinition.PlayerMap).actions.Count,
                    copy.FindActionMap(InputDefinition.PlayerMap).actions.Count);
            }
            finally
            {
                Object.DestroyImmediate(asset);
                if (copy != null) Object.DestroyImmediate(copy);
            }
        }
    }
}
