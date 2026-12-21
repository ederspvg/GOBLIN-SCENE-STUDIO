import { RotateCcw } from 'lucide-react';
import {
  DEFAULT_NOIR_SHADER,
  LIGHTING_PRESET_LIST,
} from '../../shared/shaderPresets';
import type { LightingPresetId, NoirShaderParams } from '../../shared/types';

interface ShaderPanelProps {
  shader: NoirShaderParams;
  lightingPresetId: LightingPresetId;
  useNoirShader: boolean;
  onChangeShader: (next: NoirShaderParams) => void;
  onSelectLighting: (id: LightingPresetId) => void;
  onToggleNoirShader: (enabled: boolean) => void;
}

export function ShaderPanel({
  shader,
  lightingPresetId,
  useNoirShader,
  onChangeShader,
  onSelectLighting,
  onToggleNoirShader,
}: ShaderPanelProps) {
  const update = <K extends keyof NoirShaderParams>(key: K, value: NoirShaderParams[K]) => {
    onChangeShader({ ...shader, [key]: value });
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-semibold text-white">
            Real-Time uuh_noir Validator
          </h2>
          <p className="mt-1 text-xs text-[#9BA3B0]">
            Mirrors Godot 4.8 uuh_noir_toon and uuh_noir_outline inverted hull. Values export straight into mat_*.tres.
          </p>
        </div>
        <button
          type="button"
          title="Reset uuh_noir defaults"
          onClick={() => onChangeShader({ ...DEFAULT_NOIR_SHADER })}
          className="p-1.5 rounded border border-white/10 bg-[#191E28] text-[#9BA3B0] hover:text-white"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Render Pipeline Toggle */}
      <div className="grid grid-cols-2 gap-1 rounded-md bg-[#0B0D11] p-1 border border-white/8">
        <button
          type="button"
          onClick={() => onToggleNoirShader(true)}
          className={`px-2.5 py-1.5 rounded text-xs font-medium transition-colors ${
            useNoirShader ? 'bg-[#E89B3C] text-[#0B0D11]' : 'text-[#9BA3B0] hover:text-white'
          }`}
        >
          uuh_noir Shader
        </button>
        <button
          type="button"
          onClick={() => onToggleNoirShader(false)}
          className={`px-2.5 py-1.5 rounded text-xs font-medium transition-colors ${
            !useNoirShader ? 'bg-white text-[#0B0D11]' : 'text-[#9BA3B0] hover:text-white'
          }`}
        >
          Studio PBR
        </button>
      </div>

      {/* 6 Tapera Lighting Presets */}
      <div className="space-y-2 border-t border-white/8 pt-4">
        <span className="block text-xs font-medium text-[#C5CBD6]">
          Tapera Lighting Presets (6 Zones)
        </span>
        <div className="space-y-1.5">
          {LIGHTING_PRESET_LIST.map((preset) => {
            const active = preset.id === lightingPresetId;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectLighting(preset.id)}
                className={`w-full text-left rounded-md border p-2.5 transition-colors ${
                  active
                    ? 'border-[#E89B3C] bg-[#1A1F2B]'
                    : 'border-white/8 bg-[#0B0D11] hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-white">{preset.name}</span>
                  <span className="flex items-center gap-1 shrink-0">
                    <span
                      className="inline-block w-2.5 h-2.5 rounded-sm border border-white/20"
                      style={{ backgroundColor: preset.keyColor }}
                    />
                    <span
                      className="inline-block w-2.5 h-2.5 rounded-sm border border-white/20"
                      style={{ backgroundColor: preset.rimColor }}
                    />
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[#8D96A6] leading-snug">
                  {preset.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Shader Uniform Sliders */}
      <div className="space-y-3 border-t border-white/8 pt-4">
        <span className="block text-xs font-medium text-[#C5CBD6]">
          Godot 4.8 Uniform Calibration
        </span>

        <div className="grid grid-cols-3 gap-2">
          <label className="block text-[11px] text-[#9BA3B0]">
            shadow_color
            <input
              type="color"
              value={shader.shadowColor}
              onChange={(e) => update('shadowColor', e.target.value)}
              className="mt-1 h-7 w-full cursor-pointer rounded border border-white/10 bg-[#0B0D11]"
            />
          </label>
          <label className="block text-[11px] text-[#9BA3B0]">
            rim_color
            <input
              type="color"
              value={shader.rimColor}
              onChange={(e) => update('rimColor', e.target.value)}
              className="mt-1 h-7 w-full cursor-pointer rounded border border-white/10 bg-[#0B0D11]"
            />
          </label>
          <label className="block text-[11px] text-[#9BA3B0]">
            outline_color
            <input
              type="color"
              value={shader.outlineColor}
              onChange={(e) => update('outlineColor', e.target.value)}
              className="mt-1 h-7 w-full cursor-pointer rounded border border-white/10 bg-[#0B0D11]"
            />
          </label>
        </div>

        {(
          [
            ['shadowThreshold', 'shadow_threshold', 0.1, 0.75, 0.01, 2],
            ['shadowSmoothness', 'shadow_smoothness (0.10–0.18)', 0.04, 0.3, 0.01, 2],
            ['rimIntensity', 'rim_intensity', 0, 1.8, 0.02, 2],
            ['rimThreshold', 'rim_threshold', 0.2, 0.9, 0.02, 2],
            ['rimSmoothness', 'rim_smoothness', 0.04, 0.4, 0.01, 2],
            ['roughnessMultiplier', 'roughness_multiplier', 0.2, 1.4, 0.02, 2],
            ['specularIntensity', 'specular_intensity', 0, 1.2, 0.02, 2],
            ['outlineWidth', 'outline_width (0.0015–0.004)', 0.0, 0.006, 0.0001, 4],
            ['inkHatchStrength', 'ink_hatch_shadow', 0, 1.0, 0.02, 2],
            ['wetPuddleStrength', 'wet_puddle_sheen', 0, 1.0, 0.02, 2],
          ] as [keyof NoirShaderParams, string, number, number, number, number][]
        ).map(([key, label, min, max, step, decimals]) => (
          <label key={key} className="block text-xs text-[#9BA3B0]">
            <div className="flex justify-between">
              <span>{label}</span>
              <span className="font-mono-tabular text-white">
                {Number(shader[key]).toFixed(decimals)}
              </span>
            </div>
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={Number(shader[key])}
              onChange={(e) => update(key, Number(e.target.value))}
              className="mt-1 w-full"
            />
          </label>
        ))}
      </div>
    </div>
  );
}
