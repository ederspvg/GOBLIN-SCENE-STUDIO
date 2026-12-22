import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { CANONICAL_LOCATIONS, createBlueprintFromLocation, getCanonicalLocation } from '../shared/locations';
import { DEFAULT_NOIR_SHADER } from '../shared/shaderPresets';
import { searchBlenderKitProxies, searchPolyHavenModels } from './blenderConnectors';
import { generateOrAnalyzeFloorplan } from './geminiService';
import { executeExportPackageJob, getJobRecord } from './packageBuilder';

const AGENT_MANUAL_TEXT = `# GOBLIN-SCENE-STUDIO Agent Manual (UUH: As Ruínas de Tapera)

1. Call \`list_canonical_locations\` to inspect valid mapa_id entries (Z01..Z05 + CUSTOM_FREE).
2. Optionally call \`search_blender_assets\` to find CC0 Poly Haven models or BlenderKit local proxies.
3. Call \`generate_scene_package\` with strict lowercase \`scene_id\` and \`kit\` (^[a-z0-9_]+$). Supports multi-level scenarios via \`floor_count\` (1-3), \`include_basement\` (Z=-1), and natural-language \`prompt\`.
4. Download the package via \`GET /api/v1/jobs/<job_id>/download\` or read \`get_job_status\`.
5. Zero-Token Rule: NEVER read exported .glb or .png binaries. Read ONLY \`data/cenas/<scene_id>/CENA.MD\` and \`data/manifests/<scene_id>_manifest.json\`.
`;

function createStatelessMcpServer(): McpServer {
  const server = new McpServer({
    name: 'goblin-scene-studio',
    version: '1.0.0',
  });

  // Resource: goblin://agent-manual
  server.registerResource(
    'agent_manual',
    'goblin://agent-manual',
    {
      title: 'GOBLIN-SCENE-STUDIO Zero-Token Agent Manual',
      description: 'Concise workflow manual for generating Godot 4.8 UUH-TAPERA scenario kits.',
      mimeType: 'text/markdown',
    },
    async () => ({
      contents: [
        {
          uri: 'goblin://agent-manual',
          mimeType: 'text/markdown',
          text: AGENT_MANUAL_TEXT,
        },
      ],
    }),
  );

  // Tool 1: list_canonical_locations
  server.registerTool(
    'list_canonical_locations',
    {
      title: 'List Canonical Locations',
      description: 'Return canonical UUH-TAPERA mapa_id entries filtered optionally by zone (Z01..Z05, CUSTOM).',
      inputSchema: {
        zone: z.enum(['Z01', 'Z02', 'Z03', 'Z04', 'Z05', 'CUSTOM']).optional(),
      },
    },
    async ({ zone }) => {
      const list = CANONICAL_LOCATIONS.filter((loc) => !zone || loc.zone === zone).map((loc) => ({
        mapa_id: loc.mapaId,
        zone: loc.zone,
        name: loc.name,
        kit_default: loc.kitDefault,
        envelope_m: [loc.envelope.width, loc.envelope.depth, loc.envelope.height],
        underground_links: loc.undergroundLinks,
      }));
      return {
        content: [{ type: 'text', text: JSON.stringify(list, null, 2) }],
      };
    },
  );

  // Tool 2: search_blender_assets
  server.registerTool(
    'search_blender_assets',
    {
      title: 'Search Blender Assets',
      description: 'Search CC0 Poly Haven 1K glTF models or BlenderKit local proxy placeholders.',
      inputSchema: {
        query: z.string().max(80).default(''),
        source: z.enum(['polyhaven', 'blenderkit']).default('polyhaven'),
        limit: z.number().int().min(1).max(20).default(8),
      },
    },
    async ({ query, source, limit }) => {
      if (source === 'blenderkit') {
        const items = searchBlenderKitProxies(query).slice(0, limit);
        return { content: [{ type: 'text', text: JSON.stringify(items, null, 2) }] };
      }
      const items = await searchPolyHavenModels(query, limit);
      const compact = items.map((i) => ({
        id: i.id,
        name: i.name,
        license: i.license,
        categories: i.categories.slice(0, 3),
      }));
      return { content: [{ type: 'text', text: JSON.stringify(compact, null, 2) }] };
    },
  );

  // Tool 3: generate_scene_package
  server.registerTool(
    'generate_scene_package',
    {
      title: 'Generate Scene Package',
      description: 'Headlessly assemble a multi-level Godot 4.8 GLB + 512px Noir textures + .tres/.tscn + CENA.MD ZIP package.',
      inputSchema: {
        mapa_id: z.string().regex(/^[a-zA-Z0-9_]{1,64}$/),
        scene_id: z.string().regex(/^[a-z0-9_]{1,64}$/),
        kit: z.string().regex(/^[a-z0-9_]{1,64}$/).optional(),
        scope: z.enum(['full_location', 'sub_area', 'kit_module', 'textures_only']).optional(),
        framing: z.enum(['exterior', 'interior', 'mixed']).optional(),
        width_m: z.number().min(4).max(40).optional(),
        depth_m: z.number().min(4).max(40).optional(),
        height_m: z.number().min(2.6).max(12).optional(),
        floor_count: z.number().int().min(1).max(3).optional(),
        include_basement: z.boolean().optional(),
        prompt: z.string().max(600).optional(),
      },
    },
    async ({
      mapa_id,
      scene_id,
      kit,
      scope,
      framing,
      width_m,
      depth_m,
      height_m,
      floor_count,
      include_basement,
      prompt,
    }) => {
      const canonical =
        getCanonicalLocation(mapa_id.toUpperCase()) ?? getCanonicalLocation('CUSTOM_FREE')!;
      const width = width_m ?? canonical.envelope.width;
      const depth = depth_m ?? canonical.envelope.depth;
      const height = height_m ?? canonical.envelope.height;

      const blueprint = createBlueprintFromLocation(canonical, {
        sceneId: scene_id,
        scope,
        framing,
        envelope: { width, depth, height },
      });
      if (kit) blueprint.kit = kit;
      blueprint.mapaId = mapa_id.toUpperCase();

      if (prompt?.trim() || floor_count !== undefined || include_basement) {
        const generated = await generateOrAnalyzeFloorplan({
          mapaId: blueprint.mapaId,
          scope: blueprint.scope,
          framing: blueprint.framing,
          anchorWidthMeters: width,
          anchorDepthMeters: depth,
          ceilingHeightMeters: height,
          floorCount: floor_count,
          includeBasement: Boolean(include_basement),
          notes: prompt?.trim() || undefined,
        });
        if (generated.floors.length > 0) blueprint.floors = generated.floors;
        if (generated.walls.length > 0) blueprint.walls = generated.walls;
        if (generated.zones.length > 0) blueprint.zones = generated.zones;
        if (generated.assets.length > 0) blueprint.assets = generated.assets;
        if (generated.palette) blueprint.palette = generated.palette;
        if (generated.loreSummary) blueprint.loreSummary = generated.loreSummary;
      }

      const { status } = await executeExportPackageJob({
        blueprint,
        shader: DEFAULT_NOIR_SHADER,
        lightingPreset: canonical.defaultLighting,
        textureRecipe: {
          id: `mcp_${scene_id}`,
          name: `${blueprint.title} Noir Surface`,
          prompt: prompt?.trim() || blueprint.loreSummary,
          surfaceType: blueprint.zone === 'Z01' ? 'wet_asphalt' : blueprint.zone === 'Z02' ? 'plaster' : 'concrete',
          baseColor: blueprint.palette.primary,
          secondaryColor: blueprint.palette.secondary,
          inkColor: '#0c0f16',
          accentColor: blueprint.palette.accent,
          baseRoughness: 0.84,
          wetness: blueprint.zone === 'Z01' ? 0.58 : 0.25,
          inkDensity: 0.58,
          crackDensity: 0.48,
          tileScale: 4,
          seed: 404,
        },
      });

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                job_id: status.jobId,
                status: status.status,
                download_path: `/api/v1/jobs/${status.jobId}/download`,
                manifest: status.manifest,
                files: status.files,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  // Tool 4: get_job_status
  server.registerTool(
    'get_job_status',
    {
      title: 'Get Job Status',
      description: 'Inspect status, compact manifest, and download path for an export job.',
      inputSchema: {
        job_id: z.string().min(4).max(64),
      },
    },
    async ({ job_id }) => {
      const record = getJobRecord(job_id);
      if (!record) {
        return {
          isError: true,
          content: [{ type: 'text', text: `Job "${job_id}" not found.` }],
        };
      }
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                ...record.status,
                download_path: `/api/v1/jobs/${job_id}/download`,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  return server;
}

export async function handleStatelessMcpPost(req: Request, res: Response): Promise<void> {
  const server = createStatelessMcpServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  res.on('close', () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
