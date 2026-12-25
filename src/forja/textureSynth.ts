import * as THREE from 'three';
import type { DecalModelo, MaterialModelo } from '../../shared/forjaTypes';

export interface PbrTextureSet {
  albedo: THREE.Texture;
  roughness: THREE.Texture;
  normal: THREE.Texture;
  previewDataUrl: string;
  dispose: () => void;
}

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

function createPrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 128,
      parseInt(clean[1] + clean[1], 16) || 128,
      parseInt(clean[2] + clean[2], 16) || 128,
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 128,
      parseInt(clean.slice(2, 4), 16) || 128,
      parseInt(clean.slice(4, 6), 16) || 128,
    ];
  }
  return [140, 145, 152];
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function rgbCss(r: number, g: number, b: number, a = 1): string {
  return `rgba(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)}, ${a})`;
}

/**
 * Generates a Sobel normal map canvas from a height/roughness grayscale canvas.
 */
function buildSobelNormalCanvas(heightCanvas: HTMLCanvasElement, strength = 2.4): HTMLCanvasElement {
  const size = heightCanvas.width;
  const hCtx = heightCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, size, size).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = size;
  outCanvas.height = size;
  const nCtx = outCanvas.getContext('2d')!;
  const dstImg = nCtx.createImageData(size, size);
  const dst = dstImg.data;

  const sample = (x: number, y: number): number => {
    const wx = (x + size) % size;
    const wy = (y + size) % size;
    return src[(wy * size + wx) * 4] / 255;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dZ = 1.0;
      const len = Math.sqrt(dX * dX + dY * dY + dZ * dZ) || 1;

      const idx = (y * size + x) * 4;
      dst[idx] = clampByte(((-dX / len) * 0.5 + 0.5) * 255);
      dst[idx + 1] = clampByte(((-dY / len) * 0.5 + 0.5) * 255);
      dst[idx + 2] = clampByte(((dZ / len) * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  nCtx.putImageData(dstImg, 0, 0);
  return outCanvas;
}

function configureTexture(
  tex: THREE.Texture,
  colorSpace: THREE.ColorSpace,
  maxAnisotropy: number,
  repeat = 1,
): THREE.Texture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = colorSpace;
  tex.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}

function loadImageTexture(
  dataUrl: string,
  colorSpace: THREE.ColorSpace,
  maxAnisotropy: number,
  onReady?: () => void,
): THREE.Texture {
  const img = new Image();
  const tex = new THREE.Texture(img);
  configureTexture(tex, colorSpace, maxAnisotropy, 1);
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    tex.needsUpdate = true;
    onReady?.();
  };
  img.src = dataUrl;
  return tex;
}

/**
 * Generates deterministic 512x512 procedural PBR maps (albedo, roughness, normal)
 * with optional user-uploaded image overrides.
 */
export function generateProceduralPbrSet(
  mat: MaterialModelo,
  maxAnisotropy = 4,
  onAsyncTextureReady?: () => void,
): PbrTextureSet {
  const size = 512;
  const seed = hashSeed(`${mat.id}_${mat.padrao_procedural}_${mat.cor_base_hex}_${mat.descricao_textura}`);
  const rand = createPrng(seed);
  const [br, bg, bb] = hexToRgb(mat.cor_base_hex);
  const [ar, ag, ab] = mat.accentHex
    ? hexToRgb(mat.accentHex)
    : [clampByte(br * 0.72), clampByte(bg * 0.72), clampByte(bb * 0.72)];
  const weathering = mat.weathering ?? 0.45;
  const grainScale = Math.max(0.5, Math.min(2.5, mat.grainScale ?? 1));

  // Albedo canvas
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;

  // Height/roughness canvas
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  // Dedicated height canvas for Sobel normal map so color/roughness variation never produces fake 3D blister bubbles
  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = size;
  heightCanvas.height = size;
  const hCtx = heightCanvas.getContext('2d')!;
  hCtx.fillStyle = 'rgb(128,128,128)';
  hCtx.fillRect(0, 0, size, size);

  const baseRoughByte = clampByte(Math.max(0.06, Math.min(0.98, mat.roughness)) * 255);
  ctx.fillStyle = rgbCss(br, bg, bb);
  ctx.fillRect(0, 0, size, size);
  rCtx.fillStyle = rgbCss(baseRoughByte, baseRoughByte, baseRoughByte);
  rCtx.fillRect(0, 0, size, size);

  const pattern = mat.padrao_procedural;
  let normalStrength = 1.4;

  // Helper: soft organic radial cloud (no hard ring edges!)
  const paintSoftPatch = (
    targetCtx: CanvasRenderingContext2D,
    x: number,
    y: number,
    rad: number,
    r: number,
    g: number,
    b: number,
    alpha: number,
  ) => {
    const grad = targetCtx.createRadialGradient(x, y, 0, x, y, rad);
    grad.addColorStop(0, rgbCss(r, g, b, alpha));
    grad.addColorStop(0.55, rgbCss(r, g, b, alpha * 0.45));
    grad.addColorStop(1, rgbCss(r, g, b, 0));
    targetCtx.fillStyle = grad;
    targetCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  };

  if (pattern === 'stone_medieval') {
    normalStrength = 2.2;
    const rows = Math.round(8 * grainScale);
    const rowH = size / rows;
    ctx.strokeStyle = rgbCss(br * 0.34, bg * 0.34, bb * 0.36, 0.92);
    ctx.lineWidth = 4;
    rCtx.strokeStyle = rgbCss(245, 245, 245, 0.95);
    rCtx.lineWidth = 5;
    hCtx.strokeStyle = 'rgb(42,42,42)';
    hCtx.lineWidth = 5;

    for (let row = 0; row < rows; row++) {
      const y = row * rowH;
      const cols = 4 + (row % 2);
      const offset = (row % 2) * (size / cols) * 0.5;
      for (let col = -1; col <= cols; col++) {
        const w = size / cols;
        const x = col * w + offset;
        const shade = 0.84 + rand() * 0.3;
        ctx.fillStyle = rgbCss(br * shade, bg * shade, bb * shade);
        ctx.fillRect(x + 2, y + 2, w - 4, rowH - 4);
        ctx.strokeRect(x, y, w, rowH);

        const rVal = clampByte(baseRoughByte * (0.85 + rand() * 0.28));
        rCtx.fillStyle = rgbCss(rVal, rVal, rVal);
        rCtx.fillRect(x + 2, y + 2, w - 4, rowH - 4);
        rCtx.strokeRect(x, y, w, rowH);

        const hVal = clampByte(132 + rand() * 54);
        hCtx.fillStyle = rgbCss(hVal, hVal, hVal);
        hCtx.fillRect(x + 3, y + 3, w - 6, rowH - 6);
        hCtx.strokeRect(x, y, w, rowH);
      }
    }
    // Fine pitting & moss weathering
    for (let i = 0; i < 600; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const rad = 1 + rand() * 3.2;
      const dark = rand() > 0.35;
      ctx.fillStyle = dark
        ? rgbCss(ar * 0.5, ag * 0.55, ab * 0.5, 0.2 * weathering + 0.06)
        : rgbCss(br * 1.16, bg * 1.16, bb * 1.14, 0.14);
      ctx.fillRect(x, y, rad, rad);
      hCtx.fillStyle = dark ? 'rgba(95,95,95,0.28)' : 'rgba(170,170,170,0.2)';
      hCtx.fillRect(x, y, rad, rad);
    }
  } else if (pattern === 'concrete' || pattern === 'plaster') {
    normalStrength = pattern === 'concrete' ? 1.25 : 0.65;
    // Soft cloud mottling (no hard-edged circles!)
    for (let i = 0; i < 110; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const rad = 28 + rand() * 82;
      const delta = (rand() - 0.5) * 26 * (0.5 + weathering);
      paintSoftPatch(ctx, x, y, rad, br + delta, bg + delta, bb + delta, 0.14);

      const rDelta = clampByte(baseRoughByte + (rand() - 0.5) * 42);
      paintSoftPatch(rCtx, x, y, rad * 0.9, rDelta, rDelta, rDelta, 0.18);

      const hDelta = clampByte(128 + (rand() - 0.5) * 24);
      paintSoftPatch(hCtx, x, y, rad * 0.75, hDelta, hDelta, hDelta, 0.14);
    }
    if (pattern === 'concrete') {
      ctx.strokeStyle = rgbCss(br * 0.62, bg * 0.62, bb * 0.64, 0.42);
      ctx.lineWidth = 2;
      hCtx.strokeStyle = 'rgba(72,72,72,0.65)';
      hCtx.lineWidth = 2;
      for (let g = 1; g <= 3; g++) {
        const pos = (size / 4) * g;
        ctx.beginPath();
        ctx.moveTo(0, pos);
        ctx.lineTo(size, pos);
        ctx.stroke();
        hCtx.beginPath();
        hCtx.moveTo(0, pos);
        hCtx.lineTo(size, pos);
        hCtx.stroke();
      }
      // Subtle tie-rod dimples
      for (let gx = 64; gx < size; gx += 128) {
        for (let gy = 64; gy < size; gy += 128) {
          paintSoftPatch(ctx, gx, gy, 5, br * 0.45, bg * 0.45, bb * 0.48, 0.6);
          paintSoftPatch(hCtx, gx, gy, 4, 80, 80, 80, 0.55);
        }
      }
    }
  } else if (pattern === 'asphalt') {
    normalStrength = 1.65;
    for (let i = 0; i < 4200; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const s = 1 + rand() * 2.4;
      const v = (rand() - 0.5) * 52;
      ctx.fillStyle = rgbCss(br + v, bg + v, bb + v, 0.52);
      ctx.fillRect(x, y, s, s);
      const rv = clampByte(baseRoughByte + (rand() - 0.5) * 65);
      rCtx.fillStyle = rgbCss(rv, rv, rv, 0.5);
      rCtx.fillRect(x, y, s, s);
      const hv = clampByte(128 + (rand() - 0.5) * 68);
      hCtx.fillStyle = rgbCss(hv, hv, hv, 0.45);
      hCtx.fillRect(x, y, s, s);
    }
    // Fine tar cracks
    ctx.strokeStyle = rgbCss(br * 0.35, bg * 0.35, bb * 0.38, 0.5);
    ctx.lineWidth = 1.5;
    for (let c = 0; c < 4; c++) {
      let cx = rand() * size;
      let cy = rand() * size;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let step = 0; step < 12; step++) {
        cx += (rand() - 0.5) * 44;
        cy += (rand() - 0.5) * 44;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
  } else if (pattern === 'wood') {
    normalStrength = 1.5;
    const planks = Math.round(6 * grainScale);
    const plankW = size / planks;
    for (let p = 0; p < planks; p++) {
      const x0 = p * plankW;
      const tone = 0.88 + rand() * 0.22;
      ctx.fillStyle = rgbCss(br * tone, bg * tone, bb * tone);
      ctx.fillRect(x0, 0, plankW, size);

      for (let g = 0; g < 22; g++) {
        const gx = x0 + rand() * plankW;
        ctx.strokeStyle = rgbCss(br * 0.65, bg * 0.58, bb * 0.5, 0.22);
        ctx.lineWidth = 1 + rand() * 1.5;
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        for (let y = 0; y <= size; y += 32) {
          ctx.lineTo(gx + Math.sin(y * 0.02 + g) * 3.5, y);
        }
        ctx.stroke();

        hCtx.strokeStyle = 'rgba(112,112,112,0.22)';
        hCtx.beginPath();
        hCtx.moveTo(gx, 0);
        hCtx.lineTo(gx, size);
        hCtx.stroke();
      }

      // Plank seam
      ctx.fillStyle = rgbCss(br * 0.35, bg * 0.3, bb * 0.25, 0.85);
      ctx.fillRect(x0, 0, 2.5, size);
      rCtx.fillStyle = 'rgba(245,245,245,0.85)';
      rCtx.fillRect(x0, 0, 3, size);
      hCtx.fillStyle = 'rgb(48,48,48)';
      hCtx.fillRect(x0, 0, 3, size);
    }
  } else if (pattern === 'metal_painted') {
    // Clean automotive / architectural painted sheet metal — micro-flake clearcoat + crisp panel seams, ZERO rust bubbles!
    normalStrength = 0.45;
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, rgbCss(br * 1.06, bg * 1.06, bb * 1.07));
    grad.addColorStop(0.5, rgbCss(br, bg, bb));
    grad.addColorStop(1, rgbCss(br * 0.92, bg * 0.92, bb * 0.94));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Subtle metallic flake shimmer
    for (let i = 0; i < 1400; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const delta = (rand() - 0.5) * 14;
      ctx.fillStyle = rgbCss(br + delta, bg + delta, bb + delta, 0.14);
      ctx.fillRect(x, y, 1.5, 1.5);
    }

    // Crisp recessed sheet-metal panel line at tile edges
    ctx.strokeStyle = rgbCss(br * 0.42, bg * 0.42, bb * 0.45, 0.55);
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, size - 2, size - 2);
    hCtx.strokeStyle = 'rgb(88,88,88)';
    hCtx.lineWidth = 2;
    hCtx.strokeRect(1, 1, size - 2, size - 2);
  } else if (pattern === 'metal_clean') {
    // Clean brushed stainless steel / aluminum — fine directional grain + crisp edge seam, ZERO rust!
    normalStrength = 0.65;
    for (let i = 0; i < 650; i++) {
      const y = rand() * size;
      const shade = (rand() - 0.5) * 18;
      ctx.fillStyle = rgbCss(br + shade, bg + shade, bb + shade, 0.22);
      ctx.fillRect(0, y, size, 1 + rand() * 1.5);
      const rv = clampByte(baseRoughByte + (rand() - 0.5) * 28);
      rCtx.fillStyle = rgbCss(rv, rv, rv, 0.24);
      rCtx.fillRect(0, y, size, 1.5);
      const hv = clampByte(128 + (rand() - 0.5) * 16);
      hCtx.fillStyle = rgbCss(hv, hv, hv, 0.2);
      hCtx.fillRect(0, y, size, 1);
    }
    ctx.strokeStyle = rgbCss(br * 0.55, bg * 0.55, bb * 0.58, 0.5);
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, size - 4, size - 4);
    hCtx.strokeStyle = 'rgb(84,84,84)';
    hCtx.lineWidth = 2;
    hCtx.strokeRect(2, 2, size - 4, size - 4);
  } else if (pattern === 'metal_rusted' || pattern === 'military_olive') {
    normalStrength = 0.85;
    // Fine brushed metal streaks
    for (let i = 0; i < 420; i++) {
      const y = rand() * size;
      const shade = (rand() - 0.5) * 20;
      ctx.fillStyle = rgbCss(br + shade, bg + shade, bb + shade, 0.2);
      ctx.fillRect(0, y, size, 1 + rand() * 1.8);
      const rv = clampByte(baseRoughByte + (rand() - 0.5) * 34);
      rCtx.fillStyle = rgbCss(rv, rv, rv, 0.22);
      rCtx.fillRect(0, y, size, 1.5);
    }
    // Crisp panel seam + subtle edge rivets
    ctx.strokeStyle = rgbCss(br * 0.45, bg * 0.45, bb * 0.45, 0.55);
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 4, size - 8, size - 8);
    hCtx.strokeStyle = 'rgb(76,76,76)';
    hCtx.lineWidth = 2;
    hCtx.strokeRect(4, 4, size - 8, size - 8);

    if (pattern === 'metal_rusted') {
      // Realistic soft organic oxidation streaks & bottom-edge patina (NO cartoon circles!)
      const grimeAlpha = Math.min(0.45, 0.14 + weathering * 0.26);
      for (let i = 0; i < Math.round(38 * (0.4 + weathering)); i++) {
        const x = rand() * size;
        const y = rand() * size;
        const rad = 22 + rand() * 64;
        paintSoftPatch(ctx, x, y, rad, 118 + rand() * 34, 58 + rand() * 20, 30 + rand() * 12, grimeAlpha * 0.6);
        paintSoftPatch(rCtx, x, y, rad, 224, 224, 224, grimeAlpha * 0.7);
      }
      // Vertical rain/rust drip streaks from seams
      for (let s = 0; s < 26; s++) {
        const sx = rand() * size;
        const sy = rand() * (size * 0.45);
        const len = 32 + rand() * 140;
        const g = ctx.createLinearGradient(sx, sy, sx, sy + len);
        g.addColorStop(0, rgbCss(96, 48, 26, grimeAlpha * 0.7));
        g.addColorStop(1, rgbCss(96, 48, 26, 0));
        ctx.fillStyle = g;
        ctx.fillRect(sx - 2, sy, 2 + rand() * 4, len);
      }
      // Micro-grain pitting
      for (let i = 0; i < 850; i++) {
        const px = rand() * size;
        const py = rand() * size;
        const ps = 1 + rand() * 2.5;
        ctx.fillStyle = rgbCss(102, 52, 28, 0.16 * weathering);
        ctx.fillRect(px, py, ps, ps);
        hCtx.fillStyle = 'rgba(105,105,105,0.22)';
        hCtx.fillRect(px, py, ps, ps);
      }
    } else {
      // Matte military olive dust / soft edge wear
      for (let i = 0; i < 65; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const rad = 24 + rand() * 68;
        paintSoftPatch(ctx, x, y, rad, ar, ag, ab, 0.1 * weathering + 0.04);
      }
    }
  } else if (pattern === 'rubber') {
    normalStrength = 1.6;
    const step = 32;
    for (let y = 0; y < size; y += step) {
      for (let x = 0; x < size; x += step) {
        const alt = ((x / step + y / step) % 2) === 0;
        ctx.fillStyle = alt ? rgbCss(br * 1.12, bg * 1.12, bb * 1.15) : rgbCss(br * 0.72, bg * 0.72, bb * 0.76);
        ctx.fillRect(x + 3, y + 3, step - 6, step - 6);
        rCtx.fillStyle = alt ? 'rgba(170,170,170,0.85)' : 'rgba(240,240,240,0.9)';
        rCtx.fillRect(x + 3, y + 3, step - 6, step - 6);
        hCtx.fillStyle = alt ? 'rgb(165,165,165)' : 'rgb(96,96,96)';
        hCtx.fillRect(x + 3, y + 3, step - 6, step - 6);
      }
    }
  } else if (pattern === 'fabric') {
    normalStrength = 1.1;
    const weave = 8;
    for (let y = 0; y < size; y += weave) {
      for (let x = 0; x < size; x += weave) {
        const parity = ((x + y) / weave) % 2 === 0;
        const f = parity ? 1.07 : 0.91;
        ctx.fillStyle = rgbCss(br * f, bg * f, bb * f);
        ctx.fillRect(x, y, weave, weave);
        rCtx.fillStyle = parity ? 'rgba(220,220,220,0.75)' : 'rgba(185,185,185,0.75)';
        rCtx.fillRect(x, y, weave, weave);
        hCtx.fillStyle = parity ? 'rgb(144,144,144)' : 'rgb(112,112,112)';
        hCtx.fillRect(x, y, weave, weave);
      }
    }
  } else if (pattern === 'glass') {
    normalStrength = 0.2;
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, rgbCss(br * 1.18, bg * 1.2, bb * 1.24, 1));
    grad.addColorStop(0.5, rgbCss(br, bg, bb, 1));
    grad.addColorStop(1, rgbCss(br * 0.78, bg * 0.85, bb * 0.92, 1));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 20;
    ctx.beginPath();
    ctx.moveTo(-40, 120);
    ctx.lineTo(260, -40);
    ctx.moveTo(140, size + 40);
    ctx.lineTo(size + 40, 140);
    ctx.stroke();
    rCtx.fillStyle = 'rgba(22,22,22,1)';
    rCtx.fillRect(0, 0, size, size);
  }

  // Fine high-frequency micro-grain
  const noiseDots = pattern === 'glass' || pattern === 'metal_painted' ? 120 : 750;
  for (let i = 0; i < noiseDots; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const d = (rand() - 0.5) * 18;
    ctx.fillStyle = rgbCss(br + d, bg + d, bb + d, 0.12);
    ctx.fillRect(x, y, 2, 2);
  }

  const normalCanvas = buildSobelNormalCanvas(heightCanvas, normalStrength);

  const albedo: THREE.Texture = mat.customAlbedoUrl
    ? loadImageTexture(mat.customAlbedoUrl, THREE.SRGBColorSpace, maxAnisotropy, onAsyncTextureReady)
    : configureTexture(new THREE.CanvasTexture(albedoCanvas), THREE.SRGBColorSpace, maxAnisotropy, 1);

  const roughness: THREE.Texture = mat.customRoughnessUrl
    ? loadImageTexture(mat.customRoughnessUrl, THREE.NoColorSpace, maxAnisotropy, onAsyncTextureReady)
    : configureTexture(new THREE.CanvasTexture(roughCanvas), THREE.NoColorSpace, maxAnisotropy, 1);

  const normal: THREE.Texture = mat.customNormalUrl
    ? loadImageTexture(mat.customNormalUrl, THREE.NoColorSpace, maxAnisotropy, onAsyncTextureReady)
    : configureTexture(new THREE.CanvasTexture(normalCanvas), THREE.NoColorSpace, maxAnisotropy, 1);

  const previewDataUrl = mat.customAlbedoUrl || albedoCanvas.toDataURL('image/png');

  return {
    albedo,
    roughness,
    normal,
    previewDataUrl,
    dispose: () => {
      albedo.dispose();
      roughness.dispose();
      normal.dispose();
    },
  };
}

/**
 * Generates a crisp transparent-background decal texture from DecalModelo
 * or loads the user's custom uploaded transparent PNG.
 */
export function generateDecalTexture(
  decal: DecalModelo,
  maxAnisotropy = 4,
  onReady?: () => void,
): THREE.Texture {
  if (decal.customImageUrl) {
    const img = new Image();
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      tex.needsUpdate = true;
      onReady?.();
    };
    img.src = decal.customImageUrl;
    return tex;
  }

  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const label = (decal.texto_ou_descricao || 'DECAL').trim();
  const fg = decal.cor_texto_hex || '#f5f2e6';
  const bg = decal.cor_fundo_hex;
  const isLedSign = /(letreiro|led|display|destino|linha|rota|centro|estacao|terminal)/i.test(
    `${decal.id} ${label}`,
  );

  if (isLedSign) {
    // Crisp dark-glass LED matrix destination display (glowing amber/cyan pixels)
    ctx.fillStyle = bg || '#080c12';
    ctx.fillRect(8, 22, w - 16, h - 44);
    ctx.strokeStyle = '#242e3d';
    ctx.lineWidth = 6;
    ctx.strokeRect(11, 25, w - 22, h - 50);

    // Subtle LED dot grid background
    ctx.fillStyle = 'rgba(255,190,80,0.06)';
    for (let gy = 38; gy < h - 34; gy += 12) {
      for (let gx = 24; gx < w - 20; gx += 12) {
        ctx.fillRect(gx, gy, 3, 3);
      }
    }

    const displayText = label.slice(0, 22);
    const fontSize = displayText.length > 15 ? 44 : 56;
    ctx.save();
    ctx.font = `800 ${fontSize}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = decal.cor_texto_hex || '#ffaa2b';
    ctx.shadowBlur = 16;
    ctx.fillStyle = decal.cor_texto_hex || '#ffc44d';
    ctx.fillText(displayText, w / 2, h / 2 + 2);
    ctx.restore();
  } else if (decal.tipo === 'emblema' && (label.includes('★') || /estrela|star/i.test(label))) {
    // 5-point crisp white military star
    const cx = w / 2;
    const cy = h / 2;
    const outerR = Math.min(w, h) * 0.42;
    const innerR = outerR * 0.39;
    ctx.save();
    ctx.fillStyle = fg;
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 4;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  } else if (decal.tipo === 'placa') {
    // Framed metallic road/license plate
    ctx.fillStyle = bg || '#e8ebf0';
    ctx.fillRect(18, 28, w - 36, h - 56);
    ctx.fillStyle = '#18428c';
    ctx.fillRect(18, 28, w - 36, 36);
    ctx.strokeStyle = '#141820';
    ctx.lineWidth = 8;
    ctx.strokeRect(22, 32, w - 44, h - 64);

    ctx.fillStyle = '#10141c';
    ctx.font = 'bold 72px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label.slice(0, 14), w / 2, h / 2 + 18);
  } else if (decal.tipo === 'pichacao') {
    // Spray-paint graffiti style with drips
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-0.06);
    const fontSize = label.length > 14 ? 54 : 68;
    ctx.font = `900 ${fontSize}px "Bricolage Grotesque", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(10,12,16,0.92)';
    ctx.strokeText(label.slice(0, 20), 0, 0);
    ctx.fillStyle = decal.cor_texto_hex || '#f05a28';
    ctx.fillText(label.slice(0, 20), 0, 0);
    const rand = createPrng(hashSeed(label));
    for (let i = 0; i < 42; i++) {
      const dx = (rand() - 0.5) * (w * 0.72);
      const dy = (rand() - 0.5) * (h * 0.55);
      ctx.fillStyle = decal.cor_texto_hex || '#f05a28';
      ctx.globalAlpha = 0.22 + rand() * 0.35;
      ctx.beginPath();
      ctx.arc(dx, dy, 1.5 + rand() * 3.0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (decal.tipo === 'pintura') {
    // Heraldic crest / decorative painted banner
    ctx.fillStyle = bg || '#7a1c22';
    ctx.beginPath();
    ctx.moveTo(120, 24);
    ctx.lineTo(w - 120, 24);
    ctx.lineTo(w - 120, h - 88);
    ctx.lineTo(w / 2, h - 18);
    ctx.lineTo(120, h - 88);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 9;
    ctx.strokeStyle = '#d4a644';
    ctx.stroke();

    ctx.fillStyle = '#f5d27a';
    ctx.font = 'bold 42px "Bricolage Grotesque", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label.slice(0, 16), w / 2, h / 2 - 8);
  } else if (decal.tipo === 'logo') {
    if (bg) {
      ctx.fillStyle = bg;
      ctx.fillRect(14, 42, w - 28, h - 84);
    }
    const fontSize = label.length > 14 ? 46 : 56;
    ctx.fillStyle = fg;
    ctx.font = `800 ${fontSize}px "Bricolage Grotesque", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.strokeText(label.slice(0, 22), w / 2, h / 2);
    ctx.fillText(label.slice(0, 22), w / 2, h / 2);
  } else {
    // numeracao / default crisp military or industrial stencil
    const fontSize = label.length > 14 ? 50 : 64;
    ctx.fillStyle = fg;
    ctx.font = `800 ${fontSize}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.strokeText(label.slice(0, 22), w / 2, h / 2);
    ctx.fillText(label.slice(0, 22), w / 2, h / 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}
