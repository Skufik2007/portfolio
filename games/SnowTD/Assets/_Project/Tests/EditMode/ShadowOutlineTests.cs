using System.IO;
using System.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering.Universal;

namespace SnowTD.Tests
{
    /// <summary>
    /// A shadow caster shaped like the collider leaves a white box of snow round a smaller drawing at night. The buildings
    /// and props throw shadows by the outline of what is drawn, and the drawing itself, only it, stays lit.
    /// </summary>
    public class ShadowOutlineTests
    {
        const string Prefabs = "Assets/_Project/Prefabs";

        [TestCase("Building/Stockpile")]
        [TestCase("Building/Workbench")]
        [TestCase("Building/Generator")]
        [TestCase("Building/Sandbags")]
        [TestCase("Building/Door")]
        [TestCase("CarWreck")]
        [TestCase("JunkPile")]
        [TestCase("FuelBarrel")]
        [TestCase("LootBox")]
        [TestCase("ArmyCrate")]
        [TestCase("SteelDoor")]
        [TestCase("Fence")]
        [TestCase("Turret_MG")]
        public void Caster_FollowsTheDrawing(string name)
        {
            var prefab = AssetDatabase.LoadAssetAtPath<GameObject>($"{Prefabs}/{name}.prefab");
            Assert.IsNotNull(prefab, name);
            var caster = prefab.GetComponentInChildren<ShadowCaster2D>(true);
            Assert.IsNotNull(caster, "throws a shadow");
            Assert.IsNotNull(caster.GetComponent<SpriteRenderer>(), "sits on the drawing: a caster with an outline of its own and no drawing would darken the thing it stands for");
            Assert.Greater(caster.alphaCutoff, 0.5f, "the soft shadow painted under a thing does not stay lit with it");
            var path = caster.shapePath;
            Assert.IsNotNull(path, "has an outline of its own");
            Assert.Greater(path.Length, 2, "has an outline of its own");
            Assert.AreEqual(1, new SerializedObject(caster).FindProperty("m_ShadowCastingSource").intValue, "and uses it instead of the collider");
            var outline = path.Select(p => (Vector2)caster.transform.TransformPoint(p)).ToArray();
            Assert.Greater(Area(outline), 0.02f, "a real shape");

            // Every bit of the lit shape has the drawing on it: sample a grid over the outline.
            var renderers = prefab.GetComponentsInChildren<SpriteRenderer>(true).Where(r => r.sprite != null).Select(r => new Art(r)).ToList();
            int inside = 0, bare = 0;
            float x0 = outline.Min(p => p.x), x1 = outline.Max(p => p.x), y0 = outline.Min(p => p.y), y1 = outline.Max(p => p.y);
            const int Steps = 48;
            for (int i = 0; i < Steps; i++)
            for (int j = 0; j < Steps; j++)
            {
                var at = new Vector2(Mathf.Lerp(x0, x1, (i + 0.5f) / Steps), Mathf.Lerp(y0, y1, (j + 0.5f) / Steps));
                if (!Contains(outline, at)) continue;
                inside++;
                if (!renderers.Any(r => r.Covers(at))) bare++;
            }
            foreach (var r in renderers) r.Dispose();
            Assert.Greater(inside, 100, "sampled");
            Assert.Less(bare / (float)inside, 0.13f, $"{bare} of {inside} points of the lit shape have bare ground under them");
        }

        static float Area(Vector2[] p)
        {
            float sum = 0f;
            for (int i = 0; i < p.Length; i++)
            {
                var a = p[i];
                var b = p[(i + 1) % p.Length];
                sum += a.x * b.y - b.x * a.y;
            }
            return Mathf.Abs(sum) * 0.5f;
        }

        static bool Contains(Vector2[] p, Vector2 at)
        {
            bool inside = false;
            for (int i = 0, j = p.Length - 1; i < p.Length; j = i++)
                if (p[i].y > at.y != p[j].y > at.y && at.x < (p[j].x - p[i].x) * (at.y - p[i].y) / (p[j].y - p[i].y) + p[i].x) inside = !inside;
            return inside;
        }

        /// <summary>A sprite's own pixels, read from its file (the imported texture is not readable).</summary>
        sealed class Art
        {
            readonly SpriteRenderer _renderer;
            readonly Texture2D _pixels;

            public Art(SpriteRenderer renderer)
            {
                _renderer = renderer;
                _pixels = new Texture2D(2, 2);
                _pixels.LoadImage(File.ReadAllBytes(AssetDatabase.GetAssetPath(renderer.sprite.texture)));
            }

            public bool Covers(Vector2 world)
            {
                var sprite = _renderer.sprite;
                Vector2 local = _renderer.transform.InverseTransformPoint(world);
                float scale = _pixels.width / (float)sprite.texture.width;
                Vector2 px = (sprite.rect.position + sprite.pivot + local * sprite.pixelsPerUnit) * scale;
                int x = Mathf.FloorToInt(px.x), y = Mathf.FloorToInt(px.y);
                return x >= 0 && y >= 0 && x < _pixels.width && y < _pixels.height && _pixels.GetPixel(x, y).a > 0.5f;
            }

            public void Dispose() => Object.DestroyImmediate(_pixels);
        }
    }
}
