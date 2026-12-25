using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering.Universal;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Shared light look: soft falloff (no flat bright discs on white snow), warm or cold tints, soft 2D shadows, and
    /// shadow casters on things that should block light (walls, trees, buildings, characters).
    /// </summary>
    public static class LightingSetup
    {
        public static readonly Color FireLight = new Color(1f, 0.62f, 0.32f);
        public static readonly Color LampLight = new Color(1f, 0.84f, 0.6f);
        public static readonly Color ColdLight = new Color(0.82f, 0.9f, 1f);

        /// <summary>A point light with a gentle falloff that casts soft shadows.</summary>
        public static void Point(Light2D light, Color color, float intensity, float outerRadius, float innerRadius = 0.2f,
            float falloff = 0.8f, bool shadows = true)
        {
            light.lightType = Light2D.LightType.Point;
            light.color = color;
            light.intensity = intensity;
            light.pointLightOuterRadius = outerRadius;
            light.pointLightInnerRadius = innerRadius;
            light.falloffIntensity = falloff;
            light.shadowsEnabled = shadows;
            light.shadowIntensity = 0.75f;
            light.shadowSoftness = 0.55f;
        }

        /// <summary>Makes a game object block light, shaped by its own collider (tilemap collider for walls).</summary>
        public static void CastShadow(GameObject go)
        {
            if (go.GetComponent<Collider2D>() == null) return;
            var caster = go.GetComponent<ShadowCaster2D>();
            if (caster == null) caster = go.AddComponent<ShadowCaster2D>();
            caster.castingOption = ShadowCaster2D.ShadowCastingOptions.CastShadow;
        }

        /// <summary>
        /// Makes a drawing block light by its own outline. The drawing itself stays lit, and nothing else does: a caster
        /// shaped like a collider bigger than the drawing leaves a white box of snow round it at night.
        /// </summary>
        public static void CastShadow(SpriteRenderer art)
        {
            var caster = art.gameObject.AddComponent<ShadowCaster2D>();
            caster.castingOption = ShadowCaster2D.ShadowCastingOptions.CastShadow;
            caster.alphaCutoff = SpriteOutline.SolidAlpha; // the soft shadow painted under a thing is not the thing
            var path = SpriteOutline.Of(art.sprite); // clockwise, like the caster's own default path

            // The game builds the mesh only when the hash differs from its unsaved previous value, which starts at 0.
            int hash = 17;
            foreach (var point in path) hash = unchecked(hash * 31 + point.GetHashCode());
            if (hash == 0) hash = 1;

            var so = new SerializedObject(caster);
            SerializedProperty Field(string name) =>
                so.FindProperty(name) ?? throw new InvalidOperationException($"ShadowCaster2D has no field '{name}'");
            Field("m_ShadowCastingSource").intValue = 1; // ShapeEditor
            var shape = Field("m_ShapePath");
            shape.arraySize = path.Length;
            for (int i = 0; i < path.Length; i++) shape.GetArrayElementAtIndex(i).vector3Value = path[i];
            Field("m_ShapePathHash").intValue = hash;
            Field("m_ShadowShape2DProvider").managedReferenceValue = null;
            Field("m_ShadowShape2DComponent").objectReferenceValue = null;
            so.ApplyModifiedPropertiesWithoutUndo();
        }
    }
}
