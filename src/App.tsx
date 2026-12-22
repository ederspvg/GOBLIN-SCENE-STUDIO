import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Move,
  RotateCw,
  Maximize2,
  Magnet,
  ArrowDownToLine,
  User,
  Eye,
  EyeOff,
  Box,
  Sun,
  Terminal,
  Compass,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import {
  CANONICAL_LOCATIONS,
  createBlueprintFromLocation,
  getCanonicalLocation,
} from '../shared/locations';
import {
  DEFAULT_NOIR_SHADER,
  LIGHTING_PRESET_LIST,
  TAPERA_LIGHTING_PRESETS,
} from '../shared/shaderPresets';
import type {
  ExportJobStatus,
  GeneratedTextureSet,
  LightingPresetId,
  NoirShaderParams,
  PlacedAsset,
  SceneBlueprint,
  TextureRecipe,
  Vec3,
} from '../shared/types';
import {
  downloadExportZip,
  fetchHealth,
  requestNoirTextures,
  requestPackageExport,
  type StudioHealthInfo,
} from './lib/studioApi';
import {
  SceneViewport3D,
  type SceneViewportHandle,
  type TransformMode,
} from './components/SceneViewport3D';
import { DirectorPanel } from './components/DirectorPanel';
import { AssetsPanel } from './components/AssetsPanel';
import { TextureStudioPanel } from './components/TextureStudioPanel';
import { ShaderPanel } from './components/ShaderPanel';
import { ExportPanel } from './components/ExportPanel';
import { AgentIntegrationModal } from './components/AgentIntegrationModal';

type WorkspaceTab = 'director' | 'assets' | 'textures' | 'shader' | 'export';

const INITIAL_LOCATION = CANONICAL_LOCATIONS[0]; // LOC_SW_RODOVIARIA

function createInitialTextureRecipe(bp: SceneBlueprint): TextureRecipe {
  return {
    id: `init_${bp.sceneId}`,
    name: `${bp.title} Noir Surface`,
    prompt: bp.loreSummary,
    surfaceType: bp.zone === 'Z01' ? 'wet_asphalt' : bp.zone === 'Z02' ? 'plaster' : 'concrete',
    baseColor: bp.palette.primary,
    secondaryColor: bp.palette.secondary,
    inkColor: '#0c0f16',
    accentColor: bp.palette.accent,
    baseRoughness: bp.zone === 'Z01' ? 0.8 : 0.88,
    wetness: bp.zone === 'Z01' ? 0.62 : 0.25,
    inkDensity: 0.56,
    crackDensity: 0.44,
    tileScale: 4,
    seed: 107,
  };
}

export default function App() {
  const viewportRef = useRef<SceneViewportHandle | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('director');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [agentModalOpen, setAgentModalOpen] = useState(false);

  const [blueprint, setBlueprint] = useState<SceneBlueprint>(() =>
    createBlueprintFromLocation(INITIAL_LOCATION),
  );
  const [lightingPresetId, setLightingPresetId] = useState<LightingPresetId>(
    INITIAL_LOCATION.defaultLighting,
  );
  const [shader, setShader] = useState<NoirShaderParams>(() => ({
    ...DEFAULT_NOIR_SHADER,
    ...TAPERA_LIGHTING_PRESETS[INITIAL_LOCATION.defaultLighting].shaderOverrides,
  }));

  const [useNoirShader, setUseNoirShader] = useState(true);
  const [showMannequin, setShowMannequin] = useState(true);
  const [showCollisions, setShowCollisions] = useState(false);

  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [transformMode, setTransformMode] = useState<TransformMode>('translate');
  const [gridSnap, setGridSnap] = useState(true);
  const [activeFloorFilter, setActiveFloorFilter] = useState<number | 'all'>('all');

  const [slotAImage, setSlotAImage] = useState<string | null>(null);
  const [slotBImage, setSlotBImage] = useState<string | null>(null);
  const [blueprintSvg, setBlueprintSvg] = useState<string | null>(null);

  const [textureRecipe, setTextureRecipe] = useState<TextureRecipe>(() =>
    createInitialTextureRecipe(createBlueprintFromLocation(INITIAL_LOCATION)),
  );
  const [textureSet, setTextureSet] = useState<GeneratedTextureSet | null>(null);
  const [applyTextureToScene, setApplyTextureToScene] = useState(true);

  const [health, setHealth] = useState<StudioHealthInfo | null>(null);
  const [lastJob, setLastJob] = useState<ExportJobStatus | null>(null);
  const [quickExporting, setQuickExporting] = useState(false);

  // Fetch public health & bake starter 512x512 Noir PBR texture set on mount
  useEffect(() => {
    fetchHealth().then(setHealth).catch(() => {});
    requestNoirTextures({ recipeOverride: textureRecipe })
      .then(setTextureSet)
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard shortcuts: G/R/S for transform gizmo, H for Cinema/Zen Mode, Esc to deselect
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'g') setTransformMode('translate');
      else if (key === 'r') setTransformMode('rotate');
      else if (key === 's') setTransformMode('scale');
      else if (key === 'h') setDrawerOpen((v) => !v);
      else if (e.key === 'Escape') setSelectedAssetId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSelectLocation = useCallback((mapaId: string) => {
    const loc = getCanonicalLocation(mapaId);
    if (!loc) return;
    const nextBp = createBlueprintFromLocation(loc);
    setBlueprint(nextBp);
    setSelectedAssetId(null);
    setActiveFloorFilter('all');
    setBlueprintSvg(null);
    setLightingPresetId(loc.defaultLighting);
    setShader({
      ...DEFAULT_NOIR_SHADER,
      ...TAPERA_LIGHTING_PRESETS[loc.defaultLighting].shaderOverrides,
    });
    const nextRecipe = createInitialTextureRecipe(nextBp);
    setTextureRecipe(nextRecipe);
    requestNoirTextures({ recipeOverride: nextRecipe })
      .then(setTextureSet)
      .catch(() => {});
  }, []);

  const handleSelectLighting = useCallback((id: LightingPresetId) => {
    setLightingPresetId(id);
    const preset = TAPERA_LIGHTING_PRESETS[id];
    setShader((prev) => ({
      ...prev,
      ...preset.shaderOverrides,
    }));
  }, []);

  const handleUpdateAssetTransform = useCallback(
    (assetId: string, position: Vec3, rotation: Vec3, scale: Vec3) => {
      setBlueprint((prev) => ({
        ...prev,
        assets: prev.assets.map((a) =>
          a.id === assetId ? { ...a, position, rotation, scale } : a,
        ),
      }));
    },
    [],
  );

  const handleAddAsset = useCallback((asset: PlacedAsset) => {
    setBlueprint((prev) => ({ ...prev, assets: [...prev.assets, asset] }));
  }, []);

  const handleRemoveAsset = useCallback((assetId: string) => {
    setBlueprint((prev) => ({
      ...prev,
      assets: prev.assets.filter((a) => a.id !== assetId),
    }));
    setSelectedAssetId((curr) => (curr === assetId ? null : curr));
  }, []);

  const handleSnapAssetGround = useCallback((assetId: string) => {
    setBlueprint((prev) => ({
      ...prev,
      assets: prev.assets.map((a) => {
        if (a.id !== assetId) return a;
        const floorLvl = a.floorLevel ?? 0;
        const targetY = prev.floors?.find((f) => f.level === floorLvl)?.elevationY ?? 0;
        return { ...a, position: { ...a.position, y: targetY } };
      }),
    }));
  }, []);

  const handleTopBarExport = async () => {
    setQuickExporting(true);
    try {
      const status = await requestPackageExport({
        blueprint,
        shader,
        lightingPreset: lightingPresetId,
        textureRecipe,
        texturesBase64: textureSet
          ? {
              albedo: textureSet.albedoDataUrl,
              normal: textureSet.normalDataUrl,
              roughness: textureSet.roughnessDataUrl,
            }
          : undefined,
      });
      setLastJob(status);
      setActiveTab('export');
      setDrawerOpen(true);
      await downloadExportZip(status.jobId, status.sceneId);
    } catch {
      setActiveTab('export');
      setDrawerOpen(true);
    } finally {
      setQuickExporting(false);
    }
  };

  const activePreset = TAPERA_LIGHTING_PRESETS[lightingPresetId];
  const selectedAsset = blueprint.assets.find((a) => a.id === selectedAssetId) ?? null;
  const sortedFloors =
    blueprint.floors && blueprint.floors.length > 0
      ? [...blueprint.floors].sort((a, b) => a.level - b.level)
      : [{ level: 0, name: 'Térreo', elevationY: 0, ceilingHeight: blueprint.envelope.height }];
  const activeEditFloorLevel = activeFloorFilter === 'all' ? 0 : activeFloorFilter;
  const activeEditFloorElevationY =
    sortedFloors.find((f) => f.level === activeEditFloorLevel)?.elevationY ?? 0;

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#0B0D11] text-[#E6E8EC]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="h-13 shrink-0 flex items-center justify-between gap-8 px-6 border-b border-white/10 bg-[#0E1117]">
        {/* Zone 1: Single text element wordmark */}
        <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0">
          Goblin Scene Studio
        </span>

        {/* Zone 2: 5 clean single-line navigation links */}
        <nav className="flex items-center gap-6 text-sm font-medium">
          {(
            [
              ['director', 'Director'],
              ['assets', 'Assets'],
              ['textures', 'Textures'],
              ['shader', 'Shader'],
              ['export', 'Export'],
            ] as [WorkspaceTab, string][]
          ).map(([id, label]) => {
            const active = activeTab === id && drawerOpen;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (activeTab === id && drawerOpen) {
                    setDrawerOpen(false);
                  } else {
                    setActiveTab(id);
                    setDrawerOpen(true);
                  }
                }}
                className={`py-3.5 text-xs tracking-wide transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  active
                    ? 'border-[#E89B3C] text-white'
                    : 'border-transparent text-[#9BA3B0] hover:text-white'
                }`}
              >
                {label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="shrink-0">
          <button
            type="button"
            disabled={quickExporting}
            onClick={handleTopBarExport}
            className="rounded-md bg-[#E89B3C] px-4 py-2 text-xs font-semibold text-[#0B0D11] hover:bg-[#f2a94c] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {quickExporting ? 'Building .zip...' : 'Export Package'}
          </button>
        </div>
      </header>

      {/* Main Studio Stage */}
      <div className="relative flex-1 flex overflow-hidden">
        {/* Collapsible Contextual Left Drawer (zero overlap on viewport center; hides completely in Zen Mode) */}
        {drawerOpen && (
          <aside className="w-[360px] shrink-0 h-full overflow-y-auto border-r border-white/10 bg-[#12161F] p-5 z-20">
            {activeTab === 'director' && (
              <DirectorPanel
                blueprint={blueprint}
                slotAImage={slotAImage}
                slotBImage={slotBImage}
                blueprintSvg={blueprintSvg}
                onSelectLocation={handleSelectLocation}
                onUpdateBlueprint={setBlueprint}
                onSlotAChange={setSlotAImage}
                onSlotBChange={setSlotBImage}
                onBlueprintSvgChange={setBlueprintSvg}
              />
            )}
            {activeTab === 'assets' && (
              <AssetsPanel
                blueprint={blueprint}
                selectedAssetId={selectedAssetId}
                activeFloorLevel={activeEditFloorLevel}
                activeFloorElevationY={activeEditFloorElevationY}
                onSelectAsset={setSelectedAssetId}
                onAddAsset={handleAddAsset}
                onRemoveAsset={handleRemoveAsset}
                onSnapAssetGround={handleSnapAssetGround}
              />
            )}
            {activeTab === 'textures' && (
              <TextureStudioPanel
                zone={blueprint.zone}
                slotBImage={slotBImage}
                textureSet={textureSet}
                recipe={textureRecipe}
                applyTextureToScene={applyTextureToScene}
                onChangeRecipe={setTextureRecipe}
                onTextureGenerated={setTextureSet}
                onToggleApplyToScene={setApplyTextureToScene}
              />
            )}
            {activeTab === 'shader' && (
              <ShaderPanel
                shader={shader}
                lightingPresetId={lightingPresetId}
                useNoirShader={useNoirShader}
                onChangeShader={setShader}
                onSelectLighting={handleSelectLighting}
                onToggleNoirShader={setUseNoirShader}
              />
            )}
            {activeTab === 'export' && (
              <ExportPanel
                blueprint={blueprint}
                shader={shader}
                lightingPreset={lightingPresetId}
                textureRecipe={textureRecipe}
                textureSet={textureSet}
                health={health}
                lastJob={lastJob}
                onJobCompleted={setLastJob}
                onExportBrowserGlb={() =>
                  viewportRef.current?.exportBrowserGlb(blueprint.sceneId) ?? Promise.resolve()
                }
                onOpenAgentModal={() => setAgentModalOpen(true)}
              />
            )}
          </aside>
        )}

        {/* Full-bleed Unobstructed 3D Viewport */}
        <main className="relative flex-1 h-full overflow-hidden">
          <SceneViewport3D
            ref={viewportRef}
            blueprint={blueprint}
            shader={shader}
            preset={activePreset}
            useNoirShader={useNoirShader}
            showMannequin={showMannequin}
            showCollisions={showCollisions}
            textureSet={textureSet}
            applyTextureToScene={applyTextureToScene}
            selectedAssetId={selectedAssetId}
            transformMode={transformMode}
            gridSnap={gridSnap}
            activeFloorFilter={activeFloorFilter}
            onSelectAsset={setSelectedAssetId}
            onUpdateAssetTransform={handleUpdateAssetTransform}
          />

          {/* Quiet Top-Left Scene Identity Overlay (unboxed typography, zero pills, zero backdrop-blur) */}
          <div className="pointer-events-none absolute top-4 left-4 z-10 max-w-md rounded-md bg-[#0E1117]/90 border border-white/10 px-3.5 py-2">
            <div className="text-xs font-semibold text-white truncate">
              {blueprint.title}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-mono-tabular text-[#9BA3B0]">
              <span>{blueprint.mapaId}</span>
              <span aria-hidden="true">·</span>
              <span>
                {blueprint.envelope.width}×{blueprint.envelope.depth}×{blueprint.envelope.height}m
              </span>
              {sortedFloors.length > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#E89B3C]">{sortedFloors.length} floors</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{blueprint.framing}</span>
            </div>
            {selectedAsset && (
              <div className="mt-1 pt-1 border-t border-white/10 text-[11px] font-mono-tabular text-[#E89B3C]">
                Selected: {selectedAsset.name} ({selectedAsset.position.x.toFixed(1)}, {selectedAsset.position.y.toFixed(1)}, {selectedAsset.position.z.toFixed(1)})
              </div>
            )}
          </div>

          {/* Unified Compact Bottom Viewport Dock (solid translucent backing, no backdrop-blur) */}
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#11151E]/95 px-2.5 py-1.5 shadow-xl max-w-[96%]">
            <button
              type="button"
              onClick={() => setDrawerOpen((v) => !v)}
              title="Toggle Studio Panel (H)"
              className="flex items-center gap-1.5 rounded px-2 py-1.5 text-xs text-[#C5CBD6] hover:bg-white/10 hover:text-white whitespace-nowrap"
            >
              {drawerOpen ? <PanelLeftClose className="w-3.5 h-3.5" /> : <PanelLeftOpen className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{drawerOpen ? 'Zen View' : 'Show Panel'}</span>
            </button>

            <div className="h-4 w-px bg-white/10 mx-0.5" />

            {/* Transform Gizmo Modes */}
            {(
              [
                ['translate', Move, 'Move (G)'],
                ['rotate', RotateCw, 'Rotate (R)'],
                ['scale', Maximize2, 'Scale (S)'],
              ] as const
            ).map(([mode, Icon, title]) => (
              <button
                key={mode}
                type="button"
                title={title}
                onClick={() => setTransformMode(mode)}
                className={`p-1.5 rounded transition-colors ${
                  transformMode === mode
                    ? 'bg-[#E89B3C] text-[#0B0D11]'
                    : 'text-[#9BA3B0] hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}

            <button
              type="button"
              title="Toggle 0.5m Grid & 15° Rotation Snap"
              onClick={() => setGridSnap((v) => !v)}
              className={`p-1.5 rounded transition-colors ${
                gridSnap
                  ? 'bg-[#222B3B] text-[#E89B3C]'
                  : 'text-[#9BA3B0] hover:bg-white/10 hover:text-white'
              }`}
            >
              <Magnet className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              title="Snap Selected Asset to Ground (Y=0)"
              disabled={!selectedAssetId}
              onClick={() => viewportRef.current?.snapSelectedToGround()}
              className="p-1.5 rounded text-[#9BA3B0] hover:bg-white/10 hover:text-white disabled:opacity-30"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
            </button>

            <div className="h-4 w-px bg-white/10 mx-0.5" />

            {/* Quick Viewport Toggles */}
            <button
              type="button"
              title="Toggle 1.75m Human Scale Mannequin"
              onClick={() => setShowMannequin((v) => !v)}
              className={`flex items-center gap-1 rounded px-2 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                showMannequin
                  ? 'bg-[#222B3B] text-white'
                  : 'text-[#9BA3B0] hover:bg-white/10 hover:text-white'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              1.75m
            </button>

            <button
              type="button"
              title="Toggle Cutaway Ceiling"
              onClick={() =>
                setBlueprint((prev) => ({ ...prev, cutawayCeiling: !prev.cutawayCeiling }))
              }
              className={`flex items-center gap-1 rounded px-2 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                blueprint.cutawayCeiling
                  ? 'bg-[#222B3B] text-white'
                  : 'text-[#9BA3B0] hover:bg-white/10 hover:text-white'
              }`}
            >
              {blueprint.cutawayCeiling ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              Ceiling
            </button>

            <button
              type="button"
              title="Toggle Godot -col Collision Wireframes"
              onClick={() => setShowCollisions((v) => !v)}
              className={`flex items-center gap-1 rounded px-2 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                showCollisions
                  ? 'bg-[#222B3B] text-[#48F097]'
                  : 'text-[#9BA3B0] hover:bg-white/10 hover:text-white'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              -col
            </button>

            {/* Floor Slicer (visible whenever scene has 2+ levels) */}
            {sortedFloors.length > 1 && (
              <>
                <div className="h-4 w-px bg-white/10 mx-0.5" />
                <div className="flex items-center gap-0.5" title="Slice viewport up to selected floor">
                  <button
                    type="button"
                    onClick={() => setActiveFloorFilter('all')}
                    className={`rounded px-1.5 py-1 text-[11px] font-mono-tabular font-medium transition-colors whitespace-nowrap ${
                      activeFloorFilter === 'all'
                        ? 'bg-[#E89B3C] text-[#0B0D11]'
                        : 'text-[#9BA3B0] hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    All
                  </button>
                  {sortedFloors.map((fl) => (
                    <button
                      key={fl.level}
                      type="button"
                      title={`${fl.name} (Y=${fl.elevationY.toFixed(1)}m)`}
                      onClick={() => setActiveFloorFilter(fl.level)}
                      className={`rounded px-1.5 py-1 text-[11px] font-mono-tabular font-medium transition-colors whitespace-nowrap ${
                        activeFloorFilter === fl.level
                          ? 'bg-[#E89B3C] text-[#0B0D11]'
                          : 'text-[#9BA3B0] hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {fl.level < 0 ? `Z${fl.level}` : `L${fl.level}`}
                    </button>
                  ))}
                </div>
              </>
            )}

            <div className="h-4 w-px bg-white/10 mx-0.5" />

            {/* Quick Lighting Preset Selector */}
            <div className="flex items-center gap-1.5">
              <Sun className="w-3.5 h-3.5 text-[#E89B3C] shrink-0" />
              <select
                aria-label="Lighting preset"
                value={lightingPresetId}
                onChange={(e) => handleSelectLighting(e.target.value as LightingPresetId)}
                className="rounded bg-[#0B0D11] border border-white/10 px-2 py-1 text-[11px] text-white focus:border-[#E89B3C] focus:outline-none max-w-[165px]"
              >
                {LIGHTING_PRESET_LIST.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              title="Reset Camera Orbit"
              onClick={() => viewportRef.current?.resetCamera()}
              className="p-1.5 rounded text-[#9BA3B0] hover:bg-white/10 hover:text-white"
            >
              <Compass className="w-3.5 h-3.5" />
            </button>

            <div className="h-4 w-px bg-white/10 mx-0.5" />

            <button
              type="button"
              onClick={() => setAgentModalOpen(true)}
              className="flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[11px] font-medium text-[#E6E8EC] hover:bg-white/10 whitespace-nowrap"
            >
              <Terminal className="w-3.5 h-3.5 text-[#E89B3C]" />
              Agent & Plan B
            </button>
          </div>
        </main>
      </div>

      <AgentIntegrationModal open={agentModalOpen} onClose={() => setAgentModalOpen(false)} />
    </div>
  );
}
