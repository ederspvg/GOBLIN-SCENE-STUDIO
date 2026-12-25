import * as THREE from 'three';
import type { LodNivel, ModeloCategoria, PecaModelo } from '../../shared/forjaTypes';

export interface DetailBuildContext {
  peca: PecaModelo;
  categoria?: ModeloCategoria;
  lod: LodNivel;
  primaryMaterial: THREE.Material;
  cutawayActive: boolean;
  isCutawayTarget: boolean;
  shadowsEnabled: boolean;
  outlineMaterial: THREE.ShaderMaterial | null;
  disposablesGeo: THREE.BufferGeometry[];
  disposablesMat: THREE.Material[];
}

interface SubPalette {
  chrome: THREE.Material;
  darkMetal: THREE.Material;
  iron: THREE.Material;
  brass: THREE.Material;
  woodDark: THREE.Material;
  woodWarm: THREE.Material;
  stoneTrim: THREE.Material;
  linenWhite: THREE.Material;
  blanketFabric: THREE.Material;
  velvetRed: THREE.Material;
  glassDark: THREE.Material;
  glowWarm: THREE.Material;
  foliage: THREE.Material;
  bookColors: THREE.Material[];
}

function makeStd(
  name: string,
  color: string,
  roughness: number,
  metalness: number,
  emissive = '#000000',
  emissiveIntensity = 0,
  extra?: Partial<THREE.MeshStandardMaterialParameters>,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    name,
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
    ...extra,
  });
}

export function createDetailSubPalette(disposablesMat: THREE.Material[]): SubPalette {
  const track = <T extends THREE.Material>(m: T): T => {
    disposablesMat.push(m);
    return m;
  };
  return {
    chrome: track(makeStd('forja_chrome_alloy', '#cdd4de', 0.24, 0.88)),
    darkMetal: track(makeStd('forja_gunmetal', '#363c46', 0.42, 0.78)),
    iron: track(makeStd('forja_wrought_iron', '#1e2229', 0.56, 0.84)),
    brass: track(makeStd('forja_aged_brass', '#cfa346', 0.3, 0.86)),
    woodDark: track(makeStd('forja_wood_dark', '#4c3322', 0.78, 0.04)),
    woodWarm: track(makeStd('forja_wood_warm', '#7c5536', 0.72, 0.05)),
    stoneTrim: track(makeStd('forja_stone_trim', '#7c817e', 0.88, 0.04)),
    linenWhite: track(makeStd('forja_linen_white', '#e4e1d8', 0.92, 0.0)),
    blanketFabric: track(makeStd('forja_blanket_navy', '#334866', 0.9, 0.02)),
    velvetRed: track(makeStd('forja_velvet_crimson', '#7f1d27', 0.88, 0.03)),
    glassDark: track(
      makeStd('forja_glass_pane', '#233245', 0.14, 0.2, '#1c2b3e', 0.18, {
        transparent: true,
        opacity: 0.62,
      }),
    ),
    glowWarm: track(makeStd('forja_glow_warm', '#ffb554', 0.2, 0.0, '#ff8d24', 3.4)),
    foliage: track(makeStd('forja_foliage', '#3b5e36', 0.88, 0.0)),
    bookColors: [
      track(makeStd('forja_book_1', '#7d2424', 0.85, 0.02)),
      track(makeStd('forja_book_2', '#26446b', 0.85, 0.02)),
      track(makeStd('forja_book_3', '#2e5739', 0.85, 0.02)),
      track(makeStd('forja_book_4', '#8c6630', 0.82, 0.05)),
      track(makeStd('forja_book_5', '#52345c', 0.85, 0.02)),
    ],
  };
}

function addSubMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  ctx: DetailBuildContext,
  suffix: string,
  pos: [number, number, number] = [0, 0, 0],
  rot: [number, number, number] = [0, 0, 0],
  skipOutline = false,
): THREE.Mesh {
  ctx.disposablesGeo.push(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `${ctx.peca.id}_${suffix}`;
  mesh.position.set(pos[0], pos[1], pos[2]);
  mesh.rotation.set(rot[0], rot[1], rot[2]);
  mesh.castShadow = ctx.shadowsEnabled && !ctx.isCutawayTarget && ctx.peca.funcao !== 'vidro';
  mesh.receiveShadow = ctx.shadowsEnabled;
  mesh.userData = { pecaId: ctx.peca.id, funcao: ctx.peca.funcao };
  parent.add(mesh);

  if (
    !skipOutline &&
    ctx.outlineMaterial &&
    !ctx.isCutawayTarget &&
    ctx.peca.funcao !== 'vidro' &&
    ctx.peca.funcao !== 'emissivo'
  ) {
    const out = new THREE.Mesh(geo, ctx.outlineMaterial);
    out.name = `${ctx.peca.id}_${suffix}_outline`;
    out.position.copy(mesh.position);
    out.rotation.copy(mesh.rotation);
    out.userData = { isOutline: true };
    parent.add(out);
  }
  return mesh;
}

/**
 * 1. DETAILED WHEEL ASSEMBLY (Tire with rounded shoulder profile + tread lugs +
 *    deep metallic rim + rim lip rings + 5 alloy spokes + center hubcap + 5 lug bolts!)
 */
function buildWheelAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy, dz] = ctx.peca.dimensoes_m;
  const R = Math.max(0.08, (Math.abs(dx) + Math.abs(dz)) * 0.25);
  const W = Math.max(0.05, Math.abs(dy));
  const halfW = W * 0.5;
  const rimR = R * 0.62;
  const isHigh = ctx.lod === 'high';
  const segs = isHigh ? 32 : 20;

  // Sculpted Lathe Tire Profile (rounded shoulder + tapered sidewalls + inner bead!)
  const tirePts: THREE.Vector2[] = [
    new THREE.Vector2(rimR * 0.96, -halfW * 0.88),
    new THREE.Vector2(R * 0.86, -halfW * 0.98),
    new THREE.Vector2(R * 0.97, -halfW * 0.82),
    new THREE.Vector2(R, -halfW * 0.45),
    new THREE.Vector2(R, halfW * 0.45),
    new THREE.Vector2(R * 0.97, halfW * 0.82),
    new THREE.Vector2(R * 0.86, halfW * 0.98),
    new THREE.Vector2(rimR * 0.96, halfW * 0.88),
    new THREE.Vector2(rimR * 0.96, -halfW * 0.88),
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, segs);
  addSubMesh(parent, tireGeo, ctx.primaryMaterial, ctx, 'pneu_perfil');

  // Circumferential rubber tread lugs on HIGH LOD
  if (isHigh) {
    const treadCount = 20;
    const lugW = (2 * Math.PI * R) / (treadCount * 2.1);
    const lugH = Math.max(0.008, R * 0.042);
    const lugGeo = new THREE.BoxGeometry(lugW, W * 0.72, lugH);
    for (let i = 0; i < treadCount; i++) {
      const a = (i / treadCount) * Math.PI * 2;
      addSubMesh(
        parent,
        lugGeo.clone(),
        ctx.primaryMaterial,
        ctx,
        `sulco_${i + 1}`,
        [Math.sin(a) * (R + lugH * 0.35), 0, Math.cos(a) * (R + lugH * 0.35)],
        [0, a, 0],
        true,
      );
    }
    lugGeo.dispose();
  }

  // Inner metallic wheel barrel (aro interno)
  const barrelGeo = new THREE.CylinderGeometry(rimR, rimR, W * 0.78, segs);
  addSubMesh(parent, barrelGeo, pal.darkMetal, ctx, 'aro_tambor');

  // Raised metallic rim lip rings on BOTH faces (aro externo)
  const lipGeo = new THREE.TorusGeometry(rimR * 0.98, Math.max(0.012, R * 0.055), 10, segs);
  for (const side of [-1, 1] as const) {
    addSubMesh(
      parent,
      lipGeo.clone(),
      pal.chrome,
      ctx,
      side > 0 ? 'aro_borda_ext' : 'aro_borda_int',
      [0, side * halfW * 0.78, 0],
      [Math.PI / 2, 0, 0],
      true,
    );
  }
  lipGeo.dispose();

  // Recessed wheel dish / brake rotor + 5 alloy spokes + central hubcap (calota) + 5 lug bolts (parafusos)
  const spokeCount = 5;
  for (const side of [-1, 1] as const) {
    const faceY = side * halfW * 0.7;

    // Recessed brake/backing disc
    const discGeo = new THREE.CylinderGeometry(rimR * 0.88, rimR * 0.88, W * 0.08, segs);
    addSubMesh(parent, discGeo, pal.iron, ctx, side > 0 ? 'disco_ext' : 'disco_int', [0, faceY * 0.65, 0], [0, 0, 0], true);

    // 5 Sculpted Alloy Spokes (raios da roda)
    const spokeLen = rimR * 0.82;
    const spokeW = Math.max(0.018, rimR * 0.19);
    const spokeThick = Math.max(0.014, W * 0.14);
    for (let s = 0; s < spokeCount; s++) {
      const a = (s / spokeCount) * Math.PI * 2;
      const spokeGeo = new THREE.BoxGeometry(spokeW, spokeThick, spokeLen);
      addSubMesh(
        parent,
        spokeGeo,
        pal.chrome,
        ctx,
        `raio_${side > 0 ? 'e' : 'i'}_${s + 1}`,
        [Math.sin(a) * (spokeLen * 0.48), faceY, Math.cos(a) * (spokeLen * 0.48)],
        [0, a, 0],
        true,
      );
    }

    // Center Hubcap (Calota Central)
    const hubR = rimR * 0.34;
    const hubGeo = new THREE.CylinderGeometry(hubR * 0.82, hubR, W * 0.22, 16);
    addSubMesh(parent, hubGeo, pal.chrome, ctx, side > 0 ? 'calota_ext' : 'calota_int', [0, faceY + side * W * 0.08, 0], [0, 0, 0], true);

    // Center Hub Cap Ring / Emblem
    const capGeo = new THREE.CylinderGeometry(hubR * 0.44, hubR * 0.48, W * 0.08, 12);
    addSubMesh(parent, capGeo, pal.darkMetal, ctx, side > 0 ? 'cubo_ext' : 'cubo_int', [0, faceY + side * W * 0.17, 0], [0, 0, 0], true);

    // 5 Hexagonal Lug Nuts / Bolts (Parafusos da Roda!)
    if (isHigh) {
      const boltOrbit = rimR * 0.25;
      const boltR = Math.max(0.008, rimR * 0.055);
      const boltH = Math.max(0.014, W * 0.12);
      for (let b = 0; b < spokeCount; b++) {
        const a = ((b + 0.5) / spokeCount) * Math.PI * 2;
        const boltGeo = new THREE.CylinderGeometry(boltR, boltR, boltH, 6);
        addSubMesh(
          parent,
          boltGeo,
          pal.darkMetal,
          ctx,
          `parafuso_${side > 0 ? 'e' : 'i'}_${b + 1}`,
          [Math.sin(a) * boltOrbit, faceY + side * W * 0.14, Math.cos(a) * boltOrbit],
          [0, 0, 0],
          true,
        );
      }
    }
  }
}

/**
 * 2. REAL STEPPED STAIRCASE (Individual horizontal treads + risers + stringers +
 *    balusters + handrails — works BOTH for flat-box flights AND tilted ramp boxes!)
 */
function buildStaircaseAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy, dz] = ctx.peca.dimensoes_m;
  const rotXDeg = ctx.peca.rotacao_deg?.[0] ?? 0;
  const isTiltedRamp = Math.abs(rotXDeg) > 8 && Math.abs(rotXDeg) < 75;
  const isHigh = ctx.lod === 'high';

  const width = Math.max(0.45, Math.abs(dx));

  if (isTiltedRamp) {
    // Convert tilted ramp-plank into REAL horizontal steps counter-rotated by -rotX!
    const slopeRad = (rotXDeg * Math.PI) / 180;
    const length = Math.max(0.8, Math.abs(dz));
    const totalRise = Math.abs(length * Math.sin(slopeRad));
    const stepCount = Math.max(5, Math.min(20, Math.round(totalRise / 0.21)));
    const stepSpacingAlongSlope = length / stepCount;
    const treadDepth = Math.max(0.24, Math.abs(stepSpacingAlongSlope * Math.cos(slopeRad)) * 1.15);
    const riserH = Math.max(0.14, Math.abs(stepSpacingAlongSlope * Math.sin(slopeRad)) * 1.05);

    // Side structural stringers (vigas laterais)
    const stringerW = Math.max(0.08, width * 0.08);
    const stringerH = Math.max(0.18, Math.abs(dy) * 0.8);
    for (const sx of [-width * 0.5 + stringerW * 0.5, width * 0.5 - stringerW * 0.5]) {
      addSubMesh(
        parent,
        new THREE.BoxGeometry(stringerW, stringerH, length),
        ctx.primaryMaterial,
        ctx,
        sx < 0 ? 'viga_esq' : 'viga_dir',
        [sx, -stringerH * 0.2, 0],
      );
    }

    // Horizontal counter-rotated treads + risers (degraus reais!)
    const innerW = Math.max(0.3, width - stringerW * 1.4);
    for (let i = 0; i < stepCount; i++) {
      const zOff = -length * 0.5 + stepSpacingAlongSlope * (i + 0.5);
      // Horizontal tread
      addSubMesh(
        parent,
        new THREE.BoxGeometry(innerW, 0.06, treadDepth),
        ctx.primaryMaterial,
        ctx,
        `degrau_${i + 1}`,
        [0, 0.06, zOff],
        [-slopeRad, 0, 0],
        true,
      );
      // Vertical riser
      if (isHigh) {
        addSubMesh(
          parent,
          new THREE.BoxGeometry(innerW * 0.98, riserH, 0.045),
          pal.stoneTrim,
          ctx,
          `espelho_${i + 1}`,
          [0, -riserH * 0.22, zOff],
          [-slopeRad, 0, 0],
          true,
        );
      }
    }

    // Handrails & Balusters (corrimãos e balaústres!)
    const railH = 0.88;
    const postCount = isHigh ? Math.min(8, Math.max(3, Math.floor(stepCount / 2))) : 2;
    for (const sx of [-width * 0.46, width * 0.46]) {
      // Continuous handrail parallel to stringer
      addSubMesh(
        parent,
        new THREE.BoxGeometry(0.065, 0.065, length),
        pal.woodDark,
        ctx,
        sx < 0 ? 'corrimao_esq' : 'corrimao_dir',
        [sx, railH, 0],
        [0, 0, 0],
        true,
      );
      // Vertical balusters
      for (let p = 0; p < postCount; p++) {
        const t = postCount === 1 ? 0.5 : p / (postCount - 1);
        const pz = -length * 0.46 + t * (length * 0.92);
        addSubMesh(
          parent,
          new THREE.CylinderGeometry(0.025, 0.028, railH, 8),
          pal.iron,
          ctx,
          `balaustre_${sx < 0 ? 'e' : 'd'}_${p + 1}`,
          [sx, railH * 0.5, pz],
          [-slopeRad, 0, 0],
          true,
        );
      }
    }
    return;
  }

  // Upright bounding-box staircase (ascending from +Z/-Y to -Z/+Y)
  const totalH = Math.max(0.4, Math.abs(dy));
  const totalRun = Math.max(0.8, Math.abs(dz));
  const stepCount = Math.max(4, Math.min(22, Math.round(totalH / 0.2)));
  const stepH = totalH / stepCount;
  const stepD = totalRun / stepCount;

  for (let i = 0; i < stepCount; i++) {
    const hSoFar = stepH * (i + 1);
    const zPos = totalRun * 0.5 - stepD * (i + 0.5);
    // Solid stepped block (riser + tread)
    addSubMesh(
      parent,
      new THREE.BoxGeometry(width, hSoFar, stepD * 1.02),
      ctx.primaryMaterial,
      ctx,
      `degrau_${i + 1}`,
      [0, -totalH * 0.5 + hSoFar * 0.5, zPos],
      [0, 0, 0],
      true,
    );
    // Projecting bullnose tread lip on HIGH LOD
    if (isHigh) {
      addSubMesh(
        parent,
        new THREE.BoxGeometry(width + 0.06, 0.055, stepD + 0.05),
        pal.stoneTrim,
        ctx,
        `piso_degrau_${i + 1}`,
        [0, -totalH * 0.5 + hSoFar + 0.02, zPos + 0.015],
        [0, 0, 0],
        true,
      );
    }
  }

  // Side balustrades + sloped handrails
  const slopeAngle = Math.atan2(totalH, totalRun);
  const railLen = Math.hypot(totalH, totalRun);
  const railH = 0.92;
  for (const sx of [-width * 0.48, width * 0.48]) {
    // Bottom & top newel posts
    addSubMesh(
      parent,
      new THREE.BoxGeometry(0.14, railH + 0.12, 0.14),
      pal.stoneTrim,
      ctx,
      `pilar_base_${sx < 0 ? 'e' : 'd'}`,
      [sx, -totalH * 0.5 + railH * 0.5, totalRun * 0.48],
      [0, 0, 0],
      true,
    );
    addSubMesh(
      parent,
      new THREE.BoxGeometry(0.14, railH + 0.12, 0.14),
      pal.stoneTrim,
      ctx,
      `pilar_topo_${sx < 0 ? 'e' : 'd'}`,
      [sx, totalH * 0.5 + railH * 0.5, -totalRun * 0.48],
      [0, 0, 0],
      true,
    );
    // Sloped handrail
    addSubMesh(
      parent,
      new THREE.BoxGeometry(0.12, 0.09, railLen),
      pal.woodDark,
      ctx,
      `corrimao_${sx < 0 ? 'e' : 'd'}`,
      [sx, railH, 0],
      [slopeAngle, 0, 0],
      true,
    );
    // Intermediate balusters on HIGH LOD
    if (isHigh) {
      const bCount = Math.min(8, Math.max(3, Math.floor(stepCount / 2)));
      for (let b = 1; b < bCount; b++) {
        const t = b / bCount;
        const bz = totalRun * 0.48 - t * (totalRun * 0.96);
        const by = -totalH * 0.5 + t * totalH + railH * 0.5;
        addSubMesh(
          parent,
          new THREE.CylinderGeometry(0.032, 0.036, railH, 8),
          pal.stoneTrim,
          ctx,
          `balaustre_${sx < 0 ? 'e' : 'd'}_${b}`,
          [sx, by, bz],
          [0, 0, 0],
          true,
        );
      }
    }
  }
}

/**
 * 3. REAL BED ASSEMBLY (4 legs/posts + frame + paneled headboard + footboard +
 *    beveled mattress + folded blanket/duvet + 2 plump pillows!)
 */
function buildBedAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy, dz] = ctx.peca.dimensoes_m;
  const w = Math.max(0.75, Math.abs(dx));
  const h = Math.max(0.55, Math.abs(dy));
  const len = Math.max(1.4, Math.abs(dz));
  const isHigh = ctx.lod === 'high';

  const legH = Math.min(0.28, h * 0.34);
  const frameY = -h * 0.5 + legH;
  const frameH = Math.max(0.1, h * 0.18);
  const mattressH = Math.max(0.16, h * 0.32);
  const mattressY = frameY + frameH * 0.5 + mattressH * 0.5;
  const headH = Math.max(h * 0.95, 0.95);
  const footH = Math.max(h * 0.56, 0.52);

  // 4 Corner Posts / Legs
  const postW = Math.max(0.06, Math.min(w, len) * 0.055);
  const corners: Array<[number, number, boolean]> = [
    [-w * 0.47, -len * 0.47, true],
    [w * 0.47, -len * 0.47, true],
    [-w * 0.47, len * 0.47, false],
    [w * 0.47, len * 0.47, false],
  ];
  corners.forEach(([cx, cz, isHead], i) => {
    const pH = isHead ? headH : footH;
    addSubMesh(
      parent,
      new THREE.CylinderGeometry(postW * 0.55, postW * 0.62, pH, isHigh ? 12 : 8),
      pal.woodDark,
      ctx,
      `pe_${i + 1}`,
      [cx, -h * 0.5 + pH * 0.5, cz],
      [0, 0, 0],
      true,
    );
    if (isHigh) {
      addSubMesh(
        parent,
        new THREE.SphereGeometry(postW * 0.72, 10, 8),
        pal.brass,
        ctx,
        `remate_${i + 1}`,
        [cx, -h * 0.5 + pH + postW * 0.45, cz],
        [0, 0, 0],
        true,
      );
    }
  });

  // Bed Frame (estrado)
  addSubMesh(
    parent,
    new THREE.BoxGeometry(w * 0.96, frameH, len * 0.96),
    pal.woodDark,
    ctx,
    'estrado',
    [0, frameY, 0],
  );

  // Headboard (cabeceira) & Footboard (peseira)
  addSubMesh(
    parent,
    new THREE.BoxGeometry(w * 0.94, headH * 0.68, 0.07),
    pal.woodWarm,
    ctx,
    'cabeceira',
    [0, -h * 0.5 + headH * 0.58, -len * 0.47],
  );
  addSubMesh(
    parent,
    new THREE.BoxGeometry(w * 0.94, footH * 0.58, 0.06),
    pal.woodWarm,
    ctx,
    'peseira',
    [0, -h * 0.5 + footH * 0.54, len * 0.47],
  );

  // Mattress (colchão branco)
  addSubMesh(
    parent,
    new THREE.BoxGeometry(w * 0.88, mattressH, len * 0.88),
    pal.linenWhite,
    ctx,
    'colchao',
    [0, mattressY, 0],
  );

  // Folded Blanket / Duvet covering lower 65% of mattress (cobertor!)
  const blanketLen = len * 0.58;
  addSubMesh(
    parent,
    new THREE.BoxGeometry(w * 0.92, mattressH * 0.46, blanketLen),
    /real|castelo|trono/i.test(ctx.peca.id) ? pal.velvetRed : pal.blanketFabric,
    ctx,
    'cobertor',
    [0, mattressY + mattressH * 0.36, len * 0.14],
  );

  // Folded top sheet cuff
  if (isHigh) {
    addSubMesh(
      parent,
      new THREE.BoxGeometry(w * 0.93, mattressH * 0.22, len * 0.1),
      pal.linenWhite,
      ctx,
      'dobra_lencol',
      [0, mattressY + mattressH * 0.48, -len * 0.14],
      [0, 0, 0],
      true,
    );
  }

  // 1 or 2 Plump Pillows (travesseiros!)
  const pillowCount = w >= 1.25 ? 2 : 1;
  const pillowW = pillowCount === 2 ? w * 0.38 : w * 0.62;
  const pillowGeo = new THREE.SphereGeometry(0.5, 14, 10);
  pillowGeo.scale(pillowW, mattressH * 0.55, len * 0.18);
  for (let p = 0; p < pillowCount; p++) {
    const px = pillowCount === 2 ? (p === 0 ? -w * 0.22 : w * 0.22) : 0;
    addSubMesh(
      parent,
      pillowGeo.clone(),
      pal.linenWhite,
      ctx,
      `travesseiro_${p + 1}`,
      [px, mattressY + mattressH * 0.58, -len * 0.31],
      [0.14, 0, 0],
      true,
    );
  }
  pillowGeo.dispose();
}

/**
 * 4. PANELLED DOOR / CASTLE GATE (Frame stiles + recessed panels + iron straps/hinges + handle!)
 */
function buildDoorAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy, dz] = ctx.peca.dimensoes_m;
  const isRotatedThinX = Math.abs(dx) < Math.abs(dz) * 0.4;
  const w = isRotatedThinX ? Math.abs(dz) : Math.abs(dx);
  const h = Math.abs(dy);
  const t = Math.max(0.05, isRotatedThinX ? Math.abs(dx) : Math.abs(dz));
  const isHigh = ctx.lod === 'high';
  const isGate = /portao|gate/i.test(ctx.peca.id);
  const isVehicleDoor =
    ctx.categoria === 'veiculo' ||
    /(onibus|bus|carro|jeep|van|metro|trem|nave|embarque|desembarque|bipartid)/i.test(ctx.peca.id);

  const holder = new THREE.Group();
  if (isRotatedThinX) holder.rotation.y = Math.PI / 2;
  parent.add(holder);

  if (isVehicleDoor) {
    // Sleek metallic + upper-glazed vehicle / transit bus door (NEVER rustic wooden house planks!)
    const frameW = Math.max(0.045, Math.min(0.09, w * 0.08));
    // Lower solid painted body panel (bottom 42%)
    addSubMesh(
      holder,
      new THREE.BoxGeometry(w * 0.94, h * 0.42, t * 0.85),
      ctx.primaryMaterial,
      ctx,
      'painel_inf',
      [0, -h * 0.28, 0],
    );
    // Upper recessed tinted transit glass window (top 52%)
    addSubMesh(
      holder,
      new THREE.BoxGeometry(w - frameW * 2, h * 0.5, t * 0.42),
      pal.glassDark,
      ctx,
      'vidro_porta',
      [0, h * 0.21, 0],
      [0, 0, 0],
      true,
    );
    // Dark metal/rubber perimeter frame + beltline bar + center rubber seal
    addSubMesh(holder, new THREE.BoxGeometry(frameW, h, t), pal.darkMetal, ctx, 'quadro_esq', [-w * 0.5 + frameW * 0.5, 0, 0], [0, 0, 0], true);
    addSubMesh(holder, new THREE.BoxGeometry(frameW, h, t), pal.darkMetal, ctx, 'quadro_dir', [w * 0.5 - frameW * 0.5, 0, 0], [0, 0, 0], true);
    addSubMesh(holder, new THREE.BoxGeometry(w, frameW, t), pal.darkMetal, ctx, 'quadro_topo', [0, h * 0.5 - frameW * 0.5, 0], [0, 0, 0], true);
    addSubMesh(holder, new THREE.BoxGeometry(w, frameW, t), pal.darkMetal, ctx, 'quadro_base', [0, -h * 0.5 + frameW * 0.5, 0], [0, 0, 0], true);
    addSubMesh(holder, new THREE.BoxGeometry(w, frameW * 0.9, t * 1.05), pal.darkMetal, ctx, 'friso_meio', [0, -h * 0.06, 0], [0, 0, 0], true);
    // Center vertical gasket + interior chrome grab rail on HIGH LOD
    if (isHigh) {
      addSubMesh(holder, new THREE.BoxGeometry(frameW * 0.55, h * 0.94, t * 1.12), pal.iron, ctx, 'borracha_central', [0, 0, 0], [0, 0, 0], true);
      addSubMesh(holder, new THREE.CylinderGeometry(0.015, 0.015, w * 0.72, 8), pal.chrome, ctx, 'alca_porta', [0, -h * 0.02, -t * 0.72], [0, 0, Math.PI / 2], true);
    }
    return;
  }

  // Main architectural door core slab (slightly recessed)
  addSubMesh(holder, new THREE.BoxGeometry(w * 0.94, h * 0.96, t * 0.72), ctx.primaryMaterial, ctx, 'folha_base');

  // Outer stiles & rails (moldura da porta)
  const railW = Math.max(0.07, w * 0.11);
  addSubMesh(holder, new THREE.BoxGeometry(railW, h, t), pal.woodDark, ctx, 'montante_esq', [-w * 0.5 + railW * 0.5, 0, 0], [0, 0, 0], true);
  addSubMesh(holder, new THREE.BoxGeometry(railW, h, t), pal.woodDark, ctx, 'montante_dir', [w * 0.5 - railW * 0.5, 0, 0], [0, 0, 0], true);
  addSubMesh(holder, new THREE.BoxGeometry(w, railW, t), pal.woodDark, ctx, 'travessa_topo', [0, h * 0.5 - railW * 0.5, 0], [0, 0, 0], true);
  addSubMesh(holder, new THREE.BoxGeometry(w, railW * 1.15, t), pal.woodDark, ctx, 'travessa_base', [0, -h * 0.5 + railW * 0.57, 0], [0, 0, 0], true);
  addSubMesh(holder, new THREE.BoxGeometry(w * 0.9, railW * 0.85, t * 0.95), pal.woodDark, ctx, 'travessa_meio', [0, -h * 0.04, 0], [0, 0, 0], true);

  if (isGate) {
    // Forged iron horizontal hinge straps & bolts across castle gate
    const strapYs = [-h * 0.3, 0, h * 0.3];
    strapYs.forEach((sy, i) => {
      addSubMesh(holder, new THREE.BoxGeometry(w * 0.96, 0.075, t * 1.16), pal.iron, ctx, `ferragem_${i + 1}`, [0, sy, 0], [0, 0, 0], true);
    });
    // Heavy iron ring pull on both faces
    for (const sz of [-1, 1]) {
      addSubMesh(
        holder,
        new THREE.TorusGeometry(0.09, 0.018, 8, 16),
        pal.brass,
        ctx,
        sz > 0 ? 'argola_ext' : 'argola_int',
        [w * 0.28, -h * 0.05, sz * (t * 0.62)],
        [0, 0, 0],
        true,
      );
    }
  } else {
    // Recessed molded panels + metallic lever handles on both sides
    if (isHigh) {
      addSubMesh(holder, new THREE.BoxGeometry(w * 0.62, h * 0.32, t * 0.9), pal.woodWarm, ctx, 'almofada_sup', [0, h * 0.23, 0], [0, 0, 0], true);
      addSubMesh(holder, new THREE.BoxGeometry(w * 0.62, h * 0.3, t * 0.9), pal.woodWarm, ctx, 'almofada_inf', [0, -h * 0.25, 0], [0, 0, 0], true);
    }
    for (const sz of [-1, 1]) {
      addSubMesh(
        holder,
        new THREE.BoxGeometry(0.13, 0.028, 0.04),
        pal.chrome,
        ctx,
        sz > 0 ? 'macaneta_ext' : 'macaneta_int',
        [w * 0.34, -h * 0.04, sz * (t * 0.65)],
        [0, 0, 0],
        true,
      );
    }
  }
}

/**
 * 5. PORTCULLIS / IRON BAR GRILLE (Real open lattice of crossed iron bars + bottom spikes!)
 */
function buildPortcullisAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy, dz] = ctx.peca.dimensoes_m;
  const w = Math.max(0.5, Math.abs(dx));
  const h = Math.max(0.5, Math.abs(dy));
  const t = Math.max(0.06, Math.abs(dz));
  const isHigh = ctx.lod === 'high';

  const vBars = isHigh ? 8 : 6;
  const hBars = isHigh ? 6 : 4;
  const barThick = Math.max(0.04, Math.min(w, h) * 0.028);

  // Outer perimeter frame
  addSubMesh(parent, new THREE.BoxGeometry(w, barThick * 1.8, t), pal.iron, ctx, 'quadro_topo', [0, h * 0.5 - barThick, 0], [0, 0, 0], true);

  // Vertical iron bars + conical bottom spikes
  for (let i = 0; i < vBars; i++) {
    const x = -w * 0.46 + (i / Math.max(1, vBars - 1)) * (w * 0.92);
    addSubMesh(parent, new THREE.BoxGeometry(barThick, h * 0.94, t * 0.85), pal.iron, ctx, `barra_v_${i + 1}`, [x, 0.03, 0], [0, 0, 0], true);
    if (isHigh) {
      addSubMesh(
        parent,
        new THREE.ConeGeometry(barThick * 0.72, 0.22, 6),
        pal.iron,
        ctx,
        `ponta_${i + 1}`,
        [x, -h * 0.5 - 0.06, 0],
        [Math.PI, 0, 0],
        true,
      );
    }
  }

  // Horizontal iron crossbars
  for (let j = 0; j < hBars; j++) {
    const y = -h * 0.42 + (j / Math.max(1, hBars - 1)) * (h * 0.86);
    addSubMesh(parent, new THREE.BoxGeometry(w * 0.96, barThick * 1.1, t * 0.95), pal.iron, ctx, `barra_h_${j + 1}`, [0, y, 0], [0, 0, 0], true);
  }
}

/**
 * 6. TABLE / DESK / ALTAR (Tabletop overhang + apron + 4 legs + stretchers!)
 */
function buildTableAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy, dz] = ctx.peca.dimensoes_m;
  const w = Math.max(0.45, Math.abs(dx));
  const h = Math.max(0.4, Math.abs(dy));
  const d = Math.max(0.45, Math.abs(dz));
  const isHigh = ctx.lod === 'high';
  const topH = Math.max(0.055, h * 0.11);
  const legH = h - topH;
  const legT = Math.max(0.055, Math.min(w, d) * 0.075);

  // Tabletop
  addSubMesh(parent, new THREE.BoxGeometry(w, topH, d), ctx.primaryMaterial, ctx, 'tampo', [0, h * 0.5 - topH * 0.5, 0]);

  // Under-apron rails
  addSubMesh(parent, new THREE.BoxGeometry(w * 0.86, topH * 1.1, d * 0.86), pal.woodDark, ctx, 'saia', [0, h * 0.5 - topH * 1.45, 0], [0, 0, 0], true);

  // 4 Corner Legs
  const lx = w * 0.43;
  const lz = d * 0.43;
  const legs: Array<[number, number]> = [
    [-lx, -lz],
    [lx, -lz],
    [-lx, lz],
    [lx, lz],
  ];
  legs.forEach(([x, z], i) => {
    addSubMesh(
      parent,
      isHigh
        ? new THREE.CylinderGeometry(legT * 0.56, legT * 0.45, legH, 10)
        : new THREE.BoxGeometry(legT, legH, legT),
      ctx.primaryMaterial,
      ctx,
      `perna_${i + 1}`,
      [x, -h * 0.5 + legH * 0.5, z],
      [0, 0, 0],
      true,
    );
  });

  // Lower cross stretcher beam on HIGH LOD
  if (isHigh) {
    addSubMesh(parent, new THREE.BoxGeometry(w * 0.82, legT * 0.65, legT * 0.65), pal.woodDark, ctx, 'travessa_inf', [0, -h * 0.3, 0], [0, 0, 0], true);
  }
}

/**
 * 7. CHAIR / SEAT / BENCH / THRONE (Legs + contoured seat cushion + backrest + armrests!)
 */
function buildSeatAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy, dz] = ctx.peca.dimensoes_m;
  const w = Math.max(0.38, Math.abs(dx));
  const h = Math.max(0.35, Math.abs(dy));
  const d = Math.max(0.38, Math.abs(dz));
  const isHigh = ctx.lod === 'high';
  const isBench = /banco_banquete|capela_banco/i.test(ctx.peca.id) || Math.max(w, d) > 2.2;
  const isThrone = /trono/i.test(ctx.peca.id);

  if (isBench) {
    // Long wooden bench with solid seat plank + end trestle legs + lower stretcher
    const plankH = Math.max(0.06, h * 0.16);
    addSubMesh(parent, new THREE.BoxGeometry(w, plankH, d), ctx.primaryMaterial, ctx, 'assento_prancha', [0, h * 0.5 - plankH * 0.5, 0]);
    const alongZ = d > w;
    const span = alongZ ? d : w;
    const legSpan = alongZ ? w * 0.8 : d * 0.8;
    for (const s of [-span * 0.4, span * 0.4]) {
      const pos: [number, number, number] = alongZ ? [0, -plankH * 0.5, s] : [s, -plankH * 0.5, 0];
      const dim: [number, number, number] = alongZ ? [legSpan, h - plankH, 0.09] : [0.09, h - plankH, legSpan];
      addSubMesh(parent, new THREE.BoxGeometry(dim[0], dim[1], dim[2]), pal.woodDark, ctx, s < 0 ? 'suporte_1' : 'suporte_2', pos, [0, 0, 0], true);
    }
    return;
  }

  // Individual Seat / Chair / Vehicle Seat / Royal Throne
  const seatY = -h * 0.1;
  const seatThick = Math.max(0.08, h * 0.22);
  const legH = Math.max(0.12, h * 0.4);

  // Pedestal or 4 legs
  if (isThrone) {
    addSubMesh(parent, new THREE.BoxGeometry(w * 0.94, legH, d * 0.9), ctx.primaryMaterial, ctx, 'base_trono', [0, -h * 0.5 + legH * 0.5, 0]);
    addSubMesh(parent, new THREE.BoxGeometry(w * 0.78, seatThick, d * 0.76), pal.velvetRed, ctx, 'almofada_trono', [0, seatY + seatThick * 0.35, 0.04], [0, 0, 0], true);
    // Sculpted armrests
    for (const sx of [-w * 0.44, w * 0.44]) {
      addSubMesh(parent, new THREE.BoxGeometry(w * 0.14, h * 0.36, d * 0.85), pal.brass, ctx, sx < 0 ? 'braco_esq' : 'braco_dir', [sx, seatY + h * 0.22, 0], [0, 0, 0], true);
    }
  } else {
    const legT = Math.max(0.04, Math.min(w, d) * 0.09);
    for (const [lx, lz] of [
      [-w * 0.4, -d * 0.4],
      [w * 0.4, -d * 0.4],
      [-w * 0.4, d * 0.4],
      [w * 0.4, d * 0.4],
    ]) {
      addSubMesh(parent, new THREE.CylinderGeometry(legT * 0.5, legT * 0.45, legH, 8), pal.darkMetal, ctx, 'perna', [lx, -h * 0.5 + legH * 0.5, lz], [0, 0, 0], true);
    }
    // Seat cushion
    addSubMesh(parent, new THREE.BoxGeometry(w * 0.94, seatThick, d * 0.88), ctx.primaryMaterial, ctx, 'assento', [0, seatY, 0.03]);
    // Angled backrest
    addSubMesh(parent, new THREE.BoxGeometry(w * 0.92, h * 0.56, Math.max(0.07, d * 0.2)), ctx.primaryMaterial, ctx, 'encosto', [0, seatY + h * 0.32, -d * 0.38], [-0.12, 0, 0]);
    // Headrest on HIGH LOD for vehicle/office seats
    if (isHigh && /motorista|passageiro|assento/i.test(ctx.peca.id)) {
      addSubMesh(parent, new THREE.BoxGeometry(w * 0.52, h * 0.18, Math.max(0.06, d * 0.16)), pal.darkMetal, ctx, 'apoio_cabeca', [0, seatY + h * 0.68, -d * 0.42], [0, 0, 0], true);
    }
  }
}

/**
 * 8. BOOKSHELF / CABINET (Hollow wooden frame + shelves + colorful 3D books!)
 */
function buildBookshelfAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy, dz] = ctx.peca.dimensoes_m;
  const facingX = Math.abs(dx) < Math.abs(dz);
  const w = facingX ? Math.abs(dz) : Math.abs(dx);
  const h = Math.abs(dy);
  const d = Math.max(0.25, facingX ? Math.abs(dx) : Math.abs(dz));
  const isHigh = ctx.lod === 'high';

  const holder = new THREE.Group();
  if (facingX) holder.rotation.y = Math.PI / 2;
  parent.add(holder);

  const boardT = Math.min(0.055, Math.max(0.032, h * 0.025));
  const capT = boardT * 1.5;
  const innerBottom = -h * 0.5 + capT;
  const innerTop = h * 0.5 - capT;
  const innerH = Math.max(0.2, innerTop - innerBottom);

  // Back panel + side walls + top cornice & bottom base
  addSubMesh(holder, new THREE.BoxGeometry(w, h - capT, boardT), pal.woodDark, ctx, 'fundo', [0, 0, -d * 0.5 + boardT * 0.55], [0, 0, 0], true);
  addSubMesh(holder, new THREE.BoxGeometry(boardT * 1.3, h - capT, d), ctx.primaryMaterial, ctx, 'lat_esq', [-w * 0.5 + boardT * 0.65, 0, 0], [0, 0, 0], true);
  addSubMesh(holder, new THREE.BoxGeometry(boardT * 1.3, h - capT, d), ctx.primaryMaterial, ctx, 'lat_dir', [w * 0.5 - boardT * 0.65, 0, 0], [0, 0, 0], true);
  addSubMesh(holder, new THREE.BoxGeometry(w + 0.06, capT, d + 0.04), pal.woodDark, ctx, 'cornija', [0, h * 0.5 - capT * 0.5, 0.01], [0, 0, 0], true);
  addSubMesh(holder, new THREE.BoxGeometry(w, capT, d), pal.woodDark, ctx, 'base', [0, -h * 0.5 + capT * 0.5, 0], [0, 0, 0], true);

  // 4 equal interior compartments strictly bounded between innerBottom and innerTop
  const compartments = Math.max(2, Math.min(5, Math.round(innerH / 0.48)));
  const bayH = innerH / compartments;

  for (let s = 0; s < compartments; s++) {
    const bayFloorY = innerBottom + s * bayH;
    // Add interior horizontal shelf planks separating bays (s=1..compartments-1)
    if (s > 0) {
      addSubMesh(
        holder,
        new THREE.BoxGeometry(w - boardT * 2.6, boardT, d * 0.9),
        pal.woodWarm,
        ctx,
        `prateleira_${s}`,
        [0, bayFloorY, 0.01],
        [0, 0, 0],
        true,
      );
    }

    if (isHigh) {
      const usableHeadroom = Math.max(0.08, bayH - boardT - 0.045);
      const bookFloor = bayFloorY + (s === 0 ? 0.005 : boardT * 0.5 + 0.003);
      const bookCols = Math.min(12, Math.max(4, Math.floor((w - boardT * 3) / 0.28)));
      const innerSpanW = Math.max(0.2, w - boardT * 3.6);

      for (let b = 0; b < bookCols; b++) {
        const t = bookCols === 1 ? 0.5 : b / (bookCols - 1);
        const bx = -innerSpanW * 0.45 + t * (innerSpanW * 0.9);
        // Strictly clamped below usableHeadroom so books NEVER poke above the next shelf or cornice!
        const bh = Math.min(usableHeadroom * 0.88, usableHeadroom * (0.58 + ((b * 7 + s * 3) % 5) * 0.07));
        const bw = Math.min(0.16, (innerSpanW * 0.72) / bookCols);
        const bMat = pal.bookColors[(b + s * 2) % pal.bookColors.length];
        const lean = (b + s) % 5 === 0 && b > 0 && b < bookCols - 1 ? 0.1 : 0;
        addSubMesh(
          holder,
          new THREE.BoxGeometry(bw, bh, d * 0.62),
          bMat,
          ctx,
          `livro_${s}_${b}`,
          [bx, bookFloor + bh * 0.5, 0.02],
          [0, 0, lean],
          true,
        );
      }
    }
  }
}

/**
 * 9. WINDOW / LANCET / ROSE WINDOW (Deep stone/metal frame + sill + mullions + tracery!)
 */
function buildWindowAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy, dz] = ctx.peca.dimensoes_m;
  const isHigh = ctx.lod === 'high';

  // Rose window (circular Gothic tracery!)
  if (/rosacea/i.test(ctx.peca.id)) {
    const r = Math.max(0.25, (Math.abs(dx) + Math.abs(dz)) * 0.25);
    const t = Math.max(0.08, Math.abs(dy));
    addSubMesh(parent, new THREE.CylinderGeometry(r, r, t * 0.7, 24), ctx.primaryMaterial, ctx, 'vidro_rosacea');
    addSubMesh(parent, new THREE.TorusGeometry(r, r * 0.12, 10, 24), pal.stoneTrim, ctx, 'anel_pedra', [0, 0, 0], [Math.PI / 2, 0, 0], true);
    if (isHigh) {
      for (let k = 0; k < 4; k++) {
        addSubMesh(parent, new THREE.BoxGeometry(r * 1.92, t * 1.25, r * 0.08), pal.stoneTrim, ctx, `raio_rosacea_${k + 1}`, [0, 0, 0], [0, (k * Math.PI) / 4, 0], true);
      }
    }
    return;
  }

  const thinX = Math.abs(dx) < Math.abs(dz);
  const w = thinX ? Math.abs(dz) : Math.abs(dx);
  const h = Math.abs(dy);
  const d = Math.max(0.06, thinX ? Math.abs(dx) : Math.abs(dz));

  const holder = new THREE.Group();
  if (thinX) holder.rotation.y = Math.PI / 2;
  parent.add(holder);

  const isVehicleWindow =
    ctx.categoria === 'veiculo' ||
    /(onibus|bus|carro|jeep|van|metro|trem|parabrisa|vidro_lat|janela_deslizante)/i.test(ctx.peca.id);

  if (isVehicleWindow) {
    // Sleek dark-rubber/aluminum vehicle window with evenly spaced structural mullions (NEVER medieval stone sills!)
    const f = Math.max(0.032, Math.min(0.065, h * 0.055));
    addSubMesh(holder, new THREE.BoxGeometry(w - f, h - f, d * 0.55), ctx.primaryMaterial, ctx, 'vidro');
    // Perimeter rubber/aluminum gasket frame
    addSubMesh(holder, new THREE.BoxGeometry(f, h, d * 1.25), pal.iron, ctx, 'coluna_esq', [-w * 0.5 + f * 0.5, 0, 0], [0, 0, 0], true);
    addSubMesh(holder, new THREE.BoxGeometry(f, h, d * 1.25), pal.iron, ctx, 'coluna_dir', [w * 0.5 - f * 0.5, 0, 0], [0, 0, 0], true);
    addSubMesh(holder, new THREE.BoxGeometry(w, f, d * 1.25), pal.iron, ctx, 'moldura_topo', [0, h * 0.5 - f * 0.5, 0], [0, 0, 0], true);
    addSubMesh(holder, new THREE.BoxGeometry(w, f, d * 1.25), pal.iron, ctx, 'moldura_base', [0, -h * 0.5 + f * 0.5, 0], [0, 0, 0], true);

    // Structural vertical mullions every ~1.45m for long bus/train side glass strips
    if (w >= 2.2) {
      const bays = Math.min(8, Math.max(2, Math.round(w / 1.45)));
      for (let i = 1; i < bays; i++) {
        const mx = -w * 0.5 + (i / bays) * w;
        addSubMesh(holder, new THREE.BoxGeometry(f * 1.15, h, d * 1.3), pal.darkMetal, ctx, `montante_${i}`, [mx, 0, 0], [0, 0, 0], true);
      }
    }
    // Horizontal sliding transom bar on bus sliding windows
    if (isHigh && /deslizante|lateral|passageiro/i.test(ctx.peca.id)) {
      addSubMesh(holder, new THREE.BoxGeometry(w - f, f * 0.55, d * 1.1), pal.darkMetal, ctx, 'trilho_deslizante', [0, h * 0.18, 0], [0, 0, 0], true);
    }
    return;
  }

  // Architectural recessed glass pane
  addSubMesh(holder, new THREE.BoxGeometry(w * 0.88, h * 0.9, d * 0.55), ctx.primaryMaterial, ctx, 'vidro');

  // Outer frame jambs, lintel, and projecting sill (peitoril)
  const f = Math.max(0.04, Math.min(w, h) * 0.09);
  addSubMesh(holder, new THREE.BoxGeometry(f, h, d * 1.35), pal.stoneTrim, ctx, 'moldura_esq', [-w * 0.5 + f * 0.5, 0, 0], [0, 0, 0], true);
  addSubMesh(holder, new THREE.BoxGeometry(f, h, d * 1.35), pal.stoneTrim, ctx, 'moldura_dir', [w * 0.5 - f * 0.5, 0, 0], [0, 0, 0], true);
  addSubMesh(holder, new THREE.BoxGeometry(w + f * 0.5, f, d * 1.45), pal.stoneTrim, ctx, 'verga_topo', [0, h * 0.5 - f * 0.5, 0], [0, 0, 0], true);
  addSubMesh(holder, new THREE.BoxGeometry(w + f * 1.2, f * 1.1, d * 1.8), pal.stoneTrim, ctx, 'peitoril', [0, -h * 0.5 + f * 0.4, 0], [0, 0, 0], true);

  // Interior mullions (caixilhos!)
  if (isHigh) {
    addSubMesh(holder, new THREE.BoxGeometry(f * 0.45, h * 0.9, d * 0.85), pal.iron, ctx, 'caixilho_v', [0, 0, 0], [0, 0, 0], true);
    addSubMesh(holder, new THREE.BoxGeometry(w * 0.9, f * 0.45, d * 0.85), pal.iron, ctx, 'caixilho_h', [0, h * 0.1, 0], [0, 0, 0], true);
  }

  // Open slatted wooden shutters (venezianas) flanking the window when requested
  if (/veneziana|shutter/i.test(ctx.peca.id)) {
    const leafW = Math.max(0.22, w * 0.46);
    const leafH = h * 0.94;
    const leafT = Math.max(0.035, d * 0.35);
    const zFront = d * 0.72;
    for (const side of [-1, 1]) {
      const lx = side * (w * 0.5 + leafW * 0.48);
      const prefix = side < 0 ? 'veneziana_esq' : 'veneziana_dir';
      // Shutter frame
      addSubMesh(holder, new THREE.BoxGeometry(leafW, leafH, leafT), pal.woodDark, ctx, `${prefix}_folha`, [lx, 0, zFront], [0, 0, 0], true);
      if (isHigh) {
        const slats = Math.min(8, Math.max(4, Math.round(leafH / 0.16)));
        for (let s = 0; s < slats; s++) {
          const sy = -leafH * 0.4 + (s / Math.max(1, slats - 1)) * (leafH * 0.8);
          addSubMesh(
            holder,
            new THREE.BoxGeometry(leafW * 0.82, 0.045, leafT * 0.9),
            pal.woodWarm,
            ctx,
            `${prefix}_ripa_${s + 1}`,
            [lx, sy, zFront + leafT * 0.35],
            [0.35, 0, 0],
            true,
          );
        }
      }
    }
  }
}

/**
 * 10. STEERING WHEEL (Ergonomic grip rim + 3 spokes + driver-facing horn boss + forward +Z dashboard column!)
 *     Convention: local -Z faces the driver; local +Z points forward/downward into the dashboard
 *     when tilted with rotacao_deg: [+30..+55, yaw, 0].
 */
function buildSteeringWheelAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy] = ctx.peca.dimensoes_m;
  const r = Math.max(0.14, Math.max(Math.abs(dx), Math.abs(dy)) * 0.44);
  const tube = Math.max(0.018, r * 0.11);

  addSubMesh(parent, new THREE.TorusGeometry(r, tube, 12, 28), ctx.primaryMaterial, ctx, 'aro_volante');
  // Central horn boss protruding slightly toward driver (-Z)
  addSubMesh(parent, new THREE.CylinderGeometry(r * 0.24, r * 0.26, tube * 2.4, 16), pal.darkMetal, ctx, 'cubo_buzina', [0, 0, -tube * 0.3], [Math.PI / 2, 0, 0], true);
  // 3 Metallic Spokes (angled slightly dish-forward toward column)
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
    addSubMesh(
      parent,
      new THREE.BoxGeometry(r * 0.92, tube * 1.1, tube * 0.9),
      pal.chrome,
      ctx,
      `raio_volante_${i + 1}`,
      [Math.cos(a) * r * 0.44, Math.sin(a) * r * 0.44, tube * 0.15],
      [0, 0, a],
      true,
    );
  }
  // Steering column shaft extending FORWARD (+Z) into the dashboard & instrument cluster
  const colLen = r * 1.65;
  addSubMesh(parent, new THREE.CylinderGeometry(tube * 1.15, tube * 1.35, colLen, 12), pal.darkMetal, ctx, 'coluna_direcao', [0, 0, colLen * 0.5], [Math.PI / 2, 0, 0], true);
  // Dashboard mounting collar boot at far end of steering column
  addSubMesh(parent, new THREE.CylinderGeometry(tube * 1.85, tube * 2.15, tube * 1.6, 12), pal.iron, ctx, 'base_coluna', [0, 0, colLen * 0.95], [Math.PI / 2, 0, 0], true);
}

/**
 * 11. FIREPLACE HEARTH (Recessed firebox + stone jambs + mantle shelf + oak logs!)
 */
function buildFireplaceAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy, dz] = ctx.peca.dimensoes_m;
  const w = Math.abs(dx);
  const h = Math.abs(dy);
  const d = Math.abs(dz);

  // Left & right stone piers + back wall + heavy mantle lintel
  const pierW = w * 0.24;
  addSubMesh(parent, new THREE.BoxGeometry(pierW, h, d), ctx.primaryMaterial, ctx, 'pilar_esq', [-w * 0.5 + pierW * 0.5, 0, 0]);
  addSubMesh(parent, new THREE.BoxGeometry(pierW, h, d), ctx.primaryMaterial, ctx, 'pilar_dir', [w * 0.5 - pierW * 0.5, 0, 0]);
  addSubMesh(parent, new THREE.BoxGeometry(w, h, d * 0.28), pal.iron, ctx, 'fundo_fornalha', [0, 0, -d * 0.36], [0, 0, 0], true);
  addSubMesh(parent, new THREE.BoxGeometry(w, h * 0.34, d), ctx.primaryMaterial, ctx, 'verga_lareira', [0, h * 0.33, 0]);
  addSubMesh(parent, new THREE.BoxGeometry(w + 0.26, 0.16, d + 0.22), pal.stoneTrim, ctx, 'prateleira_manto', [0, h * 0.52, 0.08], [0, 0, 0], true);
  // Hearth floor slab + stacked firewood logs
  addSubMesh(parent, new THREE.BoxGeometry(w + 0.2, 0.14, d + 0.35), pal.stoneTrim, ctx, 'base_lareira', [0, -h * 0.45, 0.12], [0, 0, 0], true);
  addSubMesh(parent, new THREE.CylinderGeometry(0.08, 0.09, w * 0.42, 8), pal.woodDark, ctx, 'lenha_1', [0, -h * 0.32, 0.08], [0, 0.25, Math.PI / 2], true);
  addSubMesh(parent, new THREE.CylinderGeometry(0.075, 0.085, w * 0.38, 8), pal.woodDark, ctx, 'lenha_2', [0, -h * 0.22, 0.02], [0, -0.35, Math.PI / 2], true);
}

/**
 * 12. HEADLIGHT / CHANDELIER / BALUSTRADE / TREE / ROOF / COLUMN
 */
function buildHeadlightAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy, dz] = ctx.peca.dimensoes_m;
  const r = Math.max(0.06, Math.max(Math.abs(dx), Math.abs(dy)) * 0.48);
  const depth = Math.max(0.06, Math.abs(dz));
  addSubMesh(parent, new THREE.CylinderGeometry(r, r * 0.85, depth, 18), pal.chrome, ctx, 'carcaca', [0, 0, 0], [Math.PI / 2, 0, 0], true);
  addSubMesh(parent, new THREE.TorusGeometry(r, r * 0.14, 10, 20), pal.chrome, ctx, 'aro_cromado', [0, 0, depth * 0.45], [0, 0, 0], true);
  addSubMesh(parent, new THREE.CylinderGeometry(r * 0.86, r * 0.86, depth * 0.2, 18), ctx.primaryMaterial, ctx, 'lente_emissiva', [0, 0, depth * 0.46], [Math.PI / 2, 0, 0], true);
}

function buildChandelierAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx] = ctx.peca.dimensoes_m;
  const r = Math.max(0.35, Math.abs(dx) * 0.48);
  addSubMesh(parent, new THREE.TorusGeometry(r, 0.045, 10, 24), pal.iron, ctx, 'aro_ferro', [0, 0, 0], [0, 0, 0], true);
  const candles = ctx.lod === 'high' ? 8 : 4;
  for (let i = 0; i < candles; i++) {
    const a = (i / candles) * Math.PI * 2;
    const cx = Math.cos(a) * r;
    const cy = Math.sin(a) * r;
    addSubMesh(parent, new THREE.CylinderGeometry(0.03, 0.035, 0.2, 8), pal.linenWhite, ctx, `vela_${i + 1}`, [cx, cy, -0.1], [Math.PI / 2, 0, 0], true);
    addSubMesh(parent, new THREE.SphereGeometry(0.045, 8, 8), pal.glowWarm, ctx, `chama_${i + 1}`, [cx, cy, -0.23], [0, 0, 0], true);
  }
}

function buildBalustradeAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy, dz] = ctx.peca.dimensoes_m;
  const alongZ = Math.abs(dz) > Math.abs(dx);
  const len = Math.max(0.6, alongZ ? Math.abs(dz) : Math.abs(dx));
  const h = Math.max(0.4, Math.abs(dy));
  const t = Math.max(0.08, alongZ ? Math.abs(dx) : Math.abs(dz));
  const holder = new THREE.Group();
  if (alongZ) holder.rotation.y = Math.PI / 2;
  parent.add(holder);

  // Top rail + bottom curb
  addSubMesh(holder, new THREE.BoxGeometry(len, 0.11, t * 1.15), ctx.primaryMaterial, ctx, 'corrimao_topo', [0, h * 0.5 - 0.055, 0]);
  addSubMesh(holder, new THREE.BoxGeometry(len, 0.14, t * 1.1), pal.stoneTrim, ctx, 'meio_fio_base', [0, -h * 0.5 + 0.07, 0]);

  // Spaced vertical balusters
  const count = Math.min(24, Math.max(4, Math.round(len / (ctx.lod === 'high' ? 0.55 : 0.9))));
  for (let i = 0; i < count; i++) {
    const x = -len * 0.48 + (i / Math.max(1, count - 1)) * (len * 0.96);
    addSubMesh(holder, new THREE.CylinderGeometry(t * 0.3, t * 0.38, h - 0.2, 8), ctx.primaryMaterial, ctx, `balaustre_${i + 1}`, [x, 0, 0], [0, 0, 0], true);
  }
}

function buildPitchedRoofAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy, dz] = ctx.peca.dimensoes_m;
  const hw = Math.abs(dx) * 0.5;
  const hh = Math.abs(dy) * 0.5;
  const len = Math.abs(dz);
  const isSlateOrMetal = /(ardosia|palacio|capela|gotico|metal|zinco|chumbo|slate)/i.test(ctx.peca.id);

  // Main triangular pitched prism roof
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(0, hh);
  shape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false });
  roofGeo.translate(0, 0, -len * 0.5);
  roofGeo.computeVertexNormals();
  addSubMesh(parent, roofGeo, ctx.primaryMaterial, ctx, 'telhado_corpo');

  // Rounded ridge tile cap (cumeeira) matching roof material + slim gutter/fascia eaves
  const ridgeRadius = Math.max(0.08, Math.min(0.14, dy * 0.09));
  addSubMesh(
    parent,
    new THREE.CylinderGeometry(ridgeRadius, ridgeRadius, len + 0.08, 10),
    ctx.primaryMaterial,
    ctx,
    'cumeeira',
    [0, hh + ridgeRadius * 0.25, 0],
    [Math.PI / 2, 0, 0],
    true,
  );
  const fasciaMat = isSlateOrMetal ? pal.stoneTrim : pal.darkMetal;
  addSubMesh(parent, new THREE.BoxGeometry(0.1, 0.14, len + 0.06), fasciaMat, ctx, 'beiral_esq', [-hw, -hh + 0.05, 0], [0, 0, 0], true);
  addSubMesh(parent, new THREE.BoxGeometry(0.1, 0.14, len + 0.06), fasciaMat, ctx, 'beiral_dir', [hw, -hh + 0.05, 0], [0, 0, 0], true);

  // Raised standing-seam ribs ONLY on slate/gothic/metal roofs (never harsh black bars on terracotta tile roofs!)
  if (ctx.lod === 'high' && isSlateOrMetal) {
    const slopeLen = Math.hypot(hw, Math.abs(dy));
    const slopeAngle = Math.atan2(Math.abs(dy), hw);
    const ribCount = Math.min(10, Math.max(4, Math.round(len / 1.45)));
    for (let i = 0; i < ribCount; i++) {
      const z = -len * 0.45 + (i / Math.max(1, ribCount - 1)) * (len * 0.9);
      addSubMesh(parent, new THREE.BoxGeometry(slopeLen, 0.05, 0.05), pal.darkMetal, ctx, `ripa_e_${i + 1}`, [-hw * 0.5, 0.02, z], [0, 0, slopeAngle], true);
      addSubMesh(parent, new THREE.BoxGeometry(slopeLen, 0.05, 0.05), pal.darkMetal, ctx, `ripa_d_${i + 1}`, [hw * 0.5, 0.02, z], [0, 0, -slopeAngle], true);
    }
  }
}

function buildColumnOrTowerAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy, dz] = ctx.peca.dimensoes_m;
  const r = Math.max(0.06, (Math.abs(dx) + Math.abs(dz)) * 0.25);
  const h = Math.abs(dy);
  const radialSegs = /octogon/i.test(ctx.peca.id) ? 8 : ctx.lod === 'high' ? 28 : 18;

  // Main shaft
  addSubMesh(parent, new THREE.CylinderGeometry(r, r * 1.03, h, radialSegs), ctx.primaryMaterial, ctx, 'fuste');
  // Molded plinth base & capital collar
  const capH = Math.min(0.45, h * 0.09);
  addSubMesh(parent, new THREE.CylinderGeometry(r * 1.12, r * 1.18, capH, radialSegs), pal.stoneTrim, ctx, 'base_plinto', [0, -h * 0.5 + capH * 0.5, 0], [0, 0, 0], true);
  addSubMesh(parent, new THREE.CylinderGeometry(r * 1.16, r * 1.06, capH, radialSegs), pal.stoneTrim, ctx, 'capitel', [0, h * 0.5 - capH * 0.5, 0], [0, 0, 0], true);

  // Mid-height stone belt course on tall towers in HIGH LOD
  if (ctx.lod === 'high' && h > 5.0) {
    addSubMesh(parent, new THREE.CylinderGeometry(r * 1.09, r * 1.09, 0.26, radialSegs), pal.stoneTrim, ctx, 'cinturao_pedra', [0, h * 0.14, 0], [0, 0, 0], true);
  }
}

function buildTreeCanopyAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy, dz] = ctx.peca.dimensoes_m;
  const rx = Math.abs(dx) * 0.5;
  const ry = Math.abs(dy) * 0.5;
  const rz = Math.abs(dz) * 0.5;
  const tufts: Array<[number, number, number, number]> = [
    [0, 0.12, 0, 0.68],
    [-0.42, -0.05, 0.25, 0.52],
    [0.44, -0.02, 0.2, 0.5],
    [0.15, -0.08, -0.42, 0.54],
    [-0.3, -0.1, -0.35, 0.48],
    [0, 0.42, 0, 0.46],
  ];
  tufts.forEach(([ox, oy, oz, scale], i) => {
    const g = new THREE.IcosahedronGeometry(1, ctx.lod === 'high' ? 2 : 1);
    g.scale(rx * scale, ry * scale, rz * scale);
    addSubMesh(parent, g, i % 2 === 0 ? ctx.primaryMaterial : pal.foliage, ctx, `folhagem_${i + 1}`, [ox * rx, oy * ry, oz * rz], [0, i * 0.7, 0], true);
  });
}

/**
 * 18. VEHICLE SIDE MIRROR (Aerodynamic housing + silver reflective glass + inward mounting arm bracket!)
 */
function buildSideMirrorAssembly(parent: THREE.Object3D, ctx: DetailBuildContext, pal: SubPalette): void {
  const [dx, dy, dz] = ctx.peca.dimensoes_m;
  const w = Math.max(0.1, Math.abs(dx));
  const h = Math.max(0.14, Math.abs(dy));
  const d = Math.max(0.06, Math.abs(dz));
  // Determine inward direction toward vehicle centerline X=0
  const sideSign = ctx.peca.posicao_m[0] >= 0 ? -1 : 1;
  const armLen = Math.max(0.24, Math.min(0.42, Math.abs(ctx.peca.posicao_m[0]) * 0.22));

  // Mirror housing + reflective glass face
  addSubMesh(parent, new THREE.BoxGeometry(w, h, d), pal.darkMetal, ctx, 'carcaca_espelho');
  addSubMesh(parent, new THREE.BoxGeometry(w * 0.82, h * 0.86, 0.015), pal.chrome, ctx, 'lente_espelho', [0, 0, -d * 0.51], [0, 0, 0], true);

  // Upper & lower tubular mounting arms extending inward toward vehicle A-pillar
  const r = 0.016;
  addSubMesh(
    parent,
    new THREE.CylinderGeometry(r, r, armLen, 8),
    pal.iron,
    ctx,
    'haste_sup',
    [sideSign * (armLen * 0.5), h * 0.34, 0],
    [0, 0, Math.PI / 2],
    true,
  );
  addSubMesh(
    parent,
    new THREE.CylinderGeometry(r, r, armLen, 8),
    pal.iron,
    ctx,
    'haste_inf',
    [sideSign * (armLen * 0.5), -h * 0.34, 0],
    [0, 0, Math.PI / 2],
    true,
  );
  // Base mounting plate anchored on A-pillar
  addSubMesh(
    parent,
    new THREE.BoxGeometry(0.04, h * 0.82, 0.08),
    pal.iron,
    ctx,
    'suporte_base',
    [sideSign * armLen, 0, 0],
    [0, 0, 0],
    true,
  );
}

/**
 * Attempts to build a high-detail semantic multi-part 3D sub-assembly for a piece
 * when LOD is 'mid' or 'high'. Returns true if handled, or false to fall back to
 * the standard primitive builder (which itself upgrades bevels on HIGH LOD).
 */
export function tryBuildDetailedPiece(
  parent: THREE.Object3D,
  ctx: DetailBuildContext,
  pal: SubPalette,
): boolean {
  // In LOW (Blocagem) LOD, keep pure crisp primitives so the user clearly sees the
  // dramatic jump from Blocagem -> Mid-Poly -> Alto Detalhe!
  if (ctx.lod === 'low') {
    return false;
  }

  const id = ctx.peca.id.toLowerCase();
  const prim = ctx.peca.tipo_primitiva;

  // 1. Wheels & Spare Tires
  if (
    prim === 'cylinder' &&
    (ctx.peca.articulacao?.tipo === 'roda' || /(roda|pneu|estepe|wheel|tire)/i.test(id)) &&
    !/(eixo|paralama|caixa_roda)/i.test(id)
  ) {
    buildWheelAssembly(parent, ctx, pal);
    return true;
  }

  // 2. Staircases (internal & external flights — NEVER a plain ramp!)
  if (
    prim === 'box' &&
    /(escada|escadaria|stair)/i.test(id) &&
    !/(degrau|patamar|guarda|helicoidal)/i.test(id)
  ) {
    buildStaircaseAssembly(parent, ctx, pal);
    return true;
  }

  // 3. Beds (cama / leito / bed)
  if (prim === 'box' && /(cama|leito|\bbed\b|beliche)/i.test(id)) {
    buildBedAssembly(parent, ctx, pal);
    return true;
  }

  // 4. Iron Portcullis (real crossed iron bars + bottom spikes!)
  if (prim === 'box' && /(grade_levadica|portcullis)/i.test(id)) {
    buildPortcullisAssembly(parent, ctx, pal);
    return true;
  }

  // 5. Doors & Gates (framed panels + hinges + handles/rings!)
  if (prim === 'box' && /(porta_|portao_folha|^porta$|^portao$|door|gate_leaf)/i.test(id)) {
    buildDoorAssembly(parent, ctx, pal);
    return true;
  }

  // 6. Tables, Desks & Altars
  if (prim === 'box' && /(mesa|escrivaninha|altar|table|desk)/i.test(id)) {
    buildTableAssembly(parent, ctx, pal);
    return true;
  }

  // 7. Seats, Chairs, Benches & Thrones
  if (
    prim === 'box' &&
    /(trono_real_assento|trono_salao|^trono$|banco_|assento_|cadeira|poltrona|seat|chair|bench)/i.test(id) &&
    !/(encosto|estrado)/i.test(id)
  ) {
    buildSeatAssembly(parent, ctx, pal);
    return true;
  }

  // 8. Bookshelves & Cabinets (open shelves packed with 3D books!)
  if (prim === 'box' && /(estante|biblioteca|armario|bookshelf|cabinet)/i.test(id)) {
    buildBookshelfAssembly(parent, ctx, pal);
    return true;
  }

  // 9. Windows, Vehicle Side Glass, Gothic Lancets, Stained Glass & Rose Windows
  if (
    /(rosacea|vitral|lanceta|janela_deslizante|janela_.*|vidro_lat|palacio_.*_jan|menagem_janela|relogio_campanario_jan|window)/i.test(id) &&
    !/(parabrisa|farol|lanterna)/i.test(id)
  ) {
    buildWindowAssembly(parent, ctx, pal);
    return true;
  }

  // 10. Steering Wheel
  if (/(volante|steering)/i.test(id)) {
    buildSteeringWheelAssembly(parent, ctx, pal);
    return true;
  }

  // 11. Fireplace Hearth
  if (prim === 'box' && /(lareira_pedra|^lareira$|fireplace)/i.test(id)) {
    buildFireplaceAssembly(parent, ctx, pal);
    return true;
  }

  // 12. Headlights
  if (/(farol|headlight)/i.test(id)) {
    buildHeadlightAssembly(parent, ctx, pal);
    return true;
  }

  // 13. Chandeliers
  if (/(candelabro|lustre|chandelier)/i.test(id) && prim === 'torus') {
    buildChandelierAssembly(parent, ctx, pal);
    return true;
  }

  // 14. Balustrades / Guardrails
  if (prim === 'box' && /(guarda_corpo|balaustrada|guardrail)/i.test(id)) {
    buildBalustradeAssembly(parent, ctx, pal);
    return true;
  }

  // 15. Pitched Roofs (prism with ridge cap, eaves & standing-seam slate ribs!)
  if (prim === 'prism' && /(telhado|teto|roof)/i.test(id)) {
    buildPitchedRoofAssembly(parent, ctx, pal);
    return true;
  }

  // 16. Columns, Pillars & Towers (plinth base + capital + stone belt course!)
  if (
    prim === 'cylinder' &&
    /(coluna|pilar|torre_)/i.test(id) &&
    !/(coroamento|galeria|telhado|pinaculo|agulha|escada)/i.test(id)
  ) {
    buildColumnOrTowerAssembly(parent, ctx, pal);
    return true;
  }

  // 17. Tree Canopies
  if ((prim === 'sphere' || prim === 'cone') && /(copa|folhagem|arvore|canopy|tree)/i.test(id)) {
    buildTreeCanopyAssembly(parent, ctx, pal);
    return true;
  }

  // 18. Vehicle Side Mirrors (with inward mounting brackets!)
  if (prim === 'box' && /(retrovisor|espelho_lat|side_mirror)/i.test(id)) {
    buildSideMirrorAssembly(parent, ctx, pal);
    return true;
  }

  return false;
}
