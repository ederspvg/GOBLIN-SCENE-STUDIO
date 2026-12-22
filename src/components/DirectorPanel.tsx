import { useState, type ChangeEvent } from 'react';
import { Sparkles, Upload, Layers, Compass, RotateCcw } from 'lucide-react';
import { CANONICAL_LOCATIONS } from '../../shared/locations';
import type {
  FloorLevelSpec,
  SceneBlueprint,
  SceneFraming,
  SceneScope,
  ZoneId,
} from '../../shared/types';
import { requestFloorplanAnalysis } from '../lib/studioApi';

interface DirectorPanelProps {
  blueprint: SceneBlueprint;
  slotAImage: string | null;
  slotBImage: string | null;
  blueprintSvg: string | null;
  onSelectLocation: (mapaId: string) => void;
  onUpdateBlueprint: (next: SceneBlueprint) => void;
  onSlotAChange: (dataUrl: string | null) => void;
  onSlotBChange: (dataUrl: string | null) => void;
  onBlueprintSvgChange: (svg: string | null) => void;
}

const ZONE_ORDER: { id: ZoneId; label: string }[] = [
  { id: 'Z01', label: 'Z01 · Osasco Neon' },
  { id: 'Z02', label: 'Z02 · Colonial Ruin' },
  { id: 'Z03', label: 'Z03 · Paranapiacaba Rail' },
  { id: 'Z04', label: 'Z04 · Catacumbas' },
  { id: 'Z05', label: 'Z05 · Usina Atlântica' },
  { id: 'CUSTOM', label: 'Custom Free Mode' },
];

export function DirectorPanel({
  blueprint,
  slotAImage,
  slotBImage,
  blueprintSvg,
  onSelectLocation,
  onUpdateBlueprint,
  onSlotAChange,
  onSlotBChange,
  onBlueprintSvgChange,
}: DirectorPanelProps) {
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleFileUpload = (
    e: ChangeEvent<HTMLInputElement>,
    target: 'slotA' | 'slotB',
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        if (target === 'slotA') onSlotAChange(reader.result);
        else onSlotBChange(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const currentFloors: FloorLevelSpec[] =
    blueprint.floors && blueprint.floors.length > 0
      ? blueprint.floors
      : [{ level: 0, name: 'Térreo', elevationY: 0, ceilingHeight: blueprint.envelope.height }];

  const aboveGroundCount = Math.max(
    1,
    Math.min(3, currentFloors.filter((f) => f.level >= 0).length),
  );
  const hasBasement = currentFloors.some((f) => f.level < 0);

  const rebuildFloorStack = (count: number, includeBasement: boolean, floorH: number): FloorLevelSpec[] => {
    const stack: FloorLevelSpec[] = [];
    if (includeBasement) {
      stack.push({
        level: -1,
        name: 'Subsolo (Z=-1)',
        elevationY: Number((-Math.max(3.0, floorH)).toFixed(2)),
        ceilingHeight: Number(Math.max(2.8, floorH - 0.2).toFixed(2)),
      });
    }
    const labels = ['Térreo', '2º Andar / Mezanino', '3º Andar / Cobertura'];
    for (let i = 0; i < count; i += 1) {
      stack.push({
        level: i,
        name: labels[i] ?? `Piso L${i}`,
        elevationY: Number((i * floorH).toFixed(2)),
        ceilingHeight: floorH,
      });
    }
    return stack;
  };

  const handleFloorStackChange = (nextCount: number, nextBasement: boolean) => {
    const floorH = blueprint.envelope.height;
    const nextFloors = rebuildFloorStack(nextCount, nextBasement, floorH);
    const validLevels = new Set(nextFloors.map((f) => f.level));
    const elevationByLevel = new Map(nextFloors.map((f) => [f.level, f.elevationY]));

    onUpdateBlueprint({
      ...blueprint,
      floors: nextFloors,
      walls: blueprint.walls.filter((w) => validLevels.has(w.floorLevel ?? 0)),
      zones: blueprint.zones.filter((z) => validLevels.has(z.floorLevel ?? 0)),
      assets: blueprint.assets
        .filter((a) => validLevels.has(a.floorLevel ?? 0))
        .map((a) => ({
          ...a,
          position: {
            ...a.position,
            y: elevationByLevel.get(a.floorLevel ?? 0) ?? a.position.y,
          },
        })),
    });
  };

  const handleEnvelopeChange = (axis: 'width' | 'depth' | 'height', value: number) => {
    const clamped =
      axis === 'height'
        ? Math.max(2.6, Math.min(12, value))
        : Math.max(4, Math.min(40, value));
    const prev = blueprint.envelope[axis] || 1;
    const ratio = clamped / prev;

    const nextFloors =
      axis === 'height'
        ? rebuildFloorStack(aboveGroundCount, hasBasement, clamped)
        : currentFloors;
    const elevMap = new Map(nextFloors.map((f) => [f.level, f.elevationY]));

    const nextWalls = blueprint.walls.map((w) => ({
      ...w,
      x1: axis === 'width' ? Number((w.x1 * ratio).toFixed(2)) : w.x1,
      x2: axis === 'width' ? Number((w.x2 * ratio).toFixed(2)) : w.x2,
      z1: axis === 'depth' ? Number((w.z1 * ratio).toFixed(2)) : w.z1,
      z2: axis === 'depth' ? Number((w.z2 * ratio).toFixed(2)) : w.z2,
      height: axis === 'height' ? Number(Math.max(2.4, w.height * ratio).toFixed(2)) : w.height,
    }));

    const nextZones = blueprint.zones.map((z) => ({
      ...z,
      x: axis === 'width' ? Number((z.x * ratio).toFixed(2)) : z.x,
      width: axis === 'width' ? Number((z.width * ratio).toFixed(2)) : z.width,
      z: axis === 'depth' ? Number((z.z * ratio).toFixed(2)) : z.z,
      depth: axis === 'depth' ? Number((z.depth * ratio).toFixed(2)) : z.depth,
    }));

    const nextAssets = blueprint.assets.map((a) => ({
      ...a,
      position: {
        x: axis === 'width' ? Number((a.position.x * ratio).toFixed(2)) : a.position.x,
        y:
          axis === 'height'
            ? elevMap.get(a.floorLevel ?? 0) ?? a.position.y
            : a.position.y,
        z: axis === 'depth' ? Number((a.position.z * ratio).toFixed(2)) : a.position.z,
      },
    }));

    onUpdateBlueprint({
      ...blueprint,
      envelope: { ...blueprint.envelope, [axis]: clamped },
      floors: nextFloors,
      walls: nextWalls,
      zones: nextZones,
      assets: nextAssets,
    });
  };

  const handleAiFloorplan = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const result = await requestFloorplanAnalysis({
        mapaId: blueprint.mapaId,
        scope: blueprint.scope,
        framing: blueprint.framing,
        anchorWidthMeters: blueprint.envelope.width,
        anchorDepthMeters: blueprint.envelope.depth,
        ceilingHeightMeters: blueprint.envelope.height,
        floorCount: aboveGroundCount,
        includeBasement: hasBasement,
        notes,
        slotAFloorplanDataUrl: slotAImage ?? undefined,
        slotBMoodDataUrl: slotBImage ?? undefined,
      });

      onBlueprintSvgChange(result.blueprintSvg);
      onUpdateBlueprint({
        ...blueprint,
        loreSummary: result.loreSummary || blueprint.loreSummary,
        palette: result.palette || blueprint.palette,
        floors: result.floors && result.floors.length > 0 ? result.floors : currentFloors,
        walls: result.walls.length > 0 ? result.walls : blueprint.walls,
        zones: result.zones.length > 0 ? result.zones : blueprint.zones,
        assets: result.assets.length > 0 ? result.assets : blueprint.assets,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Floorplan generation failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-base font-semibold text-white">
          Canonical Location Director
        </h2>
        <p className="mt-1 text-xs text-[#9BA3B0] leading-relaxed">
          Select an official UUH-TAPERA location or switch to Custom Free mode to define your modular envelope.
        </p>
      </div>

      {/* Location selector */}
      <div className="space-y-3">
        <label className="block text-xs font-medium text-[#C5CBD6]">
          Canonical Location (mapa_id)
          <select
            value={blueprint.mapaId}
            onChange={(e) => onSelectLocation(e.target.value)}
            className="mt-1.5 w-full rounded-md border border-white/10 bg-[#0B0D11] px-3 py-2 text-xs text-white focus:border-[#E89B3C] focus:outline-none"
          >
            {ZONE_ORDER.map((zone) => (
              <optgroup key={zone.id} label={zone.label}>
                {CANONICAL_LOCATIONS.filter((loc) => loc.zone === zone.id).map((loc) => (
                  <option key={loc.mapaId} value={loc.mapaId}>
                    {loc.mapaId} — {loc.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block text-xs text-[#9BA3B0]">
            scene_id (^[a-z0-9_]+$)
            <input
              type="text"
              value={blueprint.sceneId}
              onChange={(e) =>
                onUpdateBlueprint({
                  ...blueprint,
                  sceneId: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''),
                })
              }
              className="mt-1 w-full rounded-md border border-white/10 bg-[#0B0D11] px-2.5 py-1.5 font-mono-tabular text-xs text-white focus:border-[#E89B3C] focus:outline-none"
            />
          </label>
          <label className="block text-xs text-[#9BA3B0]">
            Kit Folder
            <input
              type="text"
              value={blueprint.kit}
              onChange={(e) =>
                onUpdateBlueprint({
                  ...blueprint,
                  kit: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''),
                })
              }
              className="mt-1 w-full rounded-md border border-white/10 bg-[#0B0D11] px-2.5 py-1.5 font-mono-tabular text-xs text-white focus:border-[#E89B3C] focus:outline-none"
            />
          </label>
        </div>

        <p className="text-xs text-[#8D96A6] leading-relaxed border-t border-white/8 pt-3">
          {blueprint.loreSummary}
        </p>
        {blueprint.undergroundLinks.length > 0 && (
          <div className="text-xs text-[#C5CBD6]">
            <span className="text-[#E89B3C] font-medium">Underground Links: </span>
            {blueprint.undergroundLinks.join(' · ')}
          </div>
        )}
      </div>

      {/* Scope & Framing */}
      <div className="space-y-3 border-t border-white/8 pt-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[#C5CBD6]">Scope</span>
          <span className="text-[11px] font-mono-tabular text-[#8D96A6]">{blueprint.zone}</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              ['full_location', 'Full Location'],
              ['sub_area', 'Sub-Area'],
              ['kit_module', 'Kit Module'],
              ['textures_only', 'Textures Only'],
            ] as [SceneScope, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onUpdateBlueprint({ ...blueprint, scope: id })}
              className={`px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                blueprint.scope === id
                  ? 'bg-[#E89B3C] text-[#0B0D11]'
                  : 'bg-[#191E28] text-[#C5CBD6] hover:bg-[#222938]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {blueprint.scope === 'sub_area' && (
          <label className="block text-xs text-[#9BA3B0]">
            parent_mapa_id
            <input
              type="text"
              placeholder="e.g. LOC_SW_RODOVIARIA"
              value={blueprint.parentMapaId ?? ''}
              onChange={(e) =>
                onUpdateBlueprint({
                  ...blueprint,
                  parentMapaId: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') || undefined,
                })
              }
              className="mt-1 w-full rounded-md border border-white/10 bg-[#0B0D11] px-2.5 py-1.5 font-mono-tabular text-xs text-white focus:border-[#E89B3C] focus:outline-none"
            />
          </label>
        )}

        <div className="pt-1">
          <span className="block text-xs font-medium text-[#C5CBD6] mb-1.5">Framing</span>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                ['exterior', 'Exterior'],
                ['interior', 'Interior'],
                ['mixed', 'Mixed'],
              ] as [SceneFraming, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() =>
                  onUpdateBlueprint({
                    ...blueprint,
                    framing: id,
                    cutawayCeiling: id === 'interior' ? true : blueprint.cutawayCeiling,
                  })
                }
                className={`px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                  blueprint.framing === id
                    ? 'bg-white text-[#0B0D11]'
                    : 'bg-[#191E28] text-[#C5CBD6] hover:bg-[#222938]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Editable W x D x H Envelope */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          <label className="block text-[11px] text-[#9BA3B0]">
            Width (m)
            <input
              type="number"
              step="0.5"
              min={4}
              max={40}
              value={blueprint.envelope.width}
              onChange={(e) => handleEnvelopeChange('width', Number(e.target.value))}
              className="mt-1 w-full rounded border border-white/10 bg-[#0B0D11] px-2 py-1.5 font-mono-tabular text-xs text-white"
            />
          </label>
          <label className="block text-[11px] text-[#9BA3B0]">
            Depth (m)
            <input
              type="number"
              step="0.5"
              min={4}
              max={40}
              value={blueprint.envelope.depth}
              onChange={(e) => handleEnvelopeChange('depth', Number(e.target.value))}
              className="mt-1 w-full rounded border border-white/10 bg-[#0B0D11] px-2 py-1.5 font-mono-tabular text-xs text-white"
            />
          </label>
          <label className="block text-[11px] text-[#9BA3B0]">
            Height (m)
            <input
              type="number"
              step="0.2"
              min={2.6}
              max={12}
              value={blueprint.envelope.height}
              onChange={(e) => handleEnvelopeChange('height', Number(e.target.value))}
              className="mt-1 w-full rounded border border-white/10 bg-[#0B0D11] px-2 py-1.5 font-mono-tabular text-xs text-white"
            />
          </label>
        </div>

        {/* Multi-Level Floor Stack Controls */}
        <div className="space-y-2 pt-2 border-t border-white/8">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#C5CBD6]">Levels / Pavimentos</span>
            <span className="text-[11px] font-mono-tabular text-[#8D96A6]">
              {currentFloors.length} {currentFloors.length === 1 ? 'level' : 'levels'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {([1, 2, 3] as const).map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => handleFloorStackChange(cnt, hasBasement)}
                className={`px-2 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                  aboveGroundCount === cnt
                    ? 'bg-[#E89B3C] text-[#0B0D11]'
                    : 'bg-[#191E28] text-[#C5CBD6] hover:bg-[#222938]'
                }`}
              >
                {cnt === 1 ? '1 Floor' : `${cnt} Floors`}
              </button>
            ))}
          </div>

          <label className="flex items-center justify-between text-xs text-[#C5CBD6] cursor-pointer">
            <span>Include Basement (Z=-1)</span>
            <input
              type="checkbox"
              checked={hasBasement}
              onChange={(e) => handleFloorStackChange(aboveGroundCount, e.target.checked)}
              className="h-4 w-4 accent-[#E89B3C]"
            />
          </label>

          {currentFloors.length > 1 && (
            <div className="rounded border border-white/8 bg-[#0B0D11] px-2.5 py-1.5 space-y-0.5 text-[11px] font-mono-tabular text-[#9BA3B0]">
              {currentFloors.map((fl) => (
                <div key={fl.level} className="flex items-center justify-between">
                  <span className="text-[#C5CBD6]">
                    {fl.level < 0 ? `Z${fl.level}` : `L${fl.level}`} · {fl.name}
                  </span>
                  <span>Y={fl.elevationY.toFixed(1)}m</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <label className="flex items-center justify-between pt-1 text-xs text-[#C5CBD6] cursor-pointer">
          <span className="flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#9BA3B0]" />
            Cutaway Ceiling (Interior View)
          </span>
          <input
            type="checkbox"
            checked={blueprint.cutawayCeiling}
            onChange={(e) =>
              onUpdateBlueprint({ ...blueprint, cutawayCeiling: e.target.checked })
            }
            className="h-4 w-4 accent-[#E89B3C]"
          />
        </label>
      </div>

      {/* Dual Image Inputs + AI Floorplan Generator */}
      <div className="space-y-3 border-t border-white/8 pt-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[#C5CBD6]">
            Dual Image Reference & AI Floorplan
          </span>
          <Compass className="w-3.5 h-3.5 text-[#9BA3B0]" />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {/* Slot A */}
          <div className="rounded-md border border-white/10 bg-[#0B0D11] p-2.5 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-[#9BA3B0]">
              <span>Slot A · Floorplan</span>
              {slotAImage && (
                <button
                  type="button"
                  onClick={() => onSlotAChange(null)}
                  className="text-[#E89B3C] hover:underline"
                >
                  Clear
                </button>
              )}
            </div>
            {slotAImage ? (
              <img
                src={slotAImage}
                alt="Floorplan sketch"
                className="w-full h-20 object-cover rounded border border-white/10"
              />
            ) : (
              <label className="flex flex-col items-center justify-center h-20 rounded border border-dashed border-white/15 cursor-pointer hover:border-[#E89B3C]/60 transition-colors">
                <Upload className="w-4 h-4 text-[#8D96A6]" />
                <span className="mt-1 text-[11px] text-[#8D96A6]">Upload 2D Plan</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => handleFileUpload(e, 'slotA')}
                  className="hidden"
                />
              </label>
            )}
          </div>

          {/* Slot B */}
          <div className="rounded-md border border-white/10 bg-[#0B0D11] p-2.5 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-[#9BA3B0]">
              <span>Slot B · Visual Mood</span>
              {slotBImage && (
                <button
                  type="button"
                  onClick={() => onSlotBChange(null)}
                  className="text-[#E89B3C] hover:underline"
                >
                  Clear
                </button>
              )}
            </div>
            {slotBImage ? (
              <img
                src={slotBImage}
                alt="Visual mood reference"
                className="w-full h-20 object-cover rounded border border-white/10"
              />
            ) : (
              <label className="flex flex-col items-center justify-center h-20 rounded border border-dashed border-white/15 cursor-pointer hover:border-[#E89B3C]/60 transition-colors">
                <Upload className="w-4 h-4 text-[#8D96A6]" />
                <span className="mt-1 text-[11px] text-[#8D96A6]">Mood / Palette</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => handleFileUpload(e, 'slotB')}
                  className="hidden"
                />
              </label>
            )}
          </div>
        </div>

        <textarea
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Descreva o cenário (ex.: Bar de dois andares com mezanino, escada interna, balcão neon e estacionamento de motos na lateral)..."
          className="w-full rounded-md border border-white/10 bg-[#0B0D11] px-2.5 py-2 text-xs text-white placeholder:text-[#667085] focus:border-[#E89B3C] focus:outline-none"
        />

        {errorMsg && (
          <div className="rounded border border-red-500/30 bg-red-500/10 px-2.5 py-2 text-xs text-red-200">
            {errorMsg}
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={handleAiFloorplan}
            className="flex-1 flex items-center justify-center gap-2 rounded-md bg-[#E89B3C] px-3 py-2 text-xs font-semibold text-[#0B0D11] hover:bg-[#f2a94c] disabled:opacity-50 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {loading
              ? 'Generating Blueprint...'
              : slotAImage
                ? 'Extract 3D from Slot A'
                : 'Generate 2D Floorplan with AI'}
          </button>
          <button
            type="button"
            onClick={() => onSelectLocation(blueprint.mapaId)}
            title="Reset to canonical starter layout"
            className="rounded-md border border-white/12 bg-[#191E28] px-2.5 py-2 text-xs text-[#C5CBD6] hover:bg-[#222938]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        {blueprintSvg && (
          <div className="pt-2 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[#9BA3B0]">
              <span>Generated 2D Top-Down Blueprint</span>
              <span className="font-mono-tabular">
                {blueprint.walls.length} walls · {blueprint.assets.length} anchors
              </span>
            </div>
            <img
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(blueprintSvg)}`}
              alt="Generated 2D architectural floorplan"
              className="w-full rounded-md border border-white/10 bg-[#0c1524]"
            />
          </div>
        )}
      </div>
    </div>
  );
}
