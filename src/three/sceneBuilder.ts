import * as THREE from 'three';
import type {
  LightingPreset,
  NoirShaderParams,
  PlacedAsset,
  SceneBlueprint,
  WallSegment,
} from '../../shared/types';
import { createNoirOutlineMaterial, createNoirShaderMaterial } from './noirShader';

export interface SceneTextures {
  albedo?: THREE.Texture | null;
  normal?: THREE.Texture | null;
  roughness?: THREE.Texture | null;
}

export interface BuildSceneOptions {
  blueprint: SceneBlueprint;
  shader: NoirShaderParams;
  preset: LightingPreset;
  useNoirShader: boolean;
  showCollisions: boolean;
  textures: SceneTextures;
}

function makeMaterial(
  colorHex: string,
  opts: {
    useNoirShader: boolean;
    shader: NoirShaderParams;
    preset: LightingPreset;
    textures?: SceneTextures;
    uvScale?: number;
    roughness?: number;
    metalness?: number;
    emissive?: number;
    applySceneMaps?: boolean;
  },
): THREE.Material {
  if (opts.useNoirShader) {
    return createNoirShaderMaterial(opts.shader, opts.preset, {
      baseColor: colorHex,
      uvScale: opts.uvScale ?? 1.0,
      emissive: opts.emissive ?? 0,
      albedoMap: opts.applySceneMaps ? opts.textures?.albedo : null,
      normalMap: opts.applySceneMaps ? opts.textures?.normal : null,
      roughnessMap: opts.applySceneMaps ? opts.textures?.roughness : null,
    });
  }
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    map: opts.applySceneMaps ? opts.textures?.albedo ?? null : null,
    normalMap: opts.applySceneMaps ? opts.textures?.normal ?? null : null,
    roughnessMap: opts.applySceneMaps ? opts.textures?.roughness ?? null : null,
    roughness: opts.roughness ?? 0.84,
    metalness: opts.metalness ?? 0.1,
    emissive: opts.emissive ? new THREE.Color(colorHex) : new THREE.Color(0x000000),
    emissiveIntensity: opts.emissive ?? 0,
  });
}

function addOutlineClone(
  mesh: THREE.Mesh,
  outlineMat: THREE.Material,
  enabled: boolean,
): void {
  if (!enabled) return;
  const hull = new THREE.Mesh(mesh.geometry, outlineMat);
  hull.name = `${mesh.name}_outline`;
  hull.userData.isOutline = true;
  mesh.add(hull);
}

function addGroundedBox(
  parent: THREE.Object3D,
  name: string,
  w: number,
  h: number,
  d: number,
  x: number,
  yBottom: number,
  z: number,
  material: THREE.Material,
  outlineMat?: THREE.Material,
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = name;
  mesh.position.set(x, yBottom + h / 2, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (outlineMat) addOutlineClone(mesh, outlineMat, true);
  parent.add(mesh);
  return mesh;
}

/**
 * Builds composite 3-10 part procedural 3D models for every canonical UUH-TAPERA archetype,
 * pivoted cleanly at bottom-center (Y=0) so nothing ever floats.
 */
export function buildCompositePropGroup(
  asset: PlacedAsset,
  opts: {
    useNoirShader: boolean;
    shader: NoirShaderParams;
    preset: LightingPreset;
    outlineMat: THREE.Material;
  },
): THREE.Group {
  const group = new THREE.Group();
  group.name = asset.id;
  group.position.set(asset.position.x, asset.position.y, asset.position.z);
  group.rotation.set(asset.rotation.x, asset.rotation.y, asset.rotation.z);
  group.scale.set(asset.scale.x, asset.scale.y, asset.scale.z);
  group.userData = {
    selectable: true,
    assetId: asset.id,
    archetype: asset.archetype,
  };

  const { x: w, y: h, z: d } = asset.dimensions;
  const primaryMat = makeMaterial(asset.color, {
    useNoirShader: opts.useNoirShader,
    shader: opts.shader,
    preset: opts.preset,
    roughness: 0.82,
    metalness: 0.14,
  });
  const metalMat = makeMaterial('#2b323d', {
    useNoirShader: opts.useNoirShader,
    shader: opts.shader,
    preset: opts.preset,
    roughness: 0.42,
    metalness: 0.72,
  });
  const glassMat = makeMaterial('#6ea4ba', {
    useNoirShader: opts.useNoirShader,
    shader: opts.shader,
    preset: opts.preset,
    roughness: 0.18,
    metalness: 0.15,
    emissive: 0.12,
  });
  const glowMat = makeMaterial(asset.color, {
    useNoirShader: opts.useNoirShader,
    shader: opts.shader,
    preset: opts.preset,
    roughness: 0.25,
    metalness: 0.05,
    emissive: 0.95,
  });

  const outline = opts.useNoirShader ? opts.outlineMat : undefined;

  switch (asset.archetype) {
    case 'bus_canopy': {
      // Awning roof + steel fascia + 4 H-columns + base plates
      addGroundedBox(group, 'roof', w, 0.18, d, 0, h - 0.18, 0, primaryMat, outline);
      addGroundedBox(group, 'fascia', w + 0.12, 0.24, d + 0.12, 0, h - 0.34, 0, metalMat, outline);
      const colOffsets = [
        [-w * 0.42, -d * 0.32],
        [w * 0.42, -d * 0.32],
        [-w * 0.42, d * 0.32],
        [w * 0.42, d * 0.32],
      ];
      colOffsets.forEach(([cx, cz], idx) => {
        addGroundedBox(group, `col_${idx}`, 0.18, h - 0.2, 0.18, cx, 0, cz, metalMat, outline);
        addGroundedBox(group, `base_${idx}`, 0.36, 0.12, 0.36, cx, 0, cz, primaryMat);
      });
      break;
    }

    case 'ticket_booth':
    case 'newsstand': {
      // Lower counter skirt + upper cornice + corner pillars + recessed glass + counter shelf
      addGroundedBox(group, 'lower_body', w, h * 0.44, d, 0, 0, 0, primaryMat, outline);
      addGroundedBox(group, 'counter_ledge', w + 0.18, 0.08, d + 0.22, 0, h * 0.44, 0.04, metalMat, outline);
      addGroundedBox(group, 'glass_core', w * 0.88, h * 0.36, d * 0.86, 0, h * 0.48, 0, glassMat);
      addGroundedBox(group, 'canopy_top', w + 0.26, h * 0.18, d + 0.32, 0, h * 0.84, 0.06, metalMat, outline);
      const px = w * 0.46;
      const pz = d * 0.45;
      addGroundedBox(group, 'pillar_fl', 0.1, h * 0.4, 0.1, -px, h * 0.46, pz, metalMat);
      addGroundedBox(group, 'pillar_fr', 0.1, h * 0.4, 0.1, px, h * 0.46, pz, metalMat);
      break;
    }

    case 'snack_counter':
    case 'bar_counter': {
      addGroundedBox(group, 'plinth', w - 0.14, 0.14, d - 0.14, 0, 0, 0, metalMat);
      addGroundedBox(group, 'body', w, h - 0.24, d, 0, 0.14, 0, primaryMat, outline);
      addGroundedBox(group, 'top_slab', w + 0.14, 0.1, d + 0.18, 0, h - 0.1, 0, metalMat, outline);
      // 3 bar stools in front
      const stoolCount = Math.max(2, Math.floor(w / 1.1));
      for (let i = 0; i < stoolCount; i += 1) {
        const sx = -w * 0.36 + (i / Math.max(1, stoolCount - 1)) * (w * 0.72);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.62, 8), metalMat);
        leg.position.set(sx, 0.31, d / 2 + 0.42);
        group.add(leg);
        const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.18, 0.08, 12), primaryMat);
        seat.position.set(sx, 0.65, d / 2 + 0.42);
        group.add(seat);
      }
      break;
    }

    case 'neon_sign': {
      addGroundedBox(group, 'backing', w, h, d * 0.55, 0, 0, 0, metalMat, outline);
      addGroundedBox(group, 'tube_frame', w * 0.9, h * 0.62, d * 0.48, 0, h * 0.19, d * 0.35, glowMat);
      addGroundedBox(group, 'bracket_l', 0.12, h * 0.25, 0.35, -w * 0.36, h * 0.38, -0.15, metalMat);
      addGroundedBox(group, 'bracket_r', 0.12, h * 0.25, 0.35, w * 0.36, h * 0.38, -0.15, metalMat);
      break;
    }

    case 'lamp_post': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.6, 10), metalMat);
      base.position.set(0, 0.3, 0);
      group.add(base);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.11, h - 0.5, 10), metalMat);
      pole.position.set(0, 0.5 + (h - 0.5) / 2, 0);
      pole.castShadow = true;
      group.add(pole);
      addGroundedBox(group, 'arm', 0.9, 0.08, 0.08, 0.42, h - 0.16, 0, metalMat);
      addGroundedBox(group, 'lamp_housing', 0.42, 0.14, 0.24, 0.82, h - 0.24, 0, metalMat, outline);
      addGroundedBox(group, 'lamp_bulb', 0.34, 0.07, 0.18, 0.82, h - 0.3, 0, glowMat);
      break;
    }

    case 'sewer_manhole':
    case 'bunker_hatch': {
      const rim = new THREE.Mesh(
        new THREE.CylinderGeometry(w * 0.52, w * 0.56, Math.max(0.06, h * 0.7), 18),
        metalMat,
      );
      rim.position.set(0, Math.max(0.03, h * 0.35), 0);
      rim.receiveShadow = true;
      group.add(rim);
      const lid = new THREE.Mesh(
        new THREE.CylinderGeometry(w * 0.45, w * 0.45, Math.max(0.05, h), 18),
        primaryMat,
      );
      lid.position.set(0, Math.max(0.04, h * 0.55), 0);
      if (outline) addOutlineClone(lid, outline, true);
      group.add(lid);
      // Warning accent handle bar
      addGroundedBox(group, 'handle', w * 0.36, 0.06, 0.08, 0, h, 0, glowMat);
      break;
    }

    case 'crt_desk':
    case 'control_console': {
      addGroundedBox(group, 'desk_top', w, 0.08, d, 0, 0.74, 0, primaryMat, outline);
      addGroundedBox(group, 'leg_l', 0.12, 0.74, d * 0.88, -w / 2 + 0.1, 0, 0, metalMat);
      addGroundedBox(group, 'leg_r', 0.12, 0.74, d * 0.88, w / 2 - 0.1, 0, 0, metalMat);
      const monitorCount = Math.max(1, Math.min(3, Math.floor(w / 1.0)));
      for (let i = 0; i < monitorCount; i += 1) {
        const mx = monitorCount === 1 ? 0 : -w * 0.3 + (i / (monitorCount - 1)) * (w * 0.6);
        addGroundedBox(group, `crt_case_${i}`, 0.52, 0.46, 0.44, mx, 0.82, -0.05, metalMat, outline);
        addGroundedBox(group, `crt_screen_${i}`, 0.42, 0.32, 0.04, mx, 0.9, 0.18, glowMat);
      }
      break;
    }

    case 'turbine_unit': {
      addGroundedBox(group, 'concrete_pad', w, 0.42, d, 0, 0, 0, metalMat, outline);
      const stator = new THREE.Mesh(
        new THREE.CylinderGeometry(w * 0.42, w * 0.46, h * 0.62, 16),
        primaryMat,
      );
      stator.position.set(0, 0.42 + h * 0.31, 0);
      stator.castShadow = true;
      if (outline) addOutlineClone(stator, outline, true);
      group.add(stator);
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(w * 0.28, w * 0.36, h * 0.24, 16),
        metalMat,
      );
      cap.position.set(0, 0.42 + h * 0.62 + h * 0.12, 0);
      group.add(cap);
      addGroundedBox(group, 'pipe_in', 0.45, h * 0.45, d * 0.55, w * 0.36, 0.42, 0, metalMat);
      break;
    }

    case 'rail_track': {
      // Gravel ballast + wooden sleepers + twin steel rails
      addGroundedBox(group, 'ballast', w, 0.08, d, 0, 0, 0, primaryMat);
      const sleeperCount = Math.max(6, Math.floor(w / 0.85));
      for (let i = 0; i < sleeperCount; i += 1) {
        const sx = -w / 2 + 0.4 + (i / Math.max(1, sleeperCount - 1)) * (w - 0.8);
        addGroundedBox(group, `sleeper_${i}`, 0.22, 0.07, d * 0.86, sx, 0.06, 0, primaryMat);
      }
      addGroundedBox(group, 'rail_n', w, 0.09, 0.08, 0, 0.12, -d * 0.32, metalMat);
      addGroundedBox(group, 'rail_s', w, 0.09, 0.08, 0, 0.12, d * 0.32, metalMat);
      break;
    }

    case 'bookshelf': {
      addGroundedBox(group, 'frame_back', w, h, 0.08, 0, 0, -d / 2 + 0.04, primaryMat, outline);
      addGroundedBox(group, 'side_l', 0.08, h, d, -w / 2 + 0.04, 0, 0, primaryMat);
      addGroundedBox(group, 'side_r', 0.08, h, d, w / 2 - 0.04, 0, 0, primaryMat);
      for (let s = 0; s < 5; s += 1) {
        const sy = (s / 4) * (h - 0.12);
        addGroundedBox(group, `shelf_${s}`, w - 0.08, 0.06, d, 0, sy, 0, primaryMat);
      }
      break;
    }

    case 'iron_gate': {
      addGroundedBox(group, 'post_l', 0.18, h, 0.18, -w / 2 + 0.09, 0, 0, metalMat, outline);
      addGroundedBox(group, 'post_r', 0.18, h, 0.18, w / 2 - 0.09, 0, 0, metalMat, outline);
      addGroundedBox(group, 'bar_top', w, 0.1, 0.1, 0, h - 0.22, 0, metalMat);
      addGroundedBox(group, 'bar_bot', w, 0.1, 0.1, 0, 0.24, 0, metalMat);
      const bars = Math.max(5, Math.floor(w / 0.28));
      for (let i = 1; i < bars; i += 1) {
        const bx = -w / 2 + (i / bars) * w;
        addGroundedBox(group, `picket_${i}`, 0.05, h - 0.1, 0.05, bx, 0.05, 0, metalMat);
      }
      break;
    }

    case 'bench': {
      addGroundedBox(group, 'seat', w, 0.08, d * 0.65, 0, 0.44, 0.06, primaryMat, outline);
      addGroundedBox(group, 'backrest', w, 0.36, 0.07, 0, 0.54, -d * 0.28, primaryMat, outline);
      addGroundedBox(group, 'leg_l', 0.1, 0.46, d * 0.72, -w * 0.4, 0, 0, metalMat);
      addGroundedBox(group, 'leg_r', 0.1, 0.46, d * 0.72, w * 0.4, 0, 0, metalMat);
      break;
    }

    case 'tombstone': {
      addGroundedBox(group, 'plinth', w * 1.1, 0.28, d * 1.15, 0, 0, 0, metalMat, outline);
      addGroundedBox(group, 'stele', w * 0.76, h - 0.28, d * 0.42, 0, 0.28, 0, primaryMat, outline);
      addGroundedBox(group, 'cap', w * 0.86, 0.14, d * 0.5, 0, h - 0.14, 0, primaryMat);
      break;
    }

    case 'crate_stack': {
      addGroundedBox(group, 'crate_a', w * 0.56, h * 0.62, d * 0.58, -w * 0.18, 0, -d * 0.1, primaryMat, outline);
      addGroundedBox(group, 'crate_b', w * 0.44, h * 0.48, d * 0.52, w * 0.24, 0, d * 0.14, metalMat, outline);
      addGroundedBox(group, 'crate_c', w * 0.42, h * 0.42, d * 0.42, -w * 0.1, h * 0.62, -d * 0.05, primaryMat, outline);
      break;
    }

    case 'blenderkit_proxy': {
      // Translucent architectural bounding-box proxy clearly marked for local Blender 5.3 resolution
      const proxyMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(asset.color || '#e89b3c'),
        transparent: true,
        opacity: 0.34,
        roughness: 0.6,
      });
      const box = addGroundedBox(group, 'proxy_hull', w, h, d, 0, 0, 0, proxyMat);
      const wire = new THREE.LineSegments(
        new THREE.EdgesGeometry(box.geometry),
        new THREE.LineBasicMaterial({ color: 0xe89b3c }),
      );
      wire.position.copy(box.position);
      group.add(wire);
      break;
    }

    default: {
      addGroundedBox(group, 'prop_body', w, h, d, 0, 0, 0, primaryMat, outline);
      break;
    }
  }

  return group;
}

/**
 * Builds a toggleable 1.75m composite graphic-novel noir investigator scale mannequin
 * grounded strictly at Y=0.
 */
export function buildHumanScaleMannequin(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'ScaleMannequin_1_75m';
  const coatMat = new THREE.MeshStandardMaterial({ color: 0x3b4859, roughness: 0.85, metalness: 0.08 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xe89b3c, roughness: 0.5, metalness: 0.2 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e222b, roughness: 0.78 });

  // Boots + legs (0.0 -> 0.84m)
  [-0.1, 0.1].forEach((lx) => {
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.24), darkMat);
    boot.position.set(lx, 0.07, 0.03);
    root.add(boot);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.72, 10), darkMat);
    leg.position.set(lx, 0.48, 0);
    root.add(leg);
  });

  // Trench coat torso (0.82 -> 1.44m)
  const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.23, 0.74, 12), coatMat);
  coat.position.set(0, 1.07, 0);
  coat.castShadow = true;
  root.add(coat);

  // Shoulders + arms
  const shoulders = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.2), coatMat);
  shoulders.position.set(0, 1.4, 0);
  root.add(shoulders);

  [-0.24, 0.24].forEach((ax) => {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.58, 8), coatMat);
    arm.position.set(ax, 1.12, 0);
    root.add(arm);
  });

  // Head + collar (1.46 -> 1.75m exact)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 14), accentMat);
  head.position.set(0, 1.635, 0);
  head.castShadow = true;
  root.add(head);

  // 1.75m height gauge ruler beside mannequin
  const gaugePost = new THREE.Mesh(new THREE.BoxGeometry(0.025, 1.75, 0.025), accentMat);
  gaugePost.position.set(0.46, 0.875, 0);
  root.add(gaugePost);
  const gaugeCap = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.02, 0.025), accentMat);
  gaugeCap.position.set(0.34, 1.75, 0);
  root.add(gaugeCap);

  root.position.set(1.4, 0, 2.2);
  return root;
}

/**
 * Builds the architectural scene (ground slab, zone floor inlays, walls with real
 * doorway/window cutouts, cutaway ceiling beams, and optional -col collision overlay).
 */
export function buildArchitectureGroup(opts: BuildSceneOptions): THREE.Group {
  const { blueprint, shader, preset, useNoirShader, showCollisions, textures } = opts;
  const archGroup = new THREE.Group();
  archGroup.name = 'ArchitectureRoot';

  const outlineMat = createNoirOutlineMaterial(shader, preset);

  const wallMat = makeMaterial(blueprint.palette.primary, {
    useNoirShader,
    shader,
    preset,
    textures,
    uvScale: 2.0,
    roughness: 0.88,
    metalness: 0.06,
    applySceneMaps: true,
  });

  const floorMat = makeMaterial(blueprint.palette.secondary, {
    useNoirShader,
    shader,
    preset,
    textures,
    uvScale: 4.0,
    roughness: 0.72,
    metalness: 0.08,
    applySceneMaps: true,
  });

  const trimMat = makeMaterial('#252a33', {
    useNoirShader,
    shader,
    preset,
    roughness: 0.62,
    metalness: 0.35,
  });

  const collisionMat = new THREE.MeshBasicMaterial({
    color: 0x48f097,
    wireframe: true,
    transparent: true,
    opacity: 0.42,
  });

  // 1. Ground slab (top strictly at Y=0)
  const { width, depth, height } = blueprint.envelope;
  const floorMesh = addGroundedBox(
    archGroup,
    'FloorSlab-col',
    width + 0.6,
    0.24,
    depth + 0.6,
    0,
    -0.24,
    0,
    floorMat,
  );
  if (showCollisions) {
    const col = new THREE.Mesh(floorMesh.geometry, collisionMat);
    col.position.copy(floorMesh.position);
    archGroup.add(col);
  }

  // Subtle zone inlay planes offset by +0.015 on Y (zero Z-fighting)
  blueprint.zones.forEach((zone, idx) => {
    const zoneColor =
      zone.floorMaterial === 'wet_asphalt'
        ? '#1f2530'
        : zone.floorMaterial === 'rotten_wood'
          ? '#3b2e26'
          : zone.floorMaterial === 'metal_grate'
            ? '#2a363b'
            : '#333944';
    const zMat = makeMaterial(zoneColor, {
      useNoirShader,
      shader,
      preset,
      textures,
      uvScale: 3.0,
      roughness: zone.floorMaterial === 'wet_asphalt' ? 0.45 : 0.82,
      applySceneMaps: true,
    });
    const plate = addGroundedBox(
      archGroup,
      `zone_floor_${idx}`,
      zone.width,
      0.025,
      zone.depth,
      zone.x,
      0.002,
      zone.z,
      zMat,
    );
    plate.castShadow = false;
  });

  // 2. Architectural walls with real doorway/window openings & frames
  const buildWall = (wall: WallSegment, idx: number) => {
    const dx = wall.x2 - wall.x1;
    const dz = wall.z2 - wall.z1;
    const length = Math.hypot(dx, dz);
    if (length < 0.2) return;
    const angle = -Math.atan2(dz, dx);

    const wGroup = new THREE.Group();
    wGroup.name = `Wall_${idx}_${wall.id}`;
    wGroup.position.set(wall.x1, 0, wall.z1);
    wGroup.rotation.y = angle;

    const addWallPart = (name: string, start: number, segLen: number, y0: number, segH: number) => {
      if (segLen < 0.1 || segH < 0.1) return;
      const m = addGroundedBox(
        wGroup,
        `${name}-col`,
        segLen,
        segH,
        wall.thickness,
        start + segLen / 2,
        y0,
        0,
        wallMat,
        useNoirShader ? outlineMat : undefined,
      );
      if (showCollisions) {
        const col = new THREE.Mesh(m.geometry, collisionMat);
        col.position.copy(m.position);
        wGroup.add(col);
      }
    };

    if (wall.hasDoor) {
      const doorW = Math.min(length - 0.6, wall.doorWidth ?? 1.3);
      const doorH = Math.min(wall.height - 0.3, wall.doorHeight ?? 2.35);
      const center = Math.max(
        doorW / 2 + 0.2,
        Math.min(length - doorW / 2 - 0.2, length * (wall.doorOffset ?? 0.5)),
      );
      addWallPart(`${wall.id}_L`, 0, center - doorW / 2, 0, wall.height);
      addWallPart(`${wall.id}_R`, center + doorW / 2, length - (center + doorW / 2), 0, wall.height);
      addWallPart(`${wall.id}_lintel`, center - doorW / 2, doorW, doorH, wall.height - doorH);
      // Door jamb trim
      addGroundedBox(wGroup, `${wall.id}_jambL`, 0.08, doorH, wall.thickness + 0.06, center - doorW / 2, 0, 0, trimMat);
      addGroundedBox(wGroup, `${wall.id}_jambR`, 0.08, doorH, wall.thickness + 0.06, center + doorW / 2, 0, 0, trimMat);
      addGroundedBox(wGroup, `${wall.id}_head`, doorW + 0.12, 0.09, wall.thickness + 0.06, center, doorH, 0, trimMat);
    } else if (wall.hasWindow) {
      const winW = Math.min(length - 0.6, wall.windowWidth ?? 1.8);
      const sill = Math.min(wall.height - 1.0, wall.windowSill ?? 1.05);
      const winH = Math.min(wall.height - sill - 0.25, wall.windowHeight ?? 1.35);
      const center = Math.max(
        winW / 2 + 0.2,
        Math.min(length - winW / 2 - 0.2, length * (wall.windowOffset ?? 0.5)),
      );
      addWallPart(`${wall.id}_L`, 0, center - winW / 2, 0, wall.height);
      addWallPart(`${wall.id}_R`, center + winW / 2, length - (center + winW / 2), 0, wall.height);
      addWallPart(`${wall.id}_sill`, center - winW / 2, winW, 0, sill);
      addWallPart(`${wall.id}_head`, center - winW / 2, winW, sill + winH, wall.height - (sill + winH));
      // Window frame & mullion
      addGroundedBox(wGroup, `${wall.id}_sillTrim`, winW + 0.14, 0.08, wall.thickness + 0.1, center, sill, 0, trimMat);
      addGroundedBox(wGroup, `${wall.id}_mullion`, 0.06, winH, 0.08, center, sill, 0, trimMat);
    } else {
      addWallPart(`${wall.id}_full`, 0, length, 0, wall.height);
    }

    // Architectural baseboard & top cornice for strong graphic-novel silhouette
    addGroundedBox(wGroup, `${wall.id}_baseboard`, length, 0.14, wall.thickness + 0.04, length / 2, 0, 0, trimMat);
    addGroundedBox(wGroup, `${wall.id}_cornice`, length, 0.12, wall.thickness + 0.08, length / 2, wall.height - 0.06, 0, trimMat);

    archGroup.add(wGroup);
  };

  blueprint.walls.forEach(buildWall);

  // 3. Ceiling / roof slab (respects cutaway ceiling toggle for interior editing)
  if (!blueprint.cutawayCeiling && blueprint.framing !== 'exterior') {
    addGroundedBox(
      archGroup,
      'RoofSlab-col',
      width + 0.5,
      0.18,
      depth + 0.5,
      0,
      height,
      0,
      trimMat,
    );
  } else if (blueprint.framing === 'interior' || blueprint.framing === 'mixed') {
    // Structural cutaway roof ribs along top edge so room proportions read crisply without occluding interior
    const beamCount = 3;
    for (let i = 0; i < beamCount; i += 1) {
      const bz = -depth * 0.35 + (i / (beamCount - 1)) * (depth * 0.7);
      addGroundedBox(archGroup, `cutaway_beam_${i}`, width, 0.14, 0.14, 0, height - 0.12, bz, trimMat);
    }
  }

  return archGroup;
}
