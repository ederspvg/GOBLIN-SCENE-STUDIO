import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import type {
  AuditCycleSummary,
  AuditReport,
  DecalModelo,
  DecalTipo,
  EncaixePeca,
  FaceEncaixe,
  ForjaJobProgress,
  FuncaoPeca,
  LodNivel,
  MaterialModelo,
  ModeloCategoria,
  ModeloJson,
  ModoEncaixe,
  PadraoProcedural,
  PecaModelo,
  TipoArticulacao,
  TipoPrimitiva,
} from '../shared/forjaTypes';
import { auditModeloMath, autoRepairModeloMath, syncModeloTotalDimensions } from './forjaSpatialAudit';

const ALLOWED_CATEGORIAS = new Set<ModeloCategoria>([
  'veiculo',
  'arquitetura',
  'ponte_modular',
  'prop',
  'arma',
  'vegetacao',
  'cenario',
]);

const ALLOWED_PADROES = new Set<PadraoProcedural>([
  'concrete',
  'asphalt',
  'wood',
  'metal_painted',
  'metal_clean',
  'metal_rusted',
  'military_olive',
  'stone_medieval',
  'glass',
  'rubber',
  'fabric',
  'plaster',
]);

const ALLOWED_PRIMITIVAS = new Set<TipoPrimitiva>([
  'box',
  'cylinder',
  'cone',
  'sphere',
  'arch',
  'extrude',
  'torus',
  'plane',
  'lathe',
  'prism',
]);

const ALLOWED_FUNCOES = new Set<FuncaoPeca>([
  'estrutural',
  'interior',
  'articulada',
  'vidro',
  'emissivo',
  'ornamento',
  'acessorio',
]);

const ALLOWED_ARTICULACOES = new Set<TipoArticulacao>([
  'fixa',
  'rotacao_dobradica',
  'deslizante',
  'roda',
]);

const ALLOWED_DECAL_TIPOS = new Set<DecalTipo>([
  'logo',
  'pintura',
  'pichacao',
  'emblema',
  'numeracao',
  'placa',
]);

const ALLOWED_FACES_ENCAIXE = new Set<FaceEncaixe>([
  'topo',
  'base',
  'frente',
  'tras',
  'esquerda',
  'direita',
  'interno_esq',
  'interno_dir',
  'interno_frente',
  'interno_tras',
  'centro',
]);

const ALLOWED_MODOS_ENCAIXE = new Set<ModoEncaixe>(['encostar', 'embutir', 'centralizar']);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY não configurada no servidor.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const m = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  return { mimeType: m[1] === 'image/jpg' ? 'image/jpeg' : m[1], data: m[2] };
}

function slugifyId(raw: unknown, fallback: string): string {
  const str = String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return str || fallback;
}

function safeHex(raw: unknown, fallback: string): string {
  const s = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
  }
  return fallback;
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function safeVec3(
  raw: unknown,
  fallback: [number, number, number],
  min = -500,
  max = 500,
): [number, number, number] {
  if (!Array.isArray(raw) || raw.length < 3) return fallback;
  return [
    Number(clampNum(raw[0], min, max, fallback[0]).toFixed(3)),
    Number(clampNum(raw[1], min, max, fallback[1]).toFixed(3)),
    Number(clampNum(raw[2], min, max, fallback[2]).toFixed(3)),
  ];
}

function extractTextOutput(interaction: {
  output_text?: string;
  outputs?: Array<{ type?: string; text?: string }>;
}): string {
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  const outputs = interaction.outputs ?? [];
  for (let i = outputs.length - 1; i >= 0; i--) {
    if (outputs[i]?.type === 'text' && typeof outputs[i]?.text === 'string') {
      return outputs[i].text!;
    }
  }
  throw new Error('A IA não retornou resposta textual estruturada.');
}

/**
 * Repairs JSON truncated mid-stream (e.g., "Unterminated string in JSON") by rewinding
 * to the last cleanly closed element/property boundary and closing all open brackets/braces.
 */
function repairTruncatedJson(raw: string): string {
  const start = raw.indexOf('{');
  const text = start >= 0 ? raw.slice(start) : raw;

  // Track open containers and safe truncation points (right after a complete value inside an array or object)
  let inString = false;
  let escaped = false;
  const stack: Array<'{' | '['> = [];
  const safeCheckpoints: Array<{ idx: number; stack: Array<'{' | '['> }> = [];

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      stack.push(ch);
    } else if (ch === '}' || ch === ']') {
      stack.pop();
      safeCheckpoints.push({ idx: i + 1, stack: [...stack] });
    } else if (ch === ',') {
      safeCheckpoints.push({ idx: i, stack: [...stack] });
    }
  }

  // Try checkpoints from the end backward until JSON.parse succeeds
  for (let c = safeCheckpoints.length - 1; c >= 0; c--) {
    const cp = safeCheckpoints[c];
    let candidate = text.slice(0, cp.idx).replace(/,\s*$/, '');
    for (let s = cp.stack.length - 1; s >= 0; s--) {
      candidate += cp.stack[s] === '{' ? '}' : ']';
    }
    try {
      JSON.parse(candidate);
      return candidate;
    } catch {
      // Keep rewinding to an earlier safe boundary
    }
  }

  return text;
}

function parseJsonStrict(raw: string): Record<string, unknown> {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch (firstErr) {
    const repaired = repairTruncatedJson(cleaned);
    try {
      return JSON.parse(repaired) as Record<string, unknown>;
    } catch {
      throw firstErr;
    }
  }
}

/**
 * Strips default no-op fields (`articulacao` when fixa, `pivo_local` when [0,0,0])
 * before sending MODELO.JSON back into Gemini audit/adjustment passes to keep tokens compact.
 */
function compactModeloForPrompt(modelo: ModeloJson): Record<string, unknown> {
  return {
    ...modelo,
    pecas: modelo.pecas.map((p) => {
      const out: Record<string, unknown> = {
        id: p.id,
        parent_id: p.parent_id,
        tipo_primitiva: p.tipo_primitiva,
        funcao: p.funcao,
        posicao_m: p.posicao_m,
        rotacao_deg: p.rotacao_deg,
        dimensoes_m: p.dimensoes_m,
        material_id: p.material_id,
      };
      if (p.encaixe) out.encaixe = p.encaixe;
      if (p.pivo_local.some((v) => Math.abs(v) > 0.001)) out.pivo_local = p.pivo_local;
      if (p.articulacao.tipo !== 'fixa') out.articulacao = p.articulacao;
      return out;
    }),
  };
}

function sanitizeModeloJson(raw: Record<string, unknown>, prompt: string): ModeloJson {
  const modeloId = slugifyId(raw.modelo_id || raw.titulo, 'asset_forja_3d');
  const titulo =
    typeof raw.titulo === 'string' && raw.titulo.trim()
      ? raw.titulo.trim().slice(0, 90)
      : prompt.slice(0, 72);
  const categoria: ModeloCategoria = ALLOWED_CATEGORIAS.has(raw.categoria as ModeloCategoria)
    ? (raw.categoria as ModeloCategoria)
    : 'arquitetura';
  const estiloReferencia =
    typeof raw.estilo_referencia === 'string' && raw.estilo_referencia.trim()
      ? raw.estilo_referencia.trim().slice(0, 120)
      : 'Design arquitetônico e técnico realista';

  // Sanitize materials
  const rawMats = Array.isArray(raw.materiais) ? raw.materiais : [];
  const matIds = new Set<string>();
  const materiais: MaterialModelo[] = [];

  for (let i = 0; i < rawMats.length && materiais.length < 16; i++) {
    const m = (rawMats[i] || {}) as Record<string, unknown>;
    let id = slugifyId(m.id, `mat_${i + 1}`);
    if (matIds.has(id)) id = `${id}_${i + 1}`;
    matIds.add(id);

    const padrao: PadraoProcedural = ALLOWED_PADROES.has(m.padrao_procedural as PadraoProcedural)
      ? (m.padrao_procedural as PadraoProcedural)
      : 'concrete';

    materiais.push({
      id,
      nome: typeof m.nome === 'string' && m.nome.trim() ? m.nome.trim().slice(0, 60) : `Material ${i + 1}`,
      descricao_textura:
        typeof m.descricao_textura === 'string' && m.descricao_textura.trim()
          ? m.descricao_textura.trim().slice(0, 180)
          : 'Superfície PBR detalhada',
      cor_base_hex: safeHex(m.cor_base_hex, '#7e8690'),
      roughness: Number(clampNum(m.roughness, 0.05, 1.0, 0.65).toFixed(2)),
      metalness: Number(clampNum(m.metalness, 0.0, 1.0, 0.1).toFixed(2)),
      emissive_hex: safeHex(m.emissive_hex, '#000000'),
      emissive_strength: Number(clampNum(m.emissive_strength, 0.0, 8.0, 0.0).toFixed(2)),
      padrao_procedural: padrao,
    });
  }

  if (materiais.length === 0) {
    materiais.push({
      id: 'mat_principal',
      nome: 'Estrutura Principal',
      descricao_textura: 'Concreto e aço arquitetônico',
      cor_base_hex: '#848d96',
      roughness: 0.72,
      metalness: 0.15,
      emissive_hex: '#000000',
      emissive_strength: 0,
      padrao_procedural: 'concrete',
    });
    matIds.add('mat_principal');
  }

  const defaultMatId = materiais[0].id;

  // Sanitize pieces
  const rawPecas = Array.isArray(raw.pecas) ? raw.pecas : [];
  const pieceIds = new Set<string>();
  const pecas: PecaModelo[] = [];

  for (let i = 0; i < rawPecas.length && pecas.length < 140; i++) {
    const p = (rawPecas[i] || {}) as Record<string, unknown>;
    let id = slugifyId(p.id, `peca_${i + 1}`);
    if (pieceIds.has(id)) id = `${id}_${i + 1}`;
    pieceIds.add(id);

    const tipoPrimitiva: TipoPrimitiva = ALLOWED_PRIMITIVAS.has(p.tipo_primitiva as TipoPrimitiva)
      ? (p.tipo_primitiva as TipoPrimitiva)
      : 'box';

    const funcao: FuncaoPeca = ALLOWED_FUNCOES.has(p.funcao as FuncaoPeca)
      ? (p.funcao as FuncaoPeca)
      : 'estrutural';

    const dims = safeVec3(p.dimensoes_m, [1, 1, 1], 0.02, 120);
    const pos = safeVec3(p.posicao_m, [0, dims[1] * 0.5, 0], -120, 120);
    const rot = safeVec3(p.rotacao_deg, [0, 0, 0], -360, 360);
    const pivo = safeVec3(p.pivo_local, [0, 0, 0], -60, 60);

    const matId =
      typeof p.material_id === 'string' && matIds.has(p.material_id) ? p.material_id : defaultMatId;

    const rawArt = (p.articulacao || {}) as Record<string, unknown>;
    const artTipo: TipoArticulacao = ALLOWED_ARTICULACOES.has(rawArt.tipo as TipoArticulacao)
      ? (rawArt.tipo as TipoArticulacao)
      : 'fixa';
    const artEixo = rawArt.eixo === 'x' || rawArt.eixo === 'y' || rawArt.eixo === 'z' ? rawArt.eixo : 'y';

    const rawEnc = p.encaixe && typeof p.encaixe === 'object' ? (p.encaixe as Record<string, unknown>) : null;
    let encaixe: EncaixePeca | undefined;
    if (rawEnc && typeof rawEnc.alvo_id === 'string' && rawEnc.alvo_id.trim()) {
      const face: FaceEncaixe = ALLOWED_FACES_ENCAIXE.has(rawEnc.face as FaceEncaixe)
        ? (rawEnc.face as FaceEncaixe)
        : 'topo';
      const modo: ModoEncaixe | undefined = ALLOWED_MODOS_ENCAIXE.has(rawEnc.modo as ModoEncaixe)
        ? (rawEnc.modo as ModoEncaixe)
        : undefined;
      encaixe = {
        alvo_id: slugifyId(rawEnc.alvo_id, ''),
        face,
        ...(Array.isArray(rawEnc.offset_m) && rawEnc.offset_m.length >= 3
          ? { offset_m: safeVec3(rawEnc.offset_m, [0, 0, 0], -60, 60) }
          : {}),
        ...(modo ? { modo } : {}),
        ...(typeof rawEnc.orientar_frente === 'boolean' ? { orientar_frente: rawEnc.orientar_frente } : {}),
      };
    }

    pecas.push({
      id,
      parent_id: typeof p.parent_id === 'string' && p.parent_id.trim() ? slugifyId(p.parent_id, 'root') : 'root',
      tipo_primitiva: tipoPrimitiva,
      funcao,
      posicao_m: pos,
      rotacao_deg: rot,
      dimensoes_m: dims,
      pivo_local: pivo,
      material_id: matId,
      articulacao: {
        tipo: artTipo,
        eixo: artEixo,
        min: Number(clampNum(rawArt.min, -360, 360, 0).toFixed(2)),
        max: Number(clampNum(rawArt.max, -360, 360, artTipo === 'fixa' ? 0 : 90).toFixed(2)),
        label:
          typeof rawArt.label === 'string' && rawArt.label.trim()
            ? rawArt.label.trim().slice(0, 48)
            : artTipo === 'fixa'
              ? 'Fixa'
              : `Mover ${id}`,
      },
      ...(encaixe && encaixe.alvo_id ? { encaixe } : {}),
    });
  }

  // Ensure every parent_id and encaixe.alvo_id references an existing piece, breaking self-loops
  for (const p of pecas) {
    if (p.parent_id !== 'root' && (!pieceIds.has(p.parent_id) || p.parent_id === p.id)) {
      p.parent_id = 'root';
    }
    if (p.encaixe && (!pieceIds.has(p.encaixe.alvo_id) || p.encaixe.alvo_id === p.id)) {
      delete p.encaixe;
    }
  }

  // Ensure at least one piece exists
  if (pecas.length === 0) {
    pecas.push({
      id: 'base_estrutural',
      parent_id: 'root',
      tipo_primitiva: 'box',
      funcao: 'estrutural',
      posicao_m: [0, 0.5, 0],
      rotacao_deg: [0, 0, 0],
      dimensoes_m: [2, 1, 2],
      pivo_local: [0, 0, 0],
      material_id: defaultMatId,
      articulacao: { tipo: 'fixa', eixo: 'y', min: 0, max: 0, label: 'Fixa' },
    });
    pieceIds.add('base_estrutural');
  }

  // Sanitize decals
  const rawDecals = Array.isArray(raw.decals) ? raw.decals : [];
  const decals: DecalModelo[] = [];
  for (let i = 0; i < rawDecals.length && decals.length < 16; i++) {
    const d = (rawDecals[i] || {}) as Record<string, unknown>;
    const alvo = slugifyId(d.alvo_peca_id, pecas[0].id);
    const tipo: DecalTipo = ALLOWED_DECAL_TIPOS.has(d.tipo as DecalTipo)
      ? (d.tipo as DecalTipo)
      : 'numeracao';
    decals.push({
      id: slugifyId(d.id, `decal_${i + 1}`),
      alvo_peca_id: pieceIds.has(alvo) ? alvo : pecas[0].id,
      tipo,
      texto_ou_descricao:
        typeof d.texto_ou_descricao === 'string' && d.texto_ou_descricao.trim()
          ? d.texto_ou_descricao.trim().slice(0, 60)
          : 'FORJA-01',
      posicao_local: safeVec3(d.posicao_local, [0, 0, 0.52], -120, 120),
      rotacao_deg: safeVec3(d.rotacao_deg, [0, 0, 0], -360, 360),
      escala: safeVec3(d.escala, [0.8, 0.4, 0.05], 0.05, 40),
    });
  }

  // Estimate overall dimensions if missing
  const rawDims = (raw.dimensoes_totais_m || {}) as Record<string, unknown>;
  const largura_x = Number(clampNum(rawDims.largura_x, 0.2, 200, 4).toFixed(2));
  const altura_y = Number(clampNum(rawDims.altura_y, 0.2, 200, 3).toFixed(2));
  const profundidade_z = Number(clampNum(rawDims.profundidade_z, 0.2, 200, 4).toFixed(2));

  const rawFluxo = (raw.fluxo_e_level_design || {}) as Record<string, unknown>;
  const rawInst = (raw.instrucoes_agentes || {}) as Record<string, unknown>;
  const colSug =
    rawFluxo.colisao_sugerida === 'box' ||
    rawFluxo.colisao_sugerida === 'convex' ||
    rawFluxo.colisao_sugerida === 'trimesh'
      ? rawFluxo.colisao_sugerida
      : 'convex';

  return {
    modelo_id: modeloId,
    titulo,
    categoria,
    estilo_referencia: estiloReferencia,
    dimensoes_totais_m: { largura_x, altura_y, profundidade_z },
    escala_referencia:
      typeof raw.escala_referencia === 'string' && raw.escala_referencia.trim()
        ? raw.escala_referencia.trim().slice(0, 120)
        : 'Escala humana realista (1.75m, porta 2.10m, 1 unidade = 1 metro)',
    materiais,
    decals,
    pecas,
    fluxo_e_level_design: {
      entradas_saidas: Array.isArray(rawFluxo.entradas_saidas)
        ? rawFluxo.entradas_saidas.map((s) => String(s).slice(0, 100)).slice(0, 8)
        : ['Acesso frontal principal'],
      alinhamento_vertical:
        typeof rawFluxo.alinhamento_vertical === 'string' && rawFluxo.alinhamento_vertical.trim()
          ? rawFluxo.alinhamento_vertical.trim().slice(0, 180)
          : 'Base apoiada exatamente no plano Y = 0.0m.',
      colisao_sugerida: colSug,
    },
    instrucoes_agentes: {
      blender_python:
        typeof rawInst.blender_python === 'string' && rawInst.blender_python.trim()
          ? rawInst.blender_python.trim().slice(0, 500)
          : 'Montar cada peça preservando nomes de nós, hierarquia parent_id e pivôs locais antes de aplicar bevels.',
      godot_4:
        typeof rawInst.godot_4 === 'string' && rawInst.godot_4.trim()
          ? rawInst.godot_4.trim().slice(0, 500)
          : 'Importar GLB na Godot 4.x, gerar colisão nos nós estruturais e animar nós articulados via AnimationPlayer.',
      ia_pura_prompt:
        typeof rawInst.ia_pura_prompt === 'string' && rawInst.ia_pura_prompt.trim()
          ? rawInst.ia_pura_prompt.trim().slice(0, 500)
          : prompt.slice(0, 480),
    },
  };
}

const MODELO_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    modelo_id: { type: 'string' },
    titulo: { type: 'string' },
    categoria: {
      type: 'string',
      enum: ['veiculo', 'arquitetura', 'ponte_modular', 'prop', 'arma', 'vegetacao', 'cenario'],
    },
    estilo_referencia: { type: 'string' },
    dimensoes_totais_m: {
      type: 'object',
      properties: {
        largura_x: { type: 'number' },
        altura_y: { type: 'number' },
        profundidade_z: { type: 'number' },
      },
      required: ['largura_x', 'altura_y', 'profundidade_z'],
    },
    escala_referencia: { type: 'string' },
    materiais: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          nome: { type: 'string' },
          descricao_textura: { type: 'string' },
          cor_base_hex: { type: 'string' },
          roughness: { type: 'number' },
          metalness: { type: 'number' },
          emissive_hex: { type: 'string' },
          emissive_strength: { type: 'number' },
          padrao_procedural: {
            type: 'string',
            enum: [
              'concrete',
              'asphalt',
              'wood',
              'metal_painted',
              'metal_clean',
              'metal_rusted',
              'military_olive',
              'stone_medieval',
              'glass',
              'rubber',
              'fabric',
              'plaster',
            ],
          },
        },
        required: [
          'id',
          'nome',
          'descricao_textura',
          'cor_base_hex',
          'roughness',
          'metalness',
          'emissive_hex',
          'emissive_strength',
          'padrao_procedural',
        ],
      },
    },
    decals: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          alvo_peca_id: { type: 'string' },
          tipo: {
            type: 'string',
            enum: ['logo', 'pintura', 'pichacao', 'emblema', 'numeracao', 'placa'],
          },
          texto_ou_descricao: { type: 'string' },
          posicao_local: { type: 'array', items: { type: 'number' } },
          rotacao_deg: { type: 'array', items: { type: 'number' } },
          escala: { type: 'array', items: { type: 'number' } },
        },
        required: [
          'id',
          'alvo_peca_id',
          'tipo',
          'texto_ou_descricao',
          'posicao_local',
          'rotacao_deg',
          'escala',
        ],
      },
    },
    pecas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          parent_id: { type: 'string' },
          tipo_primitiva: {
            type: 'string',
            enum: ['box', 'cylinder', 'cone', 'sphere', 'arch', 'extrude', 'torus', 'plane', 'lathe', 'prism'],
          },
          funcao: {
            type: 'string',
            enum: ['estrutural', 'interior', 'articulada', 'vidro', 'emissivo', 'ornamento', 'acessorio'],
          },
          posicao_m: { type: 'array', items: { type: 'number' } },
          rotacao_deg: { type: 'array', items: { type: 'number' } },
          dimensoes_m: { type: 'array', items: { type: 'number' } },
          pivo_local: { type: 'array', items: { type: 'number' } },
          material_id: { type: 'string' },
          encaixe: {
            type: 'object',
            properties: {
              alvo_id: { type: 'string' },
              face: {
                type: 'string',
                enum: [
                  'topo',
                  'base',
                  'frente',
                  'tras',
                  'esquerda',
                  'direita',
                  'interno_esq',
                  'interno_dir',
                  'interno_frente',
                  'interno_tras',
                  'centro',
                ],
              },
              offset_m: { type: 'array', items: { type: 'number' } },
              modo: { type: 'string', enum: ['encostar', 'embutir', 'centralizar'] },
              orientar_frente: { type: 'boolean' },
            },
            required: ['alvo_id', 'face'],
          },
          articulacao: {
            type: 'object',
            properties: {
              tipo: {
                type: 'string',
                enum: ['fixa', 'rotacao_dobradica', 'deslizante', 'roda'],
              },
              eixo: { type: 'string', enum: ['x', 'y', 'z'] },
              min: { type: 'number' },
              max: { type: 'number' },
              label: { type: 'string' },
            },
            required: ['tipo', 'eixo', 'min', 'max', 'label'],
          },
        },
        required: [
          'id',
          'parent_id',
          'tipo_primitiva',
          'funcao',
          'posicao_m',
          'rotacao_deg',
          'dimensoes_m',
          'material_id',
        ],
      },
    },
    fluxo_e_level_design: {
      type: 'object',
      properties: {
        entradas_saidas: { type: 'array', items: { type: 'string' } },
        alinhamento_vertical: { type: 'string' },
        colisao_sugerida: { type: 'string', enum: ['box', 'convex', 'trimesh'] },
      },
      required: ['entradas_saidas', 'alinhamento_vertical', 'colisao_sugerida'],
    },
    instrucoes_agentes: {
      type: 'object',
      properties: {
        blender_python: { type: 'string' },
        godot_4: { type: 'string' },
        ia_pura_prompt: { type: 'string' },
      },
      required: ['blender_python', 'godot_4', 'ia_pura_prompt'],
    },
  },
  required: [
    'modelo_id',
    'titulo',
    'categoria',
    'estilo_referencia',
    'dimensoes_totais_m',
    'escala_referencia',
    'materiais',
    'decals',
    'pecas',
    'fluxo_e_level_design',
    'instrucoes_agentes',
  ],
};

const CORE_ENGINEERING_RULES = `REGRAS DE ENGENHARIA 3D & ARQUITETURA PARAMÉTRICA POR PONTOS DE CONEXÃO (CRÍTICAS):
0. MODELAGEM CONECTADA — NUNCA MODELE COMO PEÇAS SOLTAS!
   - TODA peça apoiada, encostada ou montada em outra peça DEVE declarar o campo "encaixe": { "alvo_id", "face", "modo"?, "orientar_frente"?, "offset_m"? }.
   - O motor de montagem resolve todos os "encaixe" em ordem topológica (anfitrião antes do dependente) com erro 0.000m ANTES da renderização 3D!
   - Exemplos obrigatórios de uso de "encaixe":
     * Paredes/pilares/móveis sobre piso ou laje: { "alvo_id": "laje_terreo", "face": "topo" }
     * Telhado assentado sobre paredes: { "alvo_id": "parede_norte", "face": "topo" } (ou "modo": "centralizar" sobre um bloco único)
     * Arco de varanda sobre pilar: { "alvo_id": "pilar_1", "face": "topo" }
     * Estante/armário/guarda-roupa/cama encostada na parede ESQUERDA olhando para dentro do cômodo: { "alvo_id": "parede_esq", "face": "interno_esq", "orientar_frente": true }
     * Estante/armário encostado na parede DIREITA olhando para dentro do cômodo: { "alvo_id": "parede_dir", "face": "interno_dir", "orientar_frente": true }
     * Estante/armário na parede FRONTAL (+Z) ou TRASEIRA (-Z): use "interno_frente" ou "interno_tras" com "orientar_frente": true!
     * Retrovisor/farol/lanterna montado em coluna ou carroceria: { "alvo_id": "coluna_a_esq", "face": "esquerda" } ou { "alvo_id": "frente_carroceria", "face": "frente" }
     * Janela ou porta embutida na parede: { "alvo_id": "parede_frente", "face": "centro", "modo": "embutir" }
     * Lustre/candelabro pendurado no teto: { "alvo_id": "laje_1_andar", "face": "base" }
   - OMITA "articulacao" e "pivo_local" em peças fixas (envie-os APENAS em portas, janelas móveis, rodas, tampas ou peças realmente articuladas — isso economiza tokens e evita truncamento!).
1. Sistema de coordenadas & Eixo Frontal: Y-UP (Three.js/Godot). O solo é Y = 0.00m.
   - Para QUALQUER peça prismática/caixa de altura H apoiada em uma superfície de cota Y_base, o centro dela DEVE ser: posicao_m.y = Y_base + H/2.
   - Rodas de raio R apoiadas no solo têm posicao_m.y = R (para tocar exatamente Y = 0.00m), sempre em pares simétricos esquerdo/direito (±X com mesma cota Y e Z) e diâmetro realista (0.85m–1.05m para ônibus/caminhões, 0.65m–0.78m para carros/Jeeps).
   - Em construções com laje/terraço de espessura T (ex.: 0.20m), a laje tem posicao_m.y = T/2 (topo em Y = T), as paredes do térreo de pé-direito H0 começam em Y = T (centro Y = T + H0/2, topo em Y = T + H0), a laje do 1º andar (espessura T1) apoia em Y = T + H0 (centro Y = T + H0 + T1/2, topo em Y = Y_piso1), e as paredes/móveis do 1º andar apoiam EXATAMENTE em Y_piso1!
2. CONVENÇÃO DIRECIONAL DE VEÍCULOS & CABINE (ZERO VOLANTE OU BANCO AO CONTRÁRIO!):
   - Todo veículo aponta sua FRENTE para +Z (faróis, grade frontal, capô, para-brisa e painel em +Z; lanternas, traseira e estepe em -Z).
   - BANCOS ("assento_motorista", "assento_*", "banco_*"): o encosto fica em -Z local e o ocupante olha para +Z local. Use rotacao_deg: [0, 0, 0] para bancos virados para a frente (+Z).
   - VOLANTE ("volante_*"): no motor 3D, o eixo +Z local é a COLUNA DE DIREÇÃO que desce para frente entrando no painel, e -Z local é a buzina voltada para o motorista. Portanto, para veículo apontando +Z, use SEMPRE rotacao_deg: [36, 0, 0] (entre [30, 0, 0] e [48, 0, 0] — NUNCA negativo no eixo X e NUNCA rotacao Y=180!). Posicione o volante 0.55m à frente (+Z) do "assento_motorista" e encostado no painel.
3. TOPOLOGIA OBRIGATÓRIA DE ESCADAS (ZERO ESCADA NA PAREDE OU TERMINANDO EM BURACO!):
   - Para escadas ("escada_*" / "escadaria_*"), use box reto (rotacao_deg: [0, Y_deg, 0]) com dimensoes_m = [largura, altura_total_subida, comprimento_horizontal] — o motor gera os degraus individuais, espelhos, balaústres e corrimãos automaticamente!
   - SENTIDO EXATO DA SUBIDA: com rotacao_deg: [0, 0, 0], o PÉ INFERIOR (entrada, minY) fica em +Z e a CHEGADA SUPERIOR (saída, maxY) fica em -Z!
     * rotacao_deg: [0, 0, 0] → sobe para -Z (entra em +Z, sai em -Z)
     * rotacao_deg: [0, 180, 0] → sobe para +Z (entra em -Z, sai em +Z)
     * rotacao_deg: [0, 90, 0] → sobe para -X (entra em +X, sai em -X)
     * rotacao_deg: [0, -90, 0] → sobe para +X (entra em -X, sai em +X)
   - REGRA DO PATAMAR DE CHEGADA (ZERO BURACO!): na direção da chegada superior (a 0.10m até 1.20m à frente do último degrau), DEVE existir piso/laje/patamar sólido com maxY = topo da escada (st.maxY) e pelo menos 1.00m LIVRE de qualquer parede, viga ou mobília!
   - REGRA DO PÉ DE ENTRADA: na direção da entrada inferior, DEVE haver piso em st.minY e pelo menos 0.90m livres de paredes ou móveis!
   - REGRA DO POÇO ABERTO (HEADROOM): a laje do andar superior DEVE ser dividida em 2 ou 3 blocos ao redor da escada para deixar o retângulo X/Z da escada 100% ABERTO (nunca cubra o vão da escada com laje sólida nem coloque camas/móveis no vão!).
4. CONECTIVIDADE FÍSICA TOTAL (ZERO PEÇAS FLUTUANTES!):
   - TODA peça acima do solo (minY > 0.14m) DEVE encostar fisicamente (vão <= 0.04m) na estrutura principal ou possuir haste/suporte/coluna conectando-a!
   - Espelhos retrovisores, luminárias, antenas, faróis, placas, ar-condicionado de teto, varandas e escadas NUNCA podem ficar soltos no ar. Para espelhos retrovisores, use encaixe na coluna A ou crie a peça de haste ("haste_retrovisor_esq" / "haste_retrovisor_dir") ligando a carroceria ao espelho!
   - Em veículos (ônibus, vans, carros, trens) e fachadas envidraçadas: SEMPRE crie colunas estruturais opacas nos 4 cantos ("coluna_a_esq", "coluna_a_dir", "coluna_traseira_esq", "coluna_traseira_dir") e montantes intermediários entre janelas ligando a carroceria inferior até a base do teto! NUNCA deixe o teto flutuando sobre vidro sem colunas!
5. Hierarquia & Coordenadas:
   - PREFIRA parent_id = "root" com coordenadas mundiais exatas (em metros) + campo "encaixe" para paredes, lajes, carrocerias, colunas, telhados, escadas, arcos, pilares e mobília fixa — isso elimina 100% os erros de soma dupla!
   - Use parent_id = "<id_do_pai>" SOMENTE quando uma peça articulada (porta, janela, roda, tampa) precisa mover junto com o pai, lembrando que posicao_m do filho é RELATIVA ao centro do pai.
6. TELHADOS ASSENTADOS COM PRECISÃO ZERO-GAP (ZERO TELHADO VOANDO!):
   - Telhado de 2 águas: use tipo_primitiva = "prism" (base larga em X, altura dy, cumeeira ao longo de Z; rotacione rotacao_deg: [0, 90, 0] se a cumeeira for ao longo de X).
   - Telhado de 4 águas (piramidal/quadrilátero): use tipo_primitiva = "cone" com ID contendo "telhado_4_aguas" ou "piramide" e dimensoes_m = [largura_total_com_beiral, altura_cumeeira, profundidade_total_com_beiral].
   - ENCAIXE OBRIGATÓRIO: declare "encaixe": { "alvo_id": "<parede_apoio>", "face": "topo" } para garantir que minY do telhado = maxY exato das paredes, centralizado nas paredes + beiral, NUNCA voando e NUNCA invadindo paredes/janelas de um andar superior!
7. ARCOS ARQUITETÔNICOS E PILARES:
   - Em varandas, loggias, sacadas e pórticos: pilares usam "encaixe" no topo da laje e arcos (tipo_primitiva = "arch", altura 0.65m–1.00m) usam "encaixe" no topo dos pilares!
8. INTERIORES & IDs Semânticos (Montador Procedural Automático de Alto Detalhe):
   - Marque pisos internos, escadas internas, camas, móveis, bancos, painel, volante e assentos com funcao: "interior" para o Modo Corte revelar o interior perfeitamente.
   - O motor expande automaticamente peças com esses prefixos em sub-conjuntos multi-malha ricos e adaptados à categoria (veículo vs arquitetura):
     "roda_*", "estepe_*", "retrovisor_*", "escada_*", "escadaria_*", "cama_*", "porta_*", "portao_folha_*", "grade_levadica_*", "janela_*", "janela_veneziana_*", "vitral_*", "rosacea_*", "mesa_*", "cadeira_*", "banco_*", "assento_*", "trono_*", "estante_*", "volante_*", "farol_*", "lareira_*", "candelabro_*", "guarda_corpo_*", "telhado_*", "telhado_4_aguas_*", "coluna_*", "pilar_*", "torre_*", "copa_arvore_*".
9. Materiais PBR & Decals Sem Z-Fighting:
   - Use "metal_painted" para latarias automotivas pintadas, carrocerias limpas e painéis metálicos com verniz.
   - Use "metal_clean" para aço escovado, alumínio, cromados, para-choques metálicos e ferragens limpas.
   - Use "metal_rusted" APENAS quando o pedido exigir ferrugem, sucata ou oxidação visível!
   - Posicione decals EXATAMENTE +0.025m fora da superfície da peça alvo e NUNCA coloque outra peça tampando o decal.`;

type AuditPassFocus = 'math_fix' | 'fidelity_and_framing' | 'final_polish';

async function runAuditCorrectionCycle(params: {
  ai: GoogleGenAI;
  originalPrompt: string;
  currentModelo: ModeloJson;
  cycle: number;
  totalCycles: number;
  mathIssuesText: string;
  focus: AuditPassFocus;
  lod: LodNivel;
}): Promise<ModeloJson> {
  const focusInstructions =
    params.focus === 'math_fix'
      ? `FOCO DESTE CICLO (CORREÇÃO TOPOLÓGICA, ENCAIXES & CONECTIVIDADE):
- Elimine 100% das incoerências listadas acima:
  1. ESCADAS: corrija STAIR_ENDS_IN_WALL (afaste/gire escada para 1.0m de saída livre), STAIR_TOP_NO_FLOOR_HOLE (estenda a laje/patamar na chegada sem buraco!), STAIR_REVERSED_DIRECTION (gire 180°), STAIR_HEADROOM_BLOCKED (divida a laje superior abrindo o poço da escada).
  2. VEÍCULOS: corrija STEERING_WHEEL_BACKWARDS (use rotacao_deg positiva [36, 0, 0] para frente +Z), STEERING_WHEEL_MISPLACED e SEAT_FACING_WRONG_WAY.
  3. TELHADOS & CONECTIVIDADE: assente todo telhado flutuante (ROOF_FLOATING / ROOF_MISALIGNED_OVER_WALLS) exatamente em minY = maxY das paredes, reconecte peças flutuantes com hastes/colunas, adicione colunas de canto, corrija rodas e tire decals de trás de peças sólidas.`
      : params.focus === 'fidelity_and_framing'
        ? `FOCO DESTE CICLO (CRÍTICA DE ENGENHARIA, TOPOLOGIA & FIDELIDADE AO PROMPT):
- Compare cada item do pedido original do usuário contra o JSON atual com rigor de Engenheiro 3D e Arquiteto:
  1. TODA peça pedida (pilares A/B/C/D, molduras de janelas, portas apoiadas no piso, hastes de retrovisores, volante orientado para o motorista com coluna no painel, escadas com saída desobstruída sobre piso sólido e vão aberto na laje superior, telhados assentados sem folga, móveis sem colisões) está fisicamente coerente?
  2. As superfícies externas estão fechadas sem buracos nem peças internas varando para fora?
  3. Os materiais usam "metal_painted"/"metal_clean" para superfícies pintadas/limpas (e nunca ferrugem indesejada) e cores/roughness fiéis ao pedido?
  4. Os decals estão legíveis, dimensionados para caber na face alvo e sem nenhuma peça obstruindo?
- Faça todas as correções estruturais e de fidelidade necessárias mantendo 0 colisões, 0 telhados voando, 0 escadas bloqueadas e 0 peças flutuantes.`
        : `FOCO DESTE CICLO (REFINAMENTO FINAL DE PRECISÃO, ORIENTAÇÃO & SIMETRIA):
- Verifique orientação de volantes/bancos/escadas, simetria esquerda/direita de rodas, faróis, retrovisores, janelas e colunas; alinhe cotas Y/X/Z com precisão de 0.01m; garanta nomes semânticos corretos para alto detalhe ("roda_*", "retrovisor_*", "porta_*", "janela_*", "volante_*", "farol_*") e confirme que TODAS as articulações têm pivô local fisicamente correto.`;

  const correctionSystem = `Você é um Auditor Matemático 3D, Arquiteto Sênior e Engenheiro de CAD para Three.js, Blender e Godot 4.x.
Sua tarefa é RECEBER um JSON 3D já gerado + o relatório de auditoria geométrica e DEVOLVER o JSON COMPLETO CORRIGIDO com precisão milimétrica.

${CORE_ENGINEERING_RULES}

REGRAS DO CICLO ${params.cycle}/${params.totalCycles}:
${focusInstructions}
- Confira mentalmente as contas de minX/maxX, minY/maxY e minZ/maxZ de cada peça alterada: minY = posicao_m[1] - dimensoes_m[1]/2 e maxY = posicao_m[1] + dimensoes_m[1]/2.
- Preserve TODAS as peças válidas, materiais e articulações que já estão corretos. NÃO simplifique nem apague detalhes pedidos pelo usuário!
- Responda APENAS com o JSON completo atualizado seguindo o schema.`;

  const userMessage = `CICLO DE CHECAGEM E AJUSTE 3D ${params.cycle}/${params.totalCycles} (LOD: ${params.lod.toUpperCase()})

PEDIDO ORIGINAL DO USUÁRIO:
"""
${params.originalPrompt.slice(0, 10000)}
"""

RELATÓRIO DA AUDITORIA GEOMÉTRICA AUTOMÁTICA:
${params.mathIssuesText}

JSON ATUAL A AUDITAR E CORRIGIR:
${JSON.stringify(compactModeloForPrompt(params.currentModelo))}`;

  const interaction = await params.ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: correctionSystem,
    input: userMessage,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: MODELO_RESPONSE_SCHEMA,
    } as never,
    generation_config: {
      max_output_tokens: 65536,
      thinking_level: 'medium',
    },
    store: false,
  });

  const text = extractTextOutput(
    interaction as { output_text?: string; outputs?: Array<{ type?: string; text?: string }> },
  );
  const parsed = parseJsonStrict(text);
  return autoRepairModeloMath(
    sanitizeModeloJson(parsed, params.originalPrompt || params.currentModelo.titulo),
  );
}

export async function generateModelWithGemini(params: {
  prompt: string;
  lod: LodNivel;
  auditCycles?: number;
  referenceImageDataUrl?: string;
  onProgress?: (progress: ForjaJobProgress) => void;
}): Promise<{ modelo: ModeloJson; auditReport: AuditReport }> {
  const ai = getGeminiClient();

  // If user leaves 0 (or undefined), default strictly to 3 cycles as requested!
  const requestedCycles =
    typeof params.auditCycles === 'number' && Number.isFinite(params.auditCycles)
      ? Math.max(0, Math.min(6, Math.round(params.auditCycles)))
      : 0;
  const effectiveCycles = requestedCycles === 0 ? 3 : requestedCycles;

  const pieceCountGuide =
    params.lod === 'low'
      ? '18 a 28 peças principais (blocagem limpa e matematicamente encaixada)'
      : params.lod === 'mid'
        ? '34 a 58 peças detalhadas com estrutura fechada, colunas de canto, lajes/assoalho, aberturas, elementos articulados e decals'
        : '55 a 95 peças de alto detalhe incluindo estrutura externa fechada com colunas A/B/C/D ou paredes completas, lajes por pavimento, telhados sem sobreposição, arcos/pilares encaixados, suportes/hastes em todo acessório externo, interior completo navegável/mobiliado sem colisões, emissivos, articulações com pivô real e decals sem obstrução';

  params.onProgress?.({
    stage: 'generating_json',
    message: 'Etapa 1: Convertendo descrição em dicionário JSON 3D detalhado...',
    currentCycle: 0,
    totalCycles: effectiveCycles,
    issuesFound: 0,
  });

  const systemInstruction = `Você é um Engenheiro Mecânico, Arquiteto Sênior e Level Designer Técnico para Three.js, Blender e Godot 4.x.
Sua missão é converter QUALQUER descrição (até 10.000 caracteres), imagem de referência ou ambas em um dicionário JSON 3D completo, preciso e matematicamente coerente, com medidas exatas em metros, posições de encaixe, conectividade física real (ZERO peças flutuando no ar), texturas PBR coerentes e hierarquia limpa.

${CORE_ENGINEERING_RULES}

Quantidade de peças para o nível de detalhe escolhido (${params.lod}): gere entre ${pieceCountGuide}.
Responda APENAS com o JSON válido seguindo o schema.`;

  const cleanPrompt = params.prompt.trim().slice(0, 10000);
  const hasImage = Boolean(params.referenceImageDataUrl);
  const userText = cleanPrompt
    ? `Converta o seguinte briefing em um dicionário JSON 3D completo e matematicamente exato${hasImage ? ', usando a imagem de referência anexada como guia fiel de silhueta, proporções, telhados e materiais' : ''}:
"""
${cleanPrompt}
"""

Nível de detalhe (LOD): ${params.lod.toUpperCase()} (${pieceCountGuide}).
Calcule rigorosamente as cotas X, Y, Z de cada peça para que TODAS encaixem fisicamente sem flutuar, sem afundar, sem atravessar paredes/decals e com colunas estruturais completas sustentando tetos/coberturas.`
    : `Analise cuidadosamente a imagem de referência anexada e construa o dicionário JSON 3D completo (exterior fiel e interior navegável/mobiliado com funcao: "interior" quando for edificação ou veículo).
Nível de detalhe (LOD): ${params.lod.toUpperCase()} (${pieceCountGuide}).
Garanta encaixe matemático exato em metros, conectividade física sem peças flutuando, colunas de sustentação, lajes por pavimento e materiais PBR fiéis.`;

  const inputParts: Array<Record<string, unknown>> = [{ type: 'text', text: userText }];
  if (params.referenceImageDataUrl) {
    const parsed = parseDataUrl(params.referenceImageDataUrl);
    if (parsed) {
      inputParts.push({
        type: 'image',
        data: parsed.data,
        mime_type: parsed.mimeType,
      });
    }
  }

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input: inputParts.length === 1 ? userText : (inputParts as never),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: MODELO_RESPONSE_SCHEMA,
    } as never,
    generation_config: {
      max_output_tokens: 65536,
      thinking_level: 'medium',
    },
    store: false,
  });

  const text = extractTextOutput(
    interaction as { output_text?: string; outputs?: Array<{ type?: string; text?: string }> },
  );
  const parsed = parseJsonStrict(text);
  let currentModelo = autoRepairModeloMath(
    sanitizeModeloJson(parsed, cleanPrompt || 'Modelo gerado a partir de imagem de referência'),
  );

  // =========================================================================
  // STAGE 2: MULTI-CYCLE MATHEMATICAL, CONNECTIVITY & FIDELITY AUDIT LOOP
  // =========================================================================
  let currentIssues = auditModeloMath(currentModelo);
  const initialIssueCount = currentIssues.length;
  const history: AuditCycleSummary[] = [];
  let cyclesExecuted = 0;
  let fidelityPassDone = false;
  let polishPassDone = false;

  for (let cycle = 1; cycle <= effectiveCycles; cycle++) {
    const criticalCount = currentIssues.filter((i) => i.severity === 'critical').length;

    // Determine focus for this cycle:
    // - Always fix deterministic math/connectivity/pillar/decal issues first!
    // - Once math is clean, run a dedicated Engineering Fidelity & Framing Critic pass!
    // - If user asked for >= 4 cycles, also run a Final Precision & Symmetry Polish pass before allowing early exit.
    let focus: AuditPassFocus;
    if (currentIssues.length > 0) {
      focus = 'math_fix';
    } else if (!fidelityPassDone) {
      focus = 'fidelity_and_framing';
    } else if (effectiveCycles >= 4 && !polishPassDone) {
      focus = 'final_polish';
    } else {
      history.push({
        cycle,
        issuesBefore: 0,
        criticalBefore: 0,
        summary: 'Auditoria matemática, conectividade e fidelidade 100% aprovadas; encerrando ciclos antecipadamente.',
      });
      break;
    }

    const stageLabel =
      focus === 'math_fix'
        ? `Ciclo ${cycle}/${effectiveCycles}: ${currentIssues.length} incoerência(s) geométrica(s) — corrigindo encaixes, colunas e conectividade...`
        : focus === 'fidelity_and_framing'
          ? `Ciclo ${cycle}/${effectiveCycles}: Auditoria crítica de fidelidade ao prompt, pilares, molduras e proporções...`
          : `Ciclo ${cycle}/${effectiveCycles}: Polimento final de simetria, alinhamento e detalhes PBR...`;

    params.onProgress?.({
      stage: 'auditing',
      message: stageLabel,
      currentCycle: cycle,
      totalCycles: effectiveCycles,
      issuesFound: currentIssues.length,
    });

    const mathIssuesText =
      currentIssues.length > 0
        ? currentIssues
            .map(
              (iss, idx) =>
                `${idx + 1}. [${iss.severity.toUpperCase()} - ${iss.code}] Peças: ${iss.pieceIds.join(', ')}\n   Problema: ${iss.message}\n   Correção matemática sugerida: ${iss.suggestion}`,
            )
            .join('\n')
        : 'Auditoria AABB básica zerada — execute revisão crítica profunda de fidelidade ao prompt, fechamento estrutural (colunas, molduras, suportes), limpeza de peças estranhas/sobrando, materiais PBR e legibilidade de decals.';

    try {
      const candidate = await runAuditCorrectionCycle({
        ai,
        originalPrompt: cleanPrompt || 'Modelo baseado em imagem de referência',
        currentModelo,
        cycle,
        totalCycles: effectiveCycles,
        mathIssuesText,
        focus,
        lod: params.lod,
      });

      const nextIssues = auditModeloMath(candidate);
      const nextCritical = nextIssues.filter((i) => i.severity === 'critical').length;

      const pieceRetentionOk = candidate.pecas.length >= Math.max(4, Math.floor(currentModelo.pecas.length * 0.7));
      const improvedOrAcceptable =
        pieceRetentionOk &&
        (focus !== 'math_fix'
          ? nextCritical === 0 && nextIssues.length <= 2
          : nextCritical < criticalCount ||
            (nextCritical === criticalCount && nextIssues.length <= currentIssues.length));

      if (improvedOrAcceptable) {
        const focusTag =
          focus === 'math_fix'
            ? 'Correção matemática'
            : focus === 'fidelity_and_framing'
              ? 'Crítica de fidelidade/estrutura'
              : 'Polimento final';
        history.push({
          cycle,
          issuesBefore: currentIssues.length,
          criticalBefore: criticalCount,
          summary: `${focusTag}: ${currentIssues.length} → ${nextIssues.length} ocorrência(s) (${candidate.pecas.length} peças).`,
        });
        currentModelo = candidate;
        currentIssues = nextIssues;
        if (focus === 'fidelity_and_framing') fidelityPassDone = true;
        if (focus === 'final_polish') polishPassDone = true;
      } else {
        history.push({
          cycle,
          issuesBefore: currentIssues.length,
          criticalBefore: criticalCount,
          summary: `Revisão ${cycle} descartada por introduzir conflitos (${nextIssues.length} vs ${currentIssues.length}); mantendo versão anterior.`,
        });
        if (focus === 'fidelity_and_framing') fidelityPassDone = true;
        if (focus === 'final_polish') polishPassDone = true;
      }
      cyclesExecuted = cycle;
    } catch (err) {
      history.push({
        cycle,
        issuesBefore: currentIssues.length,
        criticalBefore: criticalCount,
        summary: `Ciclo ${cycle} interrompido (${err instanceof Error ? err.message : 'erro transitório'}); mantendo melhor versão validada.`,
      });
      cyclesExecuted = cycle;
      break;
    }
  }

  params.onProgress?.({
    stage: 'finalizing',
    message: `Finalizando geometria 3D (${currentModelo.pecas.length} peças)...`,
    currentCycle: cyclesExecuted,
    totalCycles: effectiveCycles,
    issuesFound: currentIssues.length,
  });

  const finalModelo = autoRepairModeloMath(currentModelo);
  const finalIssues = auditModeloMath(finalModelo);
  const auditReport: AuditReport = {
    cyclesRequested: effectiveCycles,
    cyclesExecuted,
    initialIssueCount,
    finalIssueCount: finalIssues.length,
    finalCriticalCount: finalIssues.filter((i) => i.severity === 'critical').length,
    issues: finalIssues,
    history,
  };

  return { modelo: finalModelo, auditReport };
}

/**
 * Post-generation Fine-Tuning: applies user-requested edits (e.g., fix crooked roof,
 * add missing slab, raise ceiling height, improve door texture, add hubcaps/detailed steering wheel)
 * directly to the current MODELO.JSON, followed by mathematical validation.
 */
export async function adjustModelWithGemini(params: {
  currentModelo: ModeloJson;
  adjustmentPrompt: string;
  lod: LodNivel;
  auditCycles?: number;
  referenceImageDataUrl?: string;
  onProgress?: (progress: ForjaJobProgress) => void;
}): Promise<{ modelo: ModeloJson; auditReport: AuditReport }> {
  const ai = getGeminiClient();
  const cleanAdj = params.adjustmentPrompt.trim().slice(0, 5000);
  const verifyCycles =
    typeof params.auditCycles === 'number' && Number.isFinite(params.auditCycles)
      ? Math.max(0, Math.min(4, Math.round(params.auditCycles)))
      : 1;

  params.onProgress?.({
    stage: 'adjusting',
    message: 'Aplicando ajuste fino solicitado no dicionário JSON 3D...',
    currentCycle: 0,
    totalCycles: verifyCycles,
    issuesFound: 0,
  });

  const existingIssues = auditModeloMath(params.currentModelo);
  const issuesNote =
    existingIssues.length > 0
      ? `\nINCOERÊNCIAS MATEMÁTICAS EXISTENTES NO MODELO ATUAL (aproveite para corrigir se relacionadas ao pedido):\n${existingIssues
          .slice(0, 10)
          .map((i, idx) => `${idx + 1}. [${i.code}] ${i.message} -> ${i.suggestion}`)
          .join('\n')}`
      : '';

  const systemInstruction = `Você é um Engenheiro 3D, Arquiteto Sênior e Artista Técnico especialista em edição cirúrgica de modelos 3D JSON (Three.js / Blender / Godot 4.x).
Você receberá um MODELO.JSON existente e uma solicitação de AJUSTE FINO do usuário (por exemplo: arrumar telhado torto, adicionar laje faltante, aumentar pé-direito, melhorar textura/cor/roughness da porta, adicionar calotas/parafusos nas rodas, detalhar volante, mover cama/móvel fora da escada, adicionar janelas/venezianas, etc.).

${CORE_ENGINEERING_RULES}

REGRAS DO AJUSTE FINO:
1. Aplique COM PRECISÃO TOTAL tudo o que o usuário pediu (seja geometria, dimensões, altura de pé-direito, adição de peças/lajes/acessórios, renomeação para IDs semânticos de alto detalhe como "roda_*", "volante_*", "janela_veneziana_*", "telhado_4_aguas_*", ou melhoria de materiais/texturas PBR).
2. Se o usuário pedir para aumentar o pé-direito, ajuste proporcionalmente as paredes, a cota Y da laje superior, o andar superior, o telhado e a altura da escada para tudo continuar 100% encaixado sem lacunas nem colisões!
3. PRESERVE integralmente todas as demais peças, materiais e decals que não conflitam com o ajuste pedido.
4. Responda APENAS com o JSON completo atualizado seguindo o schema.`;

  const userText = `PEDIDO DE AJUSTE FINO DO USUÁRIO:
"""
${cleanAdj}
"""
${issuesNote}

MODELO.JSON ATUAL:
${JSON.stringify(compactModeloForPrompt(params.currentModelo))}`;

  const inputParts: Array<Record<string, unknown>> = [{ type: 'text', text: userText }];
  if (params.referenceImageDataUrl) {
    const parsed = parseDataUrl(params.referenceImageDataUrl);
    if (parsed) {
      inputParts.push({
        type: 'image',
        data: parsed.data,
        mime_type: parsed.mimeType,
      });
    }
  }

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input: inputParts.length === 1 ? userText : (inputParts as never),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: MODELO_RESPONSE_SCHEMA,
    } as never,
    generation_config: {
      max_output_tokens: 65536,
      thinking_level: 'medium',
    },
    store: false,
  });

  const text = extractTextOutput(
    interaction as { output_text?: string; outputs?: Array<{ type?: string; text?: string }> },
  );
  const parsed = parseJsonStrict(text);
  let updated = autoRepairModeloMath(
    sanitizeModeloJson(parsed, params.currentModelo.titulo),
  );

  // Preserve custom uploaded textures/refinements on untouched materials if IDs still match
  const prevMatById = new Map(params.currentModelo.materiais.map((m) => [m.id, m]));
  updated = {
    ...updated,
    materiais: updated.materiais.map((m) => {
      const prev = prevMatById.get(m.id);
      if (!prev) return m;
      return {
        ...m,
        customAlbedoUrl: prev.customAlbedoUrl,
        customNormalUrl: prev.customNormalUrl,
        customRoughnessUrl: prev.customRoughnessUrl,
      };
    }),
  };

  let currentIssues = auditModeloMath(updated);
  const initialIssueCount = currentIssues.length;
  const history: AuditCycleSummary[] = [];
  let cyclesExecuted = 0;

  // Run post-adjustment math verification cycle(s) ONLY if issues exist
  for (let cycle = 1; cycle <= verifyCycles; cycle++) {
    if (currentIssues.length === 0) {
      history.push({
        cycle,
        issuesBefore: 0,
        criticalBefore: 0,
        summary: 'Ajuste fino validado matematicamente com 0 conflitos.',
      });
      break;
    }

    params.onProgress?.({
      stage: 'auditing',
      message: `Verificando ajuste fino (${cycle}/${verifyCycles}): corrigindo ${currentIssues.length} incoerência(s)...`,
      currentCycle: cycle,
      totalCycles: verifyCycles,
      issuesFound: currentIssues.length,
    });

    const mathIssuesText = currentIssues
      .map(
        (iss, idx) =>
          `${idx + 1}. [${iss.severity.toUpperCase()} - ${iss.code}] Peças: ${iss.pieceIds.join(', ')}\n   Problema: ${iss.message}\n   Correção sugerida: ${iss.suggestion}`,
      )
      .join('\n');

    try {
      const candidate = await runAuditCorrectionCycle({
        ai,
        originalPrompt: `Ajuste fino aplicado em "${params.currentModelo.titulo}": ${cleanAdj}`,
        currentModelo: updated,
        cycle,
        totalCycles: verifyCycles,
        mathIssuesText,
        focus: 'math_fix',
        lod: params.lod,
      });
      const nextIssues = auditModeloMath(candidate);
      if (nextIssues.length <= currentIssues.length) {
        history.push({
          cycle,
          issuesBefore: currentIssues.length,
          criticalBefore: currentIssues.filter((i) => i.severity === 'critical').length,
          summary: `Pós-ajuste corrigido: ${currentIssues.length} → ${nextIssues.length} ocorrência(s).`,
        });
        updated = candidate;
        currentIssues = nextIssues;
      }
      cyclesExecuted = cycle;
    } catch {
      cyclesExecuted = cycle;
      break;
    }
  }

  const finalModelo = autoRepairModeloMath(updated);
  const finalIssues = auditModeloMath(finalModelo);
  return {
    modelo: finalModelo,
    auditReport: {
      cyclesRequested: verifyCycles,
      cyclesExecuted,
      initialIssueCount,
      finalIssueCount: finalIssues.length,
      finalCriticalCount: finalIssues.filter((i) => i.severity === 'critical').length,
      issues: finalIssues,
      history,
    },
  };
}

const TEXTURE_REFINE_SCHEMA = {
  type: 'object',
  properties: {
    descricao_textura: { type: 'string' },
    cor_base_hex: { type: 'string' },
    accentHex: { type: 'string' },
    roughness: { type: 'number' },
    metalness: { type: 'number' },
    emissive_hex: { type: 'string' },
    emissive_strength: { type: 'number' },
    padrao_procedural: {
      type: 'string',
      enum: [
        'concrete',
        'asphalt',
        'wood',
        'metal_painted',
        'metal_clean',
        'metal_rusted',
        'military_olive',
        'stone_medieval',
        'glass',
        'rubber',
        'fabric',
        'plaster',
      ],
    },
    weathering: { type: 'number' },
    grainScale: { type: 'number' },
  },
  required: [
    'descricao_textura',
    'cor_base_hex',
    'accentHex',
    'roughness',
    'metalness',
    'emissive_hex',
    'emissive_strength',
    'padrao_procedural',
    'weathering',
    'grainScale',
  ],
};

export async function refineTextureWithGemini(params: {
  materialName: string;
  currentDescription: string;
  pattern: PadraoProcedural;
  baseColorHex: string;
  userPrompt?: string;
}): Promise<Partial<MaterialModelo>> {
  const ai = getGeminiClient();

  const prompt = `Você é um Texture Artist PBR sênior para jogos (Godot 4.x / Blender).
Refine e enriqueça o material PBR abaixo para maximizar realismo tátil e legibilidade visual:
- Nome do material: ${params.materialName}
- Descrição atual: ${params.currentDescription}
- Padrão atual: ${params.pattern}
- Cor base atual: ${params.baseColorHex}
- Diretriz adicional do artista: ${params.userPrompt?.trim() || 'Aumente realismo de superfície, contraste de desgaste (weathering), variação tonal de accentHex e calibragem física de roughness/metalness.'}

Retorne APENAS JSON com valores PBR fisicamente plausíveis (roughness 0.05..0.98, metalness 0..1, weathering 0.1..1.0, grainScale 0.6..2.0).`;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: TEXTURE_REFINE_SCHEMA,
    } as never,
    generation_config: {
      max_output_tokens: 1024,
      thinking_level: 'minimal',
    },
    store: false,
  });

  const text = extractTextOutput(
    interaction as { output_text?: string; outputs?: Array<{ type?: string; text?: string }> },
  );
  const parsed = parseJsonStrict(text);

  const padrao: PadraoProcedural = ALLOWED_PADROES.has(parsed.padrao_procedural as PadraoProcedural)
    ? (parsed.padrao_procedural as PadraoProcedural)
    : params.pattern;

  return {
    descricao_textura:
      typeof parsed.descricao_textura === 'string' && parsed.descricao_textura.trim()
        ? parsed.descricao_textura.trim().slice(0, 180)
        : params.currentDescription,
    cor_base_hex: safeHex(parsed.cor_base_hex, params.baseColorHex),
    accentHex: safeHex(parsed.accentHex, '#484e56'),
    roughness: Number(clampNum(parsed.roughness, 0.05, 0.98, 0.65).toFixed(2)),
    metalness: Number(clampNum(parsed.metalness, 0, 1, 0.1).toFixed(2)),
    emissive_hex: safeHex(parsed.emissive_hex, '#000000'),
    emissive_strength: Number(clampNum(parsed.emissive_strength, 0, 8, 0).toFixed(2)),
    padrao_procedural: padrao,
    weathering: Number(clampNum(parsed.weathering, 0.1, 1.0, 0.55).toFixed(2)),
    grainScale: Number(clampNum(parsed.grainScale, 0.6, 2.0, 1.1).toFixed(2)),
  };
}

// ============================================================================
// ASYNC JOB QUEUE (Eliminates 60s reverse-proxy HTTP timeouts on AI requests)
// ============================================================================
export interface ForjaAsyncJob {
  jobId: string;
  kind: 'model' | 'adjust' | 'texture';
  status: 'running' | 'done' | 'error';
  createdAt: number;
  progress?: ForjaJobProgress;
  modelo?: ModeloJson;
  auditReport?: AuditReport;
  materialPatch?: Partial<MaterialModelo>;
  error?: string;
}

const forjaJobs = new Map<string, ForjaAsyncJob>();

function pruneOldJobs(): void {
  const cutoff = Date.now() - 20 * 60 * 1000;
  for (const [id, job] of forjaJobs.entries()) {
    if (job.createdAt < cutoff) forjaJobs.delete(id);
  }
}

export function startForjaModelJob(params: {
  prompt: string;
  lod: LodNivel;
  auditCycles?: number;
  referenceImageDataUrl?: string;
}): ForjaAsyncJob {
  pruneOldJobs();
  const effectiveCycles =
    typeof params.auditCycles === 'number' && params.auditCycles > 0
      ? Math.min(6, Math.round(params.auditCycles))
      : 3;
  const jobId = `forja_${crypto.randomBytes(8).toString('hex')}`;
  const job: ForjaAsyncJob = {
    jobId,
    kind: 'model',
    status: 'running',
    createdAt: Date.now(),
    progress: {
      stage: 'generating_json',
      message: 'Etapa 1: Convertendo descrição em dicionário JSON 3D detalhado...',
      currentCycle: 0,
      totalCycles: effectiveCycles,
      issuesFound: 0,
    },
  };
  forjaJobs.set(jobId, job);

  generateModelWithGemini({
    ...params,
    onProgress: (p) => {
      job.progress = p;
    },
  })
    .then(({ modelo, auditReport }) => {
      job.status = 'done';
      job.modelo = modelo;
      job.auditReport = auditReport;
    })
    .catch((err) => {
      job.status = 'error';
      job.error = err instanceof Error ? err.message : 'Erro ao gerar modelo 3D com IA.';
    });

  return job;
}

export function startForjaAdjustJob(params: {
  currentModelo: ModeloJson;
  adjustmentPrompt: string;
  lod: LodNivel;
  auditCycles?: number;
  referenceImageDataUrl?: string;
}): ForjaAsyncJob {
  pruneOldJobs();
  const verifyCycles =
    typeof params.auditCycles === 'number' && Number.isFinite(params.auditCycles)
      ? Math.max(0, Math.min(4, Math.round(params.auditCycles)))
      : 1;
  const jobId = `adj_${crypto.randomBytes(8).toString('hex')}`;
  const job: ForjaAsyncJob = {
    jobId,
    kind: 'adjust',
    status: 'running',
    createdAt: Date.now(),
    progress: {
      stage: 'adjusting',
      message: 'Aplicando ajuste fino no modelo 3D atual...',
      currentCycle: 0,
      totalCycles: verifyCycles,
      issuesFound: 0,
    },
  };
  forjaJobs.set(jobId, job);

  adjustModelWithGemini({
    ...params,
    onProgress: (p) => {
      job.progress = p;
    },
  })
    .then(({ modelo, auditReport }) => {
      job.status = 'done';
      job.modelo = modelo;
      job.auditReport = auditReport;
    })
    .catch((err) => {
      job.status = 'error';
      job.error = err instanceof Error ? err.message : 'Erro ao aplicar ajuste fino com IA.';
    });

  return job;
}

export function startForjaTextureJob(params: {
  materialName: string;
  currentDescription: string;
  pattern: PadraoProcedural;
  baseColorHex: string;
  userPrompt?: string;
}): ForjaAsyncJob {
  pruneOldJobs();
  const jobId = `tex_${crypto.randomBytes(8).toString('hex')}`;
  const job: ForjaAsyncJob = {
    jobId,
    kind: 'texture',
    status: 'running',
    createdAt: Date.now(),
  };
  forjaJobs.set(jobId, job);

  refineTextureWithGemini(params)
    .then((patch) => {
      job.status = 'done';
      job.materialPatch = patch;
    })
    .catch((err) => {
      job.status = 'error';
      job.error = err instanceof Error ? err.message : 'Erro ao refinar textura PBR com IA.';
    });

  return job;
}

export function getForjaJob(jobId: string): ForjaAsyncJob | undefined {
  return forjaJobs.get(jobId);
}
