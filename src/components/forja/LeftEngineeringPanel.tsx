import { useMemo, useRef, useState } from 'react';
import {
  BookmarkCheck,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  FolderOpen,
  ImagePlus,
  Layers,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Undo2,
  Wrench,
  X,
} from 'lucide-react';
import { FORJA_PRESETS } from '../../../shared/forjaPresets';
import type {
  AuditReport,
  ForjaJobProgress,
  LodNivel,
  ModeloJson,
  PecaModelo,
} from '../../../shared/forjaTypes';

const MAX_PROMPT_CHARS = 10000;
const MAX_ADJUST_CHARS = 5000;

interface LeftEngineeringPanelProps {
  prompt: string;
  onPromptChange: (v: string) => void;
  lod: LodNivel;
  onLodChange: (lod: LodNivel) => void;
  auditCycles: number;
  onAuditCyclesChange: (cycles: number) => void;
  referenceImage: string | null;
  onReferenceImageChange: (dataUrl: string | null) => void;
  isGenerating: boolean;
  generationElapsedSec: number;
  generationProgress: ForjaJobProgress | null;
  lastAuditReport: AuditReport | null;
  onGenerate: () => void;
  onLoadSavedPresetModel: (presetId: string) => void;
  adjustmentPrompt: string;
  onAdjustmentPromptChange: (v: string) => void;
  isAdjusting: boolean;
  canUndoAdjustment: boolean;
  onApplyAdjustment: () => void;
  onUndoAdjustment: () => void;
  modelo: ModeloJson;
  cutawayMode: boolean;
  onToggleCutaway: () => void;
  hiddenPartIds: Set<string>;
  onTogglePartVisibility: (partId: string) => void;
  selectedPartId: string | null;
  onSelectPart: (partId: string | null) => void;
  articulationValues: Record<string, number>;
  onArticulationChange: (ids: string[], value: number) => void;
  onResetArticulations: () => void;
}

interface TreeNode {
  peca: PecaModelo;
  children: TreeNode[];
}

interface GroupedArticulation {
  key: string;
  label: string;
  tipo: PecaModelo['articulacao']['tipo'];
  eixo: PecaModelo['articulacao']['eixo'];
  min: number;
  max: number;
  pieceIds: string[];
}

const LOD_OPTIONS: Array<{ id: LodNivel; title: string; subtitle: string }> = [
  { id: 'low', title: 'Blocagem', subtitle: 'Low-Poly' },
  { id: 'mid', title: 'Mid-Poly', subtitle: 'Jogo' },
  { id: 'high', title: 'Alto Detalhe', subtitle: 'Interior + Pivôs' },
];

/**
 * Downscales large uploaded reference images cleanly to <= 1024px JPEG/PNG
 * so multimodal upload stays fast and never hits body-size limits.
 */
function downscaleImageFile(file: File, onReady: (dataUrl: string) => void): void {
  const reader = new FileReader();
  reader.onload = () => {
    const raw = reader.result;
    if (typeof raw !== 'string') return;
    const img = new Image();
    img.onload = () => {
      const maxDim = 1024;
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w <= maxDim && h <= maxDim && raw.length < 1_800_000) {
        onReady(raw);
        return;
      }
      const scale = Math.min(maxDim / Math.max(1, w), maxDim / Math.max(1, h), 1);
      w = Math.max(1, Math.round(w * scale));
      h = Math.max(1, Math.round(h * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        onReady(raw);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      onReady(canvas.toDataURL('image/jpeg', 0.88));
    };
    img.src = raw;
  };
  reader.readAsDataURL(file);
}

export function LeftEngineeringPanel({
  prompt,
  onPromptChange,
  lod,
  onLodChange,
  auditCycles,
  onAuditCyclesChange,
  referenceImage,
  onReferenceImageChange,
  isGenerating,
  generationElapsedSec,
  generationProgress,
  lastAuditReport,
  onGenerate,
  onLoadSavedPresetModel,
  adjustmentPrompt,
  onAdjustmentPromptChange,
  isAdjusting,
  canUndoAdjustment,
  onApplyAdjustment,
  onUndoAdjustment,
  modelo,
  cutawayMode,
  onToggleCutaway,
  hiddenPartIds,
  onTogglePartVisibility,
  selectedPartId,
  onSelectPart,
  articulationValues,
  onArticulationChange,
  onResetArticulations,
}: LeftEngineeringPanelProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [selectedSavedId, setSelectedSavedId] = useState<string>(FORJA_PRESETS[0].id);
  const [showAuditDetails, setShowAuditDetails] = useState(false);

  const articulationGroups = useMemo<GroupedArticulation[]>(() => {
    const groups: GroupedArticulation[] = [];
    const byKey = new Map<string, GroupedArticulation>();

    for (const p of modelo.pecas) {
      if (!p.articulacao || p.articulacao.tipo === 'fixa') continue;
      const isWheelGroup = p.articulacao.tipo === 'roda';
      const key = isWheelGroup ? `roda::${p.articulacao.label}` : `${p.id}`;

      const existing = byKey.get(key);
      if (existing) {
        existing.pieceIds.push(p.id);
      } else {
        const entry: GroupedArticulation = {
          key,
          label: p.articulacao.label || p.id,
          tipo: p.articulacao.tipo,
          eixo: p.articulacao.eixo,
          min: p.articulacao.min,
          max: p.articulacao.max,
          pieceIds: [p.id],
        };
        byKey.set(key, entry);
        groups.push(entry);
      }
    }
    return groups;
  }, [modelo.pecas]);

  const hierarchyRoots = useMemo<TreeNode[]>(() => {
    const nodeMap = new Map<string, TreeNode>();
    for (const peca of modelo.pecas) {
      nodeMap.set(peca.id, { peca, children: [] });
    }
    const roots: TreeNode[] = [];
    for (const peca of modelo.pecas) {
      const node = nodeMap.get(peca.id)!;
      const parent =
        peca.parent_id && peca.parent_id !== 'root' && peca.parent_id !== peca.id
          ? nodeMap.get(peca.parent_id)
          : undefined;
      if (parent) {
        parent.children.push(node);
      } else {
        roots.push(node);
      }
    }
    return roots;
  }, [modelo.pecas]);

  const handleImageFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    downscaleImageFile(file, (url) => onReferenceImageChange(url));
    e.target.value = '';
  };

  const handlePickSavedPrompt = (presetId: string) => {
    setSelectedSavedId(presetId);
    const found = FORJA_PRESETS.find((p) => p.id === presetId);
    if (found) {
      onPromptChange(found.prompt);
    }
  };

  const isBusy = isGenerating || isAdjusting;
  const canGenerate = !isBusy && (prompt.trim().length >= 3 || Boolean(referenceImage));
  const canAdjust = !isBusy && adjustmentPrompt.trim().length >= 3;
  const effectiveCycles = auditCycles === 0 ? 3 : auditCycles;

  const renderTree = (nodes: TreeNode[], depth = 0) =>
    nodes.map((node) => {
      const { peca, children } = node;
      const isHidden = hiddenPartIds.has(peca.id);
      const isSelected = selectedPartId === peca.id;

      return (
        <div key={peca.id}>
          <div
            onClick={() => onSelectPart(isSelected ? null : peca.id)}
            style={{ paddingLeft: `${8 + depth * 12}px` }}
            className={`group flex items-center justify-between gap-1.5 pr-2 py-1 text-[11px] rounded cursor-pointer transition-colors ${
              isSelected
                ? 'bg-[#e89b3c]/20 text-[#f6c06d]'
                : 'text-[#c2cada] hover:bg-[#181e2b]'
            } ${isHidden ? 'opacity-45' : ''}`}
          >
            <div className="flex items-center gap-1 min-w-0">
              {children.length > 0 ? (
                <ChevronRight className="w-3 h-3 text-[#657188] rotate-90 shrink-0" />
              ) : (
                <span className="w-3 shrink-0" />
              )}
              <span className="truncate font-mono-tabular">{peca.id}</span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[10px] text-[#6d7990]">{peca.tipo_primitiva}</span>
              <button
                type="button"
                onClick={(ev) => {
                  ev.stopPropagation();
                  onTogglePartVisibility(peca.id);
                }}
                title={isHidden ? 'Mostrar peça' : 'Ocultar peça'}
                className="p-0.5 text-[#7a869e] hover:text-white"
              >
                {isHidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              </button>
            </div>
          </div>
          {children.length > 0 && renderTree(children, depth + 1)}
        </div>
      );
    });

  return (
    <aside className="w-[336px] shrink-0 h-full bg-[#10131a] border-r border-[#202634] flex flex-col overflow-hidden">
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {/* 1. Unified Creation Section (Prompt up to 10,000 chars, Image, Both, Saved Prompts & Audit Cycles) */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#909bb0]">
              Gerador 3D (Prompt · Imagem · Pré-Salvos)
            </h2>
            <span className="text-[10px] font-mono-tabular text-[#6d788f]">1u = 1m</span>
          </div>

          {/* Saved Prompts Selector */}
          <div className="bg-[#0c0f16] border border-[#1f2636] rounded-md p-2 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] text-[#8b96ac]">
              <span className="flex items-center gap-1 uppercase tracking-wider font-medium">
                <BookmarkCheck className="w-3 h-3 text-[#e89b3c]" />
                Prompts Pré-Salvos
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Selecionar prompt pré-salvo"
                value={selectedSavedId}
                onChange={(e) => handlePickSavedPrompt(e.target.value)}
                className="flex-1 min-w-0 bg-[#131823] border border-[#283145] rounded px-2 py-1.5 text-[11px] text-[#e6e8ec] focus:outline-none focus:border-[#e89b3c]"
              >
                {FORJA_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => onLoadSavedPresetModel(selectedSavedId)}
                title="Carregar modelo 3D pronto na viewport imediatamente"
                className="px-2 py-1.5 rounded bg-[#1b2232] hover:bg-[#253046] border border-[#2f3b54] text-[10px] font-medium text-[#f4b961] flex items-center gap-1 shrink-0 transition-colors"
              >
                <FolderOpen className="w-3 h-3" />
                Abrir 3D
              </button>
            </div>
          </div>

          {/* Free Prompt (up to 10,000 chars) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] text-[#7e899f]">
              <span>Descrição detalhada (opcional se enviar imagem)</span>
              <span
                className={`font-mono-tabular ${
                  prompt.length > 9400 ? 'text-[#f08a4b]' : 'text-[#6d788f]'
                }`}
              >
                {prompt.length.toLocaleString('pt-BR')} / {MAX_PROMPT_CHARS.toLocaleString('pt-BR')}
              </span>
            </div>
            <textarea
              value={prompt}
              onChange={(e) => onPromptChange(e.target.value.slice(0, MAX_PROMPT_CHARS))}
              maxLength={MAX_PROMPT_CHARS}
              rows={5}
              placeholder="Descreva qualquer asset, veículo ou edificação em detalhes técnicos (até 10.000 caracteres) — medidas, andares, lajes, telhados, texturas..."
              className="w-full bg-[#0b0e14] border border-[#252d3e] focus:border-[#e89b3c] rounded-md p-2.5 text-[12px] text-[#e6e8ec] placeholder:text-[#5c667a] resize-y min-h-[96px] max-h-[260px] focus:outline-none leading-relaxed"
            />
          </div>

          {/* Reference Image Upload (works alone OR with prompt) */}
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleImageFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded border border-dashed border-[#2d364a] hover:border-[#e89b3c]/70 bg-[#0d1017] text-[11px] text-[#aeb7c6] hover:text-white transition-colors"
            >
              <ImagePlus className="w-3.5 h-3.5 text-[#e89b3c]" />
              {referenceImage ? 'Trocar imagem de referência' : 'Enviar imagem (só imagem ou + prompt)'}
            </button>
            {referenceImage && (
              <div className="relative w-10 h-10 rounded overflow-hidden border border-[#2d364a] shrink-0">
                <img
                  src={referenceImage}
                  alt="Referência"
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => onReferenceImageChange(null)}
                  className="absolute inset-0 bg-black/65 opacity-0 hover:opacity-100 flex items-center justify-center text-white transition-opacity"
                  title="Remover imagem de referência"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* LOD Level Selector */}
          <div className="space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-[#7e899f]">
              Nível de Detalhe (LOD)
            </span>
            <div className="grid grid-cols-3 gap-1 bg-[#0b0e14] p-1 rounded-md border border-[#202736]">
              {LOD_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onLodChange(opt.id)}
                  className={`py-1.5 px-1 rounded text-center transition-colors ${
                    lod === opt.id
                      ? 'bg-[#202737] text-[#f4b961] border border-[#3a455d]'
                      : 'text-[#8994aa] hover:text-white border border-transparent'
                  }`}
                >
                  <div className="text-[11px] font-semibold leading-tight">{opt.title}</div>
                  <div className="text-[9px] text-[#6d788e]">{opt.subtitle}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Mathematical Verification Cycles Parameter (0 = 3 cycles default) */}
          <div className="bg-[#0c0f16] border border-[#1f2636] rounded-md px-2.5 py-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider font-medium text-[#a3afc4] flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 text-[#e89b3c] shrink-0" />
                Ciclos de Checagem & Ajuste
              </div>
              <div className="text-[10px] text-[#6d788f]">
                {auditCycles === 0
                  ? '0 = padrão automático (3 ciclos)'
                  : `Até ${effectiveCycles} ciclo(s) de auditoria matemática`}
              </div>
            </div>
            <input
              type="number"
              aria-label="Limite de ciclos de checagem matemática"
              min={0}
              max={6}
              step={1}
              value={auditCycles}
              onChange={(e) => {
                const n = Number(e.target.value);
                onAuditCyclesChange(Number.isFinite(n) ? Math.max(0, Math.min(6, Math.round(n))) : 0);
              }}
              className="w-14 bg-[#131823] border border-[#2b354b] focus:border-[#e89b3c] rounded px-2 py-1 text-center text-[12px] font-mono-tabular text-[#e6e8ec] focus:outline-none"
            />
          </div>

          {/* Primary AI Generation CTA */}
          <button
            type="button"
            onClick={onGenerate}
            disabled={!canGenerate}
            className="w-full py-2 px-3 rounded-md bg-[#e89b3c] hover:bg-[#f2aa4e] disabled:opacity-45 text-[#0b0d11] font-semibold text-[12px] flex items-center justify-center gap-1.5 transition-colors"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>
                  {generationProgress?.stage === 'auditing'
                    ? `Auditando Ciclo ${generationProgress.currentCycle}/${generationProgress.totalCycles}`
                    : 'Gerando JSON 3D'}
                  {generationElapsedSec > 0 ? ` (${generationElapsedSec}s)` : '...'}
                </span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {referenceImage && prompt.trim().length < 3
                    ? 'Gerar 3D a partir da Imagem'
                    : referenceImage
                      ? 'Gerar 3D (Prompt + Imagem)'
                      : 'Gerar + Validar Modelo 3D'}
                </span>
              </>
            )}
          </button>

          {/* Live Multi-Cycle Stage Progress Readout */}
          {isBusy && generationProgress && (
            <div className="bg-[#121722] border border-[#2b364d] rounded-md p-2 text-[11px] text-[#c7d1e4] space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono-tabular text-[#e89b3c]">
                <span>
                  {generationProgress.stage === 'generating_json'
                    ? 'FASE 1 · DICIONÁRIO JSON'
                    : generationProgress.stage === 'adjusting'
                      ? 'AJUSTE FINO'
                      : generationProgress.stage === 'auditing'
                        ? `FASE 2 · CICLO ${generationProgress.currentCycle}/${generationProgress.totalCycles}`
                        : 'FASE 3 · MODELAGEM 3D'}
                </span>
                <span>{generationElapsedSec}s</span>
              </div>
              <div className="text-[11px] text-[#b4bfd3] leading-snug">
                {generationProgress.message}
              </div>
            </div>
          )}

          {/* Post-Run Mathematical Audit Summary */}
          {!isBusy && lastAuditReport && (
            <div className="bg-[#0c1118] border border-[#223042] rounded-md p-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className="flex items-center gap-1 text-[#9de2c4] font-medium">
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  Validação: {lastAuditReport.cyclesExecuted}/{lastAuditReport.cyclesRequested} ciclo(s) ·{' '}
                  {lastAuditReport.initialIssueCount} → {lastAuditReport.finalIssueCount} conflito(s)
                </span>
                <button
                  type="button"
                  onClick={() => setShowAuditDetails((v) => !v)}
                  className="text-[#8ba0be] hover:text-white underline shrink-0"
                >
                  {showAuditDetails ? 'Ocultar' : 'Log'}
                </button>
              </div>
              {showAuditDetails && (
                <div className="pt-1 border-t border-[#1d2736] space-y-1 text-[10px] text-[#9aa6bc]">
                  {lastAuditReport.history.map((h) => (
                    <div key={h.cycle} className="leading-snug">
                      <span className="font-mono-tabular text-[#e89b3c]">C{h.cycle}:</span> {h.summary}
                    </div>
                  ))}
                  {lastAuditReport.issues.slice(0, 4).map((iss, idx) => (
                    <div key={`${iss.code}_${idx}`} className="text-[#e7b278] leading-snug">
                      • {iss.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* 2. Post-Generation Fine-Tuning Section */}
        <section className="pt-3 border-t border-[#1e2432] space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#909bb0] flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5 text-[#e89b3c]" />
              Ajuste Fino no Modelo Atual
            </h2>
            {canUndoAdjustment && (
              <button
                type="button"
                onClick={onUndoAdjustment}
                disabled={isBusy}
                title="Voltar para a versão anterior antes do último ajuste fino"
                className="text-[10px] text-[#aeb7c6] hover:text-white flex items-center gap-1 disabled:opacity-40"
              >
                <Undo2 className="w-3 h-3" />
                Desfazer
              </button>
            )}
          </div>

          <textarea
            value={adjustmentPrompt}
            onChange={(e) => onAdjustmentPromptChange(e.target.value.slice(0, MAX_ADJUST_CHARS))}
            maxLength={MAX_ADJUST_CHARS}
            rows={3}
            placeholder="Peça ajustes específicos neste modelo 3D: ex. 'arrume o telhado torto', 'crie a laje do 1º andar', 'melhore a textura da porta', 'aumente o pé-direito para 3,5m', 'adicione calotas nas rodas', 'faça um volante mais detalhado'..."
            className="w-full bg-[#0b0e14] border border-[#252d3e] focus:border-[#e89b3c] rounded-md p-2 text-[11.5px] text-[#e6e8ec] placeholder:text-[#5c667a] resize-y min-h-[68px] max-h-[180px] focus:outline-none leading-relaxed"
          />

          <button
            type="button"
            onClick={onApplyAdjustment}
            disabled={!canAdjust}
            className="w-full py-1.5 px-3 rounded-md bg-[#1c2434] hover:bg-[#263248] border border-[#32405c] disabled:opacity-45 text-[#f4c06c] font-medium text-[11.5px] flex items-center justify-center gap-1.5 transition-colors"
          >
            {isAdjusting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>
                  Aplicando ajuste fino
                  {generationElapsedSec > 0 ? ` (${generationElapsedSec}s)` : '...'}
                </span>
              </>
            ) : (
              <>
                <Wrench className="w-3.5 h-3.5" />
                <span>Aplicar Ajuste Fino no 3D</span>
              </>
            )}
          </button>
        </section>

        {/* 3. Interactive Articulations */}
        <section className="pt-3 border-t border-[#1e2432] space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#909bb0] flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-[#e89b3c]" />
              Articulações Interativas
            </h2>
            {articulationGroups.length > 0 && (
              <button
                type="button"
                onClick={onResetArticulations}
                title="Resetar todas as articulações"
                className="text-[10px] text-[#838fa4] hover:text-white flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>

          {articulationGroups.length === 0 ? (
            <p className="text-[11px] text-[#6b768c] leading-relaxed">
              Este modelo possui apenas peças estruturais fixas.
            </p>
          ) : (
            <div className="space-y-2.5">
              {articulationGroups.map((grp) => {
                const currentVal = articulationValues[grp.pieceIds[0]] ?? 0;
                const unit = grp.tipo === 'deslizante' ? 'm' : '°';
                const step = grp.tipo === 'deslizante' ? 0.02 : 1;
                const isOpen = Math.abs(currentVal - grp.max) < Math.abs(currentVal - grp.min);

                return (
                  <div
                    key={grp.key}
                    className="bg-[#0c0f16] border border-[#1e2533] rounded-md p-2 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-[#dce2ee] font-medium truncate">{grp.label}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono-tabular text-[10px] text-[#e89b3c]">
                          {grp.tipo === 'deslizante'
                            ? currentVal.toFixed(2)
                            : Math.round(currentVal)}
                          {unit}
                        </span>
                        {grp.tipo !== 'roda' && (
                          <button
                            type="button"
                            onClick={() =>
                              onArticulationChange(grp.pieceIds, isOpen ? grp.min : grp.max)
                            }
                            className="px-1.5 py-0.5 rounded bg-[#1a2130] hover:bg-[#252f44] text-[10px] text-[#cfd7e6]"
                          >
                            {isOpen ? 'Fechar' : 'Abrir'}
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      type="range"
                      min={Math.min(grp.min, grp.max)}
                      max={Math.max(grp.min, grp.max)}
                      step={step}
                      value={currentVal}
                      onChange={(e) => onArticulationChange(grp.pieceIds, Number(e.target.value))}
                      className="w-full h-1.5 cursor-pointer"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 4. Hierarchical Piece Tree + Cutaway Toggle */}
        <section className="pt-3 border-t border-[#1e2432] space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#909bb0]">
              Hierarquia ({modelo.pecas.length} peças)
            </h2>
            <button
              type="button"
              onClick={onToggleCutaway}
              className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium transition-colors ${
                cutawayMode
                  ? 'bg-[#e89b3c] text-[#0c0e13]'
                  : 'bg-[#171d29] text-[#aeb7c6] hover:text-white'
              }`}
            >
              <Layers className="w-3 h-3" />
              {cutawayMode ? 'Corte Ativo' : 'Corte Interior'}
            </button>
          </div>

          <div className="bg-[#0b0e14] border border-[#1d2331] rounded-md py-1.5 max-h-[240px] overflow-y-auto">
            {renderTree(hierarchyRoots, 0)}
          </div>

          <div className="text-[10px] text-[#7a869c] leading-relaxed bg-[#0c0f16] border border-[#1c2230] rounded p-2 space-y-1">
            <div>
              <span className="text-[#a5b0c4] font-medium">Colisão Godot:</span>{' '}
              <span className="font-mono-tabular">
                {modelo.fluxo_e_level_design.colisao_sugerida}
              </span>
            </div>
            <div>
              <span className="text-[#a5b0c4] font-medium">Alinhamento:</span>{' '}
              {modelo.fluxo_e_level_design.alinhamento_vertical}
            </div>
          </div>
        </section>
      </div>
    </aside>
  );
}
