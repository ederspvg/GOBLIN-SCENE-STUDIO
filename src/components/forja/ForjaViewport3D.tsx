import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Eye,
  Footprints,
  Layers,
  Moon,
  MousePointerClick,
  Sun,
  Sunrise,
  Sunset,
  Wind,
} from 'lucide-react';
import { SHADER_PRESETS } from '../../../shared/forjaShaders';
import type {
  CameraViewPreset,
  LightingStudioState,
  LodNivel,
  ModeloJson,
  ShaderPresetId,
  ViewportStats,
} from '../../../shared/forjaTypes';
import {
  createAtmosphereRig,
  formatTimeOfDay,
  getTimeOfDayLabel,
  type AtmosphereRig,
} from '../../forja/atmosphereRig';
import { exportModelGlb } from '../../forja/exporters';
import {
  applyArticulationValues,
  buildHierarchicalModel,
  type BuiltModelResult,
} from '../../forja/geometryFactory';
import { updateShaderLightUniforms } from '../../forja/shaderEngine';
import {
  generateProceduralPbrSet,
  type PbrTextureSet,
} from '../../forja/textureSynth';

export interface ForjaViewportHandle {
  setCameraPreset: (preset: CameraViewPreset) => void;
  exportGlb: () => Promise<void>;
}

interface ForjaViewport3DProps {
  modelo: ModeloJson;
  lod: LodNivel;
  shaderPreset: ShaderPresetId;
  lighting: LightingStudioState;
  onLightingChange: (patch: Partial<LightingStudioState>) => void;
  cutawayMode: boolean;
  onToggleCutaway: () => void;
  hiddenPartIds: Set<string>;
  selectedPartId: string | null;
  onSelectPart: (partId: string | null) => void;
  articulationValues: Record<string, number>;
  stats: ViewportStats;
  onStatsChange: (stats: ViewportStats) => void;
  onTexturePreviewsReady: (previews: Record<string, string>) => void;
}

interface AxisProjection {
  label: 'X' | 'Y' | 'Z';
  color: string;
  x: number;
  y: number;
  z: number;
  preset: CameraViewPreset;
}

const CAMERA_PRESETS: Array<{ id: CameraViewPreset; label: string }> = [
  { id: 'perspectiva', label: 'Perspectiva' },
  { id: 'frente', label: 'Frente' },
  { id: 'lateral', label: 'Lateral' },
  { id: 'traseira', label: 'Traseira' },
  { id: 'topo', label: 'Topo' },
];

const HUMAN_EYE_HEIGHT = 1.68;
const WORLD_WALK_RADIUS = 215;

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '')
      : String(gl.getParameter(gl.RENDERER) || '');
    return /swiftshader|llvmpipe|software|mesa offscreen|angle.*swiftshader/i.test(renderer);
  } catch {
    return false;
  }
}

function isTypingElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable;
}

export const ForjaViewport3D = forwardRef<ForjaViewportHandle, ForjaViewport3DProps>(
  function ForjaViewport3D(
    {
      modelo,
      lod,
      shaderPreset,
      lighting,
      onLightingChange,
      cutawayMode,
      onToggleCutaway,
      hiddenPartIds,
      selectedPartId,
      onSelectPart,
      articulationValues,
      stats,
      onStatsChange,
      onTexturePreviewsReady,
    },
    ref,
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [activeCameraView, setActiveCameraView] = useState<CameraViewPreset>('perspectiva');
    const [fpMode, setFpMode] = useState(false);
    const [fpFlyMode, setFpFlyMode] = useState(false);
    const [fpPointerLocked, setFpPointerLocked] = useState(false);
    const [fpEyeHeightDisplay, setFpEyeHeightDisplay] = useState(HUMAN_EYE_HEIGHT);

    const [axes, setAxes] = useState<AxisProjection[]>([
      { label: 'X', color: '#ef5350', x: 24, y: 0, z: 0, preset: 'lateral' },
      { label: 'Y', color: '#4caf50', x: 0, y: -24, z: 0, preset: 'topo' },
      { label: 'Z', color: '#42a5f5', x: -16, y: 12, z: 0, preset: 'frente' },
    ]);

    // Stable refs for Three.js scene objects
    const sceneRef = useRef<THREE.Scene | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const atmosphereRef = useRef<AtmosphereRig | null>(null);
    const isSoftwareGlRef = useRef(false);
    const modelContainerRef = useRef<THREE.Group | null>(null);
    const builtModelRef = useRef<BuiltModelResult | null>(null);
    const textureCacheRef = useRef<Map<string, PbrTextureSet>>(new Map());
    const textureSignatureRef = useRef<string>('');
    const lightGroupRef = useRef<THREE.Group | null>(null);
    const lastModelIdRef = useRef<string>('');
    const renderRequestedRef = useRef(false);
    const cameraGoalRef = useRef<{
      pos: THREE.Vector3;
      target: THREE.Vector3;
      active: boolean;
    }>({
      pos: new THREE.Vector3(8, 6, 8),
      target: new THREE.Vector3(0, 1.5, 0),
      active: false,
    });
    const lastGizmoUpdateRef = useRef(0);
    const lastHudHeightUpdateRef = useRef(0);

    // First-person character state refs (read directly in rAF loop for 60fps smoothness)
    const fpModeRef = useRef(false);
    const fpFlyModeRef = useRef(false);
    const fpYawRef = useRef(0);
    const fpPitchRef = useRef(0);
    const fpDragActiveRef = useRef(false);
    const fpLastPointerRef = useRef({ x: 0, y: 0 });
    const fpKeysRef = useRef<Set<string>>(new Set());

    // Latest lighting & callback refs for animation loop
    const lightingRef = useRef(lighting);
    lightingRef.current = lighting;
    const onLightingChangeRef = useRef(onLightingChange);
    onLightingChangeRef.current = onLightingChange;
    const autoTimeAccumRef = useRef(0);
    const shaderPresetRef = useRef(shaderPreset);
    shaderPresetRef.current = shaderPreset;

    const onSelectPartRef = useRef(onSelectPart);
    onSelectPartRef.current = onSelectPart;

    const articulationValuesRef = useRef(articulationValues);
    articulationValuesRef.current = articulationValues;

    const requestRender = () => {
      renderRequestedRef.current = true;
    };

    const syncLightingAndAtmosphere = (
      lightState: LightingStudioState,
      activeShader: ShaderPresetId,
    ) => {
      const scene = sceneRef.current;
      const lightGroup = lightGroupRef.current;
      const renderer = rendererRef.current;
      const atm = atmosphereRef.current;
      const camera = cameraRef.current;
      if (!scene || !lightGroup || !renderer || !atm) return;

      const shaderSpec = SHADER_PRESETS[activeShader];
      const useShadows = lightState.shadowsEnabled && !isSoftwareGlRef.current;
      renderer.shadowMap.enabled = useShadows;

      // Clear previous lights
      while (lightGroup.children.length > 0) {
        lightGroup.remove(lightGroup.children[0]);
      }

      if (lightState.atmosphereEnabled) {
        const computed = atm.update({
          atmosphereEnabled: true,
          timeOfDay: lightState.timeOfDay,
          sunAzimuthOffset: lightState.sunAzimuthOffset,
          studioBgHex: lightState.fogBgColor,
          shadowsEnabled: lightState.shadowsEnabled,
          cameraPosition: camera?.position,
        });

        scene.background = computed.horizonColor.clone();
        scene.fog = new THREE.FogExp2(computed.fogColor, computed.fogDensity);
        scene.environmentIntensity = computed.envIntensity;
        renderer.toneMappingExposure = computed.exposure;

        // Sky-to-Ground Hemisphere ambient fill
        const hemiScale = activeShader === 'realista_terror' ? 0.45 : 1.0;
        const hemi = new THREE.HemisphereLight(
          computed.hemiSkyColor,
          computed.hemiGroundColor,
          computed.hemiIntensity * hemiScale,
        );
        lightGroup.add(hemi);

        // Primary Sun or Moon Directional Key Light
        const keyDist = 85;
        const keyPos = computed.activeLightDir.clone().multiplyScalar(keyDist);
        const userIntensityMult = Math.max(0.25, lightState.intensity / 2.35);
        const dir = new THREE.DirectionalLight(
          computed.keyLightColor,
          computed.keyLightIntensity * userIntensityMult,
        );
        dir.position.copy(keyPos);
        if (useShadows) {
          dir.castShadow = true;
          dir.shadow.mapSize.set(2048, 2048);
          dir.shadow.camera.near = 2;
          dir.shadow.camera.far = 220;
          const extent = 46;
          dir.shadow.camera.left = -extent;
          dir.shadow.camera.right = extent;
          dir.shadow.camera.top = extent;
          dir.shadow.camera.bottom = -extent;
          dir.shadow.bias = -0.0004;
          dir.shadow.normalBias = 0.025;
        }
        lightGroup.add(dir);

        // Subtle cool/warm atmospheric bounce light opposite to Sun/Moon
        const bounce = new THREE.DirectionalLight(
          computed.isNight ? '#2a3d66' : '#8cb6e8',
          computed.isNight ? 0.22 : 0.38,
        );
        bounce.position.set(-keyPos.x * 0.5, Math.max(8, keyPos.y * 0.45), -keyPos.z * 0.5);
        lightGroup.add(bounce);

        if (modelContainerRef.current) {
          updateShaderLightUniforms(modelContainerRef.current, {
            ...lightState,
            position: [keyPos.x, keyPos.y, keyPos.z],
            lightColor: `#${computed.keyLightColor.getHexString()}`,
            intensity: computed.keyLightIntensity * userIntensityMult,
          });
        }
      } else {
        // Classic Dark Studio Mode
        atm.update({
          atmosphereEnabled: false,
          timeOfDay: lightState.timeOfDay,
          sunAzimuthOffset: lightState.sunAzimuthOffset,
          studioBgHex: lightState.fogBgColor,
          shadowsEnabled: lightState.shadowsEnabled,
          cameraPosition: camera?.position,
        });

        const bgHex = lightState.fogBgColor || shaderSpec.defaultBgHex;
        scene.background = new THREE.Color(bgHex);
        scene.fog = new THREE.FogExp2(bgHex, shaderSpec.fogDensity);
        scene.environmentIntensity = 0.65;
        renderer.toneMappingExposure = 1.06;

        const fillIntensity = activeShader === 'realista_terror' ? 0.25 : 0.48;
        const ambient = new THREE.HemisphereLight('#cad7f0', '#23201e', fillIntensity);
        lightGroup.add(ambient);

        const mainColor = new THREE.Color(lightState.lightColor);
        const [lx, ly, lz] = lightState.position;

        if (lightState.lightType === 'directional') {
          const dir = new THREE.DirectionalLight(mainColor, lightState.intensity);
          dir.position.set(lx, ly, lz);
          if (useShadows) {
            dir.castShadow = true;
            dir.shadow.mapSize.set(1024, 1024);
            dir.shadow.camera.near = 0.5;
            dir.shadow.camera.far = Math.max(60, lightState.distance * 2);
            const extent = 34;
            dir.shadow.camera.left = -extent;
            dir.shadow.camera.right = extent;
            dir.shadow.camera.top = extent;
            dir.shadow.camera.bottom = -extent;
            dir.shadow.bias = -0.0005;
          }
          lightGroup.add(dir);
        } else if (lightState.lightType === 'spot') {
          const spot = new THREE.SpotLight(
            mainColor,
            lightState.intensity * 18,
            Math.max(12, lightState.distance),
            Math.PI / 4,
            0.35,
            1.4,
          );
          spot.position.set(lx, ly, lz);
          spot.target.position.set(0, 1, 0);
          if (useShadows) {
            spot.castShadow = true;
            spot.shadow.mapSize.set(1024, 1024);
          }
          lightGroup.add(spot);
          lightGroup.add(spot.target);
        } else if (lightState.lightType === 'point') {
          const pt = new THREE.PointLight(
            mainColor,
            lightState.intensity * 14,
            Math.max(10, lightState.distance),
            1.4,
          );
          pt.position.set(lx, ly, lz);
          if (useShadows) {
            pt.castShadow = true;
            pt.shadow.mapSize.set(1024, 1024);
          }
          lightGroup.add(pt);
        } else {
          const hemi = new THREE.HemisphereLight(mainColor, '#1d2230', lightState.intensity * 1.15);
          hemi.position.set(lx, ly, lz);
          lightGroup.add(hemi);
        }

        const backRim = new THREE.DirectionalLight('#6b88b5', 0.45);
        backRim.position.set(-lx * 0.7, Math.max(4, ly * 0.6), -lz * 0.7);
        lightGroup.add(backRim);

        if (modelContainerRef.current) {
          updateShaderLightUniforms(modelContainerRef.current, lightState);
        }
      }

      requestRender();
    };

    const exitFirstPerson = () => {
      if (!fpModeRef.current) return;
      fpModeRef.current = false;
      setFpMode(false);
      fpDragActiveRef.current = false;
      fpKeysRef.current.clear();

      if (document.pointerLockElement) {
        try {
          document.exitPointerLock();
        } catch {
          // ignore
        }
      }

      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (camera && controls) {
        camera.fov = 48;
        camera.updateProjectionMatrix();
        const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
        controls.target.copy(camera.position).addScaledVector(forward, 7);
        controls.enabled = true;
        controls.update();
      }
      requestRender();
    };

    const enterFirstPerson = () => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      const built = builtModelRef.current;
      if (!camera || !controls) return;

      cameraGoalRef.current.active = false;
      controls.enabled = false;

      // Compute friendly human-scale exterior spawn point in front (+Z) of the model
      const box = new THREE.Box3();
      if (built) {
        built.rootGroup.updateMatrixWorld(true);
        box.setFromObject(built.rootGroup);
      }

      const center = new THREE.Vector3(0, HUMAN_EYE_HEIGHT, 0);
      let spawnZ = 8;
      if (!box.isEmpty()) {
        box.getCenter(center);
        spawnZ = box.max.z + Math.max(4.5, (box.max.x - box.min.x) * 0.35);
      }

      camera.fov = 68;
      camera.updateProjectionMatrix();
      camera.position.set(center.x, HUMAN_EYE_HEIGHT, Math.min(WORLD_WALK_RADIUS - 10, spawnZ));

      // Face smoothly toward the model center at eye level
      const lookDir = new THREE.Vector3(
        center.x - camera.position.x,
        Math.min(center.y, HUMAN_EYE_HEIGHT + 2.2) - camera.position.y,
        center.z - camera.position.z,
      ).normalize();

      fpYawRef.current = Math.atan2(-lookDir.x, -lookDir.z);
      fpPitchRef.current = Math.asin(THREE.MathUtils.clamp(lookDir.y, -0.85, 0.85));
      camera.rotation.order = 'YXZ';
      camera.rotation.set(fpPitchRef.current, fpYawRef.current, 0);

      fpModeRef.current = true;
      fpFlyModeRef.current = false;
      setFpMode(true);
      setFpFlyMode(false);
      setFpEyeHeightDisplay(HUMAN_EYE_HEIGHT);
      requestRender();
    };

    const toggleFirstPerson = () => {
      if (fpModeRef.current) exitFirstPerson();
      else enterFirstPerson();
    };

    const computeCameraPreset = (preset: CameraViewPreset, immediate = false) => {
      if (fpModeRef.current) {
        exitFirstPerson();
      }
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      const built = builtModelRef.current;
      if (!camera || !controls) return;

      const box = new THREE.Box3();
      if (built) {
        built.rootGroup.updateMatrixWorld(true);
        box.setFromObject(built.rootGroup);
      }

      const center = new THREE.Vector3(0, 1.5, 0);
      const size = new THREE.Vector3(4, 3, 4);
      if (!box.isEmpty()) {
        box.getCenter(center);
        box.getSize(size);
      }
      const radius = Math.max(1.8, size.length() * 0.56);
      const dist = radius * 2.15;

      const goalPos = new THREE.Vector3();
      switch (preset) {
        case 'frente':
          goalPos.set(center.x, center.y + size.y * 0.08, center.z + dist);
          break;
        case 'traseira':
          goalPos.set(center.x, center.y + size.y * 0.08, center.z - dist);
          break;
        case 'lateral':
          goalPos.set(center.x + dist, center.y + size.y * 0.08, center.z);
          break;
        case 'topo':
          goalPos.set(center.x, center.y + dist * 1.15, center.z + 0.01);
          break;
        case 'perspectiva':
        default:
          goalPos.set(
            center.x + dist * 0.72,
            center.y + Math.max(1.4, dist * 0.44),
            center.z + dist * 0.72,
          );
          break;
      }

      setActiveCameraView(preset);
      if (immediate || isSoftwareGlRef.current) {
        camera.position.copy(goalPos);
        controls.target.copy(center);
        controls.update();
        cameraGoalRef.current.active = false;
      } else {
        cameraGoalRef.current = {
          pos: goalPos,
          target: center.clone(),
          active: true,
        };
      }
      requestRender();
    };

    useImperativeHandle(ref, () => ({
      setCameraPreset: (preset) => computeCameraPreset(preset, false),
      exportGlb: async () => {
        await exportModelGlb(modelo, textureCacheRef.current, hiddenPartIds, lod);
      },
    }));

    // 1. Initialize WebGLRenderer, Scene, RoomEnvironment, AtmosphereRig, OrbitControls & FPS Controls once
    useEffect(() => {
      const mount = mountRef.current;
      if (!mount) return;

      const probeCanvas = document.createElement('canvas');
      const probeGl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
      const isSwGl = probeGl ? detectSoftwareGl(probeGl) : false;
      isSoftwareGlRef.current = isSwGl;

      const renderer = new THREE.WebGLRenderer({
        antialias: !isSwGl,
        powerPreference: isSwGl ? 'default' : 'high-performance',
        alpha: false,
      });
      renderer.setPixelRatio(isSwGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(mount.clientWidth || 800, mount.clientHeight || 600);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.shadowMap.enabled = !isSwGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      mount.innerHTML = '';
      mount.appendChild(renderer.domElement);
      rendererRef.current = renderer;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#12151c');
      scene.fog = new THREE.FogExp2('#12151c', 0.004);
      sceneRef.current = scene;

      // PMREM neutral studio reflections
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      scene.environmentIntensity = 0.65;

      const camera = new THREE.PerspectiveCamera(
        48,
        (mount.clientWidth || 800) / Math.max(1, mount.clientHeight || 600),
        0.06,
        950,
      );
      camera.position.set(14, 9, 16);
      camera.rotation.order = 'YXZ';
      cameraRef.current = camera;

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = !isSwGl;
      controls.dampingFactor = 0.07;
      controls.maxDistance = 240;
      controls.minDistance = 0.6;
      controls.maxPolarAngle = Math.PI * 0.495;
      controls.target.set(0, 1.5, 0);
      controls.addEventListener('start', () => {
        cameraGoalRef.current.active = false;
      });
      controls.addEventListener('change', () => {
        if (atmosphereRef.current && lightingRef.current.atmosphereEnabled) {
          atmosphereRef.current.skyMesh.position.set(camera.position.x, 0, camera.position.z);
          atmosphereRef.current.stars.position.set(camera.position.x, 0, camera.position.z);
        }
        requestRender();
      });
      controlsRef.current = controls;

      // Expanded 520m Environment + 240m Metric Grid + Sky Dome + Sun & Moon + Stars
      const atmosphere = createAtmosphereRig(isSwGl);
      scene.add(atmosphere.group);
      atmosphereRef.current = atmosphere;

      const lightGroup = new THREE.Group();
      lightGroup.name = 'forja_lights';
      scene.add(lightGroup);
      lightGroupRef.current = lightGroup;

      const modelContainer = new THREE.Group();
      modelContainer.name = 'forja_model_container';
      scene.add(modelContainer);
      modelContainerRef.current = modelContainer;

      // Raycasting (piece picking in Orbit mode + ground/stair following in First-Person mode)
      const raycaster = new THREE.Raycaster();
      const downRaycaster = new THREE.Raycaster();
      const downDir = new THREE.Vector3(0, -1, 0);
      const pointerDownPos = new THREE.Vector2();

      const handlePointerDown = (ev: PointerEvent) => {
        pointerDownPos.set(ev.clientX, ev.clientY);
        if (fpModeRef.current && !document.pointerLockElement) {
          fpDragActiveRef.current = true;
          fpLastPointerRef.current = { x: ev.clientX, y: ev.clientY };
        }
      };

      const handlePointerMove = (ev: PointerEvent) => {
        if (!fpModeRef.current) return;
        const locked = document.pointerLockElement === renderer.domElement;
        if (!locked && !fpDragActiveRef.current) return;

        let dx = 0;
        let dy = 0;
        if (locked) {
          dx = ev.movementX || 0;
          dy = ev.movementY || 0;
        } else {
          dx = ev.clientX - fpLastPointerRef.current.x;
          dy = ev.clientY - fpLastPointerRef.current.y;
          fpLastPointerRef.current = { x: ev.clientX, y: ev.clientY };
        }

        const sens = locked ? 0.0022 : 0.0042;
        fpYawRef.current -= dx * sens;
        fpPitchRef.current = THREE.MathUtils.clamp(
          fpPitchRef.current - dy * sens,
          -Math.PI * 0.47,
          Math.PI * 0.47,
        );
        camera.rotation.order = 'YXZ';
        camera.rotation.set(fpPitchRef.current, fpYawRef.current, 0);
        requestRender();
      };

      const handlePointerUp = (ev: PointerEvent) => {
        fpDragActiveRef.current = false;
        if (fpModeRef.current) return;
        if (ev.button !== 0) return;
        const moved = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
        if (moved > 5) return; // Was an orbit drag
        const rect = renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((ev.clientX - rect.left) / rect.width) * 2 - 1,
          -((ev.clientY - rect.top) / rect.height) * 2 + 1,
        );
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObjects(modelContainer.children, true);
        const validHit = hits.find(
          (h) =>
            h.object instanceof THREE.Mesh &&
            !h.object.userData?.isOutline &&
            !h.object.userData?.isHelper &&
            !h.object.userData?.isDecal &&
            typeof h.object.userData?.pecaId === 'string',
        );
        if (validHit) {
          onSelectPartRef.current(validHit.object.userData.pecaId as string);
        } else {
          onSelectPartRef.current(null);
        }
      };

      const handleDoubleClick = () => {
        if (!fpModeRef.current) return;
        if (document.pointerLockElement !== renderer.domElement) {
          renderer.domElement.requestPointerLock?.();
        }
      };

      const handlePointerLockChange = () => {
        setFpPointerLocked(document.pointerLockElement === renderer.domElement);
      };

      const handleKeyDown = (ev: KeyboardEvent) => {
        if (isTypingElement(document.activeElement)) return;
        const code = ev.code;

        if (code === 'KeyF' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
          ev.preventDefault();
          toggleFirstPerson();
          return;
        }
        if (code === 'Escape' && fpModeRef.current) {
          if (document.pointerLockElement === renderer.domElement) {
            document.exitPointerLock?.();
          } else {
            exitFirstPerson();
          }
          return;
        }
        if (!fpModeRef.current) return;

        if (code === 'KeyG') {
          fpFlyModeRef.current = !fpFlyModeRef.current;
          setFpFlyMode(fpFlyModeRef.current);
          requestRender();
          return;
        }

        if (
          code === 'KeyW' ||
          code === 'KeyA' ||
          code === 'KeyS' ||
          code === 'KeyD' ||
          code === 'ArrowUp' ||
          code === 'ArrowDown' ||
          code === 'ArrowLeft' ||
          code === 'ArrowRight' ||
          code === 'Space' ||
          code === 'KeyE' ||
          code === 'KeyQ' ||
          code === 'KeyC' ||
          code === 'ShiftLeft' ||
          code === 'ShiftRight'
        ) {
          if (code === 'Space' || code.startsWith('Arrow')) {
            ev.preventDefault();
          }
          if (code === 'KeyE' || code === 'Space' || code === 'KeyQ' || code === 'KeyC') {
            if (!fpFlyModeRef.current) {
              fpFlyModeRef.current = true;
              setFpFlyMode(true);
            }
          }
          fpKeysRef.current.add(code);
          requestRender();
        }
      };

      const handleKeyUp = (ev: KeyboardEvent) => {
        fpKeysRef.current.delete(ev.code);
      };

      const handleWindowBlur = () => {
        fpKeysRef.current.clear();
        fpDragActiveRef.current = false;
      };

      renderer.domElement.addEventListener('pointerdown', handlePointerDown);
      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
      renderer.domElement.addEventListener('dblclick', handleDoubleClick);
      document.addEventListener('pointerlockchange', handlePointerLockChange);
      window.addEventListener('keydown', handleKeyDown);
      window.addEventListener('keyup', handleKeyUp);
      window.addEventListener('blur', handleWindowBlur);

      // Resize observer
      const resizeObserver = new ResizeObserver(() => {
        if (!mount) return;
        const w = Math.max(100, mount.clientWidth);
        const h = Math.max(100, mount.clientHeight);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      });
      resizeObserver.observe(mount);

      // Animation / demand render loop
      let rafId = 0;
      let prevTime = performance.now();
      const invQuat = new THREE.Quaternion();
      const vx = new THREE.Vector3();
      const vy = new THREE.Vector3();
      const vz = new THREE.Vector3();
      const moveForward = new THREE.Vector3();
      const moveRight = new THREE.Vector3();
      const moveDelta = new THREE.Vector3();
      const rayOrigin = new THREE.Vector3();

      const updateGizmo = (now: number) => {
        if (now - lastGizmoUpdateRef.current < 48) return;
        lastGizmoUpdateRef.current = now;
        invQuat.copy(camera.quaternion).invert();
        vx.set(1, 0, 0).applyQuaternion(invQuat);
        vy.set(0, 1, 0).applyQuaternion(invQuat);
        vz.set(0, 0, 1).applyQuaternion(invQuat);
        const r = 24;
        const next: AxisProjection[] = [
          { label: 'X', color: '#ef5350', x: vx.x * r, y: -vx.y * r, z: vx.z, preset: 'lateral' },
          { label: 'Y', color: '#4caf50', x: vy.x * r, y: -vy.y * r, z: vy.z, preset: 'topo' },
          { label: 'Z', color: '#42a5f5', x: vz.x * r, y: -vz.y * r, z: vz.z, preset: 'frente' },
        ];
        next.sort((a, b) => a.z - b.z);
        setAxes(next);
      };

      const tick = (now: number) => {
        rafId = window.requestAnimationFrame(tick);
        const dt = Math.min(0.05, (now - prevTime) / 1000);
        prevTime = now;

        let needsDraw = renderRequestedRef.current;

        // Real-time Sun & Moon Day/Night Timelapse Cycle if enabled
        if (lightingRef.current.atmosphereEnabled && lightingRef.current.autoCycleTime) {
          autoTimeAccumRef.current += dt;
          // 1 full 24h cycle every ~48 seconds (0.5h/sec)
          const nextHour = (lightingRef.current.timeOfDay + dt * 0.55) % 24;
          lightingRef.current = { ...lightingRef.current, timeOfDay: nextHour };
          syncLightingAndAtmosphere(lightingRef.current, shaderPresetRef.current);
          if (autoTimeAccumRef.current >= 0.25) {
            autoTimeAccumRef.current = 0;
            onLightingChangeRef.current({ timeOfDay: Number(nextHour.toFixed(2)) });
          }
          needsDraw = true;
        }

        // First-Person Character Movement & Ground/Stair Climbing
        if (fpModeRef.current) {
          const keys = fpKeysRef.current;
          const forwardAxis =
            (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
            (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
          const strafeAxis =
            (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
            (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
          const verticalAxis =
            (keys.has('KeyE') || keys.has('Space') ? 1 : 0) -
            (keys.has('KeyQ') || keys.has('KeyC') ? 1 : 0);

          const isSprinting = keys.has('ShiftLeft') || keys.has('ShiftRight');
          const speed = isSprinting ? 10.5 : 4.4;

          if (forwardAxis !== 0 || strafeAxis !== 0 || verticalAxis !== 0) {
            moveForward.set(-Math.sin(fpYawRef.current), 0, -Math.cos(fpYawRef.current)).normalize();
            moveRight.set(Math.cos(fpYawRef.current), 0, -Math.sin(fpYawRef.current)).normalize();

            moveDelta.set(0, 0, 0);
            moveDelta.addScaledVector(moveForward, forwardAxis);
            moveDelta.addScaledVector(moveRight, strafeAxis);
            if (moveDelta.lengthSq() > 0) {
              moveDelta.normalize().multiplyScalar(speed * dt);
              camera.position.x += moveDelta.x;
              camera.position.z += moveDelta.z;
            }

            if (fpFlyModeRef.current && verticalAxis !== 0) {
              camera.position.y = THREE.MathUtils.clamp(
                camera.position.y + verticalAxis * (isSprinting ? 7.5 : 3.6) * dt,
                0.35,
                140,
              );
            }

            // Clamp within expanded outdoor environment radius
            const rSq = camera.position.x * camera.position.x + camera.position.z * camera.position.z;
            if (rSq > WORLD_WALK_RADIUS * WORLD_WALK_RADIUS) {
              const s = WORLD_WALK_RADIUS / Math.sqrt(rSq);
              camera.position.x *= s;
              camera.position.z *= s;
            }

            needsDraw = true;
          }

          // Ground & Staircase Surface Following when Walking (non-fly mode)
          if (!fpFlyModeRef.current) {
            let floorY = 0;
            const currentFootY = camera.position.y - HUMAN_EYE_HEIGHT;
            // Raycast downward from waist height (+0.95m step-up tolerance for stairs & terraces)
            rayOrigin.set(camera.position.x, Math.max(1.2, currentFootY + 0.95), camera.position.z);
            downRaycaster.set(rayOrigin, downDir);
            downRaycaster.far = Math.max(6, rayOrigin.y + 2);

            const hits = downRaycaster.intersectObjects(modelContainer.children, true);
            for (const h of hits) {
              if (
                h.object instanceof THREE.Mesh &&
                !h.object.userData?.isOutline &&
                !h.object.userData?.isHelper &&
                !h.object.userData?.isDecal
              ) {
                const candidateY = h.point.y;
                if (candidateY <= currentFootY + 0.95 && candidateY > floorY) {
                  floorY = candidateY;
                }
              }
            }

            const targetEyeY = floorY + HUMAN_EYE_HEIGHT;
            if (Math.abs(camera.position.y - targetEyeY) > 0.004) {
              camera.position.y = THREE.MathUtils.damp(camera.position.y, targetEyeY, 12, dt);
              needsDraw = true;
            }
          }

          // Keep sky dome centered on walking character
          if (atmosphereRef.current && lightingRef.current.atmosphereEnabled) {
            atmosphereRef.current.skyMesh.position.set(camera.position.x, 0, camera.position.z);
            atmosphereRef.current.stars.position.set(camera.position.x, 0, camera.position.z);
          }

          if (now - lastHudHeightUpdateRef.current > 120) {
            lastHudHeightUpdateRef.current = now;
            setFpEyeHeightDisplay(camera.position.y);
          }
        } else {
          // Orbit Camera Preset Smooth Transition
          if (cameraGoalRef.current.active) {
            const lambda = 9;
            camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraGoalRef.current.pos.x, lambda, dt);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, cameraGoalRef.current.pos.y, lambda, dt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraGoalRef.current.pos.z, lambda, dt);
            controls.target.x = THREE.MathUtils.damp(controls.target.x, cameraGoalRef.current.target.x, lambda, dt);
            controls.target.y = THREE.MathUtils.damp(controls.target.y, cameraGoalRef.current.target.y, lambda, dt);
            controls.target.z = THREE.MathUtils.damp(controls.target.z, cameraGoalRef.current.target.z, lambda, dt);
            if (
              camera.position.distanceTo(cameraGoalRef.current.pos) < 0.04 &&
              controls.target.distanceTo(cameraGoalRef.current.target) < 0.04
            ) {
              cameraGoalRef.current.active = false;
            }
            needsDraw = true;
          }

          if (controls.enableDamping) {
            controls.update();
          }
        }

        if (needsDraw) {
          renderRequestedRef.current = false;
          renderer.render(scene, camera);
          if (isSwGl) {
            renderer.getContext().finish();
          }
          updateGizmo(now);
        }
      };

      requestRender();
      rafId = window.requestAnimationFrame(tick);

      return () => {
        window.cancelAnimationFrame(rafId);
        resizeObserver.disconnect();
        renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
        renderer.domElement.removeEventListener('dblclick', handleDoubleClick);
        document.removeEventListener('pointerlockchange', handlePointerLockChange);
        window.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('keyup', handleKeyUp);
        window.removeEventListener('blur', handleWindowBlur);
        controls.dispose();
        atmosphere.dispose();
        envTex.dispose();
        pmrem.dispose();
        builtModelRef.current?.dispose();
        for (const set of textureCacheRef.current.values()) {
          set.dispose();
        }
        textureCacheRef.current.clear();
        renderer.dispose();
      };
    }, []);

    // 2. Sync dynamic Lighting Studio + Sun/Moon Atmosphere + Fog + stylized shader uniforms
    useEffect(() => {
      syncLightingAndAtmosphere(lighting, shaderPreset);
    }, [lighting, shaderPreset]);

    // 3. Rebuild procedural/uploaded PBR texture cache only when material texture properties change
    useEffect(() => {
      const renderer = rendererRef.current;
      const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;

      const sig = JSON.stringify(
        modelo.materiais.map((m) => [
          m.id,
          m.cor_base_hex,
          m.padrao_procedural,
          m.roughness,
          m.accentHex || '',
          m.weathering ?? 0.48,
          m.grainScale ?? 1.0,
          m.customAlbedoUrl ? m.customAlbedoUrl.slice(0, 64) : '',
          m.customNormalUrl ? m.customNormalUrl.slice(0, 64) : '',
          m.customRoughnessUrl ? m.customRoughnessUrl.slice(0, 64) : '',
        ]),
      );

      if (sig === textureSignatureRef.current && textureCacheRef.current.size > 0) {
        return;
      }
      textureSignatureRef.current = sig;

      for (const old of textureCacheRef.current.values()) {
        old.dispose();
      }
      textureCacheRef.current.clear();

      const previews: Record<string, string> = {};
      for (const mat of modelo.materiais) {
        const set = generateProceduralPbrSet(mat, maxAniso, () => requestRender());
        textureCacheRef.current.set(mat.id, set);
        previews[mat.id] = set.previewDataUrl;
      }
      onTexturePreviewsReady(previews);
    }, [modelo.materiais]);

    // 4. Rebuild 3D hierarchical scene when model, LOD, shader, cutaway, hidden parts, or selection changes
    useEffect(() => {
      const container = modelContainerRef.current;
      const renderer = rendererRef.current;
      if (!container || !renderer) return;

      if (builtModelRef.current) {
        container.remove(builtModelRef.current.rootGroup);
        builtModelRef.current.dispose();
        builtModelRef.current = null;
      }

      const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      const built = buildHierarchicalModel(modelo, {
        textureCache: textureCacheRef.current,
        shaderPreset,
        lightState: lighting,
        lod,
        cutawayMode,
        hiddenPartIds,
        selectedPartId,
        maxAnisotropy: maxAniso,
        shadowsEnabled: lighting.shadowsEnabled && !isSoftwareGlRef.current,
        onAsyncAssetReady: () => requestRender(),
      });

      builtModelRef.current = built;
      container.add(built.rootGroup);

      // Re-apply current articulation slider values immediately
      applyArticulationValues(built.articulations, articulationValuesRef.current);

      // Ensure stylized shader uniforms reflect current Sun/Moon atmosphere light
      syncLightingAndAtmosphere(lightingRef.current, shaderPreset);

      onStatsChange({
        meshCount: built.meshCount,
        triangleCount: built.triangleCount,
        bounds: built.bounds,
      });

      // Auto-frame when switching to a different model (only when in Orbit mode)
      if (lastModelIdRef.current !== modelo.modelo_id) {
        lastModelIdRef.current = modelo.modelo_id;
        if (!fpModeRef.current) {
          computeCameraPreset('perspectiva', true);
        }
      }

      requestRender();
    }, [modelo, lod, shaderPreset, cutawayMode, hiddenPartIds, selectedPartId, lighting.shadowsEnabled]);

    // 5. Fast live articulation updates without tearing down meshes
    useEffect(() => {
      const built = builtModelRef.current;
      if (!built) return;
      applyArticulationValues(built.articulations, articulationValues);
      requestRender();
    }, [articulationValues]);

    const isNightNow = lighting.timeOfDay < 5.7 || lighting.timeOfDay > 18.4;

    return (
      <div className="relative flex-1 min-w-0 h-full bg-[#0d1016] select-none overflow-hidden">
        {/* Three.js WebGL Mount */}
        <div
          ref={mountRef}
          className={`w-full h-full ${
            fpMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
          }`}
        />

        {/* Subtle Center Reticle in First-Person Character Mode */}
        {fpMode && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-10">
            <div className="relative w-5 h-5 flex items-center justify-center">
              <div className="w-1.5 h-1.5 rounded-full bg-white/85 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
            </div>
          </div>
        )}

        {/* Top-Left Camera, First-Person & Cutaway Control Strip */}
        <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5 z-10 max-w-[calc(100%-100px)]">
          <div className="flex items-center bg-[#12161f]/95 border border-[#252c3b] rounded-md p-0.5 shadow-lg">
            {CAMERA_PRESETS.map((cp) => (
              <button
                key={cp.id}
                type="button"
                onClick={() => computeCameraPreset(cp.id, false)}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors ${
                  !fpMode && activeCameraView === cp.id
                    ? 'bg-[#e89b3c] text-[#0c0e13]'
                    : 'text-[#aeb7c6] hover:text-white hover:bg-[#1e2433]'
                }`}
              >
                {cp.label}
              </button>
            ))}
          </div>

          {/* First-Person Character Mode Toggle */}
          <button
            type="button"
            onClick={toggleFirstPerson}
            title="Navegar pelo cenário em 1ª Pessoa em escala humana (Tecla F)"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border transition-colors shadow-lg ${
              fpMode
                ? 'bg-[#e89b3c] text-[#0c0e13] border-[#e89b3c]'
                : 'bg-[#12161f]/95 text-[#cfd6e3] border-[#252c3b] hover:border-[#3c465c] hover:text-white'
            }`}
          >
            <Footprints className="w-3.5 h-3.5" />
            {fpMode ? 'Sair 1ª Pessoa' : '1ª Pessoa'}
          </button>

          {/* First-Person Sub-Controls (Walk vs Free-Fly + Pointer Lock) */}
          {fpMode && (
            <>
              <button
                type="button"
                onClick={() => {
                  const next = !fpFlyMode;
                  fpFlyModeRef.current = next;
                  setFpFlyMode(next);
                  requestRender();
                }}
                title="Alternar entre caminhar sobre pisos/escadas e voo livre (Tecla G)"
                className={`flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded-md border transition-colors shadow-lg ${
                  fpFlyMode
                    ? 'bg-[#22324c] text-[#9ac8ff] border-[#3d5b8a]'
                    : 'bg-[#12161f]/95 text-[#cfd6e3] border-[#252c3b] hover:text-white'
                }`}
              >
                <Wind className="w-3.5 h-3.5" />
                {fpFlyMode ? 'Voo Livre' : 'Caminhando'}
              </button>

              {!fpPointerLocked && (
                <button
                  type="button"
                  onClick={() => rendererRef.current?.domElement.requestPointerLock?.()}
                  title="Travar o cursor para girar a visão livremente com o mouse (Esc destrava)"
                  className="hidden sm:flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded-md border bg-[#12161f]/95 text-[#aeb7c6] border-[#252c3b] hover:text-white transition-colors shadow-lg"
                >
                  <MousePointerClick className="w-3.5 h-3.5" />
                  Travar Mouse
                </button>
              )}
            </>
          )}

          {/* Interior Cutaway Toggle */}
          <button
            type="button"
            onClick={onToggleCutaway}
            title="Deixa a estrutura externa translúcida para inspecionar interiores"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border transition-colors shadow-lg ${
              cutawayMode
                ? 'bg-[#e89b3c] text-[#0c0e13] border-[#e89b3c]'
                : 'bg-[#12161f]/95 text-[#cfd6e3] border-[#252c3b] hover:border-[#3c465c] hover:text-white'
            }`}
          >
            {cutawayMode ? <Eye className="w-3.5 h-3.5" /> : <Layers className="w-3.5 h-3.5" />}
            Corte Interior
          </button>

          {/* Compact Natural Atmosphere (Sun & Moon) Time-of-Day Strip */}
          {lighting.atmosphereEnabled && (
            <div className="flex items-center gap-1.5 bg-[#12161f]/95 border border-[#252c3b] rounded-md px-2 py-1 shadow-lg">
              {isNightNow ? (
                <Moon className="w-3.5 h-3.5 text-[#9bc0ff] shrink-0" />
              ) : (
                <Sun className="w-3.5 h-3.5 text-[#f4b961] shrink-0" />
              )}
              <span className="text-[11px] font-mono-tabular text-[#e6e8ec] w-10">
                {formatTimeOfDay(lighting.timeOfDay)}
              </span>
              <input
                type="range"
                aria-label="Horário do Sol e Lua"
                min={0}
                max={24}
                step={0.1}
                value={lighting.timeOfDay}
                onChange={(e) =>
                  onLightingChange({
                    timeOfDay: Number(e.target.value),
                    autoCycleTime: false,
                  })
                }
                className="w-20 sm:w-24 h-1.5 cursor-pointer"
              />
              <div className="hidden sm:flex items-center gap-0.5 pl-1 border-l border-[#252c3b]">
                <button
                  type="button"
                  title="Amanhecer (06:20)"
                  onClick={() => onLightingChange({ timeOfDay: 6.33, autoCycleTime: false })}
                  className="p-1 rounded text-[#aeb7c6] hover:text-[#ffab66] hover:bg-[#1e2433]"
                >
                  <Sunrise className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  title="Dia Claro (12:30)"
                  onClick={() => onLightingChange({ timeOfDay: 12.5, autoCycleTime: false })}
                  className="p-1 rounded text-[#aeb7c6] hover:text-[#ffe082] hover:bg-[#1e2433]"
                >
                  <Sun className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  title="Pôr do Sol (17:45)"
                  onClick={() => onLightingChange({ timeOfDay: 17.75, autoCycleTime: false })}
                  className="p-1 rounded text-[#aeb7c6] hover:text-[#ff8a50] hover:bg-[#1e2433]"
                >
                  <Sunset className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  title="Noite com Lua (22:30)"
                  onClick={() => onLightingChange({ timeOfDay: 22.5, autoCycleTime: false })}
                  className="p-1 rounded text-[#aeb7c6] hover:text-[#9bc0ff] hover:bg-[#1e2433]"
                >
                  <Moon className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Top-Right Synced Orientation Axis Gizmo */}
        <div
          className="absolute top-3 right-3 w-[74px] h-[74px] bg-[#12161f]/92 border border-[#252c3b] rounded-md flex items-center justify-center z-10 shadow-lg"
          title="Orientação de Eixos (clique em X, Y ou Z para alinhar câmera)"
        >
          <svg width="70" height="70" viewBox="-35 -35 70 70" className="overflow-visible">
            <circle cx="0" cy="0" r="28" fill="none" stroke="#232a38" strokeWidth="1" />
            {axes.map((ax) => (
              <g
                key={ax.label}
                onClick={() => computeCameraPreset(ax.preset, false)}
                className="cursor-pointer"
              >
                <line
                  x1="0"
                  y1="0"
                  x2={ax.x}
                  y2={ax.y}
                  stroke={ax.color}
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <circle cx={ax.x} cy={ax.y} r="7.5" fill={ax.color} />
                <text
                  x={ax.x}
                  y={ax.y + 3}
                  textAnchor="middle"
                  fill="#0b0d11"
                  fontSize="8.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {ax.label}
                </text>
              </g>
            ))}
          </svg>
        </div>

        {/* Bottom Technical Readout & Interaction Bar (Non-overlapping responsive flex row) */}
        <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-2 z-10 pointer-events-none">
          <div className="pointer-events-auto bg-[#12161f]/95 border border-[#252c3b] rounded-md px-3 py-1.5 text-[11px] text-[#aeb7c6] font-mono-tabular flex flex-wrap items-center gap-x-2.5 gap-y-0.5 shadow-lg max-w-full">
            <span className="text-[#e6e8ec] font-medium font-sans truncate max-w-[200px]">
              {modelo.titulo}
            </span>
            <span className="text-[#455066]">·</span>
            <span>{stats.meshCount} malhas</span>
            <span className="text-[#455066]">·</span>
            <span>{stats.triangleCount.toLocaleString('pt-BR')} tris</span>
            <span className="text-[#455066]">·</span>
            <span>
              {stats.bounds.x.toFixed(1)} × {stats.bounds.y.toFixed(1)} × {stats.bounds.z.toFixed(1)} m
            </span>
            {fpMode && (
              <>
                <span className="text-[#455066]">·</span>
                <span className="text-[#f4b961]">
                  Olho: {fpEyeHeightDisplay.toFixed(2)}m
                </span>
              </>
            )}
            {lighting.atmosphereEnabled && (
              <>
                <span className="text-[#455066]">·</span>
                <span className="text-[#9ec5f8]">
                  {getTimeOfDayLabel(lighting.timeOfDay)} {formatTimeOfDay(lighting.timeOfDay)}
                </span>
              </>
            )}
          </div>

          <div className="hidden lg:flex shrink-0 bg-[#12161f]/90 border border-[#252c3b] rounded-md px-2.5 py-1 text-[10px] text-[#838fa4] font-mono-tabular gap-2">
            {fpMode ? (
              <>
                <span className="text-[#e6e8ec]">WASD: Andar</span>
                <span>·</span>
                <span>Shift: Correr</span>
                <span>·</span>
                <span>Arrastar / Duplo Clique: Olhar</span>
                <span>·</span>
                <span>E/Q: Altura</span>
                <span>·</span>
                <span>G: Chão/Voo</span>
                <span>·</span>
                <span>Esc: Sair</span>
              </>
            ) : (
              <>
                <span>Arrastar: Orbitar</span>
                <span>·</span>
                <span>Direito: Mover</span>
                <span>·</span>
                <span>Scroll: Zoom</span>
                <span>·</span>
                <span>Tecla F: 1ª Pessoa</span>
              </>
            )}
          </div>
        </div>
      </div>
    );
  },
);
