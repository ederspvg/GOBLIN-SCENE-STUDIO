import { Document, NodeIO, type Material, type Mesh } from '@gltf-transform/core';
import type { PlacedAsset, SceneBlueprint, WallSegment } from '../shared/types';

function hexToLinearFactor(hex: string): [number, number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0.3, 0.32, 0.38, 1];
  const n = parseInt(clean, 16);
  const srgbToLinear = (c: number) => Math.pow(c / 255, 2.2);
  return [
    srgbToLinear((n >> 16) & 255),
    srgbToLinear((n >> 8) & 255),
    srgbToLinear(n & 255),
    1.0,
  ];
}

/**
 * Generates an indexed unit box centered at X=0, Z=0 and grounded at Y=0..height
 * with clean outward normals and world-scaled UVs.
 */
function createBoxGeometryData(w: number, h: number, d: number) {
  const hw = w / 2;
  const hd = d / 2;
  const y0 = 0;
  const y1 = h;

  const positions = new Float32Array([
    // Front (+Z)
    -hw, y0, hd,  hw, y0, hd,  hw, y1, hd,  -hw, y1, hd,
    // Back (-Z)
     hw, y0, -hd, -hw, y0, -hd, -hw, y1, -hd,  hw, y1, -hd,
    // Left (-X)
    -hw, y0, -hd, -hw, y0, hd,  -hw, y1, hd,  -hw, y1, -hd,
    // Right (+X)
     hw, y0, hd,   hw, y0, -hd,  hw, y1, -hd,  hw, y1, hd,
    // Top (+Y)
    -hw, y1, hd,   hw, y1, hd,   hw, y1, -hd, -hw, y1, -hd,
    // Bottom (-Y)
    -hw, y0, -hd,  hw, y0, -hd,  hw, y0, hd,  -hw, y0, hd,
  ]);

  const normals = new Float32Array([
    0, 0, 1,  0, 0, 1,  0, 0, 1,  0, 0, 1,
    0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1,
    -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0,
    1, 0, 0,  1, 0, 0,  1, 0, 0,  1, 0, 0,
    0, 1, 0,  0, 1, 0,  0, 1, 0,  0, 1, 0,
    0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0,
  ]);

  const uvScale = 0.5;
  const uvs = new Float32Array([
    0, 0, w * uvScale, 0, w * uvScale, h * uvScale, 0, h * uvScale,
    0, 0, w * uvScale, 0, w * uvScale, h * uvScale, 0, h * uvScale,
    0, 0, d * uvScale, 0, d * uvScale, h * uvScale, 0, h * uvScale,
    0, 0, d * uvScale, 0, d * uvScale, h * uvScale, 0, h * uvScale,
    0, 0, w * uvScale, 0, w * uvScale, d * uvScale, 0, d * uvScale,
    0, 0, w * uvScale, 0, w * uvScale, d * uvScale, 0, d * uvScale,
  ]);

  const indices = new Uint16Array([
    0, 1, 2, 0, 2, 3,
    4, 5, 6, 4, 6, 7,
    8, 9, 10, 8, 10, 11,
    12, 13, 14, 12, 14, 15,
    16, 17, 18, 16, 18, 19,
    20, 21, 22, 20, 22, 23,
  ]);

  return { positions, normals, uvs, indices };
}

function addBoxMesh(
  doc: Document,
  buffer: ReturnType<Document['createBuffer']>,
  name: string,
  w: number,
  h: number,
  d: number,
  material: Material,
): Mesh {
  const { positions, normals, uvs, indices } = createBoxGeometryData(w, h, d);
  const posAcc = doc.createAccessor(`${name}_pos`).setType('VEC3').setArray(positions).setBuffer(buffer);
  const normAcc = doc.createAccessor(`${name}_norm`).setType('VEC3').setArray(normals).setBuffer(buffer);
  const uvAcc = doc.createAccessor(`${name}_uv`).setType('VEC2').setArray(uvs).setBuffer(buffer);
  const idxAcc = doc.createAccessor(`${name}_idx`).setType('SCALAR').setArray(indices).setBuffer(buffer);

  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', posAcc)
    .setAttribute('NORMAL', normAcc)
    .setAttribute('TEXCOORD_0', uvAcc)
    .setIndices(idxAcc)
    .setMaterial(material);

  return doc.createMesh(name).addPrimitive(prim);
}

function eulerYToQuat(radY: number): [number, number, number, number] {
  const half = radY / 2;
  return [0, Math.sin(half), 0, Math.cos(half)];
}

/**
 * Shared headless TypeScript .glb assembler using @gltf-transform/core.
 * Produces Godot 4.8-ready .glb files with:
 * - Architectural ground slab & walls (with real doorway/window cutouts)
 * - Godot auto-collision nodes suffixed with `-col`
 * - Embedded 512x512 albedo/normal/roughness PBR textures
 * - Placed prop meshes & BlenderKit proxy nodes carrying extras metadata
 */
export async function assembleSceneGlb(params: {
  blueprint: SceneBlueprint;
  albedoPng?: Buffer;
  normalPng?: Buffer;
  roughnessPng?: Buffer;
}): Promise<Uint8Array> {
  const { blueprint, albedoPng, normalPng, roughnessPng } = params;
  const doc = new Document();
  const buffer = doc.createBuffer('scene_buffer');
  const scene = doc.createScene(blueprint.sceneId);
  const rootNode = doc.createNode(`${blueprint.sceneId}_root`).setExtras({
    mapa_id: blueprint.mapaId,
    parent_mapa_id: blueprint.parentMapaId ?? null,
    kit: blueprint.kit,
    scope: blueprint.scope,
    framing: blueprint.framing,
    generator: 'GOBLIN-SCENE-STUDIO',
  });
  scene.addChild(rootNode);

  // Embedded textures
  const albedoTex = albedoPng
    ? doc.createTexture(`${blueprint.sceneId}_albedo`).setMimeType('image/png').setImage(new Uint8Array(albedoPng))
    : null;
  const normalTex = normalPng
    ? doc.createTexture(`${blueprint.sceneId}_normal`).setMimeType('image/png').setImage(new Uint8Array(normalPng))
    : null;
  const roughTex = roughnessPng
    ? doc.createTexture(`${blueprint.sceneId}_roughness`).setMimeType('image/png').setImage(new Uint8Array(roughnessPng))
    : null;

  const archMat = doc
    .createMaterial(`mat_${blueprint.sceneId}_arch`)
    .setBaseColorFactor(hexToLinearFactor(blueprint.palette.primary))
    .setRoughnessFactor(0.86)
    .setMetallicFactor(0.08);
  if (albedoTex) archMat.setBaseColorTexture(albedoTex);
  if (normalTex) archMat.setNormalTexture(normalTex);
  if (roughTex) archMat.setMetallicRoughnessTexture(roughTex);

  const floorMat = doc
    .createMaterial(`mat_${blueprint.sceneId}_floor`)
    .setBaseColorFactor(hexToLinearFactor(blueprint.palette.secondary))
    .setRoughnessFactor(0.72)
    .setMetallicFactor(0.05);
  if (albedoTex) floorMat.setBaseColorTexture(albedoTex);
  if (normalTex) floorMat.setNormalTexture(normalTex);

  const floors =
    blueprint.floors && blueprint.floors.length > 0
      ? [...blueprint.floors].sort((a, b) => a.level - b.level)
      : [{ level: 0, name: 'Térreo', elevationY: 0, ceilingHeight: blueprint.envelope.height }];

  const getFloorElevation = (level: number | undefined): number => {
    const lv = level ?? 0;
    const found = floors.find((f) => f.level === lv);
    return found ? found.elevationY : 0;
  };

  // 1. Ground slab (level 0) + intermediate / basement floor slabs with `-col` suffix
  const slabMesh = addBoxMesh(
    doc,
    buffer,
    'FloorSlab_L0-col',
    blueprint.envelope.width,
    0.2,
    blueprint.envelope.depth,
    floorMat,
  );
  const slabNode = doc
    .createNode('FloorSlab_L0-col')
    .setMesh(slabMesh)
    .setTranslation([0, -0.2, 0]);
  rootNode.addChild(slabNode);

  for (const fl of floors) {
    if (fl.level === 0) continue;
    const flZones = blueprint.zones.filter((z) => (z.floorLevel ?? 0) === fl.level);
    if (flZones.length > 0) {
      flZones.forEach((z, zi) => {
        const zMesh = addBoxMesh(
          doc,
          buffer,
          `FloorSlab_L${fl.level}_${zi}-col`,
          z.width,
          0.18,
          z.depth,
          floorMat,
        );
        const zNode = doc
          .createNode(`FloorSlab_L${fl.level}_${zi}-col`)
          .setMesh(zMesh)
          .setTranslation([z.x, fl.elevationY - 0.18, z.z]);
        rootNode.addChild(zNode);
      });
    } else {
      const fullMesh = addBoxMesh(
        doc,
        buffer,
        `FloorSlab_L${fl.level}-col`,
        blueprint.envelope.width,
        0.18,
        blueprint.envelope.depth,
        floorMat,
      );
      const fullNode = doc
        .createNode(`FloorSlab_L${fl.level}-col`)
        .setMesh(fullMesh)
        .setTranslation([0, fl.elevationY - 0.18, 0]);
      rootNode.addChild(fullNode);
    }
  }

  // 2. Architectural walls (positioned at each floor's elevationY) with `-col` suffix
  const buildWall = (wall: WallSegment, idx: number) => {
    const dx = wall.x2 - wall.x1;
    const dz = wall.z2 - wall.z1;
    const length = Math.hypot(dx, dz);
    if (length < 0.2) return;
    const angle = -Math.atan2(dz, dx);
    const elevY = getFloorElevation(wall.floorLevel);
    const wallGroup = doc
      .createNode(`Wall_L${wall.floorLevel ?? 0}_${idx}_${wall.id}`)
      .setTranslation([wall.x1, elevY, wall.z1])
      .setRotation(eulerYToQuat(angle));

    const addSeg = (segName: string, startAlong: number, segLen: number, yBase: number, segH: number) => {
      if (segLen < 0.1 || segH < 0.1) return;
      const mesh = addBoxMesh(doc, buffer, `${segName}-col`, segLen, segH, wall.thickness, archMat);
      const node = doc
        .createNode(`${segName}-col`)
        .setMesh(mesh)
        .setTranslation([startAlong + segLen / 2, yBase, 0]);
      wallGroup.addChild(node);
    };

    if (wall.hasDoor) {
      const doorW = Math.min(length - 0.6, wall.doorWidth ?? 1.3);
      const doorH = Math.min(wall.height - 0.3, wall.doorHeight ?? 2.35);
      const center = Math.max(doorW / 2 + 0.2, Math.min(length - doorW / 2 - 0.2, length * (wall.doorOffset ?? 0.5)));
      addSeg(`${wall.id}_L`, 0, center - doorW / 2, 0, wall.height);
      addSeg(`${wall.id}_R`, center + doorW / 2, length - (center + doorW / 2), 0, wall.height);
      addSeg(`${wall.id}_lintel`, center - doorW / 2, doorW, doorH, wall.height - doorH);
    } else if (wall.hasWindow) {
      const winW = Math.min(length - 0.6, wall.windowWidth ?? 1.8);
      const sill = Math.min(wall.height - 1.0, wall.windowSill ?? 1.05);
      const winH = Math.min(wall.height - sill - 0.25, wall.windowHeight ?? 1.35);
      const center = Math.max(winW / 2 + 0.2, Math.min(length - winW / 2 - 0.2, length * (wall.windowOffset ?? 0.5)));
      addSeg(`${wall.id}_L`, 0, center - winW / 2, 0, wall.height);
      addSeg(`${wall.id}_R`, center + winW / 2, length - (center + winW / 2), 0, wall.height);
      addSeg(`${wall.id}_sill`, center - winW / 2, winW, 0, sill);
      addSeg(`${wall.id}_head`, center - winW / 2, winW, sill + winH, wall.height - (sill + winH));
    } else {
      addSeg(`${wall.id}_full`, 0, length, 0, wall.height);
    }

    rootNode.addChild(wallGroup);
  };

  blueprint.walls.forEach(buildWall);

  // 3. Optional roof slab over top floor indoor footprint (leaves outdoor parking open-air)
  const topFloor = floors[floors.length - 1];
  if (!blueprint.cutawayCeiling && blueprint.framing !== 'exterior' && topFloor) {
    const roofY = topFloor.elevationY + topFloor.ceilingHeight;
    const topIndoorZones = blueprint.zones.filter(
      (z) => (z.floorLevel ?? 0) === topFloor.level && !z.isOutdoor,
    );
    if (topIndoorZones.length > 0) {
      topIndoorZones.forEach((z, idx) => {
        const roofMesh = addBoxMesh(
          doc,
          buffer,
          `RoofSlab_${idx}-col`,
          z.width + 0.35,
          0.18,
          z.depth + 0.35,
          archMat,
        );
        const roofNode = doc
          .createNode(`RoofSlab_${idx}-col`)
          .setMesh(roofMesh)
          .setTranslation([z.x, roofY, z.z]);
        rootNode.addChild(roofNode);
      });
    } else {
      const roofMesh = addBoxMesh(
        doc,
        buffer,
        'RoofSlab-col',
        blueprint.envelope.width + 0.4,
        0.18,
        blueprint.envelope.depth + 0.4,
        archMat,
      );
      const roofNode = doc
        .createNode('RoofSlab-col')
        .setMesh(roofMesh)
        .setTranslation([0, roofY, 0]);
      rootNode.addChild(roofNode);
    }
  }

  // 4. Placed props & BlenderKit proxies
  blueprint.assets.forEach((asset: PlacedAsset, idx: number) => {
    const propMat = doc
      .createMaterial(`mat_prop_${idx}`)
      .setBaseColorFactor(hexToLinearFactor(asset.color || blueprint.palette.accent))
      .setRoughnessFactor(asset.archetype === 'neon_sign' ? 0.3 : 0.8)
      .setMetallicFactor(
        asset.archetype === 'turbine_unit' || asset.archetype === 'iron_gate' ? 0.65 : 0.15,
      );

    const safeName = asset.id.replace(/[^a-zA-Z0-9_]/g, '_');
    const colSuffix =
      asset.socketType === 'underground_link' || asset.archetype === 'neon_sign' ? '' : '-col';
    const mesh = addBoxMesh(
      doc,
      buffer,
      `${safeName}${colSuffix}`,
      Math.max(0.2, asset.dimensions.x),
      Math.max(0.08, asset.dimensions.y),
      Math.max(0.2, asset.dimensions.z),
      propMat,
    );

    const propNode = doc
      .createNode(`${safeName}${colSuffix}`)
      .setMesh(mesh)
      .setTranslation([asset.position.x, asset.position.y, asset.position.z])
      .setRotation(eulerYToQuat(asset.rotation.y))
      .setScale([asset.scale.x, asset.scale.y, asset.scale.z])
      .setExtras({
        archetype: asset.archetype,
        floor_level: asset.floorLevel ?? 0,
        source: asset.source,
        asset_id: asset.assetId ?? null,
        license: asset.license ?? 'CC0 / Studio Procedural',
        needs_local_blender: Boolean(asset.needsLocalBlender),
        socket_type: asset.socketType ?? 'prop',
      });

    rootNode.addChild(propNode);
  });

  const io = new NodeIO();
  return io.writeBinary(doc);
}
