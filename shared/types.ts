export type ZoneId = 'Z01' | 'Z02' | 'Z03' | 'Z04' | 'Z05' | 'CUSTOM';

export type SceneScope =
  | 'full_location'
  | 'sub_area'
  | 'kit_module'
  | 'textures_only';

export type SceneFraming = 'exterior' | 'interior' | 'mixed';

export type LightingPresetId =
  | 'z01_osasco_neon'
  | 'z02_casarao_moonlight'
  | 'z03_paranapiacaba_fog'
  | 'z04_catacumbas_flashlight'
  | 'z05_usina_scifi_crt'
  | 'neutral_daylight';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface FloorLevelSpec {
  level: number; // -2, -1 (basement/sublevel), 0 (ground), 1 (2nd floor/mezzanine), 2 (3rd floor)
  name: string;
  elevationY: number; // floor surface Y in meters
  ceilingHeight: number; // height of this floor in meters
}

export interface WallSegment {
  id: string;
  label: string;
  floorLevel?: number; // defaults to 0
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  height: number;
  thickness: number;
  material: 'concrete' | 'brick' | 'wood' | 'metal' | 'plaster' | 'tile';
  hasDoor?: boolean;
  doorOffset?: number; // 0..1 along wall
  doorWidth?: number;
  doorHeight?: number;
  hasWindow?: boolean;
  windowOffset?: number;
  windowWidth?: number;
  windowSill?: number;
  windowHeight?: number;
}

export interface ZoneArea {
  id: string;
  name: string;
  floorLevel?: number; // defaults to 0
  x: number;
  z: number;
  width: number;
  depth: number;
  floorMaterial: 'wet_asphalt' | 'cracked_tile' | 'rotten_wood' | 'concrete' | 'brick_cobble' | 'metal_grate';
  isOutdoor?: boolean;
}

export type PropArchetype =
  | 'ticket_booth'
  | 'bus_canopy'
  | 'newsstand'
  | 'snack_counter'
  | 'sewer_manhole'
  | 'lamp_post'
  | 'neon_sign'
  | 'crt_desk'
  | 'crate_stack'
  | 'bench'
  | 'iron_gate'
  | 'rail_track'
  | 'turbine_unit'
  | 'control_console'
  | 'bookshelf'
  | 'tombstone'
  | 'bunker_hatch'
  | 'bar_counter'
  | 'stairs'
  | 'motorcycle'
  | 'parking_bay'
  | 'balcony_railing'
  | 'polyhaven_model'
  | 'blenderkit_proxy';

export interface PlacedAsset {
  id: string;
  name: string;
  archetype: PropArchetype;
  floorLevel?: number; // defaults to 0
  position: Vec3;
  rotation: Vec3; // radians
  scale: Vec3;
  dimensions: Vec3; // meters (width, height, depth)
  color: string;
  source: 'canonical' | 'polyhaven' | 'blenderkit' | 'custom';
  assetId?: string;
  gltfUrl?: string;
  license?: string;
  author?: string;
  needsLocalBlender?: boolean;
  socketType?: 'door' | 'light' | 'trigger' | 'underground_link' | 'prop';
}

export interface SceneEnvelope {
  width: number;  // X meters
  depth: number;  // Z meters
  height: number; // Y meters (single-floor height or total height)
}

export interface SceneBlueprint {
  sceneId: string;
  mapaId: string;
  parentMapaId?: string;
  kit: string;
  zone: ZoneId;
  title: string;
  scope: SceneScope;
  framing: SceneFraming;
  envelope: SceneEnvelope;
  floors: FloorLevelSpec[];
  loreSummary: string;
  undergroundLinks: string[];
  walls: WallSegment[];
  zones: ZoneArea[];
  assets: PlacedAsset[];
  palette: {
    primary: string;
    secondary: string;
    accent: string;
    shadow: string;
    fog: string;
  };
  cutawayCeiling: boolean;
}

export interface CanonicalLocation {
  mapaId: string;
  zone: ZoneId;
  zoneLabel: string;
  name: string;
  kitDefault: string;
  defaultScope: SceneScope;
  defaultFraming: SceneFraming;
  defaultLighting: LightingPresetId;
  envelope: SceneEnvelope;
  starterFloors?: FloorLevelSpec[];
  lore: string;
  structureNotes: string[];
  undergroundLinks: string[];
  palette: SceneBlueprint['palette'];
  starterWalls: WallSegment[];
  starterZones: ZoneArea[];
  starterAssets: PlacedAsset[];
}

export interface NoirShaderParams {
  shadowColor: string;
  shadowThreshold: number;
  shadowSmoothness: number; // 0.10 - 0.18 canonical
  rimColor: string;
  rimIntensity: number;
  rimThreshold: number;
  rimSmoothness: number;
  roughnessMultiplier: number;
  specularIntensity: number;
  outlineWidth: number; // 0.0015 - 0.004 canonical
  outlineColor: string;
  inkHatchStrength: number;
  wetPuddleStrength: number;
}

export interface LightingPreset {
  id: LightingPresetId;
  name: string;
  zoneTag: string;
  description: string;
  backgroundHex: string;
  fogHex: string;
  fogDensity: number;
  keyColor: string;
  keyIntensity: number;
  keyPosition: Vec3;
  fillSkyColor: string;
  fillGroundColor: string;
  fillIntensity: number;
  rimColor: string;
  rimIntensity: number;
  rimPosition: Vec3;
  pointLightColor: string;
  pointLightIntensity: number;
  pointLightPosition: Vec3;
  pointLightDistance: number;
  spotlightCone?: boolean;
  shaderOverrides: Partial<NoirShaderParams>;
}

export interface TextureRecipe {
  id: string;
  name: string;
  prompt: string;
  surfaceType: 'plaster' | 'wet_asphalt' | 'brick' | 'concrete' | 'rotten_wood' | 'rust_metal' | 'ceramic_tile';
  baseColor: string;
  secondaryColor: string;
  inkColor: string;
  accentColor: string;
  baseRoughness: number; // 0.75-0.95 matte plaster/wood, or lower for wet
  wetness: number; // 0..1 Stray puddles
  inkDensity: number; // 0..1 graphic-novel brushwork
  crackDensity: number; // 0..1 decay
  tileScale: number; // 2..10
  seed: number;
}

export interface GeneratedTextureSet {
  recipe: TextureRecipe;
  albedoDataUrl: string;
  normalDataUrl: string;
  roughnessDataUrl: string;
  seamless: boolean;
  resolution: number;
}

export interface PolyHavenAssetItem {
  id: string;
  name: string;
  categories: string[];
  tags: string[];
  license: 'CC0';
  thumbnailUrl: string;
  authors: string[];
  downloadCount: number;
}

export interface BlenderExtensionItem {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  type: string;
  version: string;
  blenderVersionMin: string;
  website: string;
  license: string;
  featured: boolean;
}

export interface BlenderKitProxyItem {
  assetId: string;
  name: string;
  category: string;
  dimensions: Vec3;
  color: string;
  license: string;
  author: string;
  description: string;
}

export interface ExportJobRequest {
  blueprint: SceneBlueprint;
  shader: NoirShaderParams;
  lightingPreset: LightingPresetId;
  textureRecipe: TextureRecipe;
  texturesBase64?: {
    albedo?: string;
    normal?: string;
    roughness?: string;
  };
  runLocalBlender?: boolean;
  writeLocalTapera?: boolean;
}

export interface ExportJobStatus {
  jobId: string;
  sceneId: string;
  mapaId: string;
  kit: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  createdAt: string;
  completedAt?: string;
  fileCount: number;
  zipSizeBytes: number;
  files: string[];
  manifest?: Record<string, unknown>;
  cenaMdPreview?: string;
  localWritePath?: string;
  localBlenderRan?: boolean;
  localBlenderLog?: string;
  error?: string;
}
