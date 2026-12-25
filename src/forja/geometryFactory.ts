import * as THREE from 'three';
import type {
  DecalModelo,
  LightingStudioState,
  LodNivel,
  MaterialModelo,
  ModeloJson,
  PecaModelo,
  ShaderPresetId,
  TipoPrimitiva,
} from '../../shared/forjaTypes';
import {
  createDetailSubPalette,
  tryBuildDetailedPiece,
} from './detailBuilder';
import {
  buildMaterialForShader,
  createOutlineMaterial,
} from './shaderEngine';
import {
  generateDecalTexture,
  type PbrTextureSet,
} from './textureSynth';

export interface ArticulationHandle {
  peca: PecaModelo;
  pivotGroup: THREE.Group;
  basePosition: THREE.Vector3;
  baseRotation: THREE.Euler;
}

export interface BuiltModelResult {
  rootGroup: THREE.Group;
  articulations: Map<string, ArticulationHandle>;
  pieceGroups: Map<string, THREE.Group>;
  meshCount: number;
  triangleCount: number;
  bounds: { x: number; y: number; z: number };
  dispose: () => void;
}

const DEG2RAD = Math.PI / 180;

/**
 * Reprojects UVs using metric triplanar box projection (tileMeters per UV repeat)
 * so long walls, bus flanks, roofs, and slabs never stretch textures horizontally or vertically.
 */
function applyMetricBoxUVs(geo: THREE.BufferGeometry, tileMeters = 1.6): THREE.BufferGeometry {
  const pos = geo.getAttribute('position');
  if (!pos) return geo;
  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  const norm = geo.getAttribute('normal');
  const uvArr = new Float32Array(pos.count * 2);
  const invTile = 1 / Math.max(0.25, tileMeters);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm ? norm.getX(i) : 0);
    const ny = Math.abs(norm ? norm.getY(i) : 1);
    const nz = Math.abs(norm ? norm.getZ(i) : 0);

    let u = 0;
    let v = 0;
    if (ny >= nx && ny >= nz) {
      // Top / bottom face -> XZ
      u = x * invTile;
      v = z * invTile;
    } else if (nx >= ny && nx >= nz) {
      // Left / right face -> ZY
      u = z * invTile;
      v = y * invTile;
    } else {
      // Front / back face -> XY
      u = x * invTile;
      v = y * invTile;
    }
    uvArr[i * 2] = u;
    uvArr[i * 2 + 1] = v;
  }

  geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  return geo;
}

/**
 * Creates Three.js geometry for all 9 supported architectural & mechanical primitives.
 */
export function createPrimitiveGeometry(
  tipo: TipoPrimitiva,
  dims: [number, number, number],
  pieceId = '',
  lod: LodNivel = 'high',
): THREE.BufferGeometry {
  const dx = Math.max(0.015, Math.abs(dims[0] || 0.2));
  const dy = Math.max(0.015, Math.abs(dims[1] || 0.2));
  const dz = Math.max(0.015, Math.abs(dims[2] || 0.2));
  const radialSegs = /octogon/i.test(pieceId)
    ? 8
    : /piramide|quadrad/i.test(pieceId)
      ? 4
      : lod === 'low'
        ? 12
        : lod === 'mid'
          ? 20
          : 32;

  switch (tipo) {
    case 'box': {
      // On HIGH LOD, apply subtle architectural bevel to medium/large non-thin slabs so edges catch real specular highlights
      const minDim = Math.min(dx, dy, dz);
      if (lod === 'high' && minDim >= 0.18 && dx <= 20 && dy <= 20 && dz <= 20) {
        const b = Math.min(0.028, minDim * 0.075);
        const hw = Math.max(0.02, dx * 0.5 - b);
        const hh = Math.max(0.02, dy * 0.5 - b);
        const shape = new THREE.Shape();
        shape.moveTo(-hw, -hh);
        shape.lineTo(hw, -hh);
        shape.lineTo(hw, hh);
        shape.lineTo(-hw, hh);
        shape.closePath();
        const depth = Math.max(0.02, dz - b * 2);
        const geo = new THREE.ExtrudeGeometry(shape, {
          depth,
          bevelEnabled: true,
          bevelThickness: b,
          bevelSize: b,
          bevelSegments: 2,
        });
        geo.translate(0, 0, -depth * 0.5);
        geo.computeVertexNormals();
        return applyMetricBoxUVs(geo, 1.8);
      }
      return applyMetricBoxUVs(new THREE.BoxGeometry(dx, dy, dz), 1.8);
    }

    case 'cylinder': {
      const radius = Math.max(0.01, (dx + dz) * 0.25);
      return new THREE.CylinderGeometry(radius, radius, dy, radialSegs);
    }

    case 'cone': {
      // Exact rectangular 4-slope hipped/pyramidal roof (no 30% inscribed-circle shrinkage or 45° skew!)
      if (/piramide|4_aguas|quatro_aguas|hip|quadrad/i.test(pieceId)) {
        const hw = dx * 0.5;
        const hh = dy * 0.5;
        const hd = dz * 0.5;
        const ridgeAlongX = dx >= dz;
        const ridgeHalf = Math.max(0, Math.abs(dx - dz) * 0.42);
        const r1: [number, number, number] = ridgeAlongX ? [-ridgeHalf, hh, 0] : [0, hh, -ridgeHalf];
        const r2: [number, number, number] = ridgeAlongX ? [ridgeHalf, hh, 0] : [0, hh, ridgeHalf];

        const fl: [number, number, number] = [-hw, -hh, hd];
        const fr: [number, number, number] = [hw, -hh, hd];
        const br: [number, number, number] = [hw, -hh, -hd];
        const bl: [number, number, number] = [-hw, -hh, -hd];

        const positions: number[] = [];
        const uvs: number[] = [];
        const pushTri = (
          a: [number, number, number],
          b: [number, number, number],
          c: [number, number, number],
          uScale = 0.5,
        ) => {
          positions.push(...a, ...b, ...c);
          // World-scaled planar UVs for clean roof tile mapping
          uvs.push(
            (a[0] + a[2]) * uScale, a[1] * uScale,
            (b[0] + b[2]) * uScale, b[1] * uScale,
            (c[0] + c[2]) * uScale, c[1] * uScale,
          );
        };

        if (ridgeAlongX) {
          // Front trapezoidal slope (+Z)
          pushTri(fl, fr, r2);
          pushTri(fl, r2, r1);
          // Back trapezoidal slope (-Z)
          pushTri(br, bl, r1);
          pushTri(br, r1, r2);
          // Left hip triangle (-X)
          pushTri(bl, fl, r1);
          // Right hip triangle (+X)
          pushTri(fr, br, r2);
        } else {
          // Left trapezoidal slope (-X)
          pushTri(bl, fl, r2);
          pushTri(bl, r2, r1);
          // Right trapezoidal slope (+X)
          pushTri(fr, br, r1);
          pushTri(fr, r1, r2);
          // Front hip triangle (+Z)
          pushTri(fl, fr, r2);
          // Back hip triangle (-Z)
          pushTri(br, bl, r1);
        }
        // Underside soffit (flat bottom)
        pushTri(fl, bl, br);
        pushTri(fl, br, fr);

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.computeVertexNormals();
        return geo;
      }

      const radius = Math.max(0.01, (dx + dz) * 0.25);
      const geo = new THREE.ConeGeometry(radius, dy, radialSegs);
      if (radialSegs === 4) {
        geo.rotateY(Math.PI / 4);
      }
      return geo;
    }

    case 'prism': {
      // Triangular pitched gable roof: width dx (base across X), height dy, length dz (ridge along Z)
      const hw = dx * 0.5;
      const hh = dy * 0.5;
      const shape = new THREE.Shape();
      shape.moveTo(-hw, -hh);
      shape.lineTo(hw, -hh);
      shape.lineTo(0, hh);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: dz,
        bevelEnabled: false,
      });
      geo.translate(0, 0, -dz * 0.5);
      geo.computeVertexNormals();
      return applyMetricBoxUVs(geo, 1.6);
    }

    case 'sphere': {
      const geo = new THREE.SphereGeometry(0.5, 22, 16);
      geo.scale(dx, dy, dz);
      return geo;
    }

    case 'torus': {
      const majorR = Math.max(0.03, Math.max(dx, dy) * 0.4);
      const tubeR = Math.max(0.01, Math.min(dz * 0.4, majorR * 0.3));
      const geo = new THREE.TorusGeometry(majorR, tubeR, 14, 28);
      return geo;
    }

    case 'plane':
      return new THREE.PlaneGeometry(dx, dy);

    case 'arch': {
      const spanHalf = dx * 0.5;
      const hh = dy * 0.5;
      const isBridgeParabolic = /(ponte|bridge|parabol|viaduto)/i.test(pieceId);

      if (isBridgeParabolic) {
        // Open parabolic structural bridge arch rib
        const archThick = Math.max(0.08, Math.min(dx, dy) * 0.14);
        const shape = new THREE.Shape();
        const segs = 28;
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          const x = -spanHalf + t * dx;
          const u = (t - 0.5) * 2;
          const y = -hh + (1 - u * u) * dy;
          if (i === 0) shape.moveTo(x, y);
          else shape.lineTo(x, y);
        }
        const innerHalf = Math.max(0.02, spanHalf - archThick);
        const innerH = Math.max(0.02, dy - archThick);
        for (let i = segs; i >= 0; i--) {
          const t = i / segs;
          const x = -innerHalf + t * (innerHalf * 2);
          const u = (t - 0.5) * 2;
          const y = -hh + (1 - u * u) * innerH;
          shape.lineTo(x, y);
        }
        shape.closePath();

        const extrude = new THREE.ExtrudeGeometry(shape, {
          depth: dz,
          bevelEnabled: true,
          bevelThickness: Math.min(0.03, dz * 0.1),
          bevelSize: Math.min(0.025, archThick * 0.12),
          bevelSegments: 2,
        });
        extrude.translate(0, 0, -dz * 0.5);
        extrude.computeVertexNormals();
        return extrude;
      }

      // Architectural spandrel masonry arch (flat top flush with beams/roof, smooth elliptical/semicircular intrados cutout underneath!)
      const jambW = Math.max(0.06, Math.min(dx * 0.12, 0.24));
      const crownThick = Math.max(0.12, Math.min(dy * 0.28, 0.36));
      const innerHalf = Math.max(0.08, spanHalf - jambW);
      const archRise = Math.max(0.08, dy - crownThick);
      const segs = 24;

      const shape = new THREE.Shape();
      // Start bottom-left, go up left edge to flat top-left, across flat top to top-right, down right edge to bottom-right
      shape.moveTo(-spanHalf, -hh);
      shape.lineTo(-spanHalf, hh);
      shape.lineTo(spanHalf, hh);
      shape.lineTo(spanHalf, -hh);
      shape.lineTo(innerHalf, -hh);
      // Trace semicircular/elliptical intrados curve back from right (+innerHalf) over crown to left (-innerHalf)
      for (let i = 0; i <= segs; i++) {
        const theta = (i / segs) * Math.PI; // 0 (right) -> PI (left)
        const x = Math.cos(theta) * innerHalf;
        const y = -hh + Math.sin(theta) * archRise;
        shape.lineTo(x, y);
      }
      shape.closePath();

      const extrude = new THREE.ExtrudeGeometry(shape, {
        depth: dz,
        bevelEnabled: true,
        bevelThickness: Math.min(0.022, dz * 0.08),
        bevelSize: Math.min(0.018, jambW * 0.12),
        bevelSegments: 2,
      });
      extrude.translate(0, 0, -dz * 0.5);
      extrude.computeVertexNormals();
      return applyMetricBoxUVs(extrude, 1.6);
    }

    case 'extrude': {
      // Chamfered architectural block / molded frame
      const hw = dx * 0.5;
      const hh = dy * 0.5;
      const c = Math.min(hw, hh) * 0.12;
      const shape = new THREE.Shape();
      shape.moveTo(-hw + c, -hh);
      shape.lineTo(hw - c, -hh);
      shape.lineTo(hw, -hh + c);
      shape.lineTo(hw, hh - c);
      shape.lineTo(hw - c, hh);
      shape.lineTo(-hw + c, hh);
      shape.lineTo(-hw, hh - c);
      shape.lineTo(-hw, -hh + c);
      shape.closePath();

      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: dz,
        bevelEnabled: true,
        bevelThickness: Math.min(0.04, dz * 0.12),
        bevelSize: Math.min(0.03, c),
        bevelSegments: 2,
      });
      geo.translate(0, 0, -dz * 0.5);
      geo.computeVertexNormals();
      return applyMetricBoxUVs(geo, 1.6);
    }

    case 'lathe': {
      // Turned architectural / mechanical profile
      const r = Math.max(0.02, (dx + dz) * 0.25);
      const pts: THREE.Vector2[] = [
        new THREE.Vector2(0.001, -dy * 0.5),
        new THREE.Vector2(r * 0.95, -dy * 0.5),
        new THREE.Vector2(r, -dy * 0.35),
        new THREE.Vector2(r * 0.72, -dy * 0.1),
        new THREE.Vector2(r * 0.88, dy * 0.2),
        new THREE.Vector2(r * 0.55, dy * 0.42),
        new THREE.Vector2(0.001, dy * 0.5),
      ];
      return new THREE.LatheGeometry(pts, 24);
    }

    default:
      return new THREE.BoxGeometry(dx, dy, dz);
  }
}

export interface BuildModelOptions {
  textureCache: Map<string, PbrTextureSet>;
  shaderPreset: ShaderPresetId;
  lightState: LightingStudioState;
  lod: LodNivel;
  cutawayMode: boolean;
  hiddenPartIds: Set<string>;
  selectedPartId: string | null;
  maxAnisotropy: number;
  shadowsEnabled: boolean;
  onAsyncAssetReady?: () => void;
}

/**
 * Builds the entire hierarchical Three.js model from MODELO.JSON, preserving
 * exact node names, local pivot articulations, PBR/stylized shaders, outlines, and decals.
 */
export function buildHierarchicalModel(
  modelo: ModeloJson,
  options: BuildModelOptions,
): BuiltModelResult {
  const rootGroup = new THREE.Group();
  rootGroup.name = modelo.modelo_id || 'modelo_root';

  const disposablesGeo: THREE.BufferGeometry[] = [];
  const disposablesMat: THREE.Material[] = [];
  const disposablesTex: THREE.Texture[] = [];

  const materialMap = new Map<string, MaterialModelo>();
  for (const m of modelo.materiais) {
    materialMap.set(m.id, m);
  }
  const fallbackMaterial: MaterialModelo = modelo.materiais[0] || {
    id: 'mat_default',
    nome: 'Default',
    descricao_textura: 'Concreto neutro',
    cor_base_hex: '#8a929c',
    roughness: 0.7,
    metalness: 0.1,
    emissive_hex: '#000000',
    emissive_strength: 0,
    padrao_procedural: 'concrete',
  };

  // Cache Three.js material variants (normal vs cutaway-shell) per MaterialModelo id
  const builtMaterials = new Map<string, THREE.Material>();
  const getThreeMaterial = (matId: string, isCutawayTarget: boolean): THREE.Material => {
    const cacheKey = `${matId}::${options.cutawayMode && isCutawayTarget ? 'cut' : 'solid'}`;
    const existing = builtMaterials.get(cacheKey);
    if (existing) return existing;

    const spec = materialMap.get(matId) || fallbackMaterial;
    const pbrSet = options.textureCache.get(spec.id);
    if (!pbrSet) {
      const simple = new THREE.MeshStandardMaterial({
        name: spec.id,
        color: spec.cor_base_hex,
        roughness: spec.roughness,
        metalness: spec.metalness,
      });
      disposablesMat.push(simple);
      builtMaterials.set(cacheKey, simple);
      return simple;
    }

    const built = buildMaterialForShader(
      spec,
      pbrSet,
      options.shaderPreset,
      options.lightState,
      options.cutawayMode,
      isCutawayTarget,
    );
    disposablesMat.push(built);
    builtMaterials.set(cacheKey, built);
    return built;
  };

  const outlineMat = createOutlineMaterial(options.shaderPreset);
  if (outlineMat) {
    disposablesMat.push(outlineMat);
  }

  const pieceGroups = new Map<string, THREE.Group>();
  const articulations = new Map<string, ArticulationHandle>();
  const pieceContentAnchors = new Map<string, THREE.Group>();

  const subPalette = createDetailSubPalette(disposablesMat);

  // Detect if model has interior pieces so cutaway targets outer structural shells intelligently
  const hasInteriorPieces = modelo.pecas.some((p) => p.funcao === 'interior');

  // Pass 1: Create every piece's pivotGroup + detailed multi-part assembly or primitive mesh
  for (const peca of modelo.pecas) {
    const px = peca.pivo_local?.[0] ?? 0;
    const py = peca.pivo_local?.[1] ?? 0;
    const pz = peca.pivo_local?.[2] ?? 0;

    // Pivot group is positioned at peca.posicao_m + pivo_local so rotations happen cleanly around pivo_local
    const pivotGroup = new THREE.Group();
    pivotGroup.name = peca.id;
    pivotGroup.position.set(
      peca.posicao_m[0] + px,
      peca.posicao_m[1] + py,
      peca.posicao_m[2] + pz,
    );
    pivotGroup.rotation.set(
      peca.rotacao_deg[0] * DEG2RAD,
      peca.rotacao_deg[1] * DEG2RAD,
      peca.rotacao_deg[2] * DEG2RAD,
    );

    // Inner offset group restores piece center relative to pivot so child pieces & decals stay aligned with piece origin
    const innerOrigin = new THREE.Group();
    innerOrigin.name = `${peca.id}_origin`;
    innerOrigin.position.set(-px, -py, -pz);
    pivotGroup.add(innerOrigin);

    const isCutawayTarget =
      options.cutawayMode &&
      hasInteriorPieces &&
      (peca.funcao === 'estrutural' || peca.funcao === 'ornamento') &&
      !/(chassi|piso|solo|patio|fundacao|base|terreno|escad|laje|chao)/i.test(peca.id);

    const mat = getThreeMaterial(peca.material_id, isCutawayTarget);

    // Attempt semantic multi-part high-detail assembly (wheels, stairs, beds, doors, portcullis, furniture, etc.)
    const builtDetailed = tryBuildDetailedPiece(
      innerOrigin,
      {
        peca,
        categoria: modelo.categoria,
        lod: options.lod,
        primaryMaterial: mat,
        cutawayActive: options.cutawayMode,
        isCutawayTarget,
        shadowsEnabled: options.shadowsEnabled,
        outlineMaterial: outlineMat,
        disposablesGeo,
        disposablesMat,
      },
      subPalette,
    );

    if (!builtDetailed) {
      const geo = createPrimitiveGeometry(peca.tipo_primitiva, peca.dimensoes_m, peca.id, options.lod);
      disposablesGeo.push(geo);

      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `${peca.id}_mesh`;
      mesh.castShadow = options.shadowsEnabled && !isCutawayTarget && peca.funcao !== 'vidro';
      mesh.receiveShadow = options.shadowsEnabled;
      mesh.userData = { pecaId: peca.id, funcao: peca.funcao };
      innerOrigin.add(mesh);

      // Add inverted-hull outline mesh for stylized presets
      if (outlineMat && !isCutawayTarget && peca.funcao !== 'vidro' && peca.funcao !== 'emissivo') {
        const outlineMesh = new THREE.Mesh(geo, outlineMat);
        outlineMesh.name = `${peca.id}_outline`;
        outlineMesh.userData = { isOutline: true };
        innerOrigin.add(outlineMesh);
      }
    }

    // Highlight selected piece subtly with an unobtrusive bounding wireframe cage
    if (options.selectedPartId === peca.id) {
      const boxRef = new THREE.BoxGeometry(
        Math.max(0.05, Math.abs(peca.dimensoes_m[0])),
        Math.max(0.05, Math.abs(peca.dimensoes_m[1])),
        Math.max(0.05, Math.abs(peca.dimensoes_m[2])),
      );
      const edges = new THREE.EdgesGeometry(boxRef);
      boxRef.dispose();
      const lineMat = new THREE.LineBasicMaterial({ color: '#f5b041', transparent: true, opacity: 0.9 });
      disposablesGeo.push(edges);
      disposablesMat.push(lineMat);
      const wire = new THREE.LineSegments(edges, lineMat);
      wire.name = `${peca.id}_selection`;
      wire.userData = { isHelper: true };
      innerOrigin.add(wire);
    }

    pivotGroup.visible = !options.hiddenPartIds.has(peca.id);

    pieceGroups.set(peca.id, pivotGroup);
    pieceContentAnchors.set(peca.id, innerOrigin);

    if (peca.articulacao && peca.articulacao.tipo !== 'fixa') {
      articulations.set(peca.id, {
        peca,
        pivotGroup,
        basePosition: pivotGroup.position.clone(),
        baseRotation: pivotGroup.rotation.clone(),
      });
    }
  }

  // Pass 2: Wire parent-child hierarchy cleanly (preventing cycles)
  for (const peca of modelo.pecas) {
    const group = pieceGroups.get(peca.id);
    if (!group) continue;
    const parentAnchor =
      peca.parent_id && peca.parent_id !== 'root' && peca.parent_id !== peca.id
        ? pieceContentAnchors.get(peca.parent_id)
        : undefined;
    if (parentAnchor) {
      parentAnchor.add(group);
    } else {
      rootGroup.add(group);
    }
  }

  // Pass 3: Attach decals onto target pieces (with automatic surface-face clearance so decals NEVER Z-fight or bury)
  const pecaById = new Map(modelo.pecas.map((p) => [p.id, p]));
  for (const decal of modelo.decals) {
    attachDecalMesh(
      decal,
      pieceContentAnchors.get(decal.alvo_peca_id) || rootGroup,
      pecaById.get(decal.alvo_peca_id),
      options.maxAnisotropy,
      disposablesGeo,
      disposablesMat,
      disposablesTex,
      options.onAsyncAssetReady,
    );
  }

  // Compute exact mesh/triangle counts and bounding box
  rootGroup.updateMatrixWorld(true);
  let meshCount = 0;
  let triangleCount = 0;
  const box = new THREE.Box3();

  rootGroup.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.userData?.isOutline || obj.userData?.isHelper || !obj.visible) return;
    // Check ancestor visibility
    let curr: THREE.Object3D | null = obj;
    while (curr) {
      if (!curr.visible) return;
      curr = curr.parent;
    }
    meshCount += 1;
    const g = obj.geometry;
    if (g.index) {
      triangleCount += Math.floor(g.index.count / 3);
    } else if (g.attributes.position) {
      triangleCount += Math.floor(g.attributes.position.count / 3);
    }
    box.expandByObject(obj);
  });

  const size = new THREE.Vector3();
  if (!box.isEmpty()) {
    box.getSize(size);
  }

  return {
    rootGroup,
    articulations,
    pieceGroups,
    meshCount,
    triangleCount,
    bounds: {
      x: Number(size.x.toFixed(2)),
      y: Number(size.y.toFixed(2)),
      z: Number(size.z.toFixed(2)),
    },
    dispose: () => {
      for (const g of disposablesGeo) g.dispose();
      for (const m of disposablesMat) m.dispose();
      for (const t of disposablesTex) t.dispose();
    },
  };
}

function attachDecalMesh(
  decal: DecalModelo,
  parent: THREE.Object3D,
  hostPeca: PecaModelo | undefined,
  maxAnisotropy: number,
  disposablesGeo: THREE.BufferGeometry[],
  disposablesMat: THREE.Material[],
  disposablesTex: THREE.Texture[],
  onReady?: () => void,
): void {
  const tex = generateDecalTexture(decal, maxAnisotropy, onReady);
  disposablesTex.push(tex);

  const w = Math.max(0.05, Math.abs(decal.escala[0] || 0.5));
  const h = Math.max(0.05, Math.abs(decal.escala[1] || 0.3));
  const geo = new THREE.PlaneGeometry(w, h);
  disposablesGeo.push(geo);

  const isLed = /(letreiro|led|display|destino|linha|rota|centro|estacao|terminal)/i.test(
    `${decal.id} ${decal.texto_ou_descricao}`,
  );

  const mat = new THREE.MeshStandardMaterial({
    name: `decal_${decal.id}`,
    map: tex,
    emissive: isLed ? new THREE.Color('#ffffff') : new THREE.Color('#000000'),
    emissiveMap: isLed ? tex : null,
    emissiveIntensity: isLed ? 1.15 : 0,
    transparent: true,
    alphaTest: 0.04,
    roughness: isLed ? 0.25 : 0.65,
    metalness: 0.05,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -8,
    polygonOffsetUnits: -8,
    depthWrite: false,
  });
  disposablesMat.push(mat);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = decal.id;
  let lx = decal.posicao_local[0];
  let ly = decal.posicao_local[1];
  let lz = decal.posicao_local[2];

  mesh.rotation.set(
    decal.rotacao_deg[0] * DEG2RAD,
    decal.rotacao_deg[1] * DEG2RAD,
    decal.rotacao_deg[2] * DEG2RAD,
  );

  // Guarantee decal sits cleanly OUTSIDE its host piece's outer face (+0.022m clearance) so it NEVER Z-fights or clips inside!
  if (hostPeca) {
    const hx = Math.abs(hostPeca.dimensoes_m[0]) * 0.5;
    const hy = Math.abs(hostPeca.dimensoes_m[1]) * 0.5;
    const hz = Math.abs(hostPeca.dimensoes_m[2]) * 0.5;
    const normal = new THREE.Vector3(0, 0, 1).applyEuler(mesh.rotation);
    const clearance = 0.022;

    if (Math.abs(normal.z) >= Math.abs(normal.x) && Math.abs(normal.z) >= Math.abs(normal.y)) {
      const sign = normal.z >= 0 ? 1 : -1;
      if (sign > 0 && lz < hz + clearance) lz = hz + clearance;
      if (sign < 0 && lz > -(hz + clearance)) lz = -(hz + clearance);
    } else if (Math.abs(normal.x) >= Math.abs(normal.y)) {
      const sign = normal.x >= 0 ? 1 : -1;
      if (sign > 0 && lx < hx + clearance) lx = hx + clearance;
      if (sign < 0 && lx > -(hx + clearance)) lx = -(hx + clearance);
    } else {
      const sign = normal.y >= 0 ? 1 : -1;
      if (sign > 0 && ly < hy + clearance) ly = hy + clearance;
      if (sign < 0 && ly > -(hy + clearance)) ly = -(hy + clearance);
    }
  }

  mesh.position.set(lx, ly, lz);
  mesh.renderOrder = 8;
  mesh.userData = { isDecal: true, decalId: decal.id };
  parent.add(mesh);
}

/**
 * Applies current interactive articulation slider values onto the live Three.js pivot groups.
 */
export function applyArticulationValues(
  articulations: Map<string, ArticulationHandle>,
  values: Record<string, number>,
): void {
  for (const [id, handle] of articulations.entries()) {
    const val = values[id] ?? 0;
    const { tipo, eixo } = handle.peca.articulacao;

    handle.pivotGroup.position.copy(handle.basePosition);
    handle.pivotGroup.rotation.copy(handle.baseRotation);

    if (tipo === 'rotacao_dobradica' || tipo === 'roda') {
      const rad = val * DEG2RAD;
      if (eixo === 'x') handle.pivotGroup.rotation.x = handle.baseRotation.x + rad;
      else if (eixo === 'y') handle.pivotGroup.rotation.y = handle.baseRotation.y + rad;
      else handle.pivotGroup.rotation.z = handle.baseRotation.z + rad;
    } else if (tipo === 'deslizante') {
      if (eixo === 'x') handle.pivotGroup.position.x = handle.basePosition.x + val;
      else if (eixo === 'y') handle.pivotGroup.position.y = handle.basePosition.y + val;
      else handle.pivotGroup.position.z = handle.basePosition.z + val;
    }
  }
}
