import type {
  AuditReport,
  ForjaJobProgress,
  LodNivel,
  MaterialModelo,
  ModeloJson,
} from '../../shared/forjaTypes';

interface JobPollResponse {
  jobId?: string;
  status?: 'running' | 'done' | 'error';
  elapsedSec?: number;
  progress?: ForjaJobProgress;
  modelo?: ModeloJson;
  auditReport?: AuditReport;
  materialPatch?: Partial<MaterialModelo>;
  error?: string;
}

export interface ForjaProgressUpdate {
  elapsedSec: number;
  progress?: ForjaJobProgress;
}

export interface ForjaModelResult {
  modelo: ModeloJson;
  auditReport?: AuditReport;
}

const STUDIO_HEADERS = {
  'Content-Type': 'application/json',
  'X-Studio-Client': 'goblin-ui',
};

async function parseSafeJson(res: Response): Promise<JobPollResponse> {
  const raw = await res.text();
  if (!raw.trim()) {
    throw new Error(`Resposta vazia do servidor (HTTP ${res.status}).`);
  }
  try {
    return JSON.parse(raw) as JobPollResponse;
  } catch {
    throw new Error(
      `O servidor retornou uma resposta inválida (HTTP ${res.status}). Tente novamente.`,
    );
  }
}

async function pollForjaJob(
  jobId: string,
  onProgress?: (update: ForjaProgressUpdate) => void,
): Promise<JobPollResponse> {
  const maxWaitMs = 360_000;
  const started = Date.now();

  while (Date.now() - started < maxWaitMs) {
    await new Promise((r) => window.setTimeout(r, 1400));
    const res = await fetch(`/api/forja/jobs/${encodeURIComponent(jobId)}`, {
      method: 'GET',
      headers: { 'X-Studio-Client': 'goblin-ui' },
    });
    const data = await parseSafeJson(res);
    if (!res.ok) {
      throw new Error(data.error || `Erro ao consultar geração (HTTP ${res.status}).`);
    }
    onProgress?.({
      elapsedSec: typeof data.elapsedSec === 'number' ? data.elapsedSec : Math.round((Date.now() - started) / 1000),
      progress: data.progress,
    });
    if (data.status === 'done') {
      return data;
    }
    if (data.status === 'error') {
      throw new Error(data.error || 'A IA encontrou um erro ao montar o modelo 3D.');
    }
  }

  throw new Error('Tempo limite excedido aguardando a IA. Tente reduzir os ciclos de checagem ou o LOD.');
}

export async function generateForjaModel(
  payload: {
    prompt: string;
    lod: LodNivel;
    auditCycles?: number;
    referenceImageDataUrl?: string;
  },
  onProgress?: (update: ForjaProgressUpdate) => void,
): Promise<ForjaModelResult> {
  const startRes = await fetch('/api/forja/generate-model', {
    method: 'POST',
    headers: STUDIO_HEADERS,
    body: JSON.stringify(payload),
  });

  const startData = await parseSafeJson(startRes);
  if (!startRes.ok) {
    throw new Error(startData.error || 'Falha ao iniciar geração do modelo 3D.');
  }

  if (startData.progress) {
    onProgress?.({ elapsedSec: 0, progress: startData.progress });
  }

  if (startData.modelo) {
    return { modelo: startData.modelo, auditReport: startData.auditReport };
  }

  if (!startData.jobId) {
    throw new Error('Servidor não retornou identificador da tarefa.');
  }

  const finished = await pollForjaJob(startData.jobId, onProgress);
  if (!finished.modelo) {
    throw new Error('Modelo 3D vazio na resposta final da IA.');
  }
  return { modelo: finished.modelo, auditReport: finished.auditReport };
}

export async function adjustForjaModel(
  payload: {
    currentModelo: ModeloJson;
    adjustmentPrompt: string;
    lod: LodNivel;
    auditCycles?: number;
    referenceImageDataUrl?: string;
  },
  onProgress?: (update: ForjaProgressUpdate) => void,
): Promise<ForjaModelResult> {
  const startRes = await fetch('/api/forja/adjust-model', {
    method: 'POST',
    headers: STUDIO_HEADERS,
    body: JSON.stringify(payload),
  });

  const startData = await parseSafeJson(startRes);
  if (!startRes.ok) {
    throw new Error(startData.error || 'Falha ao iniciar ajuste fino no modelo 3D.');
  }

  if (startData.progress) {
    onProgress?.({ elapsedSec: 0, progress: startData.progress });
  }

  if (startData.modelo) {
    return { modelo: startData.modelo, auditReport: startData.auditReport };
  }

  if (!startData.jobId) {
    throw new Error('Servidor não retornou identificador da tarefa de ajuste fino.');
  }

  const finished = await pollForjaJob(startData.jobId, onProgress);
  if (!finished.modelo) {
    throw new Error('Modelo 3D vazio após ajuste fino.');
  }
  return { modelo: finished.modelo, auditReport: finished.auditReport };
}

export async function refineForjaTexture(payload: {
  materialName: string;
  currentDescription: string;
  pattern: MaterialModelo['padrao_procedural'];
  baseColorHex: string;
  userPrompt?: string;
}): Promise<Partial<MaterialModelo>> {
  const startRes = await fetch('/api/forja/refine-texture', {
    method: 'POST',
    headers: STUDIO_HEADERS,
    body: JSON.stringify(payload),
  });

  const startData = await parseSafeJson(startRes);
  if (!startRes.ok) {
    throw new Error(startData.error || 'Falha ao iniciar refinamento da textura PBR.');
  }

  if (startData.materialPatch) {
    return startData.materialPatch;
  }

  if (!startData.jobId) {
    throw new Error('Servidor não retornou identificador da tarefa de textura.');
  }

  const finished = await pollForjaJob(startData.jobId);
  if (!finished.materialPatch) {
    throw new Error('A IA não retornou parâmetros de material PBR.');
  }
  return finished.materialPatch;
}
