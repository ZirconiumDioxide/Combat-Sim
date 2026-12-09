// 100% Headless CombatWorld: 240 Hz fixed physics timestep, 30 Hz controller ticks,
// blade binds, edge-alignment damage, physical disarms, afterblow/double-hit rulesets.

import RAPIER from '@dimforge/rapier3d-compat';
import { getArena, sampleArenaHeightAt } from './arenas';
import {
  type ColliderMeta,
  getArenaCollisionGroups,
  getPropCollisionGroups,
} from './collisionGroups';
import { ManualTestRigController, ScriptedFighterController } from './controllers';
import { evaluateCombatHit } from './damage';
import {
  accumulateWeaponContactImpulse,
  applyTwoHandedOffhandGrip,
  attachEquipmentToFighter,
  checkDisarm,
  decayWeaponStress,
  type EquippedWeaponRig,
  getWeaponWorldTransform,
  resetEquipmentInPlace,
  triggerPhysicalDisarm,
} from './equipment';
import {
  applyHumanoidPDControl,
  HUMANOID_JOINTS,
  HUMANOID_PARTS,
  type HumanoidRig,
  PART_SPECS_MAP,
  resetHumanoidInPlace,
  spawnHumanoid,
} from './humanoid';
import {
  addVec3,
  crossVec3,
  distXZ,
  dotVec3,
  lenVec3,
  normalizeVec3,
  subVec3,
} from './math';
import { ObservationBuilder } from './observations';
import { getRuleset } from './rulesets';
import type {
  Action,
  AgentController,
  ArenaConfig,
  ArenaDynamicProp,
  BodyConfig,
  BodyTransformSnapshot,
  BoutPhase,
  CombatEvent,
  FighterId,
  FighterStatusSnapshot,
  HeightmapObservation,
  ManualManeuverId,
  Observation,
  Ruleset,
  SimConfig,
  Vec3,
  WeaponPresetId,
  WorldSnapshot,
} from './types';

export const PHYSICS_HZ = 240;
export const FIXED_DT = 1 / PHYSICS_HZ; // 0.00416667 s
export const SUBSTEPS_PER_VISUAL_FRAME = 4; // 60 Hz visual frame -> 4 x 240 Hz substeps
export const CONTROLLER_HZ = 30;
export const SUBSTEPS_PER_CONTROLLER_TICK = PHYSICS_HZ / CONTROLLER_HZ; // 8 substeps

let rapierReadyPromise: Promise<void> | null = null;

export async function ensureRapierInitialized(): Promise<typeof RAPIER> {
  if (!rapierReadyPromise) {
    rapierReadyPromise = RAPIER.init();
  }
  await rapierReadyPromise;
  return RAPIER;
}

interface PendingAfterblow {
  firstAttacker: FighterId;
  firstDefender: FighterId;
  openedAt: number;
  expiresAt: number;
}

interface DynamicPropRuntime {
  spec: ArenaDynamicProp;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
}

export class CombatWorld {
  private rapier: typeof RAPIER;
  private world!: RAPIER.World;
  private eventQueue!: RAPIER.EventQueue;

  private config: SimConfig;
  private ruleset!: Ruleset;
  private arena!: ArenaConfig;

  private colliderRegistry = new Map<number, ColliderMeta>();
  private fighters!: Record<FighterId, HumanoidRig>;
  private weapons!: Record<FighterId, EquippedWeaponRig>;
  private controllers: Record<FighterId, AgentController>;
  private lastActions!: Record<FighterId, Action>;
  private dynamicProps: DynamicPropRuntime[] = [];
  private staticFloorColliders: RAPIER.Collider[] = [];
  private shieldBlockUntil: Record<FighterId, number> = { red: -1, blue: -1 };

  private obsBuilder = new ObservationBuilder();
  private lastRedHeightmap: HeightmapObservation | null = null;

  private simTime = 0;
  private stepCount = 0;
  private physicsHz: number;
  private fixedDt: number;
  private substepsPerVisualFrame: number;
  private substepsPerControllerTick: number;
  private eventCounter = 0;
  private recentEvents: CombatEvent[] = [];
  private activeForceVectors: Array<{
    origin: Vec3;
    vector: Vec3;
    kind: 'parry' | 'hit' | 'disarm';
    ttl: number;
  }> = [];

  // Per-pair contact cooldown to prevent 240Hz/360Hz multi-frame duplicate damage from one swing
  private hitCooldowns = new Map<string, number>();

  // Bout state & scoring
  private scores: Record<FighterId, number> = { red: 0, blue: 0 };
  private boutPhase: BoutPhase = 'ACTIVE';
  private boutBannerText = 'ACTIVE BOUT';
  private pendingAfterblow: PendingAfterblow | null = null;
  private roundNumber = 1;
  private boutEndResetTimer = 0;
  private clinchDuration = 0;
  private autoResetOnBoutEnd = true;

  private constructor(
    rapier: typeof RAPIER,
    config: SimConfig,
    controllers?: Partial<Record<FighterId, AgentController>>,
  ) {
    this.rapier = rapier;
    this.config = { ...config };
    this.physicsHz = Math.max(120, Math.min(480, Math.round(config.physicsHz ?? PHYSICS_HZ)));
    this.fixedDt = 1 / this.physicsHz;
    this.substepsPerVisualFrame = Math.max(1, Math.round(this.physicsHz / 60));
    this.substepsPerControllerTick = Math.max(1, Math.round(this.physicsHz / CONTROLLER_HZ));
    this.controllers = {
      red:
        controllers?.red ??
        new ManualTestRigController(new ScriptedFighterController(config.seed + 101)),
      blue:
        controllers?.blue ??
        new ScriptedFighterController(config.seed + 202),
    };
    this.rebuildWorld(true);
  }

  public static async create(
    partialConfig?: Partial<SimConfig>,
    controllers?: Partial<Record<FighterId, AgentController>>,
  ): Promise<CombatWorld> {
    const rapier = await ensureRapierInitialized();
    const defaultConfig: SimConfig = {
      rulesetId: 'hema_blossfechten',
      arenaId: 'flat_duel',
      redLoadout: 'arming_sword',
      blueLoadout: 'arming_sword',
      jointStiffnessScale: 1.0,
      disarmThreshold: 22,
      observationLatencyMs: 150,
      seed: 1337,
      ...partialConfig,
    };
    return new CombatWorld(rapier, defaultConfig, controllers);
  }

  public setAutoResetOnBoutEnd(enabled: boolean): void {
    this.autoResetOnBoutEnd = enabled;
  }

  public setControllers(
    redController: AgentController,
    blueController: AgentController,
  ): void {
    this.controllers.red = redController;
    this.controllers.blue = blueController;
    redController.reset();
    blueController.reset();
  }

  public getController(id: FighterId): AgentController {
    return this.controllers[id];
  }

  public triggerManualManeuver(fighterId: FighterId, maneuver: ManualManeuverId): void {
    const ctrl = this.controllers[fighterId];
    if (ctrl instanceof ManualTestRigController) {
      ctrl.triggerManeuver(maneuver);
    }
  }

  public setManualOnlyMode(fighterId: FighterId, enabled: boolean): void {
    const ctrl = this.controllers[fighterId];
    if (ctrl instanceof ManualTestRigController) {
      ctrl.setManualOnly(enabled);
    }
  }

  public getConfig(): SimConfig {
    return { ...this.config };
  }

  public getPhysicsHz(): number {
    return this.physicsHz;
  }

  public getFixedDt(): number {
    return this.fixedDt;
  }

  public updateRuntimeParams(
    params: Partial<
      Pick<SimConfig, 'jointStiffnessScale' | 'disarmThreshold' | 'observationLatencyMs'>
    >,
  ): void {
    if (params.jointStiffnessScale !== undefined) {
      this.config.jointStiffnessScale = params.jointStiffnessScale;
      this.fighters.red.config.jointStiffnessScale = params.jointStiffnessScale;
      this.fighters.blue.config.jointStiffnessScale = params.jointStiffnessScale;
    }
    if (params.disarmThreshold !== undefined) {
      this.config.disarmThreshold = params.disarmThreshold;
    }
    if (params.observationLatencyMs !== undefined) {
      this.config.observationLatencyMs = params.observationLatencyMs;
    }
  }

  public reconfigure(
    next: Partial<
      Pick<SimConfig, 'rulesetId' | 'arenaId' | 'redLoadout' | 'blueLoadout'>
    >,
    resetScores = true,
  ): void {
    if (next.rulesetId) this.config.rulesetId = next.rulesetId;
    if (next.arenaId) this.config.arenaId = next.arenaId;
    if (next.redLoadout) this.config.redLoadout = next.redLoadout;
    if (next.blueLoadout) this.config.blueLoadout = next.blueLoadout;
    this.rebuildWorld(resetScores);
  }

  public resetBout(resetScores = false): void {
    this.reset(undefined, resetScores);
  }

  /**
   * Fast, deterministic, zero-WASM-leak in-place reset of the existing Rapier3D world.
   * Reuses all rigid bodies & colliders, re-attaches disarmed weapons, resets props & timers.
   */
  public reset(seed?: number, resetScores = false): void {
    if (seed !== undefined) {
      this.config.seed = seed >>> 0;
    }

    // Deterministic subtle spawn offset from seed (0 when seed not explicitly varied)
    let jitterZ = 0;
    let jitterDist = 0;
    if (seed !== undefined) {
      const s = ((seed ^ 0x9e3779b9) >>> 0);
      const u1 = ((Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
      const u2 = ((Math.imul(s ^ 0x5bf03635, 1664525) + 1013904223) >>> 0) / 4294967296;
      jitterZ = (u1 - 0.5) * 0.16;
      jitterDist = (u2 - 0.5) * 0.18;
    }

    this.hitCooldowns.clear();
    this.shieldBlockUntil.red = -1;
    this.shieldBlockUntil.blue = -1;
    this.recentEvents = [];
    this.activeForceVectors = [];
    this.pendingAfterblow = null;
    this.boutPhase = 'ACTIVE';
    this.boutBannerText = 'ACTIVE BOUT';
    this.boutEndResetTimer = 0;
    this.clinchDuration = 0;
    this.simTime = 0;
    this.stepCount = 0;
    this.eventQueue.clear();
    this.obsBuilder.reset();

    if (resetScores) {
      this.scores = { red: 0, blue: 0 };
      this.roundNumber = 1;
    } else {
      this.roundNumber += 1;
    }

    const halfDist = this.arena.spawnDistance * 0.5 + jitterDist;
    resetHumanoidInPlace(
      this.fighters.red,
      { x: -halfDist, y: this.arena.floorY, z: jitterZ },
      Math.PI * 0.5,
    );
    resetHumanoidInPlace(
      this.fighters.blue,
      { x: halfDist, y: this.arena.floorY, z: -jitterZ },
      -Math.PI * 0.5,
    );

    resetEquipmentInPlace(
      this.rapier,
      this.world,
      this.weapons.red,
      this.fighters.red.parts.handR,
      this.fighters.red.parts.handL,
      this.colliderRegistry,
    );
    resetEquipmentInPlace(
      this.rapier,
      this.world,
      this.weapons.blue,
      this.fighters.blue.parts.handR,
      this.fighters.blue.parts.handL,
      this.colliderRegistry,
    );

    // Reset dynamic arena props cleanly in place
    const zero = { x: 0, y: 0, z: 0 };
    const identity = { x: 0, y: 0, z: 0, w: 1 };
    for (const prop of this.dynamicProps) {
      prop.body.setTranslation(prop.spec.position, true);
      prop.body.setRotation(identity, true);
      prop.body.setLinvel(zero, true);
      prop.body.setAngvel(zero, true);
      prop.body.resetForces(true);
      prop.body.resetTorques(true);
    }

    this.controllers.red.reset();
    this.controllers.blue.reset();
    this.lastActions = {
      red: this.fighters.red.lastAction,
      blue: this.fighters.blue.lastAction,
    };
  }

  public dispose(): void {
    if (this.eventQueue) {
      this.eventQueue.free();
    }
    if (this.world) {
      this.world.free();
    }
  }

  private getEffectiveLoadout(id: FighterId): WeaponPresetId {
    if (this.ruleset.forceUnarmed) return 'unarmed';
    return id === 'red' ? this.config.redLoadout : this.config.blueLoadout;
  }

  private rebuildWorld(resetScores: boolean): void {
    if (this.eventQueue) this.eventQueue.free();
    if (this.world) this.world.free();

    this.ruleset = getRuleset(this.config.rulesetId);
    this.arena = getArena(this.config.arenaId);
    this.colliderRegistry.clear();
    this.dynamicProps = [];
    this.staticFloorColliders = [];
    this.shieldBlockUntil = { red: -1, blue: -1 };
    this.hitCooldowns.clear();
    this.recentEvents = [];
    this.activeForceVectors = [];
    this.pendingAfterblow = null;
    this.boutPhase = 'ACTIVE';
    this.boutBannerText = 'ACTIVE BOUT';
    this.boutEndResetTimer = 0;
    this.clinchDuration = 0;
    this.simTime = 0;
    this.stepCount = 0;
    this.obsBuilder.reset();

    if (resetScores) {
      this.scores = { red: 0, blue: 0 };
      this.roundNumber = 1;
    } else {
      this.roundNumber += 1;
    }

    // Create Rapier3D World at configured fixed Hz (240 Hz headless / 360 Hz live interactive)
    // with upgraded solver iterations (12), PGS sub-iterations (2), and CCD substeps (2) for crisp contacts
    this.world = new this.rapier.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = this.fixedDt;
    this.world.integrationParameters.numSolverIterations = 12;
    this.world.integrationParameters.numInternalPgsIterations = 2;
    this.world.integrationParameters.maxCcdSubsteps = 2;
    this.eventQueue = new this.rapier.EventQueue(true);

    // 1. Build static arena geometry
    const arenaGroups = getArenaCollisionGroups();
    for (const box of this.arena.staticBoxes) {
      const bodyDesc = this.rapier.RigidBodyDesc.fixed().setTranslation(
        box.position.x,
        box.position.y,
        box.position.z,
      );
      const body = this.world.createRigidBody(bodyDesc);
      const effFriction =
        (box.kind === 'floor' || box.kind === 'platform') &&
        this.config.floorFrictionOverride !== undefined
          ? this.config.floorFrictionOverride
          : box.friction;
      const colDesc = this.rapier.ColliderDesc.cuboid(
        box.halfExtents.x,
        box.halfExtents.y,
        box.halfExtents.z,
      )
        .setFriction(effFriction)
        .setRestitution(box.restitution)
        .setCollisionGroups(arenaGroups);
      const col = this.world.createCollider(colDesc, body);
      this.colliderRegistry.set(col.handle, { kind: 'arena' });
      if (box.kind === 'floor' || box.kind === 'platform') {
        this.staticFloorColliders.push(col);
      }
    }

    // 2. Build dynamic interactive props (crates, barrels, tables)
    const propGroups = getPropCollisionGroups();
    for (const prop of this.arena.dynamicProps) {
      const bodyDesc = this.rapier.RigidBodyDesc.dynamic()
        .setTranslation(prop.position.x, prop.position.y, prop.position.z)
        .setLinearDamping(0.25)
        .setAngularDamping(0.35);
      const body = this.world.createRigidBody(bodyDesc);
      const colDesc =
        prop.kind === 'barrel' && prop.radius && prop.halfHeight
          ? this.rapier.ColliderDesc.cylinder(prop.halfHeight, prop.radius)
          : this.rapier.ColliderDesc.cuboid(
              prop.halfExtents.x,
              prop.halfExtents.y,
              prop.halfExtents.z,
            );
      colDesc
        .setMass(prop.mass)
        .setFriction(prop.friction)
        .setRestitution(prop.restitution)
        .setCollisionGroups(propGroups)
        .setActiveEvents(
          this.rapier.ActiveEvents.COLLISION_EVENTS |
            this.rapier.ActiveEvents.CONTACT_FORCE_EVENTS,
        )
        .setContactForceEventThreshold(0.5);
      const collider = this.world.createCollider(colDesc, body);
      this.colliderRegistry.set(collider.handle, {
        kind: 'prop',
        propId: prop.id,
      });
      this.dynamicProps.push({ spec: prop, body, collider });
    }

    // 3. Spawn Red (Left, facing +X -> yaw = +PI/2) & Blue (Right, facing -X -> yaw = -PI/2)
    const halfDist = this.arena.spawnDistance * 0.5;
    const baseBodyConfig: BodyConfig = {
      height: 1.78,
      totalMass: 75.4,
      jointStiffnessScale: this.config.jointStiffnessScale,
      jointDampingScale: 1.0,
      armorProfile: { ...this.ruleset.armorMap },
    };

    const redRig = spawnHumanoid(
      this.rapier,
      this.world,
      'red',
      { x: -halfDist, y: this.arena.floorY, z: 0 },
      Math.PI * 0.5,
      { ...baseBodyConfig, armorProfile: { ...this.ruleset.armorMap } },
      this.colliderRegistry,
    );
    const blueRig = spawnHumanoid(
      this.rapier,
      this.world,
      'blue',
      { x: halfDist, y: this.arena.floorY, z: 0 },
      -Math.PI * 0.5,
      { ...baseBodyConfig, armorProfile: { ...this.ruleset.armorMap } },
      this.colliderRegistry,
    );

    this.fighters = { red: redRig, blue: blueRig };

    // 4. Attach weapons/gear
    const redPreset = this.getEffectiveLoadout('red');
    const bluePreset = this.getEffectiveLoadout('blue');
    const massScale = this.config.weaponMassScale ?? 1.0;

    this.weapons = {
      red: attachEquipmentToFighter(
        this.rapier,
        this.world,
        'red',
        redPreset,
        redRig.parts.handR,
        redRig.parts.handL,
        this.colliderRegistry,
        massScale,
      ),
      blue: attachEquipmentToFighter(
        this.rapier,
        this.world,
        'blue',
        bluePreset,
        blueRig.parts.handR,
        blueRig.parts.handL,
        this.colliderRegistry,
        massScale,
      ),
    };

    this.controllers.red.reset();
    this.controllers.blue.reset();
    this.lastActions = {
      red: redRig.lastAction,
      blue: blueRig.lastAction,
    };
  }

  /**
   * Direct accessors for headless unit tests (physics verification).
   */
  public getFighterRig(id: FighterId): HumanoidRig {
    return this.fighters[id];
  }

  public getWeaponRig(id: FighterId): EquippedWeaponRig {
    return this.weapons[id];
  }

  public disarmFighter(id: FighterId, impulseDir: Vec3 = { x: 0.4, y: 1.0, z: 0.2 }): boolean {
    return triggerPhysicalDisarm(
      this.rapier,
      this.world,
      this.weapons[id],
      this.colliderRegistry,
      impulseDir,
    );
  }

  /**
   * Injects a real external collision impulse onto a fighter's held weapon and evaluates checkDisarm().
   * Used for deterministic external-impulse disarm verification.
   */
  public injectWeaponExternalImpulse(
    id: FighterId,
    externalImpulse: number,
    knockDirection: Vec3 = { x: 0.5, y: 0.85, z: 0.2 },
  ): boolean {
    const wRig = this.weapons[id];
    accumulateWeaponContactImpulse(wRig, externalImpulse, knockDirection);
    return checkDisarm(
      this.rapier,
      this.world,
      wRig,
      this.colliderRegistry,
      this.config.disarmThreshold,
      knockDirection,
    );
  }

  /**
   * Runtime perturbation helper: dynamically shift floor friction (e.g. slippery oil / gritty sand).
   */
  public setFloorFriction(friction: number): void {
    const f = Math.max(0.08, Math.min(2.0, friction));
    this.config.floorFrictionOverride = f;
    for (const col of this.staticFloorColliders) {
      col.setFriction(f);
    }
  }

  /**
   * Runtime perturbation helper: apply an external shove impulse to a fighter's torso & pelvis.
   */
  public applyExternalTorsoShove(fighterId: FighterId, impulse: Vec3): void {
    const rig = this.fighters[fighterId];
    if (!rig || rig.hp <= 0) return;
    rig.parts.torso.applyImpulse(
      { x: impulse.x * 0.65, y: impulse.y * 0.65, z: impulse.z * 0.65 },
      true,
    );
    rig.parts.pelvis.applyImpulse(
      { x: impulse.x * 0.35, y: impulse.y * 0.35, z: impulse.z * 0.35 },
      true,
    );
  }

  public getScores(): Record<FighterId, number> {
    return { ...this.scores };
  }

  public getBoutPhase(): BoutPhase {
    return this.boutPhase;
  }

  public getRecentEvents(): CombatEvent[] {
    return [...this.recentEvents];
  }

  public getObservation(id: FighterId): Observation {
    const oppId: FighterId = id === 'red' ? 'blue' : 'red';
    return this.obsBuilder.buildObservation({
      simTime: this.simTime,
      visualDelayMs: this.config.observationLatencyMs,
      selfRig: this.fighters[id],
      selfWeapon: this.weapons[id],
      oppRig: this.fighters[oppId],
      oppWeapon: this.weapons[oppId],
      arena: this.arena,
      rulesetId: this.config.rulesetId,
      weaponPreset: this.getEffectiveLoadout(id),
      dynamicPropStates: this.dynamicProps.map((p) => {
        const t = p.body.translation();
        const v = p.body.linvel();
        return {
          id: p.spec.id,
          kind: p.spec.kind,
          pos: { x: t.x, y: t.y, z: t.z },
          vel: { x: v.x, y: v.y, z: v.z },
        };
      }),
    });
  }

  /**
   * Advance one 60Hz visual frame (substepsPerVisualFrame physics substeps).
   */
  public stepVisualFrame(): CombatEvent[] {
    const frameEvents: CombatEvent[] = [];
    for (let i = 0; i < this.substepsPerVisualFrame; i++) {
      const subEvents = this.stepPhysicsSubstep();
      if (subEvents.length > 0) {
        frameEvents.push(...subEvents);
      }
    }
    return frameEvents;
  }

  /**
   * Advance a single deterministic physics substep (fixedDt = 1 / physicsHz).
   */
  public stepPhysicsSubstep(): CombatEvent[] {
    const stepEvents: CombatEvent[] = [];
    const dt = this.fixedDt;

    // 1. 30 Hz Controller Decision Tick
    if (this.stepCount % this.substepsPerControllerTick === 0) {
      const controllerDt = dt * this.substepsPerControllerTick;
      const redObs = this.getObservation('red');
      const blueObs = this.getObservation('blue');
      this.lastRedHeightmap = redObs.terrainHeightmap;

      this.lastActions.red = this.controllers.red.decide(redObs, controllerDt);
      this.lastActions.blue = this.controllers.blue.decide(blueObs, controllerDt);
      this.obsBuilder.decayContactForces();
    }

    // 2. Apply inertia-scaled, gravity-compensated PD joint torques & grounded bipedal locomotion
    const sampleGround = (x: number, z: number) => sampleArenaHeightAt(this.arena, x, z);
    const floorFriction =
      this.config.floorFrictionOverride ??
      this.arena.staticBoxes.find((b) => b.kind === 'floor')?.friction ??
      0.95;

    const red2HActive =
      this.weapons.red.spec.isTwoHanded &&
      this.weapons.red.offhandGripActive &&
      !this.weapons.red.disarmed &&
      this.fighters.red.hp > 0;
    const blue2HActive =
      this.weapons.blue.spec.isTwoHanded &&
      this.weapons.blue.offhandGripActive &&
      !this.weapons.blue.disarmed &&
      this.fighters.blue.hp > 0;

    const redHeld = !this.weapons.red.disarmed && this.weapons.red.attachedToHand;
    const blueHeld = !this.weapons.blue.disarmed && this.weapons.blue.attachedToHand;

    applyHumanoidPDControl(this.fighters.red, this.lastActions.red, dt, sampleGround, {
      offhandGripActive: red2HActive,
      heldWeaponMass: redHeld ? this.weapons.red.weaponTotalMass : 0,
      heldWeaponInertia: redHeld ? this.weapons.red.weaponEffectiveInertia : 0,
      heldWeaponComInHand: redHeld ? this.weapons.red.weaponComInHand : undefined,
      floorFriction,
    });
    applyHumanoidPDControl(this.fighters.blue, this.lastActions.blue, dt, sampleGround, {
      offhandGripActive: blue2HActive,
      heldWeaponMass: blueHeld ? this.weapons.blue.weaponTotalMass : 0,
      heldWeaponInertia: blueHeld ? this.weapons.blue.weaponEffectiveInertia : 0,
      heldWeaponComInHand: blueHeld ? this.weapons.blue.weaponComInHand : undefined,
      floorFriction,
    });

    // 2b. Compliant spring-damper two-handed off-hand grip (Longsword pommel & Spear shaft)
    // and smooth decay of accumulated external weapon contact stress
    for (const id of ['red', 'blue'] as const) {
      const w = this.weapons[id];
      const f = this.fighters[id];
      decayWeaponStress(w, dt);
      if (w.spec.isTwoHanded && !w.disarmed && w.attachedToHand && w.bladeBody && f.hp > 0) {
        applyTwoHandedOffhandGrip(w, f.parts.handL, dt);
      }
    }

    // 3. Step Rapier3D physics world
    this.world.step(this.eventQueue);
    this.simTime += dt;
    this.stepCount += 1;

    // 4. Decay active debug force vectors
    for (let i = this.activeForceVectors.length - 1; i >= 0; i--) {
      this.activeForceVectors[i].ttl -= dt;
      if (this.activeForceVectors[i].ttl <= 0) {
        this.activeForceVectors.splice(i, 1);
      }
    }

    // 5. Process Contact Force Events (Blade-on-Blade Parries, Disarms, Hits & Edge Alignment)
    this.eventQueue.drainContactForceEvents((ev) => {
      const h1 = ev.collider1();
      const h2 = ev.collider2();
      const meta1 = this.colliderRegistry.get(h1);
      const meta2 = this.colliderRegistry.get(h2);
      if (!meta1 || !meta2) return;

      const forceMag = ev.totalForceMagnitude();
      const totalForce = ev.totalForce();
      const maxDir = ev.maxForceDirection();
      const impulse = forceMag * dt;

      const resolved = this.handleContactPair(
        h1,
        h2,
        meta1,
        meta2,
        { x: totalForce.x, y: totalForce.y, z: totalForce.z },
        { x: maxDir.x, y: maxDir.y, z: maxDir.z },
        impulse,
      );
      if (resolved) {
        stepEvents.push(...resolved);
      }
    });

    // Also inspect collision-start events so high-speed CCD blade impacts are guaranteed to be evaluated
    this.eventQueue.drainCollisionEvents((h1, h2, started) => {
      if (!started) return;
      const meta1 = this.colliderRegistry.get(h1);
      const meta2 = this.colliderRegistry.get(h2);
      if (!meta1 || !meta2) return;
      const isW1 =
        meta1.kind === 'blade' ||
        meta1.kind === 'spearhead' ||
        meta1.kind === 'macehead' ||
        meta1.kind === 'shaft' ||
        meta1.kind === 'crossguard' ||
        meta1.kind === 'shield' ||
        meta1.kind === 'fist';
      const isW2 =
        meta2.kind === 'blade' ||
        meta2.kind === 'spearhead' ||
        meta2.kind === 'macehead' ||
        meta2.kind === 'shaft' ||
        meta2.kind === 'crossguard' ||
        meta2.kind === 'shield' ||
        meta2.kind === 'fist';
      const isBladePair = isW1 && (isW2 || meta2.kind === 'limb');
      const isLimbBlade = meta1.kind === 'limb' && isW2;
      const isWeaponEnv =
        (isW1 && (meta2.kind === 'arena' || meta2.kind === 'prop')) ||
        (isW2 && (meta1.kind === 'arena' || meta1.kind === 'prop'));
      const isPropLimb =
        (meta1.kind === 'prop' && meta2.kind === 'limb') ||
        (meta2.kind === 'prop' && meta1.kind === 'limb');
      const isDisarmedLimbStrike =
        meta1.kind === 'limb' &&
        meta2.kind === 'limb' &&
        meta1.fighterId !== meta2.fighterId &&
        (meta1.bodyPart === 'handR' ||
          meta1.bodyPart === 'handL' ||
          meta2.bodyPart === 'handR' ||
          meta2.bodyPart === 'handL');
      if (!isBladePair && !isLimbBlade && !isWeaponEnv && !isPropLimb && !isDisarmedLimbStrike) return;

      const c1 = this.world.getCollider(h1);
      const c2 = this.world.getCollider(h2);
      if (!c1 || !c2) return;
      const b1 = c1.parent();
      const b2 = c2.parent();
      if (!b1 || !b2) return;

      const relVel = subVec3(b1.linvel(), b2.linvel());
      const speed = lenVec3(relVel);
      if (speed < 1.8) return;

      const normal = normalizeVec3(relVel);
      const estImpulse = speed * 1.4;
      const resolved = this.handleContactPair(
        h1,
        h2,
        meta1,
        meta2,
        {
          x: normal.x * estImpulse * this.physicsHz,
          y: normal.y * estImpulse * this.physicsHz,
          z: normal.z * estImpulse * this.physicsHz,
        },
        normal,
        estImpulse,
      );
      if (resolved) {
        stepEvents.push(...resolved);
      }
    });

    // 6. Update Ruleset State Machine (Afterblow Window, Knockdown, Ring-Out, Clinch Reset)
    this.updateRulesetState(dt);

    return stepEvents;
  }

  private handleContactPair(
    h1: number,
    h2: number,
    meta1: ColliderMeta,
    meta2: ColliderMeta,
    totalForce: Vec3,
    normal: Vec3,
    impulse: number,
  ): CombatEvent[] | null {
    const c1 = this.world.getCollider(h1);
    const c2 = this.world.getCollider(h2);
    if (!c1 || !c2) return null;
    const b1 = c1.parent();
    const b2 = c2.parent();
    if (!b1 || !b2) return null;

    const events: CombatEvent[] = [];

    // Case 0: Dynamic Interactive Prop hitting a Fighter Limb (thrown/knocked crates, barrels, tables)
    if (
      (meta1.kind === 'prop' && meta2.kind === 'limb' && meta2.fighterId) ||
      (meta2.kind === 'prop' && meta1.kind === 'limb' && meta1.fighterId)
    ) {
      const propBody = meta1.kind === 'prop' ? b1 : b2;
      const limbBody = meta1.kind === 'prop' ? b2 : b1;
      const limbMeta = meta1.kind === 'prop' ? meta2 : meta1;
      const defenderId = limbMeta.fighterId!;
      const attackerId: FighterId = defenderId === 'red' ? 'blue' : 'red';
      const relVel = subVec3(propBody.linvel(), limbBody.linvel());
      const impactSpeed = lenVec3(relVel);
      if (impactSpeed < 3.2) return null;

      const pairKey = `prop_${defenderId}`;
      const prevTime = this.hitCooldowns.get(pairKey) ?? -99;
      if (this.simTime - prevTime < 0.45) return null;
      this.hitCooldowns.set(pairKey, this.simTime);

      const defenderRig = this.fighters[defenderId];
      const dmg = Math.min(28, 4 + (impactSpeed - 3.2) * 4.5);
      defenderRig.hp = Math.max(0, defenderRig.hp - dmg);
      defenderRig.staggerTimer = Math.max(defenderRig.staggerTimer, 0.42);
      defenderRig.staggerStiffnessFloor = Math.min(defenderRig.staggerStiffnessFloor, 0.48);

      const lPos = limbBody.translation();
      const propEv: CombatEvent = {
        id: ++this.eventCounter,
        time: this.simTime,
        type: 'BLUNT',
        attacker: attackerId,
        defender: defenderId,
        bodyPart: limbMeta.bodyPart ?? 'torso',
        position: { x: lPos.x, y: lPos.y, z: lPos.z },
        normal,
        forceVector: totalForce,
        impactSpeed,
        edgeAlignment: 0,
        axialAlignment: 0,
        impulse: Math.max(impulse, impactSpeed * 2.5),
        damage: dmg,
        label: `PROP IMPACT · ${impactSpeed.toFixed(1)} m/s`,
        heavy: dmg >= 14 || defenderRig.hp <= 0,
      };
      this.pushEvent(propEv);
      events.push(propEv);
      if (defenderRig.hp <= 0 || dmg >= 14) {
        this.registerScoringHit(attackerId, defenderId);
      }
      return events;
    }

    // Case 0b: Held Weapon colliding with Arena / Pillar / Dynamic Prop (external contact impulse)
    const isPrimaryWeaponKind = (k: ColliderMeta['kind']): boolean =>
      k === 'blade' ||
      k === 'spearhead' ||
      k === 'macehead' ||
      k === 'shaft' ||
      k === 'crossguard';
    const isEnvKind = (k: ColliderMeta['kind']): boolean =>
      k === 'arena' || k === 'prop';

    if (
      (isPrimaryWeaponKind(meta1.kind) && meta1.fighterId && isEnvKind(meta2.kind)) ||
      (isPrimaryWeaponKind(meta2.kind) && meta2.fighterId && isEnvKind(meta1.kind))
    ) {
      const fId = isPrimaryWeaponKind(meta1.kind) ? meta1.fighterId! : meta2.fighterId!;
      const oppId: FighterId = fId === 'red' ? 'blue' : 'red';
      const wBody = isPrimaryWeaponKind(meta1.kind) ? b1 : b2;
      const envBody = isPrimaryWeaponKind(meta1.kind) ? b2 : b1;
      const envMeta = isPrimaryWeaponKind(meta1.kind) ? meta2 : meta1;
      const envHandle = isPrimaryWeaponKind(meta1.kind) ? h2 : h1;
      const wRig = this.weapons[fId];
      if (!wRig.disarmed && wRig.attachedToHand && wRig.bladeBody) {
        const relVel = subVec3(wBody.linvel(), envBody.linvel());
        const speed = lenVec3(relVel);
        // Flat floor scrapes slow the blade naturally via friction, never ripping the hilt out of
        // a fighter's hands; solid arena walls/pillars & dynamic props still apply full disarm stress.
        const isFloorCollider =
          envMeta.kind === 'arena' &&
          this.staticFloorColliders.some((c) => c.handle === envHandle);
        if (isFloorCollider) return null;
        const envImpulse = impulse;
        if (envImpulse > 3.2) {
          const knockDir = normalizeVec3(
            isPrimaryWeaponKind(meta1.kind)
              ? normal
              : { x: -normal.x, y: -normal.y, z: -normal.z },
          );
          accumulateWeaponContactImpulse(wRig, envImpulse, knockDir);
          const disarmed = checkDisarm(
            this.rapier,
            this.world,
            wRig,
            this.colliderRegistry,
            this.config.disarmThreshold,
            knockDir,
          );
          if (disarmed) {
            const wPos = wBody.translation();
            const pos: Vec3 = { x: wPos.x, y: wPos.y, z: wPos.z };
            const disarmEv: CombatEvent = {
              id: ++this.eventCounter,
              time: this.simTime,
              type: 'DISARM',
              attacker: oppId,
              defender: fId,
              position: pos,
              normal: knockDir,
              forceVector: totalForce,
              impactSpeed: speed,
              edgeAlignment: 0,
              axialAlignment: 0,
              impulse: envImpulse,
              damage: 0,
              label: `DISARM! (${envImpulse.toFixed(1)} N·s)`,
              heavy: true,
            };
            this.pushEvent(disarmEv);
            events.push(disarmEv);
            return events;
          }
        }
      }
      return null;
    }

    if (!meta1.fighterId || !meta2.fighterId) return null;
    if (meta1.fighterId === meta2.fighterId) return null;

    const isWeapon1 =
      meta1.kind === 'blade' ||
      meta1.kind === 'spearhead' ||
      meta1.kind === 'macehead' ||
      meta1.kind === 'shaft' ||
      meta1.kind === 'crossguard' ||
      meta1.kind === 'shield' ||
      meta1.kind === 'fist';
    const isWeapon2 =
      meta2.kind === 'blade' ||
      meta2.kind === 'spearhead' ||
      meta2.kind === 'macehead' ||
      meta2.kind === 'shaft' ||
      meta2.kind === 'crossguard' ||
      meta2.kind === 'shield' ||
      meta2.kind === 'fist';

    // Case A: Weapon-on-Weapon / Buckler Shield Bind & Parry!
    if (isWeapon1 && isWeapon2) {
      const p1 = b1.translation();
      const p2 = b2.translation();
      const midPos: Vec3 = {
        x: (p1.x + p2.x) * 0.5,
        y: (p1.y + p2.y) * 0.5,
        z: (p1.z + p2.z) * 0.5,
      };

      // Record immediate tactile blade contact force for both fighters (zero visual delay!)
      this.obsBuilder.recordImmediateBladeContactForce(meta1.fighterId, totalForce);
      this.obsBuilder.recordImmediateBladeContactForce(meta2.fighterId, {
        x: -totalForce.x,
        y: -totalForce.y,
        z: -totalForce.z,
      });

      const relVel = subVec3(b1.linvel(), b2.linvel());
      const speed = lenVec3(relVel);
      const effectiveImpulse = Math.max(impulse, speed * 1.45);

      // Steel buckler deflection: strongly deflects incoming blade & prevents bleed-through on adjacent substep
      const isBucklerBlock = meta1.kind === 'shield' || meta2.kind === 'shield';
      if (isBucklerBlock) {
        const shieldOwner = meta1.kind === 'shield' ? meta1.fighterId : meta2.fighterId;
        const incomingBody = meta1.kind === 'shield' ? b2 : b1;
        this.shieldBlockUntil[shieldOwner] = Math.max(
          this.shieldBlockUntil[shieldOwner],
          this.simTime + 0.14,
        );
        const deflectDir = normalizeVec3(
          subVec3(incomingBody.translation(), (meta1.kind === 'shield' ? b1 : b2).translation()),
        );
        incomingBody.applyImpulse(
          {
            x: deflectDir.x * 4.2,
            y: Math.max(1.2, deflectDir.y * 2.5 + 1.4),
            z: deflectDir.z * 4.2,
          },
          true,
        );
      }

      const pairKey = `parry_${Math.min(h1, h2)}_${Math.max(h1, h2)}`;
      const lastHit = this.hitCooldowns.get(pairKey) ?? -99;
      if (this.simTime - lastHit > 0.22 && (speed > 1.8 || effectiveImpulse > 2.2)) {
        this.hitCooldowns.set(pairKey, this.simTime);

        const heavyParry = effectiveImpulse > 10 || speed > 6.5;
        const parryEvent: CombatEvent = {
          id: ++this.eventCounter,
          time: this.simTime,
          type: 'PARRY',
          attacker: meta1.fighterId,
          defender: meta2.fighterId,
          position: midPos,
          normal,
          forceVector: totalForce,
          impactSpeed: speed,
          edgeAlignment: 0,
          axialAlignment: 0,
          impulse: effectiveImpulse,
          damage: 0,
          label: isBucklerBlock
            ? `BUCKLER BLOCK · ${speed.toFixed(1)} m/s`
            : `BLADE BIND · ${effectiveImpulse.toFixed(1)} N·s`,
          heavy: heavyParry,
        };
        this.pushEvent(parryEvent);
        events.push(parryEvent);

        this.activeForceVectors.push({
          origin: midPos,
          vector: {
            x: normal.x * Math.min(1.2, 0.25 + effectiveImpulse * 0.05),
            y: normal.y * Math.min(1.2, 0.25 + effectiveImpulse * 0.05),
            z: normal.z * Math.min(1.2, 0.25 + effectiveImpulse * 0.05),
          },
          kind: 'parry',
          ttl: 0.45,
        });

        // Physical Disarm check strictly from accumulated real external collision impulses
        for (const [fId, otherId, knockDir] of [
          [meta1.fighterId, meta2.fighterId, normal] as const,
          [
            meta2.fighterId,
            meta1.fighterId,
            { x: -normal.x, y: -normal.y, z: -normal.z },
          ] as const,
        ]) {
          const wRig = this.weapons[fId];
          const holdsPrimaryWeapon =
            (wRig.spec.isBladed || Boolean(wRig.spec.isBluntWeapon)) &&
            !wRig.disarmed &&
            wRig.attachedToHand;
          if (holdsPrimaryWeapon) {
            accumulateWeaponContactImpulse(wRig, effectiveImpulse, knockDir);
            const disarmed = checkDisarm(
              this.rapier,
              this.world,
              wRig,
              this.colliderRegistry,
              this.config.disarmThreshold,
              knockDir,
            );
            if (disarmed) {
              const disarmEv: CombatEvent = {
                id: ++this.eventCounter,
                time: this.simTime,
                type: 'DISARM',
                attacker: otherId,
                defender: fId,
                position: midPos,
                normal: knockDir,
                forceVector: totalForce,
                impactSpeed: speed,
                edgeAlignment: 0,
                axialAlignment: 0,
                impulse: effectiveImpulse,
                damage: 0,
                label: `DISARM! (${effectiveImpulse.toFixed(1)} N·s)`,
                heavy: true,
              };
              this.pushEvent(disarmEv);
              events.push(disarmEv);
              this.activeForceVectors.push({
                origin: midPos,
                vector: { x: knockDir.x * 1.1, y: 0.9, z: knockDir.z * 1.1 },
                kind: 'disarm',
                ttl: 0.85,
              });
              break;
            }
          }
        }
      }

      return events.length > 0 ? events : null;
    }

    // Case B: Weapon / Fist / Disarmed Hand striking Opponent Limb
    let attackerId: FighterId;
    let defenderId: FighterId;
    let weaponMeta: ColliderMeta;
    let limbMeta: ColliderMeta;
    let weaponBody: RAPIER.RigidBody;
    let limbBody: RAPIER.RigidBody;

    if (isWeapon1 && meta2.kind === 'limb') {
      attackerId = meta1.fighterId;
      defenderId = meta2.fighterId;
      weaponMeta = meta1;
      limbMeta = meta2;
      weaponBody = b1;
      limbBody = b2;
    } else if (isWeapon2 && meta1.kind === 'limb') {
      attackerId = meta2.fighterId;
      defenderId = meta1.fighterId;
      weaponMeta = meta2;
      limbMeta = meta1;
      weaponBody = b2;
      limbBody = b1;
    } else if (meta1.kind === 'limb' && meta2.kind === 'limb') {
      // Mid-fight disarm adaptation: disarmed fighters can strike/shove with bare fists!
      const isHand1 =
        (meta1.bodyPart === 'handR' || meta1.bodyPart === 'handL') &&
        this.weapons[meta1.fighterId].disarmed;
      const isHand2 =
        (meta2.bodyPart === 'handR' || meta2.bodyPart === 'handL') &&
        this.weapons[meta2.fighterId].disarmed;
      if (isHand1) {
        attackerId = meta1.fighterId;
        defenderId = meta2.fighterId;
        weaponMeta = { kind: 'fist', fighterId: meta1.fighterId, bodyPart: meta1.bodyPart };
        limbMeta = meta2;
        weaponBody = b1;
        limbBody = b2;
      } else if (isHand2) {
        attackerId = meta2.fighterId;
        defenderId = meta1.fighterId;
        weaponMeta = { kind: 'fist', fighterId: meta2.fighterId, bodyPart: meta2.bodyPart };
        limbMeta = meta1;
        weaponBody = b2;
        limbBody = b1;
      } else {
        return null;
      }
    } else {
      return null;
    }

    const attackerWeapon = this.weapons[attackerId];
    const isBladedContact =
      weaponMeta.kind === 'blade' || weaponMeta.kind === 'spearhead';
    const isMaceHeadContact = weaponMeta.kind === 'macehead';
    // Loose disarmed weapons on the ground do not score clean hits
    if (
      (isBladedContact || isMaceHeadContact || weaponMeta.kind === 'shaft') &&
      attackerWeapon.disarmed
    ) {
      return null;
    }

    // Active Buckler deflection window prevents high-speed CCD blade follow-through bleed damage
    if (
      (isBladedContact || isMaceHeadContact || weaponMeta.kind === 'shaft') &&
      this.simTime < this.shieldBlockUntil[defenderId]
    ) {
      return null;
    }

    const bodyPart = limbMeta.bodyPart ?? 'torso';
    const defenderRig = this.fighters[defenderId];
    const partSpec = PART_SPECS_MAP[bodyPart];
    const armorRating = defenderRig.config.armorProfile[bodyPart] ?? partSpec.defaultArmor;

    // Estimate weapon velocity at contact point (linear + angular cross r) BEFORE applying arrest
    const limbPos = limbBody.translation();
    const weaponPos = weaponBody.translation();
    const r = subVec3(limbPos, weaponPos);
    const wLin = weaponBody.linvel();
    const wAng = weaponBody.angvel();
    const weaponVelAtContact = addVec3(wLin, crossVec3(wAng, r));
    const targetVel = limbBody.linvel();

    const wTransform = getWeaponWorldTransform(attackerWeapon);
    const isPrimaryWeaponContact =
      isBladedContact ||
      isMaceHeadContact ||
      weaponMeta.kind === 'shaft' ||
      weaponMeta.kind === 'crossguard';
    const weaponRotation =
      isPrimaryWeaponContact && wTransform ? wTransform.rotation : weaponBody.rotation();

    // Anti-Clip Contact-Normal Velocity Cancellation + Restitution + 75ms Inward-Torque Arrest:
    // Applies on EVERY contact substep (even during hit cooldown) so shoulder motors never force
    // a blade through an opponent's torso/armor!
    if (isPrimaryWeaponContact && !attackerWeapon.disarmed && attackerWeapon.attachedToHand) {
      const attackerRig = this.fighters[attackerId];
      const attackerHandPos = wTransform ? wTransform.position : weaponPos;
      const outNormal = normalizeVec3(subVec3(attackerHandPos, limbPos));
      const relInto = dotVec3(subVec3(weaponVelAtContact, targetVel), outNormal);
      if (relInto < -0.1) {
        const bounceRestitution = armorRating >= 0.7 ? 0.42 : 0.18;
        const deltaV = -(1 + bounceRestitution) * relInto;
        weaponBody.setLinvel(
          {
            x: wLin.x + outNormal.x * deltaV * 0.85,
            y: wLin.y + outNormal.y * deltaV * 0.85,
            z: wLin.z + outNormal.z * deltaV * 0.85,
          },
          true,
        );
        // Brake high angular sweep velocity so the blade rebounds cleanly instead of tunneling
        weaponBody.setAngvel(
          { x: wAng.x * 0.2, y: wAng.y * 0.2, z: wAng.z * 0.2 },
          true,
        );
        // Also cancel inward momentum on lowerArmR & upperArmR so arm weight doesn't shove blade through
        for (const armPart of ['lowerArmR', 'upperArmR'] as const) {
          const ab = attackerRig.parts[armPart];
          const av = ab.linvel();
          const armInto = dotVec3(subVec3(av, targetVel), outNormal);
          if (armInto < 0) {
            const corr = -(1 + bounceRestitution * 0.5) * armInto * 0.75;
            ab.setLinvel(
              {
                x: av.x + outNormal.x * corr,
                y: av.y + outNormal.y * corr,
                z: av.z + outNormal.z * corr,
              },
              true,
            );
          }
        }
      }
      attackerRig.weaponArrestTimer = 0.08;
      attackerRig.weaponArrestNormal = outNormal;
    }

    const cooldownKey = `hit_${attackerId}_${defenderId}_${weaponMeta.kind}`;
    const prevTime = this.hitCooldowns.get(cooldownKey) ?? -99;
    if (this.simTime - prevTime < 0.28) return null;

    const evalResult = evaluateCombatHit({
      weaponRotation,
      weaponVelocityAtContact: weaponVelAtContact,
      targetVelocityAtContact: targetVel,
      contactNormal: normal,
      contactImpulse: impulse,
      isBladed: isBladedContact,
      isSpearhead: weaponMeta.kind === 'spearhead',
      isMaceHead: isMaceHeadContact,
      armorPenetration: attackerWeapon.spec.armorPenetration,
      isShaft: weaponMeta.kind === 'shaft',
      bodyPart,
      partDamageMultiplier: partSpec.damageMultiplier,
      armorRating,
      ruleset: this.ruleset,
    });

    if (evalResult.impactSpeed < 2.0 && evalResult.damage <= 0) {
      return null;
    }

    this.hitCooldowns.set(cooldownKey, this.simTime);

    // Record tactile force on attacker's blade
    this.obsBuilder.recordImmediateBladeContactForce(attackerId, totalForce);

    // Apply damage, stagger stiffness reduction, and knockback impulse
    if (evalResult.damage > 0) {
      defenderRig.hp = Math.max(0, defenderRig.hp - evalResult.damage);
    }
    if (evalResult.staggerDuration > 0) {
      defenderRig.staggerTimer = Math.max(
        defenderRig.staggerTimer,
        evalResult.staggerDuration,
      );
      defenderRig.staggerStiffnessFloor = Math.min(
        defenderRig.staggerStiffnessFloor,
        evalResult.staggerStiffnessFactor,
      );
    }

    // Physical knockback impulse on struck limb (amplified on shoves/heavy hits)
    const knockDir = normalizeVec3(subVec3(weaponVelAtContact, targetVel));
    const knockMag =
      evalResult.hitType === 'BLUNT'
        ? Math.min(28, 6 + evalResult.impulse * 0.9)
        : evalResult.heavy
          ? 12
          : 4.5;
    limbBody.applyImpulse(
      {
        x: knockDir.x * knockMag,
        y: Math.max(-1, knockDir.y * knockMag * 0.4 + 1.2),
        z: knockDir.z * knockMag,
      },
      true,
    );

    const hitPos: Vec3 = { x: limbPos.x, y: limbPos.y, z: limbPos.z };
    const combatEv: CombatEvent = {
      id: ++this.eventCounter,
      time: this.simTime,
      type: evalResult.hitType,
      attacker: attackerId,
      defender: defenderId,
      bodyPart,
      position: hitPos,
      normal,
      forceVector: totalForce,
      impactSpeed: evalResult.impactSpeed,
      edgeAlignment: evalResult.edgeAlignment,
      axialAlignment: evalResult.axialAlignment,
      impulse: evalResult.impulse,
      damage: evalResult.damage,
      label: evalResult.label,
      heavy: evalResult.heavy || defenderRig.hp <= 0,
    };
    this.pushEvent(combatEv);
    events.push(combatEv);

    this.activeForceVectors.push({
      origin: hitPos,
      vector: {
        x: knockDir.x * Math.min(1.3, 0.35 + evalResult.damage * 0.02),
        y: knockDir.y * Math.min(1.3, 0.35 + evalResult.damage * 0.02),
        z: knockDir.z * Math.min(1.3, 0.35 + evalResult.damage * 0.02),
      },
      kind: 'hit',
      ttl: 0.55,
    });

    // Register scoring hit into ruleset state machine (including Afterblow / Double-Hit!)
    if (evalResult.isScoringHit) {
      this.registerScoringHit(attackerId, defenderId);
    }

    return events;
  }

  /**
   * Publicly callable helper (also used by physics tests) to record a verified scoring hit
   * and evaluate HEMA Afterblow / Double-Hit windows.
   */
  public registerScoringHit(attacker: FighterId, defender: FighterId): void {
    if (
      this.boutPhase !== 'ACTIVE' &&
      this.boutPhase !== 'AFTERBLOW_WINDOW'
    ) {
      return;
    }

    if (this.ruleset.afterblowEnabled) {
      if (!this.pendingAfterblow) {
        // First hit opens the 0.8s afterblow window
        this.pendingAfterblow = {
          firstAttacker: attacker,
          firstDefender: defender,
          openedAt: this.simTime,
          expiresAt: this.simTime + this.ruleset.afterblowWindowSec,
        };
        this.boutPhase = 'AFTERBLOW_WINDOW';
        this.boutBannerText = `AFTERBLOW WINDOW (${attacker.toUpperCase()} HIT)`;
      } else if (attacker === this.pendingAfterblow.firstDefender) {
        // Mutual counter-hit within 0.8s -> DOUBLE HIT penalty to BOTH fighters!
        this.scores.red = Number(
          (this.scores.red + this.ruleset.doubleHitPenalty).toFixed(2),
        );
        this.scores.blue = Number(
          (this.scores.blue + this.ruleset.doubleHitPenalty).toFixed(2),
        );
        this.pendingAfterblow = null;
        this.boutPhase = 'DOUBLE_HIT';
        this.boutBannerText = 'DOUBLE HIT! (-0.8 BOTH)';
        this.boutEndResetTimer = 2.0;
      }
      return;
    }

    // Non-afterblow rulesets: check fatal HP drop or direct scoring
    if (this.fighters[defender].hp <= 0) {
      this.scores[attacker] = Number(
        (this.scores[attacker] + this.ruleset.cleanHitScore).toFixed(2),
      );
      this.scores[defender] = Number(
        (this.scores[defender] - this.ruleset.cleanHitScore).toFixed(2),
      );
      this.boutPhase = 'CLEAN_HIT';
      this.boutBannerText = `CLEAN HIT · ${attacker.toUpperCase()} SCORES`;
      this.boutEndResetTimer = 2.2;
    } else if (this.ruleset.id === 'unarmed_boxing') {
      // Incremental points for clean upper-body punches
      this.scores[attacker] = Number((this.scores[attacker] + 0.25).toFixed(2));
    }
  }

  private updateRulesetState(dt: number): void {
    // Handle post-exchange auto reset timer
    if (this.boutEndResetTimer > 0) {
      this.boutEndResetTimer -= dt;
      if (this.boutEndResetTimer <= 0 && this.autoResetOnBoutEnd) {
        this.resetBout(false);
      }
      return;
    }

    // 1. Resolve open Afterblow Window when 0.8s expires cleanly
    if (this.pendingAfterblow && this.simTime >= this.pendingAfterblow.expiresAt) {
      const winner = this.pendingAfterblow.firstAttacker;
      const loser = this.pendingAfterblow.firstDefender;
      this.scores[winner] = Number(
        (this.scores[winner] + this.ruleset.cleanHitScore).toFixed(2),
      );
      this.scores[loser] = Number(
        (this.scores[loser] - this.ruleset.cleanHitScore).toFixed(2),
      );
      this.pendingAfterblow = null;
      this.boutPhase = 'CLEAN_HIT';
      this.boutBannerText = `CLEAN HIT · ${winner.toUpperCase()} (+1.0)`;
      this.boutEndResetTimer = 2.0;
      return;
    }

    // 2. Ring-Out detection
    if (this.ruleset.ringOutEnabled || this.arena.ringOutYThreshold !== undefined) {
      const yThresh = this.arena.ringOutYThreshold ?? this.arena.floorY - 0.6;
      const rThresh = this.arena.ringOutRadius ?? this.arena.playableHalfWidth + 0.5;
      for (const id of ['red', 'blue'] as const) {
        const oppId: FighterId = id === 'red' ? 'blue' : 'red';
        const p = this.fighters[id].parts.pelvis.translation();
        const outOfBounds =
          p.y < yThresh || Math.abs(p.x) > rThresh || Math.abs(p.z) > rThresh;
        if (outOfBounds) {
          this.scores[oppId] = Number((this.scores[oppId] + 1.0).toFixed(2));
          this.scores[id] = Number((this.scores[id] - 1.0).toFixed(2));
          this.boutPhase = 'RING_OUT';
          this.boutBannerText = `RING OUT! ${oppId.toUpperCase()} WINS`;
          this.boutEndResetTimer = 2.2;
          return;
        }
      }
    }

    // 3. Knockdown detection (Armored Harnischfechten & Unarmed Boxing)
    if (this.ruleset.knockdownEnabled) {
      for (const id of ['red', 'blue'] as const) {
        const oppId: FighterId = id === 'red' ? 'blue' : 'red';
        if (this.fighters[id].isKnockedDown) {
          this.scores[oppId] = Number((this.scores[oppId] + 1.0).toFixed(2));
          this.scores[id] = Number((this.scores[id] - 1.0).toFixed(2));
          this.boutPhase = 'KNOCKDOWN';
          this.boutBannerText = `KNOCKDOWN! ${oppId.toUpperCase()} SCORES`;
          this.boutEndResetTimer = 2.2;
          return;
        }
      }
    }

    // 4. Clinch / Stuck Reset (<0.45m for >4s in Boxing / Blossfechten)
    if (this.ruleset.clinchResetEnabled) {
      const redP = this.fighters.red.parts.pelvis.translation();
      const blueP = this.fighters.blue.parts.pelvis.translation();
      const d = distXZ(redP, blueP);
      if (d < this.ruleset.clinchDistance) {
        this.clinchDuration += dt;
        if (this.clinchDuration >= this.ruleset.clinchDurationSec) {
          this.clinchDuration = 0;
          this.boutPhase = 'CLINCH_RESET';
          this.boutBannerText = 'CLINCH BREAK · RESETTING MEASURE';
          this.boutEndResetTimer = 1.1;
          // Push fighters apart physically before reset
          this.fighters.red.parts.pelvis.applyImpulse({ x: -18, y: 4, z: 0 }, true);
          this.fighters.blue.parts.pelvis.applyImpulse({ x: 18, y: 4, z: 0 }, true);
        }
      } else {
        this.clinchDuration = Math.max(0, this.clinchDuration - dt * 2);
      }
    }
  }

  private pushEvent(ev: CombatEvent): void {
    this.recentEvents.push(ev);
    if (this.recentEvents.length > 24) {
      this.recentEvents.shift();
    }
  }

  /**
   * Export complete decoupled snapshot for Three.js Renderer and UI HUD.
   */
  public getSnapshot(): WorldSnapshot {
    const bodies: BodyTransformSnapshot[] = [];
    const jointDebugLines: Array<{ from: Vec3; to: Vec3; fighterId: FighterId }> = [];

    for (const fighterId of ['red', 'blue'] as const) {
      const rig = this.fighters[fighterId];
      for (const spec of HUMANOID_PARTS) {
        const body = rig.parts[spec.name];
        const t = body.translation();
        const r = body.rotation();
        const v = body.linvel();
        bodies.push({
          id: `${fighterId}_${spec.name}`,
          kind: 'limb',
          fighterId,
          partName: spec.name,
          armorRating: rig.config.armorProfile[spec.name] ?? 0,
          position: { x: t.x, y: t.y, z: t.z },
          rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
          linvel: { x: v.x, y: v.y, z: v.z },
          halfExtents: spec.halfExtents,
          radius: spec.radius,
          halfHeight: spec.halfHeight,
        });
      }

      for (const jSpec of HUMANOID_JOINTS) {
        const p = rig.parts[jSpec.parent].translation();
        const c = rig.parts[jSpec.child].translation();
        jointDebugLines.push({
          from: { x: p.x, y: p.y, z: p.z },
          to: { x: c.x, y: c.y, z: c.z },
          fighterId,
        });
      }

      const wRig = this.weapons[fighterId];
      const wTransform = getWeaponWorldTransform(wRig);
      if (wTransform) {
        bodies.push({
          id: `${fighterId}_weapon_blade`,
          kind: 'weapon_blade',
          fighterId,
          weaponPreset: wRig.spec.id,
          position: { ...wTransform.position },
          rotation: { ...wTransform.rotation },
          linvel: { ...wTransform.linvel },
          angvel: { ...wTransform.angvel },
          bladeLength: wRig.spec.bladeLength,
          hiltLength: wRig.spec.hiltLength,
          crossguardWidth: wRig.spec.crossguardWidth,
          disarmed: wRig.disarmed,
        });
      }
      if (wRig.shieldBody) {
        const t = wRig.shieldBody.translation();
        const r = wRig.shieldBody.rotation();
        const v = wRig.shieldBody.linvel();
        bodies.push({
          id: `${fighterId}_weapon_shield`,
          kind: 'weapon_shield',
          fighterId,
          weaponPreset: wRig.spec.id,
          position: { x: t.x, y: t.y, z: t.z },
          rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
          linvel: { x: v.x, y: v.y, z: v.z },
          radius: wRig.spec.shieldRadius,
        });
      }
    }

    for (const prop of this.dynamicProps) {
      const t = prop.body.translation();
      const r = prop.body.rotation();
      const v = prop.body.linvel();
      bodies.push({
        id: prop.spec.id,
        kind: 'arena_prop',
        propKind: prop.spec.kind,
        position: { x: t.x, y: t.y, z: t.z },
        rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
        linvel: { x: v.x, y: v.y, z: v.z },
        halfExtents: prop.spec.halfExtents,
        radius: prop.spec.radius,
        halfHeight: prop.spec.halfHeight,
      });
    }

    const buildFighterStatus = (id: FighterId): FighterStatusSnapshot => {
      const rig = this.fighters[id];
      const wRig = this.weapons[id];
      const pPos = rig.parts.pelvis.translation();
      const hPos = rig.parts.head.translation();
      return {
        id,
        hp: rig.hp,
        maxHp: rig.maxHp,
        score: this.scores[id],
        weaponHeld:
          wRig.spec.isBladed || Boolean(wRig.spec.isBluntWeapon)
            ? !wRig.disarmed
            : true,
        hasOffhandItem: Boolean(wRig.shieldBody),
        offhandGripActive: wRig.offhandGripActive,
        weaponPreset: wRig.spec.id,
        staggerRemaining: rig.staggerTimer,
        stiffnessScale: rig.config.jointStiffnessScale,
        isKnockedDown: rig.isKnockedDown,
        intentLabel: rig.lastAction.intentLabel,
        guardPose: rig.lastAction.guardPose,
        attackPhase: rig.lastAction.attackPhase,
        pelvisPos: { x: pPos.x, y: pPos.y, z: pPos.z },
        headPos: { x: hPos.x, y: hPos.y, z: hPos.z },
      };
    };

    return {
      simTime: this.simTime,
      stepCount: this.stepCount,
      boutPhase: this.boutPhase,
      boutBannerText: this.boutBannerText,
      afterblowRemaining: this.pendingAfterblow
        ? Math.max(0, this.pendingAfterblow.expiresAt - this.simTime)
        : 0,
      clinchDuration: this.clinchDuration,
      roundNumber: this.roundNumber,
      red: buildFighterStatus('red'),
      blue: buildFighterStatus('blue'),
      bodies,
      recentEvents: [...this.recentEvents],
      activeForceVectors: this.activeForceVectors.map((fv) => ({
        origin: { ...fv.origin },
        vector: { ...fv.vector },
        kind: fv.kind,
        ttl: fv.ttl,
      })),
      redHeightmap: this.lastRedHeightmap,
      jointDebugLines,
      armoredVisuals: this.ruleset.armored,
    };
  }
}
