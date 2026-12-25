/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useRef, useState } from 'react';
import { FORJA_PRESETS } from '../shared/forjaPresets';
import { SHADER_PRESETS } from '../shared/forjaShaders';
import type {
  AuditReport,
  DecalModelo,
  ForjaJobProgress,
  LightingStudioState,
  LodNivel,
  MaterialModelo,
  ModeloJson,
  ShaderPresetId,
  ViewportStats,
} from '../shared/forjaTypes';
import {
  ForjaViewport3D,
  type ForjaViewportHandle,
} from './components/forja/ForjaViewport3D';
import { LeftEngineeringPanel } from './components/forja/LeftEngineeringPanel';
import { RightStudioPanel } from './components/forja/RightStudioPanel';
import { TopStudioBar } from './components/forja/TopStudioBar';
import {
  exportAllGodotShadersZip,
  exportGodotShaderSingle,
  exportModeloJson,
  exportModeloMd,
} from './forja/exporters';
import {
  adjustForjaModel,
  generateForjaModel,
  refineForjaTexture,
} from './lib/forjaApi';

const DEFAULT_LIGHTING: LightingStudioState = {
  lightType: 'directional',
  position: [18, 24, 16],
  distance: 65,
  intensity: 2.35,
  lightColor: '#fff7ec',
  fogBgColor: '#12151c',
  shadowsEnabled: true,
  atmosphereEnabled: true,
  timeOfDay: 10.5,
  sunAzimuthOffset: 25,
  autoCycleTime: false,
};

export default function App() {
  const viewportRef = useRef<ForjaViewportHandle | null>(null);

  // Start directly on the faithful Gothic Castle (inside & outside) at Alto Detalhe
  const [modelo, setModelo] = useState<ModeloJson>(() => FORJA_PRESETS[0].build());
  const [prompt, setPrompt] = useState(FORJA_PRESETS[0].prompt);
  const [lod, setLod] = useState<LodNivel>('high');
  // 0 = default automatic 3 verification cycles
  const [auditCycles, setAuditCycles] = useState<number>(0);
  const [referenceImage, setReferenceImage] = useState<string | null>(null);

  const [adjustmentPrompt, setAdjustmentPrompt] = useState('');
  const [previousModelUndo, setPreviousModelUndo] = useState<ModeloJson | null>(null);

  const [shaderPreset, setShaderPreset] = useState<ShaderPresetId>('pbr_padrao');
  const [lighting, setLighting] = useState<LightingStudioState>(DEFAULT_LIGHTING);
  const [cutawayMode, setCutawayMode] = useState(false);

  const [hiddenPartIds, setHiddenPartIds] = useState<Set<string>>(() => new Set());
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [articulationValues, setArticulationValues] = useState<Record<string, number>>({});
  const [texturePreviews, setTexturePreviews] = useState<Record<string, string>>({});
  const [stats, setStats] = useState<ViewportStats>({
    meshCount: 0,
    triangleCount: 0,
    bounds: { x: 0, y: 0, z: 0 },
  });

  const [showLeftPanel, setShowLeftPanel] = useState(true);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [generationElapsedSec, setGenerationElapsedSec] = useState(0);
  const [generationProgress, setGenerationProgress] = useState<ForjaJobProgress | null>(null);
  const [lastAuditReport, setLastAuditReport] = useState<AuditReport | null>(null);
  const [isExportingGlb, setIsExportingGlb] = useState(false);
  const [refiningMaterialId, setRefiningMaterialId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  const showNotice = useCallback((kind: 'error' | 'info', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => {
      setNotice((curr) => (curr?.text === text ? null : curr));
    }, 7500);
  }, []);

  const loadNewModel = useCallback((next: ModeloJson, preserveView = false) => {
    setModelo(next);
    if (!preserveView) {
      setHiddenPartIds(new Set());
      setSelectedPartId(null);
      setArticulationValues({});
      setCutawayMode(false);
    }
  }, []);

  const handleLoadSavedPresetModel = useCallback(
    (presetId: string) => {
      const found = FORJA_PRESETS.find((p) => p.id === presetId);
      if (!found) return;
      const built = found.build();
      setPreviousModelUndo(null);
      setLastAuditReport(null);
      loadNewModel(built);
      setPrompt(found.prompt);
      showNotice('info', `Modelo pré-salvo "${built.titulo}" carregado (${built.pecas.length} peças).`);
    },
    [loadNewModel, showNotice],
  );

  const handleGenerateWithAi = useCallback(async () => {
    const trimmed = prompt.trim();
    if (!referenceImage && trimmed.length < 3) {
      showNotice(
        'error',
        'Informe um prompt (até 10.000 caracteres) ou anexe uma imagem de referência para gerar.',
      );
      return;
    }
    setIsGenerating(true);
    setGenerationElapsedSec(0);
    setGenerationProgress({
      stage: 'generating_json',
      message: 'Etapa 1: Convertendo descrição em dicionário JSON 3D detalhado...',
      currentCycle: 0,
      totalCycles: auditCycles === 0 ? 3 : auditCycles,
      issuesFound: 0,
    });
    setNotice(null);
    try {
      const { modelo: generated, auditReport } = await generateForjaModel(
        {
          prompt: trimmed,
          lod,
          auditCycles,
          referenceImageDataUrl: referenceImage || undefined,
        },
        (upd) => {
          setGenerationElapsedSec(upd.elapsedSec);
          if (upd.progress) setGenerationProgress(upd.progress);
        },
      );
      setPreviousModelUndo(modelo);
      setLastAuditReport(auditReport ?? null);
      loadNewModel(generated);
      const auditTxt = auditReport
        ? ` · ${auditReport.cyclesExecuted} ciclo(s) de checagem (${auditReport.initialIssueCount} → ${auditReport.finalIssueCount} conflito(s))`
        : '';
      showNotice(
        'info',
        `Modelo "${generated.titulo}" montado com ${generated.pecas.length} peças${auditTxt}.`,
      );
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Não foi possível gerar o modelo com a IA.',
      );
    } finally {
      setIsGenerating(false);
      setGenerationElapsedSec(0);
      setGenerationProgress(null);
    }
  }, [prompt, lod, auditCycles, referenceImage, modelo, loadNewModel, showNotice]);

  const handleApplyAdjustment = useCallback(async () => {
    const trimmed = adjustmentPrompt.trim();
    if (trimmed.length < 3) {
      showNotice('error', 'Descreva qual ajuste fino deseja aplicar no modelo 3D.');
      return;
    }
    setIsAdjusting(true);
    setGenerationElapsedSec(0);
    setGenerationProgress({
      stage: 'adjusting',
      message: 'Aplicando ajuste fino no modelo 3D atual...',
      currentCycle: 0,
      totalCycles: 1,
      issuesFound: 0,
    });
    setNotice(null);
    try {
      const snapshot = modelo;
      const { modelo: adjusted, auditReport } = await adjustForjaModel(
        {
          currentModelo: snapshot,
          adjustmentPrompt: trimmed,
          lod,
          auditCycles: 1,
          referenceImageDataUrl: referenceImage || undefined,
        },
        (upd) => {
          setGenerationElapsedSec(upd.elapsedSec);
          if (upd.progress) setGenerationProgress(upd.progress);
        },
      );
      setPreviousModelUndo(snapshot);
      setLastAuditReport(auditReport ?? null);
      loadNewModel(adjusted, true);
      setAdjustmentPrompt('');
      showNotice(
        'info',
        `Ajuste fino aplicado em "${adjusted.titulo}" (${adjusted.pecas.length} peças).`,
      );
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Não foi possível aplicar o ajuste fino.',
      );
    } finally {
      setIsAdjusting(false);
      setGenerationElapsedSec(0);
      setGenerationProgress(null);
    }
  }, [adjustmentPrompt, modelo, lod, referenceImage, loadNewModel, showNotice]);

  const handleUndoAdjustment = useCallback(() => {
    if (!previousModelUndo) return;
    const restored = previousModelUndo;
    setPreviousModelUndo(null);
    loadNewModel(restored, true);
    showNotice('info', `Versão anterior de "${restored.titulo}" restaurada.`);
  }, [previousModelUndo, loadNewModel, showNotice]);

  const handleTogglePartVisibility = useCallback((partId: string) => {
    setHiddenPartIds((prev) => {
      const next = new Set(prev);
      if (next.has(partId)) next.delete(partId);
      else next.add(partId);
      return next;
    });
  }, []);

  const handleArticulationChange = useCallback((ids: string[], value: number) => {
    setArticulationValues((prev) => {
      const next = { ...prev };
      for (const id of ids) next[id] = value;
      return next;
    });
  }, []);

  const handleUpdateMaterial = useCallback(
    (materialId: string, patch: Partial<MaterialModelo>) => {
      setModelo((prev) => ({
        ...prev,
        materiais: prev.materiais.map((m) => (m.id === materialId ? { ...m, ...patch } : m)),
      }));
    },
    [],
  );

  const handleRefineMaterialAi = useCallback(
    async (material: MaterialModelo, userPrompt?: string) => {
      setRefiningMaterialId(material.id);
      try {
        const patch = await refineForjaTexture({
          materialName: material.nome,
          currentDescription: material.descricao_textura,
          pattern: material.padrao_procedural,
          baseColorHex: material.cor_base_hex,
          userPrompt,
        });
        handleUpdateMaterial(material.id, patch);
        showNotice('info', `Textura PBR de "${material.nome}" refinada com IA.`);
      } catch (err) {
        showNotice(
          'error',
          err instanceof Error ? err.message : 'Erro ao refinar textura com IA.',
        );
      } finally {
        setRefiningMaterialId(null);
      }
    },
    [handleUpdateMaterial, showNotice],
  );

  const handleAddDecal = useCallback(() => {
    const targetPiece =
      modelo.pecas.find((p) => p.id === selectedPartId) || modelo.pecas[0];
    if (!targetPiece) return;
    const nextIdx = modelo.decals.length + 1;
    const newDecal: DecalModelo = {
      id: `decal_custom_${nextIdx}`,
      alvo_peca_id: targetPiece.id,
      tipo: 'emblema',
      texto_ou_descricao: '★',
      posicao_local: [0, 0, targetPiece.dimensoes_m[2] * 0.5 + 0.02],
      rotacao_deg: [0, 0, 0],
      escala: [0.65, 0.65, 0.05],
      cor_texto_hex: '#f5f2e6',
    };
    setModelo((prev) => ({ ...prev, decals: [...prev.decals, newDecal] }));
  }, [modelo.pecas, modelo.decals.length, selectedPartId]);

  const handleUpdateDecal = useCallback(
    (decalId: string, patch: Partial<DecalModelo>) => {
      setModelo((prev) => ({
        ...prev,
        decals: prev.decals.map((d) => (d.id === decalId ? { ...d, ...patch } : d)),
      }));
    },
    [],
  );

  const handleDeleteDecal = useCallback((decalId: string) => {
    setModelo((prev) => ({
      ...prev,
      decals: prev.decals.filter((d) => d.id !== decalId),
    }));
  }, []);

  const handleShaderChange = useCallback((nextShader: ShaderPresetId) => {
    setShaderPreset(nextShader);
    const spec = SHADER_PRESETS[nextShader];
    setLighting((prev) => ({ ...prev, fogBgColor: spec.defaultBgHex }));
  }, []);

  const handleExportGlb = useCallback(async () => {
    if (!viewportRef.current) return;
    setIsExportingGlb(true);
    try {
      await viewportRef.current.exportGlb();
      showNotice('info', `Arquivo ${modelo.modelo_id}.glb exportado com sucesso.`);
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Erro ao exportar arquivo .GLB.',
      );
    } finally {
      setIsExportingGlb(false);
    }
  }, [modelo.modelo_id, showNotice]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0b0d11] text-[#e6e8ec] overflow-hidden">
      {/* 1. Clean Top Bar */}
      <TopStudioBar
        activeModelTitle={modelo.titulo}
        isExportingGlb={isExportingGlb}
        showLeftPanel={showLeftPanel}
        showRightPanel={showRightPanel}
        onToggleLeftPanel={() => setShowLeftPanel((v) => !v)}
        onToggleRightPanel={() => setShowRightPanel((v) => !v)}
        onExportGlb={handleExportGlb}
        onExportJson={() => exportModeloJson(modelo)}
        onExportMd={() => exportModeloMd(modelo, shaderPreset)}
        onExportShaderZip={() => void exportAllGodotShadersZip()}
      />

      {/* Inline Status / Error Notice */}
      {notice && (
        <div
          className={`shrink-0 px-4 py-1.5 text-[11px] flex items-center justify-between border-b ${
            notice.kind === 'error'
              ? 'bg-[#2a1417] border-[#5c232a] text-[#f5b4bc]'
              : 'bg-[#13231d] border-[#224638] text-[#9de2c4]'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[10px] underline opacity-80 hover:opacity-100"
          >
            Fechar
          </button>
        </div>
      )}

      {/* 2. Main 3-Column Studio Workspace */}
      <main className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Panel — Unified Generator, Multi-Cycle Audit, Fine-Tuning, Articulations & Hierarchy */}
        {showLeftPanel && (
          <LeftEngineeringPanel
            prompt={prompt}
            onPromptChange={setPrompt}
            lod={lod}
            onLodChange={setLod}
            auditCycles={auditCycles}
            onAuditCyclesChange={setAuditCycles}
            referenceImage={referenceImage}
            onReferenceImageChange={setReferenceImage}
            isGenerating={isGenerating}
            generationElapsedSec={generationElapsedSec}
            generationProgress={generationProgress}
            lastAuditReport={lastAuditReport}
            onGenerate={handleGenerateWithAi}
            onLoadSavedPresetModel={handleLoadSavedPresetModel}
            adjustmentPrompt={adjustmentPrompt}
            onAdjustmentPromptChange={setAdjustmentPrompt}
            isAdjusting={isAdjusting}
            canUndoAdjustment={Boolean(previousModelUndo)}
            onApplyAdjustment={handleApplyAdjustment}
            onUndoAdjustment={handleUndoAdjustment}
            modelo={modelo}
            cutawayMode={cutawayMode}
            onToggleCutaway={() => setCutawayMode((v) => !v)}
            hiddenPartIds={hiddenPartIds}
            onTogglePartVisibility={handleTogglePartVisibility}
            selectedPartId={selectedPartId}
            onSelectPart={setSelectedPartId}
            articulationValues={articulationValues}
            onArticulationChange={handleArticulationChange}
            onResetArticulations={() => setArticulationValues({})}
          />
        )}

        {/* Center — Interactive 3D Viewport */}
        <ForjaViewport3D
          ref={viewportRef}
          modelo={modelo}
          lod={lod}
          shaderPreset={shaderPreset}
          lighting={lighting}
          onLightingChange={(patch) => setLighting((prev) => ({ ...prev, ...patch }))}
          cutawayMode={cutawayMode}
          onToggleCutaway={() => setCutawayMode((v) => !v)}
          hiddenPartIds={hiddenPartIds}
          selectedPartId={selectedPartId}
          onSelectPart={setSelectedPartId}
          articulationValues={articulationValues}
          stats={stats}
          onStatsChange={setStats}
          onTexturePreviewsReady={setTexturePreviews}
        />

        {/* Right Panel — Materials, Decals, Shaders & Lighting Studio */}
        {showRightPanel && (
          <RightStudioPanel
            modelo={modelo}
            texturePreviews={texturePreviews}
            refiningMaterialId={refiningMaterialId}
            onUpdateMaterial={handleUpdateMaterial}
            onRefineMaterialAi={handleRefineMaterialAi}
            onAddDecal={handleAddDecal}
            onUpdateDecal={handleUpdateDecal}
            onDeleteDecal={handleDeleteDecal}
            shaderPreset={shaderPreset}
            onShaderChange={handleShaderChange}
            onDownloadActiveShader={() => exportGodotShaderSingle(shaderPreset)}
            onDownloadAllShadersZip={() => void exportAllGodotShadersZip()}
            lighting={lighting}
            onLightingChange={(patch) => setLighting((prev) => ({ ...prev, ...patch }))}
            onResetLighting={() =>
              setLighting({
                ...DEFAULT_LIGHTING,
                fogBgColor: SHADER_PRESETS[shaderPreset].defaultBgHex,
              })
            }
          />
        )}
      </main>
    </div>
  );
}
