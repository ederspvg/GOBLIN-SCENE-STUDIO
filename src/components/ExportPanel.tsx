import { useState } from 'react';
import { Download, FileArchive, FileCode2, FolderTree, Terminal } from 'lucide-react';
import type {
  ExportJobStatus,
  GeneratedTextureSet,
  LightingPresetId,
  NoirShaderParams,
  SceneBlueprint,
  TextureRecipe,
} from '../../shared/types';
import {
  downloadExportZip,
  requestPackageExport,
  type StudioHealthInfo,
} from '../lib/studioApi';

interface ExportPanelProps {
  blueprint: SceneBlueprint;
  shader: NoirShaderParams;
  lightingPreset: LightingPresetId;
  textureRecipe: TextureRecipe;
  textureSet: GeneratedTextureSet | null;
  health: StudioHealthInfo | null;
  lastJob: ExportJobStatus | null;
  onJobCompleted: (job: ExportJobStatus) => void;
  onExportBrowserGlb: () => Promise<void>;
  onOpenAgentModal: () => void;
}

export function ExportPanel({
  blueprint,
  shader,
  lightingPreset,
  textureRecipe,
  textureSet,
  health,
  lastJob,
  onJobCompleted,
  onExportBrowserGlb,
  onOpenAgentModal,
}: ExportPanelProps) {
  const [exporting, setExporting] = useState(false);
  const [exportingGlb, setExportingGlb] = useState(false);
  const [writeLocalTapera, setWriteLocalTapera] = useState(false);
  const [runLocalBlender, setRunLocalBlender] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showCenaPreview, setShowCenaPreview] = useState(false);

  const plannedPaths = [
    ...(blueprint.scope !== 'textures_only'
      ? [`assets/models/kits/${blueprint.kit}/${blueprint.sceneId}.glb`]
      : []),
    `assets/textures/cenarios/${blueprint.kit}/${blueprint.sceneId}_albedo.png`,
    `assets/textures/cenarios/${blueprint.kit}/${blueprint.sceneId}_normal.png`,
    `assets/textures/cenarios/${blueprint.kit}/${blueprint.sceneId}_roughness.png`,
    `assets/materials/cenarios/${blueprint.kit}/mat_${blueprint.sceneId}.tres`,
    ...(blueprint.scope !== 'textures_only'
      ? [
          `scenes/world/modules/${blueprint.kit}/${blueprint.sceneId}.tscn`,
          `tools/blender_jobs/build_${blueprint.sceneId}.py`,
        ]
      : []),
    `data/manifests/${blueprint.sceneId}_manifest.json`,
    `data/cenas/${blueprint.sceneId}/CENA.MD`,
    'LICENSES-APPEND.md',
  ];

  const handleBuildZip = async () => {
    setExporting(true);
    setErrorMsg(null);
    try {
      const status = await requestPackageExport({
        blueprint,
        shader,
        lightingPreset,
        textureRecipe,
        texturesBase64: textureSet
          ? {
              albedo: textureSet.albedoDataUrl,
              normal: textureSet.normalDataUrl,
              roughness: textureSet.roughnessDataUrl,
            }
          : undefined,
        writeLocalTapera,
        runLocalBlender,
      });
      onJobCompleted(status);
      await downloadExportZip(status.jobId, status.sceneId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Package build failed.');
    } finally {
      setExporting(false);
    }
  };

  const handleQuickGlb = async () => {
    setExportingGlb(true);
    setErrorMsg(null);
    try {
      await onExportBrowserGlb();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Browser GLB export failed.');
    } finally {
      setExportingGlb(false);
    }
  };

  const proxyCount = blueprint.assets.filter((a) => a.needsLocalBlender).length;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-base font-semibold text-white">
          Godot 4.8 Package Exporter
        </h2>
        <p className="mt-1 text-xs text-[#9BA3B0]">
          Assembles headless GLB with -col collisions, 512px textures, calibrated .tres/.tscn, Blender 5.3 job script, and CENA.MD.
        </p>
      </div>

      {/* Planned non-colliding file tree */}
      <div className="rounded-md border border-white/8 bg-[#0B0D11] p-3 space-y-2">
        <div className="flex items-center justify-between text-xs text-[#C5CBD6]">
          <span className="flex items-center gap-1.5 font-medium">
            <FolderTree className="w-3.5 h-3.5 text-[#E89B3C]" />
            UUH-TAPERA Root Output Tree
          </span>
          <span className="font-mono-tabular text-[11px] text-[#8D96A6]">
            {plannedPaths.length} files
          </span>
        </div>
        <ul className="space-y-1 font-mono-tabular text-[11px] text-[#9BA3B0]">
          {plannedPaths.map((p) => (
            <li key={p} className="truncate">
              {p}
            </li>
          ))}
        </ul>
      </div>

      {/* Plan B Local Options */}
      <div className="space-y-2 border-t border-white/8 pt-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[#C5CBD6]">Plan B Local Execution</span>
          <span className="text-[11px] font-mono-tabular text-[#8D96A6]">
            {proxyCount} local {proxyCount === 1 ? 'proxy' : 'proxies'}
          </span>
        </div>

        <label className="flex items-center justify-between text-xs text-[#9BA3B0] cursor-pointer">
          <span>
            Write directly to UUH_TAPERA_DIR
            {!health?.plan_b.uuh_tapera_dir_configured && (
              <span className="ml-1 text-[11px] text-[#667085]">(unset in .env)</span>
            )}
          </span>
          <input
            type="checkbox"
            disabled={!health?.plan_b.uuh_tapera_dir_configured}
            checked={writeLocalTapera}
            onChange={(e) => setWriteLocalTapera(e.target.checked)}
            className="h-4 w-4 accent-[#E89B3C] disabled:opacity-40"
          />
        </label>

        <label className="flex items-center justify-between text-xs text-[#9BA3B0] cursor-pointer">
          <span>
            Run Blender 5.3 headless rebuild
            {!health?.plan_b.blender_bin_configured && (
              <span className="ml-1 text-[11px] text-[#667085]">(unset in .env)</span>
            )}
          </span>
          <input
            type="checkbox"
            disabled={!health?.plan_b.blender_bin_configured || !writeLocalTapera}
            checked={runLocalBlender}
            onChange={(e) => setRunLocalBlender(e.target.checked)}
            className="h-4 w-4 accent-[#E89B3C] disabled:opacity-40"
          />
        </label>
      </div>

      {errorMsg && (
        <div className="rounded border border-red-500/30 bg-red-500/10 px-2.5 py-2 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {/* Primary & secondary export actions */}
      <div className="space-y-2">
        <button
          type="button"
          disabled={exporting || !blueprint.sceneId || !blueprint.kit}
          onClick={handleBuildZip}
          className="w-full flex items-center justify-center gap-2 rounded-md bg-[#E89B3C] px-4 py-2.5 text-xs font-semibold text-[#0B0D11] hover:bg-[#f2a94c] disabled:opacity-50 transition-colors"
        >
          <FileArchive className="w-4 h-4" />
          {exporting ? 'Assembling Godot 4.8 Package...' : 'Build & Download Godot 4.8 .zip'}
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={exportingGlb}
            onClick={handleQuickGlb}
            className="flex items-center justify-center gap-1.5 rounded-md border border-white/12 bg-[#191E28] px-3 py-2 text-xs font-medium text-[#E6E8EC] hover:bg-[#232B3A]"
          >
            <Download className="w-3.5 h-3.5" />
            {exportingGlb ? 'Exporting...' : 'Viewport .glb'}
          </button>

          <button
            type="button"
            onClick={onOpenAgentModal}
            className="flex items-center justify-center gap-1.5 rounded-md border border-white/12 bg-[#191E28] px-3 py-2 text-xs font-medium text-[#E6E8EC] hover:bg-[#232B3A]"
          >
            <Terminal className="w-3.5 h-3.5" />
            Agent & Plan B
          </button>
        </div>
      </div>

      {/* Last Completed Job Summary + CENA.MD Preview */}
      {lastJob && (
        <div className="rounded-md border border-white/10 bg-[#0B0D11] p-3 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-white">Last Export Ready</span>
            <span className="font-mono-tabular text-[11px] text-[#9BA3B0]">
              {(lastJob.zipSizeBytes / 1024).toFixed(1)} KB · {lastJob.fileCount} files
            </span>
          </div>
          <div className="text-[11px] font-mono-tabular text-[#8D96A6]">
            {lastJob.jobId} · {lastJob.sceneId}_uuh_tapera.zip
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => downloadExportZip(lastJob.jobId, lastJob.sceneId)}
              className="flex-1 rounded bg-[#1D2432] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#273145]"
            >
              Download .zip Again
            </button>
            <button
              type="button"
              onClick={() => setShowCenaPreview((v) => !v)}
              className="flex items-center gap-1 rounded border border-white/10 px-2.5 py-1.5 text-[11px] text-[#C5CBD6] hover:text-white"
            >
              <FileCode2 className="w-3 h-3" />
              {showCenaPreview ? 'Hide CENA.MD' : 'Inspect CENA.MD'}
            </button>
          </div>
          {showCenaPreview && lastJob.cenaMdPreview && (
            <pre className="max-h-60 overflow-auto rounded bg-[#07090D] p-2.5 font-mono-tabular text-[10px] leading-relaxed text-[#C5CBD6] border border-white/8 whitespace-pre-wrap">
              {lastJob.cenaMdPreview}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
