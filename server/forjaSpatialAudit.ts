import type { AuditIssue, ModeloJson, PecaModelo } from '../shared/forjaTypes';

export interface WorldBox {
  id: string;
  peca: PecaModelo;
  worldMat: Mat4;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cy: number;
  cz: number;
  sx: number;
  sy: number;
  sz: number;
}

const DEG2RAD = Math.PI / 180;

export interface Mat4 {
  // Column-major 4x4 matrix (same convention as Three.js)
  e: number[];
}

function mat4Identity(): Mat4 {
  return {
    e: [
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ],
  };
}

function mat4Multiply(a: Mat4, b: Mat4): Mat4 {
  const ae = a.e;
  const be = b.e;
  const te = new Array<number>(16);

  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      te[col * 4 + row] =
        ae[0 * 4 + row] * be[col * 4 + 0] +
        ae[1 * 4 + row] * be[col * 4 + 1] +
        ae[2 * 4 + row] * be[col * 4 + 2] +
        ae[3 * 4 + row] * be[col * 4 + 3];
    }
  }
  return { e: te };
}

function mat4FromPosEulerXYZ(
  pos: [number, number, number],
  rotDeg: [number, number, number],
): Mat4 {
  const rx = (rotDeg[0] || 0) * DEG2RAD;
  const ry = (rotDeg[1] || 0) * DEG2RAD;
  const rz = (rotDeg[2] || 0) * DEG2RAD;

  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);

  // Euler XYZ rotation matrix (matches Three.js default Euler order 'XYZ')
  const ae = cy * cz;
  const af = cy * sz;
  const be = sx * sy * cz + cx * sz;
  const bf = cx * cz - sx * sy * sz;
  const ce = sx * sz - cx * sy * cz;
  const cf = cx * sy * sz + sx * cz;

  return {
    e: [
      ae, be, ce, 0,
      -af, bf, cf, 0,
      sy, -sx * cy, cx * cy, 0,
      pos[0] || 0, pos[1] || 0, pos[2] || 0, 1,
    ],
  };
}

function transformPoint(m: Mat4, x: number, y: number, z: number): [number, number, number] {
  const e = m.e;
  return [
    e[0] * x + e[4] * y + e[8] * z + e[12],
    e[1] * x + e[5] * y + e[9] * z + e[13],
    e[2] * x + e[6] * y + e[10] * z + e[14],
  ];
}

function transformDirection(m: Mat4, x: number, y: number, z: number): [number, number, number] {
  const e = m.e;
  return [
    e[0] * x + e[4] * y + e[8] * z,
    e[1] * x + e[5] * y + e[9] * z,
    e[2] * x + e[6] * y + e[10] * z,
  ];
}

/**
 * Computes exact world-space rotated AABB for every piece in MODELO.JSON,
 * matching Three.js parent_id hierarchy & local rotation transforms.
 */
export function computeWorldBoxes(modelo: ModeloJson): WorldBox[] {
  const byId = new Map<string, PecaModelo>();
  for (const p of modelo.pecas) {
    byId.set(p.id, p);
  }

  const worldMatCache = new Map<string, Mat4>();
  const visiting = new Set<string>();

  const getWorldMat = (id: string): Mat4 => {
    const cached = worldMatCache.get(id);
    if (cached) return cached;
    const p = byId.get(id);
    if (!p || visiting.has(id)) return mat4Identity();

    visiting.add(id);
    const local = mat4FromPosEulerXYZ(p.posicao_m, p.rotacao_deg);
    let world = local;
    if (p.parent_id && p.parent_id !== 'root' && p.parent_id !== p.id && byId.has(p.parent_id)) {
      const parentMat = getWorldMat(p.parent_id);
      world = mat4Multiply(parentMat, local);
    }
    visiting.delete(id);
    worldMatCache.set(id, world);
    return world;
  };

  const boxes: WorldBox[] = [];
  for (const p of modelo.pecas) {
    const m = getWorldMat(p.id);
    const hx = Math.abs(p.dimensoes_m[0] || 0.1) * 0.5;
    const hy = Math.abs(p.dimensoes_m[1] || 0.1) * 0.5;
    const hz = Math.abs(p.dimensoes_m[2] || 0.1) * 0.5;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const sx of [-hx, hx]) {
      for (const sy of [-hy, hy]) {
        for (const sz of [-hz, hz]) {
          const [wx, wy, wz] = transformPoint(m, sx, sy, sz);
          if (wx < minX) minX = wx;
          if (wx > maxX) maxX = wx;
          if (wy < minY) minY = wy;
          if (wy > maxY) maxY = wy;
          if (wz < minZ) minZ = wz;
          if (wz > maxZ) maxZ = wz;
        }
      }
    }

    boxes.push({
      id: p.id,
      peca: p,
      worldMat: m,
      minX,
      maxX,
      minY,
      maxY,
      minZ,
      maxZ,
      cx: (minX + maxX) * 0.5,
      cy: (minY + maxY) * 0.5,
      cz: (minZ + maxZ) * 0.5,
      sx: maxX - minX,
      sy: maxY - minY,
      sz: maxZ - minZ,
    });
  }

  return boxes;
}

function overlap3D(a: WorldBox, b: WorldBox): { ox: number; oy: number; oz: number; vol: number } {
  const ox = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX));
  const oy = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));
  const oz = Math.max(0, Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ));
  return { ox, oy, oz, vol: ox * oy * oz };
}

function overlapXZ(a: WorldBox, b: WorldBox): { ox: number; oz: number; area: number } {
  const ox = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX));
  const oz = Math.max(0, Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ));
  return { ox, oz, area: ox * oz };
}

function isDescendantOrSiblingPair(a: PecaModelo, b: PecaModelo): boolean {
  return a.parent_id === b.id || b.parent_id === a.id;
}

function fmt(n: number): string {
  return n.toFixed(2);
}

function fmtBox(b: WorldBox): string {
  return `X[${fmt(b.minX)}..${fmt(b.maxX)}] Y[${fmt(b.minY)}..${fmt(b.maxY)}] Z[${fmt(b.minZ)}..${fmt(b.maxZ)}]`;
}

function aabbGap3D(a: WorldBox, b: WorldBox): number {
  const dx = Math.max(0, a.minX - b.maxX, b.minX - a.maxX);
  const dy = Math.max(0, a.minY - b.maxY, b.minY - a.maxY);
  const dz = Math.max(0, a.minZ - b.maxZ, b.minZ - a.maxZ);
  return Math.hypot(dx, dy, dz);
}

function getLocalDecalNormal(rotDeg: [number, number, number]): [number, number, number] {
  const m = mat4FromPosEulerXYZ([0, 0, 0], rotDeg);
  // Local +Z transformed by rotation matrix = 3rd column (indices 8, 9, 10)
  return [m.e[8], m.e[9], m.e[10]];
}

const RE_STAIR = /(escada|escadaria|stair)/i;
const RE_FURNITURE =
  /(cama|leito|\bbed\b|beliche|mesa|escrivaninha|cadeira|poltrona|sofa|banco|estante|armario|bancada|pia|vaso|box_banheiro|guarda_roupa|altar|trono|criado_mudo|comoda|geladeira|fogao)/i;
const RE_ROOF = /(telhado|cobertura|teto|agua|roof|cupula|capota)/i;
const RE_WALL = /(parede|muro|muralha|fachada|divisoria|wall|lateral|carroceria|flanco|traseira|frente|corpo|bloco|torre)/i;
const RE_BEAM = /(viga|caibro|terca|calha|fascia|beiral|cumeeira|beam|rafter|trave)/i;
const RE_SLAB = /(laje|piso|chao|base|terrac|fundacao|deck|tabuleiro|floor|slab|patio|estrado|assoalho|chassi)/i;
const RE_WALKABLE =
  /(laje|piso|chao|base|terrac|fundacao|deck|tabuleiro|floor|slab|patio|estrado|assoalho|patamar|hall|corredor|varanda|sacada|adarve|mezanino|passarela|galeria|ponte|rampa|piso_|terreo|andar)/i;
const RE_WINDOW_DOOR = /(janela|porta|portao|vitral|sacada|veneziana|window|door|parabrisa|vidro)/i;
const RE_DOOR_OPENING = /(porta|portao|entrada|acesso|arco|vao|door|gate|arch|passagem)/i;
const RE_PILLAR = /(pilar|coluna|poste|torre|pilastra|pillar|column|montante|escora|haste|suporte)/i;
const RE_WHEEL = /(roda|pneu|wheel|tire)/i;
const RE_STEERING = /(volante|steering)/i;
const RE_DRIVER_SEAT = /(assento_motorista|banco_motorista|poltrona_motorista|driver_seat|cabine_assento)/i;
const RE_FRONTED_FURNITURE =
  /(estante|armario|guarda_roupa|comoda|escrivaninha|bancada|fogao|geladeira|pia|lareira|sofa)/i;
const RE_BOOKSHELF_LIKE = /(estante|armario|guarda_roupa|comoda|prateleira|estante_livros)/i;
const RE_VEHICLE_FRONT = /(farol|headlight|parabrisa|windshield|grade_frontal|capo|hood|painel|dash|letreiro|dianteir)/i;
const RE_VEHICLE_REAR = /(lanterna|taillight|traseir|estepe|spare|escapamento|exhaust|porta_mala)/i;
const RE_RUST_INTENT = /(ferrug|oxid|enferruj|rust|corroid|sucata|velh|abandonad|desgast)/i;
const RE_CLEAN_METAL_INTENT =
  /(limp|pintur|verniz|luxo|liso|brilh|polid|cromad|novo|automotiv|esmalte|lataria|carroceria|alumin|inox|aco_escovado|clean|painted|gloss|chrome)/i;

interface VehicleForwardInfo {
  dir: [number, number]; // [fx, fz] unit cardinal direction
  label: '+Z' | '-Z' | '+X' | '-X';
  steeringRotDeg: [number, number, number];
}

/**
 * Determines the cardinal forward direction of a vehicle by inspecting front markers
 * (headlights, windshield, hood, dashboard) vs rear markers (taillights, spare tire, rear bumper).
 * Default convention is +Z (Three.js/Godot standard).
 */
function detectVehicleForward(boxes: WorldBox[]): VehicleForwardInfo {
  const minX = Math.min(...boxes.map((b) => b.minX));
  const maxX = Math.max(...boxes.map((b) => b.maxX));
  const minZ = Math.min(...boxes.map((b) => b.minZ));
  const maxZ = Math.max(...boxes.map((b) => b.maxZ));
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const midX = (minX + maxX) * 0.5;
  const midZ = (minZ + maxZ) * 0.5;

  const frontBoxes = boxes.filter((b) => RE_VEHICLE_FRONT.test(b.id) && !RE_VEHICLE_REAR.test(b.id));
  const rearBoxes = boxes.filter((b) => RE_VEHICLE_REAR.test(b.id) && !RE_VEHICLE_FRONT.test(b.id));

  const alongZ = spanZ >= spanX * 0.92;
  let score = 0;

  if (alongZ) {
    for (const f of frontBoxes) score += f.cz - midZ;
    for (const r of rearBoxes) score -= r.cz - midZ;
    // Also compare steering wheel vs driver seat if present
    const sw = boxes.find((b) => RE_STEERING.test(b.id));
    const ds = boxes.find((b) => RE_DRIVER_SEAT.test(b.id));
    if (sw && ds && Math.abs(sw.cz - ds.cz) > 0.15) {
      score += (sw.cz - ds.cz) * 4;
    }
    if (score < -0.25) {
      return { dir: [0, -1], label: '-Z', steeringRotDeg: [-36, 180, 0] };
    }
    return { dir: [0, 1], label: '+Z', steeringRotDeg: [36, 0, 0] };
  } else {
    for (const f of frontBoxes) score += f.cx - midX;
    for (const r of rearBoxes) score -= r.cx - midX;
    const sw = boxes.find((b) => RE_STEERING.test(b.id));
    const ds = boxes.find((b) => RE_DRIVER_SEAT.test(b.id));
    if (sw && ds && Math.abs(sw.cx - ds.cx) > 0.15) {
      score += (sw.cx - ds.cx) * 4;
    }
    if (score < -0.25) {
      return { dir: [-1, 0], label: '-X', steeringRotDeg: [90, -54, 0] };
    }
    return { dir: [1, 0], label: '+X', steeringRotDeg: [90, 54, 0] };
  }
}

interface StairTopologyInfo {
  ascentDir: [number, number]; // unit XZ direction from bottom step to top arrival
  runHalf: number;
  width: number;
  isTilted: boolean;
}

/**
 * Matches buildStaircaseAssembly in detailBuilder.ts:
 * - Upright box staircase (|rotX| <= 8 or >= 75): bottom entry is local +Z, top arrival is local -Z.
 * - Tilted ramp staircase (8 < |rotX| < 75): whichever local Z end transforms to higher world Y is the top arrival.
 */
function getStairTopologyInfo(st: WorldBox): StairTopologyInfo {
  const rotX = st.peca.rotacao_deg?.[0] ?? 0;
  const isTilted = Math.abs(rotX) > 8 && Math.abs(rotX) < 75;
  const hx = Math.abs(st.peca.dimensoes_m[0] || 1) * 0.5;
  const hz = Math.abs(st.peca.dimensoes_m[2] || 1) * 0.5;

  if (isTilted) {
    const pPos = transformPoint(st.worldMat, 0, 0, hz);
    const pNeg = transformPoint(st.worldMat, 0, 0, -hz);
    const topEnd = pPos[1] >= pNeg[1] ? pPos : pNeg;
    const botEnd = pPos[1] >= pNeg[1] ? pNeg : pPos;
    const dx = topEnd[0] - botEnd[0];
    const dz = topEnd[2] - botEnd[2];
    const len = Math.hypot(dx, dz) || 1;
    return {
      ascentDir: [dx / len, dz / len],
      runHalf: len * 0.5,
      width: Math.max(0.45, Math.min(hx * 2, Math.min(st.sx, st.sz))),
      isTilted: true,
    };
  }

  // Upright staircase: local (0, 0, -1) is ascent direction (from +Z base to -Z top)
  const dir3 = transformDirection(st.worldMat, 0, 0, -1);
  const len = Math.hypot(dir3[0], dir3[2]) || 1;
  const ax = dir3[0] / len;
  const az = dir3[2] / len;
  const runHalf = Math.abs(ax) * st.sx * 0.5 + Math.abs(az) * st.sz * 0.5;
  const width = Math.abs(az) * st.sx + Math.abs(ax) * st.sz;
  return {
    ascentDir: [ax, az],
    runHalf: Math.max(0.3, runHalf),
    width: Math.max(0.45, width),
    isTilted: false,
  };
}

function getWalkableSurfaces(boxes: WorldBox[]): WorldBox[] {
  return boxes.filter(
    (b) =>
      (RE_WALKABLE.test(b.id) || RE_SLAB.test(b.id)) &&
      !RE_ROOF.test(b.id) &&
      !RE_FURNITURE.test(b.id) &&
      !RE_STAIR.test(b.id) &&
      !RE_WINDOW_DOOR.test(b.id) &&
      b.sx >= 0.7 &&
      b.sz >= 0.7 &&
      b.sy <= 2.4,
  );
}

function hasWalkableFloorAt(
  px: number,
  pz: number,
  targetY: number,
  walkables: WorldBox[],
  otherStairs: WorldBox[],
  marginXZ = 0.28,
): boolean {
  // Ground level Y = 0 is always walkable
  if (Math.abs(targetY) <= 0.3) return true;
  for (const w of walkables) {
    if (
      px >= w.minX - marginXZ &&
      px <= w.maxX + marginXZ &&
      pz >= w.minZ - marginXZ &&
      pz <= w.maxZ + marginXZ &&
      Math.abs(w.maxY - targetY) <= 0.42
    ) {
      return true;
    }
  }
  // Multi-flight staircase: landing into another connecting staircase
  for (const os of otherStairs) {
    if (
      px >= os.minX - 0.35 &&
      px <= os.maxX + 0.35 &&
      pz >= os.minZ - 0.35 &&
      pz <= os.maxZ + 0.35 &&
      (Math.abs(os.minY - targetY) <= 0.4 || Math.abs(os.maxY - targetY) <= 0.4)
    ) {
      return true;
    }
  }
  return false;
}

function isRoofBox(b: WorldBox): boolean {
  return (
    RE_ROOF.test(b.id) ||
    b.peca.tipo_primitiva === 'prism' ||
    (b.peca.tipo_primitiva === 'cone' && b.sy > 0.4 && !/(arvore|pinheiro|copa|chama)/i.test(b.id))
  );
}

function getOpaqueRoofSupports(rf: WorldBox, boxes: WorldBox[], marginXZ = 0.5): WorldBox[] {
  return boxes.filter((s) => {
    if (s.id === rf.id || isRoofBox(s) || RE_BEAM.test(s.id) || RE_STAIR.test(s.id) || RE_FURNITURE.test(s.id)) {
      return false;
    }
    if (s.peca.funcao === 'vidro' || /(vidro|glass|parabrisa|janela|porta)/i.test(s.id)) {
      return false;
    }
    if (s.peca.funcao !== 'estrutural' && !RE_WALL.test(s.id) && !RE_PILLAR.test(s.id)) {
      return false;
    }
    if (s.sy < 0.45 || s.maxY > rf.maxY + 0.25) return false;
    const xz = overlapXZ(rf, {
      ...s,
      minX: s.minX - marginXZ,
      maxX: s.maxX + marginXZ,
      minZ: s.minZ - marginXZ,
      maxZ: s.maxZ + marginXZ,
    });
    return xz.area > 0.04;
  });
}

/**
 * Returns the exact world-space XZ front direction of a directional furniture piece,
 * matching detailBuilder.ts (buildBookshelfAssembly rotates local +Z to +X when dx < dz).
 */
function getFurnitureWorldFrontXZ(box: WorldBox): [number, number] {
  const [dx, , dz] = box.peca.dimensoes_m;
  const usesLocalX = RE_BOOKSHELF_LIKE.test(box.id) && Math.abs(dx) < Math.abs(dz);
  const v = usesLocalX
    ? transformDirection(box.worldMat, 1, 0, 0)
    : transformDirection(box.worldMat, 0, 0, 1);
  const len = Math.hypot(v[0], v[2]) || 1;
  return [v[0] / len, v[2] / len];
}

/**
 * Solves exact yaw angle (degrees) in {0, 90, 180, -90} so a piece's front face
 * points in targetXZ ([1,0]=+X, [-1,0]=-X, [0,1]=+Z, [0,-1]=-Z).
 */
function solveYawForTargetFront(peca: PecaModelo, targetXZ: [number, number]): number {
  const [dx, , dz] = peca.dimensoes_m;
  const usesLocalX = RE_BOOKSHELF_LIKE.test(peca.id) && Math.abs(dx) < Math.abs(dz);
  const [tx, tz] = targetXZ;

  if (usesLocalX) {
    // Ry(ry) * (1, 0) = (cos(ry), -sin(ry))
    if (tx > 0.5) return 0;
    if (tx < -0.5) return 180;
    if (tz > 0.5) return -90;
    return 90;
  }
  // Ry(ry) * (0, 1) = (sin(ry), cos(ry))
  if (tz > 0.5) return 0;
  if (tz < -0.5) return 180;
  if (tx > 0.5) return 90;
  return -90;
}

/**
 * Probes whether an opaque wall/structural surface blocks a short corridor
 * directly in front of or behind a furniture piece along [dx, dz].
 */
function findBlockingWallInDir(
  furn: WorldBox,
  dirXZ: [number, number],
  walls: WorldBox[],
): WorldBox | null {
  const [fx, fz] = dirXZ;
  const halfAlong = Math.abs(fx) * furn.sx * 0.5 + Math.abs(fz) * furn.sz * 0.5;
  const halfPerp = Math.abs(fz) * furn.sx * 0.38 + Math.abs(fx) * furn.sz * 0.38;
  const dStart = halfAlong + 0.04;
  const dEnd = halfAlong + 0.52;
  const p1x = furn.cx + fx * dStart;
  const p1z = furn.cz + fz * dStart;
  const p2x = furn.cx + fx * dEnd;
  const p2z = furn.cz + fz * dEnd;
  const px = -fz;
  const pz = fx;

  const xs = [p1x - px * halfPerp, p1x + px * halfPerp, p2x - px * halfPerp, p2x + px * halfPerp];
  const zs = [p1z - pz * halfPerp, p1z + pz * halfPerp, p2z - pz * halfPerp, p2z + pz * halfPerp];
  const probe: WorldBox = {
    id: '__furn_probe__',
    peca: furn.peca,
    worldMat: furn.worldMat,
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: furn.minY + 0.2,
    maxY: furn.maxY - 0.15,
    minZ: Math.min(...zs),
    maxZ: Math.max(...zs),
    cx: 0,
    cy: 0,
    cz: 0,
    sx: 0,
    sy: 0,
    sz: 0,
  };

  for (const wl of walls) {
    if (wl.id === furn.id || isDescendantOrSiblingPair(furn.peca, wl.peca)) continue;
    const ov = overlap3D(probe, wl);
    if (ov.ox > 0.06 && ov.oy > 0.25 && ov.oz > 0.06) {
      return wl;
    }
  }
  return null;
}

/**
 * Deterministic Parametric Connection-Point Solver:
 * Resolves `peca.encaixe` relationships in topological dependency order (host before child)
 * so connected parts lock mathematically onto their host surfaces with 0.000m error
 * and automatically orient outward/into-the-room when requested!
 */
export function solveAssemblyConnections(modelo: ModeloJson): ModeloJson {
  const hasAnyEncaixe = modelo.pecas.some((p) => p.encaixe && p.encaixe.alvo_id);
  if (!hasAnyEncaixe) return modelo;

  const pecas = modelo.pecas.map((p) => ({
    ...p,
    posicao_m: [...p.posicao_m] as [number, number, number],
    rotacao_deg: [...p.rotacao_deg] as [number, number, number],
    dimensoes_m: [...p.dimensoes_m] as [number, number, number],
  }));

  const byId = new Map<string, PecaModelo>();
  for (const p of pecas) byId.set(p.id, p);

  // Topological sort on (parent_id + encaixe.alvo_id) so hosts are always resolved first
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: PecaModelo[] = [];

  const visit = (p: PecaModelo) => {
    if (visited.has(p.id) || visiting.has(p.id)) return;
    visiting.add(p.id);
    if (p.parent_id && p.parent_id !== 'root' && p.parent_id !== p.id) {
      const parent = byId.get(p.parent_id);
      if (parent) visit(parent);
    }
    if (p.encaixe?.alvo_id && p.encaixe.alvo_id !== p.id) {
      const host = byId.get(p.encaixe.alvo_id);
      if (host) visit(host);
    }
    visiting.delete(p.id);
    visited.add(p.id);
    ordered.push(p);
  };
  for (const p of pecas) visit(p);

  // Helper to compute live world box for any single piece using current positions/rotations
  const getLiveWorldBox = (targetId: string): WorldBox | null => {
    const boxes = computeWorldBoxes({ ...modelo, pecas });
    return boxes.find((b) => b.id === targetId) ?? null;
  };

  // Precompute all boxes once, then update incrementally per resolved piece
  let liveBoxes = computeWorldBoxes({ ...modelo, pecas });
  let liveMap = new Map(liveBoxes.map((b) => [b.id, b]));

  const FACE_TARGET_FRONT: Partial<Record<string, [number, number]>> = {
    interno_esq: [1, 0],
    interno_dir: [-1, 0],
    interno_frente: [0, -1],
    interno_tras: [0, 1],
    frente: [0, 1],
    tras: [0, -1],
    esquerda: [-1, 0],
    direita: [1, 0],
  };

  for (const p of ordered) {
    const enc = p.encaixe;
    if (!enc || !enc.alvo_id || enc.alvo_id === p.id) continue;
    const host = liveMap.get(enc.alvo_id);
    if (!host) continue;

    // Only auto-solve root pieces or pieces whose parent has zero rotation (so world offsets map 1:1)
    const parentBox = p.parent_id !== 'root' ? liveMap.get(p.parent_id) : null;
    const parentPeca = p.parent_id !== 'root' ? byId.get(p.parent_id) : null;
    if (
      parentPeca &&
      (Math.abs(parentPeca.rotacao_deg[0]) > 1 ||
        Math.abs(parentPeca.rotacao_deg[1]) > 1 ||
        Math.abs(parentPeca.rotacao_deg[2]) > 1)
    ) {
      continue;
    }

    // 1. Auto-orient front direction first (before computing rotated half-extents!)
    const wantsOrient = enc.orientar_frente === true || enc.face.startsWith('interno_');
    const targetFront = FACE_TARGET_FRONT[enc.face];
    if (wantsOrient && targetFront && !RE_STEERING.test(p.id)) {
      p.rotacao_deg[1] = solveYawForTargetFront(p, targetFront);
    }

    // Recompute current world box of p with updated rotation
    const curBox = getLiveWorldBox(p.id);
    if (!curBox) continue;

    const halfX = curBox.sx * 0.5;
    const halfY = curBox.sy * 0.5;
    const halfZ = curBox.sz * 0.5;
    const ox = enc.offset_m?.[0] ?? 0;
    const oy = enc.offset_m?.[1] ?? 0;
    const oz = enc.offset_m?.[2] ?? 0;
    const modo = enc.modo ?? 'encostar';
    const hasExplicitOffset = Boolean(
      enc.offset_m &&
        (Math.abs(enc.offset_m[0]) > 0.001 ||
          Math.abs(enc.offset_m[1]) > 0.001 ||
          Math.abs(enc.offset_m[2]) > 0.001),
    );

    let wx = curBox.cx;
    let wy = curBox.cy;
    let wz = curBox.cz;

    if (modo === 'centralizar') {
      wx = host.cx + ox;
      wz = host.cz + oz;
    } else if (hasExplicitOffset && Math.hypot(curBox.cx, curBox.cz) < 0.01) {
      wx = host.cx + ox;
      wz = host.cz + oz;
    }

    switch (enc.face) {
      case 'topo':
        wy = host.maxY + halfY + oy;
        break;
      case 'base':
        wy = host.minY - halfY + oy;
        break;
      case 'frente':
        wz = modo === 'embutir' ? host.maxZ + oz : host.maxZ + halfZ + oz;
        break;
      case 'tras':
        wz = modo === 'embutir' ? host.minZ + oz : host.minZ - halfZ + oz;
        break;
      case 'direita':
        wx = modo === 'embutir' ? host.maxX + ox : host.maxX + halfX + ox;
        break;
      case 'esquerda':
        wx = modo === 'embutir' ? host.minX + ox : host.minX - halfX + ox;
        break;
      case 'interno_esq':
        wx = host.maxX + halfX + 0.01 + ox;
        break;
      case 'interno_dir':
        wx = host.minX - halfX - 0.01 + ox;
        break;
      case 'interno_frente':
        wz = host.minZ - halfZ - 0.01 + oz;
        break;
      case 'interno_tras':
        wz = host.maxZ + halfZ + 0.01 + oz;
        break;
      case 'centro':
        if (host.sx < host.sz) {
          wx = host.cx + ox;
        } else {
          wz = host.cz + oz;
        }
        break;
    }

    // Convert solved world center back to local coordinates if parent_id !== 'root'
    const baseX = parentBox ? parentBox.cx : 0;
    const baseY = parentBox ? parentBox.cy : 0;
    const baseZ = parentBox ? parentBox.cz : 0;
    p.posicao_m = [
      Number((wx - baseX).toFixed(3)),
      Number((wy - baseY).toFixed(3)),
      Number((wz - baseZ).toFixed(3)),
    ];

    // Refresh live boxes so downstream dependents see this piece's solved position!
    liveBoxes = computeWorldBoxes({ ...modelo, pecas });
    liveMap = new Map(liveBoxes.map((b) => [b.id, b]));
  }

  return { ...modelo, pecas };
}

/**
 * Deterministic mathematical & spatial auditor that inspects ANY 3D model
 * (architecture, vehicles, bridges, props, furniture, interiors) and reports
 * exact coordinate-level collisions, floating/disconnected elements, missing pillars,
 * buried/occluded decals, sunk roofs, missing slabs, misaligned arches, and symmetry errors.
 */
export function auditModeloMath(modelo: ModeloJson): AuditIssue[] {
  const boxes = computeWorldBoxes(modelo);
  if (boxes.length === 0) return [];

  const boxById = new Map<string, WorldBox>();
  for (const b of boxes) boxById.set(b.id, b);

  const issues: AuditIssue[] = [];
  const pushIssue = (issue: AuditIssue) => {
    if (issues.length < 32) issues.push(issue);
  };

  const stairs = boxes.filter(
    (b) => RE_STAIR.test(b.id) && !/(patamar|landing|corrimao|guarda_corpo|balaustr)/i.test(b.id),
  );
  const furniture = boxes.filter((b) => RE_FURNITURE.test(b.id) && !RE_STAIR.test(b.id));
  const roofs = boxes.filter((b) => isRoofBox(b));
  const walls = boxes.filter(
    (b) => RE_WALL.test(b.id) && !RE_WINDOW_DOOR.test(b.id) && !isRoofBox(b) && b.peca.funcao !== 'vidro',
  );
  const beams = boxes.filter((b) => RE_BEAM.test(b.id));
  const slabs = boxes.filter((b) => RE_SLAB.test(b.id) && b.sy <= 0.85 && b.sx >= 1.2 && b.sz >= 1.2);
  const walkables = getWalkableSurfaces(boxes);
  const windowDoors = boxes.filter((b) => RE_WINDOW_DOOR.test(b.id));
  const doorOpenings = boxes.filter((b) => RE_DOOR_OPENING.test(b.id) || b.peca.tipo_primitiva === 'arch');
  const pillars = boxes.filter((b) => RE_PILLAR.test(b.id));
  const arches = boxes.filter((b) => b.peca.tipo_primitiva === 'arch');

  // -------------------------------------------------------------------------
  // 1. GLOBAL GROUNDING CHECK (Base must rest on Y = 0.0m)
  // -------------------------------------------------------------------------
  const globalMinY = Math.min(...boxes.map((b) => b.minY));
  const globalMaxY = Math.max(...boxes.map((b) => b.maxY));
  const globalMinX = Math.min(...boxes.map((b) => b.minX));
  const globalMaxX = Math.max(...boxes.map((b) => b.maxX));
  const globalMinZ = Math.min(...boxes.map((b) => b.minZ));
  const globalMaxZ = Math.max(...boxes.map((b) => b.maxZ));

  if (globalMinY > 0.14) {
    pushIssue({
      code: 'GLOBAL_FLOATING',
      severity: 'critical',
      pieceIds: [boxes[0].id],
      message: `O modelo inteiro está flutuando ${fmt(globalMinY)}m acima do solo (menor Y = ${fmt(globalMinY)}m; esperado Y = 0.00m).`,
      suggestion: `Desloque todas as peças raiz em -${fmt(globalMinY)}m no eixo Y para apoiar exatamente em Y = 0.00m.`,
    });
  } else if (modelo.categoria !== 'ponte_modular' && globalMinY < -0.3) {
    const sunk = boxes.filter((b) => b.minY < -0.3).slice(0, 4);
    pushIssue({
      code: 'GLOBAL_SUNK',
      severity: 'warning',
      pieceIds: sunk.map((b) => b.id),
      message: `Peças afundadas abaixo do solo Y=0: ${sunk.map((b) => `${b.id}(minY=${fmt(b.minY)}m)`).join(', ')}.`,
      suggestion: `Ajuste posicao_m.y dessas peças para que minY >= 0.00m (posicao_m.y >= dimensoes_m[1]/2).`,
    });
  }

  // -------------------------------------------------------------------------
  // 2. UNIVERSAL 3D CONNECTIVITY & FLOATING / DISCONNECTED PARTS AUDIT
  //    Catches floating mirrors, detached lights, floating roofs, orphan panels!
  // -------------------------------------------------------------------------
  if (boxes.length >= 2) {
    // 2a. Single-piece air-gap isolation check
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      if (a.minY <= 0.14) continue; // resting on ground
      let minGap = Infinity;
      let nearest: WorldBox | null = null;
      for (let j = 0; j < boxes.length; j++) {
        if (i === j) continue;
        const g = aabbGap3D(a, boxes[j]);
        if (g < minGap) {
          minGap = g;
          nearest = boxes[j];
        }
      }
      if (minGap > 0.08 && nearest) {
        pushIssue({
          code: 'FLOATING_DISCONNECTED_PART',
          severity: 'critical',
          pieceIds: [a.id, nearest.id],
          message: `PEÇA FLUTUANDO DESCONECTADA: "${a.id}" (${fmtBox(a)}) está solta no ar com vão vazio de ${fmt(minGap)}m até a peça mais próxima "${nearest.id}" (${fmtBox(nearest)}).`,
          suggestion: `Conecte "${a.id}" diretamente encostada em "${nearest.id}" OU adicione uma haste/suporte/pilar estrutural (ex.: "haste_${a.id}" ou "suporte_${a.id}") preenchendo exatamente o vão de ${fmt(minGap)}m entre "${a.id}" e "${nearest.id}".`,
        });
      }
    }

    // 2b. Connected-component BFS from grounded pieces (catches detached floating clusters!)
    const groundedIndices: number[] = [];
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].minY <= Math.max(0.18, globalMinY + 0.18)) {
        groundedIndices.push(i);
      }
    }
    if (groundedIndices.length > 0 && boxes.length <= 160) {
      const visited = new Uint8Array(boxes.length);
      const queue: number[] = [];
      for (const idx of groundedIndices) {
        visited[idx] = 1;
        queue.push(idx);
      }
      let head = 0;
      while (head < queue.length) {
        const cur = queue[head++];
        const curBox = boxes[cur];
        for (let j = 0; j < boxes.length; j++) {
          if (visited[j]) continue;
          if (aabbGap3D(curBox, boxes[j]) <= 0.14) {
            visited[j] = 1;
            queue.push(j);
          }
        }
      }
      const detached: WorldBox[] = [];
      for (let i = 0; i < boxes.length; i++) {
        if (!visited[i]) detached.push(boxes[i]);
      }
      if (detached.length >= 2) {
        const sample = detached.slice(0, 5);
        pushIssue({
          code: 'DETACHED_SUBASSEMBLY',
          severity: 'critical',
          pieceIds: sample.map((b) => b.id),
          message: `SUBCONJUNTO FLUTUANDO (${detached.length} peças desconectadas da base apoiada no solo): ${sample.map((b) => b.id).join(', ')}.`,
          suggestion: `Conecte esse subconjunto à estrutura principal com pilares, paredes ou suportes contínuos sem vãos vazios > 0.08m.`,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 3. VEHICLE WHEEL GROUNDING, SYMMETRY & PROPORTION
  // -------------------------------------------------------------------------
  if (modelo.categoria === 'veiculo') {
    const wheels = boxes.filter(
      (b) =>
        (b.peca.articulacao?.tipo === 'roda' || RE_WHEEL.test(b.id)) &&
        !/(estepe|spare|eixo|paralama|caixa_roda|calota|volante)/i.test(b.id),
    );
    const vehicleHeight = Math.max(1.2, globalMaxY - Math.min(0, globalMinY));

    for (const w of wheels) {
      if (Math.abs(w.minY) > 0.1) {
        pushIssue({
          code: 'WHEEL_GROUNDING',
          severity: 'critical',
          pieceIds: [w.id],
          message: `Roda "${w.id}" não toca o solo Y=0 (minY=${fmt(w.minY)}m).`,
          suggestion: `Ajuste posicao_m.y de "${w.id}" para raio=${fmt(w.sy * 0.5)}m para apoiar exatamente em Y=0.00m.`,
        });
      }
      if (w.sy < vehicleHeight * 0.16 && w.sy < 0.55) {
        pushIssue({
          code: 'WHEEL_UNDERSIZED',
          severity: 'warning',
          pieceIds: [w.id],
          message: `Roda "${w.id}" está desproporcionalmente pequena (diâmetro ${fmt(w.sy)}m para veículo de ${fmt(vehicleHeight)}m de altura).`,
          suggestion: `Aumente o diâmetro da roda "${w.id}" para proporção real (ex.: 0.85m–1.05m para ônibus/caminhão, 0.65m–0.78m para carro/Jeep) e mantenha minY=0.00m.`,
        });
      }
      // Left/right symmetry check
      if (Math.abs(w.cx) > 0.25) {
        const hasMirrorPair = wheels.some(
          (o) =>
            o.id !== w.id &&
            Math.abs(o.cx + w.cx) < 0.32 &&
            Math.abs(o.cz - w.cz) < 0.35 &&
            Math.abs(o.cy - w.cy) < 0.2,
        );
        if (!hasMirrorPair) {
          pushIssue({
            code: 'WHEEL_ASYMMETRY',
            severity: 'critical',
            pieceIds: [w.id],
            message: `Roda "${w.id}" em X=${fmt(w.cx)}m, Z=${fmt(w.cz)}m não possui par simétrico no lado oposto (esperado X≈${fmt(-w.cx)}m, Z≈${fmt(w.cz)}m).`,
            suggestion: `Alinhe os pares de rodas esquerda/direita exatamente simétricos em ±X e mesma cota Z e Y.`,
          });
        }
      }
    }

    // 3b. VEHICLE COCKPIT ORIENTATION (Steering wheel column & driver seat direction!)
    const fwd = detectVehicleForward(boxes);
    const steeringWheels = boxes.filter((b) => RE_STEERING.test(b.id));
    const driverSeat = boxes.find((b) => RE_DRIVER_SEAT.test(b.id));

    for (const sw of steeringWheels) {
      // Local +Z is the steering column axis pointing FORWARD & DOWN into the dashboard
      const col = transformDirection(sw.worldMat, 0, 0, 1);
      const fwdDot = col[0] * fwd.dir[0] + col[2] * fwd.dir[1];
      if (fwdDot < 0.2 || col[1] > 0.05) {
        pushIssue({
          code: 'STEERING_WHEEL_BACKWARDS',
          severity: 'critical',
          pieceIds: [sw.id],
          message: `VOLANTE AO CONTRÁRIO / INVERTIDO: "${sw.id}" (rotacao_deg=[${sw.peca.rotacao_deg.join(', ')}]) tem a coluna apontando na direção errada (frente do veículo=${fwd.label}, projeção frontal=${fmt(fwdDot)}, inclinação Y=${fmt(col[1])}).`,
          suggestion: `Ajuste rotacao_deg de "${sw.id}" para [${fwd.steeringRotDeg.join(', ')}] para que o aro e a buzina fiquem voltados para o motorista e a coluna desça para frente (${fwd.label}) entrando no painel.`,
        });
      }
      if (driverSeat) {
        const aheadDist =
          (sw.cx - driverSeat.cx) * fwd.dir[0] + (sw.cz - driverSeat.cz) * fwd.dir[1];
        if (aheadDist < 0.15) {
          const targetX = driverSeat.cx + fwd.dir[0] * 0.58;
          const targetZ = driverSeat.cz + fwd.dir[1] * 0.58;
          pushIssue({
            code: 'STEERING_WHEEL_MISPLACED',
            severity: 'critical',
            pieceIds: [sw.id, driverSeat.id],
            message: `VOLANTE MAL POSICIONADO: "${sw.id}" está atrás ou sobreposto ao banco do motorista "${driverSeat.id}" (distância à frente = ${fmt(aheadDist)}m).`,
            suggestion: `Posicione "${sw.id}" 0.55m–0.65m à frente do banco "${driverSeat.id}" na direção ${fwd.label} (em X≈${fmt(targetX)}, Z≈${fmt(targetZ)}).`,
          });
        }
      }
    }

    if (driverSeat) {
      const seatFwd = transformDirection(driverSeat.worldMat, 0, 0, 1);
      const seatDot = seatFwd[0] * fwd.dir[0] + seatFwd[2] * fwd.dir[1];
      if (seatDot < -0.45) {
        pushIssue({
          code: 'SEAT_FACING_WRONG_WAY',
          severity: 'critical',
          pieceIds: [driverSeat.id],
          message: `BANCO DO MOTORISTA AO CONTRÁRIO: "${driverSeat.id}" está virado para trás (de costas para a frente ${fwd.label} do veículo).`,
          suggestion: `Gire rotacao_deg[1] de "${driverSeat.id}" em +180° para que o encosto fique atrás e o motorista olhe para ${fwd.label}.`,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 4. STRUCTURAL CORNER PILLAR SUPPORT FOR ROOFS / VEHICLE TOPS
  //    Catches cantilevered roofs floating above hollow glass bands with no A/B/C/D pillars!
  // -------------------------------------------------------------------------
  if (modelo.categoria === 'veiculo' || modelo.categoria === 'arquitetura') {
    const opaqueStructural = boxes.filter(
      (b) =>
        b.peca.funcao === 'estrutural' &&
        !RE_ROOF.test(b.id) &&
        !/(vidro|parabrisa|glass)/i.test(b.id) &&
        b.sy >= 0.45,
    );
    const largeRoofs = roofs.filter((r) => r.minY >= 1.5 && r.sx >= 1.8 && r.sz >= 2.2);
    for (const rf of largeRoofs) {
      const insetX = Math.min(0.45, rf.sx * 0.16);
      const insetZ = Math.min(0.45, rf.sz * 0.16);
      const corners: Array<{ label: string; x: number; z: number }> = [
        { label: 'frente-esq', x: rf.minX + insetX, z: rf.maxZ - insetZ },
        { label: 'frente-dir', x: rf.maxX - insetX, z: rf.maxZ - insetZ },
        { label: 'traseira-esq', x: rf.minX + insetX, z: rf.minZ + insetZ },
        { label: 'traseira-dir', x: rf.maxX - insetX, z: rf.minZ + insetZ },
      ];
      const unsupported: typeof corners = [];
      for (const c of corners) {
        const hasSupport = opaqueStructural.some(
          (s) =>
            s.maxY >= rf.minY - 0.25 &&
            s.minY <= rf.minY - 0.55 &&
            c.x >= s.minX - 0.45 &&
            c.x <= s.maxX + 0.45 &&
            c.z >= s.minZ - 0.55 &&
            c.z <= s.maxZ + 0.55,
        );
        if (!hasSupport) unsupported.push(c);
      }
      if (unsupported.length >= 2) {
        pushIssue({
          code: 'ROOF_MISSING_CORNER_PILLARS',
          severity: 'critical',
          pieceIds: [rf.id],
          message: `TETO SEM COLUNAS DE SUSTENTAÇÃO: "${rf.id}" (minY=${fmt(rf.minY)}m) não possui colunas/pilares opacos estruturais nos cantos: ${unsupported.map((u) => `${u.label}(X=${fmt(u.x)}, Z=${fmt(u.z)})`).join(', ')}.`,
          suggestion: `Adicione colunas/pilares estruturais verticais (ex.: "coluna_a_esq", "coluna_a_dir", "coluna_traseira_esq", "coluna_traseira_dir" ou montantes entre janelas) conectando a carroceria/paredes inferiores até minY=${fmt(rf.minY)}m do teto "${rf.id}".`,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 5. DECAL Z-FIGHTING, BURIED INSIDE HOST, OUT-OF-BOUNDS, OR OCCLUDED
  // -------------------------------------------------------------------------
  for (const decal of modelo.decals) {
    const host = boxById.get(decal.alvo_peca_id);
    if (!host) {
      pushIssue({
        code: 'DECAL_INVALID_TARGET',
        severity: 'warning',
        pieceIds: [decal.id],
        message: `Decal "${decal.id}" aponta para peça inexistente "${decal.alvo_peca_id}".`,
        suggestion: `Aponte alvo_peca_id de "${decal.id}" para uma peça estrutural externa válida.`,
      });
      continue;
    }

    const [nx, ny, nz] = getLocalDecalNormal(decal.rotacao_deg);
    const hx = Math.abs(host.peca.dimensoes_m[0]) * 0.5;
    const hy = Math.abs(host.peca.dimensoes_m[1]) * 0.5;
    const hz = Math.abs(host.peca.dimensoes_m[2]) * 0.5;
    const [lx, ly, lz] = decal.posicao_local;
    const dw = Math.abs(decal.escala[0] || 0.5);
    const dh = Math.abs(decal.escala[1] || 0.3);

    // Check normal axis clearance (buried / Z-fighting!)
    let buried = false;
    let suggestedAxis = '';
    if (Math.abs(nz) >= Math.abs(nx) && Math.abs(nz) >= Math.abs(ny)) {
      const expected = (nz >= 0 ? 1 : -1) * (hz + 0.022);
      if ((nz >= 0 && lz < hz + 0.008) || (nz < 0 && lz > -(hz + 0.008))) {
        buried = true;
        suggestedAxis = `posicao_local[2] = ${fmt(expected)}`;
      }
      if (dw > hx * 2 + 0.25 || dh > hy * 2 + 0.25) {
        pushIssue({
          code: 'DECAL_OUT_OF_BOUNDS',
          severity: 'warning',
          pieceIds: [decal.id, host.id],
          message: `Decal "${decal.id}" (${fmt(dw)}×${fmt(dh)}m) excede o tamanho da face de "${host.id}" (${fmt(hx * 2)}×${fmt(hy * 2)}m).`,
          suggestion: `Reduza escala de "${decal.id}" para caber confortavelmente dentro da face de "${host.id}".`,
        });
      }
    } else if (Math.abs(nx) >= Math.abs(ny)) {
      const expected = (nx >= 0 ? 1 : -1) * (hx + 0.022);
      if ((nx >= 0 && lx < hx + 0.008) || (nx < 0 && lx > -(hx + 0.008))) {
        buried = true;
        suggestedAxis = `posicao_local[0] = ${fmt(expected)}`;
      }
      if (dw > hz * 2 + 0.25 || dh > hy * 2 + 0.25) {
        pushIssue({
          code: 'DECAL_OUT_OF_BOUNDS',
          severity: 'warning',
          pieceIds: [decal.id, host.id],
          message: `Decal "${decal.id}" (${fmt(dw)}×${fmt(dh)}m) excede o tamanho da face lateral de "${host.id}" (${fmt(hz * 2)}×${fmt(hy * 2)}m).`,
          suggestion: `Reduza escala de "${decal.id}" para caber na face lateral de "${host.id}".`,
        });
      }
    } else {
      const expected = (ny >= 0 ? 1 : -1) * (hy + 0.022);
      if ((ny >= 0 && ly < hy + 0.008) || (ny < 0 && ly > -(hy + 0.008))) {
        buried = true;
        suggestedAxis = `posicao_local[1] = ${fmt(expected)}`;
      }
    }

    if (buried) {
      pushIssue({
        code: 'DECAL_BURIED_OR_ZFIGHTING',
        severity: 'critical',
        pieceIds: [decal.id, host.id],
        message: `DECAL CORTADO / Z-FIGHTING: "${decal.id}" ("${decal.texto_ou_descricao}") está enterrado ou rente à face de "${host.id}" (posicao_local=[${fmt(lx)}, ${fmt(ly)}, ${fmt(lz)}]).`,
        suggestion: `Desloque "${decal.id}" para fora da face externa usando ${suggestedAxis} (folga +0.022m).`,
      });
    }

    // Approximate decal world center and check if ANOTHER solid piece covers/clips through it
    const dwx = host.cx + lx;
    const dwy = host.cy + ly;
    const dwz = host.cz + lz;
    for (const other of boxes) {
      if (other.id === host.id || other.peca.funcao === 'vidro') continue;
      if (
        dwx > other.minX + 0.03 &&
        dwx < other.maxX - 0.03 &&
        dwy > other.minY + 0.03 &&
        dwy < other.maxY - 0.03 &&
        dwz > other.minZ + 0.03 &&
        dwz < other.maxZ - 0.03
      ) {
        pushIssue({
          code: 'DECAL_OCCLUDED_BY_PART',
          severity: 'critical',
          pieceIds: [decal.id, other.id],
          message: `DECAL OBSTRUÍDO: "${decal.id}" ("${decal.texto_ou_descricao}") está atravessado/tampado pela peça sólida "${other.id}" (${fmtBox(other)}).`,
          suggestion: `Mova o decal "${decal.id}" para uma área livre da face externa ou remova/ajuste a peça saliente "${other.id}".`,
        });
        break;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 6. FURNITURE vs STAIRCASE COLLISION (e.g., bed inside stair opening!)
  // -------------------------------------------------------------------------
  for (const furn of furniture) {
    for (const st of stairs) {
      if (isDescendantOrSiblingPair(furn.peca, st.peca)) continue;
      const stClear: WorldBox = {
        ...st,
        minX: st.minX - 0.15,
        maxX: st.maxX + 0.15,
        maxY: st.maxY + 0.35,
        minZ: st.minZ - 0.15,
        maxZ: st.maxZ + 0.15,
      };
      const ov = overlap3D(furn, stClear);
      if (ov.ox > 0.12 && ov.oy > 0.12 && ov.oz > 0.12) {
        pushIssue({
          code: 'FURNITURE_STAIR_COLLISION',
          severity: 'critical',
          pieceIds: [furn.id, st.id],
          message: `COLISÃO CRÍTICA: Mobília "${furn.id}" (${fmtBox(furn)}) invade o vão da escada "${st.id}" (${fmtBox(st)}) com interseção de ${fmt(ov.ox)}×${fmt(ov.oy)}×${fmt(ov.oz)}m.`,
          suggestion: `Mova "${furn.id}" para dentro do quarto correspondente, afastado pelo menos 0.80m do vão da escada "${st.id}" (fora de X[${fmt(st.minX - 0.5)}..${fmt(st.maxX + 0.5)}] Z[${fmt(st.minZ - 0.5)}..${fmt(st.maxZ + 0.5)}]).`,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 6b. STAIRCASE TOPOLOGY ENGINE
  //     Verifies: arrival floor (no open hole!), departure floor, no wall blocking
  //     arrival or entry, non-reversed ascent direction, and open stairwell headroom!
  // -------------------------------------------------------------------------
  for (const st of stairs) {
    if (
      st.sy < 0.45 ||
      Math.max(st.sx, st.sz) < 0.6 ||
      st.peca.tipo_primitiva === 'cylinder' ||
      /(helicoidal|caracol|espiral|spiral)/i.test(st.id)
    ) {
      continue;
    }
    const info = getStairTopologyInfo(st);
    const [ax, az] = info.ascentDir;
    const otherStairs = stairs.filter((o) => o.id !== st.id);

    // Arrival point (ahead of top step) & departure point (ahead of bottom step)
    const topX = st.cx + ax * (info.runHalf + 0.45);
    const topZ = st.cz + az * (info.runHalf + 0.45);
    const topFarX = st.cx + ax * (info.runHalf + 0.95);
    const topFarZ = st.cz + az * (info.runHalf + 0.95);
    const botX = st.cx - ax * (info.runHalf + 0.45);
    const botZ = st.cz - az * (info.runHalf + 0.45);
    const botFarX = st.cx - ax * (info.runHalf + 0.95);
    const botFarZ = st.cz - az * (info.runHalf + 0.95);

    const hasTopFloor =
      hasWalkableFloorAt(topX, topZ, st.maxY, walkables, otherStairs) ||
      hasWalkableFloorAt(topFarX, topFarZ, st.maxY, walkables, otherStairs);
    const hasTopFloorBehind =
      hasWalkableFloorAt(botX, botZ, st.maxY, walkables, otherStairs) ||
      hasWalkableFloorAt(botFarX, botFarZ, st.maxY, walkables, otherStairs);
    const hasBotFloor =
      hasWalkableFloorAt(botX, botZ, st.minY, walkables, otherStairs) ||
      hasWalkableFloorAt(botFarX, botFarZ, st.minY, walkables, otherStairs);

    if (!hasTopFloor && hasTopFloorBehind) {
      pushIssue({
        code: 'STAIR_REVERSED_DIRECTION',
        severity: 'critical',
        pieceIds: [st.id],
        message: `ESCADA INVERTIDA 180°: "${st.id}" sobe na direção (${fmt(ax)}, ${fmt(az)}) para o vazio, enquanto o piso superior (Y≈${fmt(st.maxY)}m) está no lado oposto!`,
        suggestion: `Gire rotacao_deg[1] de "${st.id}" em +180° para que o topo da escada chegue exatamente sobre o piso superior em Y=${fmt(st.maxY)}m.`,
      });
    } else if (!hasTopFloor) {
      pushIssue({
        code: 'STAIR_TOP_NO_FLOOR_HOLE',
        severity: 'critical',
        pieceIds: [st.id],
        message: `ESCADA TERMINA NO BURACO (SEM CHÃO NA CHEGADA): "${st.id}" chega em (${fmt(topX)}, Y=${fmt(st.maxY)}m, ${fmt(topZ)}), mas NÃO existe laje/piso/patamar nessa cota na frente da saída da escada.`,
        suggestion: `Estenda a laje superior ou crie um patamar/piso navegável com topo em maxY=${fmt(st.maxY)}m cobrindo pelo menos 1.10m à frente de (${fmt(topX)}, ${fmt(topZ)}), mantendo o vão livre exatamente sobre os degraus.`,
      });
    }

    if (!hasBotFloor && st.minY > 0.3) {
      pushIssue({
        code: 'STAIR_BOTTOM_NO_FLOOR',
        severity: 'critical',
        pieceIds: [st.id],
        message: `PÉ DA ESCADA SEM PISO: "${st.id}" inicia em Y=${fmt(st.minY)}m em (${fmt(botX)}, ${fmt(botZ)}), mas não há piso/patamar abaixo da entrada.`,
        suggestion: `Apoie a base de "${st.id}" em um piso/patamar válido na cota Y=${fmt(st.minY)}m ou desça a escada até o piso inferior.`,
      });
    }

    // Build clearance probe box helper along ±ascentDir
    const buildClearanceProbe = (
      sign: 1 | -1,
      floorY: number,
    ): WorldBox => {
      const distStart = info.runHalf + 0.08;
      const distEnd = info.runHalf + 0.78;
      const p1x = st.cx + sign * ax * distStart;
      const p1z = st.cz + sign * az * distStart;
      const p2x = st.cx + sign * ax * distEnd;
      const p2z = st.cz + sign * az * distEnd;
      const px = -az; // perpendicular XZ unit vector
      const pz = ax;
      const halfW = Math.max(0.28, info.width * 0.34);
      const xs = [p1x - px * halfW, p1x + px * halfW, p2x - px * halfW, p2x + px * halfW];
      const zs = [p1z - pz * halfW, p1z + pz * halfW, p2z - pz * halfW, p2z + pz * halfW];
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minZ = Math.min(...zs);
      const maxZ = Math.max(...zs);
      const minY = floorY + 0.22;
      const maxY = floorY + 1.8;
      return {
        id: '__stair_probe__',
        peca: st.peca,
        worldMat: st.worldMat,
        minX,
        maxX,
        minY,
        maxY,
        minZ,
        maxZ,
        cx: (minX + maxX) * 0.5,
        cy: (minY + maxY) * 0.5,
        cz: (minZ + maxZ) * 0.5,
        sx: maxX - minX,
        sy: maxY - minY,
        sz: maxZ - minZ,
      };
    };

    const topProbe = buildClearanceProbe(1, st.maxY);
    const hasTopDoorOpening = doorOpenings.some((d) => {
      const ov = overlap3D(topProbe, {
        ...d,
        minX: d.minX - 0.25,
        maxX: d.maxX + 0.25,
        minZ: d.minZ - 0.25,
        maxZ: d.maxZ + 0.25,
      });
      return ov.ox > 0.15 && ov.oy > 0.4 && ov.oz > 0.15;
    });

    if (!hasTopDoorOpening) {
      for (const obs of boxes) {
        if (
          obs.id === st.id ||
          RE_STAIR.test(obs.id) ||
          RE_WINDOW_DOOR.test(obs.id) ||
          obs.peca.funcao === 'vidro' ||
          obs.peca.tipo_primitiva === 'arch' ||
          (RE_WALKABLE.test(obs.id) && obs.maxY <= st.maxY + 0.22)
        ) {
          continue;
        }
        const ov = overlap3D(topProbe, obs);
        if (ov.ox > 0.12 && ov.oy > 0.35 && ov.oz > 0.12) {
          pushIssue({
            code: 'STAIR_ENDS_IN_WALL',
            severity: 'critical',
            pieceIds: [st.id, obs.id],
            message: `ESCADA TERMINANDO NA PAREDE / OBSTRUÇÃO: o topo de "${st.id}" (Y=${fmt(st.maxY)}m, direção [${fmt(ax)}, ${fmt(az)}]) dá de cara com "${obs.id}" (${fmtBox(obs)}) sem espaço livre de saída!`,
            suggestion: `Recue ou gire "${st.id}" deixando pelo menos 1.00m de patamar livre à frente do topo, OU abra uma passagem/porta em "${obs.id}" na saída da escada.`,
          });
          break;
        }
      }
    }

    const botProbe = buildClearanceProbe(-1, st.minY);
    const hasBotDoorOpening = doorOpenings.some((d) => {
      const ov = overlap3D(botProbe, {
        ...d,
        minX: d.minX - 0.25,
        maxX: d.maxX + 0.25,
        minZ: d.minZ - 0.25,
        maxZ: d.maxZ + 0.25,
      });
      return ov.ox > 0.15 && ov.oy > 0.4 && ov.oz > 0.15;
    });

    if (!hasBotDoorOpening) {
      for (const obs of boxes) {
        if (
          obs.id === st.id ||
          RE_STAIR.test(obs.id) ||
          RE_WINDOW_DOOR.test(obs.id) ||
          obs.peca.funcao === 'vidro' ||
          obs.peca.tipo_primitiva === 'arch' ||
          (RE_WALKABLE.test(obs.id) && obs.maxY <= st.minY + 0.22)
        ) {
          continue;
        }
        const ov = overlap3D(botProbe, obs);
        if (ov.ox > 0.12 && ov.oy > 0.35 && ov.oz > 0.12) {
          pushIssue({
            code: 'STAIR_START_BLOCKED_BY_WALL',
            severity: 'critical',
            pieceIds: [st.id, obs.id],
            message: `ENTRADA DA ESCADA BLOQUEADA: o pé inferior de "${st.id}" (Y=${fmt(st.minY)}m) está bloqueado por "${obs.id}" (${fmtBox(obs)}).`,
            suggestion: `Afaste "${st.id}" de "${obs.id}" deixando pelo menos 0.90m livres na entrada da escada (ou gire a escada).`,
          });
          break;
        }
      }
    }

    // Stairwell headroom cutout check: upper floor slab must NOT cover the stairwell shaft!
    const stairArea = Math.max(0.2, st.sx * st.sz);
    for (const sl of slabs) {
      if (sl.sy > 0.65) continue;
      if (sl.minY > st.minY + 0.55 && sl.minY < st.maxY + 1.55) {
        const xz = overlapXZ(st, sl);
        if (xz.area > stairArea * 0.38) {
          pushIssue({
            code: 'STAIR_HEADROOM_BLOCKED',
            severity: 'critical',
            pieceIds: [st.id, sl.id],
            message: `LAJE FECHANDO O VÃO DA ESCADA: "${sl.id}" (Y[${fmt(sl.minY)}..${fmt(sl.maxY)}]) cobre ${Math.round((xz.area / stairArea) * 100)}% do poço da escada "${st.id}" (${fmtBox(st)}), bloqueando a subida!`,
            suggestion: `Divida "${sl.id}" em 2 ou 3 trechos de laje ao redor de X[${fmt(st.minX)}..${fmt(st.maxX)}] Z[${fmt(st.minZ)}..${fmt(st.maxZ)}] deixando o vão da escada completamente aberto.`,
          });
          break;
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 7. FURNITURE vs ROOF / BEAM / WALL PENETRATION + INTERIOR PIERCING EXTERIOR
  // -------------------------------------------------------------------------
  for (const furn of furniture) {
    for (const rf of [...roofs, ...beams]) {
      if (isDescendantOrSiblingPair(furn.peca, rf.peca)) continue;
      const ov = overlap3D(furn, rf);
      if (ov.ox > 0.12 && ov.oy > 0.1 && ov.oz > 0.12) {
        pushIssue({
          code: 'FURNITURE_ROOF_OR_BEAM_COLLISION',
          severity: 'critical',
          pieceIds: [furn.id, rf.id],
          message: `COLISÃO CRÍTICA: "${rf.id}" (${fmtBox(rf)}) atravessa a mobília "${furn.id}" (${fmtBox(furn)}).`,
          suggestion: `Eleve "${rf.id}" para ficar acima do pé-direito do cômodo (minY >= ${fmt(furn.maxY + 0.8)}m) ou recorte a extensão de "${rf.id}" para não invadir o cômodo onde está "${furn.id}".`,
        });
      }
    }

    for (const wl of walls) {
      if (isDescendantOrSiblingPair(furn.peca, wl.peca)) continue;
      const ov = overlap3D(furn, wl);
      if (ov.ox > 0.16 && ov.oy > 0.16 && ov.oz > 0.16) {
        pushIssue({
          code: 'FURNITURE_WALL_PENETRATION',
          severity: 'warning',
          pieceIds: [furn.id, wl.id],
          message: `Mobília "${furn.id}" (${fmtBox(furn)}) penetra a parede/painel "${wl.id}" (${fmtBox(wl)}) em ${fmt(Math.min(ov.ox, ov.oz))}m.`,
          suggestion: `Afaste "${furn.id}" para dentro do compartimento sem cruzar a espessura de "${wl.id}".`,
        });
      }
    }
  }

  // Interior elements must not stick outside overall vehicle/building outer shell bounds
  const interiorPieces = boxes.filter(
    (b) => b.peca.funcao === 'interior' && !RE_SLAB.test(b.id) && !RE_STAIR.test(b.id),
  );
  for (const ip of interiorPieces) {
    for (const wl of walls) {
      if (isDescendantOrSiblingPair(ip.peca, wl.peca)) continue;
      const ov = overlap3D(ip, wl);
      if (ov.ox <= 0.08 || ov.oy <= 0.15 || ov.oz <= 0.08) continue;
      const pokesOutX = (ip.minX < wl.minX - 0.12 && ip.maxX > wl.maxX + 0.05) || (ip.maxX > wl.maxX + 0.12 && ip.minX < wl.minX - 0.05);
      const pokesOutZ = (ip.minZ < wl.minZ - 0.12 && ip.maxZ > wl.maxZ + 0.05) || (ip.maxZ > wl.maxZ + 0.12 && ip.minZ < wl.minZ - 0.05);
      if (pokesOutX || pokesOutZ) {
        pushIssue({
          code: 'INTERIOR_PIERCING_SHELL',
          severity: 'critical',
          pieceIds: [ip.id, wl.id],
          message: `PEÇA INTERNA VARANDO A PAREDE: "${ip.id}" (${fmtBox(ip)}) atravessa para fora da casca externa "${wl.id}" (${fmtBox(wl)}).`,
          suggestion: `Reduza ou reposicione "${ip.id}" para permanecer 100% dentro dos limites internos da parede "${wl.id}".`,
        });
        break;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 7b. WALL-FACING FURNITURE ORIENTATION AUDIT (Bookshelves, Cabinets, Wardrobes!)
  //     Catches bookshelves/cabinets whose open front faces straight INTO a wall!
  // -------------------------------------------------------------------------
  if (modelo.categoria !== 'veiculo') {
    for (const furn of furniture) {
      if (!RE_FRONTED_FURNITURE.test(furn.id)) continue;
      const frontXZ = getFurnitureWorldFrontXZ(furn);
      const wallAhead = findBlockingWallInDir(furn, frontXZ, walls);
      if (wallAhead) {
        const wallBehind = findBlockingWallInDir(furn, [-frontXZ[0], -frontXZ[1]], walls);
        if (!wallBehind) {
          pushIssue({
            code: 'FURNITURE_FACING_WALL',
            severity: 'critical',
            pieceIds: [furn.id, wallAhead.id],
            message: `MOBÍLIA VIRADA PARA A PAREDE: "${furn.id}" está com a frente aberta voltada para a parede "${wallAhead.id}" (direção frontal [${fmt(frontXZ[0])}, ${fmt(frontXZ[1])}]) enquanto o cômodo aberto está atrás!`,
            suggestion: `Gire rotacao_deg[1] de "${furn.id}" em +180° (ou use encaixe com orientar_frente: true na face interna da parede "${wallAhead.id}") para que a frente da mobília fique voltada para dentro do cômodo.`,
          });
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 8. FURNITURE vs FURNITURE OVERLAP
  // -------------------------------------------------------------------------
  for (let i = 0; i < furniture.length; i++) {
    for (let j = i + 1; j < furniture.length; j++) {
      const a = furniture[i];
      const b = furniture[j];
      if (isDescendantOrSiblingPair(a.peca, b.peca)) continue;
      const ov = overlap3D(a, b);
      const isChairTable =
        (/(cadeira|banco)/i.test(a.id) && /mesa/i.test(b.id)) ||
        (/(cadeira|banco)/i.test(b.id) && /mesa/i.test(a.id));
      const minThreshold = isChairTable ? 0.35 : 0.18;
      if (ov.ox > minThreshold && ov.oy > 0.18 && ov.oz > minThreshold) {
        pushIssue({
          code: 'FURNITURE_OVERLAP',
          severity: 'warning',
          pieceIds: [a.id, b.id],
          message: `Mobílias "${a.id}" e "${b.id}" estão sobrepostas em ${fmt(ov.ox)}×${fmt(ov.oy)}×${fmt(ov.oz)}m.`,
          suggestion: `Separe as posições XZ de "${a.id}" e "${b.id}" para que fiquem lado a lado sem se atravessar.`,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 9. ROOF ALIGNMENT & PENETRATION THROUGH UPPER WALLS / WINDOWS
  // -------------------------------------------------------------------------
  for (const rf of roofs) {
    for (const wl of [...walls, ...windowDoors]) {
      if (isDescendantOrSiblingPair(rf.peca, wl.peca)) continue;
      const ov = overlap3D(rf, wl);
      const slicesInterior =
        ov.ox > 0.25 &&
        ov.oz > 0.25 &&
        ov.oy > 0.35 &&
        rf.minY < wl.maxY - 0.35 &&
        rf.maxY > wl.minY + 0.35;
      if (slicesInterior) {
        pushIssue({
          code: 'ROOF_PENETRATES_WALL_OR_WINDOW',
          severity: 'critical',
          pieceIds: [rf.id, wl.id],
          message: `TELHADO INVADINDO PAREDE/JANELA: "${rf.id}" (${fmtBox(rf)}) atravessa "${wl.id}" (${fmtBox(wl)}) em ${fmt(ov.oy)}m de altura.`,
          suggestion:
            wl.maxY > rf.maxY + 0.4
              ? `Recorte a dimensão/posição XZ do telhado inferior "${rf.id}" para parar encostado na face externa da parede superior "${wl.id}", sem invadir o volume superior.`
              : `Eleve "${rf.id}" para que sua base (minY = posicao_m.y - dimensoes_m[1]/2) apoie exatamente no topo da parede "${wl.id}" em Y = ${fmt(wl.maxY)}m.`,
        });
      }
    }

    if (modelo.categoria !== 'veiculo') {
      const supports = getOpaqueRoofSupports(rf, boxes, 0.55);
      if (supports.length > 0) {
        const topSupportY = Math.max(...supports.map((s) => s.maxY));
        if (rf.minY > topSupportY + 0.08) {
          pushIssue({
            code: 'ROOF_FLOATING',
            severity: 'critical',
            pieceIds: [rf.id],
            message: `TELHADO VOANDO: "${rf.id}" (minY=${fmt(rf.minY)}m) está flutuando ${fmt(rf.minY - topSupportY)}m acima da estrutura de apoio (topo em Y=${fmt(topSupportY)}m).`,
            suggestion: `Abaixe posicao_m.y de "${rf.id}" para ${fmt(topSupportY + rf.sy * 0.5)}m para assentar exatamente (0.00m de folga) sobre o topo das paredes em Y=${fmt(topSupportY)}m.`,
          });
        } else if (rf.minY < topSupportY - 0.45 && rf.maxY <= topSupportY + 1.8) {
          pushIssue({
            code: 'ROOF_SUNK_INSIDE_WALLS',
            severity: 'critical',
            pieceIds: [rf.id],
            message: `Telhado "${rf.id}" (minY=${fmt(rf.minY)}m) está afundado ${fmt(topSupportY - rf.minY)}m dentro das paredes (topo das paredes em Y=${fmt(topSupportY)}m).`,
            suggestion: `Eleve posicao_m.y de "${rf.id}" para ${fmt(topSupportY + rf.sy * 0.5)}m e confira se largura/profundidade cobrem a espessura externa das paredes + beiral.`,
          });
        }

        // Check if roof is shifted far off-center relative to its direct top-tier supporting walls
        const topTierSupports = supports.filter((s) => s.maxY >= topSupportY - 0.35);
        if (topTierSupports.length >= 2 && rf.sx >= 2.2 && rf.sz >= 2.2) {
          const supMinX = Math.min(...topTierSupports.map((s) => s.minX));
          const supMaxX = Math.max(...topTierSupports.map((s) => s.maxX));
          const supMinZ = Math.min(...topTierSupports.map((s) => s.minZ));
          const supMaxZ = Math.max(...topTierSupports.map((s) => s.maxZ));
          const supSpanX = supMaxX - supMinX;
          const supSpanZ = supMaxZ - supMinZ;
          // Only flag when roof is roughly comparable in footprint (not a small turret/dormer on a huge wall)
          if (rf.sx >= supSpanX * 0.55 && rf.sz >= supSpanZ * 0.55) {
            const supCx = (supMinX + supMaxX) * 0.5;
            const supCz = (supMinZ + supMaxZ) * 0.5;
            const offXZ = Math.hypot(rf.cx - supCx, rf.cz - supCz);
            if (offXZ > 1.35) {
              pushIssue({
                code: 'ROOF_MISALIGNED_OVER_WALLS',
                severity: 'critical',
                pieceIds: [rf.id],
                message: `TELHADO DESALINHADO: "${rf.id}" (centro XZ=[${fmt(rf.cx)}, ${fmt(rf.cz)}]) está deslocado ${fmt(offXZ)}m do centro das paredes de apoio (X[${fmt(supMinX)}..${fmt(supMaxX)}] Z[${fmt(supMinZ)}..${fmt(supMaxZ)}]).`,
                suggestion: `Centralize "${rf.id}" em X=${fmt(supCx)}, Z=${fmt(supCz)} cobrindo X[${fmt(supMinX)}..${fmt(supMaxX)}] Z[${fmt(supMinZ)}..${fmt(supMaxZ)}] + beiral.`,
              });
            }
          }
        }
      } else if (rf.minY >= 1.2) {
        pushIssue({
          code: 'ROOF_NO_SUPPORT_UNDERNEATH',
          severity: 'critical',
          pieceIds: [rf.id],
          message: `TELHADO VOANDO SEM APOIO: "${rf.id}" (${fmtBox(rf)}) não tem nenhuma parede, pilar ou volume estrutural sob sua projeção XZ.`,
          suggestion: `Reposicione "${rf.id}" diretamente sobre as paredes que deve cobrir ou adicione pilares/paredes sustentando até minY=${fmt(rf.minY)}m.`,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 10. ARCHITECTURAL FLOOR SLAB & FURNITURE GROUNDING CHECKS
  // -------------------------------------------------------------------------
  if (modelo.categoria === 'arquitetura' || modelo.categoria === 'cenario') {
    const floorLevels: number[] = [0];
    for (const sl of slabs) {
      floorLevels.push(sl.maxY);
    }

    const hasUpperRooms =
      globalMaxY >= 4.8 &&
      boxes.some(
        (b) =>
          (b.peca.funcao === 'interior' || RE_FURNITURE.test(b.id) || RE_WINDOW_DOOR.test(b.id)) &&
          b.minY >= 2.5,
      );
    if (hasUpperRooms) {
      const hasIntermediateSlab = slabs.some((s) => s.maxY >= 2.4 && s.maxY <= 4.4);
      if (!hasIntermediateSlab) {
        pushIssue({
          code: 'MISSING_INTERMEDIATE_SLAB',
          severity: 'critical',
          pieceIds: ['root'],
          message: `A edificação possui múltiplos pavimentos (altura total ${fmt(globalMaxY)}m), mas NÃO possui laje/piso intermediário separando o térreo do 1º andar.`,
          suggestion: `Adicione peças de laje (ex.: "laje_1_andar" com espessura 0.20m) na cota do 1º andar (ex.: Y = 3.00m), deixando vão aberto livre sobre a escada.`,
        });
      }
    }

    for (const furn of furniture) {
      const nearestFloor = floorLevels.reduce((best, lvl) =>
        Math.abs(furn.minY - lvl) < Math.abs(furn.minY - best) ? lvl : best,
      );
      const gap = furn.minY - nearestFloor;
      if (Math.abs(gap) > 0.22 && !/(prateleira|quadro|espelho|luminaria|lustre|candelabro|pia|armario_aereo)/i.test(furn.id)) {
        pushIssue({
          code: 'FURNITURE_NOT_ON_FLOOR',
          severity: 'critical',
          pieceIds: [furn.id],
          message: `Mobília "${furn.id}" está com base em minY=${fmt(furn.minY)}m (${gap > 0 ? 'flutuando' : 'afundada'} ${fmt(Math.abs(gap))}m em relação ao piso mais próximo Y=${fmt(nearestFloor)}m).`,
          suggestion: `Ajuste posicao_m.y de "${furn.id}" para ${fmt(nearestFloor + furn.sy * 0.5)}m (piso Y=${fmt(nearestFloor)}m + altura/2).`,
        });
      }
    }

    // 10b. Architectural doors should sit flush on a walkable floor level (not floating mid-wall!)
    const archDoors = boxes.filter(
      (b) =>
        /(^porta_|^porta$|portao_folha|porta_entrada|porta_principal)/i.test(b.id) &&
        !/(janela|armario|guarda_roupa|box)/i.test(b.id) &&
        b.sy >= 1.5,
    );
    const walkableLevels = [0, ...walkables.map((w) => w.maxY)];
    for (const dr of archDoors) {
      const nearestFloor = walkableLevels.reduce((best, lvl) =>
        Math.abs(dr.minY - lvl) < Math.abs(dr.minY - best) ? lvl : best,
      );
      const gap = dr.minY - nearestFloor;
      if (gap > 0.25) {
        pushIssue({
          code: 'DOOR_FLOATING',
          severity: 'warning',
          pieceIds: [dr.id],
          message: `Porta "${dr.id}" está flutuando ${fmt(gap)}m acima do piso mais próximo (minY=${fmt(dr.minY)}m vs piso Y=${fmt(nearestFloor)}m).`,
          suggestion: `Ajuste posicao_m.y de "${dr.id}" para ${fmt(nearestFloor + dr.sy * 0.5)}m para a soleira apoiar diretamente no piso.`,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 11. ARCHITECTURAL ARCHES SUPPORT & ALIGNMENT CHECK
  // -------------------------------------------------------------------------
  if (modelo.categoria !== 'ponte_modular') {
    for (const ar of arches) {
      if (ar.sy > 1.8 && ar.minY > 0.35 && ar.minY < 1.6) {
        pushIssue({
          code: 'ARCH_HANGING_MIDAIR',
          severity: 'critical',
          pieceIds: [ar.id],
          message: `Arco arquitetônico "${ar.id}" (${fmtBox(ar)}) está muito alto (${fmt(ar.sy)}m) com pés pendurados no ar em minY=${fmt(ar.minY)}m.`,
          suggestion: `Arcos de varanda/sacada devem ser vergas em arco apoiadas no topo dos pilares (altura do arco 0.60m a 1.00m, com minY coincidindo com o topo/capitel dos pilares).`,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // 12. MATERIAL PATTERN COHERENCE CHECK (clean paint vs metal_rusted)
  // -------------------------------------------------------------------------
  for (const m of modelo.materiais) {
    const desc = `${m.id} ${m.nome} ${m.descricao_textura}`;
    if (m.padrao_procedural === 'metal_rusted' && RE_CLEAN_METAL_INTENT.test(desc) && !RE_RUST_INTENT.test(desc)) {
      pushIssue({
        code: 'MATERIAL_PATTERN_MISMATCH',
        severity: 'warning',
        pieceIds: [m.id],
        message: `Material "${m.nome}" descreve pintura/metal limpo, mas está usando padrão "metal_rusted".`,
        suggestion: `Troque padrao_procedural de "${m.id}" para "metal_painted" (pintura lisa) ou "metal_clean" (aço/alumínio limpo).`,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 13. BROKEN / EXTREME SCALE OR ORPHANED FAR-AWAY PIECES
  // -------------------------------------------------------------------------
  const medianX = (globalMinX + globalMaxX) * 0.5;
  const medianZ = (globalMinZ + globalMaxZ) * 0.5;
  const maxSpan = modelo.categoria === 'cenario' ? 85 : 55;
  for (const b of boxes) {
    if (Math.hypot(b.cx - medianX, b.cz - medianZ) > maxSpan) {
      pushIssue({
        code: 'PIECE_FAR_OUTLIER',
        severity: 'critical',
        pieceIds: [b.id],
        message: `Peça "${b.id}" (parent_id="${b.peca.parent_id}") foi parar muito distante do modelo em (${fmt(b.cx)}, ${fmt(b.cy)}, ${fmt(b.cz)}). Provável soma dupla de coordenadas parent_id.`,
        suggestion: `Corrija parent_id para "root" ou converta posicao_m para deslocamento relativo pequeno ao pai.`,
      });
    }
  }

  return issues;
}

/**
 * Deterministic safe auto-repair pass executed on every generated/adjusted model:
 * 1. Fixes clean painted/brushed metal materials mistakenly assigned 'metal_rusted'.
 * 2. Grounds floating models cleanly onto Y = 0.00m.
 * 3. Snaps slightly misaligned ground wheels onto Y = 0.00m.
 * 4. Pushes buried/Z-fighting decals cleanly outside their host piece's outer face (+0.022m).
 */
export function autoRepairModeloMath(modelo: ModeloJson): ModeloJson {
  // 0. First resolve all declarative parametric connection points (`encaixe`) in topological order!
  const solvedModelo = solveAssemblyConnections(modelo);

  // 1. Auto-upgrade clean metal materials wrongly tagged metal_rusted
  const fixedMateriais = solvedModelo.materiais.map((m) => {
    const desc = `${m.id} ${m.nome} ${m.descricao_textura}`;
    if (m.padrao_procedural === 'metal_rusted' && !RE_RUST_INTENT.test(desc)) {
      const isSteelOrChrome = /(aco|inox|crom|alumin|ferragem|chassi|aro|parachoque|bumper|steel|chrome)/i.test(desc);
      const isPainted = /(pint|lataria|carroceria|verniz|azul|vermelh|amarel|branc|pret|verde|esmalte|clean|paint|gloss)/i.test(desc);
      if (isPainted && !isSteelOrChrome) {
        return { ...m, padrao_procedural: 'metal_painted' as const };
      }
      if (isSteelOrChrome || m.roughness < 0.45) {
        return { ...m, padrao_procedural: 'metal_clean' as const };
      }
    }
    return m;
  });

  let pecas = solvedModelo.pecas.map((p) => ({
    ...p,
    posicao_m: [...p.posicao_m] as [number, number, number],
    rotacao_deg: [...p.rotacao_deg] as [number, number, number],
    dimensoes_m: [...p.dimensoes_m] as [number, number, number],
  }));

  // 2. Global grounding snap (if entire model floats > 0.08m or sinks slightly < -0.05m on non-bridges)
  const boxesInitial = computeWorldBoxes({ ...modelo, pecas });
  if (boxesInitial.length > 0) {
    const minY = Math.min(...boxesInitial.map((b) => b.minY));
    const shouldShift =
      minY > 0.08 || (modelo.categoria !== 'ponte_modular' && minY < -0.05 && minY > -1.2);
    if (shouldShift) {
      pecas = pecas.map((p) =>
        p.parent_id === 'root'
          ? {
              ...p,
              posicao_m: [p.posicao_m[0], Number((p.posicao_m[1] - minY).toFixed(3)), p.posicao_m[2]],
            }
          : p,
      );
    }
  }

  // 3. Snap vehicle ground wheels to Y = 0.00m & auto-orient backwards steering wheel / driver seat
  if (modelo.categoria === 'veiculo') {
    const boxesAfter = computeWorldBoxes({ ...modelo, pecas });
    const boxMap = new Map(boxesAfter.map((b) => [b.id, b]));
    const fwd = detectVehicleForward(boxesAfter);
    const pecaById = new Map(pecas.map((p) => [p.id, p]));

    pecas = pecas.map((p) => {
      if (
        p.parent_id === 'root' &&
        (p.articulacao?.tipo === 'roda' || RE_WHEEL.test(p.id)) &&
        !/(estepe|spare|eixo|paralama|caixa_roda|calota|volante)/i.test(p.id)
      ) {
        const wb = boxMap.get(p.id);
        if (wb && Math.abs(wb.minY) > 0.015 && Math.abs(wb.minY) < 0.35) {
          return {
            ...p,
            posicao_m: [p.posicao_m[0], Number((p.posicao_m[1] - wb.minY).toFixed(3)), p.posicao_m[2]],
          };
        }
      }

      // Auto-orient backwards steering wheels so column points forward/down into dashboard
      if (RE_STEERING.test(p.id)) {
        const parent = p.parent_id !== 'root' ? pecaById.get(p.parent_id) : undefined;
        const parentHasIdentityRot =
          !parent ||
          (Math.abs(parent.rotacao_deg[0]) < 1 &&
            Math.abs(parent.rotacao_deg[1]) < 1 &&
            Math.abs(parent.rotacao_deg[2]) < 1);
        const wb = boxMap.get(p.id);
        if (wb && parentHasIdentityRot) {
          const col = transformDirection(wb.worldMat, 0, 0, 1);
          const fwdDot = col[0] * fwd.dir[0] + col[2] * fwd.dir[1];
          if (fwdDot < 0.2 || col[1] > 0.05) {
            return {
              ...p,
              rotacao_deg: [...fwd.steeringRotDeg] as [number, number, number],
            };
          }
        }
      }

      // Auto-flip backwards driver seat so driver faces vehicle forward
      if (RE_DRIVER_SEAT.test(p.id) && p.parent_id === 'root') {
        const wb = boxMap.get(p.id);
        if (wb) {
          const seatFwd = transformDirection(wb.worldMat, 0, 0, 1);
          const seatDot = seatFwd[0] * fwd.dir[0] + seatFwd[2] * fwd.dir[1];
          if (seatDot < -0.45) {
            const newYaw = ((p.rotacao_deg[1] + 180) % 360 + 360) % 360;
            return {
              ...p,
              rotacao_deg: [p.rotacao_deg[0], Number(newYaw.toFixed(2)), p.rotacao_deg[2]],
            };
          }
        }
      }

      return p;
    });
  }

  // 4. Universal Roof Auto-Seat (deterministically snaps floating roofs down onto supporting walls!)
  if (modelo.categoria !== 'veiculo') {
    const boxesBeforeRoof = computeWorldBoxes({ ...modelo, pecas });
    const boxMapRoof = new Map(boxesBeforeRoof.map((b) => [b.id, b]));
    pecas = pecas.map((p) => {
      if (p.parent_id !== 'root') return p;
      const wb = boxMapRoof.get(p.id);
      if (!wb || !isRoofBox(wb)) return p;
      const supports = getOpaqueRoofSupports(wb, boxesBeforeRoof, 0.55);
      if (supports.length === 0) return p;
      const topSupportY = Math.max(...supports.map((s) => s.maxY));
      const gap = wb.minY - topSupportY;
      if (gap > 0.05 && gap <= 2.2) {
        return {
          ...p,
          posicao_m: [p.posicao_m[0], Number((p.posicao_m[1] - gap).toFixed(3)), p.posicao_m[2]],
        };
      }
      return p;
    });
  }

  // 5. Reversed Upright Staircase Auto-Flip (when upper floor is behind the stair instead of ahead!)
  {
    const boxesBeforeStair = computeWorldBoxes({ ...modelo, pecas });
    const boxMapStair = new Map(boxesBeforeStair.map((b) => [b.id, b]));
    const walkablesRepair = getWalkableSurfaces(boxesBeforeStair);
    const allStairsRepair = boxesBeforeStair.filter(
      (b) => RE_STAIR.test(b.id) && !/(patamar|landing|corrimao|guarda_corpo|balaustr)/i.test(b.id),
    );

    pecas = pecas.map((p) => {
      if (
        p.parent_id !== 'root' ||
        !RE_STAIR.test(p.id) ||
        /(patamar|landing|corrimao|guarda_corpo|balaustr|helicoidal|caracol|espiral|spiral)/i.test(p.id) ||
        p.tipo_primitiva === 'cylinder'
      ) {
        return p;
      }
      const st = boxMapStair.get(p.id);
      if (!st || st.sy < 0.45 || Math.max(st.sx, st.sz) < 0.6) return p;
      const info = getStairTopologyInfo(st);
      if (info.isTilted) return p;

      const [ax, az] = info.ascentDir;
      const others = allStairsRepair.filter((o) => o.id !== st.id);
      const topX = st.cx + ax * (info.runHalf + 0.45);
      const topZ = st.cz + az * (info.runHalf + 0.45);
      const topFarX = st.cx + ax * (info.runHalf + 0.95);
      const topFarZ = st.cz + az * (info.runHalf + 0.95);
      const botX = st.cx - ax * (info.runHalf + 0.45);
      const botZ = st.cz - az * (info.runHalf + 0.45);
      const botFarX = st.cx - ax * (info.runHalf + 0.95);
      const botFarZ = st.cz - az * (info.runHalf + 0.95);

      const hasTopAhead =
        hasWalkableFloorAt(topX, topZ, st.maxY, walkablesRepair, others) ||
        hasWalkableFloorAt(topFarX, topFarZ, st.maxY, walkablesRepair, others);
      const hasTopBehind =
        hasWalkableFloorAt(botX, botZ, st.maxY, walkablesRepair, others) ||
        hasWalkableFloorAt(botFarX, botFarZ, st.maxY, walkablesRepair, others);

      if (!hasTopAhead && hasTopBehind) {
        const newYaw = ((p.rotacao_deg[1] + 180) % 360 + 360) % 360;
        return {
          ...p,
          rotacao_deg: [p.rotacao_deg[0], Number(newYaw.toFixed(2)), p.rotacao_deg[2]],
        };
      }
      return p;
    });
  }

  // 5b. Auto-Flip Wall-Facing Furniture (Bookshelves/Cabinets facing straight into a wall -> face into room!)
  if (modelo.categoria !== 'veiculo') {
    const boxesBeforeFurn = computeWorldBoxes({ ...modelo, pecas });
    const boxMapFurn = new Map(boxesBeforeFurn.map((b) => [b.id, b]));
    const wallsRepair = boxesBeforeFurn.filter(
      (b) => RE_WALL.test(b.id) && !RE_WINDOW_DOOR.test(b.id) && !isRoofBox(b) && b.peca.funcao !== 'vidro',
    );
    const pecaByIdFurn = new Map(pecas.map((p) => [p.id, p]));

    pecas = pecas.map((p) => {
      if (!RE_FRONTED_FURNITURE.test(p.id)) return p;
      const parent = p.parent_id !== 'root' ? pecaByIdFurn.get(p.parent_id) : undefined;
      if (
        parent &&
        (Math.abs(parent.rotacao_deg[0]) > 1 ||
          Math.abs(parent.rotacao_deg[1]) > 1 ||
          Math.abs(parent.rotacao_deg[2]) > 1)
      ) {
        return p;
      }
      const fb = boxMapFurn.get(p.id);
      if (!fb) return p;
      const frontXZ = getFurnitureWorldFrontXZ(fb);
      const wallAhead = findBlockingWallInDir(fb, frontXZ, wallsRepair);
      if (wallAhead) {
        const wallBehind = findBlockingWallInDir(fb, [-frontXZ[0], -frontXZ[1]], wallsRepair);
        if (!wallBehind) {
          const newYaw = ((p.rotacao_deg[1] + 180) % 360 + 360) % 360;
          return {
            ...p,
            rotacao_deg: [p.rotacao_deg[0], Number(newYaw.toFixed(2)), p.rotacao_deg[2]],
          };
        }
      }
      return p;
    });
  }

  // 6. Push buried / Z-fighting decals cleanly outside host piece face (+0.022m)
  const pecaMap = new Map(pecas.map((p) => [p.id, p]));
  const fixedDecals = modelo.decals.map((d) => {
    const host = pecaMap.get(d.alvo_peca_id);
    if (!host) return d;
    const [nx, ny, nz] = getLocalDecalNormal(d.rotacao_deg);
    const hx = Math.abs(host.dimensoes_m[0]) * 0.5;
    const hy = Math.abs(host.dimensoes_m[1]) * 0.5;
    const hz = Math.abs(host.dimensoes_m[2]) * 0.5;
    const pos: [number, number, number] = [...d.posicao_local];
    const clear = 0.022;

    if (Math.abs(nz) >= Math.abs(nx) && Math.abs(nz) >= Math.abs(ny)) {
      if (nz >= 0 && pos[2] < hz + clear) pos[2] = Number((hz + clear).toFixed(3));
      if (nz < 0 && pos[2] > -(hz + clear)) pos[2] = Number((-(hz + clear)).toFixed(3));
    } else if (Math.abs(nx) >= Math.abs(ny)) {
      if (nx >= 0 && pos[0] < hx + clear) pos[0] = Number((hx + clear).toFixed(3));
      if (nx < 0 && pos[0] > -(hx + clear)) pos[0] = Number((-(hx + clear)).toFixed(3));
    } else {
      if (ny >= 0 && pos[1] < hy + clear) pos[1] = Number((hy + clear).toFixed(3));
      if (ny < 0 && pos[1] > -(hy + clear)) pos[1] = Number((-(hy + clear)).toFixed(3));
    }
    return { ...d, posicao_local: pos };
  });

  return syncModeloTotalDimensions({
    ...modelo,
    materiais: fixedMateriais,
    pecas,
    decals: fixedDecals,
  });
}

/**
 * Deterministically recomputes modelo.dimensoes_totais_m from the real world AABB
 * of all pieces so metadata always matches rendered Three.js dimensions.
 */
export function syncModeloTotalDimensions(modelo: ModeloJson): ModeloJson {
  const boxes = computeWorldBoxes(modelo);
  if (boxes.length === 0) return modelo;

  const minX = Math.min(...boxes.map((b) => b.minX));
  const maxX = Math.max(...boxes.map((b) => b.maxX));
  const minY = Math.min(...boxes.map((b) => b.minY));
  const maxY = Math.max(...boxes.map((b) => b.maxY));
  const minZ = Math.min(...boxes.map((b) => b.minZ));
  const maxZ = Math.max(...boxes.map((b) => b.maxZ));

  return {
    ...modelo,
    dimensoes_totais_m: {
      largura_x: Number(Math.max(0.2, maxX - minX).toFixed(2)),
      altura_y: Number(Math.max(0.2, maxY - minY).toFixed(2)),
      profundidade_z: Number(Math.max(0.2, maxZ - minZ).toFixed(2)),
    },
  };
}
