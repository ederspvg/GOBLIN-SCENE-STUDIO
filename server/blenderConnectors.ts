import type {
  BlenderExtensionItem,
  BlenderKitProxyItem,
  PolyHavenAssetItem,
} from '../shared/types';
import {
  assertStrictSlug,
  safeFetch,
  sanitizePolyHavenIncludePath,
  validateOutboundUrl,
} from './security';

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

let polyHavenCatalogCache: CacheEntry<PolyHavenAssetItem[]> | null = null;
const polyHavenFilesCache = new Map<string, CacheEntry<PolyHavenGltfBundle>>();
let blenderExtensionsCache: CacheEntry<BlenderExtensionItem[]> | null = null;

export interface PolyHavenGltfBundle {
  assetId: string;
  gltfUrl: string;
  includeMap: Record<string, string>; // sanitized relative path -> validated https://dl.polyhaven.org/... URL
}

export const BLENDERKIT_PROXY_CATALOG: BlenderKitProxyItem[] = [
  {
    assetId: 'bk_br_bus_shelter_01',
    name: 'Brazilian Bus Stop Shelter (Proxy)',
    category: 'urban_decay',
    dimensions: { x: 4.2, y: 2.8, z: 1.8 },
    color: '#4b5563',
    license: 'RF / BlenderKit Local',
    author: 'BlenderKit Library',
    description: 'Weathered steel & corrugated roof shelter for Z01 Rodoviária platforms. Resolved locally via Blender 5.3.',
  },
  {
    assetId: 'bk_vintage_crt_terminal',
    name: '1980s Military CRT Terminal (Proxy)',
    category: 'scifi_retro',
    dimensions: { x: 0.75, y: 1.15, z: 0.65 },
    color: '#2d4a48',
    license: 'CC0 / BlenderKit Local',
    author: 'BlenderKit Library',
    description: 'Heavy steel oscilloscope & green phosphor CRT desk for Z05 Usina or Z01 Lan House.',
  },
  {
    assetId: 'bk_colonial_chandelier',
    name: 'Rusted Colonial Iron Chandelier (Proxy)',
    category: 'colonial_ruin',
    dimensions: { x: 1.5, y: 1.4, z: 1.5 },
    color: '#524338',
    license: 'RF / BlenderKit Local',
    author: 'BlenderKit Library',
    description: 'Oxidized wrought-iron chandelier with wax drips for Z02 Casarão.',
  },
  {
    assetId: 'bk_rail_signal_box',
    name: 'Victorian Rail Signal Lever Frame (Proxy)',
    category: 'paranapiacaba_rail',
    dimensions: { x: 2.4, y: 1.45, z: 0.9 },
    color: '#5c4636',
    license: 'CC0 / BlenderKit Local',
    author: 'BlenderKit Library',
    description: 'Mechanical iron railway switch levers for Z03 Torre de Vigia & Estação Velha.',
  },
  {
    assetId: 'bk_payphone_orelhao',
    name: 'SP Payphone Orelhão (Proxy)',
    category: 'urban_decay',
    dimensions: { x: 0.95, y: 2.2, z: 0.95 },
    color: '#3f6282',
    license: 'RF / BlenderKit Local',
    author: 'BlenderKit Library',
    description: 'Classic São Paulo street payphone shell with graffiti wear for Z01 Osasco Neon.',
  },
  {
    assetId: 'bk_industrial_generator',
    name: 'Diesel Backup Generator (Proxy)',
    category: 'bunker_industrial',
    dimensions: { x: 2.1, y: 1.55, z: 1.15 },
    color: '#465246',
    license: 'CC0 / BlenderKit Local',
    author: 'BlenderKit Library',
    description: 'Heavy diesel generator for Z04 Bunker Isolado NE and Z05 Usina Atlântica.',
  },
  {
    assetId: 'bk_wet_dumpster_metal',
    name: 'Corroded Alley Dumpster (Proxy)',
    category: 'urban_decay',
    dimensions: { x: 1.9, y: 1.35, z: 1.2 },
    color: '#3c4a42',
    license: 'CC0 / BlenderKit Local',
    author: 'BlenderKit Library',
    description: 'Dented street dumpster for Z01 Bares & Beco alleys.',
  },
  {
    assetId: 'bk_catacomb_ossuary_arch',
    name: 'Damp Brick Ossuary Arch (Proxy)',
    category: 'catacombs',
    dimensions: { x: 2.6, y: 2.9, z: 0.85 },
    color: '#453b35',
    license: 'RF / BlenderKit Local',
    author: 'BlenderKit Library',
    description: 'Weathered masonry arch module for Z04 Catacumbas & Cemitério.',
  },
];

export async function searchPolyHavenModels(query: string, limit = 18): Promise<PolyHavenAssetItem[]> {
  const now = Date.now();
  if (!polyHavenCatalogCache || polyHavenCatalogCache.expiresAt < now) {
    const res = await safeFetch('https://api.polyhaven.com/assets?t=models');
    if (!res.ok) {
      throw new Error(`Poly Haven API responded with HTTP ${res.status}`);
    }
    const raw = (await res.json()) as Record<
      string,
      {
        name?: string;
        categories?: string[];
        tags?: string[];
        authors?: Record<string, string>;
        download_count?: number;
        thumbnail_url?: string;
      }
    >;

    const list: PolyHavenAssetItem[] = Object.entries(raw)
      .filter(([id]) => /^[a-z0-9_-]{1,64}$/i.test(id))
      .map(([id, meta]) => ({
        id,
        name: meta.name || id,
        categories: Array.isArray(meta.categories) ? meta.categories : [],
        tags: Array.isArray(meta.tags) ? meta.tags : [],
        license: 'CC0' as const,
        thumbnailUrl:
          meta.thumbnail_url && meta.thumbnail_url.startsWith('https://cdn.polyhaven.com/')
            ? meta.thumbnail_url
            : `https://cdn.polyhaven.com/asset_img/thumbs/${encodeURIComponent(id)}.png?width=256`,
        authors: meta.authors ? Object.keys(meta.authors) : ['Poly Haven'],
        downloadCount: Number(meta.download_count) || 0,
      }))
      .sort((a, b) => b.downloadCount - a.downloadCount);

    polyHavenCatalogCache = {
      expiresAt: now + 10 * 60 * 1000,
      data: list,
    };
  }

  const q = query.trim().toLowerCase();
  const filtered = q
    ? polyHavenCatalogCache.data.filter(
        (item) =>
          item.id.toLowerCase().includes(q) ||
          item.name.toLowerCase().includes(q) ||
          item.categories.some((c) => c.toLowerCase().includes(q)) ||
          item.tags.some((t) => t.toLowerCase().includes(q)),
      )
    : polyHavenCatalogCache.data;

  return filtered.slice(0, Math.max(1, Math.min(40, limit)));
}

export async function getPolyHavenGltfBundle(assetId: string): Promise<PolyHavenGltfBundle> {
  if (!/^[a-z0-9_-]{1,64}$/i.test(assetId)) {
    throw new Error('Invalid Poly Haven asset ID.');
  }
  const now = Date.now();
  const cached = polyHavenFilesCache.get(assetId);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const res = await safeFetch(`https://api.polyhaven.com/files/${encodeURIComponent(assetId)}`);
  if (!res.ok) {
    throw new Error(`Poly Haven /files/${assetId} responded with HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    gltf?: Record<
      string,
      {
        gltf?: {
          url?: string;
          include?: Record<string, { url?: string }>;
        };
      }
    >;
  };

  const tier = json.gltf?.['1k']?.gltf ?? json.gltf?.['2k']?.gltf;
  if (!tier?.url) {
    throw new Error(`No 1K/2K glTF asset available on Poly Haven for "${assetId}".`);
  }

  const validatedGltfUrl = validateOutboundUrl(tier.url).toString();
  const includeMap: Record<string, string> = {};

  if (tier.include && typeof tier.include === 'object') {
    for (const [rawRelPath, fileInfo] of Object.entries(tier.include)) {
      if (!fileInfo?.url) continue;
      const sanitizedRel = sanitizePolyHavenIncludePath(rawRelPath);
      const validatedFileUrl = validateOutboundUrl(fileInfo.url).toString();
      includeMap[sanitizedRel] = validatedFileUrl;
    }
  }

  const bundle: PolyHavenGltfBundle = {
    assetId,
    gltfUrl: validatedGltfUrl,
    includeMap,
  };
  polyHavenFilesCache.set(assetId, { expiresAt: now + 15 * 60 * 1000, data: bundle });
  return bundle;
}

export async function fetchPolyHavenProxyFile(
  assetId: string,
  includePath?: string,
): Promise<{ buffer: Buffer; contentType: string }> {
  const bundle = await getPolyHavenGltfBundle(assetId);
  let targetUrl = bundle.gltfUrl;
  let contentType = 'model/gltf+json';

  if (includePath) {
    const cleanRel = sanitizePolyHavenIncludePath(includePath);
    const matched = bundle.includeMap[cleanRel];
    if (!matched) {
      throw new Error(`Requested include path "${cleanRel}" is not declared in Poly Haven manifest.`);
    }
    targetUrl = matched;
    if (cleanRel.endsWith('.bin')) contentType = 'application/octet-stream';
    else if (cleanRel.endsWith('.png')) contentType = 'image/png';
    else if (cleanRel.endsWith('.jpg') || cleanRel.endsWith('.jpeg')) contentType = 'image/jpeg';
  }

  const upstream = await safeFetch(targetUrl);
  if (!upstream.ok) {
    throw new Error(`Poly Haven download failed with HTTP ${upstream.status}`);
  }
  const arrayBuf = await upstream.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuf),
    contentType: upstream.headers.get('content-type') || contentType,
  };
}

const FEATURED_EXTENSION_SLUGS = new Set([
  'archimesh',
  'looptools',
  'print3d_toolbox',
  'extra_mesh_objects',
  'bool_tool',
  'node_wrangler',
]);

export async function searchBlenderExtensions(query = ''): Promise<BlenderExtensionItem[]> {
  const now = Date.now();
  if (!blenderExtensionsCache || blenderExtensionsCache.expiresAt < now) {
    const res = await safeFetch('https://extensions.blender.org/api/v1/extensions/');
    if (!res.ok) {
      throw new Error(`Blender Extensions API responded with HTTP ${res.status}`);
    }
    const payload = (await res.json()) as {
      data?: Array<{
        id?: string;
        name?: string;
        tagline?: string;
        type?: string;
        version?: string;
        blender_version_min?: string;
        website?: string;
        license?: string[];
      }>;
    };

    const items: BlenderExtensionItem[] = (payload.data ?? [])
      .filter((ext) => ext.type === 'add-on' && typeof ext.id === 'string')
      .map((ext) => {
        const slug = String(ext.id);
        return {
          id: slug,
          slug,
          name: ext.name || slug,
          tagline: ext.tagline || 'Official Blender Extension add-on',
          type: ext.type || 'add-on',
          version: ext.version || '1.0.0',
          blenderVersionMin: ext.blender_version_min || '4.2.0',
          website: ext.website || `https://extensions.blender.org/add-ons/${encodeURIComponent(slug)}/`,
          license: Array.isArray(ext.license) ? ext.license.join(', ') : 'GPL-3.0-or-later',
          featured: FEATURED_EXTENSION_SLUGS.has(slug),
        };
      })
      .sort((a, b) => Number(b.featured) - Number(a.featured) || a.name.localeCompare(b.name));

    blenderExtensionsCache = {
      expiresAt: now + 15 * 60 * 1000,
      data: items,
    };
  }

  const q = query.trim().toLowerCase();
  if (!q) {
    // Lead with archimesh, looptools, print3d_toolbox + architectural modeling tools
    const priority = blenderExtensionsCache.data.filter(
      (e) =>
        e.featured ||
        /arch|mesh|loop|build|room|uv|model|grid|snap|stair|door|window/i.test(
          `${e.slug} ${e.name} ${e.tagline}`,
        ),
    );
    return priority.slice(0, 24);
  }

  return blenderExtensionsCache.data
    .filter((e) =>
      `${e.slug} ${e.name} ${e.tagline}`.toLowerCase().includes(q),
    )
    .slice(0, 24);
}

export function searchBlenderKitProxies(query = ''): BlenderKitProxyItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return BLENDERKIT_PROXY_CATALOG;
  return BLENDERKIT_PROXY_CATALOG.filter((item) =>
    `${item.assetId} ${item.name} ${item.category} ${item.description}`.toLowerCase().includes(q),
  );
}

export function validateBlenderAssetSlug(id: string): string {
  return assertStrictSlug(id.toLowerCase().replace(/-/g, '_'), 'asset_id');
}
