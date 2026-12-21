import crypto from 'crypto';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';

export const ALLOWED_OUTBOUND_HOSTS = new Set<string>([
  'api.polyhaven.com',
  'dl.polyhaven.org',
  'extensions.blender.org',
  'www.blenderkit.com',
  'generativelanguage.googleapis.com',
]);

const STRICT_SLUG_REGEX = /^[a-z0-9_]{1,64}$/;
const SAFE_INCLUDE_PATH_REGEX = /^[a-zA-Z0-9_./-]{1,240}$/;

export function isStrictSlug(value: unknown): value is string {
  return typeof value === 'string' && STRICT_SLUG_REGEX.test(value);
}

export function assertStrictSlug(value: unknown, fieldName: string): string {
  if (!isStrictSlug(value)) {
    throw new Error(`Invalid ${fieldName}: must match ^[a-z0-9_]+$ (1-64 chars).`);
  }
  return value;
}

export function normalizeAndValidateMapaId(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error('Invalid mapa_id: required.');
  }
  const lowered = value.trim().toLowerCase();
  if (!STRICT_SLUG_REGEX.test(lowered)) {
    throw new Error('Invalid mapa_id: must match ^[a-z0-9_]+$ (case-insensitive canonical ID).');
  }
  return value.trim().toUpperCase();
}

export function sanitizePolyHavenIncludePath(rawPath: string): string {
  const cleaned = rawPath.replace(/^\/+/, '');
  if (
    !cleaned ||
    cleaned.includes('..') ||
    cleaned.includes('\\') ||
    cleaned.includes('\0') ||
    cleaned.includes('?') ||
    cleaned.includes('#') ||
    !SAFE_INCLUDE_PATH_REGEX.test(cleaned)
  ) {
    throw new Error('Rejected unsafe Poly Haven include path.');
  }
  const segments = cleaned.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw new Error('Rejected unsafe path segment in Poly Haven include.');
    }
  }
  return segments.join('/');
}

export function resolveContainedPath(baseDir: string, relativePath: string): string {
  if (!baseDir || typeof baseDir !== 'string') {
    throw new Error('Base directory is not configured.');
  }
  if (!relativePath || relativePath.includes('\0')) {
    throw new Error('Invalid relative path.');
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, relativePath);
  if (
    resolvedTarget !== resolvedBase &&
    !resolvedTarget.startsWith(resolvedBase + path.sep)
  ) {
    throw new Error('Path traversal attempt blocked: target escapes base directory.');
  }
  return resolvedTarget;
}

export function validateOutboundUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Malformed outbound URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Outbound fetch blocked: HTTPS protocol required.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Outbound fetch blocked: credentials in URL forbidden.');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error('Outbound fetch blocked: non-standard port forbidden.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_OUTBOUND_HOSTS.has(host)) {
    throw new Error(`Outbound fetch blocked: host "${host}" is not on the security allowlist.`);
  }
  return parsed;
}

export async function safeFetch(
  rawUrl: string,
  init: RequestInit = {},
  maxRedirects = 3,
): Promise<globalThis.Response> {
  let currentUrl = validateOutboundUrl(rawUrl).toString();
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await fetch(currentUrl, {
        ...init,
        redirect: 'manual',
        signal: init.signal ?? controller.signal,
        headers: {
          'User-Agent': 'GoblinSceneStudio/1.0 (+UUH-Tapera)',
          ...(init.headers as Record<string, string> | undefined),
        },
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          return response;
        }
        const nextUrl = new URL(location, currentUrl).toString();
        currentUrl = validateOutboundUrl(nextUrl).toString();
        continue;
      }
      return response;
    } finally {
      clearTimeout(timeoutId);
    }
  }
  throw new Error('Outbound fetch exceeded redirect limit.');
}

function timingSafeTokenMatch(expected: string, candidate: string): boolean {
  const expectedHash = crypto.createHash('sha256').update(expected, 'utf8').digest();
  const candidateHash = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  return crypto.timingSafeEqual(expectedHash, candidateHash);
}

function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

export function getAuthConfigurationState(boundHost: string) {
  const isProduction = process.env.NODE_ENV === 'production';
  const token = process.env.GOBLIN_API_TOKEN ?? '';
  const hasStrongToken = token.length >= 32;
  const hasAnyToken = token.length > 0;
  const allowLocalUnauth =
    !isProduction &&
    process.env.ALLOW_LOCALHOST_UNAUTH === 'true' &&
    boundHost === '127.0.0.1';

  return {
    isProduction,
    hasStrongToken,
    hasAnyToken,
    allowLocalUnauth,
    protectedApiEnabled: isProduction ? hasStrongToken : hasAnyToken || allowLocalUnauth,
    blenderBinConfigured: Boolean(process.env.BLENDER_BIN?.trim()),
    uuhTaperaDirConfigured: Boolean(process.env.UUH_TAPERA_DIR?.trim()),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
  };
}

export function createFailClosedAuthMiddleware(boundHost: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const isProduction = process.env.NODE_ENV === 'production';
    const configuredToken = process.env.GOBLIN_API_TOKEN ?? '';

    if (isProduction && configuredToken.length < 32) {
      res.status(503).json({
        error: 'Protected API disabled in production: GOBLIN_API_TOKEN must be at least 32 characters.',
      });
      return;
    }

    const allowLocalUnauth =
      !isProduction &&
      process.env.ALLOW_LOCALHOST_UNAUTH === 'true' &&
      boundHost === '127.0.0.1' &&
      isLoopbackAddress(req.socket.remoteAddress);

    if (allowLocalUnauth) {
      next();
      return;
    }

    if (!configuredToken) {
      res.status(401).json({
        error: 'Unauthorized: GOBLIN_API_TOKEN is not configured on the server.',
      });
      return;
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        error: 'Unauthorized: missing Bearer token.',
      });
      return;
    }

    const providedToken = authHeader.slice('Bearer '.length).trim();
    if (!providedToken || !timingSafeTokenMatch(configuredToken, providedToken)) {
      res.status(401).json({
        error: 'Unauthorized: invalid Bearer token.',
      });
      return;
    }

    next();
  };
}

export function requireStudioSameOrigin(req: Request, res: Response, next: NextFunction): void {
  const studioHeader = req.headers['x-studio-client'];
  if (studioHeader !== 'goblin-ui') {
    res.status(403).json({ error: 'Forbidden: missing studio client header.' });
    return;
  }

  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) ?? req.headers.host;
  if (origin && host) {
    try {
      const parsedOrigin = new URL(origin);
      const expectedHost = host.split(',')[0].trim();
      if (parsedOrigin.host !== expectedHost) {
        res.status(403).json({ error: 'Forbidden: cross-origin studio request rejected.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Forbidden: invalid Origin header.' });
      return;
    }
  }

  // If GOBLIN_API_TOKEN is strictly configured in production, allow authenticated callers
  // OR verify Bearer token if provided.
  const isProduction = process.env.NODE_ENV === 'production';
  const configuredToken = process.env.GOBLIN_API_TOKEN ?? '';
  if (isProduction && configuredToken.length >= 32) {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      const provided = authHeader.slice('Bearer '.length).trim();
      if (!timingSafeTokenMatch(configuredToken, provided)) {
        res.status(401).json({ error: 'Unauthorized: invalid Bearer token.' });
        return;
      }
    }
  }

  next();
}

export const generalRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Rate limit exceeded. Please wait before retrying.' },
});

export const heavyJobRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 24,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many generation or export requests. Please retry shortly.' },
});
