// Future-proof RL observation builder with configurable visual latency buffer (default 150ms)

import { sampleArenaHeightAt } from './arenas';
import {
  type EquippedWeaponRig,
  getWeaponWorldTransform,
} from './equipment';
import {
  computeHumanoidGroundStatus,
  type HumanoidRig,
  readJointAngles,
} from './humanoid';
import { lenVec3 } from './math';
import type {
  ArenaConfig,
  EntityObservation,
  FighterId,
  HeightmapObservation,
  Observation,
  ProprioObservation,
  RulesetId,
  Vec3,
  WeaponPresetId,
} from './types';

interface DelayedEntityFrame {
  timestamp: number;
  entities: EntityObservation;
}

export class ObservationBuilder {
  private delayBuffers: Record<FighterId, DelayedEntityFrame[]> = {
    red: [],
    blue: [],
  };

  private bladeContactForces: Record<FighterId, Vec3> = {
    red: { x: 0, y: 0, z: 0 },
    blue: { x: 0, y: 0, z: 0 },
  };

  public reset(): void {
    this.delayBuffers.red = [];
    this.delayBuffers.blue = [];
    this.bladeContactForces.red = { x: 0, y: 0, z: 0 };
    this.bladeContactForces.blue = { x: 0, y: 0, z: 0 };
  }

  public recordImmediateBladeContactForce(fighterId: FighterId, force: Vec3): void {
    const cur = this.bladeContactForces[fighterId];
    if (lenVec3(force) >= lenVec3(cur)) {
      this.bladeContactForces[fighterId] = { ...force };
    }
  }

  public decayContactForces(): void {
    this.bladeContactForces.red = { x: 0, y: 0, z: 0 };
    this.bladeContactForces.blue = { x: 0, y: 0, z: 0 };
  }

  public buildObservation(params: {
    simTime: number;
    visualDelayMs: number;
    selfRig: HumanoidRig;
    selfWeapon: EquippedWeaponRig;
    oppRig: HumanoidRig;
    oppWeapon: EquippedWeaponRig;
    arena: ArenaConfig;
    rulesetId: RulesetId;
    weaponPreset: WeaponPresetId;
    dynamicPropStates: Array<{ id: string; kind: string; pos: Vec3; vel: Vec3 }>;
  }): Observation {
    const {
      simTime,
      visualDelayMs,
      selfRig,
      selfWeapon,
      oppRig,
      oppWeapon,
      arena,
      rulesetId,
      weaponPreset,
      dynamicPropStates,
    } = params;

    const sampleGround = (x: number, z: number) => sampleArenaHeightAt(arena, x, z);

    // 1. Immediate Proprioception & Blade-Contact Forces (ZERO visual delay)
    const pelvisPos = selfRig.parts.pelvis.translation();
    const pelvisVel = selfRig.parts.pelvis.linvel();
    const pelvisRot = selfRig.parts.pelvis.rotation();
    const { groundedFeet, torsoUpY } = computeHumanoidGroundStatus(
      selfRig,
      sampleGround,
    );

    const selfWTransform = getWeaponWorldTransform(selfWeapon);
    const hasPrimarySpec =
      selfWeapon.spec.isBladed || Boolean(selfWeapon.spec.isBluntWeapon);
    const hasPrimaryWeapon = hasPrimarySpec ? !selfWeapon.disarmed && !!selfWTransform : false;
    const hasOffhandItem = Boolean(selfWeapon.shieldBody);
    const weaponHeld = hasPrimarySpec ? hasPrimaryWeapon : true;
    const weaponPos = selfWTransform ? selfWTransform.position : selfRig.parts.handR.translation();
    const weaponVel = selfWTransform ? selfWTransform.linvel : selfRig.parts.handR.linvel();

    const contactForce = this.bladeContactForces[selfRig.fighterId];
    const proprio: ProprioObservation = {
      pelvisPos: { x: pelvisPos.x, y: pelvisPos.y, z: pelvisPos.z },
      pelvisVel: { x: pelvisVel.x, y: pelvisVel.y, z: pelvisVel.z },
      pelvisQuat: {
        x: pelvisRot.x,
        y: pelvisRot.y,
        z: pelvisRot.z,
        w: pelvisRot.w,
      },
      torsoUpY,
      facingYaw: selfRig.facingYaw,
      hp: selfRig.hp,
      maxHp: selfRig.maxHp,
      stamina: selfRig.stamina,
      staggerRemaining: selfRig.staggerTimer,
      stiffnessScale: selfRig.config.jointStiffnessScale,
      weaponHeld,
      hasPrimaryWeapon,
      hasOffhandItem,
      weaponPos: weaponPos ? { x: weaponPos.x, y: weaponPos.y, z: weaponPos.z } : null,
      weaponVel: weaponVel ? { x: weaponVel.x, y: weaponVel.y, z: weaponVel.z } : null,
      bladeContactForce: { ...contactForce },
      bladeContactMagnitude: lenVec3(contactForce),
      jointAngles: readJointAngles(selfRig),
      groundedFeet,
    };

    // 2. Local 9x9 Terrain Heightmap around fighter in fighter heading frame
    const gridSize = 9;
    const cellSpacing = 0.4;
    const halfSpan = ((gridSize - 1) * cellSpacing) * 0.5;
    const cosY = Math.cos(selfRig.facingYaw);
    const sinY = Math.sin(selfRig.facingYaw);
    const heights: number[] = new Array(gridSize * gridSize);

    let idx = 0;
    for (let gz = 0; gz < gridSize; gz++) {
      const localZ = -halfSpan + gz * cellSpacing;
      for (let gx = 0; gx < gridSize; gx++) {
        const localX = -halfSpan + gx * cellSpacing;
        const worldX = pelvisPos.x + localX * cosY + localZ * sinY;
        const worldZ = pelvisPos.z - localX * sinY + localZ * cosY;
        heights[idx++] = sampleGround(worldX, worldZ);
      }
    }

    const terrainHeightmap: HeightmapObservation = {
      origin: { x: pelvisPos.x, y: arena.floorY, z: pelvisPos.z },
      yaw: selfRig.facingYaw,
      gridSize,
      cellSpacing,
      heights,
    };

    // 3. Current Visual Entity Snapshot -> pushed into delayed ring buffer
    const oppPelvis = oppRig.parts.pelvis.translation();
    const oppVel = oppRig.parts.pelvis.linvel();
    const oppTorso = oppRig.parts.torso.translation();
    const oppHead = oppRig.parts.head.translation();
    const oppWTransform = getWeaponWorldTransform(oppWeapon);
    const oppWPos = oppWTransform ? oppWTransform.position : oppRig.parts.handR.translation();
    const oppWVel = oppWTransform ? oppWTransform.linvel : oppRig.parts.handR.linvel();

    const currentEntities: EntityObservation = {
      opponentPelvisPos: { x: oppPelvis.x, y: oppPelvis.y, z: oppPelvis.z },
      opponentPelvisVel: { x: oppVel.x, y: oppVel.y, z: oppVel.z },
      opponentTorsoPos: { x: oppTorso.x, y: oppTorso.y, z: oppTorso.z },
      opponentHeadPos: { x: oppHead.x, y: oppHead.y, z: oppHead.z },
      opponentWeaponPos: oppWPos ? { x: oppWPos.x, y: oppWPos.y, z: oppWPos.z } : null,
      opponentWeaponVel: oppWVel ? { x: oppWVel.x, y: oppWVel.y, z: oppWVel.z } : null,
      opponentIsAttacking: oppRig.lastAction.isAttacking,
      opponentAttackPhase: oppRig.lastAction.attackPhase,
      opponentAlive: oppRig.hp > 0,
      nearbyProps: dynamicPropStates.map((p) => ({
        id: p.id,
        kind: p.kind,
        pos: { ...p.pos },
        vel: { ...p.vel },
      })),
    };

    const buffer = this.delayBuffers[selfRig.fighterId];
    buffer.push({ timestamp: simTime, entities: currentEntities });

    const delaySec = Math.max(0, visualDelayMs) / 1000;
    const targetTime = simTime - delaySec;

    // Pick the newest frame whose timestamp <= targetTime (simulating visual latency)
    let delayedEntities = buffer[0].entities;
    let pruneCount = 0;
    for (let i = 0; i < buffer.length; i++) {
      if (buffer[i].timestamp <= targetTime) {
        delayedEntities = buffer[i].entities;
        pruneCount = i;
      } else {
        break;
      }
    }
    if (pruneCount > 1) {
      buffer.splice(0, pruneCount - 1);
    }
    // Cap buffer length safely
    if (buffer.length > 180) {
      buffer.splice(0, buffer.length - 180);
    }

    return {
      fighterId: selfRig.fighterId,
      timestamp: simTime,
      visualDelayMs,
      proprio,
      terrainHeightmap,
      entities: delayedEntities,
      weaponPreset,
      rulesetId,
      arenaBounds: {
        halfWidth: arena.playableHalfWidth,
        halfDepth: arena.playableHalfDepth,
        floorY: arena.floorY,
      },
    };
  }
}
