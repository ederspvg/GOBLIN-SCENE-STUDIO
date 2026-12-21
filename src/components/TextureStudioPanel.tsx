import { useState, type ChangeEvent } from 'react';
import { Sparkles, Upload, RefreshCw, Check } from 'lucide-react';
import type { GeneratedTextureSet, TextureRecipe, ZoneId } from '../../shared/types';
import { processCustomAlbedoToPbrSet, requestNoirTextures } from '../lib/studioApi';

interface TextureStudioPanelProps {
  zone: ZoneId;
  slotBImage: string | null;
  textureSet: GeneratedTextureSet | null;
  recipe: TextureRecipe;
  applyTextureToScene: boolean;
  onChangeRecipe: (next: TextureRecipe) => void;
  onTextureGenerated: (set: GeneratedTextureSet) => void;
  onToggleApplyToScene: (apply: boolean) => void;
}

const SURFACE_PRESETS: Array<{
  type: TextureRecipe['surfaceType'];
  label: string;
  baseRoughness: number;
  wetness: number;
}> = [
  { type: 'wet_asphalt', label: 'Wet Asphalt (Stray)', baseRoughness: 0.78, wetness: 0.75 },
  { type: 'plaster', label: 'Decayed Plaster', baseRoughness: 0.89, wetness: 0.15 },
  { type: 'brick', label: 'Damp Brick', baseRoughness: 0.86, wetness: 0.32 },
  { type: 'concrete', label: 'Brutalist Concrete', baseRoughness: 0.84, wetness: 0.28 },
  { type: 'rotten_wood', label: 'Rotten Wood', baseRoughness: 0.91, wetness: 0.18 },
  { type: 'rust_metal', label: 'Oxidized Metal', baseRoughness: 0.72, wetness: 0.25 },
  { type: 'ceramic_tile', label: 'Cracked Tile', baseRoughness: 0.68, wetness: 0.48 },
];

export function TextureStudioPanel({
  zone,
  slotBImage,
  textureSet,
  recipe,
  applyTextureToScene,
  onChangeRecipe,
  onTextureGenerated,
  onToggleApplyToScene,
}: TextureStudioPanelProps) {
  const [prompt, setPrompt] = useState(
    recipe.prompt || 'Wet hand-inked Osasco concrete with oil puddles and noir brushwork cracks',
  );
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeMap, setActiveMap] = useState<'albedo' | 'normal' | 'roughness'>('albedo');

  const handleSynthesizeWithAi = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const result = await requestNoirTextures({
        prompt,
        zone,
        slotBMoodDataUrl: slotBImage ?? undefined,
      });
      onChangeRecipe(result.recipe);
      onTextureGenerated(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Texture synthesis failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleBakeRecipe = async (nextRecipe: TextureRecipe) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const result = await requestNoirTextures({ recipeOverride: nextRecipe });
      onTextureGenerated(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Texture bake failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleCustomUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      setLoading(true);
      setErrorMsg(null);
      try {
        const processed = await processCustomAlbedoToPbrSet(reader.result, {
          baseRoughness: recipe.baseRoughness,
          wetness: recipe.wetness,
          toroidalBlend: true,
        });
        onTextureGenerated({
          recipe: { ...recipe, name: file.name.replace(/\.[^.]+$/, '') },
          ...processed,
          seamless: true,
          resolution: 512,
        });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to process uploaded texture.');
      } finally {
        setLoading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const previewUrl =
    activeMap === 'albedo'
      ? textureSet?.albedoDataUrl
      : activeMap === 'normal'
        ? textureSet?.normalDataUrl
        : textureSet?.roughnessDataUrl;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-base font-semibold text-white">
          2D Noir Texture Studio
        </h2>
        <p className="mt-1 text-xs text-[#9BA3B0]">
          512×512 seamless flat-lit graphic-novel albedo, toroidal edge-tiling, Sobel normal, and calibrated matte/wet roughness.
        </p>
      </div>

      {/* Prompt & AI synthesis */}
      <div className="space-y-2.5">
        <textarea
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Describe surface patina, ink brushwork, wetness..."
          className="w-full rounded-md border border-white/10 bg-[#0B0D11] px-2.5 py-2 text-xs text-white placeholder:text-[#667085] focus:border-[#E89B3C] focus:outline-none"
        />
        <div className="flex gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={handleSynthesizeWithAi}
            className="flex-1 flex items-center justify-center gap-1.5 rounded-md bg-[#E89B3C] px-3 py-2 text-xs font-semibold text-[#0B0D11] hover:bg-[#f2a94c] disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {loading ? 'Generating 512px...' : 'Generate Noir Texture'}
          </button>
          <label
            title="Upload custom albedo for toroidal seamless tiling + Sobel normal/roughness"
            className="flex items-center gap-1.5 rounded-md border border-white/12 bg-[#191E28] px-3 py-2 text-xs text-[#C5CBD6] hover:bg-[#222938] cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleCustomUpload}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded border border-red-500/30 bg-red-500/10 px-2.5 py-2 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {/* 512x512 Map Inspector */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex gap-1">
            {(['albedo', 'normal', 'roughness'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setActiveMap(m)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium capitalize ${
                  activeMap === m
                    ? 'bg-[#222938] text-white'
                    : 'text-[#8D96A6] hover:text-white'
                }`}
              >
                _{m}.png
              </button>
            ))}
          </div>
          <span className="text-[11px] font-mono-tabular text-[#8D96A6]">512×512 · Seamless</span>
        </div>

        <div className="relative aspect-square w-full overflow-hidden rounded-md border border-white/10 bg-[#0B0D11]">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt={`Noir ${activeMap} map`}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-[#8D96A6]">
              Generating initial 512×512 texture set...
            </div>
          )}
        </div>

        <label className="flex items-center justify-between pt-1 text-xs text-[#C5CBD6] cursor-pointer">
          <span className="flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5 text-[#E89B3C]" />
            Apply Texture Set Live to 3D Scene
          </span>
          <input
            type="checkbox"
            checked={applyTextureToScene}
            onChange={(e) => onToggleApplyToScene(e.target.checked)}
            className="h-4 w-4 accent-[#E89B3C]"
          />
        </label>
      </div>

      {/* Surface presets & fine controls */}
      <div className="space-y-3 border-t border-white/8 pt-4">
        <span className="block text-xs font-medium text-[#C5CBD6]">Surface Preset</span>
        <div className="grid grid-cols-2 gap-1.5">
          {SURFACE_PRESETS.map((preset) => (
            <button
              key={preset.type}
              type="button"
              onClick={() => {
                const next: TextureRecipe = {
                  ...recipe,
                  surfaceType: preset.type,
                  baseRoughness: preset.baseRoughness,
                  wetness: preset.wetness,
                };
                onChangeRecipe(next);
                handleBakeRecipe(next);
              }}
              className={`px-2 py-1.5 rounded text-[11px] text-left transition-colors truncate ${
                recipe.surfaceType === preset.type
                  ? 'bg-[#222938] text-white border border-[#E89B3C]/60'
                  : 'bg-[#0B0D11] text-[#9BA3B0] border border-white/8 hover:text-white'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="space-y-2.5 pt-1">
          <label className="block text-xs text-[#9BA3B0]">
            <div className="flex justify-between">
              <span>Matte Roughness (Plaster/Wood 0.75–0.95)</span>
              <span className="font-mono-tabular text-white">{recipe.baseRoughness.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.4}
              max={0.96}
              step={0.01}
              value={recipe.baseRoughness}
              onChange={(e) =>
                onChangeRecipe({ ...recipe, baseRoughness: Number(e.target.value) })
              }
              className="mt-1 w-full"
            />
          </label>

          <label className="block text-xs text-[#9BA3B0]">
            <div className="flex justify-between">
              <span>Wet Stray Puddle Intensity</span>
              <span className="font-mono-tabular text-white">{recipe.wetness.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={recipe.wetness}
              onChange={(e) => onChangeRecipe({ ...recipe, wetness: Number(e.target.value) })}
              className="mt-1 w-full"
            />
          </label>

          <label className="block text-xs text-[#9BA3B0]">
            <div className="flex justify-between">
              <span>Graphic-Novel Ink Brushwork</span>
              <span className="font-mono-tabular text-white">{recipe.inkDensity.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.02}
              value={recipe.inkDensity}
              onChange={(e) => onChangeRecipe({ ...recipe, inkDensity: Number(e.target.value) })}
              className="mt-1 w-full"
            />
          </label>

          <label className="block text-xs text-[#9BA3B0]">
            <div className="flex justify-between">
              <span>Decay & Cracks</span>
              <span className="font-mono-tabular text-white">{recipe.crackDensity.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={recipe.crackDensity}
              onChange={(e) =>
                onChangeRecipe({ ...recipe, crackDensity: Number(e.target.value) })
              }
              className="mt-1 w-full"
            />
          </label>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => handleBakeRecipe({ ...recipe, seed: recipe.seed + 1 })}
          className="w-full flex items-center justify-center gap-1.5 rounded-md border border-white/12 bg-[#191E28] px-3 py-2 text-xs font-medium text-white hover:bg-[#232B3A]"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Re-Bake 512px Toroidal PBR Set
        </button>
      </div>
    </div>
  );
}
