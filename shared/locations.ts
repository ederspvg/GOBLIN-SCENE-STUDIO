import type {
  CanonicalLocation,
  FloorLevelSpec,
  LightingPresetId,
  PlacedAsset,
  SceneBlueprint,
  SceneEnvelope,
  SceneFraming,
  SceneScope,
  WallSegment,
  ZoneArea,
  ZoneId,
} from './types';

function makeRoomWalls(
  w: number,
  d: number,
  h: number,
  material: WallSegment['material'],
  framing: SceneFraming,
): WallSegment[] {
  const hw = w / 2;
  const hd = d / 2;
  const walls: WallSegment[] = [
    {
      id: 'wall_north',
      label: 'North Structural Wall',
      x1: -hw,
      z1: -hd,
      x2: hw,
      z2: -hd,
      height: h,
      thickness: 0.28,
      material,
      hasWindow: true,
      windowOffset: 0.5,
      windowWidth: Math.min(2.4, w * 0.25),
      windowSill: 1.05,
      windowHeight: 1.35,
    },
    {
      id: 'wall_west',
      label: 'West Side Wall',
      x1: -hw,
      z1: -hd,
      x2: -hw,
      z2: hd,
      height: h,
      thickness: 0.28,
      material,
      hasWindow: framing !== 'interior',
      windowOffset: 0.45,
      windowWidth: Math.min(2.0, d * 0.22),
      windowSill: 1.1,
      windowHeight: 1.3,
    },
    {
      id: 'wall_east',
      label: 'East Side Wall',
      x1: hw,
      z1: -hd,
      x2: hw,
      z2: hd,
      height: h,
      thickness: 0.28,
      material,
      hasDoor: true,
      doorOffset: 0.72,
      doorWidth: 1.2,
      doorHeight: 2.3,
    },
  ];

  // Keep south facade open or door-cut so camera sees inside clearly
  walls.push({
    id: 'wall_south',
    label: 'South Entrance Facade',
    x1: -hw,
    z1: hd,
    x2: hw,
    z2: hd,
    height: framing === 'exterior' ? h : Math.min(h, 3.6),
    thickness: 0.28,
    material,
    hasDoor: true,
    doorOffset: 0.5,
    doorWidth: Math.min(2.6, w * 0.28),
    doorHeight: 2.5,
  });

  return walls;
}

interface LocationSeed {
  mapaId: string;
  zone: ZoneId;
  zoneLabel: string;
  name: string;
  kitDefault: string;
  defaultScope: SceneScope;
  defaultFraming: SceneFraming;
  defaultLighting: LightingPresetId;
  envelope: SceneEnvelope;
  lore: string;
  structureNotes: string[];
  undergroundLinks: string[];
  wallMat: WallSegment['material'];
  floorMat: ZoneArea['floorMaterial'];
  palette: SceneBlueprint['palette'];
  starterFloors?: FloorLevelSpec[];
  customWalls?: WallSegment[];
  customZones?: ZoneArea[];
  customAssets?: PlacedAsset[];
}

const SEEDS: LocationSeed[] = [
  // Z01 - OSASCO NEON
  {
    mapaId: 'LOC_SW_RODOVIARIA',
    zone: 'Z01',
    zoneLabel: 'Z01 · Osasco Neon',
    name: 'Terminal Rodoviário de Tapera',
    kitDefault: 'z01_osasco_neon',
    defaultScope: 'full_location',
    defaultFraming: 'mixed',
    defaultLighting: 'z01_osasco_neon',
    envelope: { width: 18, depth: 14, height: 4.6 },
    lore: 'Estação rodoviária decadente na entrada sudoeste. Plataformas cobertas molhadas de garoa, neon rosa/âmbar refletido no asfalto, bilheteria gradeada e acesso externo ao bueiro do subsolo Z=-1.',
    structureNotes: [
      'Plataformas de embarque de ônibus com cobertura metálica',
      'Bilheteria central com vidro trincado e guichê de ferro',
      'Lanchonete de balcão e banca de jornal fechada',
      'Ponto de táxi na fachada sul + bueiro externo para esgoto Z=-1',
    ],
    undergroundLinks: ['Z=-1 Galeria de Esgoto Sudoeste (bueiro externo)'],
    wallMat: 'concrete',
    floorMat: 'wet_asphalt',
    palette: { primary: '#2d3340', secondary: '#5e4b3c', accent: '#e94f8a', shadow: '#13182a', fog: '#101524' },
    customWalls: [
      { id: 'rod_north', label: 'Back Terminal Concourse Wall', x1: -9, z1: -7, x2: 9, z2: -7, height: 4.6, thickness: 0.3, material: 'concrete', hasWindow: true, windowOffset: 0.28, windowWidth: 3.2, windowSill: 1.2, windowHeight: 1.6 },
      { id: 'rod_west', label: 'West Platform Wall', x1: -9, z1: -7, x2: -9, z2: 3, height: 4.2, thickness: 0.28, material: 'tile', hasDoor: true, doorOffset: 0.55, doorWidth: 1.5, doorHeight: 2.4 },
      { id: 'rod_east', label: 'East Commercial Partition', x1: 9, z1: -7, x2: 9, z2: 3, height: 4.2, thickness: 0.28, material: 'brick', hasWindow: true, windowOffset: 0.5, windowWidth: 2.2, windowSill: 1.1, windowHeight: 1.4 },
      { id: 'rod_divider', label: 'Ticket Hall Divider', x1: -2.5, z1: -7, x2: -2.5, z2: -1.5, height: 3.4, thickness: 0.22, material: 'concrete', hasDoor: true, doorOffset: 0.65, doorWidth: 1.3, doorHeight: 2.3 },
    ],
    customZones: [
      { id: 'zone_concourse', name: 'Saguão & Bilheteria', x: -3.5, z: -4, width: 10, depth: 5.8, floorMaterial: 'cracked_tile' },
      { id: 'zone_platforms', name: 'Plataforma de Ônibus & Táxi', x: 0, z: 3.2, width: 18, depth: 7.4, floorMaterial: 'wet_asphalt' },
      { id: 'zone_snack', name: 'Lanchonete & Banca', x: 5.5, z: -4, width: 6.8, depth: 5.8, floorMaterial: 'cracked_tile' },
    ],
    customAssets: [
      { id: 'rod_canopy', name: 'Cobertura Plataforma Ônibus', archetype: 'bus_canopy', position: { x: -1.5, y: 0, z: 2.6 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 11.0, y: 3.6, z: 3.4 }, color: '#465266', source: 'canonical', socketType: 'prop' },
      { id: 'rod_ticket', name: 'Guichê Bilheteria', archetype: 'ticket_booth', position: { x: -5.5, y: 0, z: -4.2 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 3.2, y: 2.7, z: 2.2 }, color: '#5c4d41', source: 'canonical', socketType: 'trigger' },
      { id: 'rod_snack', name: 'Balcão Lanchonete', archetype: 'snack_counter', position: { x: 5.4, y: 0, z: -4.6 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 3.8, y: 1.15, z: 1.2 }, color: '#784838', source: 'canonical', socketType: 'prop' },
      { id: 'rod_newsstand', name: 'Banca de Jornal', archetype: 'newsstand', position: { x: 6.2, y: 0, z: 0.4 }, rotation: { x: 0, y: -Math.PI / 2, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 2.6, y: 2.4, z: 1.6 }, color: '#395561', source: 'canonical', socketType: 'prop' },
      { id: 'rod_neon', name: 'Letreiro Neon Rodoviária', archetype: 'neon_sign', position: { x: 0, y: 3.85, z: -6.7 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 4.8, y: 0.9, z: 0.25 }, color: '#e94f8a', source: 'canonical', socketType: 'light' },
      { id: 'rod_lamp', name: 'Poste Sódio Ponto Táxi', archetype: 'lamp_post', position: { x: -7.2, y: 0, z: 5.4 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 0.5, y: 4.4, z: 0.5 }, color: '#ffaa44', source: 'canonical', socketType: 'light' },
      { id: 'rod_bench', name: 'Banco de Espera', archetype: 'bench', position: { x: -0.2, y: 0, z: -2.0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 2.1, y: 0.85, z: 0.65 }, color: '#5c524b', source: 'canonical', socketType: 'prop' },
      { id: 'rod_manhole', name: 'Bueiro Esgoto (Z=-1)', archetype: 'sewer_manhole', position: { x: 6.4, y: 0, z: 5.2 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 1.1, y: 0.08, z: 1.1 }, color: '#3b424d', source: 'canonical', socketType: 'underground_link' },
    ],
  },
  {
    mapaId: 'LOC_SW_SHOPPING',
    zone: 'Z01',
    zoneLabel: 'Z01 · Osasco Neon',
    name: 'Galeria Shopping Tapera',
    kitDefault: 'z01_osasco_neon',
    defaultScope: 'full_location',
    defaultFraming: 'interior',
    defaultLighting: 'z01_osasco_neon',
    envelope: { width: 16, depth: 14, height: 5.0 },
    lore: 'Galeria comercial dos anos 90 com vitrines quebradas, escada rolante travada e claraboia gotejando sobre pisos cerâmicos rachados.',
    structureNotes: ['Átrio central com poças de chuva', 'Corredor de lojas lacradas com portas de aço', 'Quiosque central saqueado'],
    undergroundLinks: ['Z=-1 Garagem Subterrânea Alagada'],
    wallMat: 'tile',
    floorMat: 'cracked_tile',
    palette: { primary: '#343b4a', secondary: '#5c5663', accent: '#48c6e0', shadow: '#13182a', fog: '#101524' },
  },
  {
    mapaId: 'LOC_SW_BARES',
    zone: 'Z01',
    zoneLabel: 'Z01 · Osasco Neon',
    name: 'Rua dos Bares (Sobrado 2 Andares & Estacionamento)',
    kitDefault: 'z01_osasco_neon',
    defaultScope: 'full_location',
    defaultFraming: 'mixed',
    defaultLighting: 'z01_osasco_neon',
    envelope: { width: 18, depth: 13, height: 3.6 },
    starterFloors: [
      { level: 0, name: 'Térreo · Bar & Estacionamento', elevationY: 0, ceilingHeight: 3.6 },
      { level: 1, name: '2º Andar · Mezanino & Bilhar', elevationY: 3.6, ceilingHeight: 3.4 },
    ],
    lore: 'Bar de esquina de dois andares com neon âmbar/magenta refletido na calçada molhada, mezanino superior com guarda-corpo e estacionamento lateral de motos ao ar livre.',
    structureNotes: [
      'Térreo: balcão de boteco, escada interna e acesso lateral',
      '2º Andar: mezanino superior com sacada voltada para o pátio',
      'Área externa: estacionamento de motos molhado de chuva',
    ],
    undergroundLinks: [],
    wallMat: 'brick',
    floorMat: 'wet_asphalt',
    palette: { primary: '#3d2d34', secondary: '#52403a', accent: '#e89b3c', shadow: '#15121d', fog: '#101524' },
    customWalls: [
      // Level 0 Bar (left building footprint x: -9..2)
      { id: 'bar_l0_n', label: 'Bar North Wall L0', floorLevel: 0, x1: -9, z1: -6.5, x2: 2, z2: -6.5, height: 3.6, thickness: 0.28, material: 'brick', hasWindow: true, windowOffset: 0.45, windowWidth: 2.2, windowSill: 1.1, windowHeight: 1.3 },
      { id: 'bar_l0_w', label: 'Bar West Wall L0', floorLevel: 0, x1: -9, z1: -6.5, x2: -9, z2: 4.5, height: 3.6, thickness: 0.28, material: 'brick', hasWindow: true, windowOffset: 0.5, windowWidth: 2.4, windowSill: 1.0, windowHeight: 1.4 },
      { id: 'bar_l0_e', label: 'Bar East Facade (Parking Side)', floorLevel: 0, x1: 2, z1: -6.5, x2: 2, z2: 4.5, height: 3.6, thickness: 0.28, material: 'brick', hasDoor: true, doorOffset: 0.68, doorWidth: 1.5, doorHeight: 2.4 },
      { id: 'bar_l0_s', label: 'Bar Front Entrance', floorLevel: 0, x1: -9, z1: 4.5, x2: 2, z2: 4.5, height: 3.6, thickness: 0.28, material: 'concrete', hasDoor: true, doorOffset: 0.45, doorWidth: 2.2, doorHeight: 2.5 },
      // Level 1 Upper Floor (above x: -9..2 only, leaving x: 2..9 open-air motorcycle parking!)
      { id: 'bar_l1_n', label: 'Upper Lounge North Wall L1', floorLevel: 1, x1: -9, z1: -6.5, x2: 2, z2: -6.5, height: 3.4, thickness: 0.26, material: 'plaster', hasWindow: true, windowOffset: 0.5, windowWidth: 2.8, windowSill: 1.0, windowHeight: 1.4 },
      { id: 'bar_l1_w', label: 'Upper Lounge West Wall L1', floorLevel: 1, x1: -9, z1: -6.5, x2: -9, z2: 4.5, height: 3.4, thickness: 0.26, material: 'plaster', hasWindow: true, windowOffset: 0.5, windowWidth: 2.2, windowSill: 1.0, windowHeight: 1.4 },
      { id: 'bar_l1_e', label: 'Upper Lounge Balcony Wall L1', floorLevel: 1, x1: 2, z1: -6.5, x2: 2, z2: 0.5, height: 3.4, thickness: 0.26, material: 'brick', hasDoor: true, doorOffset: 0.65, doorWidth: 1.3, doorHeight: 2.3 },
    ],
    customZones: [
      { id: 'zone_bar_l0', name: 'Salão Bar (Térreo)', floorLevel: 0, x: -3.5, z: -1, width: 11, depth: 11, floorMaterial: 'cracked_tile', isOutdoor: false },
      { id: 'zone_moto_parking', name: 'Estacionamento de Motos', floorLevel: 0, x: 5.5, z: -0.5, width: 6.8, depth: 11.8, floorMaterial: 'wet_asphalt', isOutdoor: true },
      { id: 'zone_bar_l1', name: '2º Andar · Mezanino & Sacada', floorLevel: 1, x: -3.5, z: -1, width: 11, depth: 11, floorMaterial: 'rotten_wood', isOutdoor: false },
    ],
    customAssets: [
      { id: 'bar_counter_l0', name: 'Balcão Principal Boteco', archetype: 'bar_counter', floorLevel: 0, position: { x: -5.2, y: 0, z: -3.4 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 4.4, y: 1.15, z: 1.2 }, color: '#694132', source: 'canonical', socketType: 'trigger' },
      { id: 'bar_stairs_01', name: 'Escada para 2º Andar', archetype: 'stairs', floorLevel: 0, position: { x: 0.2, y: 0, z: -3.2 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 1.4, y: 3.6, z: 4.0 }, color: '#4f3c32', source: 'canonical', socketType: 'door' },
      { id: 'bar_neon_front', name: 'Letreiro Neon Bar 24h', archetype: 'neon_sign', floorLevel: 0, position: { x: -3.5, y: 3.2, z: 4.75 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 4.4, y: 0.85, z: 0.24 }, color: '#e94f8a', source: 'canonical', socketType: 'light' },
      { id: 'moto_parking_bay', name: 'Vagas Estacionamento Motos', archetype: 'parking_bay', floorLevel: 0, position: { x: 5.6, y: 0, z: -1.2 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 5.2, y: 0.08, z: 7.4 }, color: '#e89b3c', source: 'canonical', socketType: 'prop' },
      { id: 'moto_01', name: 'Moto Noir #01', archetype: 'motorcycle', floorLevel: 0, position: { x: 5.2, y: 0, z: -2.8 }, rotation: { x: 0, y: -1.45, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 0.85, y: 1.15, z: 2.1 }, color: '#2b394a', source: 'canonical', socketType: 'prop' },
      { id: 'moto_02', name: 'Moto Noir #02', archetype: 'motorcycle', floorLevel: 0, position: { x: 5.3, y: 0, z: -0.6 }, rotation: { x: 0, y: -1.62, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 0.85, y: 1.15, z: 2.1 }, color: '#6e3232', source: 'canonical', socketType: 'prop' },
      { id: 'moto_03', name: 'Moto Noir #03', archetype: 'motorcycle', floorLevel: 0, position: { x: 5.1, y: 0, z: 1.6 }, rotation: { x: 0, y: -1.5, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 0.85, y: 1.15, z: 2.1 }, color: '#3b4a3e', source: 'canonical', socketType: 'prop' },
      { id: 'bar_lamp_park', name: 'Poste Sódio Estacionamento', archetype: 'lamp_post', floorLevel: 0, position: { x: 7.8, y: 0, z: 3.8 }, rotation: { x: 0, y: Math.PI, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 0.5, y: 4.5, z: 0.5 }, color: '#ffaa44', source: 'canonical', socketType: 'light' },
      // Level 1 (2nd floor) assets at Y = 3.6
      { id: 'bar_l1_railing_s', name: 'Guarda-Corpo Sacada Sul', archetype: 'balcony_railing', floorLevel: 1, position: { x: -3.5, y: 3.6, z: 4.35 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 10.6, y: 1.05, z: 0.14 }, color: '#2c323d', source: 'canonical', socketType: 'prop' },
      { id: 'bar_l1_railing_e', name: 'Guarda-Corpo Vista Motos', archetype: 'balcony_railing', floorLevel: 1, position: { x: 1.9, y: 3.6, z: 2.4 }, rotation: { x: 0, y: Math.PI / 2, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 3.8, y: 1.05, z: 0.14 }, color: '#2c323d', source: 'canonical', socketType: 'prop' },
      { id: 'bar_l1_counter', name: 'Bar Superior VIP', archetype: 'snack_counter', floorLevel: 1, position: { x: -5.4, y: 3.6, z: -3.6 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 3.6, y: 1.1, z: 1.0 }, color: '#5c3c36', source: 'canonical', socketType: 'prop' },
      { id: 'bar_l1_bench', name: 'Sofá Mezanino', archetype: 'bench', floorLevel: 1, position: { x: -3.5, y: 3.6, z: 1.8 }, rotation: { x: 0, y: Math.PI, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 2.6, y: 0.85, z: 0.75 }, color: '#543538', source: 'canonical', socketType: 'prop' },
    ],
  },
  {
    mapaId: 'LOC_SW_LANHOUSE',
    zone: 'Z01',
    zoneLabel: 'Z01 · Osasco Neon',
    name: 'Lan House Corujão',
    kitDefault: 'z01_osasco_neon',
    defaultScope: 'sub_area',
    defaultFraming: 'interior',
    defaultLighting: 'z01_osasco_neon',
    envelope: { width: 11, depth: 9, height: 3.4 },
    lore: 'Lan house congelada em 2004: fileiras de monitores CRT azulados, fiação aérea improvisada, balcão gradeado e cheiro de ozônio.',
    structureNotes: ['Duas fileiras de bancadas com CRTs', 'Balcão de controle na entrada', 'Rack de switches e cabos no teto'],
    undergroundLinks: [],
    wallMat: 'plaster',
    floorMat: 'cracked_tile',
    palette: { primary: '#262f42', secondary: '#3e4252', accent: '#36c9d9', shadow: '#0e1324', fog: '#101524' },
  },
  {
    mapaId: 'COM_SW_MERCADO_EMPORIO',
    zone: 'Z01',
    zoneLabel: 'Z01 · Osasco Neon',
    name: 'Mercado & Empório São Jorge',
    kitDefault: 'z01_comercio',
    defaultScope: 'sub_area',
    defaultFraming: 'interior',
    defaultLighting: 'z01_osasco_neon',
    envelope: { width: 13, depth: 10, height: 3.6 },
    lore: 'Mercadinho de bairro saqueado parcialmente, gôndolas tombadas, freezers desligados e caixa registradora enferrujada.',
    structureNotes: ['Corredores de gôndolas', 'Balcão de açougue/frios nos fundos', 'Entrada de vidro com grades'],
    undergroundLinks: [],
    wallMat: 'tile',
    floorMat: 'cracked_tile',
    palette: { primary: '#3a4042', secondary: '#5d4d3e', accent: '#e89b3c', shadow: '#141923', fog: '#101524' },
  },
  {
    mapaId: 'COM_SW_FERRAGENS_SOBREVIVENCIA',
    zone: 'Z01',
    zoneLabel: 'Z01 · Osasco Neon',
    name: 'Ferragens & Sobrevivência',
    kitDefault: 'z01_comercio',
    defaultScope: 'sub_area',
    defaultFraming: 'interior',
    defaultLighting: 'z01_osasco_neon',
    envelope: { width: 12, depth: 9, height: 3.6 },
    lore: 'Casa de ferramentas e geradores transformada em posto de troca improvisado com chapas de aço nas janelas.',
    structureNotes: ['Bancadas de ferramentas e caixotes', 'Grade reforçada no balcão', 'Depósito lateral com tambores'],
    undergroundLinks: [],
    wallMat: 'concrete',
    floorMat: 'concrete',
    palette: { primary: '#3b3c3a', secondary: '#614a34', accent: '#d97b29', shadow: '#16171a', fog: '#101524' },
  },
  {
    mapaId: 'COM_SW_ANTIGUIDADES_PENHORES',
    zone: 'Z01',
    zoneLabel: 'Z01 · Osasco Neon',
    name: 'Antiguidades & Penhores',
    kitDefault: 'z01_comercio',
    defaultScope: 'sub_area',
    defaultFraming: 'interior',
    defaultLighting: 'z02_casarao_moonlight',
    envelope: { width: 10, depth: 9, height: 3.5 },
    lore: 'Loja apinhada de vitrines empoeiradas, relógios parados às 03:17, arquivos antigos de Tapera e cofre pesado nos fundos.',
    structureNotes: ['Vitrines de madeira escura', 'Estantes altas de curiosidades', 'Sala reservada do cofre'],
    undergroundLinks: [],
    wallMat: 'wood',
    floorMat: 'rotten_wood',
    palette: { primary: '#3d3028', secondary: '#594637', accent: '#d49d4c', shadow: '#141218', fog: '#141923' },
  },
  {
    mapaId: 'HSP_SW_POUSADA_ESTACAO_VELHA',
    zone: 'Z01',
    zoneLabel: 'Z01 · Osasco Neon',
    name: 'Pousada Estação Velha',
    kitDefault: 'z01_osasco_neon',
    defaultScope: 'full_location',
    defaultFraming: 'mixed',
    defaultLighting: 'z01_osasco_neon',
    envelope: { width: 14, depth: 12, height: 4.0 },
    lore: 'Pousada de beira de linha com recepção estreita, quadro de chaves faltando números, corredor de carpete úmido e placa piscando.',
    structureNotes: ['Recepção com balcão de madeira', 'Corredor com portas numeradas', 'Escada para pavimento superior'],
    undergroundLinks: [],
    wallMat: 'plaster',
    floorMat: 'rotten_wood',
    palette: { primary: '#453533', secondary: '#2f3847', accent: '#e8784a', shadow: '#141621', fog: '#101524' },
  },
  {
    mapaId: 'LOC_NW_BIBLIOTECA',
    zone: 'Z01',
    zoneLabel: 'Z01 · Osasco Neon',
    name: 'Biblioteca Municipal de Tapera',
    kitDefault: 'z01_civico',
    defaultScope: 'full_location',
    defaultFraming: 'interior',
    defaultLighting: 'z02_casarao_moonlight',
    envelope: { width: 16, depth: 13, height: 5.2 },
    lore: 'Salão alto de leitura com estantes em labirinto, luminárias de cúpula verde e sala de microfilmes censurados.',
    structureNotes: ['Estantes paralelas formando corredor de visão', 'Mesas de leitura e arquivo', 'Sala trancada de documentos'],
    undergroundLinks: ['Z=-1 Arquivo Morto Subterrâneo'],
    wallMat: 'plaster',
    floorMat: 'rotten_wood',
    palette: { primary: '#333842', secondary: '#523e32', accent: '#48b57d', shadow: '#121620', fog: '#141923' },
  },
  {
    mapaId: 'LOC_NW_PREFEITURA',
    zone: 'Z01',
    zoneLabel: 'Z01 · Osasco Neon',
    name: 'Prefeitura de Tapera',
    kitDefault: 'z01_civico',
    defaultScope: 'full_location',
    defaultFraming: 'mixed',
    defaultLighting: 'z01_osasco_neon',
    envelope: { width: 18, depth: 14, height: 5.4 },
    lore: 'Prédio cívico brutalista-neoclássico abandonado, saguão de granito trincado, faixas rasgadas e registros cadastrais queimados.',
    structureNotes: ['Escadaria frontal e colunas', 'Saguão central com balcão de protocolo', 'Gabinete superior'],
    undergroundLinks: [],
    wallMat: 'concrete',
    floorMat: 'cracked_tile',
    palette: { primary: '#3c4048', secondary: '#57524b', accent: '#d9a44a', shadow: '#141822', fog: '#101524' },
  },
  {
    mapaId: 'LOC_NW_ESCOLA',
    zone: 'Z01',
    zoneLabel: 'Z01 · Osasco Neon',
    name: 'Escola Estadual Prof. Alencar',
    kitDefault: 'z01_civico',
    defaultScope: 'full_location',
    defaultFraming: 'mixed',
    defaultLighting: 'z03_paranapiacaba_fog',
    envelope: { width: 17, depth: 13, height: 4.2 },
    lore: 'Pátio interno com quadra descascada, corredores gradeados, salas com carteiras desalinhadas e quadros-negros rabiscados.',
    structureNotes: ['Pátio central descoberto', 'Corredor coberto de salas', 'Diretoria nos fundos'],
    undergroundLinks: [],
    wallMat: 'plaster',
    floorMat: 'concrete',
    palette: { primary: '#3f4547', secondary: '#5e5648', accent: '#e0a952', shadow: '#181e24', fog: '#20272e' },
  },
  {
    mapaId: 'LOC_NW_CEMITERIO',
    zone: 'Z01',
    zoneLabel: 'Z01 · Osasco Neon',
    name: 'Cemitério Municipal',
    kitDefault: 'z01_civico',
    defaultScope: 'full_location',
    defaultFraming: 'exterior',
    defaultLighting: 'z02_casarao_moonlight',
    envelope: { width: 18, depth: 16, height: 4.5 },
    lore: 'Alamedas de paralelepípedo cobertas de musgo, mausoléus de pedra rachada, portão de ferro forjado e entrada da cripta.',
    structureNotes: ['Portão de ferro forjado e muro baixo', 'Fileiras de túmulos e mausoléu central', 'Acesso à cripta Z=-1'],
    undergroundLinks: ['Z=-1 Cripta Oeste (conexão Catacumbas)'],
    wallMat: 'brick',
    floorMat: 'brick_cobble',
    palette: { primary: '#2d333b', secondary: '#495054', accent: '#8db3d9', shadow: '#10141c', fog: '#141923' },
  },
  {
    mapaId: 'LOC_SW_DRIVEIN',
    zone: 'Z01',
    zoneLabel: 'Z01 · Osasco Neon',
    name: 'Cine Drive-In Tapera',
    kitDefault: 'z01_osasco_neon',
    defaultScope: 'full_location',
    defaultFraming: 'exterior',
    defaultLighting: 'z01_osasco_neon',
    envelope: { width: 20, depth: 16, height: 6.0 },
    lore: 'Pátio de asfalto rachado diante de uma tela gigante descascada, postes de alto-falante tortos e cabine de projeção intacta.',
    structureNotes: ['Estrutura monumental da tela ao norte', 'Cabine de projeção central', 'Pátio de estacionamento molhado'],
    undergroundLinks: [],
    wallMat: 'metal',
    floorMat: 'wet_asphalt',
    palette: { primary: '#29303d', secondary: '#4d474f', accent: '#f06292', shadow: '#101424', fog: '#101524' },
  },
  {
    mapaId: 'LOC_SW_CASA_CONFISCADA',
    zone: 'Z01',
    zoneLabel: 'Z01 · Osasco Neon',
    name: 'Casa Confiscada',
    kitDefault: 'z01_osasco_neon',
    defaultScope: 'sub_area',
    defaultFraming: 'interior',
    defaultLighting: 'z02_casarao_moonlight',
    envelope: { width: 11, depth: 10, height: 3.4 },
    lore: 'Sobrado residencial lacrado com fita de interdição, móveis cobertos por lençóis e indícios de investigação clandestina.',
    structureNotes: ['Sala de estar com quadro de pistas', 'Cozinha e corredor lateral', 'Alçapão do porão'],
    undergroundLinks: ['Z=-1 Porão Lacrado'],
    wallMat: 'plaster',
    floorMat: 'rotten_wood',
    palette: { primary: '#3b3733', secondary: '#594c42', accent: '#e8b343', shadow: '#14151c', fog: '#141923' },
  },

  // Z02 - COLONIAL RUIN
  {
    mapaId: 'LOC_NW_CASARAO',
    zone: 'Z02',
    zoneLabel: 'Z02 · Colonial Ruin',
    name: 'Casarão Colonial dos Albuquerque',
    kitDefault: 'z02_casarao_colonial',
    defaultScope: 'full_location',
    defaultFraming: 'mixed',
    defaultLighting: 'z02_casarao_moonlight',
    envelope: { width: 18, depth: 15, height: 5.4 },
    lore: 'Mansão colonial em ruínas no alto da colina noroeste. Fachada de reboco descascado, assoalhos de madeira podre cedendo, porão de pedra em Z=-1 e bunker oculto em Z=-2.',
    structureNotes: [
      'Salão principal com pé-direito duplo e janelões coloniais',
      'Assoalho de tábua corrida apodrecido com vigas expostas',
      'Biblioteca incendiada e escadaria partida',
      'Alçapão estrutural para Porão Z=-1 e Bunker Z=-2',
    ],
    undergroundLinks: ['Z=-1 Porão de Pedra & Adega', 'Z=-2 Bunker Secreto da Família'],
    wallMat: 'plaster',
    floorMat: 'rotten_wood',
    palette: { primary: '#4a3d35', secondary: '#2f3542', accent: '#ff7d3b', shadow: '#151821', fog: '#141923' },
    customAssets: [
      { id: 'cas_books_w', name: 'Estante Colonial Oeste', archetype: 'bookshelf', position: { x: -7.6, y: 0, z: -3.5 }, rotation: { x: 0, y: Math.PI / 2, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 3.4, y: 2.9, z: 0.65 }, color: '#4d3324', source: 'canonical', socketType: 'prop' },
      { id: 'cas_books_n', name: 'Estante Colonial Norte', archetype: 'bookshelf', position: { x: -2.5, y: 0, z: -6.5 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 3.8, y: 2.9, z: 0.65 }, color: '#4d3324', source: 'canonical', socketType: 'prop' },
      { id: 'cas_counter', name: 'Mesa de Estudo & Lareira', archetype: 'bar_counter', position: { x: 3.2, y: 0, z: -4.2 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 3.2, y: 1.05, z: 1.2 }, color: '#593b2a', source: 'canonical', socketType: 'light' },
      { id: 'cas_hatch', name: 'Alçapão Porão (Z=-1 / Z=-2)', archetype: 'bunker_hatch', position: { x: 0.4, y: 0, z: 0.8 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 1.6, y: 0.14, z: 1.6 }, color: '#3b424c', source: 'canonical', socketType: 'underground_link' },
      { id: 'cas_gate', name: 'Portão de Ferro Varanda', archetype: 'iron_gate', position: { x: 0, y: 0, z: 7.4 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 2.8, y: 2.6, z: 0.18 }, color: '#292e36', source: 'canonical', socketType: 'door' },
      { id: 'cas_crates', name: 'Caixotes de Arquivo Antigo', archetype: 'crate_stack', position: { x: 6.2, y: 0, z: 2.2 }, rotation: { x: 0, y: 0.25, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 1.6, y: 1.3, z: 1.4 }, color: '#6b4f39', source: 'canonical', socketType: 'prop' },
    ],
  },

  // Z03 - PARANAPIACABA RAIL
  {
    mapaId: 'FER_ESTACAO_VELHA',
    zone: 'Z03',
    zoneLabel: 'Z03 · Paranapiacaba Rail',
    name: 'Estação Ferroviária Velha',
    kitDefault: 'z03_ferrovia_serra',
    defaultScope: 'full_location',
    defaultFraming: 'mixed',
    defaultLighting: 'z03_paranapiacaba_fog',
    envelope: { width: 20, depth: 13, height: 4.8 },
    lore: 'Estação de arquitetura inglesa envolta em neblina espessa. Plataforma de tijolo aparente, cobertura de zinco oxidado, bilheteria de madeira e linha férrea cortando a frente.',
    structureNotes: ['Plataforma elevada de embarque', 'Bilheteria e sala do telégrafo', 'Trilhos ferroviários paralelos na frente', 'Postes de vapor de sódio na neblina'],
    undergroundLinks: ['Z=-1 Galeria de Drenagem da Linha'],
    wallMat: 'brick',
    floorMat: 'brick_cobble',
    palette: { primary: '#4d3a33', secondary: '#3b454d', accent: '#f5b04f', shadow: '#1c2228', fog: '#20272e' },
    customWalls: [
      { id: 'fer_north', label: 'Station Masonry Wall', x1: -10, z1: -6.5, x2: 10, z2: -6.5, height: 4.6, thickness: 0.32, material: 'brick', hasWindow: true, windowOffset: 0.35, windowWidth: 2.6, windowSill: 1.1, windowHeight: 1.6 },
      { id: 'fer_west', label: 'West Telegraph Wing', x1: -10, z1: -6.5, x2: -10, z2: 0.5, height: 4.2, thickness: 0.3, material: 'wood', hasDoor: true, doorOffset: 0.5, doorWidth: 1.3, doorHeight: 2.4 },
      { id: 'fer_east', label: 'East Baggage Wing', x1: 10, z1: -6.5, x2: 10, z2: 0.5, height: 4.2, thickness: 0.3, material: 'brick', hasWindow: true, windowOffset: 0.5, windowWidth: 2.0, windowSill: 1.1, windowHeight: 1.4 },
    ],
    customAssets: [
      { id: 'fer_canopy', name: 'Cobertura Vitoriana Plataforma', archetype: 'bus_canopy', position: { x: 0, y: 0, z: -1.8 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 14.5, y: 3.8, z: 3.6 }, color: '#3b4b4d', source: 'canonical', socketType: 'prop' },
      { id: 'fer_ticket', name: 'Bilheteria de Madeira', archetype: 'ticket_booth', position: { x: -4.8, y: 0, z: -4.4 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 3.4, y: 2.9, z: 2.2 }, color: '#614635', source: 'canonical', socketType: 'trigger' },
      { id: 'fer_track_1', name: 'Linha Férrea Principal', archetype: 'rail_track', position: { x: 0, y: 0, z: 3.8 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 19.5, y: 0.16, z: 1.8 }, color: '#594c44', source: 'canonical', socketType: 'prop' },
      { id: 'fer_lamp_1', name: 'Poste Sódio Plataforma Oeste', archetype: 'lamp_post', position: { x: -7.5, y: 0, z: 0.8 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 0.5, y: 4.4, z: 0.5 }, color: '#f5b04f', source: 'canonical', socketType: 'light' },
      { id: 'fer_lamp_2', name: 'Poste Sódio Plataforma Leste', archetype: 'lamp_post', position: { x: 7.5, y: 0, z: 0.8 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 0.5, y: 4.4, z: 0.5 }, color: '#f5b04f', source: 'canonical', socketType: 'light' },
      { id: 'fer_bench', name: 'Banco Ferroviário', archetype: 'bench', position: { x: 2.2, y: 0, z: -3.2 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 2.4, y: 0.85, z: 0.65 }, color: '#5c4638', source: 'canonical', socketType: 'prop' },
      { id: 'fer_crates', name: 'Carga Ferroviária', archetype: 'crate_stack', position: { x: 6.4, y: 0, z: -4.2 }, rotation: { x: 0, y: -0.2, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 1.8, y: 1.4, z: 1.5 }, color: '#69523b', source: 'canonical', socketType: 'prop' },
    ],
  },
  {
    mapaId: 'FER_PATIO_MANOBRAS',
    zone: 'Z03',
    zoneLabel: 'Z03 · Paranapiacaba Rail',
    name: 'Pátio de Manobras',
    kitDefault: 'z03_ferrovia_serra',
    defaultScope: 'full_location',
    defaultFraming: 'exterior',
    defaultLighting: 'z03_paranapiacaba_fog',
    envelope: { width: 22, depth: 16, height: 5.0 },
    lore: 'Pátio aberto de desvio de trilhos, vagões enferrujados cobertos de hera e caixas de sinalização manual na cerração.',
    structureNotes: ['Trilhos paralelos de manobra', 'Plataforma de carga lateral', 'Postes de sinalização'],
    undergroundLinks: [],
    wallMat: 'metal',
    floorMat: 'brick_cobble',
    palette: { primary: '#3d4145', secondary: '#5e4334', accent: '#f5b04f', shadow: '#1c2228', fog: '#20272e' },
  },
  {
    mapaId: 'FER_CM7',
    zone: 'Z03',
    zoneLabel: 'Z03 · Paranapiacaba Rail',
    name: 'Casa de Máquinas CM-7',
    kitDefault: 'z03_ferrovia_serra',
    defaultScope: 'full_location',
    defaultFraming: 'interior',
    defaultLighting: 'z03_paranapiacaba_fog',
    envelope: { width: 16, depth: 14, height: 6.0 },
    lore: 'Galpão industrial de tijolo com caldeiras fixas do sistema funicular, fosso de polias e passarela metálica superior.',
    structureNotes: ['Duas unidades de caldeira/turbina', 'Fosso técnico com grades metálicas', 'Painel de válvulas e alavancas'],
    undergroundLinks: ['Z=-1 Túnel de Cabos do Funicular'],
    wallMat: 'brick',
    floorMat: 'metal_grate',
    palette: { primary: '#4a3933', secondary: '#364147', accent: '#e89b3c', shadow: '#181e24', fog: '#20272e' },
  },
  {
    mapaId: 'FER_ALOJ_N3',
    zone: 'Z03',
    zoneLabel: 'Z03 · Paranapiacaba Rail',
    name: 'Alojamento Ferroviário N3',
    kitDefault: 'z03_ferrovia_serra',
    defaultScope: 'sub_area',
    defaultFraming: 'mixed',
    defaultLighting: 'z03_paranapiacaba_fog',
    envelope: { width: 12, depth: 10, height: 3.8 },
    lore: 'Chalé inglês de tábuas pintadas de verde-musgo e telhado de zinco, varanda estreita e dormitórios de operários abandonados.',
    structureNotes: ['Varanda frontal elevada', 'Dormitório e cozinha comunitária', 'Paredes de madeira ripada'],
    undergroundLinks: [],
    wallMat: 'wood',
    floorMat: 'rotten_wood',
    palette: { primary: '#38473f', secondary: '#5c4b3c', accent: '#e8b366', shadow: '#192024', fog: '#20272e' },
  },
  {
    mapaId: 'FER_GALPAO_SINDICATO',
    zone: 'Z03',
    zoneLabel: 'Z03 · Paranapiacaba Rail',
    name: 'Galpão do Sindicato',
    kitDefault: 'z03_ferrovia_serra',
    defaultScope: 'full_location',
    defaultFraming: 'interior',
    defaultLighting: 'z03_paranapiacaba_fog',
    envelope: { width: 16, depth: 12, height: 4.6 },
    lore: 'Galpão de assembleias ferroviárias com palco improvisado, arquivos de greves de 1978 e faixas desbotadas.',
    structureNotes: ['Salão de assembleia com bancos', 'Palco de madeira ao norte', 'Sala de arquivos e mimeógrafo'],
    undergroundLinks: [],
    wallMat: 'brick',
    floorMat: 'concrete',
    palette: { primary: '#4a3d38', secondary: '#3e444a', accent: '#d97e48', shadow: '#1a1f26', fog: '#20272e' },
  },
  {
    mapaId: 'FER_TORRE_VIGIA_RAMAL',
    zone: 'Z03',
    zoneLabel: 'Z03 · Paranapiacaba Rail',
    name: 'Torre de Vigia do Ramal',
    kitDefault: 'z03_ferrovia_serra',
    defaultScope: 'kit_module',
    defaultFraming: 'mixed',
    defaultLighting: 'z03_paranapiacaba_fog',
    envelope: { width: 8, depth: 8, height: 6.2 },
    lore: 'Cabine elevada de controle de chaves ferroviárias com janelas panorâmicas embaçadas, alavancas mecânicas e holofote.',
    structureNotes: ['Base estreita em alvenaria', 'Sala de alavancas envidraçada', 'Escada metálica lateral'],
    undergroundLinks: [],
    wallMat: 'wood',
    floorMat: 'rotten_wood',
    palette: { primary: '#453e38', secondary: '#323c42', accent: '#f5b04f', shadow: '#192026', fog: '#20272e' },
  },

  // Z04 - CATACUMBAS
  {
    mapaId: 'LOC_NE_CATACUMBAS',
    zone: 'Z04',
    zoneLabel: 'Z04 · Catacumbas',
    name: 'Catacumbas de Tapera',
    kitDefault: 'z04_catacumbas',
    defaultScope: 'full_location',
    defaultFraming: 'interior',
    defaultLighting: 'z04_catacumbas_flashlight',
    envelope: { width: 16, depth: 14, height: 3.6 },
    lore: 'Galerias subterrâneas de tijolo encharcado, nichos de ossuário, grades enferrujadas e corredores inundados acessíveis apenas com lanterna.',
    structureNotes: ['Câmara principal abobadada', 'Nichos laterais e grades de ferro', 'Passagens estreitas para Z=-2'],
    undergroundLinks: ['Z=-1 Cemitério Municipal', 'Z=-2 Câmaras Inundadas'],
    wallMat: 'brick',
    floorMat: 'brick_cobble',
    palette: { primary: '#2b2b2c', secondary: '#3d3935', accent: '#8cb8a8', shadow: '#0b0d11', fog: '#090b0f' },
  },
  {
    mapaId: 'CABANA_CACA_NORTE',
    zone: 'Z04',
    zoneLabel: 'Z04 · Catacumbas',
    name: 'Cabana de Caça Norte',
    kitDefault: 'z04_mata_norte',
    defaultScope: 'sub_area',
    defaultFraming: 'mixed',
    defaultLighting: 'z04_catacumbas_flashlight',
    envelope: { width: 10, depth: 9, height: 3.4 },
    lore: 'Cabana rústica de madeira na borda da mata fechada ao nordeste, mapas pregados na parede e alçapão escondido sob tábuas soltas.',
    structureNotes: ['Interior rústico de toras', 'Bancada de mapas e equipamentos', 'Alçapão para túnel secreto'],
    undergroundLinks: ['Z=-1 Túnel de Fuga da Mata'],
    wallMat: 'wood',
    floorMat: 'rotten_wood',
    palette: { primary: '#3d3228', secondary: '#2d3830', accent: '#d99e4e', shadow: '#0d0f12', fog: '#090b0f' },
  },
  {
    mapaId: 'BUNKER_ISOLADO_NE',
    zone: 'Z04',
    zoneLabel: 'Z04 · Catacumbas',
    name: 'Bunker Isolado Nordeste',
    kitDefault: 'z04_bunker',
    defaultScope: 'sub_area',
    defaultFraming: 'interior',
    defaultLighting: 'z04_catacumbas_flashlight',
    envelope: { width: 11, depth: 10, height: 3.2 },
    lore: 'Abrigo de concreto armado dos anos 70 com escotilha circular, gerador diesel silencioso e estação de rádio de ondas curtas.',
    structureNotes: ['Paredes grossas de concreto armado', 'Console de rádio e baterias', 'Escotilha de acesso superior'],
    undergroundLinks: ['Z=-1 Galeria Militar Norte'],
    wallMat: 'concrete',
    floorMat: 'concrete',
    palette: { primary: '#33383a', secondary: '#45473e', accent: '#8fc99a', shadow: '#0b0d11', fog: '#090b0f' },
  },

  // Z05 - USINA ATLÂNTICA SCI-FI
  {
    mapaId: 'LOC_SE_USINA',
    zone: 'Z05',
    zoneLabel: 'Z05 · Usina Atlântica Sci-Fi',
    name: 'Usina Atlântica — Sala de Turbinas & Subnível',
    kitDefault: 'z05_usina_scifi',
    defaultScope: 'full_location',
    defaultFraming: 'mixed',
    defaultLighting: 'z05_usina_scifi_crt',
    envelope: { width: 20, depth: 15, height: 5.8 },
    lore: 'Complexo hidrelétrico brutalista que oculta subníveis militares da ditadura: sala de turbinas colossais, consoles CRT verdes, enfermaria de testes e quarto escuro fotográfico.',
    structureNotes: [
      'Sala principal de turbinas com passarelas metálicas',
      'Bancada de telemetria CRT verde/ciano',
      'Divisória da enfermaria e quarto escuro fotográfico',
      'Escotilha blindada para subníveis militares Z=-1/-2',
    ],
    undergroundLinks: ['Z=-1 Enfermaria & Quarto Escuro', 'Z=-2 Câmara de Contenção Atlântica'],
    wallMat: 'concrete',
    floorMat: 'metal_grate',
    palette: { primary: '#263338', secondary: '#39484d', accent: '#48f097', shadow: '#0d1b20', fog: '#0b181d' },
    customAssets: [
      { id: 'usi_turb_1', name: 'Turbina Hidrelétrica #01', archetype: 'turbine_unit', position: { x: -5.2, y: 0, z: -2.8 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 3.4, y: 3.8, z: 3.4 }, color: '#395259', source: 'canonical', socketType: 'prop' },
      { id: 'usi_turb_2', name: 'Turbina Hidrelétrica #02', archetype: 'turbine_unit', position: { x: 1.4, y: 0, z: -2.8 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 3.4, y: 3.8, z: 3.4 }, color: '#395259', source: 'canonical', socketType: 'prop' },
      { id: 'usi_console', name: 'Console CRT Controle Principal', archetype: 'control_console', position: { x: 6.4, y: 0, z: -3.2 }, rotation: { x: 0, y: -Math.PI / 4, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 3.0, y: 1.75, z: 1.2 }, color: '#27444a', source: 'canonical', socketType: 'trigger' },
      { id: 'usi_crt_lab', name: 'Estação Enfermaria / Quarto Escuro', archetype: 'crt_desk', position: { x: 6.2, y: 0, z: 2.6 }, rotation: { x: 0, y: -Math.PI / 2, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 2.2, y: 1.35, z: 0.9 }, color: '#2c4242', source: 'canonical', socketType: 'light' },
      { id: 'usi_hatch', name: 'Escotilha Subnível Militar (Z=-1)', archetype: 'bunker_hatch', position: { x: -1.8, y: 0, z: 3.5 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 1.8, y: 0.18, z: 1.8 }, color: '#374c52', source: 'canonical', socketType: 'underground_link' },
      { id: 'usi_crates', name: 'Caixas Militares Lacradas', archetype: 'crate_stack', position: { x: -6.8, y: 0, z: 3.2 }, rotation: { x: 0, y: 0.15, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 1.9, y: 1.4, z: 1.4 }, color: '#435247', source: 'canonical', socketType: 'prop' },
    ],
  },

  // CUSTOM FREE MODE
  {
    mapaId: 'CUSTOM_FREE',
    zone: 'CUSTOM',
    zoneLabel: 'Custom · Free Composition',
    name: 'Custom Tapera Location',
    kitDefault: 'custom_kit',
    defaultScope: 'sub_area',
    defaultFraming: 'mixed',
    defaultLighting: 'neutral_daylight',
    envelope: { width: 12, depth: 10, height: 4.0 },
    lore: 'Open sandbox location for prototyping new UUH: As Ruínas de Tapera scenes, modular architectural kits, or custom floorplan uploads.',
    structureNotes: ['Editable W × D × H spatial envelope', 'Custom mapa_id and parent_mapa_id binding', 'Supports Slot A floorplan + Slot B visual mood reference'],
    undergroundLinks: [],
    wallMat: 'concrete',
    floorMat: 'concrete',
    palette: { primary: '#383e48', secondary: '#524b46', accent: '#e89b3c', shadow: '#161b29', fog: '#1b2029' },
  },
];

function buildDefaultAssetsForLocation(seed: LocationSeed): PlacedAsset[] {
  if (seed.customAssets && seed.customAssets.length > 0) {
    return seed.customAssets;
  }
  const { width, depth } = seed.envelope;
  const assets: PlacedAsset[] = [];

  if (seed.mapaId === 'LOC_SW_LANHOUSE') {
    assets.push(
      { id: 'lan_crt_1', name: 'Bancada CRT Fileira A', archetype: 'crt_desk', position: { x: -2.6, y: 0, z: -1.8 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 3.4, y: 1.35, z: 0.9 }, color: '#2b3d54', source: 'canonical', socketType: 'light' },
      { id: 'lan_crt_2', name: 'Bancada CRT Fileira B', archetype: 'crt_desk', position: { x: 2.4, y: 0, z: -1.8 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 3.4, y: 1.35, z: 0.9 }, color: '#2b3d54', source: 'canonical', socketType: 'light' },
      { id: 'lan_counter', name: 'Balcão Atendente', archetype: 'snack_counter', position: { x: -2.4, y: 0, z: 2.2 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 2.8, y: 1.15, z: 1.0 }, color: '#4d414e', source: 'canonical', socketType: 'trigger' },
      { id: 'lan_neon', name: 'Letreiro Corujão 24h', archetype: 'neon_sign', position: { x: 0, y: 2.75, z: -depth / 2 + 0.3 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 3.6, y: 0.75, z: 0.2 }, color: '#36c9d9', source: 'canonical', socketType: 'light' },
    );
    return assets;
  }

  if (seed.mapaId === 'LOC_NW_CEMITERIO') {
    assets.push(
      { id: 'cem_gate', name: 'Portão Ferro Forjado', archetype: 'iron_gate', position: { x: 0, y: 0, z: depth / 2 - 0.4 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 3.4, y: 2.8, z: 0.2 }, color: '#2b313a', source: 'canonical', socketType: 'door' },
      { id: 'cem_tomb_1', name: 'Jazigo Antigo Oeste', archetype: 'tombstone', position: { x: -4.2, y: 0, z: -2.5 }, rotation: { x: 0, y: 0.1, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 1.2, y: 1.8, z: 0.8 }, color: '#4d545c', source: 'canonical', socketType: 'prop' },
      { id: 'cem_tomb_2', name: 'Jazigo Antigo Leste', archetype: 'tombstone', position: { x: 4.0, y: 0, z: -1.8 }, rotation: { x: 0, y: -0.12, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 1.3, y: 2.0, z: 0.85 }, color: '#4a5059', source: 'canonical', socketType: 'prop' },
      { id: 'cem_hatch', name: 'Entrada Cripta (Z=-1)', archetype: 'bunker_hatch', position: { x: 0, y: 0, z: -4.2 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 1.8, y: 0.25, z: 1.8 }, color: '#383f47', source: 'canonical', socketType: 'underground_link' },
      { id: 'cem_lamp', name: 'Poste Alameda Central', archetype: 'lamp_post', position: { x: -2.4, y: 0, z: 3.2 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 0.5, y: 4.1, z: 0.5 }, color: '#8db3d9', source: 'canonical', socketType: 'light' },
    );
    return assets;
  }

  if (seed.zone === 'Z01') {
    assets.push(
      { id: `${seed.mapaId.toLowerCase()}_counter`, name: 'Balcão Principal', archetype: 'bar_counter', position: { x: -width * 0.18, y: 0, z: -depth * 0.22 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 3.4, y: 1.15, z: 1.1 }, color: seed.palette.secondary, source: 'canonical', socketType: 'trigger' },
      { id: `${seed.mapaId.toLowerCase()}_neon`, name: 'Letreiro Neon Fachada', archetype: 'neon_sign', position: { x: 0, y: seed.envelope.height - 0.9, z: -depth / 2 + 0.32 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 4.0, y: 0.8, z: 0.22 }, color: seed.palette.accent, source: 'canonical', socketType: 'light' },
      { id: `${seed.mapaId.toLowerCase()}_crates`, name: 'Caixotes & Suprimentos', archetype: 'crate_stack', position: { x: width * 0.26, y: 0, z: -depth * 0.15 }, rotation: { x: 0, y: 0.2, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 1.6, y: 1.25, z: 1.4 }, color: '#5c4b3b', source: 'canonical', socketType: 'prop' },
      { id: `${seed.mapaId.toLowerCase()}_lamp`, name: 'Poste de Rua Sódio', archetype: 'lamp_post', position: { x: -width * 0.34, y: 0, z: depth * 0.28 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 0.5, y: 4.2, z: 0.5 }, color: '#e89b3c', source: 'canonical', socketType: 'light' },
    );
  } else if (seed.zone === 'Z03') {
    assets.push(
      { id: `${seed.mapaId.toLowerCase()}_rail`, name: 'Trecho de Trilho', archetype: 'rail_track', position: { x: 0, y: 0, z: depth * 0.26 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: width * 0.85, y: 0.16, z: 1.7 }, color: '#594c44', source: 'canonical', socketType: 'prop' },
      { id: `${seed.mapaId.toLowerCase()}_mach`, name: 'Unidade Industrial', archetype: 'turbine_unit', position: { x: -width * 0.2, y: 0, z: -depth * 0.18 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 2.6, y: 2.8, z: 2.6 }, color: '#464d52', source: 'canonical', socketType: 'prop' },
      { id: `${seed.mapaId.toLowerCase()}_lamp`, name: 'Luminária Vapor Sódio', archetype: 'lamp_post', position: { x: width * 0.28, y: 0, z: -depth * 0.12 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 0.5, y: 4.2, z: 0.5 }, color: '#f5b04f', source: 'canonical', socketType: 'light' },
    );
  } else if (seed.zone === 'Z04') {
    assets.push(
      { id: `${seed.mapaId.toLowerCase()}_gate`, name: 'Grade de Galeria', archetype: 'iron_gate', position: { x: -width * 0.18, y: 0, z: -depth * 0.1 }, rotation: { x: 0, y: Math.PI / 2, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 2.6, y: 2.5, z: 0.18 }, color: '#33383d', source: 'canonical', socketType: 'door' },
      { id: `${seed.mapaId.toLowerCase()}_hatch`, name: 'Escotilha Subnível', archetype: 'bunker_hatch', position: { x: 1.4, y: 0, z: 0.8 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 1.6, y: 0.16, z: 1.6 }, color: '#3e444a', source: 'canonical', socketType: 'underground_link' },
      { id: `${seed.mapaId.toLowerCase()}_crates`, name: 'Suprimentos Antigos', archetype: 'crate_stack', position: { x: width * 0.26, y: 0, z: -depth * 0.24 }, rotation: { x: 0, y: -0.2, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 1.5, y: 1.2, z: 1.3 }, color: '#54473a', source: 'canonical', socketType: 'prop' },
    );
  } else {
    assets.push(
      { id: 'custom_console', name: 'Modular Prop Anchor', archetype: 'crate_stack', position: { x: -2.2, y: 0, z: -1.6 }, rotation: { x: 0, y: 0.15, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 1.6, y: 1.2, z: 1.4 }, color: '#5e5043', source: 'canonical', socketType: 'prop' },
      { id: 'custom_bench', name: 'Bench Anchor', archetype: 'bench', position: { x: 2.2, y: 0, z: 1.2 }, rotation: { x: 0, y: -0.25, z: 0 }, scale: { x: 1, y: 1, z: 1 }, dimensions: { x: 2.0, y: 0.85, z: 0.65 }, color: '#4d525c', source: 'canonical', socketType: 'prop' },
    );
  }

  return assets;
}

export const CANONICAL_LOCATIONS: CanonicalLocation[] = SEEDS.map((seed) => ({
  mapaId: seed.mapaId,
  zone: seed.zone,
  zoneLabel: seed.zoneLabel,
  name: seed.name,
  kitDefault: seed.kitDefault,
  defaultScope: seed.defaultScope,
  defaultFraming: seed.defaultFraming,
  defaultLighting: seed.defaultLighting,
  envelope: seed.envelope,
  starterFloors: seed.starterFloors,
  lore: seed.lore,
  structureNotes: seed.structureNotes,
  undergroundLinks: seed.undergroundLinks,
  palette: seed.palette,
  starterWalls:
    seed.customWalls ??
    makeRoomWalls(
      seed.envelope.width,
      seed.envelope.depth,
      seed.envelope.height,
      seed.wallMat,
      seed.defaultFraming,
    ),
  starterZones: seed.customZones ?? [
    {
      id: 'zone_main',
      name: seed.name,
      x: 0,
      z: 0,
      width: seed.envelope.width,
      depth: seed.envelope.depth,
      floorMaterial: seed.floorMat,
    },
  ],
  starterAssets: buildDefaultAssetsForLocation(seed),
}));

export function getCanonicalLocation(mapaId: string): CanonicalLocation | undefined {
  return CANONICAL_LOCATIONS.find((loc) => loc.mapaId === mapaId);
}

export function createBlueprintFromLocation(
  loc: CanonicalLocation,
  overrides?: Partial<{
    sceneId: string;
    scope: SceneScope;
    framing: SceneFraming;
    parentMapaId: string;
    envelope: SceneEnvelope;
  }>,
): SceneBlueprint {
  const safeSceneId =
    overrides?.sceneId ??
    loc.mapaId.toLowerCase().replace(/[^a-z0-9_]/g, '_');
  const envelope = overrides?.envelope ?? { ...loc.envelope };
  const scaleX = envelope.width / loc.envelope.width;
  const scaleZ = envelope.depth / loc.envelope.depth;
  const scaleY = envelope.height / loc.envelope.height;

  const walls = loc.starterWalls.map((w) => ({
    ...w,
    x1: Number((w.x1 * scaleX).toFixed(2)),
    z1: Number((w.z1 * scaleZ).toFixed(2)),
    x2: Number((w.x2 * scaleX).toFixed(2)),
    z2: Number((w.z2 * scaleZ).toFixed(2)),
    height: Number(Math.max(2.4, w.height * scaleY).toFixed(2)),
  }));

  const zones = loc.starterZones.map((z) => ({
    ...z,
    x: Number((z.x * scaleX).toFixed(2)),
    z: Number((z.z * scaleZ).toFixed(2)),
    width: Number((z.width * scaleX).toFixed(2)),
    depth: Number((z.depth * scaleZ).toFixed(2)),
  }));

  const floors: FloorLevelSpec[] =
    loc.starterFloors && loc.starterFloors.length > 0
      ? loc.starterFloors.map((f) => ({
          ...f,
          elevationY: Number((f.elevationY * scaleY).toFixed(2)),
          ceilingHeight: Number(Math.max(2.4, f.ceilingHeight * scaleY).toFixed(2)),
        }))
      : [
          {
            level: 0,
            name: 'Térreo',
            elevationY: 0,
            ceilingHeight: envelope.height,
          },
        ];

  const assets = loc.starterAssets.map((a) => ({
    ...a,
    floorLevel: a.floorLevel ?? 0,
    position: {
      x: Number((a.position.x * scaleX).toFixed(2)),
      y: Number((a.position.y * scaleY).toFixed(2)),
      z: Number((a.position.z * scaleZ).toFixed(2)),
    },
    rotation: { ...a.rotation },
    scale: { ...a.scale },
    dimensions: { ...a.dimensions },
  }));

  return {
    sceneId: safeSceneId,
    mapaId: loc.mapaId,
    parentMapaId: overrides?.parentMapaId,
    kit: loc.kitDefault,
    zone: loc.zone,
    title: loc.name,
    scope: overrides?.scope ?? loc.defaultScope,
    framing: overrides?.framing ?? loc.defaultFraming,
    envelope,
    floors,
    loreSummary: loc.lore,
    undergroundLinks: [...loc.undergroundLinks],
    walls,
    zones,
    assets,
    palette: { ...loc.palette },
    cutawayCeiling: (overrides?.framing ?? loc.defaultFraming) === 'interior',
  };
}
