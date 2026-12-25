import * as THREE from 'three';
import { SHADER_PRESETS } from '../../shared/forjaShaders';
import type {
  LightingStudioState,
  MaterialModelo,
  ShaderPresetId,
} from '../../shared/forjaTypes';
import type { PbrTextureSet } from './textureSynth';

const STYLIZED_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalWorld;
varying vec3 vWorldPos;

void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vNormalWorld = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const CARTOON_NOIR_FRAG = /* glsl */ `
uniform sampler2D uAlbedoMap;
uniform vec3 uBaseColor;
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform float uLightIntensity;
uniform vec3 uEmissiveColor;
uniform float uEmissiveStrength;
uniform float uOpacity;

varying vec2 vUv;
varying vec3 vNormalWorld;
varying vec3 vWorldPos;

void main() {
  vec3 tex = texture2D(uAlbedoMap, vUv).rgb * uBaseColor;
  float luma = dot(tex, vec3(0.299, 0.587, 0.114));
  vec3 base = mix(vec3(luma), tex, 0.65);

  vec3 N = normalize(vNormalWorld);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);

  float ndl = dot(N, L);
  float band1 = smoothstep(0.16, 0.24, ndl);
  float band2 = smoothstep(0.56, 0.63, ndl);

  vec3 deepShadow = vec3(0.035, 0.042, 0.068);
  vec3 lit = mix(deepShadow, base * 0.86, band1);
  lit = mix(lit, base * 1.18, band2);

  float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
  vec3 rim = vec3(0.32, 0.82, 0.96) * smoothstep(0.52, 0.72, fresnel) * 1.05;

  vec3 color = (lit * max(0.35, uLightIntensity * 0.55) * uLightColor) + rim * 0.55 + (uEmissiveColor * uEmissiveStrength);
  gl_FragColor = vec4(color, uOpacity);
}
`;

const ANIME_FRAG = /* glsl */ `
uniform sampler2D uAlbedoMap;
uniform vec3 uBaseColor;
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform float uLightIntensity;
uniform vec3 uEmissiveColor;
uniform float uEmissiveStrength;
uniform float uOpacity;

varying vec2 vUv;
varying vec3 vNormalWorld;
varying vec3 vWorldPos;

void main() {
  vec3 tex = texture2D(uAlbedoMap, vUv).rgb * uBaseColor;
  vec3 base = pow(max(tex, vec3(0.001)), vec3(0.9));

  vec3 N = normalize(vNormalWorld);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);

  float ndl = dot(N, L);
  float step1 = smoothstep(0.04, 0.11, ndl);
  vec3 shadeTint = vec3(0.56, 0.60, 0.82);
  vec3 col = mix(base * shadeTint, base * 1.14, step1);

  vec3 H = normalize(L + V);
  float spec = smoothstep(0.87, 0.90, max(dot(N, H), 0.0));
  float rim = smoothstep(0.68, 0.78, 1.0 - clamp(dot(N, V), 0.0, 1.0));

  vec3 color = col * max(0.45, uLightIntensity * 0.52) * uLightColor
    + (vec3(spec * 0.52) + vec3(rim * 0.24)) * uLightColor
    + (uEmissiveColor * uEmissiveStrength);
  gl_FragColor = vec4(color, uOpacity);
}
`;

const ARCANE_FRAG = /* glsl */ `
uniform sampler2D uAlbedoMap;
uniform vec3 uBaseColor;
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform float uLightIntensity;
uniform vec3 uEmissiveColor;
uniform float uEmissiveStrength;
uniform float uOpacity;

varying vec2 vUv;
varying vec3 vNormalWorld;
varying vec3 vWorldPos;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

void main() {
  vec2 cell = floor(vUv * vec2(30.0, 14.0));
  float stroke = hash21(cell);

  vec3 tex = texture2D(uAlbedoMap, vUv).rgb * uBaseColor;
  float luma = dot(tex, vec3(0.299, 0.587, 0.114));
  vec3 sat = mix(vec3(luma), tex, 1.32);
  vec3 base = clamp(sat * (0.87 + 0.25 * stroke), vec3(0.0), vec3(1.0));

  vec3 N = normalize(vNormalWorld);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);

  float ndl = dot(N, L);
  float b1 = smoothstep(-0.08, 0.08, ndl);
  float b2 = smoothstep(0.42, 0.56, ndl);

  vec3 shadowTint = vec3(0.26, 0.19, 0.40);
  vec3 painted = mix(base * shadowTint * 1.45, base, b1);
  painted = mix(painted, base * 1.24, b2);

  float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.5);
  vec3 rimGlow = vec3(0.96, 0.56, 0.22) * smoothstep(0.42, 0.72, rim) * 0.85;

  vec3 color = (painted * max(0.42, uLightIntensity * 0.52) * uLightColor)
    + rimGlow * 0.65
    + (uEmissiveColor * uEmissiveStrength);
  gl_FragColor = vec4(color, uOpacity);
}
`;

const OUTLINE_VERT = /* glsl */ `
uniform float uOutlineWidth;
void main() {
  vec3 extruded = position + normal * uOutlineWidth;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(extruded, 1.0);
}
`;

const OUTLINE_FRAG = /* glsl */ `
uniform vec3 uOutlineColor;
void main() {
  gl_FragColor = vec4(uOutlineColor, 1.0);
}
`;

function computeLightDirection(lightState: LightingStudioState): THREE.Vector3 {
  const dir = new THREE.Vector3(
    lightState.position[0],
    lightState.position[1],
    lightState.position[2],
  );
  if (dir.lengthSq() < 0.001) {
    dir.set(1, 1.5, 1);
  }
  return dir.normalize();
}

export function isStylizedShader(preset: ShaderPresetId): boolean {
  return preset === 'cartoon_noir' || preset === 'anime' || preset === 'arcane_pintado';
}

export function buildMaterialForShader(
  mat: MaterialModelo,
  maps: PbrTextureSet,
  shaderPreset: ShaderPresetId,
  lightState: LightingStudioState,
  cutawayActive: boolean,
  isCutawayTarget: boolean,
): THREE.Material {
  const isGlass = mat.padrao_procedural === 'glass';
  const transparent = isGlass || (cutawayActive && isCutawayTarget);
  const opacity = cutawayActive && isCutawayTarget ? 0.2 : isGlass ? 0.42 : 1.0;

  if (isStylizedShader(shaderPreset) && !isGlass) {
    const frag =
      shaderPreset === 'cartoon_noir'
        ? CARTOON_NOIR_FRAG
        : shaderPreset === 'anime'
          ? ANIME_FRAG
          : ARCANE_FRAG;

    const shaderMat = new THREE.ShaderMaterial({
      name: mat.id,
      vertexShader: STYLIZED_VERT,
      fragmentShader: frag,
      transparent,
      depthWrite: !transparent,
      uniforms: {
        uAlbedoMap: { value: maps.albedo },
        uBaseColor: { value: new THREE.Color('#ffffff') },
        uLightDir: { value: computeLightDirection(lightState) },
        uLightColor: { value: new THREE.Color(lightState.lightColor) },
        uLightIntensity: { value: lightState.intensity },
        uEmissiveColor: { value: new THREE.Color(mat.emissive_hex || '#000000') },
        uEmissiveStrength: { value: mat.emissive_strength || 0 },
        uOpacity: { value: opacity },
      },
    });
    shaderMat.userData = { forjaStylized: true, materialId: mat.id };
    return shaderMat;
  }

  // Standard PBR path (pbr_padrao, realista_aventura, realista_terror, and glass)
  const tint = new THREE.Color('#ffffff');
  let normalScale = 1.0;
  let roughnessMult = 1.0;

  if (shaderPreset === 'realista_aventura') {
    tint.setRGB(1.08, 1.03, 0.92);
    normalScale = 1.5;
  } else if (shaderPreset === 'realista_terror') {
    tint.setRGB(0.76, 0.84, 0.88);
    normalScale = 1.65;
    roughnessMult = 0.92;
  }

  const std = new THREE.MeshStandardMaterial({
    name: mat.id,
    color: tint,
    map: maps.albedo,
    roughnessMap: maps.roughness,
    normalMap: maps.normal,
    normalScale: new THREE.Vector2(normalScale, normalScale),
    roughness: Math.max(0.05, Math.min(1.0, mat.roughness * roughnessMult)),
    metalness: Math.max(0, Math.min(1, mat.metalness)),
    emissive: new THREE.Color(mat.emissive_hex || '#000000'),
    emissiveIntensity: mat.emissive_strength || 0,
    transparent,
    opacity,
    depthWrite: !transparent,
  });
  std.userData = { forjaStandard: true, materialId: mat.id };
  return std;
}

export function createOutlineMaterial(shaderPreset: ShaderPresetId): THREE.ShaderMaterial | null {
  const spec = SHADER_PRESETS[shaderPreset];
  if (!spec.outlineEnabled || spec.outlineWidth <= 0) {
    return null;
  }
  return new THREE.ShaderMaterial({
    name: `outline_${shaderPreset}`,
    vertexShader: OUTLINE_VERT,
    fragmentShader: OUTLINE_FRAG,
    side: THREE.BackSide,
    uniforms: {
      uOutlineWidth: { value: spec.outlineWidth },
      uOutlineColor: { value: new THREE.Color(spec.outlineColor) },
    },
  });
}

/**
 * Fast uniform update when lighting sliders change, avoiding geometry rebuilds.
 */
export function updateShaderLightUniforms(
  root: THREE.Object3D,
  lightState: LightingStudioState,
): void {
  const dir = computeLightDirection(lightState);
  const col = new THREE.Color(lightState.lightColor);
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = obj.material;
    if (mat instanceof THREE.ShaderMaterial && mat.userData?.forjaStylized) {
      if (mat.uniforms.uLightDir) mat.uniforms.uLightDir.value.copy(dir);
      if (mat.uniforms.uLightColor) mat.uniforms.uLightColor.value.copy(col);
      if (mat.uniforms.uLightIntensity) mat.uniforms.uLightIntensity.value = lightState.intensity;
    }
  });
}
