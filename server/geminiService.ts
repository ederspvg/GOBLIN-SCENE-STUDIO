import { GoogleGenAI } from '@google/genai';
import type {
  FloorLevelSpec,
  PlacedAsset,
  SceneBlueprint,
  SceneFraming,
  SceneScope,
  TextureRecipe,
  WallSegment,
  ZoneArea,
} from '../shared/types';
import { getCanonicalLocation } from '../shared/locations';

let cachedAi: GoogleGenAI | null = null;
let cachedApiKey = '';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Set it in Settings > Secrets or your local .env file.',
    );
  }
  if (!cachedAi || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
  }
  return cachedAi;
}

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) {
    throw new Error('Image must be a valid PNG, JPEG, or WebP base64 data URL.');
  }
  return { mimeType: match[1], base64: match[2] };
}

export interface FloorplanAnalysisInput {
  mapaId: string;
  scope: SceneScope;
  framing: SceneFraming;
  anchorWidthMeters: number;
  anchorDepthMeters: number;
  ceilingHeightMeters: number;
  floorCount?: number; // 1..3 above-ground floors
  includeBasement?: boolean; // adds Z=-1 sublevel
  notes?: string;
  slotAFloorplanDataUrl?: string;
  slotBMoodDataUrl?: string;
}

export interface AnalyzedBlueprintResult {
  floors: FloorLevelSpec[];
  walls: WallSegment[];
  zones: ZoneArea[];
  assets: PlacedAsset[];
  palette: SceneBlueprint['palette'];
  loreSummary: string;
  blueprintSvg: string;
}

function buildBlueprintSvg(
  title: string,
  width: number,
  depth: number,
  floors: FloorLevelSpec[],
  walls: WallSegment[],
  zones: ZoneArea[],
  assets: PlacedAsset[],
): string {
  const orderedFloors = [...floors].sort((a, b) => a.level - b.level);
  const panelSize = 512;
  const cols = orderedFloors.length > 1 ? Math.min(2, orderedFloors.length) : 1;
  const rows = Math.ceil(orderedFloors.length / cols);
  const svgW = panelSize * cols;
  const svgH = panelSize * rows;
  const pad = 44;
  const innerW = panelSize - pad * 2;
  const innerH = panelSize - pad * 2;
  const scale = Math.min(innerW / Math.max(width, 4), innerH / Math.max(depth, 4));

  const escapeXml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const panels = orderedFloors.map((fl, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const ox = col * panelSize;
    const oy = row * panelSize;
    const cx = ox + panelSize / 2;
    const cy = oy + panelSize / 2;
    const toX = (x: number) => cx + x * scale;
    const toY = (z: number) => cy + z * scale;

    const flZones = zones.filter((z) => (z.floorLevel ?? 0) === fl.level);
    const flWalls = walls.filter((w) => (w.floorLevel ?? 0) === fl.level);
    const flAssets = assets.filter((a) => (a.floorLevel ?? 0) === fl.level);

    const gridLines: string[] = [];
    for (let i = -Math.ceil(width / 2); i <= Math.ceil(width / 2); i += 1) {
      const gx = toX(i);
      gridLines.push(
        `<line x1="${gx.toFixed(1)}" y1="${oy + pad}" x2="${gx.toFixed(1)}" y2="${oy + panelSize - pad}" stroke="#1f2f46" stroke-width="${i === 0 ? 1.1 : 0.5}" />`,
      );
    }
    for (let j = -Math.ceil(depth / 2); j <= Math.ceil(depth / 2); j += 1) {
      const gy = toY(j);
      gridLines.push(
        `<line x1="${ox + pad}" y1="${gy.toFixed(1)}" x2="${ox + panelSize - pad}" y2="${gy.toFixed(1)}" stroke="#1f2f46" stroke-width="${j === 0 ? 1.1 : 0.5}" />`,
      );
    }

    const zoneRects = flZones.map((z) => {
      const rx = toX(z.x - z.width / 2);
      const ry = toY(z.z - z.depth / 2);
      const rw = z.width * scale;
      const rh = z.depth * scale;
      const fill = z.isOutdoor ? 'rgba(96,181,212,0.08)' : 'rgba(232,155,60,0.08)';
      return `<g>
        <rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="${fill}" stroke="#395273" stroke-dasharray="4 3" stroke-width="1" />
        <text x="${(rx + rw / 2).toFixed(1)}" y="${(ry + 16).toFixed(1)}" fill="#8aa8cc" font-family="monospace" font-size="9" text-anchor="middle">${escapeXml(z.name)}</text>
      </g>`;
    });

    const wallEls = flWalls.map((w) => {
      const x1 = toX(w.x1);
      const y1 = toY(w.z1);
      const x2 = toX(w.x2);
      const y2 = toY(w.z2);
      const sw = Math.max(3, w.thickness * scale);
      let openings = '';
      if (w.hasDoor) {
        const t = w.doorOffset ?? 0.5;
        const dx = x1 + (x2 - x1) * t;
        const dy = y1 + (y2 - y1) * t;
        const r = ((w.doorWidth ?? 1.2) * scale) / 2;
        openings += `<circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="${r.toFixed(1)}" fill="#0c1524" stroke="#e89b3c" stroke-width="1.4" stroke-dasharray="3 2" />`;
      }
      if (w.hasWindow) {
        const t = w.windowOffset ?? 0.5;
        const wx = x1 + (x2 - x1) * t;
        const wy = y1 + (y2 - y1) * t;
        openings += `<rect x="${(wx - 6).toFixed(1)}" y="${(wy - 6).toFixed(1)}" width="12" height="12" fill="#0c1524" stroke="#56c8e8" stroke-width="1.5" />`;
      }
      return `<g>
        <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#dce8f8" stroke-width="${sw.toFixed(1)}" stroke-linecap="square" />
        ${openings}
      </g>`;
    });

    const propEls = flAssets.map((a) => {
      const ax = toX(a.position.x);
      const ay = toY(a.position.z);
      const pw = Math.max(8, a.dimensions.x * scale);
      const pd = Math.max(8, a.dimensions.z * scale);
      const stroke =
        a.archetype === 'stairs'
          ? '#48f097'
          : a.socketType === 'underground_link'
            ? '#e94f8a'
            : a.socketType === 'light'
              ? '#e89b3c'
              : '#60b5d4';
      return `<g>
        <rect x="${(ax - pw / 2).toFixed(1)}" y="${(ay - pd / 2).toFixed(1)}" width="${pw.toFixed(1)}" height="${pd.toFixed(1)}" fill="rgba(96,181,212,0.14)" stroke="${stroke}" stroke-width="1.3" />
        <circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="2.2" fill="${stroke}" />
        <text x="${ax.toFixed(1)}" y="${(ay + pd / 2 + 10).toFixed(1)}" fill="#c5d4e8" font-family="monospace" font-size="8" text-anchor="middle">${escapeXml(a.name.slice(0, 18))}</text>
      </g>`;
    });

    const levelTag = fl.level < 0 ? `Z=${fl.level}` : `L${fl.level}`;
    return `<g>
      <rect x="${ox + 10}" y="${oy + 10}" width="${panelSize - 20}" height="${panelSize - 20}" fill="#0c1524" stroke="#2c4466" stroke-width="1.2" />
      ${gridLines.join('\n      ')}
      ${zoneRects.join('\n      ')}
      ${wallEls.join('\n      ')}
      ${propEls.join('\n      ')}
      <text x="${ox + 20}" y="${oy + 28}" fill="#e89b3c" font-family="monospace" font-size="11" font-weight="bold">${levelTag} · ${escapeXml(fl.name.slice(0, 28))}</text>
      <text x="${ox + panelSize - 20}" y="${oy + 28}" fill="#8aa8cc" font-family="monospace" font-size="10" text-anchor="end">Y=${fl.elevationY.toFixed(1)}m · ${width.toFixed(0)}×${depth.toFixed(0)}m</text>
      <text x="${ox + 20}" y="${oy + panelSize - 18}" fill="#6c89ad" font-family="monospace" font-size="9">${escapeXml(title.slice(0, 32))} · 1 GRID = 1.0m</text>
    </g>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}">
  <rect width="${svgW}" height="${svgH}" fill="#080e18" />
  ${panels.join('\n  ')}
</svg>`;
}

export async function generateOrAnalyzeFloorplan(
  input: FloorplanAnalysisInput,
): Promise<AnalyzedBlueprintResult> {
  const ai = getAiClient();
  const canonical = getCanonicalLocation(input.mapaId);
  const w = Math.max(4, Math.min(40, Number(input.anchorWidthMeters) || 14));
  const d = Math.max(4, Math.min(40, Number(input.anchorDepthMeters) || 12));
  const h = Math.max(2.6, Math.min(8, Number(input.ceilingHeightMeters) || 3.6));

  // Detect multi-level intent either from explicit controls or natural language prompt
  const notesLower = (input.notes ?? '').toLowerCase();
  let requestedFloors = Math.max(1, Math.min(3, Math.round(Number(input.floorCount) || 1)));
  if (requestedFloors === 1) {
    if (/(3|tr[eê]s)\s*(andares|pisos|n[ií]veis|floors|stories)/i.test(notesLower)) {
      requestedFloors = 3;
    } else if (/(2|dois|duas|segundo|2º|mezanino|mezzanine|sobrado|two[\s-]*story)/i.test(notesLower)) {
      requestedFloors = 2;
    }
  }
  const wantBasement =
    Boolean(input.includeBasement) ||
    /(por[aã]o|subsolo|subn[ií]vel|basement|z=-1|catacumba|bunker)/i.test(notesLower);

  const allowedLevels: number[] = [];
  if (wantBasement) allowedLevels.push(-1);
  for (let lv = 0; lv < requestedFloors; lv += 1) allowedLevels.push(lv);

  const systemInstruction = `You are a canonical architectural level-design director for the noir detective game "UUH: As Ruínas de Tapera" (Godot 4.8).
Art direction: Semi-realistic Graphic Novel / Stylized Noir ("The Wolf Among Us" + "Arcane" ink brushwork + "Stray" wet neon urban decay adapted to Osasco-SP neon & Paranapiacaba foggy ruins).
You support TRUE MULTI-LEVEL architecture:
- Allowed floor levels for this request: [${allowedLevels.join(', ')}] (level 0 = ground at elevationY=0, level 1 = 2nd floor at elevationY=${h.toFixed(2)}, level 2 = 3rd floor at elevationY=${(h * 2).toFixed(2)}, level -1 = basement at elevationY=${(-h).toFixed(2)}).
- Return strict JSON describing walls, zones, and props for EVERY requested floor level, centered around (0, 0) in XZ meters within X in [-${(w / 2).toFixed(1)}, ${(w / 2).toFixed(1)}] and Z in [-${(d / 2).toFixed(1)}, ${(d / 2).toFixed(1)}].
- IMPORTANT FOR MIXED INDOOR + OUTDOOR MULTI-STORY SCENES (e.g. a 2-story bar + outdoor motorcycle parking):
  * Put outdoor zones (like motorcycle parking, street, courtyard) ONLY on level 0 with "isOutdoor": true.
  * Put upper-floor zones (level 1, 2) ONLY over the indoor building footprint so the outdoor parking stays open-air!
  * ALWAYS place a "stairs" prop on level 0 (and level 1 if 3 floors) connecting to the floor above, with dimY equal to the floor ceilingHeight (${h.toFixed(1)}m).
  * Use "balcony_railing" along open mezzanine/balcony edges on upper floors.
  * Use "parking_bay" and "motorcycle" props when parking/motorcycles are requested.
- Asset "y" is the local height above its own floorLevel slab (0 for grounded objects; ~2.8-3.4 for high-mounted neon_sign).`;

  const promptText = `Target location: ${input.mapaId} (${canonical?.name ?? 'Custom Location'})
Zone: ${canonical?.zoneLabel ?? 'Custom'}
Scope: ${input.scope} | Framing: ${input.framing}
Real-world envelope: Width ${w}m (X), Depth ${d}m (Z), Floor-to-ceiling Height ${h}m (Y).
Requested floor levels: [${allowedLevels.join(', ')}] (${requestedFloors} above-ground floor(s)${wantBasement ? ' + basement Z=-1' : ''}).
Canonical lore: ${canonical?.lore ?? 'Custom Tapera scenario'}
Canonical notes: ${(canonical?.structureNotes ?? []).join('; ')}
Director instructions: ${input.notes?.trim() || 'Generate an atmospheric, playable, structurally coherent multi-level floorplan with clear landmarks and sockets.'}
${input.slotAFloorplanDataUrl ? 'Slot A floorplan sketch is attached — extract its wall segments, doors, windows, internal zones, and prop anchors faithfully scaled to the anchor width.' : 'No floorplan uploaded — design a crisp architectural top-down floorplan from scratch across all requested levels.'}
${input.slotBMoodDataUrl ? 'Slot B visual/mood reference is attached — derive the scene color palette (primary, secondary, accent, shadow, fog hex colors) and material decay notes from it.' : ''}`;

  const inputBlocks: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; mime_type: string; data: string }
  > = [];

  if (input.slotAFloorplanDataUrl) {
    const parsedA = parseDataUrl(input.slotAFloorplanDataUrl);
    inputBlocks.push({ type: 'image', mime_type: parsedA.mimeType, data: parsedA.base64 });
  }
  if (input.slotBMoodDataUrl) {
    const parsedB = parseDataUrl(input.slotBMoodDataUrl);
    inputBlocks.push({ type: 'image', mime_type: parsedB.mimeType, data: parsedB.base64 });
  }
  inputBlocks.push({ type: 'text', text: promptText });

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input: inputBlocks,
    store: false,
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          loreSummary: { type: 'string' },
          palette: {
            type: 'object',
            properties: {
              primary: { type: 'string' },
              secondary: { type: 'string' },
              accent: { type: 'string' },
              shadow: { type: 'string' },
              fog: { type: 'string' },
            },
            required: ['primary', 'secondary', 'accent', 'shadow', 'fog'],
          },
          floors: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                level: { type: 'integer' },
                name: { type: 'string' },
                ceilingHeight: { type: 'number' },
              },
              required: ['level', 'name', 'ceilingHeight'],
            },
          },
          walls: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                label: { type: 'string' },
                floorLevel: { type: 'integer' },
                x1: { type: 'number' },
                z1: { type: 'number' },
                x2: { type: 'number' },
                z2: { type: 'number' },
                height: { type: 'number' },
                thickness: { type: 'number' },
                material: {
                  type: 'string',
                  enum: ['concrete', 'brick', 'wood', 'metal', 'plaster', 'tile'],
                },
                hasDoor: { type: 'boolean' },
                doorOffset: { type: 'number' },
                doorWidth: { type: 'number' },
                doorHeight: { type: 'number' },
                hasWindow: { type: 'boolean' },
                windowOffset: { type: 'number' },
                windowWidth: { type: 'number' },
                windowSill: { type: 'number' },
                windowHeight: { type: 'number' },
              },
              required: ['id', 'label', 'floorLevel', 'x1', 'z1', 'x2', 'z2', 'height', 'thickness', 'material'],
            },
          },
          zones: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                floorLevel: { type: 'integer' },
                x: { type: 'number' },
                z: { type: 'number' },
                width: { type: 'number' },
                depth: { type: 'number' },
                floorMaterial: {
                  type: 'string',
                  enum: ['wet_asphalt', 'cracked_tile', 'rotten_wood', 'concrete', 'brick_cobble', 'metal_grate'],
                },
                isOutdoor: { type: 'boolean' },
              },
              required: ['id', 'name', 'floorLevel', 'x', 'z', 'width', 'depth', 'floorMaterial'],
            },
          },
          assets: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                floorLevel: { type: 'integer' },
                archetype: {
                  type: 'string',
                  enum: [
                    'ticket_booth',
                    'bus_canopy',
                    'newsstand',
                    'snack_counter',
                    'sewer_manhole',
                    'lamp_post',
                    'neon_sign',
                    'crt_desk',
                    'crate_stack',
                    'bench',
                    'iron_gate',
                    'rail_track',
                    'turbine_unit',
                    'control_console',
                    'bookshelf',
                    'tombstone',
                    'bunker_hatch',
                    'bar_counter',
                    'stairs',
                    'motorcycle',
                    'parking_bay',
                    'balcony_railing',
                  ],
                },
                x: { type: 'number' },
                y: { type: 'number' },
                z: { type: 'number' },
                rotY: { type: 'number' },
                dimX: { type: 'number' },
                dimY: { type: 'number' },
                dimZ: { type: 'number' },
                color: { type: 'string' },
                socketType: {
                  type: 'string',
                  enum: ['door', 'light', 'trigger', 'underground_link', 'prop'],
                },
              },
              required: ['id', 'name', 'floorLevel', 'archetype', 'x', 'y', 'z', 'dimX', 'dimY', 'dimZ', 'color'],
            },
          },
        },
        required: ['loreSummary', 'palette', 'floors', 'walls', 'zones', 'assets'],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response while analyzing the floorplan.');
  }

  const parsed = JSON.parse(rawText) as {
    loreSummary: string;
    palette: SceneBlueprint['palette'];
    floors: Array<{ level: number; name: string; ceilingHeight: number }>;
    walls: WallSegment[];
    zones: ZoneArea[];
    assets: Array<{
      id: string;
      name: string;
      floorLevel?: number;
      archetype: PlacedAsset['archetype'];
      x: number;
      y: number;
      z: number;
      rotY?: number;
      dimX: number;
      dimY: number;
      dimZ: number;
      color: string;
      socketType?: PlacedAsset['socketType'];
    }>;
  };

  // Build deterministic normalized floor stack with exact Y elevations
  const floorMap = new Map<number, FloorLevelSpec>();
  for (const lv of allowedLevels) {
    const aiFl = (parsed.floors ?? []).find((f) => Math.round(Number(f.level)) === lv);
    const ch = Math.max(2.6, Math.min(6.5, Number(aiFl?.ceilingHeight) || h));
    floorMap.set(lv, {
      level: lv,
      name:
        aiFl?.name ||
        (lv === -1 ? 'Porão / Subsolo (Z=-1)' : lv === 0 ? 'Térreo' : `${lv + 1}º Andar`),
      elevationY: 0,
      ceilingHeight: Number(ch.toFixed(2)),
    });
  }
  const sortedFloors = Array.from(floorMap.values()).sort((a, b) => a.level - b.level);
  // Compute elevationY anchored at level 0 = 0.0m
  let upY = 0;
  for (const fl of sortedFloors.filter((f) => f.level >= 0)) {
    fl.elevationY = Number(upY.toFixed(2));
    upY += fl.ceilingHeight;
  }
  let downY = 0;
  for (const fl of sortedFloors.filter((f) => f.level < 0).reverse()) {
    downY -= fl.ceilingHeight;
    fl.elevationY = Number(downY.toFixed(2));
  }

  const getFloorSpec = (lv: number | undefined): FloorLevelSpec => {
    const key = Math.round(Number(lv ?? 0));
    return floorMap.get(key) ?? floorMap.get(0) ?? sortedFloors[0];
  };

  const clampX = (v: number) => Math.max(-w / 2, Math.min(w / 2, Number(v) || 0));
  const clampZ = (v: number) => Math.max(-d / 2, Math.min(d / 2, Number(v) || 0));

  const walls: WallSegment[] = (parsed.walls ?? []).slice(0, 36).map((wall, idx) => {
    const fl = getFloorSpec(wall.floorLevel);
    return {
      id: `w_l${fl.level}_${idx}_${wall.id.replace(/[^a-z0-9_]/gi, '').slice(0, 14) || 'seg'}`,
      label: wall.label || `Wall ${idx + 1}`,
      floorLevel: fl.level,
      x1: clampX(wall.x1),
      z1: clampZ(wall.z1),
      x2: clampX(wall.x2),
      z2: clampZ(wall.z2),
      height: Math.max(2.2, Math.min(fl.ceilingHeight, Number(wall.height) || fl.ceilingHeight)),
      thickness: Math.max(0.16, Math.min(0.5, Number(wall.thickness) || 0.28)),
      material: wall.material || 'concrete',
      hasDoor: Boolean(wall.hasDoor),
      doorOffset: Math.max(0.15, Math.min(0.85, Number(wall.doorOffset ?? 0.5))),
      doorWidth: Math.max(0.9, Math.min(3.5, Number(wall.doorWidth ?? 1.3))),
      doorHeight: Math.max(2.0, Math.min(fl.ceilingHeight - 0.25, Number(wall.doorHeight ?? 2.35))),
      hasWindow: Boolean(wall.hasWindow),
      windowOffset: Math.max(0.15, Math.min(0.85, Number(wall.windowOffset ?? 0.5))),
      windowWidth: Math.max(0.8, Math.min(4.0, Number(wall.windowWidth ?? 1.8))),
      windowSill: Math.max(0.7, Math.min(1.6, Number(wall.windowSill ?? 1.05))),
      windowHeight: Math.max(0.7, Math.min(2.2, Number(wall.windowHeight ?? 1.35))),
    };
  });

  const zones: ZoneArea[] = (parsed.zones ?? []).slice(0, 16).map((zone, idx) => {
    const fl = getFloorSpec(zone.floorLevel);
    return {
      id: `z_l${fl.level}_${idx}_${zone.id.replace(/[^a-z0-9_]/gi, '').slice(0, 12) || 'area'}`,
      name: zone.name || `Zone ${idx + 1}`,
      floorLevel: fl.level,
      x: clampX(zone.x),
      z: clampZ(zone.z),
      width: Math.max(2, Math.min(w, Number(zone.width) || w * 0.6)),
      depth: Math.max(2, Math.min(d, Number(zone.depth) || d * 0.6)),
      floorMaterial: zone.floorMaterial || 'concrete',
      isOutdoor: fl.level === 0 ? Boolean(zone.isOutdoor) : false,
    };
  });

  const assets: PlacedAsset[] = (parsed.assets ?? []).slice(0, 32).map((a, idx) => {
    const fl = getFloorSpec(a.floorLevel);
    const localY =
      a.archetype === 'neon_sign'
        ? Math.max(2.2, Math.min(fl.ceilingHeight - 0.3, Number(a.y) || 2.9))
        : 0;
    return {
      id: `ai_l${fl.level}_${idx}_${a.id.replace(/[^a-z0-9_]/gi, '').slice(0, 12) || 'item'}`,
      name: a.name || `Prop ${idx + 1}`,
      archetype: a.archetype || 'crate_stack',
      floorLevel: fl.level,
      position: {
        x: clampX(a.x),
        y: Number((fl.elevationY + localY).toFixed(2)),
        z: clampZ(a.z),
      },
      rotation: { x: 0, y: Number(a.rotY) || 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      dimensions: {
        x: Math.max(0.4, Math.min(14, Number(a.dimX) || 1.5)),
        y:
          a.archetype === 'stairs'
            ? fl.ceilingHeight
            : Math.max(0.08, Math.min(6, Number(a.dimY) || 1.2)),
        z: Math.max(0.12, Math.min(10, Number(a.dimZ) || 1.2)),
      },
      color: /^#[0-9a-fA-F]{6}$/.test(a.color) ? a.color : '#4d5463',
      source: 'canonical',
      socketType: a.socketType || 'prop',
    };
  });

  const blueprintSvg = buildBlueprintSvg(
    canonical?.name ?? input.mapaId,
    w,
    d,
    sortedFloors,
    walls,
    zones,
    assets,
  );

  return {
    floors: sortedFloors,
    walls,
    zones,
    assets,
    palette: parsed.palette,
    loreSummary: parsed.loreSummary,
    blueprintSvg,
  };
}

export async function synthesizeNoirTextureRecipe(params: {
  prompt: string;
  zone: string;
  slotBMoodDataUrl?: string;
}): Promise<TextureRecipe> {
  const ai = getAiClient();
  const inputBlocks: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; mime_type: string; data: string }
  > = [];

  if (params.slotBMoodDataUrl) {
    const parsed = parseDataUrl(params.slotBMoodDataUrl);
    inputBlocks.push({ type: 'image', mime_type: parsed.mimeType, data: parsed.base64 });
  }

  inputBlocks.push({
    type: 'text',
    text: `Design a 512x512 flat-lit hand-inked graphic-novel noir seamless texture recipe for UUH: As Ruínas de Tapera (Zone ${params.zone}).
User prompt: ${params.prompt}
Style constraints: Semi-realistic Graphic Novel ("The Wolf Among Us" + "Arcane" ink brushwork + "Stray" wet neon puddles).
Plaster/wood matte surfaces should have baseRoughness 0.78-0.94; wet asphalt/puddles can set wetness 0.5-0.85.`,
  });

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: inputBlocks,
    store: false,
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          surfaceType: {
            type: 'string',
            enum: [
              'plaster',
              'wet_asphalt',
              'brick',
              'concrete',
              'rotten_wood',
              'rust_metal',
              'ceramic_tile',
            ],
          },
          baseColor: { type: 'string' },
          secondaryColor: { type: 'string' },
          inkColor: { type: 'string' },
          accentColor: { type: 'string' },
          baseRoughness: { type: 'number' },
          wetness: { type: 'number' },
          inkDensity: { type: 'number' },
          crackDensity: { type: 'number' },
          tileScale: { type: 'integer' },
        },
        required: [
          'name',
          'surfaceType',
          'baseColor',
          'secondaryColor',
          'inkColor',
          'accentColor',
          'baseRoughness',
          'wetness',
          'inkDensity',
          'crackDensity',
          'tileScale',
        ],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response while synthesizing the noir texture recipe.');
  }

  const data = JSON.parse(rawText) as Omit<TextureRecipe, 'id' | 'prompt' | 'seed'>;
  const safeHex = (val: string, fallback: string) =>
    /^#[0-9a-fA-F]{6}$/.test(val) ? val : fallback;

  return {
    id: `tex_${Date.now().toString(36)}`,
    name: data.name || 'Noir Surface',
    prompt: params.prompt,
    surfaceType: data.surfaceType || 'concrete',
    baseColor: safeHex(data.baseColor, '#3f444f'),
    secondaryColor: safeHex(data.secondaryColor, '#2c3038'),
    inkColor: safeHex(data.inkColor, '#0d1017'),
    accentColor: safeHex(data.accentColor, '#d98a3c'),
    baseRoughness: Math.max(0.35, Math.min(0.96, Number(data.baseRoughness) || 0.84)),
    wetness: Math.max(0, Math.min(1, Number(data.wetness) || 0.35)),
    inkDensity: Math.max(0.1, Math.min(1, Number(data.inkDensity) || 0.55)),
    crackDensity: Math.max(0, Math.min(1, Number(data.crackDensity) || 0.45)),
    tileScale: Math.max(2, Math.min(10, Math.round(Number(data.tileScale) || 4))),
    seed: Math.floor(Math.random() * 10_000) + 1,
  };
}
