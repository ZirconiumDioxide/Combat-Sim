// Decoupled Three.js 3D Combat Visualizer synced cleanly to CombatWorld snapshots

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ProceduralSoundEngine } from '../audio/soundEngine';
import { getArena, sampleArenaHeightAt } from '../sim/arenas';
import type {
  ArenaId,
  CombatEvent,
  HitType,
  WorldSnapshot,
} from '../sim/types';
import {
  DebugOverlayVisuals,
  ForceVectorVisuals,
  SparkPool,
} from './effects';
import {
  buildArenaGroup,
  buildDynamicPropGroup,
  buildLimbGroup,
  buildMaceGroup,
  buildShieldGroup,
  buildSpearGroup,
  buildSwordGroup,
  createContactShadowMesh,
  createMaterialPalette,
  type MaterialPalette,
} from './meshFactory';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { BladeTrailSystem } from './trails';

export type CameraMode = 'follow' | 'orbit' | 'free' | 'first_person';

export interface FloatingCallout {
  id: number;
  label: string;
  type: HitType;
  x: number;
  y: number;
  opacity: number;
  visible: boolean;
}

interface ActiveCallout3D {
  id: number;
  label: string;
  type: HitType;
  worldPos: THREE.Vector3;
  age: number;
  maxAge: number;
}

function detectSoftwareGl(): boolean {
  if (typeof document === 'undefined') return false;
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

const _projVec = new THREE.Vector3();
const _midPos = new THREE.Vector3();
const _desiredCamPos = new THREE.Vector3();
const _forwardVec = new THREE.Vector3();
const _rightVec = new THREE.Vector3();

export class CombatRenderer {
  public readonly isSoftwareGl: boolean;
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;

  private textures: ProceduralTextureSet;
  private palette: MaterialPalette;
  private sparks: SparkPool;
  private forceArrows: ForceVectorVisuals;
  private debugOverlay: DebugOverlayVisuals;
  private bladeTrails: BladeTrailSystem;
  private audio = new ProceduralSoundEngine();

  private arenaGroup: THREE.Group | null = null;
  private currentArenaId: ArenaId | null = null;
  private currentArmoredVisuals = false;
  private currentRedWeapon = '';
  private currentBlueWeapon = '';

  private bodyMeshes = new Map<string, THREE.Group>();
  private redShadow: THREE.Mesh;
  private blueShadow: THREE.Mesh;

  private cameraMode: CameraMode = 'follow';
  private showDebugOverlay = false;
  private showForceVectors = true;
  private slowMoRemaining = 0;
  private cameraTrauma = 0;
  private hitFlashRed = 0;
  private hitFlashBlue = 0;

  private callouts: ActiveCallout3D[] = [];
  private seenEventIds = new Set<number>();
  private freeKeys = new Set<string>();

  private resizeObserver: ResizeObserver;
  private disposed = false;

  constructor(container: HTMLElement) {
    this.container = container;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // Scene with moody architectural stone courtyard horizon fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1a1f26);
    this.scene.fog = new THREE.FogExp2(0x1a1f26, 0.025);

    // Mandatory studio environment reflection map (RoomEnvironment) on every device
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Camera
    this.camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 120);
    this.camera.position.set(0, 2.35, 5.2);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1.0, 0);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.minDistance = 2.0;
    this.controls.maxDistance = 18.0;

    // 3-Point Warm/Cool Studio Rig (1 tight shadow-casting directional key light)
    const hemi = new THREE.HemisphereLight(0xbcd6f6, 0x3b322b, 0.92);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.15);
    keyLight.position.set(5.5, 9.5, 6.0);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 26;
    const d = 7.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7fb4f0, 1.05);
    rimLight.position.set(-5.0, 4.5, -6.5);
    this.scene.add(rimLight);

    // Procedural textures & PBR materials
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.palette = createMaterialPalette(this.textures);

    // Contact shadow discs under both fighters
    this.redShadow = createContactShadowMesh(this.textures, 'red');
    this.blueShadow = createContactShadowMesh(this.textures, 'blue');
    this.scene.add(this.redShadow, this.blueShadow);

    // Pooled sparks, force vector arrows, blade edge trails & debug overlays
    this.sparks = new SparkPool();
    this.forceArrows = new ForceVectorVisuals(16);
    this.debugOverlay = new DebugOverlayVisuals();
    this.bladeTrails = new BladeTrailSystem();
    this.scene.add(
      this.sparks.mesh,
      this.forceArrows.group,
      this.debugOverlay.group,
      this.bladeTrails.group,
    );

    // ResizeObserver for crisp layout transitions
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    // Free-cam keyboard listeners
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (
      document.activeElement &&
      ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)
    ) {
      return;
    }
    this.freeKeys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.freeKeys.delete(e.code);
  };

  private onBlur = (): void => {
    this.freeKeys.clear();
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
  };

  public handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
  }

  public setDebugOverlay(enabled: boolean): void {
    this.showDebugOverlay = enabled;
  }

  public setForceVectorsVisible(enabled: boolean): void {
    this.showForceVectors = enabled;
  }

  public setBladeTrailsVisible(enabled: boolean): void {
    this.bladeTrails.setEnabled(enabled);
  }

  public getCanvasElement(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  public setMuted(muted: boolean): void {
    this.audio.muted = muted;
  }

  public getSlowMoMultiplier(): number {
    return this.slowMoRemaining > 0 ? 0.25 : 1.0;
  }

  public resetVisualState(): void {
    this.callouts = [];
    this.seenEventIds.clear();
    this.slowMoRemaining = 0;
    this.cameraTrauma = 0;
    this.hitFlashRed = 0;
    this.hitFlashBlue = 0;
    this.bladeTrails.clear();
  }

  private rebuildArena(arenaId: ArenaId): void {
    if (this.arenaGroup) {
      this.scene.remove(this.arenaGroup);
      this.arenaGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry.dispose();
        }
      });
    }
    const arena = getArena(arenaId);
    this.arenaGroup = buildArenaGroup(arena, this.palette);
    this.scene.add(this.arenaGroup);
    this.currentArenaId = arenaId;
  }

  private clearBodyMeshes(): void {
    for (const group of this.bodyMeshes.values()) {
      this.scene.remove(group);
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry.dispose();
        }
      });
    }
    this.bodyMeshes.clear();
  }

  public ingestCombatEvents(events: CombatEvent[]): void {
    for (const ev of events) {
      if (this.seenEventIds.has(ev.id)) continue;
      this.seenEventIds.add(ev.id);
      if (this.seenEventIds.size > 200) {
        const first = this.seenEventIds.values().next().value;
        if (first !== undefined) this.seenEventIds.delete(first);
      }

      // Compact 3D-projected physics telemetry callout:
      // Offset upward (+0.44m) & slightly outward laterally so blades remain unobstructed,
      // capped at max 2 simultaneous callouts with a crisp ~0.7s fade.
      const latX = Number.isFinite(ev.normal.x) ? ev.normal.x * 0.22 : 0;
      const latZ = Number.isFinite(ev.normal.z) ? ev.normal.z * 0.22 : 0;
      this.callouts.push({
        id: ev.id,
        label: ev.label,
        type: ev.type,
        worldPos: new THREE.Vector3(
          ev.position.x + latX,
          ev.position.y + 0.44,
          ev.position.z + latZ,
        ),
        age: 0,
        maxAge: ev.heavy ? 0.78 : 0.65,
      });
      while (this.callouts.length > 2) {
        this.callouts.shift();
      }

      // Sparks, procedural Web Audio & visual juice
      this.audio.playCombatEvent(ev);

      if (ev.type === 'PARRY') {
        this.sparks.emitBurst(ev.position, ev.normal, ev.heavy ? 24 : 14, 0xffd166, 6.2);
        if (ev.heavy) {
          this.slowMoRemaining = Math.max(this.slowMoRemaining, 0.26);
          this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.35);
        }
      } else if (ev.type === 'DISARM') {
        this.sparks.emitBurst(ev.position, ev.normal, 32, 0x38bdf8, 7.5);
        this.slowMoRemaining = Math.max(this.slowMoRemaining, 0.45);
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.6);
      } else if (ev.type === 'ARMOR_DEFLECT') {
        this.sparks.emitBurst(ev.position, ev.normal, 18, 0x93c5fd, 5.4);
      } else if (ev.type === 'CUT' || ev.type === 'THRUST' || ev.type === 'BLUNT') {
        const color = ev.type === 'CUT' ? 0xf97316 : ev.type === 'THRUST' ? 0xfb7185 : 0xfbbf24;
        this.sparks.emitBurst(ev.position, ev.normal, ev.heavy ? 22 : 10, color, 4.8);
        if (ev.defender === 'red') this.hitFlashRed = 0.09;
        else this.hitFlashBlue = 0.09;
        if (ev.heavy) {
          this.slowMoRemaining = Math.max(this.slowMoRemaining, 0.38);
          this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.5);
        }
      }
    }
  }

  /**
   * Sync visual scene to latest headless WorldSnapshot and render one frame.
   */
  public renderFrame(
    snapshot: WorldSnapshot,
    arenaId: ArenaId,
    realDt: number,
  ): FloatingCallout[] {
    if (this.disposed) return [];

    // Rebuild arena or fighter gear meshes if configuration hot-swapped
    if (this.currentArenaId !== arenaId) {
      this.rebuildArena(arenaId);
      this.clearBodyMeshes();
    }
    if (
      this.currentArmoredVisuals !== snapshot.armoredVisuals ||
      this.currentRedWeapon !== snapshot.red.weaponPreset ||
      this.currentBlueWeapon !== snapshot.blue.weaponPreset
    ) {
      this.currentArmoredVisuals = snapshot.armoredVisuals;
      this.currentRedWeapon = snapshot.red.weaponPreset;
      this.currentBlueWeapon = snapshot.blue.weaponPreset;
      this.clearBodyMeshes();
    }

    // Sync active bodies
    const activeIds = new Set<string>();
    for (const bodySnap of snapshot.bodies) {
      activeIds.add(bodySnap.id);
      let meshGroup = this.bodyMeshes.get(bodySnap.id);
      if (!meshGroup) {
        if (bodySnap.kind === 'limb') {
          const isUnarmed =
            (bodySnap.fighterId === 'red'
              ? snapshot.red.weaponPreset
              : snapshot.blue.weaponPreset) === 'unarmed';
          meshGroup = buildLimbGroup(
            bodySnap,
            this.palette,
            snapshot.armoredVisuals,
            isUnarmed,
          );
        } else if (bodySnap.kind === 'weapon_blade') {
          meshGroup =
            bodySnap.weaponPreset === 'spear'
              ? buildSpearGroup(bodySnap, this.palette)
              : bodySnap.weaponPreset === 'mace'
                ? buildMaceGroup(bodySnap, this.palette)
                : buildSwordGroup(bodySnap, this.palette);
        } else if (bodySnap.kind === 'weapon_shield') {
          meshGroup = buildShieldGroup(bodySnap, this.palette);
        } else {
          meshGroup = buildDynamicPropGroup(bodySnap, this.palette);
        }
        this.bodyMeshes.set(bodySnap.id, meshGroup);
        this.scene.add(meshGroup);
      }

      meshGroup.position.set(
        bodySnap.position.x,
        bodySnap.position.y,
        bodySnap.position.z,
      );
      meshGroup.quaternion.set(
        bodySnap.rotation.x,
        bodySnap.rotation.y,
        bodySnap.rotation.z,
        bodySnap.rotation.w,
      );
    }

    // Prune stale meshes (e.g., if arena switched)
    for (const [id, meshGroup] of this.bodyMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(meshGroup);
        meshGroup.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            (obj as THREE.Mesh).geometry.dispose();
          }
        });
        this.bodyMeshes.delete(id);
      }
    }

    // Hit flash emissive feedback on team cloth materials
    this.hitFlashRed = Math.max(0, this.hitFlashRed - realDt);
    this.hitFlashBlue = Math.max(0, this.hitFlashBlue - realDt);
    this.palette.redCloth.emissive.setHex(this.hitFlashRed > 0 ? 0xffffff : 0x000000);
    this.palette.redCloth.emissiveIntensity = this.hitFlashRed > 0 ? 0.55 : 0;
    this.palette.blueCloth.emissive.setHex(this.hitFlashBlue > 0 ? 0xffffff : 0x000000);
    this.palette.blueCloth.emissiveIntensity = this.hitFlashBlue > 0 ? 0.55 : 0;

    // Grounded contact shadow discs beneath both fighters
    const arena = getArena(arenaId);
    const rP = snapshot.red.pelvisPos;
    const bP = snapshot.blue.pelvisPos;
    const rFloor = sampleArenaHeightAt(arena, rP.x, rP.z);
    const bFloor = sampleArenaHeightAt(arena, bP.x, bP.z);
    this.redShadow.position.set(rP.x, rFloor + 0.018, rP.z);
    this.blueShadow.position.set(bP.x, bFloor + 0.018, bP.z);

    // Update dynamic blade-edge trails & velocity-scaled whoosh audio
    const maxTipSpeed = this.bladeTrails.updateFromBodies(snapshot.bodies);
    this.audio.updateBladeWhoosh(maxTipSpeed);

    // Update slow-mo timer, camera trauma, sparks, force arrows & debug overlay
    if (this.slowMoRemaining > 0) {
      this.slowMoRemaining = Math.max(0, this.slowMoRemaining - realDt);
    }
    this.cameraTrauma = Math.max(0, this.cameraTrauma - realDt * 2.2);
    this.sparks.update(realDt);
    this.forceArrows.sync(
      snapshot.activeForceVectors,
      this.showForceVectors || this.showDebugOverlay,
    );
    this.debugOverlay.sync(
      this.showDebugOverlay,
      snapshot.redHeightmap,
      snapshot.jointDebugLines,
    );

    // Camera choreography
    this.updateCamera(snapshot, realDt);

    // Render
    this.renderer.render(this.scene, this.camera);

    // Project active 3D hit callouts into screen coordinates for sibling DOM overlay
    return this.projectCallouts(realDt);
  }

  private updateCamera(snapshot: WorldSnapshot, dt: number): void {
    const rP = snapshot.red.pelvisPos;
    const bP = snapshot.blue.pelvisPos;
    _midPos.set(
      (rP.x + bP.x) * 0.5,
      Math.max(0.75, (rP.y + bP.y) * 0.5 + 0.12),
      (rP.z + bP.z) * 0.5,
    );

    if (this.cameraMode === 'follow') {
      const sep = Math.hypot(rP.x - bP.x, rP.z - bP.z);
      const dist = THREE.MathUtils.clamp(3.6 + sep * 0.95, 4.1, 8.2);
      const damp = 1 - Math.exp(-4.5 * dt);

      // Compute perpendicular viewing vector to fighter line so both silhouettes stay clean side-on
      let lineX = bP.x - rP.x;
      let lineZ = bP.z - rP.z;
      const lineLen = Math.hypot(lineX, lineZ);
      if (lineLen > 0.25) {
        lineX /= lineLen;
        lineZ /= lineLen;
      } else {
        lineX = 1;
        lineZ = 0;
      }
      // Keep camera preferentially on +Z side for consistent spatial framing
      let perpX = -lineZ;
      let perpZ = lineX;
      if (perpZ < 0) {
        perpX = -perpX;
        perpZ = -perpZ;
      }

      _desiredCamPos.set(
        _midPos.x + perpX * dist,
        _midPos.y + 1.18 + sep * 0.12,
        _midPos.z + perpZ * dist,
      );

      this.camera.position.lerp(_desiredCamPos, damp);
      this.controls.target.lerp(_midPos, damp * 1.4);

      // Subtle trauma^2 camera shake on heavy hits & disarms
      if (this.cameraTrauma > 0.01) {
        const shake = this.cameraTrauma * this.cameraTrauma * 0.14;
        this.camera.position.x += (Math.random() - 0.5) * shake;
        this.camera.position.y += (Math.random() - 0.5) * shake;
      }
      this.camera.lookAt(this.controls.target);
    } else if (this.cameraMode === 'free') {
      // WASD / QE free-fly camera movement
      const speed = 4.2 * dt;
      this.camera.getWorldDirection(_forwardVec);
      _rightVec.crossVectors(_forwardVec, this.camera.up).normalize();
      if (this.freeKeys.has('KeyW')) {
        this.camera.position.addScaledVector(_forwardVec, speed);
        this.controls.target.addScaledVector(_forwardVec, speed);
      }
      if (this.freeKeys.has('KeyS')) {
        this.camera.position.addScaledVector(_forwardVec, -speed);
        this.controls.target.addScaledVector(_forwardVec, -speed);
      }
      if (this.freeKeys.has('KeyD')) {
        this.camera.position.addScaledVector(_rightVec, speed);
        this.controls.target.addScaledVector(_rightVec, speed);
      }
      if (this.freeKeys.has('KeyA')) {
        this.camera.position.addScaledVector(_rightVec, -speed);
        this.controls.target.addScaledVector(_rightVec, -speed);
      }
      if (this.freeKeys.has('KeyE')) {
        this.camera.position.y += speed;
        this.controls.target.y += speed;
      }
      if (this.freeKeys.has('KeyQ')) {
        this.camera.position.y -= speed;
        this.controls.target.y -= speed;
      }
      this.controls.update();
    } else if (this.cameraMode === 'first_person') {
      // Over-the-shoulder / 1st-person visor view from Red fighter looking toward Blue
      const rH = snapshot.red.headPos;
      const bH = snapshot.blue.headPos;
      let dirX = bH.x - rH.x;
      let dirZ = bH.z - rH.z;
      const len = Math.max(0.1, Math.hypot(dirX, dirZ));
      dirX /= len;
      dirZ /= len;
      const damp = 1 - Math.exp(-8.5 * dt);
      _desiredCamPos.set(
        rH.x - dirX * 0.42 + -dirZ * 0.24,
        rH.y + 0.16,
        rH.z - dirZ * 0.42 + dirX * 0.24,
      );
      _midPos.set(bH.x, bH.y - 0.18, bH.z);
      this.camera.position.lerp(_desiredCamPos, damp);
      this.controls.target.lerp(_midPos, damp);
      this.camera.lookAt(this.controls.target);
    } else {
      // Orbit mode around live midpoint
      const damp = 1 - Math.exp(-3.0 * dt);
      this.controls.target.lerp(_midPos, damp);
      this.controls.update();
    }
  }

  private projectCallouts(dt: number): FloatingCallout[] {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const out: FloatingCallout[] = [];

    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.age += dt;
      c.worldPos.y += dt * 0.34;
      if (c.age >= c.maxAge) {
        this.callouts.splice(i, 1);
        continue;
      }
      _projVec.copy(c.worldPos).project(this.camera);
      const visible = _projVec.z >= -1 && _projVec.z <= 1;
      const sx = (_projVec.x * 0.5 + 0.5) * w;
      const sy = (-_projVec.y * 0.5 + 0.5) * h;
      const opacity = c.age > c.maxAge * 0.7 ? (c.maxAge - c.age) / (c.maxAge * 0.3) : 1;
      out.push({
        id: c.id,
        label: c.label,
        type: c.type,
        x: sx,
        y: sy,
        opacity: Math.max(0, Math.min(1, opacity)),
        visible,
      });
    }
    return out;
  }

  /**
   * Software-WebGL fence pacing helper (required by threejs skill so SwiftShader never starves the main thread).
   */
  public scheduleNextFrame(cb: () => void): { cancel: () => void } {
    if (!this.isSoftwareGl) {
      const id = requestAnimationFrame(cb);
      return { cancel: () => cancelAnimationFrame(id) };
    }

    let timerId = 0;
    let cancelled = false;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();

    const poll = () => {
      if (cancelled) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        timerId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        timerId = window.setTimeout(() => {
          if (!cancelled) cb();
        }, 80);
      }
    };
    timerId = window.setTimeout(poll, 5);

    return {
      cancel: () => {
        cancelled = true;
        window.clearTimeout(timerId);
        if (sync) {
          try {
            gl.deleteSync(sync);
          } catch {
            // ignore already-deleted sync
          }
        }
      },
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);

    this.clearBodyMeshes();
    if (this.arenaGroup) {
      this.scene.remove(this.arenaGroup);
      this.arenaGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry.dispose();
        }
      });
    }
    this.sparks.dispose();
    this.forceArrows.dispose();
    this.debugOverlay.dispose();
    this.bladeTrails.dispose();
    this.palette.dispose();
    this.textures.dispose();
    this.audio.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
