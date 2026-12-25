import * as THREE from 'three';

export interface ComputedAtmosphere {
  sunDir: THREE.Vector3;
  moonDir: THREE.Vector3;
  activeLightDir: THREE.Vector3;
  isNight: boolean;
  sunElevation: number; // -1..1
  dayFactor: number; // 0 (night) .. 1 (day)
  twilightFactor: number; // 0..1 peak near sunrise/sunset
  zenithColor: THREE.Color;
  horizonColor: THREE.Color;
  groundColor: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  keyLightColor: THREE.Color;
  keyLightIntensity: number;
  hemiSkyColor: THREE.Color;
  hemiGroundColor: THREE.Color;
  hemiIntensity: number;
  envIntensity: number;
  starOpacity: number;
  exposure: number;
}

export interface AtmosphereRig {
  group: THREE.Group;
  skyMesh: THREE.Mesh;
  sunGroup: THREE.Group;
  moonGroup: THREE.Group;
  stars: THREE.Points;
  outdoorGround: THREE.Mesh;
  horizonHills: THREE.Mesh;
  metricGrid: THREE.GridHelper;
  shadowPlane: THREE.Mesh;
  update: (params: {
    atmosphereEnabled: boolean;
    timeOfDay: number;
    sunAzimuthOffset: number;
    studioBgHex: string;
    shadowsEnabled: boolean;
    cameraPosition?: THREE.Vector3;
  }) => ComputedAtmosphere;
  dispose: () => void;
}

export function formatTimeOfDay(hours: number): string {
  const norm = ((hours % 24) + 24) % 24;
  const h = Math.floor(norm);
  const m = Math.floor((norm - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getTimeOfDayLabel(hours: number): string {
  const h = ((hours % 24) + 24) % 24;
  if (h >= 5.2 && h < 7.2) return 'Amanhecer';
  if (h >= 7.2 && h < 11.5) return 'Manhã';
  if (h >= 11.5 && h < 16.0) return 'Dia Claro';
  if (h >= 16.0 && h < 17.4) return 'Fim de Tarde';
  if (h >= 17.4 && h < 19.2) return 'Pôr do Sol';
  return 'Noite';
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Computes physically plausible Sun/Moon orbits, sky gradients, fog, and lighting
 * from timeOfDay (0..24h) and sunAzimuthOffset (deg).
 */
export function computeAtmosphereState(
  timeOfDay: number,
  sunAzimuthOffsetDeg: number,
): ComputedAtmosphere {
  const h = ((timeOfDay % 24) + 24) % 24;
  // 06:00 = sunrise (angle 0), 12:00 = noon (PI/2), 18:00 = sunset (PI), 00:00 = midnight (3PI/2)
  const orbitAngle = ((h - 6) / 24) * Math.PI * 2;
  const tiltRad = 0.34; // ~19.5° southern tilt so noon casts sculptural 3D shadows
  const azRad = (sunAzimuthOffsetDeg * Math.PI) / 180;

  const rawSunX = Math.cos(orbitAngle);
  const rawSunY = Math.sin(orbitAngle) * Math.cos(tiltRad);
  const rawSunZ = Math.sin(orbitAngle) * Math.sin(tiltRad) + 0.22 * Math.cos(orbitAngle);

  const sunDir = new THREE.Vector3(rawSunX, rawSunY, rawSunZ).normalize();
  sunDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), azRad);

  const moonDir = sunDir.clone().negate();
  // Slightly elevate moon tilt so moon is nicely visible across the night sky
  moonDir.y = moonDir.y * 0.92 + 0.14;
  moonDir.normalize();

  const sunElev = sunDir.y;
  const dayFactor = smoothstep(-0.08, 0.22, sunElev);
  const twilightFactor = Math.exp(-Math.pow((sunElev - 0.02) / 0.14, 2));
  const isNight = sunElev < -0.02;

  // Sky Palette Interpolation (Night -> Twilight -> Bright Day)
  const nightZenith = new THREE.Color('#050a18');
  const twilightZenith = new THREE.Color('#1d2a52');
  const dayZenith = new THREE.Color('#2868b8');

  const nightHorizon = new THREE.Color('#0f1a33');
  const twilightHorizon = new THREE.Color('#ee7b45');
  const dayHorizon = new THREE.Color('#b6d6f2');

  const nightGround = new THREE.Color('#090d16');
  const twilightGround = new THREE.Color('#2a2326');
  const dayGround = new THREE.Color('#5a6354');

  const zenithColor = nightZenith
    .clone()
    .lerp(dayZenith, dayFactor)
    .lerp(twilightZenith, twilightFactor * 0.7);

  const horizonColor = nightHorizon
    .clone()
    .lerp(dayHorizon, dayFactor)
    .lerp(twilightHorizon, twilightFactor * 0.92);

  const groundColor = nightGround
    .clone()
    .lerp(dayGround, dayFactor)
    .lerp(twilightGround, twilightFactor * 0.55);

  const fogColor = horizonColor.clone().lerp(groundColor, 0.22);
  const fogDensity = THREE.MathUtils.lerp(0.0046, 0.0022, dayFactor);

  // Active key directional light (Sun during day/twilight, Moon during night)
  const activeLightDir = isNight ? moonDir.clone() : sunDir.clone();
  if (activeLightDir.y < 0.12) {
    activeLightDir.y = 0.12;
    activeLightDir.normalize();
  }

  const sunColorNoon = new THREE.Color('#fff9ee');
  const sunColorSunset = new THREE.Color('#ff8e47');
  const moonColor = new THREE.Color('#9bc0ff');

  const keyLightColor = isNight
    ? moonColor
    : sunColorNoon.clone().lerp(sunColorSunset, twilightFactor * 0.85);

  const sunIntensity = THREE.MathUtils.lerp(0.35, 2.85, smoothstep(-0.02, 0.45, sunElev));
  const moonIntensity = 0.95 * smoothstep(-0.02, 0.35, moonDir.y);
  const keyLightIntensity = isNight ? Math.max(0.55, moonIntensity) : sunIntensity;

  const hemiSkyColor = new THREE.Color('#1d2e54')
    .lerp(new THREE.Color('#a8d0f8'), dayFactor)
    .lerp(new THREE.Color('#f0a27a'), twilightFactor * 0.45);
  const hemiGroundColor = new THREE.Color('#0b0e17').lerp(new THREE.Color('#4a493f'), dayFactor);
  const hemiIntensity = THREE.MathUtils.lerp(0.34, 0.78, dayFactor);

  const envIntensity = THREE.MathUtils.lerp(0.24, 0.75, dayFactor);
  const starOpacity = 1 - smoothstep(-0.14, 0.08, sunElev);
  const exposure = THREE.MathUtils.lerp(0.92, 1.08, dayFactor);

  return {
    sunDir,
    moonDir,
    activeLightDir,
    isNight,
    sunElevation: sunElev,
    dayFactor,
    twilightFactor,
    zenithColor,
    horizonColor,
    groundColor,
    fogColor,
    fogDensity,
    keyLightColor,
    keyLightIntensity,
    hemiSkyColor,
    hemiGroundColor,
    hemiIntensity,
    envIntensity,
    starOpacity,
    exposure,
  };
}

function createGlowTexture(innerHex: string, midHex: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, innerHex);
  grad.addColorStop(0.28, midHex);
  grad.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMoonTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#dce5f5';
  ctx.fillRect(0, 0, size, size);

  // Subtle lunar maria & craters
  let seed = 4242;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967295;
  };
  for (let i = 0; i < 42; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 6 + rand() * 28;
    const shade = 165 + Math.floor(rand() * 48);
    ctx.fillStyle = `rgba(${shade}, ${shade + 6}, ${shade + 16}, ${0.18 + rand() * 0.28})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createExpandedGroundTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#4e5848';
  ctx.fillRect(0, 0, size, size);

  // Organic subtle grass/earth variation tileable texture
  let seed = 9137;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967295;
  };

  for (let i = 0; i < 2400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 2 + rand() * 14;
    const gShift = Math.floor((rand() - 0.5) * 26);
    const rr = 72 + Math.floor(gShift * 0.7);
    const gg = 86 + gShift;
    const bb = 64 + Math.floor(gShift * 0.5);
    ctx.fillStyle = `rgba(${rr}, ${gg}, ${bb}, 0.26)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  return tex;
}

function buildHorizonHillsGeometry(): THREE.BufferGeometry {
  // Subtle natural low mountain/hill ring surrounding the 240m playable area so outdoor walks feel grounded
  const radialSegs = 96;
  const innerR = 175;
  const outerR = 310;
  const positions: number[] = [];
  const colors: number[] = [];

  const ridgeHeight = (theta: number) =>
    10 +
    Math.sin(theta * 3 + 0.4) * 6.5 +
    Math.cos(theta * 7 - 1.1) * 4.2 +
    Math.sin(theta * 13 + 2.3) * 2.1;

  for (let i = 0; i < radialSegs; i++) {
    const a0 = (i / radialSegs) * Math.PI * 2;
    const a1 = ((i + 1) / radialSegs) * Math.PI * 2;

    const h0 = ridgeHeight(a0);
    const h1 = ridgeHeight(a1);
    const midR = (innerR + outerR) * 0.52;

    const p0In: [number, number, number] = [Math.cos(a0) * innerR, -0.4, Math.sin(a0) * innerR];
    const p1In: [number, number, number] = [Math.cos(a1) * innerR, -0.4, Math.sin(a1) * innerR];
    const p0Peak: [number, number, number] = [Math.cos(a0) * midR, h0, Math.sin(a0) * midR];
    const p1Peak: [number, number, number] = [Math.cos(a1) * midR, h1, Math.sin(a1) * midR];
    const p0Out: [number, number, number] = [Math.cos(a0) * outerR, -1.0, Math.sin(a0) * outerR];
    const p1Out: [number, number, number] = [Math.cos(a1) * outerR, -1.0, Math.sin(a1) * outerR];

    // Inner slope
    positions.push(...p0In, ...p0Peak, ...p1In, ...p1In, ...p0Peak, ...p1Peak);
    // Outer slope
    positions.push(...p0Peak, ...p0Out, ...p1Peak, ...p1Peak, ...p0Out, ...p1Out);

    const lowCol = [0.24, 0.29, 0.23];
    const hiCol = [0.34, 0.41, 0.36];
    colors.push(
      ...lowCol, ...hiCol, ...lowCol, ...lowCol, ...hiCol, ...hiCol,
      ...hiCol, ...lowCol, ...hiCol, ...hiCol, ...lowCol, ...lowCol,
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the expanded 520m environment, 240m metric grid, procedural sky dome,
 * orbiting Sun, cratered Moon, starfield, and natural distant horizon ridge.
 */
export function createAtmosphereRig(isSoftwareGl: boolean): AtmosphereRig {
  const group = new THREE.Group();
  group.name = 'forja_atmosphere_rig';

  const disposablesGeo: THREE.BufferGeometry[] = [];
  const disposablesMat: THREE.Material[] = [];
  const disposablesTex: THREE.Texture[] = [];

  // 1. Procedural Atmospheric Sky Dome (GLSL gradient + solar Mie halo + lunar glow)
  const skyGeo = new THREE.SphereGeometry(420, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenithColor: { value: new THREE.Color('#2868b8') },
      uHorizonColor: { value: new THREE.Color('#b6d6f2') },
      uGroundColor: { value: new THREE.Color('#5a6354') },
      uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() },
      uMoonDir: { value: new THREE.Vector3(-0.4, -0.7, -0.3).normalize() },
      uDayFactor: { value: 1.0 },
      uTwilightFactor: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGroundColor;
      uniform vec3 uSunDir;
      uniform vec3 uMoonDir;
      uniform float uDayFactor;
      uniform float uTwilightFactor;
      varying vec3 vWorldDir;

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = dir.y;
        vec3 col;
        if (h >= 0.0) {
          float t = pow(clamp(h, 0.0, 1.0), 0.55);
          col = mix(uHorizonColor, uZenithColor, t);
        } else {
          float t = pow(clamp(-h, 0.0, 1.0), 0.45);
          col = mix(uHorizonColor, uGroundColor, t);
        }

        // Solar glow & warm horizon scattering
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float sunHalo = pow(sunDot, 12.0) * (0.28 + uTwilightFactor * 0.55) * smoothstep(-0.15, 0.1, uSunDir.y);
        float sunCore = pow(sunDot, 220.0) * 1.15 * smoothstep(-0.08, 0.06, uSunDir.y);
        vec3 sunTint = mix(vec3(1.0, 0.94, 0.8), vec3(1.0, 0.48, 0.2), uTwilightFactor);
        col += sunTint * (sunHalo + sunCore);

        // Lunar cool atmospheric aureole
        float moonDot = max(dot(dir, normalize(uMoonDir)), 0.0);
        float moonHalo = pow(moonDot, 18.0) * 0.22 * (1.0 - uDayFactor) * smoothstep(-0.08, 0.12, uMoonDir.y);
        col += vec3(0.55, 0.72, 1.0) * moonHalo;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.userData.isHelper = true;
  skyMesh.renderOrder = -10;
  group.add(skyMesh);
  disposablesGeo.push(skyGeo);
  disposablesMat.push(skyMat);

  // 2. Orbiting Visible Sun Disc + Corona
  const sunGroup = new THREE.Group();
  const sunDiscGeo = new THREE.SphereGeometry(11, 20, 14);
  const sunDiscMat = new THREE.MeshBasicMaterial({ color: '#fff8d6', fog: false });
  const sunDisc = new THREE.Mesh(sunDiscGeo, sunDiscMat);
  sunDisc.userData.isHelper = true;
  sunGroup.add(sunDisc);

  const sunGlowTex = createGlowTexture('rgba(255,248,210,0.95)', 'rgba(255,186,92,0.35)');
  const sunSpriteMat = new THREE.SpriteMaterial({
    map: sunGlowTex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const sunGlowSprite = new THREE.Sprite(sunSpriteMat);
  sunGlowSprite.scale.set(68, 68, 1);
  sunGlowSprite.userData.isHelper = true;
  sunGroup.add(sunGlowSprite);
  group.add(sunGroup);
  disposablesGeo.push(sunDiscGeo);
  disposablesMat.push(sunDiscMat, sunSpriteMat);
  disposablesTex.push(sunGlowTex);

  // 3. Orbiting Visible Cratered Moon + Cool Halo
  const moonGroup = new THREE.Group();
  const moonTex = createMoonTexture();
  const moonGeo = new THREE.SphereGeometry(9.5, 22, 16);
  const moonMat = new THREE.MeshBasicMaterial({ map: moonTex, color: '#eef4ff', fog: false });
  const moonDisc = new THREE.Mesh(moonGeo, moonMat);
  moonDisc.userData.isHelper = true;
  moonGroup.add(moonDisc);

  const moonGlowTex = createGlowTexture('rgba(195,220,255,0.6)', 'rgba(110,155,235,0.18)');
  const moonSpriteMat = new THREE.SpriteMaterial({
    map: moonGlowTex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const moonGlowSprite = new THREE.Sprite(moonSpriteMat);
  moonGlowSprite.scale.set(52, 52, 1);
  moonGlowSprite.userData.isHelper = true;
  moonGroup.add(moonGlowSprite);
  group.add(moonGroup);
  disposablesGeo.push(moonGeo);
  disposablesMat.push(moonMat, moonSpriteMat);
  disposablesTex.push(moonTex, moonGlowTex);

  // 4. Night Sky Starfield (650 stars across upper celestial hemisphere)
  const starCount = 650;
  const starPos = new Float32Array(starCount * 3);
  const starCols = new Float32Array(starCount * 3);
  let sSeed = 1337;
  const sRand = () => {
    sSeed = (sSeed * 1664525 + 1013904223) >>> 0;
    return sSeed / 4294967295;
  };
  for (let i = 0; i < starCount; i++) {
    const theta = sRand() * Math.PI * 2;
    const u = 0.04 + sRand() * 0.96; // strictly above horizon
    const phi = Math.acos(u);
    const r = 360;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const tint = sRand();
    if (tint < 0.3) {
      starCols[i * 3] = 0.78; starCols[i * 3 + 1] = 0.88; starCols[i * 3 + 2] = 1.0;
    } else if (tint < 0.7) {
      starCols[i * 3] = 0.98; starCols[i * 3 + 1] = 0.98; starCols[i * 3 + 2] = 1.0;
    } else {
      starCols[i * 3] = 1.0; starCols[i * 3 + 1] = 0.9; starCols[i * 3 + 2] = 0.74;
    }
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCols, 3));
  const starMat = new THREE.PointsMaterial({
    size: 2.2,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.userData.isHelper = true;
  group.add(stars);
  disposablesGeo.push(starGeo);
  disposablesMat.push(starMat);

  // 5. Expanded 520m Outdoor Ground Plane + Horizon Hills
  const groundTex = createExpandedGroundTexture();
  const outdoorGroundGeo = new THREE.CircleGeometry(290, 64);
  const outdoorGroundMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    roughness: 0.94,
    metalness: 0.02,
    color: '#9aa490',
  });
  const outdoorGround = new THREE.Mesh(outdoorGroundGeo, outdoorGroundMat);
  outdoorGround.rotation.x = -Math.PI / 2;
  outdoorGround.position.y = -0.012;
  outdoorGround.receiveShadow = !isSoftwareGl;
  outdoorGround.userData.isHelper = true;
  group.add(outdoorGround);
  disposablesGeo.push(outdoorGroundGeo);
  disposablesMat.push(outdoorGroundMat);
  disposablesTex.push(groundTex);

  const hillsGeo = buildHorizonHillsGeometry();
  const hillsMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.0,
    flatShading: true,
  });
  const horizonHills = new THREE.Mesh(hillsGeo, hillsMat);
  horizonHills.userData.isHelper = true;
  group.add(horizonHills);
  disposablesGeo.push(hillsGeo);
  disposablesMat.push(hillsMat);

  // 6. Expanded 240m x 240m 1-meter Metric Grid + Shadow Plane
  const metricGrid = new THREE.GridHelper(240, 240, 0x4b566b, 0x262e3d);
  metricGrid.position.y = 0.002;
  metricGrid.userData.isHelper = true;
  const gridMats = Array.isArray(metricGrid.material) ? metricGrid.material : [metricGrid.material];
  for (const gm of gridMats) {
    gm.transparent = true;
    gm.opacity = 0.32;
  }
  group.add(metricGrid);

  const shadowGeo = new THREE.PlaneGeometry(240, 240);
  const shadowMat = new THREE.ShadowMaterial({ opacity: 0.34 });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.0;
  shadowPlane.receiveShadow = !isSoftwareGl;
  shadowPlane.userData.isHelper = true;
  group.add(shadowPlane);
  disposablesGeo.push(shadowGeo);
  disposablesMat.push(shadowMat);

  const update: AtmosphereRig['update'] = ({
    atmosphereEnabled,
    timeOfDay,
    sunAzimuthOffset,
    shadowsEnabled,
    cameraPosition,
  }) => {
    const state = computeAtmosphereState(timeOfDay, sunAzimuthOffset);

    skyMesh.visible = atmosphereEnabled;
    sunGroup.visible = atmosphereEnabled && state.sunDir.y > -0.18;
    moonGroup.visible = atmosphereEnabled && state.moonDir.y > -0.18;
    stars.visible = atmosphereEnabled && state.starOpacity > 0.02;
    outdoorGround.visible = atmosphereEnabled;
    horizonHills.visible = atmosphereEnabled;

    // Keep sky dome centered around camera so horizon never clips while walking far in FPS!
    if (cameraPosition) {
      skyMesh.position.set(cameraPosition.x, 0, cameraPosition.z);
      stars.position.set(cameraPosition.x, 0, cameraPosition.z);
    }

    if (atmosphereEnabled) {
      skyMat.uniforms.uZenithColor.value.copy(state.zenithColor);
      skyMat.uniforms.uHorizonColor.value.copy(state.horizonColor);
      skyMat.uniforms.uGroundColor.value.copy(state.groundColor);
      skyMat.uniforms.uSunDir.value.copy(state.sunDir);
      skyMat.uniforms.uMoonDir.value.copy(state.moonDir);
      skyMat.uniforms.uDayFactor.value = state.dayFactor;
      skyMat.uniforms.uTwilightFactor.value = state.twilightFactor;

      const orbitDist = 330;
      const cx = cameraPosition?.x ?? 0;
      const cz = cameraPosition?.z ?? 0;
      sunGroup.position.set(
        cx + state.sunDir.x * orbitDist,
        state.sunDir.y * orbitDist,
        cz + state.sunDir.z * orbitDist,
      );
      sunDiscMat.color.copy(
        new THREE.Color('#fffbe0').lerp(new THREE.Color('#ff823a'), state.twilightFactor * 0.85),
      );

      moonGroup.position.set(
        cx + state.moonDir.x * orbitDist,
        state.moonDir.y * orbitDist,
        cz + state.moonDir.z * orbitDist,
      );

      starMat.opacity = state.starOpacity * 0.92;
      outdoorGround.receiveShadow = shadowsEnabled && !isSoftwareGl;
      shadowPlane.visible = false; // outdoorGround directly receives real colored shadows!

      for (const gm of gridMats) {
        gm.opacity = state.isNight ? 0.22 : 0.16;
      }
    } else {
      shadowPlane.visible = true;
      shadowPlane.receiveShadow = shadowsEnabled && !isSoftwareGl;
      for (const gm of gridMats) {
        gm.opacity = 0.48;
      }
    }

    return state;
  };

  const dispose = () => {
    disposablesGeo.forEach((g) => g.dispose());
    disposablesMat.forEach((m) => m.dispose());
    disposablesTex.forEach((t) => t.dispose());
  };

  return {
    group,
    skyMesh,
    sunGroup,
    moonGroup,
    stars,
    outdoorGround,
    horizonHills,
    metricGrid,
    shadowPlane,
    update,
    dispose,
  };
}
