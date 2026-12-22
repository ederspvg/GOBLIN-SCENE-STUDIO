import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import JSZip from 'jszip';
import type {
  ExportJobRequest,
  ExportJobStatus,
  NoirShaderParams,
  SceneBlueprint,
} from '../shared/types';
import {
  assertStrictSlug,
  normalizeAndValidateMapaId,
  resolveContainedPath,
} from './security';
import { assembleSceneGlb } from './glbAssembler';
import { generateHeadlessNoirTextures } from './textureGenerator';

interface StoredJob {
  status: ExportJobStatus;
  zipBuffer?: Buffer;
}

const MAX_STORED_JOBS = 25;
const jobRegistry = new Map<string, StoredJob>();

function pruneJobs() {
  if (jobRegistry.size <= MAX_STORED_JOBS) return;
  const oldestKey = jobRegistry.keys().next().value;
  if (oldestKey) jobRegistry.delete(oldestKey);
}

export function getJobRecord(jobId: string): StoredJob | undefined {
  return jobRegistry.get(jobId);
}

export function listJobStatuses(): ExportJobStatus[] {
  return Array.from(jobRegistry.values())
    .map((j) => j.status)
    .reverse();
}

function hexToGodotColor(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 'Color(0.1, 0.12, 0.18, 1)';
  const r = (parseInt(clean.slice(0, 2), 16) / 255).toFixed(4);
  const g = (parseInt(clean.slice(2, 4), 16) / 255).toFixed(4);
  const b = (parseInt(clean.slice(4, 6), 16) / 255).toFixed(4);
  return `Color(${r}, ${g}, ${b}, 1)`;
}

function buildGodotMaterialTres(
  sceneId: string,
  kit: string,
  shader: NoirShaderParams,
): string {
  const texBase = `res://assets/textures/cenarios/${kit}/${sceneId}`;
  return `[gd_resource type="ShaderMaterial" load_steps=6 format=3]

[ext_resource type="Shader" path="res://assets/shaders/uuh_noir_toon.gdshader" id="1_toon"]
[ext_resource type="Shader" path="res://assets/shaders/uuh_noir_outline.gdshader" id="2_outline"]
[ext_resource type="Texture2D" path="${texBase}_albedo.png" id="3_albedo"]
[ext_resource type="Texture2D" path="${texBase}_normal.png" id="4_normal"]
[ext_resource type="Texture2D" path="${texBase}_roughness.png" id="5_rough"]

[sub_resource type="ShaderMaterial" id="ShaderMaterial_outline"]
render_priority = 0
shader = ExtResource("2_outline")
shader_parameter/outline_color = ${hexToGodotColor(shader.outlineColor)}
shader_parameter/outline_width = ${shader.outlineWidth.toFixed(4)}

[resource]
render_priority = 0
next_pass = SubResource("ShaderMaterial_outline")
shader = ExtResource("1_toon")
shader_parameter/albedo_texture = ExtResource("3_albedo")
shader_parameter/normal_texture = ExtResource("4_normal")
shader_parameter/roughness_texture = ExtResource("5_rough")
shader_parameter/shadow_color = ${hexToGodotColor(shader.shadowColor)}
shader_parameter/shadow_threshold = ${shader.shadowThreshold.toFixed(3)}
shader_parameter/shadow_smoothness = ${shader.shadowSmoothness.toFixed(3)}
shader_parameter/rim_color = ${hexToGodotColor(shader.rimColor)}
shader_parameter/rim_intensity = ${shader.rimIntensity.toFixed(3)}
shader_parameter/rim_threshold = ${shader.rimThreshold.toFixed(3)}
shader_parameter/rim_smoothness = ${shader.rimSmoothness.toFixed(3)}
shader_parameter/roughness_multiplier = ${shader.roughnessMultiplier.toFixed(3)}
shader_parameter/specular_intensity = ${shader.specularIntensity.toFixed(3)}
`;
}

function buildGodotSceneTscn(blueprint: SceneBlueprint): string {
  const { sceneId, kit, mapaId, parentMapaId, envelope, assets } = blueprint;
  const glbPath = `res://assets/models/kits/${kit}/${sceneId}.glb`;
  const matPath = `res://assets/materials/cenarios/${kit}/mat_${sceneId}.tres`;

  const floorsCount = blueprint.floors?.length || 1;
  const socketNodes = assets
    .filter((a) => a.socketType && a.socketType !== 'prop')
    .map((a, idx) => {
      const nodeName = `Socket_L${a.floorLevel ?? 0}_${a.socketType}_${idx}_${a.id.replace(/[^a-zA-Z0-9_]/g, '')}`;
      return `[node name="${nodeName}" type="Marker3D" parent="Sockets"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ${a.position.x.toFixed(3)}, ${a.position.y.toFixed(3)}, ${a.position.z.toFixed(3)})
metadata/floor_level = ${a.floorLevel ?? 0}
metadata/socket_type = "${a.socketType}"
metadata/label = "${a.name.replace(/"/g, "'")}"
`;
    })
    .join('\n');

  return `[gd_scene load_steps=4 format=3]

[ext_resource type="PackedScene" path="${glbPath}" id="1_glb"]
[ext_resource type="Material" path="${matPath}" id="2_mat"]

[sub_resource type="BoxShape3D" id="BoxShape3D_floor"]
size = Vector3(${envelope.width.toFixed(2)}, 0.2, ${envelope.depth.toFixed(2)})

[node name="${sceneId}" type="Node3D"]
metadata/mapa_id = "${mapaId}"
metadata/parent_mapa_id = "${parentMapaId ?? ''}"
metadata/zone = "${blueprint.zone}"
metadata/scope = "${blueprint.scope}"
metadata/framing = "${blueprint.framing}"
metadata/floors_count = ${floorsCount}
metadata/renderer_target = "gl_compatibility"

[node name="Geometry" parent="." instance=ExtResource("1_glb")]

[node name="FloorCollision" type="StaticBody3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, -0.1, 0)

[node name="CollisionShape3D" type="CollisionShape3D" parent="FloorCollision"]
shape = SubResource("BoxShape3D_floor")

[node name="MaterialReference" type="Node" parent="."]
metadata/uuh_noir_material = ExtResource("2_mat")

[node name="Sockets" type="Node3D" parent="."]

${socketNodes}
`;
}

function buildBlenderJobScript(blueprint: SceneBlueprint): string {
  const proxyAssets = blueprint.assets.filter((a) => a.needsLocalBlender);
  const proxyJson = JSON.stringify(
    proxyAssets.map((p) => ({
      id: p.id,
      name: p.name,
      asset_id: p.assetId ?? p.id,
      pos: [p.position.x, -p.position.z, p.position.y], // Blender Z-up mapping
      rot_z: p.rotation.y,
      dim: [p.dimensions.x, p.dimensions.z, p.dimensions.y],
      license: p.license ?? 'Local BlenderKit',
    })),
    null,
    2,
  );

  return `#!/usr/bin/env python3
"""
Headless Blender 5.3 rebuild script for ${blueprint.sceneId} (${blueprint.mapaId})
Run: blender -b --python-exit-code 1 -P tools/blender_jobs/build_${blueprint.sceneId}.py
Strict policy: imports GLB, resolves local proxies, exports Godot 4.8 GLB with -col collisions, ZERO .blend leftovers.
"""
import json
import os
import sys
import bpy

SCENE_ID = "${blueprint.sceneId}"
KIT = "${blueprint.kit}"
ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
GLB_PATH = os.path.join(ROOT_DIR, "assets", "models", "kits", KIT, f"{SCENE_ID}.glb")
PROXIES = json.loads(r'''${proxyJson}''')


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if os.path.exists(GLB_PATH):
        bpy.ops.import_scene.gltf(filepath=GLB_PATH)
    else:
        print(f"[goblin] Base GLB not found at {GLB_PATH}, creating envelope scaffold.", file=sys.stderr)
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, -0.1))
        floor = bpy.context.active_object
        floor.name = "FloorSlab-col"
        floor.scale = (${blueprint.envelope.width.toFixed(2)}, ${blueprint.envelope.depth.toFixed(2)}, 0.2)
        bpy.ops.object.transform_apply(scale=True)

    for proxy in PROXIES:
        print(f"[goblin] Resolving proxy {proxy['asset_id']} at {proxy['pos']}")
        obj = bpy.data.objects.get(proxy["id"]) or bpy.data.objects.get(f"{proxy['id']}-col")
        if obj is not None:
            obj["resolved_by_blender_5_3"] = True
            obj["asset_id"] = proxy["asset_id"]

    os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_extras=True,
        export_texcoords=True,
        export_normals=True,
    )
    print(f"[goblin] Exported {GLB_PATH} cleanly (zero .blend files written).")


if __name__ == "__main__":
    main()
`;
}

function buildCompactManifest(blueprint: SceneBlueprint, lightingPreset: string) {
  return {
    scene_id: blueprint.sceneId,
    mapa_id: blueprint.mapaId,
    parent_mapa_id: blueprint.parentMapaId ?? null,
    kit: blueprint.kit,
    zone: blueprint.zone,
    scope: blueprint.scope,
    framing: blueprint.framing,
    envelope_m: [blueprint.envelope.width, blueprint.envelope.depth, blueprint.envelope.height],
    floors: (blueprint.floors ?? [{ level: 0, name: 'Térreo', elevationY: 0, ceilingHeight: blueprint.envelope.height }]).map((f) => ({
      level: f.level,
      name: f.name,
      y: f.elevationY,
      h: f.ceilingHeight,
    })),
    lighting_preset: lightingPreset,
    godot_target: '4.8-gl_compatibility',
    prefab: `res://scenes/world/modules/${blueprint.kit}/${blueprint.sceneId}.tscn`,
    glb: `res://assets/models/kits/${blueprint.kit}/${blueprint.sceneId}.glb`,
    material: `res://assets/materials/cenarios/${blueprint.kit}/mat_${blueprint.sceneId}.tres`,
    needs_local_blender: blueprint.assets.some((a) => a.needsLocalBlender),
  };
}

function buildCenaMd(
  blueprint: SceneBlueprint,
  shader: NoirShaderParams,
  lightingPreset: string,
): string {
  const { sceneId, mapaId, parentMapaId, kit, envelope, assets, undergroundLinks } = blueprint;
  const prefabRes = `res://scenes/world/modules/${kit}/${sceneId}.tscn`;
  const glbRes = `res://assets/models/kits/${kit}/${sceneId}.glb`;
  const matRes = `res://assets/materials/cenarios/${kit}/mat_${sceneId}.tres`;

  const floorsList = (blueprint.floors && blueprint.floors.length > 0
    ? blueprint.floors
    : [{ level: 0, name: 'Térreo', elevationY: 0, ceilingHeight: envelope.height }]
  )
    .map((f) => `- \`L${f.level}\` (${f.name}): elevation \`Y=${f.elevationY.toFixed(2)}m\`, ceiling \`${f.ceilingHeight.toFixed(2)}m\``)
    .join('\n');

  const socketLines =
    assets.length > 0
      ? assets
          .map(
            (a) =>
              `- \`${a.id}\` [L${a.floorLevel ?? 0} · ${a.socketType ?? 'prop'}] "${a.name}" -> \`(${a.position.x.toFixed(2)}, ${a.position.y.toFixed(2)}, ${a.position.z.toFixed(2)})\` rotY=${a.rotation.y.toFixed(2)}rad${a.needsLocalBlender ? ` (PROXY: ${a.assetId})` : ''}`,
          )
          .join('\n')
      : '- No props placed.';

  const linksBlock =
    undergroundLinks.length > 0
      ? undergroundLinks.map((l) => `- ${l}`).join('\n')
      : '- None declared.';

  return `# CENA.MD — ${sceneId} (${mapaId})

> **Zero-Token Reconstruction Guide for AI Agents (UUH: As Ruínas de Tapera / Godot 4.8 \`gl_compatibility\`)**

## 1. DO NOT READ Binary / Heavy Files
Never read or dump these files into LLM context (waste of tokens):
- \`assets/models/kits/${kit}/${sceneId}.glb\` (binary 3D geometry + \`-col\` collisions)
- \`assets/textures/cenarios/${kit}/${sceneId}_albedo.png\` (512x512 PNG)
- \`assets/textures/cenarios/${kit}/${sceneId}_normal.png\` (512x512 Sobel PNG)
- \`assets/textures/cenarios/${kit}/${sceneId}_roughness.png\` (512x512 PNG)

## 2. Canonical Identity & Exact Prefab Path
- **Prefab Scene**: \`${prefabRes}\`
- **GLB Mesh**: \`${glbRes}\`
- **Noir Material**: \`${matRes}\`
- **mapa_id**: \`${mapaId}\`${parentMapaId ? ` (parent: \`${parentMapaId}\`)` : ''}
- **Zone / Scope / Framing**: \`${blueprint.zone}\` / \`${blueprint.scope}\` / \`${blueprint.framing}\`
- **Envelope (W × D × Floor H)**: \`${envelope.width}m × ${envelope.depth}m × ${envelope.height}m\`
- **Lighting Preset**: \`${lightingPreset}\`

## 3. Multi-Level Floor Stack
${floorsList}

## 4. Placement Sockets (x, y, z in meters, Y-up)
${socketLines}

## 5. Underground / Transition Links
${linksBlock}

## 6. Cheap \`uuh_noir\` Shader Application (Godot 4.8)
Assign \`${matRes}\` as \`material_override\` on imported \`MeshInstance3D\` children inside \`${prefabRes}\`.
Calibrated uniforms:
- \`shadow_color=${shader.shadowColor}\`, \`shadow_threshold=${shader.shadowThreshold.toFixed(2)}\`, \`shadow_smoothness=${shader.shadowSmoothness.toFixed(2)}\`
- \`rim_color=${shader.rimColor}\`, \`rim_intensity=${shader.rimIntensity.toFixed(2)}\`, \`outline_width=${shader.outlineWidth.toFixed(4)}\`
- \`roughness_multiplier=${shader.roughnessMultiplier.toFixed(2)}\`, \`specular_intensity=${shader.specularIntensity.toFixed(2)}\`

## 7. Plan B Single-Command Blender 5.3 Rebuild (Optional)
\`\`\`bash
blender -b --python-exit-code 1 -P tools/blender_jobs/build_${sceneId}.py
\`\`\`
`;
}

function buildLicensesAppendMd(blueprint: SceneBlueprint): string {
  const dateStr = new Date().toISOString().slice(0, 10);
  const externalAssets = blueprint.assets.filter((a) => a.source !== 'canonical');
  const rows =
    externalAssets.length > 0
      ? externalAssets
          .map(
            (a) =>
              `| \`${a.assetId ?? a.id}\` | ${a.name} | ${a.source} | ${a.license ?? 'CC0'} | ${a.author ?? 'Community'} |`,
          )
          .join('\n')
      : '| Procedural / Studio | Architectural geometry & 512x512 Noir textures | GOBLIN-SCENE-STUDIO | CC0 / Project Original | UUH-TAPERA |';

  return `# LICENSES-APPEND (${blueprint.sceneId} — ${dateStr})

Append these attributions to the root \`LICENSES.md\` of **UUH: As Ruínas de Tapera**:

| Asset ID | Name | Source | License | Author |
| :--- | :--- | :--- | :--- | :--- |
${rows}
`;
}

function decodeOptionalPngDataUrl(dataUrl?: string): Buffer | undefined {
  if (!dataUrl) return undefined;
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return undefined;
  return Buffer.from(match[1], 'base64');
}

function runLocalBlenderScript(blenderBin: string, scriptPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      blenderBin,
      ['-b', '--python-exit-code', '1', '-P', scriptPath],
      { shell: false, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let output = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Local Blender execution timed out after 120s.'));
    }, 120_000);

    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8').slice(0, 4000);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8').slice(0, 4000);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(output.trim());
      else reject(new Error(`Blender exited with code ${code}: ${output.slice(-600)}`));
    });
  });
}

export async function executeExportPackageJob(
  req: ExportJobRequest,
): Promise<{ status: ExportJobStatus; zipBuffer: Buffer }> {
  const sceneId = assertStrictSlug(req.blueprint.sceneId, 'scene_id');
  const kit = assertStrictSlug(req.blueprint.kit, 'kit');
  const mapaId = normalizeAndValidateMapaId(req.blueprint.mapaId);
  if (req.blueprint.parentMapaId) {
    normalizeAndValidateMapaId(req.blueprint.parentMapaId);
  }

  const jobId = `job_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const createdAt = new Date().toISOString();

  const blueprint: SceneBlueprint = {
    ...req.blueprint,
    sceneId,
    kit,
    mapaId,
  };

  const initialStatus: ExportJobStatus = {
    jobId,
    sceneId,
    mapaId,
    kit,
    status: 'running',
    createdAt,
    fileCount: 0,
    zipSizeBytes: 0,
    files: [],
  };
  jobRegistry.set(jobId, { status: initialStatus });
  pruneJobs();

  try {
    // 1. Resolve 512x512 Noir PNG buffers (use uploaded/edited buffers or generate headlessly in Node.js)
    const fallbackTex = generateHeadlessNoirTextures(req.textureRecipe, 512);
    const albedoPng = decodeOptionalPngDataUrl(req.texturesBase64?.albedo) ?? fallbackTex.albedoPng;
    const normalPng = decodeOptionalPngDataUrl(req.texturesBase64?.normal) ?? fallbackTex.normalPng;
    const roughnessPng =
      decodeOptionalPngDataUrl(req.texturesBase64?.roughness) ?? fallbackTex.roughnessPng;

    // 2. Headless @gltf-transform/core .glb assembly (skip GLB if textures_only scope? Still include unless textures_only)
    const includeGeometry = blueprint.scope !== 'textures_only';
    const glbBytes = includeGeometry
      ? await assembleSceneGlb({ blueprint, albedoPng, normalPng, roughnessPng })
      : null;

    // 3. Generate Godot 4.8 + Blender 5.3 + Zero-Token CENA.MD text files
    const matTres = buildGodotMaterialTres(sceneId, kit, req.shader);
    const sceneTscn = buildGodotSceneTscn(blueprint);
    const blenderPy = buildBlenderJobScript(blueprint);
    const manifestObj = buildCompactManifest(blueprint, req.lightingPreset);
    const manifestJson = JSON.stringify(manifestObj, null, 2);
    const cenaMd = buildCenaMd(blueprint, req.shader, req.lightingPreset);
    const licensesMd = buildLicensesAppendMd(blueprint);

    const fileEntries: Array<{ relPath: string; content: Buffer | Uint8Array | string }> = [
      { relPath: `assets/textures/cenarios/${kit}/${sceneId}_albedo.png`, content: albedoPng },
      { relPath: `assets/textures/cenarios/${kit}/${sceneId}_normal.png`, content: normalPng },
      { relPath: `assets/textures/cenarios/${kit}/${sceneId}_roughness.png`, content: roughnessPng },
      { relPath: `assets/materials/cenarios/${kit}/mat_${sceneId}.tres`, content: matTres },
      { relPath: `data/manifests/${sceneId}_manifest.json`, content: manifestJson },
      { relPath: `data/cenas/${sceneId}/CENA.MD`, content: cenaMd },
      { relPath: 'LICENSES-APPEND.md', content: licensesMd },
    ];

    if (glbBytes) {
      fileEntries.unshift({
        relPath: `assets/models/kits/${kit}/${sceneId}.glb`,
        content: glbBytes,
      });
      fileEntries.push(
        { relPath: `scenes/world/modules/${kit}/${sceneId}.tscn`, content: sceneTscn },
        { relPath: `tools/blender_jobs/build_${sceneId}.py`, content: blenderPy },
      );
    }

    // 4. Optional Plan B local write into UUH_TAPERA_DIR (strictly contained via path.resolve)
    let localWritePath: string | undefined;
    let localBlenderRan = false;
    let localBlenderLog: string | undefined;
    const taperaRoot = process.env.UUH_TAPERA_DIR?.trim();

    if (req.writeLocalTapera && taperaRoot) {
      for (const entry of fileEntries) {
        const safeTarget = resolveContainedPath(taperaRoot, entry.relPath);
        fs.mkdirSync(path.dirname(safeTarget), { recursive: true });
        if (typeof entry.content === 'string') {
          fs.writeFileSync(safeTarget, entry.content, 'utf8');
        } else {
          fs.writeFileSync(safeTarget, entry.content);
        }
      }
      localWritePath = path.resolve(taperaRoot);

      // Optional Plan B local Blender 5.3 headless execution
      const blenderBin = process.env.BLENDER_BIN?.trim();
      if (req.runLocalBlender && blenderBin && glbBytes) {
        const safeScriptPath = resolveContainedPath(
          taperaRoot,
          `tools/blender_jobs/build_${sceneId}.py`,
        );
        localBlenderLog = await runLocalBlenderScript(blenderBin, safeScriptPath);
        localBlenderRan = true;
      }
    }

    // 5. Pack non-colliding .zip bundle ready to unzip into UUH-TAPERA root
    const zip = new JSZip();
    for (const entry of fileEntries) {
      zip.file(entry.relPath, entry.content);
    }
    const zipBuffer = await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });

    const completedStatus: ExportJobStatus = {
      jobId,
      sceneId,
      mapaId,
      kit,
      status: 'completed',
      createdAt,
      completedAt: new Date().toISOString(),
      fileCount: fileEntries.length,
      zipSizeBytes: zipBuffer.byteLength,
      files: fileEntries.map((f) => f.relPath),
      manifest: manifestObj,
      cenaMdPreview: cenaMd,
      localWritePath,
      localBlenderRan,
      localBlenderLog,
    };

    jobRegistry.set(jobId, { status: completedStatus, zipBuffer });
    return { status: completedStatus, zipBuffer };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected package build error.';
    const failedStatus: ExportJobStatus = {
      ...initialStatus,
      status: 'failed',
      completedAt: new Date().toISOString(),
      error: message,
    };
    jobRegistry.set(jobId, { status: failedStatus });
    throw err;
  }
}
