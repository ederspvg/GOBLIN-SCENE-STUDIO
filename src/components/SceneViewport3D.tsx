import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  GeneratedTextureSet,
  LightingPreset,
  NoirShaderParams,
  PlacedAsset,
  SceneBlueprint,
  Vec3,
} from '../../shared/types';
import { createNoirOutlineMaterial, syncNoirMaterialUniforms } from '../three/noirShader';
import {
  buildArchitectureGroup,
  buildCompositePropGroup,
  buildHumanScaleMannequin,
  type SceneTextures,
} from '../three/sceneBuilder';

export type TransformMode = 'translate' | 'rotate' | 'scale';

export interface SceneViewportHandle {
  resetCamera: () => void;
  focusSelected: () => void;
  snapSelectedToGround: () => void;
  exportBrowserGlb: (sceneId: string) => Promise<void>;
}

interface SceneViewport3DProps {
  blueprint: SceneBlueprint;
  shader: NoirShaderParams;
  preset: LightingPreset;
  useNoirShader: boolean;
  showMannequin: boolean;
  showCollisions: boolean;
  textureSet: GeneratedTextureSet | null;
  applyTextureToScene: boolean;
  selectedAssetId: string | null;
  transformMode: TransformMode;
  gridSnap: boolean;
  activeFloorFilter: number | 'all';
  onSelectAsset: (assetId: string | null) => void;
  onUpdateAssetTransform: (
    assetId: string,
    position: Vec3,
    rotation: Vec3,
    scale: Vec3,
  ) => void;
}

const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _box3 = new THREE.Box3();
const _size = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function disposeObjectTree(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (child.userData?.isCachedGltf) return;
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      if (mesh.userData?.isSharedAsset) return;
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m) => {
        if (m && typeof m.dispose === 'function') m.dispose();
      });
    }
  });
}

function normalizeLoadedGltfModel(sourceScene: THREE.Object3D): THREE.Group {
  const model = sourceScene.clone(true);
  _box3.setFromObject(model);
  _box3.getSize(_size);
  const maxDim = Math.max(_size.x, _size.y, _size.z, 0.01);
  if (maxDim > 4.5) {
    model.scale.setScalar(2.4 / maxDim);
  } else if (maxDim < 0.25) {
    model.scale.setScalar(0.9 / maxDim);
  }
  model.updateMatrixWorld(true);
  _box3.setFromObject(model);
  const center = _box3.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= _box3.min.y;
  model.traverse((c) => {
    c.userData.isSharedAsset = true;
    if ((c as THREE.Mesh).isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
  const wrapper = new THREE.Group();
  wrapper.userData.isCachedGltf = true;
  wrapper.add(model);
  return wrapper;
}

export const SceneViewport3D = forwardRef<SceneViewportHandle, SceneViewport3DProps>(
  function SceneViewport3D(
    {
      blueprint,
      shader,
      preset,
      useNoirShader,
      showMannequin,
      showCollisions,
      textureSet,
      applyTextureToScene,
      selectedAssetId,
      transformMode,
      gridSnap,
      activeFloorFilter,
      onSelectAsset,
      onUpdateAssetTransform,
    },
    ref,
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [contextLost, setContextLost] = useState(false);

    // Refs to Three.js engine instances (never recreate renderer on React re-render)
    const engineRef = useRef<{
      renderer: THREE.WebGLRenderer;
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera;
      orbit: OrbitControls;
      transform: TransformControls;
      keyLight: THREE.DirectionalLight;
      hemiLight: THREE.HemisphereLight;
      rimLight: THREE.DirectionalLight;
      pointLight: THREE.PointLight;
      archContainer: THREE.Group;
      propsContainer: THREE.Group;
      mannequin: THREE.Group;
      gridHelper: THREE.GridHelper;
      assetObjectMap: Map<string, THREE.Object3D>;
      loadedTextures: SceneTextures;
      gltfLoader: GLTFLoader;
      requestRender: () => void;
    } | null>(null);

    const callbacksRef = useRef({ onSelectAsset, onUpdateAssetTransform });
    callbacksRef.current = { onSelectAsset, onUpdateAssetTransform };

    const selectedAssetIdRef = useRef<string | null>(selectedAssetId);
    selectedAssetIdRef.current = selectedAssetId;

    const floorsRef = useRef(blueprint.floors);
    floorsRef.current = blueprint.floors;

    const polyHavenCacheRef = useRef<Map<string, THREE.Object3D>>(new Map());

    // 1. Initialize WebGLRenderer & core Three.js scene ONCE
    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const isSoftwareGl = detectSoftwareGl();
      const renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.setSize(container.clientWidth || 960, container.clientHeight || 600);
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(preset.backgroundHex);
      scene.fog = new THREE.FogExp2(preset.fogHex, preset.fogDensity);

      // Studio PBR Environment reflection (RoomEnvironment)
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      pmrem.dispose();

      const camera = new THREE.PerspectiveCamera(
        48,
        (container.clientWidth || 960) / Math.max(1, container.clientHeight || 600),
        0.1,
        180,
      );
      camera.position.set(12.5, 9.2, 13.5);

      const orbit = new OrbitControls(camera, renderer.domElement);
      orbit.enableDamping = !isSoftwareGl;
      orbit.dampingFactor = 0.06;
      orbit.maxPolarAngle = Math.PI * 0.49;
      orbit.minDistance = 2.5;
      orbit.maxDistance = 55;
      orbit.target.set(0, 1.4, 0);
      orbit.update();

      const transform = new TransformControls(camera, renderer.domElement);
      transform.setMode('translate');
      transform.setSpace('world');
      transform.setSize(0.85);
      const gizmoHelper =
        typeof (transform as unknown as { getHelper?: () => THREE.Object3D }).getHelper ===
        'function'
          ? (transform as unknown as { getHelper: () => THREE.Object3D }).getHelper()
          : (transform as unknown as THREE.Object3D);
      scene.add(gizmoHelper);

      // Lights (3-point studio + local Tapera neon/fire/flashlight point light)
      const keyLight = new THREE.DirectionalLight(preset.keyColor, preset.keyIntensity);
      keyLight.position.set(preset.keyPosition.x, preset.keyPosition.y, preset.keyPosition.z);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -16;
      keyLight.shadow.camera.right = 16;
      keyLight.shadow.camera.top = 16;
      keyLight.shadow.camera.bottom = -16;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
      scene.add(keyLight);

      const hemiLight = new THREE.HemisphereLight(
        preset.fillSkyColor,
        preset.fillGroundColor,
        preset.fillIntensity,
      );
      scene.add(hemiLight);

      const rimLight = new THREE.DirectionalLight(preset.rimColor, preset.rimIntensity);
      rimLight.position.set(preset.rimPosition.x, preset.rimPosition.y, preset.rimPosition.z);
      scene.add(rimLight);

      const pointLight = new THREE.PointLight(
        preset.pointLightColor,
        preset.pointLightIntensity,
        preset.pointLightDistance,
        1.5,
      );
      pointLight.position.set(
        preset.pointLightPosition.x,
        preset.pointLightPosition.y,
        preset.pointLightPosition.z,
      );
      scene.add(pointLight);

      // Subtle architectural grid at Y=0.005 (polygon offset safe)
      const gridHelper = new THREE.GridHelper(36, 36, 0x3b495e, 0x1e2633);
      gridHelper.position.y = 0.005;
      scene.add(gridHelper);

      const archContainer = new THREE.Group();
      archContainer.name = 'ArchContainer';
      scene.add(archContainer);

      const propsContainer = new THREE.Group();
      propsContainer.name = 'PropsContainer';
      scene.add(propsContainer);

      const mannequin = buildHumanScaleMannequin();
      scene.add(mannequin);

      // Coalesced on-demand renderer with Software-WebGL fence pacing
      let frameId = 0;
      let renderBusy = false;
      let renderDirty = false;
      let disposed = false;

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
        gl.flush();
        if (!sync) {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const poll = () => {
          if (disposed) {
            gl.deleteSync(sync);
            return;
          }
          const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      function requestRender() {
        if (disposed) return;
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        frameId = requestAnimationFrame(() => {
          if (disposed) return;
          renderDirty = false;
          orbit.update();
          renderer.render(scene, camera);
          const done = () => {
            renderBusy = false;
            if (renderDirty) requestRender();
          };
          if (isSoftwareGl) afterDraw(done);
          else done();
        });
      }

      orbit.addEventListener('change', requestRender);

      transform.addEventListener('dragging-changed', (event) => {
        const dragging = Boolean((event as unknown as { value: boolean }).value);
        orbit.enabled = !dragging;
        if (!dragging && transform.object) {
          const obj = transform.object;
          const aid = obj.userData?.assetId as string | undefined;
          if (aid) {
            const floorLvl = Number(obj.userData?.floorLevel ?? 0);
            const floorSpec = floorsRef.current?.find((f) => f.level === floorLvl);
            const minFloorY = floorSpec ? floorSpec.elevationY : -6;
            callbacksRef.current.onUpdateAssetTransform(
              aid,
              {
                x: Number(obj.position.x.toFixed(2)),
                y: Number(Math.max(minFloorY, obj.position.y).toFixed(2)),
                z: Number(obj.position.z.toFixed(2)),
              },
              {
                x: Number(obj.rotation.x.toFixed(3)),
                y: Number(obj.rotation.y.toFixed(3)),
                z: Number(obj.rotation.z.toFixed(3)),
              },
              {
                x: Number(obj.scale.x.toFixed(2)),
                y: Number(obj.scale.y.toFixed(2)),
                z: Number(obj.scale.z.toFixed(2)),
              },
            );
          }
        }
        requestRender();
      });

      transform.addEventListener('change', requestRender);

      // Click-to-select placed assets (ignore drag gestures)
      let downX = 0;
      let downY = 0;
      const onPointerDown = (e: PointerEvent) => {
        downX = e.clientX;
        downY = e.clientY;
      };
      const onPointerUp = (e: PointerEvent) => {
        if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
        const rect = renderer.domElement.getBoundingClientRect();
        _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        _raycaster.setFromCamera(_ndc, camera);
        const hits = _raycaster.intersectObjects(propsContainer.children, true);
        if (hits.length > 0) {
          let curr: THREE.Object3D | null = hits[0].object;
          while (curr && !curr.userData?.selectable) {
            curr = curr.parent;
          }
          if (curr?.userData?.assetId) {
            callbacksRef.current.onSelectAsset(String(curr.userData.assetId));
            return;
          }
        }
        callbacksRef.current.onSelectAsset(null);
      };

      const onContextLost = (e: Event) => {
        e.preventDefault();
        setContextLost(true);
      };
      const onContextRestored = () => {
        setContextLost(false);
        requestRender();
      };

      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);
      renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

      const resizeObserver = new ResizeObserver(() => {
        if (disposed || !container) return;
        const w = Math.max(100, container.clientWidth);
        const h = Math.max(100, container.clientHeight);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      });
      resizeObserver.observe(container);

      engineRef.current = {
        renderer,
        scene,
        camera,
        orbit,
        transform,
        keyLight,
        hemiLight,
        rimLight,
        pointLight,
        archContainer,
        propsContainer,
        mannequin,
        gridHelper,
        assetObjectMap: new Map(),
        loadedTextures: {},
        gltfLoader: new GLTFLoader(),
        requestRender,
      };

      requestRender();

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        resizeObserver.disconnect();
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
        transform.detach();
        transform.dispose();
        orbit.dispose();
        disposeObjectTree(archContainer);
        disposeObjectTree(propsContainer);
        disposeObjectTree(mannequin);
        envTex.dispose();
        renderer.dispose();
        engineRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // 2. Sync texture maps when Texture Studio generates/updates textures
    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;

      const loader = new THREE.TextureLoader();
      const maxAniso = eng.renderer.capabilities.getMaxAnisotropy();

      const cleanupPrev = () => {
        eng.loadedTextures.albedo?.dispose();
        eng.loadedTextures.normal?.dispose();
        eng.loadedTextures.roughness?.dispose();
        eng.loadedTextures = {};
      };

      if (!textureSet || !applyTextureToScene) {
        cleanupPrev();
        eng.requestRender();
        return;
      }

      let active = true;
      const loadTex = (url: string, isColor: boolean) =>
        new Promise<THREE.Texture>((resolve, reject) => {
          loader.load(
            url,
            (tex) => {
              tex.wrapS = THREE.RepeatWrapping;
              tex.wrapT = THREE.RepeatWrapping;
              tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
              tex.anisotropy = maxAniso;
              tex.needsUpdate = true;
              resolve(tex);
            },
            undefined,
            reject,
          );
        });

      Promise.all([
        loadTex(textureSet.albedoDataUrl, true),
        loadTex(textureSet.normalDataUrl, false),
        loadTex(textureSet.roughnessDataUrl, false),
      ])
        .then(([albedo, normal, roughness]) => {
          if (!active || !engineRef.current) {
            albedo.dispose();
            normal.dispose();
            roughness.dispose();
            return;
          }
          cleanupPrev();
          eng.loadedTextures = { albedo, normal, roughness };
          // Trigger architecture rebuild via uniform/material assignment
          eng.archContainer.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const mat = (child as THREE.Mesh).material;
              if (mat instanceof THREE.ShaderMaterial && mat.uniforms.uAlbedoMap) {
                mat.uniforms.uAlbedoMap.value = albedo;
                mat.uniforms.uHasAlbedoMap.value = 1.0;
                mat.uniforms.uNormalMap.value = normal;
                mat.uniforms.uHasNormalMap.value = 1.0;
                mat.uniforms.uRoughnessMap.value = roughness;
                mat.uniforms.uHasRoughnessMap.value = 1.0;
              } else if (mat instanceof THREE.MeshStandardMaterial) {
                mat.map = albedo;
                mat.normalMap = normal;
                mat.roughnessMap = roughness;
                mat.needsUpdate = true;
              }
            }
          });
          eng.requestRender();
        })
        .catch(() => {});

      return () => {
        active = false;
      };
    }, [textureSet, applyTextureToScene]);

    // 3. Rebuild architectural geometry & placed props when blueprint or render mode changes
    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;

      eng.transform.detach();
      disposeObjectTree(eng.archContainer);
      eng.archContainer.clear();
      disposeObjectTree(eng.propsContainer);
      eng.propsContainer.clear();
      eng.assetObjectMap.clear();

      const arch = buildArchitectureGroup({
        blueprint,
        shader,
        preset,
        useNoirShader,
        showCollisions,
        textures: applyTextureToScene ? eng.loadedTextures : {},
        activeFloorFilter,
      });
      eng.archContainer.add(arch);

      const outlineMat = createNoirOutlineMaterial(shader, preset);

      blueprint.assets
        .filter((asset: PlacedAsset) =>
          activeFloorFilter === 'all' ? true : (asset.floorLevel ?? 0) <= activeFloorFilter,
        )
        .forEach((asset: PlacedAsset) => {
          const group = buildCompositePropGroup(asset, {
            useNoirShader,
            shader,
            preset,
            outlineMat,
          });
          eng.propsContainer.add(group);
          eng.assetObjectMap.set(asset.id, group);

        // If Poly Haven 1K glTF asset, use cached model immediately or stream once via sanitized proxy
        if (asset.source === 'polyhaven' && asset.assetId) {
          const cached = polyHavenCacheRef.current.get(asset.assetId);
          if (cached) {
            disposeObjectTree(group);
            group.clear();
            group.add(normalizeLoadedGltfModel(cached));
            return;
          }

          const phId = asset.assetId;
          const gltfUrl = `/api/studio/polyhaven/gltf/${encodeURIComponent(phId)}`;
          const loader = new GLTFLoader();
          loader.setResourcePath(`/api/studio/polyhaven/gltf/${encodeURIComponent(phId)}/`);
          loader.load(
            gltfUrl,
            (gltf) => {
              polyHavenCacheRef.current.set(phId, gltf.scene);
              // Strict reference identity guard prevents stale async loads from replacing a detached group
              if (eng.assetObjectMap.get(asset.id) !== group) return;
              disposeObjectTree(group);
              group.clear();
              group.add(normalizeLoadedGltfModel(gltf.scene));
              eng.requestRender();
            },
            undefined,
            (err) => {
              console.warn(`[GOBLIN-SCENE-STUDIO] Failed to load Poly Haven model "${phId}":`, err);
            },
          );
        }
      });

      // Re-attach TransformControls if an asset is currently selected
      if (selectedAssetIdRef.current) {
        const target = eng.assetObjectMap.get(selectedAssetIdRef.current);
        if (target) eng.transform.attach(target);
      }

      eng.requestRender();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [blueprint, useNoirShader, showCollisions, applyTextureToScene, activeFloorFilter]);

    // 4. Live fast uniform update for uuh_noir shader sliders & Tapera lighting presets (zero rebuild!)
    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;

      eng.scene.background = new THREE.Color(preset.backgroundHex);
      eng.scene.fog = new THREE.FogExp2(preset.fogHex, preset.fogDensity);
      eng.keyLight.color.set(preset.keyColor);
      eng.keyLight.intensity = preset.keyIntensity;
      eng.keyLight.position.set(preset.keyPosition.x, preset.keyPosition.y, preset.keyPosition.z);

      eng.hemiLight.color.set(preset.fillSkyColor);
      eng.hemiLight.groundColor.set(preset.fillGroundColor);
      eng.hemiLight.intensity = preset.fillIntensity;

      eng.rimLight.color.set(preset.rimColor);
      eng.rimLight.intensity = preset.rimIntensity;
      eng.rimLight.position.set(preset.rimPosition.x, preset.rimPosition.y, preset.rimPosition.z);

      eng.pointLight.color.set(preset.pointLightColor);
      eng.pointLight.intensity = preset.pointLightIntensity;
      eng.pointLight.distance = preset.pointLightDistance;
      eng.pointLight.position.set(
        preset.pointLightPosition.x,
        preset.pointLightPosition.y,
        preset.pointLightPosition.z,
      );

      eng.scene.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mat = (child as THREE.Mesh).material;
          if (mat instanceof THREE.ShaderMaterial) {
            syncNoirMaterialUniforms(mat, shader, preset);
          }
        }
      });
      eng.requestRender();
    }, [shader, preset]);

    // 5. Sync Mannequin visibility, Selection, TransformControls Mode & Grid Snap
    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.mannequin.visible = showMannequin;
      eng.transform.setMode(transformMode);
      eng.transform.setTranslationSnap(gridSnap ? 0.5 : null);
      eng.transform.setRotationSnap(gridSnap ? THREE.MathUtils.degToRad(15) : null);
      eng.transform.setScaleSnap(gridSnap ? 0.1 : null);

      if (selectedAssetId) {
        const obj = eng.assetObjectMap.get(selectedAssetId);
        if (obj) eng.transform.attach(obj);
        else eng.transform.detach();
      } else {
        eng.transform.detach();
      }
      eng.requestRender();
    }, [showMannequin, selectedAssetId, transformMode, gridSnap]);

    // Imperative handle for Camera Reset, Ground Snap Y=0, and Browser GLTFExporter
    useImperativeHandle(ref, () => ({
      resetCamera() {
        const eng = engineRef.current;
        if (!eng) return;
        const span = Math.max(blueprint.envelope.width, blueprint.envelope.depth, 10);
        eng.camera.position.set(span * 0.78, span * 0.56, span * 0.85);
        eng.orbit.target.set(0, 1.4, 0);
        eng.orbit.update();
        eng.requestRender();
      },
      focusSelected() {
        const eng = engineRef.current;
        if (!eng || !selectedAssetIdRef.current) return;
        const obj = eng.assetObjectMap.get(selectedAssetIdRef.current);
        if (!obj) return;
        eng.orbit.target.copy(obj.position).add(new THREE.Vector3(0, 0.8, 0));
        eng.orbit.update();
        eng.requestRender();
      },
      snapSelectedToGround() {
        const eng = engineRef.current;
        if (!eng || !selectedAssetIdRef.current) return;
        const obj = eng.assetObjectMap.get(selectedAssetIdRef.current);
        if (!obj) return;
        const floorLvl = Number(obj.userData?.floorLevel ?? 0);
        const targetY = floorsRef.current?.find((f) => f.level === floorLvl)?.elevationY ?? 0;
        obj.position.y = targetY;
        callbacksRef.current.onUpdateAssetTransform(
          selectedAssetIdRef.current,
          { x: Number(obj.position.x.toFixed(2)), y: targetY, z: Number(obj.position.z.toFixed(2)) },
          { x: Number(obj.rotation.x.toFixed(3)), y: Number(obj.rotation.y.toFixed(3)), z: Number(obj.rotation.z.toFixed(3)) },
          { x: Number(obj.scale.x.toFixed(2)), y: Number(obj.scale.y.toFixed(2)), z: Number(obj.scale.z.toFixed(2)) },
        );
        eng.requestRender();
      },
      async exportBrowserGlb(sceneId: string) {
        const eng = engineRef.current;
        if (!eng) return;
        const exportGroup = new THREE.Group();
        exportGroup.name = `${sceneId}_export`;
        exportGroup.add(eng.archContainer.clone(true));
        exportGroup.add(eng.propsContainer.clone(true));
        // Strip outline back-face clones before exporting geometry
        const toRemove: THREE.Object3D[] = [];
        exportGroup.traverse((c) => {
          if (c.userData?.isOutline) toRemove.push(c);
        });
        toRemove.forEach((o) => o.parent?.remove(o));

        const exporter = new GLTFExporter();
        const glb = await new Promise<ArrayBuffer>((resolve, reject) => {
          exporter.parse(
            exportGroup,
            (result) => {
              if (result instanceof ArrayBuffer) resolve(result);
              else reject(new Error('Expected binary GLB output.'));
            },
            (err) => reject(err),
            { binary: true },
          );
        });
        const blob = new Blob([glb], { type: 'model/gltf-binary' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${sceneId}_viewport.glb`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      },
    }));

    return (
      <div className="relative w-full h-full overflow-hidden bg-[#0B0D11]">
        <div ref={mountRef} className="w-full h-full" />
        {contextLost && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#0B0D11]/95 text-sm text-[#E6E8EC]">
            WebGL context paused — waiting for GPU recovery.
          </div>
        )}
      </div>
    );
  },
);
