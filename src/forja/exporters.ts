import JSZip from 'jszip';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { SHADER_PRESET_LIST, SHADER_PRESETS } from '../../shared/forjaShaders';
import type { LodNivel, ModeloJson, ShaderPresetId } from '../../shared/forjaTypes';
import { buildHierarchicalModel } from './geometryFactory';
import type { PbrTextureSet } from './textureSynth';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Exports a clean binary .GLB via Three.js GLTFExporter using standard PBR materials
 * (preserving exact hierarchy node names, detailed sub-assemblies, textures, emissives, and decals).
 */
export async function exportModelGlb(
  modelo: ModeloJson,
  textureCache: Map<string, PbrTextureSet>,
  hiddenPartIds: Set<string>,
  lod: LodNivel = 'high',
): Promise<void> {
  const built = buildHierarchicalModel(modelo, {
    textureCache,
    shaderPreset: 'pbr_padrao',
    lod,
    lightState: {
      lightType: 'directional',
      position: [8, 12, 8],
      distance: 40,
      intensity: 2,
      lightColor: '#ffffff',
      fogBgColor: '#12151c',
      shadowsEnabled: false,
      atmosphereEnabled: false,
      timeOfDay: 12,
      sunAzimuthOffset: 0,
      autoCycleTime: false,
    },
    cutawayMode: false,
    hiddenPartIds,
    selectedPartId: null,
    maxAnisotropy: 4,
    shadowsEnabled: false,
  });

  try {
    const exporter = new GLTFExporter();
    const arrayBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      exporter.parse(
        built.rootGroup,
        (result) => {
          if (result instanceof ArrayBuffer) {
            resolve(result);
          } else {
            const json = JSON.stringify(result);
            resolve(new TextEncoder().encode(json).buffer);
          }
        },
        (err) => reject(err instanceof Error ? err : new Error(String(err))),
        { binary: true },
      );
    });

    const blob = new Blob([arrayBuffer], { type: 'model/gltf-binary' });
    const slug = (modelo.modelo_id || 'forja_modelo').replace(/[^a-z0-9_-]/gi, '_');
    triggerDownload(blob, `${slug}.glb`);
  } finally {
    built.dispose();
  }
}

/**
 * Exports deterministic schema-compliant MODELO.JSON for AI agents and pipelines.
 */
export function exportModeloJson(modelo: ModeloJson): void {
  const sanitized: ModeloJson = {
    ...modelo,
    materiais: modelo.materiais.map((m) => ({
      id: m.id,
      nome: m.nome,
      descricao_textura: m.descricao_textura,
      cor_base_hex: m.cor_base_hex,
      roughness: Number(m.roughness.toFixed(2)),
      metalness: Number(m.metalness.toFixed(2)),
      emissive_hex: m.emissive_hex,
      emissive_strength: Number(m.emissive_strength.toFixed(2)),
      padrao_procedural: m.padrao_procedural,
    })),
    decals: modelo.decals.map((d) => ({
      id: d.id,
      alvo_peca_id: d.alvo_peca_id,
      tipo: d.tipo,
      texto_ou_descricao: d.texto_ou_descricao,
      posicao_local: d.posicao_local,
      rotacao_deg: d.rotacao_deg,
      escala: d.escala,
    })),
  };

  const blob = new Blob([JSON.stringify(sanitized, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  triggerDownload(blob, `MODELO_${modelo.modelo_id || 'asset'}.json`);
}

function buildBlenderPythonScript(modelo: ModeloJson): string {
  const safeJson = JSON.stringify(
    {
      modelo_id: modelo.modelo_id,
      materiais: modelo.materiais.map((m) => ({
        id: m.id,
        cor_base_hex: m.cor_base_hex,
        roughness: m.roughness,
        metalness: m.metalness,
        emissive_hex: m.emissive_hex,
        emissive_strength: m.emissive_strength,
      })),
      pecas: modelo.pecas,
    },
    null,
    2,
  );

  return `import bpy, bmesh, math, json
from mathutils import Vector

SPEC = json.loads(r'''${safeJson}''')

def hex_to_rgba(h):
    h = h.lstrip('#')
    return (int(h[0:2], 16)/255.0, int(h[2:4], 16)/255.0, int(h[4:6], 16)/255.0, 1.0)

# Limpa cena atual e cria colecao dedicada
col = bpy.data.collections.new(SPEC["modelo_id"])
bpy.context.scene.collection.children.link(col)

mats = {}
for m in SPEC["materiais"]:
    mat = bpy.data.materials.new(name=m["id"])
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_to_rgba(m["cor_base_hex"])
    bsdf.inputs["Roughness"].default_value = m["roughness"]
    bsdf.inputs["Metallic"].default_value = m["metalness"]
    if m.get("emissive_strength", 0) > 0:
        bsdf.inputs["Emission Color"].default_value = hex_to_rgba(m["emissive_hex"])
        bsdf.inputs["Emission Strength"].default_value = m["emissive_strength"]
    mats[m["id"]] = mat

objs = {}
for p in SPEC["pecas"]:
    dx, dy, dz = p["dimensoes_m"]
    mesh = bpy.data.meshes.new(p["id"] + "_mesh")
    bm = bmesh.new()
    prim = p["tipo_primitiva"]
    if prim == "cylinder":
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=24, radius1=(dx+dz)*0.25, radius2=(dx+dz)*0.25, depth=dy)
    elif prim == "cone":
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=24, radius1=(dx+dz)*0.25, radius2=0.0, depth=dy)
    elif prim == "sphere":
        bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=14, radius=0.5)
        bmesh.ops.scale(bm, vec=(dx, dz, dy), verts=bm.verts)
    else:
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(dx, dz, dy), verts=bm.verts)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(p["id"], mesh)
    col.objects.link(obj)
    # Converte Y-up (Three.js/Godot) para Z-up (Blender)
    px, py, pz = p["posicao_m"]
    obj.location = (px, -pz, py)
    rx, ry, rz = p["rotacao_deg"]
    obj.rotation_euler = (math.radians(rx), math.radians(-rz), math.radians(ry))
    if p["material_id"] in mats:
        obj.data.materials.append(mats[p["material_id"]])
    objs[p["id"]] = obj

for p in SPEC["pecas"]:
    pid = p.get("parent_id")
    if pid and pid in objs and pid != p["id"]:
        objs[p["id"]].parent = objs[pid]

print(f"[Forja 3D] Montado {len(objs)} pecas em {SPEC['modelo_id']}.")
`;
}

function buildGodot4GdScript(modelo: ModeloJson): string {
  const articulated = modelo.pecas.filter((p) => p.articulacao.tipo !== 'fixa');
  const artSnippet =
    articulated.length > 0
      ? articulated
          .map(
            (p) =>
              `\t# ${p.articulacao.label} (${p.articulacao.tipo}, eixo ${p.articulacao.eixo.toUpperCase()}, ${p.articulacao.min}..${p.articulacao.max})\n\tvar n_${p.id} = get_node_or_null("%${p.id}")`,
          )
          .join('\n')
      : '\t# Todas as pecas sao estruturais fixas.';

  return `@tool
extends Node3D
## Script de montagem e controle de articulacoes gerado pelo Forja 3D Studio
## Asset: ${modelo.titulo} (${modelo.modelo_id})
## Colisao sugerida: ${modelo.fluxo_e_level_design.colisao_sugerida}

@export_range(0.0, 1.0) var abertura_geral: float = 0.0:
\tset(v):
\t\tabertura_geral = v
\t\t_aplicar_articulacoes()

func _ready() -> void:
\t_aplicar_articulacoes()

func _aplicar_articulacoes() -> void:
${artSnippet}
\tpass
`;
}

/**
 * Generates and downloads a comprehensive human- and AI-readable MODELO.MD recipe.
 */
export function exportModeloMd(modelo: ModeloJson, activeShader: ShaderPresetId): void {
  const shaderSpec = SHADER_PRESETS[activeShader];
  const matRows = modelo.materiais
    .map(
      (m) =>
        `| \`${m.id}\` | ${m.nome} | \`${m.padrao_procedural}\` | \`${m.cor_base_hex}\` | ${m.roughness.toFixed(2)} | ${m.metalness.toFixed(2)} | \`${m.emissive_hex}\` (${m.emissive_strength.toFixed(1)}) | ${m.descricao_textura} |`,
    )
    .join('\n');

  const decalRows =
    modelo.decals.length > 0
      ? modelo.decals
          .map(
            (d) =>
              `| \`${d.id}\` | \`${d.alvo_peca_id}\` | ${d.tipo} | "${d.texto_ou_descricao}" | [${d.posicao_local.join(', ')}] | [${d.rotacao_deg.join(', ')}] | [${d.escala.join(', ')}] |`,
          )
          .join('\n')
      : '| *(nenhum)* | - | - | - | - | - | - |';

  const pecaRows = modelo.pecas
    .map(
      (p) =>
        `| \`${p.id}\` | \`${p.parent_id}\` | ${p.tipo_primitiva} | ${p.funcao} | [${p.dimensoes_m.join(' × ')}] | [${p.posicao_m.join(', ')}] | [${p.rotacao_deg.join(', ')}] | [${p.pivo_local.join(', ')}] | \`${p.material_id}\` | ${p.articulacao.tipo === 'fixa' ? 'Fixa' : `${p.articulacao.label} (${p.articulacao.tipo}, eixo ${p.articulacao.eixo}, ${p.articulacao.min}..${p.articulacao.max})`} |`,
    )
    .join('\n');

  const md = `# ${modelo.titulo} — Receita Técnica (\`${modelo.modelo_id}\`)

> Gerado por **Forja 3D Studio** · Escala: **1 unidade = 1 metro** · Categoria: **${modelo.categoria}**  
> Estilo de referência: **${modelo.estilo_referencia}** · Shader ativo: **${shaderSpec.nome}**

## 1. Dimensões Totais e Escala de Referência
- **Largura (X):** ${modelo.dimensoes_totais_m.largura_x} m
- **Altura (Y):** ${modelo.dimensoes_totais_m.altura_y} m
- **Profundidade (Z):** ${modelo.dimensoes_totais_m.profundidade_z} m
- **Referência Humana / Arquitetônica:** ${modelo.escala_referencia}

## 2. Fluxo e Level Design
- **Entradas / Saídas:** ${modelo.fluxo_e_level_design.entradas_saidas.join('; ')}
- **Alinhamento Vertical:** ${modelo.fluxo_e_level_design.alinhamento_vertical}
- **Colisão Sugerida (Godot 4.x):** \`${modelo.fluxo_e_level_design.colisao_sugerida}\`

## 3. Materiais PBR (${modelo.materiais.length})
| ID | Nome | Padrão Procedural | Albedo | Roughness | Metalness | Emissivo | Descrição |
|---|---|---|---|---:|---:|---|---|
${matRows}

## 4. Decals e Adesivos (${modelo.decals.length})
| ID | Peça Alvo | Tipo | Conteúdo | Posição Local (m) | Rotação (°) | Escala (m) |
|---|---|---|---|---|---|---|
${decalRows}

## 5. Árvore Hierárquica de Peças 3D (${modelo.pecas.length} peças)
| ID | Parent | Primitiva | Função | Dimensões L×A×P (m) | Posição (m) | Rotação (°) | Pivô Local (m) | Material | Articulação |
|---|---|---|---|---|---|---|---|---|---|
${pecaRows}

## 6. Instruções de Montagem — Blender Python (\`bmesh\`)
> Nota do Arquiteto: ${modelo.instrucoes_agentes.blender_python}

\`\`\`python
${buildBlenderPythonScript(modelo)}
\`\`\`

## 7. Instruções de Montagem — Godot 4.x (GDScript)
> Nota de Level Design: ${modelo.instrucoes_agentes.godot_4}

\`\`\`gdscript
${buildGodot4GdScript(modelo)}
\`\`\`

## 8. Shader Godot 4.x Ativo (\`${shaderSpec.filename}\`)
\`\`\`glsl
${shaderSpec.gdshaderCode}
\`\`\`

## 9. Prompt Determinístico (IA Pura)
> ${modelo.instrucoes_agentes.ia_pura_prompt}
`;

  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  triggerDownload(blob, `MODELO_${modelo.modelo_id || 'asset'}.md`);
}

/**
 * Downloads the currently selected Godot 4.x .gdshader file.
 */
export function exportGodotShaderSingle(shaderId: ShaderPresetId): void {
  const spec = SHADER_PRESETS[shaderId];
  const blob = new Blob([spec.gdshaderCode], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, spec.filename);
}

/**
 * Downloads a ZIP archive containing all 6 Godot 4.x .gdshader files + README.
 */
export async function exportAllGodotShadersZip(): Promise<void> {
  const zip = new JSZip();
  const lines = [
    '# Shaders Godot 4.x — Forja 3D Studio',
    '',
    'Copie os arquivos `.gdshader` para `res://shaders/` no seu projeto Godot 4.x e associe a um `ShaderMaterial` sobre os meshes importados do `.GLB`.',
    '',
  ];

  for (const spec of SHADER_PRESET_LIST) {
    zip.file(spec.filename, spec.gdshaderCode);
    lines.push(`- **${spec.filename}** — ${spec.nome}: ${spec.resumo}`);
  }
  zip.file('README.md', lines.join('\n'));

  const content = await zip.generateAsync({ type: 'blob' });
  triggerDownload(content, 'forja_godot4_shaders.zip');
}
