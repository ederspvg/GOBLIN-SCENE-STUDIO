import type { ShaderPresetId } from './forjaTypes';

export interface ShaderPresetSpec {
  id: ShaderPresetId;
  nome: string;
  resumo: string;
  filename: string;
  fogDensity: number;
  defaultBgHex: string;
  outlineEnabled: boolean;
  outlineColor: string;
  outlineWidth: number;
  gdshaderCode: string;
}

export const SHADER_PRESETS: Record<ShaderPresetId, ShaderPresetSpec> = {
  pbr_padrao: {
    id: 'pbr_padrao',
    nome: 'PBR Padrão (Preview Neutro)',
    resumo: 'Renderização fisicamente baseada neutra para inspeção fiel de albedo, roughness e metalness.',
    filename: 'forja_pbr_padrao.gdshader',
    fogDensity: 0.008,
    defaultBgHex: '#12151c',
    outlineEnabled: false,
    outlineColor: '#000000',
    outlineWidth: 0.0,
    gdshaderCode: `shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back, diffuse_burley, specular_schlick_ggx;

uniform vec4 albedo_color : source_color = vec4(1.0);
uniform sampler2D albedo_texture : source_color, filter_linear_mipmap, repeat_enable;
uniform sampler2D roughness_texture : hint_roughness_r, filter_linear_mipmap, repeat_enable;
uniform sampler2D normal_texture : hint_normal, filter_linear_mipmap, repeat_enable;
uniform float roughness_value : hint_range(0.0, 1.0) = 0.5;
uniform float metallic_value : hint_range(0.0, 1.0) = 0.0;
uniform vec3 emissive_color : source_color = vec3(0.0);
uniform float emissive_strength : hint_range(0.0, 8.0) = 0.0;

void fragment() {
    vec4 tex = texture(albedo_texture, UV);
    ALBEDO = tex.rgb * albedo_color.rgb;
    ROUGHNESS = clamp(texture(roughness_texture, UV).r * roughness_value, 0.04, 1.0);
    METALLIC = metallic_value;
    NORMAL_MAP = texture(normal_texture, UV).rgb;
    EMISSION = emissive_color * emissive_strength;
}
`,
  },

  cartoon_noir: {
    id: 'cartoon_noir',
    nome: 'Cartoon Noir',
    resumo: 'Cel-shading de alto contraste, sombras em preto profundo, rim light frio/neon e contorno inverted-hull.',
    filename: 'forja_cartoon_noir.gdshader',
    fogDensity: 0.018,
    defaultBgHex: '#090b10',
    outlineEnabled: true,
    outlineColor: '#050608',
    outlineWidth: 0.022,
    gdshaderCode: `shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back;

uniform vec4 albedo_color : source_color = vec4(0.85, 0.87, 0.92, 1.0);
uniform sampler2D albedo_texture : source_color, filter_linear_mipmap, repeat_enable;
uniform vec3 shadow_color : source_color = vec3(0.04, 0.05, 0.08);
uniform vec3 rim_color : source_color = vec3(0.32, 0.82, 0.96);
uniform float rim_intensity : hint_range(0.0, 3.0) = 1.25;
uniform float shadow_cut : hint_range(-0.5, 0.8) = 0.22;
uniform vec3 emissive_color : source_color = vec3(0.0);
uniform float emissive_strength : hint_range(0.0, 8.0) = 0.0;

void fragment() {
    vec3 base = texture(albedo_texture, UV).rgb * albedo_color.rgb;
    // Slight noir desaturation preserving warm/neon accents
    float luma = dot(base, vec3(0.299, 0.587, 0.114));
    ALBEDO = mix(vec3(luma), base, 0.65);
    EMISSION = emissive_color * emissive_strength;
}

void light() {
    float ndl = dot(NORMAL, LIGHT);
    float band = smoothstep(shadow_cut - 0.03, shadow_cut + 0.03, ndl);
    float mid_band = smoothstep(shadow_cut + 0.35, shadow_cut + 0.41, ndl);
    vec3 lit = mix(shadow_color, ALBEDO * 0.82, band);
    lit = mix(lit, ALBEDO * 1.15, mid_band);
    float fresnel = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 3.0);
    vec3 rim = rim_color * smoothstep(0.55, 0.72, fresnel) * rim_intensity;
    DIFFUSE_LIGHT += (lit + rim) * LIGHT_COLOR * ATTENUATION;
}
`,
  },

  anime: {
    id: 'anime',
    nome: 'Anime',
    resumo: 'Sombras coloridas suaves em duas bandas, specular nítido recortado e contorno fino elegante.',
    filename: 'forja_anime.gdshader',
    fogDensity: 0.009,
    defaultBgHex: '#151a26',
    outlineEnabled: true,
    outlineColor: '#1b1626',
    outlineWidth: 0.012,
    gdshaderCode: `shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back;

uniform vec4 albedo_color : source_color = vec4(1.0);
uniform sampler2D albedo_texture : source_color, filter_linear_mipmap, repeat_enable;
uniform vec3 shade_tint : source_color = vec3(0.58, 0.62, 0.82);
uniform float spec_threshold : hint_range(0.5, 0.99) = 0.88;
uniform vec3 emissive_color : source_color = vec3(0.0);
uniform float emissive_strength : hint_range(0.0, 8.0) = 0.0;

void fragment() {
    vec3 base = texture(albedo_texture, UV).rgb * albedo_color.rgb;
    ALBEDO = pow(base, vec3(0.92));
    EMISSION = emissive_color * emissive_strength;
}

void light() {
    float ndl = dot(NORMAL, LIGHT);
    float step1 = smoothstep(0.05, 0.12, ndl);
    vec3 col = mix(ALBEDO * shade_tint, ALBEDO * 1.12, step1);
    vec3 half_vec = normalize(LIGHT + VIEW);
    float spec = smoothstep(spec_threshold, spec_threshold + 0.02, dot(NORMAL, half_vec));
    float rim = smoothstep(0.68, 0.78, 1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0));
    DIFFUSE_LIGHT += col * LIGHT_COLOR * ATTENUATION;
    SPECULAR_LIGHT += (vec3(spec * 0.65) + vec3(rim * 0.25)) * LIGHT_COLOR * ATTENUATION;
}
`,
  },

  realista_aventura: {
    id: 'realista_aventura',
    nome: 'Realista Aventura',
    resumo: 'Iluminação quente equilibrada, contraste cinematográfico e micro-relevo forte de superfície.',
    filename: 'forja_realista_aventura.gdshader',
    fogDensity: 0.011,
    defaultBgHex: '#1a1916',
    outlineEnabled: false,
    outlineColor: '#000000',
    outlineWidth: 0.0,
    gdshaderCode: `shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back, diffuse_burley, specular_schlick_ggx;

uniform vec4 albedo_color : source_color = vec4(1.0);
uniform sampler2D albedo_texture : source_color, filter_linear_mipmap, repeat_enable;
uniform sampler2D roughness_texture : hint_roughness_r, filter_linear_mipmap, repeat_enable;
uniform sampler2D normal_texture : hint_normal, filter_linear_mipmap, repeat_enable;
uniform float normal_depth : hint_range(0.0, 2.5) = 1.45;
uniform float warmth : hint_range(0.0, 0.35) = 0.12;
uniform vec3 emissive_color : source_color = vec3(0.0);
uniform float emissive_strength : hint_range(0.0, 8.0) = 0.0;

void fragment() {
    vec3 base = texture(albedo_texture, UV).rgb * albedo_color.rgb;
    vec3 warm_grade = base * vec3(1.0 + warmth, 1.0 + warmth * 0.4, 1.0 - warmth * 0.6);
    ALBEDO = clamp(warm_grade, vec3(0.0), vec3(1.0));
    ROUGHNESS = clamp(texture(roughness_texture, UV).r, 0.12, 0.96);
    NORMAL_MAP = texture(normal_texture, UV).rgb;
    NORMAL_MAP_DEPTH = normal_depth;
    EMISSION = emissive_color * emissive_strength;
}
`,
  },

  realista_terror: {
    id: 'realista_terror',
    nome: 'Realista Terror',
    resumo: 'Dessaturado frio, alto contraste em áreas escuras, neblina exponencial densa e sujeira acentuada.',
    filename: 'forja_realista_terror.gdshader',
    fogDensity: 0.032,
    defaultBgHex: '#07090b',
    outlineEnabled: false,
    outlineColor: '#000000',
    outlineWidth: 0.0,
    gdshaderCode: `shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back, diffuse_burley, specular_schlick_ggx;

uniform vec4 albedo_color : source_color = vec4(1.0);
uniform sampler2D albedo_texture : source_color, filter_linear_mipmap, repeat_enable;
uniform sampler2D roughness_texture : hint_roughness_r, filter_linear_mipmap, repeat_enable;
uniform sampler2D normal_texture : hint_normal, filter_linear_mipmap, repeat_enable;
uniform float grime_strength : hint_range(0.0, 1.0) = 0.42;
uniform vec3 emissive_color : source_color = vec3(0.0);
uniform float emissive_strength : hint_range(0.0, 8.0) = 0.0;

void fragment() {
    vec3 base = texture(albedo_texture, UV).rgb * albedo_color.rgb;
    float luma = dot(base, vec3(0.299, 0.587, 0.114));
    vec3 cold = mix(vec3(luma), base, 0.35) * vec3(0.84, 0.91, 0.96);
    // Crush dark crevices and apply grime modulation
    float grime = fract(sin(dot(floor(UV * 128.0), vec2(12.9898, 78.233))) * 43758.5453);
    cold *= mix(1.0, 0.68 + 0.32 * grime, grime_strength);
    ALBEDO = pow(clamp(cold, vec3(0.0), vec3(1.0)), vec3(1.22));
    ROUGHNESS = clamp(texture(roughness_texture, UV).r * 0.9, 0.15, 0.98);
    NORMAL_MAP = texture(normal_texture, UV).rgb;
    NORMAL_MAP_DEPTH = 1.6;
    EMISSION = emissive_color * emissive_strength;
}
`,
  },

  arcane_pintado: {
    id: 'arcane_pintado',
    nome: 'Arcane / Pintado à Mão',
    resumo: 'Tons saturados estilizados, pinceladas/hachuras procedurais e luz de recorte vibrante.',
    filename: 'forja_arcane_pintado.gdshader',
    fogDensity: 0.014,
    defaultBgHex: '#10101a',
    outlineEnabled: true,
    outlineColor: '#120e1c',
    outlineWidth: 0.015,
    gdshaderCode: `shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back;

uniform vec4 albedo_color : source_color = vec4(1.0);
uniform sampler2D albedo_texture : source_color, filter_linear_mipmap, repeat_enable;
uniform vec3 shadow_tint : source_color = vec3(0.22, 0.16, 0.34);
uniform vec3 rim_accent : source_color = vec3(0.95, 0.56, 0.22);
uniform float brush_scale : hint_range(8.0, 64.0) = 28.0;
uniform vec3 emissive_color : source_color = vec3(0.0);
uniform float emissive_strength : hint_range(0.0, 8.0) = 0.0;

float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
}

void fragment() {
    vec2 cell = floor(UV * vec2(brush_scale, brush_scale * 0.45));
    float stroke = hash21(cell);
    vec3 base = texture(albedo_texture, UV).rgb * albedo_color.rgb;
    // Boost chromatic saturation & apply painterly value jitter
    float luma = dot(base, vec3(0.299, 0.587, 0.114));
    vec3 sat = mix(vec3(luma), base, 1.28);
    ALBEDO = clamp(sat * (0.88 + 0.24 * stroke), vec3(0.0), vec3(1.0));
    EMISSION = emissive_color * emissive_strength;
}

void light() {
    float ndl = dot(NORMAL, LIGHT);
    float b1 = smoothstep(-0.08, 0.08, ndl);
    float b2 = smoothstep(0.42, 0.56, ndl);
    vec3 painted = mix(ALBEDO * shadow_tint * 1.4, ALBEDO, b1);
    painted = mix(painted, ALBEDO * 1.24, b2);
    float rim = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 2.5);
    vec3 rim_glow = rim_accent * smoothstep(0.42, 0.72, rim) * 0.9;
    DIFFUSE_LIGHT += (painted + rim_glow) * LIGHT_COLOR * ATTENUATION;
}
`,
  },
};

export const SHADER_PRESET_LIST: ShaderPresetSpec[] = [
  SHADER_PRESETS.pbr_padrao,
  SHADER_PRESETS.cartoon_noir,
  SHADER_PRESETS.anime,
  SHADER_PRESETS.realista_aventura,
  SHADER_PRESETS.realista_terror,
  SHADER_PRESETS.arcane_pintado,
];
