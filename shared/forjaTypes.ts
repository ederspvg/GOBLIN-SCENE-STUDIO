export type ModeloCategoria =
  | 'veiculo'
  | 'arquitetura'
  | 'ponte_modular'
  | 'prop'
  | 'arma'
  | 'vegetacao'
  | 'cenario';

export type PadraoProcedural =
  | 'concrete'
  | 'asphalt'
  | 'wood'
  | 'metal_painted'
  | 'metal_clean'
  | 'metal_rusted'
  | 'military_olive'
  | 'stone_medieval'
  | 'glass'
  | 'rubber'
  | 'fabric'
  | 'plaster';

export type TipoPrimitiva =
  | 'box'
  | 'cylinder'
  | 'cone'
  | 'sphere'
  | 'arch'
  | 'extrude'
  | 'torus'
  | 'plane'
  | 'lathe'
  | 'prism';

export type FuncaoPeca =
  | 'estrutural'
  | 'interior'
  | 'articulada'
  | 'vidro'
  | 'emissivo'
  | 'ornamento'
  | 'acessorio';

export type TipoArticulacao = 'fixa' | 'rotacao_dobradica' | 'deslizante' | 'roda';

export type DecalTipo = 'logo' | 'pintura' | 'pichacao' | 'emblema' | 'numeracao' | 'placa';

export type LodNivel = 'low' | 'mid' | 'high';

export type ShaderPresetId =
  | 'pbr_padrao'
  | 'cartoon_noir'
  | 'anime'
  | 'realista_aventura'
  | 'realista_terror'
  | 'arcane_pintado';

export type CameraViewPreset = 'perspectiva' | 'frente' | 'lateral' | 'traseira' | 'topo';

export type LightTypeOption = 'directional' | 'spot' | 'point' | 'hemisphere';

export interface MaterialModelo {
  id: string;
  nome: string;
  descricao_textura: string;
  cor_base_hex: string;
  roughness: number;
  metalness: number;
  emissive_hex: string;
  emissive_strength: number;
  padrao_procedural: PadraoProcedural;
  /** Optional runtime overrides (not required in base schema, preserved cleanly) */
  customAlbedoUrl?: string;
  customNormalUrl?: string;
  customRoughnessUrl?: string;
  accentHex?: string;
  weathering?: number;
  grainScale?: number;
}

export interface DecalModelo {
  id: string;
  alvo_peca_id: string;
  tipo: DecalTipo;
  texto_ou_descricao: string;
  posicao_local: [number, number, number];
  rotacao_deg: [number, number, number];
  escala: [number, number, number];
  /** Optional custom uploaded PNG data URL */
  customImageUrl?: string;
  cor_texto_hex?: string;
  cor_fundo_hex?: string;
}

export interface ArticulacaoPeca {
  tipo: TipoArticulacao;
  eixo: 'x' | 'y' | 'z';
  min: number;
  max: number;
  label: string;
}

export type FaceEncaixe =
  | 'topo'
  | 'base'
  | 'frente'
  | 'tras'
  | 'esquerda'
  | 'direita'
  | 'interno_esq'
  | 'interno_dir'
  | 'interno_frente'
  | 'interno_tras'
  | 'centro';

export type ModoEncaixe = 'encostar' | 'embutir' | 'centralizar';

export interface EncaixePeca {
  /** ID da peça anfitriã onde esta peça se encaixa (ex.: "laje_terreo", "parede_esq", "chassi") */
  alvo_id: string;
  /** Face ou slot de encaixe na peça anfitriã */
  face: FaceEncaixe;
  /** Deslocamento opcional [dx, dy, dz] em metros ao longo da face de encaixe */
  offset_m?: [number, number, number];
  /** Modo de contato: encostar (rente à superfície), embutir (recesso na parede), centralizar (centralizar XZ como telhado) */
  modo?: ModoEncaixe;
  /** Quando true, orienta automaticamente a frente da peça para fora da face de encaixe (ex.: estante voltada para dentro do cômodo) */
  orientar_frente?: boolean;
}

export interface PecaModelo {
  id: string;
  parent_id: string;
  tipo_primitiva: TipoPrimitiva;
  funcao: FuncaoPeca;
  posicao_m: [number, number, number];
  rotacao_deg: [number, number, number];
  dimensoes_m: [number, number, number];
  pivo_local: [number, number, number];
  material_id: string;
  articulacao: ArticulacaoPeca;
  /** Ponto de conexão paramétrico opcional resolvido deterministicamente pelo motor de montagem */
  encaixe?: EncaixePeca;
}

export interface ModeloJson {
  modelo_id: string;
  titulo: string;
  categoria: ModeloCategoria;
  estilo_referencia: string;
  dimensoes_totais_m: {
    largura_x: number;
    altura_y: number;
    profundidade_z: number;
  };
  escala_referencia: string;
  materiais: MaterialModelo[];
  decals: DecalModelo[];
  pecas: PecaModelo[];
  fluxo_e_level_design: {
    entradas_saidas: string[];
    alinhamento_vertical: string;
    colisao_sugerida: 'box' | 'convex' | 'trimesh';
  };
  instrucoes_agentes: {
    blender_python: string;
    godot_4: string;
    ia_pura_prompt: string;
  };
}

export interface LightingStudioState {
  lightType: LightTypeOption;
  position: [number, number, number];
  distance: number;
  intensity: number;
  lightColor: string;
  fogBgColor: string;
  shadowsEnabled: boolean;
  atmosphereEnabled: boolean;
  /** 0.0 to 24.0 hours (e.g. 6.25 = 06:15 sunrise, 12.0 = noon, 17.75 = sunset, 22.5 = night) */
  timeOfDay: number;
  /** Compass rotation in degrees (0..360) for sun/moon orbital plane */
  sunAzimuthOffset: number;
  /** Optional real-time day/night cycle animation */
  autoCycleTime: boolean;
}

export interface ViewportStats {
  meshCount: number;
  triangleCount: number;
  bounds: { x: number; y: number; z: number };
}

export interface AuditIssue {
  code: string;
  severity: 'critical' | 'warning';
  pieceIds: string[];
  message: string;
  suggestion: string;
}

export interface AuditCycleSummary {
  cycle: number;
  issuesBefore: number;
  criticalBefore: number;
  summary: string;
}

export interface AuditReport {
  cyclesRequested: number;
  cyclesExecuted: number;
  initialIssueCount: number;
  finalIssueCount: number;
  finalCriticalCount: number;
  issues: AuditIssue[];
  history: AuditCycleSummary[];
}

export interface ForjaJobProgress {
  stage: 'generating_json' | 'auditing' | 'adjusting' | 'finalizing';
  message: string;
  currentCycle: number;
  totalCycles: number;
  issuesFound: number;
}

