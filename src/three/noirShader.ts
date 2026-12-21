import * as THREE from 'three';
import type { LightingPreset, NoirShaderParams } from '../../shared/types';

export interface NoirMaterialOptions {
  baseColor: string;
  uvScale?: number;
  emissive?: number;
  albedoMap?: THREE.Texture | null;
  normalMap?: THREE.Texture | null;
  roughnessMap?: THREE.Texture | null;
}

const NOIR_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying vec3 vViewPos;

  void main() {
    vUv = uv;
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vec4 mvPos = viewMatrix * worldPosition;
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const NOIR_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform float uUvScale;
  uniform float uEmissive;

  uniform sampler2D uAlbedoMap;
  uniform float uHasAlbedoMap;
  uniform sampler2D uNormalMap;
  uniform float uHasNormalMap;
  uniform sampler2D uRoughnessMap;
  uniform float uHasRoughnessMap;

  uniform vec3 uKeyDir;
  uniform vec3 uKeyColor;
  uniform float uKeyIntensity;
  uniform vec3 uFillSkyColor;
  uniform vec3 uFillGroundColor;
  uniform float uFillIntensity;

  uniform vec3 uPointLightPos;
  uniform vec3 uPointLightColor;
  uniform float uPointLightIntensity;
  uniform float uPointLightDistance;
  uniform float uSpotCone;

  uniform vec3 uShadowColor;
  uniform float uShadowThreshold;
  uniform float uShadowSmoothness;

  uniform vec3 uRimColor;
  uniform float uRimIntensity;
  uniform float uRimThreshold;
  uniform float uRimSmoothness;

  uniform float uRoughnessMultiplier;
  uniform float uSpecularIntensity;
  uniform float uInkHatchStrength;
  uniform float uWetPuddleStrength;

  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying vec3 vViewPos;

  void main() {
    vec2 tiledUv = vUv * uUvScale;
    vec3 albedo = uBaseColor;
    if (uHasAlbedoMap > 0.5) {
      vec3 texCol = texture2D(uAlbedoMap, tiledUv).rgb;
      albedo = mix(texCol, texCol * (uBaseColor * 1.35 + vec3(0.2)), 0.45);
    }

    vec3 N = normalize(vWorldNormal);
    if (uHasNormalMap > 0.5) {
      vec3 mapN = texture2D(uNormalMap, tiledUv).xyz * 2.0 - 1.0;
      vec3 up = abs(N.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
      vec3 T = normalize(cross(up, N));
      vec3 B = cross(N, T);
      N = normalize(N + (T * mapN.x + B * mapN.y) * 0.42);
    }

    float roughSample = 0.85;
    if (uHasRoughnessMap > 0.5) {
      roughSample = texture2D(uRoughnessMap, tiledUv).r;
    }
    float effectiveRoughness = clamp(roughSample * uRoughnessMultiplier, 0.08, 0.98);
    // Wet puddle boost on upward-facing surfaces (Stray wet decay aesthetic)
    float upMask = smoothstep(0.65, 0.95, N.y);
    float puddleNoise = fract(sin(dot(floor(vWorldPos.xz * 2.2), vec2(12.9898, 78.233))) * 43758.5453);
    float puddleZone = upMask * uWetPuddleStrength * smoothstep(0.45, 0.85, sin(vWorldPos.x * 0.9 + puddleNoise) * cos(vWorldPos.z * 0.85) * 0.5 + 0.5);
    effectiveRoughness = mix(effectiveRoughness, 0.12, puddleZone);

    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uKeyDir);

    // Key toon ramp mirroring uuh_noir_toon.gdshader
    float ndotl = dot(N, L) * 0.5 + 0.5;
    float s = max(0.01, uShadowSmoothness);
    float toonBand = smoothstep(uShadowThreshold - s, uShadowThreshold + s, ndotl);

    // Local point / neon / flashlight contribution
    vec3 toPoint = uPointLightPos - vWorldPos;
    float dist = length(toPoint);
    vec3 pDir = toPoint / max(dist, 0.001);
    float atten = clamp(1.0 - dist / max(uPointLightDistance, 1.0), 0.0, 1.0);
    atten = atten * atten;
    if (uSpotCone > 0.5) {
      vec3 coneDir = normalize(vec3(0.0, -0.35, -1.0));
      float cone = smoothstep(0.72, 0.92, dot(-pDir, coneDir));
      atten *= cone * 1.45;
    }
    float pNdotL = max(0.0, dot(N, pDir));
    float pointBand = smoothstep(0.12, 0.45, pNdotL) * atten * uPointLightIntensity;

    // Hemisphere fill
    float hemiMix = N.y * 0.5 + 0.5;
    vec3 hemi = mix(uFillGroundColor, uFillSkyColor, hemiMix) * uFillIntensity;

    // Graphic-novel ink hatching in deep shadow bands
    float hatchCoord = (vWorldPos.x + vWorldPos.y + vWorldPos.z) * 14.0;
    float hatchLine = smoothstep(0.55, 0.92, abs(sin(hatchCoord)));
    float shadowMask = (1.0 - toonBand) * (1.0 - clamp(pointBand, 0.0, 1.0));
    float hatchDarken = 1.0 - shadowMask * hatchLine * uInkHatchStrength * 0.55;

    vec3 litColor = albedo * (hemi + uKeyColor * uKeyIntensity * 0.55);
    vec3 darkShadow = albedo * uShadowColor * 1.65 * hatchDarken;
    vec3 diffuse = mix(darkShadow, litColor, toonBand);
    diffuse += albedo * uPointLightColor * pointBand * 0.72;

    // Stylized specular highlight modulated by roughness_multiplier & puddles
    vec3 H = normalize(L + V);
    float specPower = mix(96.0, 8.0, effectiveRoughness);
    float specRaw = pow(max(0.0, dot(N, H)), specPower);
    float specStep = smoothstep(0.32, 0.48, specRaw);
    vec3 specCol = mix(uKeyColor, uPointLightColor, puddleZone * 0.65) * specStep * uSpecularIntensity * (1.0 - effectiveRoughness * 0.72 + puddleZone * 0.85);

    // Fresnel Noir Rim Light
    float fresnel = 1.0 - max(0.0, dot(N, V));
    float rimEdge = smoothstep(uRimThreshold - uRimSmoothness, uRimThreshold + uRimSmoothness, fresnel);
    float rimLightGate = mix(0.35, 1.0, max(toonBand, clamp(pointBand, 0.0, 1.0)));
    vec3 rim = uRimColor * rimEdge * uRimIntensity * rimLightGate;

    vec3 finalCol = diffuse + specCol + rim + albedo * uEmissive;

    // Exponential Fog2 matching Tapera atmosphere
    float fogDist = length(vViewPos);
    float fogFactor = 1.0 - exp(-pow(fogDist * uFogDensity, 2.0));
    finalCol = mix(finalCol, uFogColor, clamp(fogFactor, 0.0, 0.92));

    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

const OUTLINE_VERTEX_SHADER = /* glsl */ `
  uniform float uOutlineWidth;
  varying vec3 vViewPos;

  void main() {
    // Scale outline width cleanly in world meters (0.0015 - 0.004 * 8 visual studio boost)
    float extrusion = uOutlineWidth * 10.5;
    vec3 displaced = position + normal * extrusion;
    vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const OUTLINE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uOutlineColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec3 vViewPos;

  void main() {
    float fogDist = length(vViewPos);
    float fogFactor = 1.0 - exp(-pow(fogDist * uFogDensity, 2.0));
    vec3 col = mix(uOutlineColor, uFogColor, clamp(fogFactor, 0.0, 0.92));
    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createNoirShaderMaterial(
  shader: NoirShaderParams,
  preset: LightingPreset,
  options: NoirMaterialOptions,
): THREE.ShaderMaterial {
  const keyDir = new THREE.Vector3(
    preset.keyPosition.x,
    preset.keyPosition.y,
    preset.keyPosition.z,
  ).normalize();

  return new THREE.ShaderMaterial({
    uniforms: {
      uBaseColor: { value: new THREE.Color(options.baseColor) },
      uUvScale: { value: options.uvScale ?? 1.0 },
      uEmissive: { value: options.emissive ?? 0.0 },
      uAlbedoMap: { value: options.albedoMap ?? null },
      uHasAlbedoMap: { value: options.albedoMap ? 1.0 : 0.0 },
      uNormalMap: { value: options.normalMap ?? null },
      uHasNormalMap: { value: options.normalMap ? 1.0 : 0.0 },
      uRoughnessMap: { value: options.roughnessMap ?? null },
      uHasRoughnessMap: { value: options.roughnessMap ? 1.0 : 0.0 },
      uKeyDir: { value: keyDir },
      uKeyColor: { value: new THREE.Color(preset.keyColor) },
      uKeyIntensity: { value: preset.keyIntensity },
      uFillSkyColor: { value: new THREE.Color(preset.fillSkyColor) },
      uFillGroundColor: { value: new THREE.Color(preset.fillGroundColor) },
      uFillIntensity: { value: preset.fillIntensity },
      uPointLightPos: {
        value: new THREE.Vector3(
          preset.pointLightPosition.x,
          preset.pointLightPosition.y,
          preset.pointLightPosition.z,
        ),
      },
      uPointLightColor: { value: new THREE.Color(preset.pointLightColor) },
      uPointLightIntensity: { value: preset.pointLightIntensity },
      uPointLightDistance: { value: preset.pointLightDistance },
      uSpotCone: { value: preset.spotlightCone ? 1.0 : 0.0 },
      uShadowColor: { value: new THREE.Color(shader.shadowColor) },
      uShadowThreshold: { value: shader.shadowThreshold },
      uShadowSmoothness: { value: shader.shadowSmoothness },
      uRimColor: { value: new THREE.Color(shader.rimColor) },
      uRimIntensity: { value: shader.rimIntensity },
      uRimThreshold: { value: shader.rimThreshold },
      uRimSmoothness: { value: shader.rimSmoothness },
      uRoughnessMultiplier: { value: shader.roughnessMultiplier },
      uSpecularIntensity: { value: shader.specularIntensity },
      uInkHatchStrength: { value: shader.inkHatchStrength },
      uWetPuddleStrength: { value: shader.wetPuddleStrength },
      uFogColor: { value: new THREE.Color(preset.fogHex) },
      uFogDensity: { value: preset.fogDensity },
    },
    vertexShader: NOIR_VERTEX_SHADER,
    fragmentShader: NOIR_FRAGMENT_SHADER,
  });
}

export function createNoirOutlineMaterial(
  shader: NoirShaderParams,
  preset: LightingPreset,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uOutlineWidth: { value: shader.outlineWidth },
      uOutlineColor: { value: new THREE.Color(shader.outlineColor) },
      uFogColor: { value: new THREE.Color(preset.fogHex) },
      uFogDensity: { value: preset.fogDensity },
    },
    vertexShader: OUTLINE_VERTEX_SHADER,
    fragmentShader: OUTLINE_FRAGMENT_SHADER,
    side: THREE.BackSide,
  });
}

export function syncNoirMaterialUniforms(
  mat: THREE.ShaderMaterial,
  shader: NoirShaderParams,
  preset: LightingPreset,
): void {
  const u = mat.uniforms;
  if (u.uShadowColor) {
    (u.uKeyDir.value as THREE.Vector3)
      .set(preset.keyPosition.x, preset.keyPosition.y, preset.keyPosition.z)
      .normalize();
    (u.uKeyColor.value as THREE.Color).set(preset.keyColor);
    u.uKeyIntensity.value = preset.keyIntensity;
    (u.uFillSkyColor.value as THREE.Color).set(preset.fillSkyColor);
    (u.uFillGroundColor.value as THREE.Color).set(preset.fillGroundColor);
    u.uFillIntensity.value = preset.fillIntensity;
    (u.uPointLightPos.value as THREE.Vector3).set(
      preset.pointLightPosition.x,
      preset.pointLightPosition.y,
      preset.pointLightPosition.z,
    );
    (u.uPointLightColor.value as THREE.Color).set(preset.pointLightColor);
    u.uPointLightIntensity.value = preset.pointLightIntensity;
    u.uPointLightDistance.value = preset.pointLightDistance;
    u.uSpotCone.value = preset.spotlightCone ? 1.0 : 0.0;

    (u.uShadowColor.value as THREE.Color).set(shader.shadowColor);
    u.uShadowThreshold.value = shader.shadowThreshold;
    u.uShadowSmoothness.value = shader.shadowSmoothness;
    (u.uRimColor.value as THREE.Color).set(shader.rimColor);
    u.uRimIntensity.value = shader.rimIntensity;
    u.uRimThreshold.value = shader.rimThreshold;
    u.uRimSmoothness.value = shader.rimSmoothness;
    u.uRoughnessMultiplier.value = shader.roughnessMultiplier;
    u.uSpecularIntensity.value = shader.specularIntensity;
    u.uInkHatchStrength.value = shader.inkHatchStrength;
    u.uWetPuddleStrength.value = shader.wetPuddleStrength;
    (u.uFogColor.value as THREE.Color).set(preset.fogHex);
    u.uFogDensity.value = preset.fogDensity;
  } else if (u.uOutlineWidth) {
    u.uOutlineWidth.value = shader.outlineWidth;
    (u.uOutlineColor.value as THREE.Color).set(shader.outlineColor);
    (u.uFogColor.value as THREE.Color).set(preset.fogHex);
    u.uFogDensity.value = preset.fogDensity;
  }
}
