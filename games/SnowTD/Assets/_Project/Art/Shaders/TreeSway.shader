// Sprite-Lit-Default of URP (pass Universal2D) that bends with the wind: the higher a point stands above the foot of the
// tree, the farther it goes. The foot itself is stiff, so the stump left by felling, drawn by the same renderer, stands
// still. World height is used, so a felled tree lying on the snow does not sway either. ForestWind sets the wind.
Shader "SnowTD/Tree Sway"
{
    Properties
    {
        _MainTex("Diffuse", 2D) = "white" {}
        _MaskTex("Mask", 2D) = "white" {}
        _NormalMap("Normal Map", 2D) = "bump" {}
        _Give("Give (0 = stiff)", Range(0, 2)) = 1
        [HideInInspector] _Color("Tint", Color) = (1,1,1,1)
    }

    SubShader
    {
        Tags { "Queue" = "Transparent" "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" }

        Blend SrcAlpha OneMinusSrcAlpha, One OneMinusSrcAlpha
        Cull Off
        ZWrite Off

        Pass
        {
            Tags { "LightMode" = "Universal2D" }

            HLSLPROGRAM
            #include "Packages/com.unity.render-pipelines.universal/Shaders/2D/Include/Core2D.hlsl"

            #pragma vertex SwayVertex
            #pragma fragment LitFragment

            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/Shaders/2D/Include/ShapeLightShared.hlsl"

            struct Attributes
            {
                COMMON_2D_INPUTS
                half4 color        : COLOR;
            };

            struct Varyings
            {
                COMMON_2D_LIT_OUTPUTS
                half4 color        : COLOR;
            };

            #include "Packages/com.unity.render-pipelines.universal/Shaders/2D/Include/Lit2DCommon.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _Color;
                half _Give;
            CBUFFER_END

            // x: phase of the gusts, y: how far they bend a tree, z: steady lean (tiles sideways per tile of height).
            float4 _ForestWind;

            static const float StiffHeight = 0.6;

            float3 Sway(float3 positionOS)
            {
                float2 foot = GetObjectToWorldMatrix()._m03_m13;
                float lever = max(0.0, TransformObjectToWorld(positionOS).y - foot.y - StiffHeight);
                // A gust rolls through the forest, and every tree rocks a little on its own. Both repeat after 20 pi.
                float gust = sin(_ForestWind.x + dot(foot, float2(0.35, 0.2)));
                float own = sin(_ForestWind.x * 1.7 + dot(foot, float2(2.3, 3.1)));
                float shift = lever * _Give * (_ForestWind.z + _ForestWind.y * (0.65 * gust + 0.35 * own));
                return positionOS + mul((float3x3)GetWorldToObjectMatrix(), float3(shift, 0.0, 0.0));
            }

            Varyings SwayVertex(Attributes input)
            {
                input.positionOS = Sway(UnityFlipSprite(input.positionOS, unity_SpriteProps.xy));
                Varyings o = CommonLitVertex(input);
                o.color = input.color * _Color * unity_SpriteColor;
                return o;
            }

            half4 LitFragment(Varyings input) : SV_Target
            {
                return CommonLitFragment(input, input.color);
            }
            ENDHLSL
        }
    }
}
