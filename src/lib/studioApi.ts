import type {
  BlenderExtensionItem,
  BlenderKitProxyItem,
  ExportJobRequest,
  ExportJobStatus,
  FloorLevelSpec,
  GeneratedTextureSet,
  PlacedAsset,
  PolyHavenAssetItem,
  SceneBlueprint,
  SceneFraming,
  SceneScope,
  TextureRecipe,
  WallSegment,
  ZoneArea,
} from '../../shared/types';

const STUDIO_HEADERS = {
  'Content-Type': 'application/json',
  'X-Studio-Client': 'goblin-ui',
};

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed with HTTP ${res.status}`);
  }
  return data;
}

export interface StudioHealthInfo {
  service: string;
  status: string;
  target: string;
  mode: string;
  protected_api_enabled: boolean;
  gemini_configured: boolean;
  plan_b: {
    blender_bin_configured: boolean;
    uuh_tapera_dir_configured: boolean;
    allow_localhost_unauth: boolean;
  };
  mcp_endpoint: string;
  mcp_tools_count: number;
}

export interface AgentKitResponse {
  baseUrl: string;
  authState: {
    isProduction: boolean;
    hasStrongToken: boolean;
    hasAnyToken: boolean;
    allowLocalUnauth: boolean;
    protectedApiEnabled: boolean;
    blenderBinConfigured: boolean;
    uuhTaperaDirConfigured: boolean;
    geminiConfigured: boolean;
  };
  skillMd: string;
  pythonClient: string;
  opencodeJson: string;
}

export interface FloorplanApiResult {
  floors: FloorLevelSpec[];
  walls: WallSegment[];
  zones: ZoneArea[];
  assets: PlacedAsset[];
  palette: SceneBlueprint['palette'];
  loreSummary: string;
  blueprintSvg: string;
}

export async function fetchHealth(): Promise<StudioHealthInfo> {
  const res = await fetch('/api/v1/health');
  return parseJsonOrThrow<StudioHealthInfo>(res);
}

export async function fetchAgentKit(): Promise<AgentKitResponse> {
  const res = await fetch('/api/studio/agent-kit', { headers: STUDIO_HEADERS });
  return parseJsonOrThrow<AgentKitResponse>(res);
}

export async function requestFloorplanAnalysis(payload: {
  mapaId: string;
  scope: SceneScope;
  framing: SceneFraming;
  anchorWidthMeters: number;
  anchorDepthMeters: number;
  ceilingHeightMeters: number;
  floorCount?: number;
  includeBasement?: boolean;
  notes?: string;
  slotAFloorplanDataUrl?: string;
  slotBMoodDataUrl?: string;
}): Promise<FloorplanApiResult> {
  const res = await fetch('/api/studio/floorplan', {
    method: 'POST',
    headers: STUDIO_HEADERS,
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<FloorplanApiResult>(res);
}

export async function requestNoirTextures(payload: {
  prompt?: string;
  zone?: string;
  slotBMoodDataUrl?: string;
  recipeOverride?: TextureRecipe;
}): Promise<GeneratedTextureSet> {
  const res = await fetch('/api/studio/textures/generate', {
    method: 'POST',
    headers: STUDIO_HEADERS,
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<GeneratedTextureSet>(res);
}

export async function searchPolyHaven(query: string): Promise<PolyHavenAssetItem[]> {
  const res = await fetch(`/api/studio/polyhaven/search?q=${encodeURIComponent(query)}`, {
    headers: STUDIO_HEADERS,
  });
  const data = await parseJsonOrThrow<{ items: PolyHavenAssetItem[] }>(res);
  return data.items;
}

export async function fetchBlenderExtensions(query: string): Promise<BlenderExtensionItem[]> {
  const res = await fetch(`/api/studio/blender-extensions?q=${encodeURIComponent(query)}`, {
    headers: STUDIO_HEADERS,
  });
  const data = await parseJsonOrThrow<{ items: BlenderExtensionItem[] }>(res);
  return data.items;
}

export async function fetchBlenderKitProxies(query: string): Promise<BlenderKitProxyItem[]> {
  const res = await fetch(`/api/studio/blenderkit/proxies?q=${encodeURIComponent(query)}`, {
    headers: STUDIO_HEADERS,
  });
  const data = await parseJsonOrThrow<{ items: BlenderKitProxyItem[] }>(res);
  return data.items;
}

export async function requestPackageExport(payload: ExportJobRequest): Promise<ExportJobStatus> {
  const res = await fetch('/api/studio/export', {
    method: 'POST',
    headers: STUDIO_HEADERS,
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<ExportJobStatus>(res);
}

export async function downloadExportZip(jobId: string, sceneId: string): Promise<void> {
  const res = await fetch(`/api/studio/export/${encodeURIComponent(jobId)}/download`, {
    headers: { 'X-Studio-Client': 'goblin-ui' },
  });
  if (!res.ok) {
    throw new Error(`Archive download failed with HTTP ${res.status}`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${sceneId}_uuh_tapera.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Client-side 512x512 toroidal seamless tiling + Sobel normal + calibrated roughness
 * generator for uploaded custom textures (or instant preview adjustments).
 */
export async function processCustomAlbedoToPbrSet(
  imageDataUrl: string,
  options: { baseRoughness: number; wetness: number; toroidalBlend: boolean },
): Promise<{ albedoDataUrl: string; normalDataUrl: string; roughnessDataUrl: string }> {
  const size = 512;
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode uploaded texture image.'));
    el.src = imageDataUrl;
  });

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = size;
  srcCanvas.height = size;
  const srcCtx = srcCanvas.getContext('2d')!;
  srcCtx.drawImage(img, 0, 0, size, size);
  const srcData = srcCtx.getImageData(0, 0, size, size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const albedoCtx = albedoCanvas.getContext('2d')!;
  const outAlbedo = albedoCtx.createImageData(size, size);

  // Toroidal half-offset cross-fade for seamless edge tiling
  const d = srcData.data;
  for (let y = 0; y < size; y += 1) {
    const wy = Math.sin((y / size) * Math.PI);
    for (let x = 0; x < size; x += 1) {
      const wx = Math.sin((x / size) * Math.PI);
      const wCenter = options.toroidalBlend ? Math.pow(wx * wy, 0.75) : 1;
      const sx = (x + size / 2) % size;
      const sy = (y + size / 2) % size;
      const i0 = (y * size + x) * 4;
      const i1 = (sy * size + sx) * 4;
      outAlbedo.data[i0] = Math.round(d[i0] * wCenter + d[i1] * (1 - wCenter));
      outAlbedo.data[i0 + 1] = Math.round(d[i0 + 1] * wCenter + d[i1 + 1] * (1 - wCenter));
      outAlbedo.data[i0 + 2] = Math.round(d[i0 + 2] * wCenter + d[i1 + 2] * (1 - wCenter));
      outAlbedo.data[i0 + 3] = 255;
    }
  }
  albedoCtx.putImageData(outAlbedo, 0, 0);

  // Luminance heightmap for Sobel Normal + Wet Roughness
  const lum = new Float32Array(size * size);
  for (let i = 0; i < size * size; i += 1) {
    const p = i * 4;
    lum[i] = (outAlbedo.data[p] * 0.299 + outAlbedo.data[p + 1] * 0.587 + outAlbedo.data[p + 2] * 0.114) / 255;
  }

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = size;
  normalCanvas.height = size;
  const normalCtx = normalCanvas.getContext('2d')!;
  const outNormal = normalCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;
  const outRough = roughCtx.createImageData(size, size);

  const sample = (x: number, y: number) => lum[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = y * size + x;
      const p = idx * 4;
      const dx =
        sample(x + 1, y - 1) +
        2 * sample(x + 1, y) +
        sample(x + 1, y + 1) -
        (sample(x - 1, y - 1) + 2 * sample(x - 1, y) + sample(x - 1, y + 1));
      const dy =
        sample(x - 1, y + 1) +
        2 * sample(x, y + 1) +
        sample(x + 1, y + 1) -
        (sample(x - 1, y - 1) + 2 * sample(x, y - 1) + sample(x + 1, y - 1));
      let nx = -dx * 2.4;
      let ny = -dy * 2.4;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      outNormal.data[p] = Math.round((nx * 0.5 + 0.5) * 255);
      outNormal.data[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      outNormal.data[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      outNormal.data[p + 3] = 255;

      const wetMask = Math.max(0, Math.min(1, (0.48 - lum[idx]) * 2.4 * options.wetness));
      const rVal = Math.max(
        0.1,
        Math.min(0.96, options.baseRoughness * (1 - wetMask) + 0.14 * wetMask),
      );
      const rb = Math.round(rVal * 255);
      outRough.data[p] = rb;
      outRough.data[p + 1] = rb;
      outRough.data[p + 2] = rb;
      outRough.data[p + 3] = 255;
    }
  }

  normalCtx.putImageData(outNormal, 0, 0);
  roughCtx.putImageData(outRough, 0, 0);

  return {
    albedoDataUrl: albedoCanvas.toDataURL('image/png'),
    normalDataUrl: normalCanvas.toDataURL('image/png'),
    roughnessDataUrl: roughCanvas.toDataURL('image/png'),
  };
}
