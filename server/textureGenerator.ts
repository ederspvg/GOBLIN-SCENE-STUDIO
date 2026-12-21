import { PNG } from 'pngjs';
import type { TextureRecipe } from '../shared/types';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [80, 86, 98];
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/**
 * Periodically tileable 2D value noise (toroidal on [0, period)).
 */
function hash2i(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function tileableValueNoise(u: number, v: number, period: number, seed: number): number {
  const px = ((u * period) % period + period) % period;
  const py = ((v * period) % period + period) % period;
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const fx = px - x0;
  const fy = py - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const a = hash2i(x0, y0, seed);
  const b = hash2i(x1, y0, seed);
  const c = hash2i(x0, y1, seed);
  const d = hash2i(x1, y1, seed);

  const top = a + (b - a) * sx;
  const bot = c + (d - c) * sx;
  return top + (bot - top) * sy;
}

function tileableFbm(u: number, v: number, basePeriod: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let i = 0; i < octaves; i += 1) {
    sum += tileableValueNoise(u, v, p, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

export interface HeadlessTextureBuffers {
  albedoPng: Buffer;
  normalPng: Buffer;
  roughnessPng: Buffer;
  albedoDataUrl: string;
  normalDataUrl: string;
  roughnessDataUrl: string;
}

/**
 * Generates deterministic 512x512 seamlessly tileable graphic-novel noir textures
 * (Albedo, Sobel Normal Map, Roughness Map with matte plaster/wood vs Stray wet puddles)
 * completely headless in Node.js for both API/MCP exports and live UI sync.
 */
export function generateHeadlessNoirTextures(
  recipe: TextureRecipe,
  size = 512,
): HeadlessTextureBuffers {
  const [r1, g1, b1] = hexToRgb(recipe.baseColor);
  const [r2, g2, b2] = hexToRgb(recipe.secondaryColor);
  const [ri, gi, bi] = hexToRgb(recipe.inkColor);
  const [ra, ga, ba] = hexToRgb(recipe.accentColor);

  const albedo = new PNG({ width: size, height: size });
  const roughness = new PNG({ width: size, height: size });
  const normal = new PNG({ width: size, height: size });
  const heightMap = new Float32Array(size * size);

  const tiles = Math.max(2, Math.min(10, Math.round(recipe.tileScale || 4)));
  const seed = recipe.seed || 42;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const idx = y * size + x;
      const pIdx = idx * 4;

      const macro = tileableFbm(u, v, tiles, seed, 4);
      const detail = tileableFbm(u, v, tiles * 4, seed + 511, 3);
      const brushwork = tileableFbm(u * 2.0, v * 0.5, tiles * 2, seed + 1201, 2);

      // Graphic-novel stepped tonal blend (Arcane / Wolf Among Us brushwork feel)
      const steppedMacro = Math.floor(macro * 5) / 5 * 0.45 + macro * 0.55;
      let r = r1 * (1 - steppedMacro) + r2 * steppedMacro;
      let g = g1 * (1 - steppedMacro) + g2 * steppedMacro;
      let b = b1 * (1 - steppedMacro) + b2 * steppedMacro;

      let height = macro * 0.55 + detail * 0.35 + brushwork * 0.1;
      let inkLine = 0;

      // Surface-specific structural patterns (all strictly periodic on [0, 1))
      if (recipe.surfaceType === 'brick' || recipe.surfaceType === 'ceramic_tile') {
        const rows = tiles * 2;
        const cols = recipe.surfaceType === 'brick' ? tiles : tiles * 2;
        const rowIndex = Math.floor(v * rows);
        const stagger = recipe.surfaceType === 'brick' && rowIndex % 2 === 1 ? 0.5 : 0;
        const fy = (v * rows) % 1;
        const fx = ((u * cols + stagger) % 1 + 1) % 1;
        const mortarW = recipe.surfaceType === 'brick' ? 0.065 : 0.038;
        const isMortar = fy < mortarW || fx < mortarW;
        if (isMortar) {
          inkLine = Math.max(inkLine, 0.85);
          height *= 0.35;
        } else {
          const brickTint = hash2i(Math.floor((u * cols + stagger) % cols), rowIndex, seed + 33);
          const shift = (brickTint - 0.5) * 28;
          r += shift;
          g += shift * 0.85;
          b += shift * 0.7;
          height += 0.22;
        }
      } else if (recipe.surfaceType === 'rotten_wood') {
        const planks = tiles * 2;
        const fx = (u * planks) % 1;
        const grain = Math.sin((v * 24 + detail * 4.5) * Math.PI * 2) * 0.5 + 0.5;
        r = r * (0.86 + grain * 0.24);
        g = g * (0.84 + grain * 0.22);
        b = b * (0.82 + grain * 0.18);
        if (fx < 0.035) {
          inkLine = Math.max(inkLine, 0.9);
          height *= 0.28;
        }
      } else if (recipe.surfaceType === 'rust_metal') {
        const panels = tiles;
        const fx = (u * panels) % 1;
        const fy = (v * panels) % 1;
        if (fx < 0.025 || fy < 0.025) {
          inkLine = Math.max(inkLine, 0.82);
          height *= 0.4;
        }
        const rustMask = Math.max(0, (macro + detail * 0.5 - 0.82) * 3.5);
        r = r * (1 - rustMask) + ra * rustMask;
        g = g * (1 - rustMask) + ga * rustMask;
        b = b * (1 - rustMask) + ba * rustMask;
      } else {
        // Plaster / concrete / wet asphalt subtle expansion joints
        const joint = (u * tiles) % 1 < 0.014 || (v * tiles) % 1 < 0.014;
        if (joint && recipe.surfaceType === 'concrete') {
          inkLine = Math.max(inkLine, 0.65);
          height *= 0.55;
        }
      }

      // Graphic-novel cracks & ink cross-hatching
      const crackNoise = Math.abs(tileableFbm(u, v, tiles * 3, seed + 777, 3) - 0.5);
      if (recipe.crackDensity > 0.05 && crackNoise < 0.018 * recipe.crackDensity) {
        inkLine = Math.max(inkLine, 0.88);
        height *= 0.25;
      }

      // Diagonal pen-ink hatching in darker regions
      const hatchWave = Math.sin(((u + v) * size * 0.35 + brushwork * 3.0) * Math.PI);
      if (macro < 0.38 && hatchWave > 0.82) {
        inkLine = Math.max(inkLine, 0.45 * recipe.inkDensity);
      }

      // Apply ink brushwork blending
      const finalInk = Math.min(0.92, inkLine * (0.5 + recipe.inkDensity * 0.7));
      r = r * (1 - finalInk) + ri * finalInk;
      g = g * (1 - finalInk) + gi * finalInk;
      b = b * (1 - finalInk) + bi * finalInk;

      // Wet Stray-style puddle pockets
      const puddleMaskRaw = tileableFbm(u, v, Math.max(2, Math.floor(tiles / 2)), seed + 2029, 3);
      const puddleThreshold = 1.0 - recipe.wetness * 0.52;
      const puddleFactor =
        recipe.wetness > 0.08
          ? Math.max(0, Math.min(1, (puddleMaskRaw - puddleThreshold) / 0.14))
          : 0;

      if (puddleFactor > 0) {
        // Darken wet albedo slightly & flatten micro-height inside puddle
        const wetDarken = 1 - puddleFactor * 0.26;
        r *= wetDarken;
        g *= wetDarken;
        b = b * wetDarken + ba * puddleFactor * 0.08;
        height = height * (1 - puddleFactor * 0.78) + 0.42 * (puddleFactor * 0.78);
      }

      heightMap[idx] = Math.max(0, Math.min(1, height));

      albedo.data[pIdx] = clampByte(r);
      albedo.data[pIdx + 1] = clampByte(g);
      albedo.data[pIdx + 2] = clampByte(b);
      albedo.data[pIdx + 3] = 255;

      // Calibrated roughness: matte plaster/wood (0.75-0.95) vs slick Stray puddles (0.10-0.22)
      const dryRough = Math.max(0.35, Math.min(0.96, recipe.baseRoughness + (detail - 0.5) * 0.14));
      const wetRough = 0.11 + detail * 0.08;
      const finalRough = dryRough * (1 - puddleFactor) + wetRough * puddleFactor;
      const roughByte = clampByte(finalRough * 255);
      roughness.data[pIdx] = roughByte;
      roughness.data[pIdx + 1] = roughByte;
      roughness.data[pIdx + 2] = roughByte;
      roughness.data[pIdx + 3] = 255;
    }
  }

  // Toroidal Sobel Normal Map pass (wraps seamlessly around all 4 edges!)
  const normalStrength = 2.6;
  const sampleH = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heightMap[wy * size + wx];
  };

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const tl = sampleH(x - 1, y - 1);
      const t = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const l = sampleH(x - 1, y);
      const r = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const b = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dX * normalStrength;
      let ny = -dY * normalStrength;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      const pIdx = (y * size + x) * 4;
      normal.data[pIdx] = clampByte((nx * 0.5 + 0.5) * 255);
      normal.data[pIdx + 1] = clampByte((ny * 0.5 + 0.5) * 255);
      normal.data[pIdx + 2] = clampByte((nz * 0.5 + 0.5) * 255);
      normal.data[pIdx + 3] = 255;
    }
  }

  const albedoPng = PNG.sync.write(albedo);
  const normalPng = PNG.sync.write(normal);
  const roughnessPng = PNG.sync.write(roughness);

  return {
    albedoPng,
    normalPng,
    roughnessPng,
    albedoDataUrl: `data:image/png;base64,${albedoPng.toString('base64')}`,
    normalDataUrl: `data:image/png;base64,${normalPng.toString('base64')}`,
    roughnessDataUrl: `data:image/png;base64,${roughnessPng.toString('base64')}`,
  };
}
