import { useState } from 'react';
import {
  Download,
  Moon,
  Palette,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Sticker,
  Sun,
  Sunrise,
  Sunset,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { SHADER_PRESET_LIST } from '../../../shared/forjaShaders';
import type {
  DecalModelo,
  DecalTipo,
  LightingStudioState,
  LightTypeOption,
  MaterialModelo,
  ModeloJson,
  PadraoProcedural,
  ShaderPresetId,
} from '../../../shared/forjaTypes';
import { formatTimeOfDay, getTimeOfDayLabel } from '../../forja/atmosphereRig';

type RightTab = 'materiais' | 'decals' | 'shaders' | 'iluminacao';

interface RightStudioPanelProps {
  modelo: ModeloJson;
  texturePreviews: Record<string, string>;
  refiningMaterialId: string | null;
  onUpdateMaterial: (materialId: string, patch: Partial<MaterialModelo>) => void;
  onRefineMaterialAi: (material: MaterialModelo, note?: string) => void;
  onAddDecal: () => void;
  onUpdateDecal: (decalId: string, patch: Partial<DecalModelo>) => void;
  onDeleteDecal: (decalId: string) => void;
  shaderPreset: ShaderPresetId;
  onShaderChange: (preset: ShaderPresetId) => void;
  onDownloadActiveShader: () => void;
  onDownloadAllShadersZip: () => void;
  lighting: LightingStudioState;
  onLightingChange: (patch: Partial<LightingStudioState>) => void;
  onResetLighting: () => void;
}

const PADRAO_LABELS: Array<{ id: PadraoProcedural; label: string }> = [
  { id: 'metal_painted', label: 'Pintura Automotiva / Metal Limpo' },
  { id: 'metal_clean', label: 'Aço Escovado / Alumínio' },
  { id: 'metal_rusted', label: 'Metal Desgastado / Ferrugem' },
  { id: 'concrete', label: 'Concreto' },
  { id: 'asphalt', label: 'Asfalto' },
  { id: 'stone_medieval', label: 'Pedra Medieval' },
  { id: 'wood', label: 'Madeira' },
  { id: 'military_olive', label: 'Oliva Militar' },
  { id: 'plaster', label: 'Reboco / Plástico Fosco' },
  { id: 'rubber', label: 'Borracha' },
  { id: 'fabric', label: 'Tecido / Couro' },
  { id: 'glass', label: 'Vidro' },
];

const DECAL_TIPOS: Array<{ id: DecalTipo; label: string }> = [
  { id: 'logo', label: 'Logo' },
  { id: 'emblema', label: 'Emblema / Estrela' },
  { id: 'numeracao', label: 'Numeração / Stencil' },
  { id: 'placa', label: 'Placa' },
  { id: 'pichacao', label: 'Pichação / Grafite' },
  { id: 'pintura', label: 'Pintura / Brasão' },
];

const LIGHT_TYPES: Array<{ id: LightTypeOption; label: string }> = [
  { id: 'directional', label: 'Direcional' },
  { id: 'spot', label: 'Spot' },
  { id: 'point', label: 'Point' },
  { id: 'hemisphere', label: 'Hemisphere' },
];

function readFileAsDataUrl(file: File, onLoad: (url: string) => void): void {
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result === 'string') {
      onLoad(reader.result);
    }
  };
  reader.readAsDataURL(file);
}

export function RightStudioPanel({
  modelo,
  texturePreviews,
  refiningMaterialId,
  onUpdateMaterial,
  onRefineMaterialAi,
  onAddDecal,
  onUpdateDecal,
  onDeleteDecal,
  shaderPreset,
  onShaderChange,
  onDownloadActiveShader,
  onDownloadAllShadersZip,
  lighting,
  onLightingChange,
  onResetLighting,
}: RightStudioPanelProps) {
  const [activeTab, setActiveTab] = useState<RightTab>('materiais');
  const [selectedMatId, setSelectedMatId] = useState<string>('');
  const [matAiNote, setMatAiNote] = useState('');
  const [selectedDecalId, setSelectedDecalId] = useState<string>('');

  const activeMaterial =
    modelo.materiais.find((m) => m.id === selectedMatId) || modelo.materiais[0] || null;
  const activeDecal =
    modelo.decals.find((d) => d.id === selectedDecalId) || modelo.decals[0] || null;

  const tabs: Array<{ id: RightTab; label: string; icon: typeof Palette }> = [
    { id: 'materiais', label: 'Materiais', icon: Palette },
    { id: 'decals', label: 'Decals', icon: Sticker },
    { id: 'shaders', label: 'Shaders', icon: Wand2 },
    { id: 'iluminacao', label: 'Luz', icon: Sun },
  ];

  return (
    <aside className="w-[316px] shrink-0 h-full bg-[#10131a] border-l border-[#202634] flex flex-col overflow-hidden">
      {/* 4 Sub-tabs */}
      <nav className="grid grid-cols-4 border-b border-[#202634] bg-[#0d1016] shrink-0">
        {tabs.map((t) => {
          const Icon = t.icon;
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`py-2.5 px-1 flex flex-col items-center gap-1 text-[10px] font-medium border-b-2 transition-colors ${
                isActive
                  ? 'border-[#e89b3c] text-[#f4b961] bg-[#141924]'
                  : 'border-transparent text-[#8590a6] hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {/* ======================== TAB 1: MATERIAIS ======================== */}
        {activeTab === 'materiais' && (
          <div className="space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#909bb0]">
              Materiais PBR ({modelo.materiais.length})
            </div>

            {/* Swatch Selector List */}
            <div className="grid grid-cols-2 gap-1.5 max-h-[168px] overflow-y-auto pr-0.5">
              {modelo.materiais.map((mat) => {
                const isSelected = activeMaterial?.id === mat.id;
                const preview = texturePreviews[mat.id];
                return (
                  <button
                    key={mat.id}
                    type="button"
                    onClick={() => setSelectedMatId(mat.id)}
                    className={`flex items-center gap-2 p-1.5 rounded border text-left transition-colors ${
                      isSelected
                        ? 'bg-[#1a2130] border-[#e89b3c]'
                        : 'bg-[#0c0f16] border-[#1f2636] hover:border-[#323d54]'
                    }`}
                  >
                    <div
                      className="w-7 h-7 rounded shrink-0 border border-white/10 overflow-hidden"
                      style={{ backgroundColor: mat.cor_base_hex }}
                    >
                      {preview && (
                        <img src={preview} alt={mat.nome} className="w-full h-full object-cover" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-[#e6e8ec] truncate">
                        {mat.nome}
                      </div>
                      <div className="text-[9px] text-[#7c879d] truncate">
                        {mat.padrao_procedural}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active Material Inspector */}
            {activeMaterial && (
              <div className="bg-[#0b0e14] border border-[#1f2636] rounded-md p-2.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[12px] font-semibold text-white">
                      {activeMaterial.nome}
                    </div>
                    <div className="text-[10px] text-[#7f8ba1] leading-snug mt-0.5">
                      {activeMaterial.descricao_textura}
                    </div>
                  </div>
                  <input
                    type="color"
                    title="Cor Base Albedo"
                    value={activeMaterial.cor_base_hex}
                    onChange={(e) =>
                      onUpdateMaterial(activeMaterial.id, { cor_base_hex: e.target.value })
                    }
                    className="w-7 h-7 rounded bg-transparent border border-[#2f394e] cursor-pointer shrink-0"
                  />
                </div>

                {/* Procedural Pattern */}
                <div className="space-y-1">
                  <label className="text-[10px] uppercase tracking-wider text-[#7f8ba1]">
                    Padrão Procedural 512×512
                  </label>
                  <select
                    value={activeMaterial.padrao_procedural}
                    onChange={(e) =>
                      onUpdateMaterial(activeMaterial.id, {
                        padrao_procedural: e.target.value as PadraoProcedural,
                      })
                    }
                    className="w-full bg-[#121621] border border-[#273044] rounded px-2 py-1.5 text-[11px] text-[#e6e8ec] focus:outline-none focus:border-[#e89b3c]"
                  >
                    {PADRAO_LABELS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* PBR Sliders */}
                <div className="space-y-2">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px]">
                      <span className="text-[#9aa5ba]">Roughness</span>
                      <span className="font-mono-tabular text-[#e6e8ec]">
                        {activeMaterial.roughness.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.05}
                      max={1}
                      step={0.02}
                      value={activeMaterial.roughness}
                      onChange={(e) =>
                        onUpdateMaterial(activeMaterial.id, { roughness: Number(e.target.value) })
                      }
                      className="w-full h-1.5"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px]">
                      <span className="text-[#9aa5ba]">Metalness</span>
                      <span className="font-mono-tabular text-[#e6e8ec]">
                        {activeMaterial.metalness.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={activeMaterial.metalness}
                      onChange={(e) =>
                        onUpdateMaterial(activeMaterial.id, { metalness: Number(e.target.value) })
                      }
                      className="w-full h-1.5"
                    />
                  </div>

                  {/* Emissive Intensity + Color */}
                  <div className="pt-2 border-t border-[#1d2332] space-y-1.5">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-[#9aa5ba]">Emissive Intensity (Faróis / Tochas)</span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          title="Cor Emissiva"
                          value={activeMaterial.emissive_hex || '#000000'}
                          onChange={(e) =>
                            onUpdateMaterial(activeMaterial.id, { emissive_hex: e.target.value })
                          }
                          className="w-4 h-4 rounded bg-transparent border border-[#2f394e] cursor-pointer"
                        />
                        <span className="font-mono-tabular text-[#e89b3c]">
                          {activeMaterial.emissive_strength.toFixed(1)}
                        </span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={8}
                      step={0.1}
                      value={activeMaterial.emissive_strength}
                      onChange={(e) =>
                        onUpdateMaterial(activeMaterial.id, {
                          emissive_strength: Number(e.target.value),
                          emissive_hex:
                            activeMaterial.emissive_hex === '#000000' && Number(e.target.value) > 0
                              ? '#ffaa44'
                              : activeMaterial.emissive_hex,
                        })
                      }
                      className="w-full h-1.5"
                    />
                  </div>
                </div>

                {/* Generate Texture with AI */}
                <div className="pt-2 border-t border-[#1d2332] space-y-1.5">
                  <input
                    type="text"
                    value={matAiNote}
                    onChange={(e) => setMatAiNote(e.target.value)}
                    placeholder="Diretriz IA (ex.: ferrugem úmida, musgo, desgaste)..."
                    className="w-full bg-[#111520] border border-[#252e42] rounded px-2 py-1 text-[11px] text-[#e6e8ec] placeholder:text-[#5b6578] focus:outline-none focus:border-[#e89b3c]"
                  />
                  <button
                    type="button"
                    disabled={refiningMaterialId === activeMaterial.id}
                    onClick={() => onRefineMaterialAi(activeMaterial, matAiNote)}
                    className="w-full py-1.5 px-2.5 rounded bg-[#1d2638] hover:bg-[#27334b] border border-[#34425e] text-[#f4b961] text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {refiningMaterialId === activeMaterial.id
                      ? 'Refinando PBR com IA...'
                      : 'Gerar Textura com IA'}
                  </button>
                </div>

                {/* Upload Custom PBR Maps (Albedo / Normal / Roughness) */}
                <div className="pt-2 border-t border-[#1d2332] space-y-1.5">
                  <div className="text-[10px] uppercase tracking-wider text-[#7f8ba1]">
                    Upload de Textura (PNG/JPG)
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { field: 'customAlbedoUrl', label: 'Albedo' },
                        { field: 'customNormalUrl', label: 'Normal' },
                        { field: 'customRoughnessUrl', label: 'Roughness' },
                      ] as const
                    ).map((slot) => {
                      const hasFile = Boolean(activeMaterial[slot.field]);
                      return (
                        <label
                          key={slot.field}
                          className={`cursor-pointer py-1.5 px-1 rounded border text-center text-[10px] font-medium flex items-center justify-center gap-1 transition-colors ${
                            hasFile
                              ? 'bg-[#e89b3c]/20 border-[#e89b3c] text-[#f6c06d]'
                              : 'bg-[#121621] border-[#262f42] text-[#aeb7c6] hover:text-white'
                          }`}
                        >
                          <Upload className="w-3 h-3" />
                          <span>{slot.label}</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              readFileAsDataUrl(file, (url) =>
                                onUpdateMaterial(activeMaterial.id, { [slot.field]: url }),
                              );
                              e.target.value = '';
                            }}
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ======================== TAB 2: DECALS ======================== */}
        {activeTab === 'decals' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#909bb0]">
                Decals & Adesivos ({modelo.decals.length})
              </span>
              <button
                type="button"
                onClick={onAddDecal}
                className="flex items-center gap-1 px-2 py-1 rounded bg-[#e89b3c] hover:bg-[#f2aa4e] text-[#0c0e13] text-[10px] font-semibold"
              >
                <Plus className="w-3 h-3" />
                Novo Decal
              </button>
            </div>

            {modelo.decals.length === 0 ? (
              <p className="text-[11px] text-[#748096]">
                Nenhum decal aplicado. Clique em &ldquo;Novo Decal&rdquo; para adicionar logos,
                estrelas, numerações, placas ou pichações.
              </p>
            ) : (
              <>
                <div className="space-y-1 max-h-[120px] overflow-y-auto">
                  {modelo.decals.map((d) => {
                    const active = activeDecal?.id === d.id;
                    return (
                      <div
                        key={d.id}
                        onClick={() => setSelectedDecalId(d.id)}
                        className={`flex items-center justify-between px-2 py-1.5 rounded border text-[11px] cursor-pointer ${
                          active
                            ? 'bg-[#1a2130] border-[#e89b3c] text-white'
                            : 'bg-[#0c0f16] border-[#1f2636] text-[#aeb7c6] hover:border-[#323d54]'
                        }`}
                      >
                        <div className="truncate">
                          <span className="font-medium">{d.texto_ou_descricao}</span>
                          <span className="text-[10px] text-[#748096] ml-1.5">· {d.tipo}</span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteDecal(d.id);
                          }}
                          className="p-0.5 text-[#7a869e] hover:text-[#ef5350]"
                          title="Remover decal"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {activeDecal && (
                  <div className="bg-[#0b0e14] border border-[#1f2636] rounded-md p-2.5 space-y-2.5">
                    <div className="space-y-1">
                      <label className="text-[10px] uppercase tracking-wider text-[#7f8ba1]">
                        Peça Alvo
                      </label>
                      <select
                        value={activeDecal.alvo_peca_id}
                        onChange={(e) =>
                          onUpdateDecal(activeDecal.id, { alvo_peca_id: e.target.value })
                        }
                        className="w-full bg-[#121621] border border-[#273044] rounded px-2 py-1 text-[11px] text-[#e6e8ec] font-mono-tabular"
                      >
                        {modelo.pecas.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.id}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-wider text-[#7f8ba1]">
                          Tipo
                        </label>
                        <select
                          value={activeDecal.tipo}
                          onChange={(e) =>
                            onUpdateDecal(activeDecal.id, { tipo: e.target.value as DecalTipo })
                          }
                          className="w-full bg-[#121621] border border-[#273044] rounded px-2 py-1 text-[11px] text-[#e6e8ec]"
                        >
                          {DECAL_TIPOS.map((dt) => (
                            <option key={dt.id} value={dt.id}>
                              {dt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-wider text-[#7f8ba1]">
                          Cor Texto
                        </label>
                        <input
                          type="color"
                          value={activeDecal.cor_texto_hex || '#f5f2e6'}
                          onChange={(e) =>
                            onUpdateDecal(activeDecal.id, { cor_texto_hex: e.target.value })
                          }
                          className="w-full h-[26px] rounded bg-[#121621] border border-[#273044] cursor-pointer"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] uppercase tracking-wider text-[#7f8ba1]">
                        Texto / Símbolo (ex.: ★, USA 2048192, KM-42)
                      </label>
                      <input
                        type="text"
                        value={activeDecal.texto_ou_descricao}
                        onChange={(e) =>
                          onUpdateDecal(activeDecal.id, { texto_ou_descricao: e.target.value })
                        }
                        className="w-full bg-[#121621] border border-[#273044] rounded px-2 py-1 text-[11px] text-[#e6e8ec]"
                      />
                    </div>

                    {/* Upload transparent PNG decal */}
                    <label className="cursor-pointer w-full py-1.5 px-2 rounded border border-dashed border-[#2d364a] hover:border-[#e89b3c] bg-[#121621] text-[10px] text-[#c0c8d8] flex items-center justify-center gap-1.5">
                      <Upload className="w-3 h-3 text-[#e89b3c]" />
                      {activeDecal.customImageUrl
                        ? 'Substituir PNG transparente'
                        : 'Upload PNG transparente (adesivo/logo)'}
                      <input
                        type="file"
                        accept="image/png,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          readFileAsDataUrl(file, (url) =>
                            onUpdateDecal(activeDecal.id, { customImageUrl: url }),
                          );
                          e.target.value = '';
                        }}
                      />
                    </label>

                    {/* Position X/Y/Z */}
                    <div className="space-y-1">
                      <span className="text-[10px] uppercase tracking-wider text-[#7f8ba1]">
                        Posição Local (m) — X / Y / Z
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {([0, 1, 2] as const).map((idx) => (
                          <input
                            key={idx}
                            type="number"
                            step={0.05}
                            value={activeDecal.posicao_local[idx]}
                            onChange={(e) => {
                              const next: [number, number, number] = [...activeDecal.posicao_local];
                              next[idx] = Number(e.target.value) || 0;
                              onUpdateDecal(activeDecal.id, { posicao_local: next });
                            }}
                            className="bg-[#121621] border border-[#273044] rounded px-1.5 py-1 text-[11px] font-mono-tabular text-[#e6e8ec]"
                          />
                        ))}
                      </div>
                    </div>

                    {/* Rotation X/Y/Z */}
                    <div className="space-y-1">
                      <span className="text-[10px] uppercase tracking-wider text-[#7f8ba1]">
                        Rotação (°) — X / Y / Z
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {([0, 1, 2] as const).map((idx) => (
                          <input
                            key={idx}
                            type="number"
                            step={5}
                            value={activeDecal.rotacao_deg[idx]}
                            onChange={(e) => {
                              const next: [number, number, number] = [...activeDecal.rotacao_deg];
                              next[idx] = Number(e.target.value) || 0;
                              onUpdateDecal(activeDecal.id, { rotacao_deg: next });
                            }}
                            className="bg-[#121621] border border-[#273044] rounded px-1.5 py-1 text-[11px] font-mono-tabular text-[#e6e8ec]"
                          />
                        ))}
                      </div>
                    </div>

                    {/* Scale W / H */}
                    <div className="space-y-1">
                      <span className="text-[10px] uppercase tracking-wider text-[#7f8ba1]">
                        Escala (m) — Largura / Altura
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {([0, 1] as const).map((idx) => (
                          <input
                            key={idx}
                            type="number"
                            step={0.05}
                            min={0.05}
                            value={activeDecal.escala[idx]}
                            onChange={(e) => {
                              const next: [number, number, number] = [...activeDecal.escala];
                              next[idx] = Math.max(0.05, Number(e.target.value) || 0.2);
                              onUpdateDecal(activeDecal.id, { escala: next });
                            }}
                            className="bg-[#121621] border border-[#273044] rounded px-1.5 py-1 text-[11px] font-mono-tabular text-[#e6e8ec]"
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ======================== TAB 3: SHADERS ======================== */}
        {activeTab === 'shaders' && (
          <div className="space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#909bb0]">
              Presets de Shader (Tempo Real + Godot 4.x)
            </div>

            <div className="space-y-1.5">
              {SHADER_PRESET_LIST.map((sp) => {
                const active = shaderPreset === sp.id;
                return (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => onShaderChange(sp.id)}
                    className={`w-full text-left p-2.5 rounded-md border transition-colors ${
                      active
                        ? 'bg-[#1a2232] border-[#e89b3c]'
                        : 'bg-[#0b0e14] border-[#1e2534] hover:border-[#323d54]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-[12px] font-semibold ${
                          active ? 'text-[#f6c06d]' : 'text-[#e6e8ec]'
                        }`}
                      >
                        {sp.nome}
                      </span>
                      {sp.outlineEnabled && (
                        <span className="text-[9px] font-mono-tabular text-[#9ca7bc]">
                          Outline
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-[#838fa4] mt-1 leading-relaxed">{sp.resumo}</p>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-[#1e2432] space-y-1.5">
              <button
                type="button"
                onClick={onDownloadActiveShader}
                className="w-full py-2 px-3 rounded bg-[#e89b3c] hover:bg-[#f2aa4e] text-[#0c0e13] font-semibold text-[11px] flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Baixar Shader Ativo (.gdshader)
              </button>
              <button
                type="button"
                onClick={onDownloadAllShadersZip}
                className="w-full py-1.5 px-3 rounded bg-[#161c28] hover:bg-[#1f283a] border border-[#293347] text-[#dce2ee] text-[11px] font-medium"
              >
                Baixar Todos os 6 Shaders (.ZIP)
              </button>
            </div>
          </div>
        )}

        {/* ======================== TAB 4: ILUMINAÇÃO & ATMOSFERA ======================== */}
        {activeTab === 'iluminacao' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#909bb0]">
                Atmosfera & Iluminação
              </span>
              <button
                type="button"
                onClick={onResetLighting}
                className="text-[10px] text-[#8590a6] hover:text-white flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            </div>

            {/* Atmosphere Mode Toggle (Natural Sky Sun/Moon vs Manual Dark Studio) */}
            <div className="bg-[#0b0e14] border border-[#1f2636] rounded-md p-2.5 space-y-2.5">
              <label className="flex items-center justify-between text-[11px] text-[#e6e8ec] font-medium cursor-pointer">
                <span className="flex items-center gap-1.5">
                  <Sun className="w-3.5 h-3.5 text-[#e89b3c]" />
                  Atmosfera Natural (Sol & Lua)
                </span>
                <input
                  type="checkbox"
                  checked={lighting.atmosphereEnabled}
                  onChange={(e) => onLightingChange({ atmosphereEnabled: e.target.checked })}
                  className="w-4 h-4 accent-[#e89b3c] cursor-pointer"
                />
              </label>

              {lighting.atmosphereEnabled && (
                <>
                  {/* Quick Time-of-Day Presets */}
                  <div className="grid grid-cols-4 gap-1">
                    {[
                      { label: 'Amanhecer', hour: 6.33, icon: Sunrise },
                      { label: 'Dia', hour: 12.5, icon: Sun },
                      { label: 'Pôr do Sol', hour: 17.75, icon: Sunset },
                      { label: 'Noite', hour: 22.5, icon: Moon },
                    ].map((preset) => {
                      const Icon = preset.icon;
                      const isNear = Math.abs(lighting.timeOfDay - preset.hour) < 0.75;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            onLightingChange({ timeOfDay: preset.hour, autoCycleTime: false })
                          }
                          className={`py-1.5 px-1 rounded border text-center flex flex-col items-center gap-0.5 transition-colors ${
                            isNear
                              ? 'bg-[#21293a] border-[#e89b3c] text-[#f4b961]'
                              : 'bg-[#111520] border-[#242d40] text-[#98a3b8] hover:text-white'
                          }`}
                        >
                          <Icon className="w-3 h-3" />
                          <span className="text-[9.5px] font-medium leading-tight">
                            {preset.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Time of Day Slider (00:00 - 24:00) */}
                  <div className="space-y-1 pt-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-[#9aa5ba]">
                        Horário ({getTimeOfDayLabel(lighting.timeOfDay)})
                      </span>
                      <span className="font-mono-tabular text-[#f4b961] font-semibold">
                        {formatTimeOfDay(lighting.timeOfDay)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={24}
                      step={0.05}
                      value={lighting.timeOfDay}
                      onChange={(e) =>
                        onLightingChange({
                          timeOfDay: Number(e.target.value),
                          autoCycleTime: false,
                        })
                      }
                      className="w-full h-1.5"
                    />
                    <div className="flex justify-between text-[9px] font-mono-tabular text-[#67738a]">
                      <span>00h</span>
                      <span>06h</span>
                      <span>12h</span>
                      <span>18h</span>
                      <span>24h</span>
                    </div>
                  </div>

                  {/* Compass Azimuth Rotation */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px]">
                      <span className="text-[#9aa5ba]">Direção Solar (Azimute)</span>
                      <span className="font-mono-tabular text-[#e6e8ec]">
                        {Math.round(lighting.sunAzimuthOffset)}°
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={360}
                      step={5}
                      value={lighting.sunAzimuthOffset}
                      onChange={(e) =>
                        onLightingChange({ sunAzimuthOffset: Number(e.target.value) })
                      }
                      className="w-full h-1.5"
                    />
                  </div>

                  {/* Live Day/Night Timelapse Toggle */}
                  <button
                    type="button"
                    onClick={() =>
                      onLightingChange({ autoCycleTime: !lighting.autoCycleTime })
                    }
                    className={`w-full py-1.5 px-2.5 rounded border text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors ${
                      lighting.autoCycleTime
                        ? 'bg-[#e89b3c] border-[#e89b3c] text-[#0c0e13]'
                        : 'bg-[#161c28] border-[#2a3448] text-[#dce2ee] hover:bg-[#1f283a]'
                    }`}
                  >
                    {lighting.autoCycleTime ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        Pausar Ciclo Dia / Noite
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        Animar Ciclo Dia / Noite
                      </>
                    )}
                  </button>
                </>
              )}
            </div>

            {/* Intensity & Shadows (apply to BOTH Natural Atmosphere and Studio mode) */}
            <div className="bg-[#0b0e14] border border-[#1f2636] rounded-md p-2.5 space-y-2.5">
              <div className="space-y-1">
                <div className="flex justify-between text-[10px]">
                  <span className="text-[#9aa5ba]">
                    {lighting.atmosphereEnabled ? 'Intensidade Sol / Lua' : 'Intensidade da Luz'}
                  </span>
                  <span className="font-mono-tabular text-[#e89b3c]">
                    {lighting.intensity.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={5}
                  step={0.1}
                  value={lighting.intensity}
                  onChange={(e) => onLightingChange({ intensity: Number(e.target.value) })}
                  className="w-full h-1.5"
                />
              </div>

              <label className="pt-2 border-t border-[#1d2332] flex items-center justify-between text-[11px] text-[#d5dce9] cursor-pointer">
                <span>Projetar Sombras em Tempo Real</span>
                <input
                  type="checkbox"
                  checked={lighting.shadowsEnabled}
                  onChange={(e) => onLightingChange({ shadowsEnabled: e.target.checked })}
                  className="w-4 h-4 accent-[#e89b3c] cursor-pointer"
                />
              </label>
            </div>

            {/* Manual Studio Light Controls (only when Natural Atmosphere is OFF) */}
            {!lighting.atmosphereEnabled && (
              <>
                <div className="grid grid-cols-2 gap-1 bg-[#0b0e14] p-1 rounded border border-[#1f2636]">
                  {LIGHT_TYPES.map((lt) => (
                    <button
                      key={lt.id}
                      type="button"
                      onClick={() => onLightingChange({ lightType: lt.id })}
                      className={`py-1.5 rounded text-[11px] font-medium transition-colors ${
                        lighting.lightType === lt.id
                          ? 'bg-[#21293a] text-[#f4b961]'
                          : 'text-[#8994aa] hover:text-white'
                      }`}
                    >
                      {lt.label}
                    </button>
                  ))}
                </div>

                <div className="bg-[#0b0e14] border border-[#1f2636] rounded-md p-2.5 space-y-2.5">
                  {(
                    [
                      { idx: 0, label: 'Posição Luz X', min: -30, max: 30 },
                      { idx: 1, label: 'Posição Luz Y (Altura)', min: 1, max: 35 },
                      { idx: 2, label: 'Posição Luz Z', min: -30, max: 30 },
                    ] as const
                  ).map((axis) => (
                    <div key={axis.idx} className="space-y-1">
                      <div className="flex justify-between text-[10px]">
                        <span className="text-[#9aa5ba]">{axis.label}</span>
                        <span className="font-mono-tabular text-[#e6e8ec]">
                          {lighting.position[axis.idx].toFixed(1)} m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={axis.min}
                        max={axis.max}
                        step={0.5}
                        value={lighting.position[axis.idx]}
                        onChange={(e) => {
                          const next: [number, number, number] = [...lighting.position];
                          next[axis.idx] = Number(e.target.value);
                          onLightingChange({ position: next });
                        }}
                        className="w-full h-1.5"
                      />
                    </div>
                  ))}

                  <div className="pt-2 border-t border-[#1d2332] space-y-1">
                    <div className="flex justify-between text-[10px]">
                      <span className="text-[#9aa5ba]">Distância / Alcance</span>
                      <span className="font-mono-tabular text-[#e6e8ec]">
                        {lighting.distance.toFixed(0)} m
                      </span>
                    </div>
                    <input
                      type="range"
                      min={8}
                      max={120}
                      step={1}
                      value={lighting.distance}
                      onChange={(e) => onLightingChange({ distance: Number(e.target.value) })}
                      className="w-full h-1.5"
                    />
                  </div>

                  <div className="pt-2 border-t border-[#1d2332] grid grid-cols-2 gap-2">
                    <label className="space-y-1 text-[10px] text-[#9aa5ba]">
                      <span>Cor da Luz</span>
                      <div className="flex items-center gap-1.5 bg-[#121621] border border-[#273044] rounded px-1.5 py-1">
                        <input
                          type="color"
                          value={lighting.lightColor}
                          onChange={(e) => onLightingChange({ lightColor: e.target.value })}
                          className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                        />
                        <span className="font-mono-tabular text-[10px] text-[#dce2ee]">
                          {lighting.lightColor}
                        </span>
                      </div>
                    </label>

                    <label className="space-y-1 text-[10px] text-[#9aa5ba]">
                      <span>Neblina / Fundo</span>
                      <div className="flex items-center gap-1.5 bg-[#121621] border border-[#273044] rounded px-1.5 py-1">
                        <input
                          type="color"
                          value={lighting.fogBgColor}
                          onChange={(e) => onLightingChange({ fogBgColor: e.target.value })}
                          className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                        />
                        <span className="font-mono-tabular text-[10px] text-[#dce2ee]">
                          {lighting.fogBgColor}
                        </span>
                      </div>
                    </label>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
