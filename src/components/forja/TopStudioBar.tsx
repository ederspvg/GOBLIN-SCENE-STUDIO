import {
  Box,
  Download,
  FileCode2,
  FileJson,
  FileText,
  PanelLeft,
  PanelRight,
} from 'lucide-react';

interface TopStudioBarProps {
  activeModelTitle: string;
  isExportingGlb: boolean;
  showLeftPanel: boolean;
  showRightPanel: boolean;
  onToggleLeftPanel: () => void;
  onToggleRightPanel: () => void;
  onExportGlb: () => void;
  onExportJson: () => void;
  onExportMd: () => void;
  onExportShaderZip: () => void;
}

export function TopStudioBar({
  activeModelTitle,
  isExportingGlb,
  showLeftPanel,
  showRightPanel,
  onToggleLeftPanel,
  onToggleRightPanel,
  onExportGlb,
  onExportJson,
  onExportMd,
  onExportShaderZip,
}: TopStudioBarProps) {
  return (
    <header className="h-12 shrink-0 bg-[#0d1016] border-b border-[#202634] px-3 flex items-center justify-between gap-3 overflow-x-auto">
      {/* Brand + Active Model Readout */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onToggleLeftPanel}
          title="Alternar painel de Criação e Engenharia"
          className={`p-1.5 rounded border transition-colors shrink-0 ${
            showLeftPanel
              ? 'bg-[#1a202e] border-[#2d364a] text-[#e6e8ec]'
              : 'bg-transparent border-transparent text-[#8590a5] hover:text-white'
          }`}
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2 pr-3 border-r border-[#202634] shrink-0">
          <div className="w-7 h-7 rounded bg-[#e89b3c] text-[#0c0e13] flex items-center justify-center shrink-0">
            <Box className="w-4 h-4 stroke-[2.4]" />
          </div>
          <div className="leading-tight">
            <h1 className="font-display text-[13px] font-bold tracking-tight text-white">
              Forja 3D Studio
            </h1>
            <p className="text-[10px] text-[#7c879c]">Godot 4.x · Blender · Three.js</p>
          </div>
        </div>

        <span className="hidden md:inline text-[12px] text-[#aeb7c6] truncate">
          {activeModelTitle}
        </span>
      </div>

      {/* Export Toolbar */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onExportGlb}
          disabled={isExportingGlb}
          title="Exportar modelo 3D real em formato .GLB (Godot 4.x / Blender)"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#161c27] hover:bg-[#202838] border border-[#2a3345] text-[#e6e8ec] text-[11px] font-medium transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 text-[#e89b3c]" />
          {isExportingGlb ? 'Exportando...' : 'Exportar .GLB'}
        </button>

        <button
          type="button"
          onClick={onExportJson}
          title="Baixar schema estruturado MODELO.JSON para agentes de IA"
          className="flex items-center gap-1 px-2 py-1.5 rounded bg-[#141923] hover:bg-[#1e2534] border border-[#252d3d] text-[#c5cddb] text-[11px] font-medium transition-colors whitespace-nowrap"
        >
          <FileJson className="w-3.5 h-3.5 text-[#6ea8fe]" />
          <span className="hidden sm:inline">MODELO.JSON</span>
        </button>

        <button
          type="button"
          onClick={onExportMd}
          title="Baixar receita técnica MODELO.MD com scripts Blender Python e Godot 4.x"
          className="flex items-center gap-1 px-2 py-1.5 rounded bg-[#141923] hover:bg-[#1e2534] border border-[#252d3d] text-[#c5cddb] text-[11px] font-medium transition-colors whitespace-nowrap"
        >
          <FileText className="w-3.5 h-3.5 text-[#75d4a6]" />
          <span className="hidden sm:inline">MODELO.MD</span>
        </button>

        <button
          type="button"
          onClick={onExportShaderZip}
          title="Baixar pacote de Shaders Godot 4.x (.gdshader)"
          className="flex items-center gap-1 px-2 py-1.5 rounded bg-[#141923] hover:bg-[#1e2534] border border-[#252d3d] text-[#c5cddb] text-[11px] font-medium transition-colors whitespace-nowrap"
        >
          <FileCode2 className="w-3.5 h-3.5 text-[#c792ea]" />
          <span className="hidden md:inline">Shaders .gdshader</span>
        </button>

        <button
          type="button"
          onClick={onToggleRightPanel}
          title="Alternar painel de Materiais, Decals, Shaders e Iluminação"
          className={`p-1.5 rounded border transition-colors ${
            showRightPanel
              ? 'bg-[#1a202e] border-[#2d364a] text-[#e6e8ec]'
              : 'bg-transparent border-transparent text-[#8590a5] hover:text-white'
          }`}
        >
          <PanelRight className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
