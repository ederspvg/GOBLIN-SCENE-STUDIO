import { useEffect, useState } from 'react';
import {
  Search,
  Plus,
  ExternalLink,
  Trash2,
  ArrowDownToLine,
  Box,
  Wrench,
  Package,
} from 'lucide-react';
import type {
  BlenderExtensionItem,
  BlenderKitProxyItem,
  PlacedAsset,
  PolyHavenAssetItem,
  SceneBlueprint,
} from '../../shared/types';
import {
  fetchBlenderExtensions,
  fetchBlenderKitProxies,
  searchPolyHaven,
} from '../lib/studioApi';

interface AssetsPanelProps {
  blueprint: SceneBlueprint;
  selectedAssetId: string | null;
  activeFloorLevel: number;
  activeFloorElevationY: number;
  onSelectAsset: (id: string | null) => void;
  onAddAsset: (asset: PlacedAsset) => void;
  onRemoveAsset: (id: string) => void;
  onSnapAssetGround: (id: string) => void;
}

type AssetSubTab = 'polyhaven' | 'extensions' | 'blenderkit' | 'scene_list';

export function AssetsPanel({
  blueprint,
  selectedAssetId,
  activeFloorLevel,
  activeFloorElevationY,
  onSelectAsset,
  onAddAsset,
  onRemoveAsset,
  onSnapAssetGround,
}: AssetsPanelProps) {
  const [subTab, setSubTab] = useState<AssetSubTab>('polyhaven');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [polyItems, setPolyItems] = useState<PolyHavenAssetItem[]>([]);
  const [extensions, setExtensions] = useState<BlenderExtensionItem[]>([]);
  const [proxies, setProxies] = useState<BlenderKitProxyItem[]>([]);

  const loadTab = async (tab: AssetSubTab, q: string) => {
    if (tab === 'scene_list') return;
    setLoading(true);
    setErrorMsg(null);
    try {
      if (tab === 'polyhaven') {
        setPolyItems(await searchPolyHaven(q));
      } else if (tab === 'extensions') {
        setExtensions(await fetchBlenderExtensions(q));
      } else if (tab === 'blenderkit') {
        setProxies(await fetchBlenderKitProxies(q));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Asset catalog fetch failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTab(subTab, '');
  }, [subTab]);

  const placePolyHaven = (item: PolyHavenAssetItem) => {
    const jitterX = Number(((Math.random() - 0.5) * Math.min(6, blueprint.envelope.width * 0.5)).toFixed(2));
    const jitterZ = Number(((Math.random() - 0.5) * Math.min(5, blueprint.envelope.depth * 0.5)).toFixed(2));
    const asset: PlacedAsset = {
      id: `ph_${item.id.replace(/[^a-z0-9_]/gi, '').slice(0, 18)}_${Date.now().toString(36).slice(-3)}`,
      name: item.name,
      archetype: 'polyhaven_model',
      floorLevel: activeFloorLevel,
      position: { x: jitterX, y: activeFloorElevationY, z: jitterZ },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      dimensions: { x: 1.2, y: 1.2, z: 1.2 },
      color: '#5a6370',
      source: 'polyhaven',
      assetId: item.id,
      gltfUrl: `/api/studio/polyhaven/gltf/${encodeURIComponent(item.id)}`,
      license: 'CC0',
      author: item.authors.join(', ') || 'Poly Haven',
      needsLocalBlender: false,
      socketType: 'prop',
    };
    onAddAsset(asset);
    onSelectAsset(asset.id);
  };

  const placeBlenderKitProxy = (proxy: BlenderKitProxyItem) => {
    const jitterX = Number(((Math.random() - 0.5) * 4).toFixed(2));
    const jitterZ = Number(((Math.random() - 0.5) * 4).toFixed(2));
    const asset: PlacedAsset = {
      id: `bk_${proxy.assetId.slice(0, 18)}_${Date.now().toString(36).slice(-3)}`,
      name: proxy.name,
      archetype: 'blenderkit_proxy',
      floorLevel: activeFloorLevel,
      position: { x: jitterX, y: activeFloorElevationY, z: jitterZ },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      dimensions: { ...proxy.dimensions },
      color: proxy.color,
      source: 'blenderkit',
      assetId: proxy.assetId,
      license: proxy.license,
      author: proxy.author,
      needsLocalBlender: true,
      socketType: 'prop',
    };
    onAddAsset(asset);
    onSelectAsset(asset.id);
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-base font-semibold text-white">
          Official Blender Asset Connector
        </h2>
        <p className="mt-1 text-xs text-[#9BA3B0]">
          Stream CC0 Poly Haven 1K glTF props, discover Blender extensions, or drop Plan B local proxies.
        </p>
      </div>

      {/* Sub-navigation */}
      <div className="grid grid-cols-4 gap-1 rounded-md bg-[#0B0D11] p-1 border border-white/8">
        {(
          [
            ['polyhaven', 'Poly Haven'],
            ['blenderkit', 'Proxies'],
            ['extensions', 'Extensions'],
            ['scene_list', `Placed (${blueprint.assets.length})`],
          ] as [AssetSubTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setSubTab(id);
              setQuery('');
            }}
            className={`px-1.5 py-1.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap truncate ${
              subTab === id
                ? 'bg-[#222938] text-white'
                : 'text-[#8D96A6] hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab !== 'scene_list' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadTab(subTab, query);
          }}
          className="flex gap-1.5"
        >
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-[#8D96A6] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                subTab === 'polyhaven'
                  ? 'Search CC0 models (chair, barrel, lamp, crate)...'
                  : subTab === 'extensions'
                    ? 'Filter Blender add-ons (archimesh, looptools)...'
                    : 'Filter BlenderKit local proxies...'
              }
              className="w-full rounded-md border border-white/10 bg-[#0B0D11] pl-8 pr-2.5 py-1.5 text-xs text-white placeholder:text-[#667085] focus:border-[#E89B3C] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="rounded-md bg-[#1D2330] border border-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-[#273042]"
          >
            Search
          </button>
        </form>
      )}

      {errorMsg && (
        <div className="rounded border border-red-500/30 bg-red-500/10 px-2.5 py-2 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {loading && (
        <div className="py-8 text-center text-xs text-[#8D96A6]">
          Fetching live catalog through sanitized backend proxy...
        </div>
      )}

      {/* Poly Haven live list */}
      {!loading && subTab === 'polyhaven' && (
        <div className="space-y-2">
          {polyItems.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2.5 rounded-md border border-white/8 bg-[#0B0D11] p-2.5"
            >
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-white truncate">{item.name}</div>
                <div className="mt-0.5 text-[11px] text-[#8D96A6] truncate">
                  CC0 · {item.categories.slice(0, 2).join(' / ') || '3D Model'} · 1K glTF
                </div>
              </div>
              <button
                type="button"
                onClick={() => placePolyHaven(item)}
                className="shrink-0 flex items-center gap-1 rounded bg-[#E89B3C] px-2.5 py-1.5 text-[11px] font-semibold text-[#0B0D11] hover:bg-[#f2a94c]"
              >
                <Plus className="w-3 h-3" />
                Place
              </button>
            </div>
          ))}
          {polyItems.length === 0 && !errorMsg && (
            <p className="text-xs text-[#8D96A6] py-4 text-center">No Poly Haven models matched.</p>
          )}
        </div>
      )}

      {/* BlenderKit / Local Blender 5.3 Proxies */}
      {!loading && subTab === 'blenderkit' && (
        <div className="space-y-2">
          <p className="text-[11px] text-[#9BA3B0]">
            Inserts translucent orange wireframe bounding-box cubes tagged <span className="font-mono-tabular text-[#E89B3C]">needs_local_blender: true</span> (resolved into real meshes locally in Blender 5.3). For instant 3D meshes in the browser, use the <strong className="text-white">Poly Haven</strong> tab.
          </p>
          {proxies.map((proxy) => (
            <div
              key={proxy.assetId}
              className="rounded-md border border-white/8 bg-[#0B0D11] p-2.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Box className="w-3.5 h-3.5 text-[#E89B3C] shrink-0" />
                  <span className="text-xs font-medium text-white truncate">{proxy.name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => placeBlenderKitProxy(proxy)}
                  className="shrink-0 rounded bg-[#1E2533] border border-white/10 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#2A3346]"
                >
                  Place Proxy
                </button>
              </div>
              <p className="text-[11px] text-[#8D96A6] leading-relaxed">{proxy.description}</p>
              <div className="text-[11px] font-mono-tabular text-[#6F7A8C]">
                {proxy.assetId} · {proxy.dimensions.x}×{proxy.dimensions.y}×{proxy.dimensions.z}m · {proxy.license}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Official Blender Extensions Browser */}
      {!loading && subTab === 'extensions' && (
        <div className="space-y-2">
          <p className="text-[11px] text-[#9BA3B0]">
            Live catalog from <span className="font-mono-tabular text-[#C5CBD6]">extensions.blender.org</span> highlighting free modeling tools for Plan B local Blender 5.3.
          </p>
          {extensions.map((ext) => (
            <div
              key={ext.id}
              className="rounded-md border border-white/8 bg-[#0B0D11] p-2.5 space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Wrench className="w-3.5 h-3.5 text-[#9BA3B0] shrink-0" />
                  <span className="text-xs font-medium text-white truncate">{ext.name}</span>
                </div>
                <a
                  href={ext.website}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 text-[#E89B3C] hover:underline flex items-center gap-1 text-[11px]"
                >
                  Open
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <p className="text-[11px] text-[#8D96A6]">{ext.tagline}</p>
              <div className="text-[11px] font-mono-tabular text-[#6F7A8C]">
                {ext.slug} · v{ext.version} · Blender ≥ {ext.blenderVersionMin}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Placed Scene Assets Hierarchy */}
      {subTab === 'scene_list' && (
        <div className="space-y-2">
          {blueprint.assets.map((asset) => {
            const isSelected = asset.id === selectedAssetId;
            return (
              <div
                key={asset.id}
                onClick={() => onSelectAsset(asset.id)}
                className={`rounded-md border p-2.5 cursor-pointer transition-colors ${
                  isSelected
                    ? 'border-[#E89B3C] bg-[#1A1F2B]'
                    : 'border-white/8 bg-[#0B0D11] hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Package className="w-3.5 h-3.5 text-[#9BA3B0] shrink-0" />
                    <span className="text-xs font-medium text-white truncate">{asset.name}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      title="Snap to Floor Elevation"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSnapAssetGround(asset.id);
                      }}
                      className="p-1 rounded text-[#9BA3B0] hover:text-white hover:bg-white/10"
                    >
                      <ArrowDownToLine className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Remove asset"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveAsset(asset.id);
                      }}
                      className="p-1 rounded text-[#9BA3B0] hover:text-red-400 hover:bg-red-500/10"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="mt-1 text-[11px] font-mono-tabular text-[#8D96A6]">
                  {(asset.floorLevel ?? 0) < 0 ? `Z${asset.floorLevel}` : `L${asset.floorLevel ?? 0}`} · ({asset.position.x.toFixed(1)}, {asset.position.y.toFixed(1)}, {asset.position.z.toFixed(1)}) · {asset.source}
                  {asset.needsLocalBlender ? ' · local proxy' : ''}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
