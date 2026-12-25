import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  CANONICAL_LOCATIONS,
  createBlueprintFromLocation,
  getCanonicalLocation,
} from './shared/locations';
import { DEFAULT_NOIR_SHADER } from './shared/shaderPresets';
import type { ExportJobRequest, TextureRecipe } from './shared/types';
import {
  generateGoblinStudioClientPy,
  generateOpenCodeJsonSnippet,
  generateOpenCodeSkillMd,
} from './server/agentTemplates';
import {
  fetchPolyHavenProxyFile,
  searchBlenderExtensions,
  searchBlenderKitProxies,
  searchPolyHavenModels,
} from './server/blenderConnectors';
import {
  generateOrAnalyzeFloorplan,
  synthesizeNoirTextureRecipe,
} from './server/geminiService';
import {
  getForjaJob,
  startForjaAdjustJob,
  startForjaModelJob,
  startForjaTextureJob,
} from './server/forjaGemini';
import { handleStatelessMcpPost } from './server/mcpServer';
import {
  executeExportPackageJob,
  getJobRecord,
  listJobStatuses,
} from './server/packageBuilder';
import {
  assertStrictSlug,
  createFailClosedAuthMiddleware,
  generalRateLimiter,
  getAuthConfigurationState,
  heavyJobRateLimiter,
  normalizeAndValidateMapaId,
  requireStudioSameOrigin,
} from './server/security';
import { generateHeadlessNoirTextures } from './server/textureGenerator';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST?.trim() || '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(express.json({ limit: '10mb' }));
  app.use('/api', generalRateLimiter);
  app.use('/mcp', generalRateLimiter);

  const failClosedAuth = createFailClosedAuthMiddleware(HOST);

  // =========================================================================
  // 1. PUBLIC HEALTH ENDPOINT (NEVER LEAKS SECRETS)
  // =========================================================================
  app.get('/api/v1/health', (_req, res) => {
    const state = getAuthConfigurationState(HOST);
    res.json({
      service: 'GOBLIN-SCENE-STUDIO',
      status: 'ok',
      target: 'UUH: As Ruínas de Tapera (Godot 4.8 gl_compatibility)',
      mode: state.isProduction ? 'production' : 'development',
      protected_api_enabled: state.protectedApiEnabled,
      gemini_configured: state.geminiConfigured,
      plan_b: {
        blender_bin_configured: state.blenderBinConfigured,
        uuh_tapera_dir_configured: state.uuhTaperaDirConfigured,
        allow_localhost_unauth: state.allowLocalUnauth,
      },
      mcp_endpoint: '/mcp',
      mcp_tools_count: 4,
    });
  });

  // =========================================================================
  // 2. PROTECTED REST API v1 (Fail-Closed Bearer Auth)
  // =========================================================================
  app.get('/api/v1/agent-guide', failClosedAuth, (req, res) => {
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const hostHeader = (req.headers['x-forwarded-host'] as string) || req.headers.host || `localhost:${PORT}`;
    const baseUrl = `${proto}://${hostHeader}`;
    res.json({
      baseUrl,
      zeroTokenPolicy: 'Never read .glb or .png files. Read only data/cenas/<scene_id>/CENA.MD and data/manifests/<scene_id>_manifest.json.',
      skillMd: generateOpenCodeSkillMd(baseUrl),
      pythonClient: generateGoblinStudioClientPy(baseUrl),
      opencodeJson: generateOpenCodeJsonSnippet(baseUrl),
    });
  });

  app.get('/api/v1/locations', failClosedAuth, (req, res) => {
    const zone = typeof req.query.zone === 'string' ? req.query.zone.toUpperCase() : undefined;
    const filtered = CANONICAL_LOCATIONS.filter((l) => !zone || l.zone === zone).map((l) => ({
      mapa_id: l.mapaId,
      zone: l.zone,
      zone_label: l.zoneLabel,
      name: l.name,
      kit_default: l.kitDefault,
      envelope: l.envelope,
      floors_count: l.starterFloors?.length ?? 1,
      underground_links: l.undergroundLinks,
      lore: l.lore,
    }));
    res.json({ count: filtered.length, locations: filtered });
  });

  app.post('/api/v1/jobs', failClosedAuth, heavyJobRateLimiter, async (req, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      let jobRequest: ExportJobRequest;

      if (body.blueprint && typeof body.blueprint === 'object') {
        jobRequest = body as unknown as ExportJobRequest;
      } else {
        const mapaId = normalizeAndValidateMapaId(body.mapa_id);
        const sceneId = assertStrictSlug(body.scene_id, 'scene_id');
        const canonical = getCanonicalLocation(mapaId) ?? getCanonicalLocation('CUSTOM_FREE')!;
        const envObj = (body.envelope as Record<string, unknown> | undefined) ?? {};
        const width = Number(envObj.width) || canonical.envelope.width;
        const depth = Number(envObj.depth) || canonical.envelope.depth;
        const height = Number(envObj.height) || canonical.envelope.height;
        const blueprint = createBlueprintFromLocation(canonical, {
          sceneId,
          scope: body.scope as ExportJobRequest['blueprint']['scope'],
          framing: body.framing as ExportJobRequest['blueprint']['framing'],
          parentMapaId:
            typeof body.parent_mapa_id === 'string' && body.parent_mapa_id
              ? normalizeAndValidateMapaId(body.parent_mapa_id)
              : undefined,
          envelope: { width, depth, height },
        });
        if (typeof body.kit === 'string' && body.kit.trim()) {
          blueprint.kit = assertStrictSlug(body.kit.trim(), 'kit');
        }
        blueprint.mapaId = mapaId;

        const promptText =
          typeof body.prompt === 'string'
            ? body.prompt.trim()
            : typeof body.notes === 'string'
              ? body.notes.trim()
              : '';
        const requestedFloors =
          typeof body.floor_count === 'number' && Number.isFinite(body.floor_count)
            ? Math.max(1, Math.min(3, Math.round(body.floor_count)))
            : undefined;
        const includeBasement = Boolean(body.include_basement);

        if (promptText || requestedFloors !== undefined || includeBasement) {
          const generated = await generateOrAnalyzeFloorplan({
            mapaId,
            scope: blueprint.scope,
            framing: blueprint.framing,
            anchorWidthMeters: width,
            anchorDepthMeters: depth,
            ceilingHeightMeters: height,
            floorCount: requestedFloors,
            includeBasement,
            notes: promptText || undefined,
          });
          if (generated.floors.length > 0) blueprint.floors = generated.floors;
          if (generated.walls.length > 0) blueprint.walls = generated.walls;
          if (generated.zones.length > 0) blueprint.zones = generated.zones;
          if (generated.assets.length > 0) blueprint.assets = generated.assets;
          if (generated.palette) blueprint.palette = generated.palette;
          if (generated.loreSummary) blueprint.loreSummary = generated.loreSummary;
        }

        jobRequest = {
          blueprint,
          shader: DEFAULT_NOIR_SHADER,
          lightingPreset: canonical.defaultLighting,
          textureRecipe: {
            id: `api_${sceneId}`,
            name: `${blueprint.title} Noir Surface`,
            prompt: promptText || blueprint.loreSummary,
            surfaceType: blueprint.zone === 'Z01' ? 'wet_asphalt' : 'concrete',
            baseColor: blueprint.palette.primary,
            secondaryColor: blueprint.palette.secondary,
            inkColor: '#0c0f16',
            accentColor: blueprint.palette.accent,
            baseRoughness: 0.84,
            wetness: blueprint.zone === 'Z01' ? 0.55 : 0.25,
            inkDensity: 0.55,
            crackDensity: 0.45,
            tileScale: 4,
            seed: 42,
          },
          runLocalBlender: Boolean(body.run_local_blender),
          writeLocalTapera: Boolean(body.write_local_tapera),
        };
      }

      const { status } = await executeExportPackageJob(jobRequest);
      res.status(201).json(status);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to execute export job.';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/v1/jobs', failClosedAuth, (_req, res) => {
    res.json({ jobs: listJobStatuses() });
  });

  app.get('/api/v1/jobs/:id', failClosedAuth, (req, res) => {
    const record = getJobRecord(String(req.params.id));
    if (!record) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    res.json(record.status);
  });

  app.get('/api/v1/jobs/:id/download', failClosedAuth, (req, res) => {
    const record = getJobRecord(String(req.params.id));
    if (!record || !record.zipBuffer) {
      res.status(404).json({ error: 'Job archive not found.' });
      return;
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${record.status.sceneId}_uuh_tapera.zip"`,
    );
    res.send(record.zipBuffer);
  });

  // =========================================================================
  // 3. STATELESS REMOTE MCP SERVER (Fail-Closed Bearer Auth)
  // =========================================================================
  app.post('/mcp', failClosedAuth, async (req, res) => {
    try {
      await handleStatelessMcpPost(req, res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'MCP execution error.';
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: msg }, id: null });
      }
    }
  });

  app.get('/mcp', failClosedAuth, (_req, res) => {
    res.status(405).json({
      error: 'Method Not Allowed. Use stateless POST /mcp with JSON-RPC payload.',
    });
  });

  // =========================================================================
  // 4. SAME-ORIGIN STUDIO INTERACTIVE ROUTES (/api/studio/*)
  // =========================================================================
  app.get('/api/studio/agent-kit', requireStudioSameOrigin, (req, res) => {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
    const hostHeader =
      (req.headers['x-forwarded-host'] as string) || req.headers.host || `localhost:${PORT}`;
    const baseUrl = `${proto}://${hostHeader}`;
    res.json({
      baseUrl,
      authState: getAuthConfigurationState(HOST),
      skillMd: generateOpenCodeSkillMd(baseUrl),
      pythonClient: generateGoblinStudioClientPy(baseUrl),
      opencodeJson: generateOpenCodeJsonSnippet(baseUrl),
    });
  });

  app.post('/api/studio/floorplan', requireStudioSameOrigin, heavyJobRateLimiter, async (req, res) => {
    try {
      const body = req.body as {
        mapaId: string;
        scope: ExportJobRequest['blueprint']['scope'];
        framing: ExportJobRequest['blueprint']['framing'];
        anchorWidthMeters: number;
        anchorDepthMeters: number;
        ceilingHeightMeters: number;
        floorCount?: number;
        includeBasement?: boolean;
        notes?: string;
        slotAFloorplanDataUrl?: string;
        slotBMoodDataUrl?: string;
      };
      normalizeAndValidateMapaId(body.mapaId);
      const result = await generateOrAnalyzeFloorplan(body);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Floorplan analysis failed.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/studio/textures/generate', requireStudioSameOrigin, heavyJobRateLimiter, async (req, res) => {
    try {
      const body = req.body as {
        prompt?: string;
        zone?: string;
        slotBMoodDataUrl?: string;
        recipeOverride?: TextureRecipe;
      };

      const recipe: TextureRecipe = body.recipeOverride
        ? body.recipeOverride
        : await synthesizeNoirTextureRecipe({
            prompt: body.prompt?.trim() || 'Weathered graphic-novel concrete with wet puddles',
            zone: body.zone || 'Z01',
            slotBMoodDataUrl: body.slotBMoodDataUrl,
          });

      const generated = generateHeadlessNoirTextures(recipe, 512);
      res.json({
        recipe,
        albedoDataUrl: generated.albedoDataUrl,
        normalDataUrl: generated.normalDataUrl,
        roughnessDataUrl: generated.roughnessDataUrl,
        seamless: true,
        resolution: 512,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Texture generation failed.';
      res.status(502).json({ error: msg });
    }
  });

  app.get('/api/studio/polyhaven/search', requireStudioSameOrigin, async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 80) : '';
      const items = await searchPolyHavenModels(q, 18);
      res.json({ items });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Poly Haven search failed.';
      res.status(502).json({ error: msg });
    }
  });

  // Safe Poly Haven 1K glTF + include resource proxy (no credentials, strict allowlist)
  app.get('/api/studio/polyhaven/gltf/:assetId', async (req, res) => {
    try {
      const assetId = String(req.params.assetId);
      const { buffer, contentType } = await fetchPolyHavenProxyFile(assetId);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=600');
      res.send(buffer);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Poly Haven glTF proxy error.';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/studio/polyhaven/gltf/:assetId/*', async (req, res) => {
    try {
      const assetId = String(req.params.assetId);
      const relPath = String((req.params as Record<string, string>)[0] ?? '');
      const { buffer, contentType } = await fetchPolyHavenProxyFile(assetId, relPath);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=600');
      res.send(buffer);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Poly Haven include proxy error.';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/studio/blender-extensions', requireStudioSameOrigin, async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 80) : '';
      const items = await searchBlenderExtensions(q);
      res.json({ items });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Blender Extensions fetch failed.';
      res.status(502).json({ error: msg });
    }
  });

  app.get('/api/studio/blenderkit/proxies', requireStudioSameOrigin, (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 80) : '';
    res.json({ items: searchBlenderKitProxies(q) });
  });

  app.post('/api/studio/export', requireStudioSameOrigin, heavyJobRateLimiter, async (req, res) => {
    try {
      const payload = req.body as ExportJobRequest;
      const { status } = await executeExportPackageJob(payload);
      res.status(201).json(status);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Export job failed.';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/studio/export/:id/download', requireStudioSameOrigin, (req, res) => {
    const record = getJobRecord(String(req.params.id));
    if (!record || !record.zipBuffer) {
      res.status(404).json({ error: 'Export archive not found.' });
      return;
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${record.status.sceneId}_uuh_tapera.zip"`,
    );
    res.send(record.zipBuffer);
  });

  // =========================================================================
  // 4B. FORJA 3D STUDIO AI GENERATION, MULTI-CYCLE AUDIT & FINE-TUNING ROUTES
  // =========================================================================
  app.post('/api/forja/generate-model', requireStudioSameOrigin, heavyJobRateLimiter, (req, res) => {
    try {
      const body = req.body as {
        prompt?: string;
        lod?: 'low' | 'mid' | 'high';
        auditCycles?: number;
        referenceImageDataUrl?: string;
      };
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
      const hasImage =
        typeof body.referenceImageDataUrl === 'string' &&
        body.referenceImageDataUrl.startsWith('data:image/');

      if (!hasImage && prompt.length < 3) {
        res.status(400).json({
          error: 'Informe uma descrição (até 10.000 caracteres) ou anexe uma imagem de referência.',
        });
        return;
      }
      if (prompt.length > 10000) {
        res.status(400).json({ error: 'O prompt excedeu o limite máximo de 10.000 caracteres.' });
        return;
      }
      const lod = body.lod === 'low' || body.lod === 'high' ? body.lod : 'mid';
      const rawCycles = Number(body.auditCycles);
      const auditCycles = Number.isFinite(rawCycles) ? Math.max(0, Math.min(6, Math.round(rawCycles))) : 0;
      const job = startForjaModelJob({
        prompt,
        lod,
        auditCycles,
        referenceImageDataUrl: hasImage ? body.referenceImageDataUrl : undefined,
      });
      res.status(202).json({ jobId: job.jobId, status: job.status, progress: job.progress });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao iniciar geração do modelo 3D.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/forja/adjust-model', requireStudioSameOrigin, heavyJobRateLimiter, (req, res) => {
    try {
      const body = req.body as {
        currentModelo?: unknown;
        adjustmentPrompt?: string;
        lod?: 'low' | 'mid' | 'high';
        auditCycles?: number;
        referenceImageDataUrl?: string;
      };
      const adjustmentPrompt =
        typeof body.adjustmentPrompt === 'string' ? body.adjustmentPrompt.trim() : '';
      if (!body.currentModelo || typeof body.currentModelo !== 'object') {
        res.status(400).json({ error: 'Modelo atual inválido para ajuste fino.' });
        return;
      }
      if (adjustmentPrompt.length < 3) {
        res.status(400).json({
          error: 'Descreva qual ajuste fino deseja aplicar ao modelo 3D (mínimo 3 caracteres).',
        });
        return;
      }
      if (adjustmentPrompt.length > 5000) {
        res.status(400).json({ error: 'O pedido de ajuste fino excedeu 5.000 caracteres.' });
        return;
      }
      const hasImage =
        typeof body.referenceImageDataUrl === 'string' &&
        body.referenceImageDataUrl.startsWith('data:image/');
      const lod = body.lod === 'low' || body.lod === 'high' ? body.lod : 'high';
      const rawCycles = Number(body.auditCycles);
      const auditCycles = Number.isFinite(rawCycles) ? Math.max(0, Math.min(4, Math.round(rawCycles))) : 1;

      const job = startForjaAdjustJob({
        currentModelo: body.currentModelo as Parameters<typeof startForjaAdjustJob>[0]['currentModelo'],
        adjustmentPrompt,
        lod,
        auditCycles,
        referenceImageDataUrl: hasImage ? body.referenceImageDataUrl : undefined,
      });
      res.status(202).json({ jobId: job.jobId, status: job.status, progress: job.progress });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao iniciar ajuste fino do modelo 3D.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/forja/refine-texture', requireStudioSameOrigin, heavyJobRateLimiter, (req, res) => {
    try {
      const body = req.body as {
        materialName?: string;
        currentDescription?: string;
        pattern?: string;
        baseColorHex?: string;
        userPrompt?: string;
      };
      const job = startForjaTextureJob({
        materialName: String(body.materialName || 'Material').slice(0, 80),
        currentDescription: String(body.currentDescription || 'Superfície PBR').slice(0, 220),
        pattern: (body.pattern || 'concrete') as Parameters<typeof startForjaTextureJob>[0]['pattern'],
        baseColorHex: String(body.baseColorHex || '#808890'),
        userPrompt: typeof body.userPrompt === 'string' ? body.userPrompt.slice(0, 400) : undefined,
      });
      res.status(202).json({ jobId: job.jobId, status: job.status });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao iniciar refinamento da textura PBR.';
      res.status(502).json({ error: msg });
    }
  });

  app.get('/api/forja/jobs/:jobId', requireStudioSameOrigin, (req, res) => {
    const job = getForjaJob(String(req.params.jobId));
    if (!job) {
      res.status(404).json({ error: 'Tarefa de geração não encontrada ou expirada.' });
      return;
    }
    res.json({
      jobId: job.jobId,
      status: job.status,
      elapsedSec: Math.round((Date.now() - job.createdAt) / 1000),
      progress: job.progress,
      modelo: job.modelo,
      auditReport: job.auditReport,
      materialPatch: job.materialPatch,
      error: job.error,
    });
  });

  // =========================================================================
  // 5. VITE DEV MIDDLEWARE / PRODUCTION STATIC DIST
  // =========================================================================
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`[GOBLIN-SCENE-STUDIO] Listening on http://${HOST}:${PORT} (mode=${IS_PROD ? 'prod' : 'dev'})`);
  });
}

startServer().catch((err) => {
  console.error('[GOBLIN-SCENE-STUDIO] Fatal startup error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
