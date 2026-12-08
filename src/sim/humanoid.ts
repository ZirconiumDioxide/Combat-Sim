// Articulated 15-part biomechanical humanoid rig with PD torque actuation and bipedal balance

import type RAPIER from '@dimforge/rapier3d-compat';
import {
  type ColliderMeta,
  getFighterBodyCollisionGroups,
} from './collisionGroups';
import {
  addVec3,
  angleWrap,
  clamp,
  clampMagVec3,
  quatConjugate,
  quatDeltaRotationVector,
  quatFromEulerXYZ,
  quatFromEulerYXZ,
  quatMultiply,
  rotateVec3ByQuat,
  subVec3,
} from './math';
import type {
  Action,
  BodyConfig,
  BodyPartName,
  BodyPartSpec,
  FighterId,
  GuardPoseId,
  JointName,
  Quat,
  Vec3,
} from './types';

// Realistic ~75.4 kg, 1.78m adult human proportion & mass table
// Coordinate convention at yaw = 0: +Z forward, +Y up, +X left, -X right
export const HUMANOID_PARTS: BodyPartSpec[] = [
  {
    name: 'pelvis',
    mass: 11.5,
    shape: 'box',
    halfExtents: { x: 0.14, y: 0.085, z: 0.095 },
    offsetFromPelvis: { x: 0, y: 0, z: 0 },
    damageMultiplier: 0.9,
    defaultArmor: 0,
  },
  {
    name: 'torso',
    mass: 22.0,
    shape: 'box',
    halfExtents: { x: 0.165, y: 0.21, z: 0.105 },
    offsetFromPelvis: { x: 0, y: 0.31, z: 0 },
    damageMultiplier: 1.15,
    defaultArmor: 0,
  },
  {
    name: 'head',
    mass: 4.8,
    shape: 'sphere',
    radius: 0.115,
    offsetFromPelvis: { x: 0, y: 0.67, z: 0.01 },
    damageMultiplier: 1.6,
    defaultArmor: 0,
  },
  // Left Arm (+X)
  {
    name: 'upperArmL',
    mass: 2.3,
    shape: 'capsule',
    halfHeight: 0.115,
    radius: 0.048,
    offsetFromPelvis: { x: 0.23, y: 0.35, z: 0 },
    damageMultiplier: 0.72,
    defaultArmor: 0,
  },
  {
    name: 'lowerArmL',
    mass: 1.6,
    shape: 'capsule',
    halfHeight: 0.105,
    radius: 0.04,
    offsetFromPelvis: { x: 0.23, y: 0.09, z: 0 },
    damageMultiplier: 0.68,
    defaultArmor: 0,
  },
  {
    name: 'handL',
    mass: 0.6,
    shape: 'sphere',
    radius: 0.046,
    offsetFromPelvis: { x: 0.23, y: -0.08, z: 0 },
    damageMultiplier: 0.6,
    defaultArmor: 0,
  },
  // Right Arm (-X)
  {
    name: 'upperArmR',
    mass: 2.3,
    shape: 'capsule',
    halfHeight: 0.115,
    radius: 0.048,
    offsetFromPelvis: { x: -0.23, y: 0.35, z: 0 },
    damageMultiplier: 0.72,
    defaultArmor: 0,
  },
  {
    name: 'lowerArmR',
    mass: 1.6,
    shape: 'capsule',
    halfHeight: 0.105,
    radius: 0.04,
    offsetFromPelvis: { x: -0.23, y: 0.09, z: 0 },
    damageMultiplier: 0.68,
    defaultArmor: 0,
  },
  {
    name: 'handR',
    mass: 0.6,
    shape: 'sphere',
    radius: 0.046,
    offsetFromPelvis: { x: -0.23, y: -0.08, z: 0 },
    damageMultiplier: 0.6,
    defaultArmor: 0,
  },
  // Left Leg (+X)
  {
    name: 'thighL',
    mass: 8.5,
    shape: 'capsule',
    halfHeight: 0.16,
    radius: 0.068,
    offsetFromPelvis: { x: 0.105, y: -0.28, z: 0 },
    damageMultiplier: 0.78,
    defaultArmor: 0,
  },
  {
    name: 'shinL',
    mass: 4.2,
    shape: 'capsule',
    halfHeight: 0.16,
    radius: 0.052,
    offsetFromPelvis: { x: 0.105, y: -0.68, z: 0 },
    damageMultiplier: 0.65,
    defaultArmor: 0,
  },
  {
    name: 'footL',
    mass: 1.3,
    shape: 'box',
    halfExtents: { x: 0.055, y: 0.036, z: 0.11 },
    offsetFromPelvis: { x: 0.105, y: -0.91, z: 0.035 },
    damageMultiplier: 0.45,
    defaultArmor: 0,
  },
  // Right Leg (-X)
  {
    name: 'thighR',
    mass: 8.5,
    shape: 'capsule',
    halfHeight: 0.16,
    radius: 0.068,
    offsetFromPelvis: { x: -0.105, y: -0.28, z: 0 },
    damageMultiplier: 0.78,
    defaultArmor: 0,
  },
  {
    name: 'shinR',
    mass: 4.2,
    shape: 'capsule',
    halfHeight: 0.16,
    radius: 0.052,
    offsetFromPelvis: { x: -0.105, y: -0.68, z: 0 },
    damageMultiplier: 0.65,
    defaultArmor: 0,
  },
  {
    name: 'footR',
    mass: 1.3,
    shape: 'box',
    halfExtents: { x: 0.055, y: 0.036, z: 0.11 },
    offsetFromPelvis: { x: -0.105, y: -0.91, z: 0.035 },
    damageMultiplier: 0.45,
    defaultArmor: 0,
  },
];

export const PART_SPECS_MAP: Record<BodyPartName, BodyPartSpec> = Object.fromEntries(
  HUMANOID_PARTS.map((p) => [p.name, p]),
) as Record<BodyPartName, BodyPartSpec>;

interface JointSpec {
  name: JointName;
  parent: BodyPartName;
  child: BodyPartName;
  anchorParent: Vec3;
  anchorChild: Vec3;
  kind: 'spherical' | 'revolute';
  axis?: Vec3;
  limits?: [number, number];
  kp: number;
  kd: number;
  maxTorque: number;
}

export const HUMANOID_JOINTS: JointSpec[] = [
  {
    name: 'spine',
    parent: 'pelvis',
    child: 'torso',
    anchorParent: { x: 0, y: 0.095, z: 0 },
    anchorChild: { x: 0, y: -0.215, z: 0 },
    kind: 'spherical',
    kp: 320,
    kd: 26,
    maxTorque: 260,
  },
  {
    name: 'neck',
    parent: 'torso',
    child: 'head',
    anchorParent: { x: 0, y: 0.23, z: 0.01 },
    anchorChild: { x: 0, y: -0.13, z: 0 },
    kind: 'spherical',
    kp: 85,
    kd: 9,
    maxTorque: 65,
  },
  // Left Arm
  {
    name: 'shoulderL',
    parent: 'torso',
    child: 'upperArmL',
    anchorParent: { x: 0.21, y: 0.175, z: 0 },
    anchorChild: { x: 0, y: 0.135, z: 0 },
    kind: 'spherical',
    kp: 125,
    kd: 11,
    maxTorque: 120,
  },
  {
    name: 'elbowL',
    parent: 'upperArmL',
    child: 'lowerArmL',
    anchorParent: { x: 0, y: -0.135, z: 0 },
    anchorChild: { x: 0, y: 0.125, z: 0 },
    kind: 'revolute',
    axis: { x: 1, y: 0, z: 0 },
    limits: [-2.45, 0.08],
    kp: 95,
    kd: 8.5,
    maxTorque: 95,
  },
  {
    name: 'wristL',
    parent: 'lowerArmL',
    child: 'handL',
    anchorParent: { x: 0, y: -0.125, z: 0 },
    anchorChild: { x: 0, y: 0.045, z: 0 },
    kind: 'spherical',
    kp: 45,
    kd: 4.5,
    maxTorque: 42,
  },
  // Right Arm (dominant weapon arm: crisp high-bandwidth actuation)
  {
    name: 'shoulderR',
    parent: 'torso',
    child: 'upperArmR',
    anchorParent: { x: -0.21, y: 0.175, z: 0 },
    anchorChild: { x: 0, y: 0.135, z: 0 },
    kind: 'spherical',
    kp: 155,
    kd: 12.5,
    maxTorque: 155,
  },
  {
    name: 'elbowR',
    parent: 'upperArmR',
    child: 'lowerArmR',
    anchorParent: { x: 0, y: -0.135, z: 0 },
    anchorChild: { x: 0, y: 0.125, z: 0 },
    kind: 'revolute',
    axis: { x: 1, y: 0, z: 0 },
    limits: [-2.45, 0.08],
    kp: 115,
    kd: 9.5,
    maxTorque: 115,
  },
  {
    name: 'wristR',
    parent: 'lowerArmR',
    child: 'handR',
    anchorParent: { x: 0, y: -0.125, z: 0 },
    anchorChild: { x: 0, y: 0.045, z: 0 },
    kind: 'spherical',
    kp: 78,
    kd: 6.5,
    maxTorque: 72,
  },
  // Left Leg
  {
    name: 'hipL',
    parent: 'pelvis',
    child: 'thighL',
    anchorParent: { x: 0.105, y: -0.09, z: 0 },
    anchorChild: { x: 0, y: 0.19, z: 0 },
    kind: 'spherical',
    kp: 240,
    kd: 22,
    maxTorque: 210,
  },
  {
    name: 'kneeL',
    parent: 'thighL',
    child: 'shinL',
    anchorParent: { x: 0, y: -0.2, z: 0 },
    anchorChild: { x: 0, y: 0.2, z: 0 },
    kind: 'revolute',
    axis: { x: 1, y: 0, z: 0 },
    limits: [-0.08, 2.35],
    kp: 190,
    kd: 18,
    maxTorque: 175,
  },
  {
    name: 'ankleL',
    parent: 'shinL',
    child: 'footL',
    anchorParent: { x: 0, y: -0.2, z: 0 },
    anchorChild: { x: 0, y: 0.036, z: -0.035 },
    kind: 'spherical',
    kp: 95,
    kd: 10,
    maxTorque: 85,
  },
  // Right Leg
  {
    name: 'hipR',
    parent: 'pelvis',
    child: 'thighR',
    anchorParent: { x: -0.105, y: -0.09, z: 0 },
    anchorChild: { x: 0, y: 0.19, z: 0 },
    kind: 'spherical',
    kp: 240,
    kd: 22,
    maxTorque: 210,
  },
  {
    name: 'kneeR',
    parent: 'thighR',
    child: 'shinR',
    anchorParent: { x: 0, y: -0.2, z: 0 },
    anchorChild: { x: 0, y: 0.2, z: 0 },
    kind: 'revolute',
    axis: { x: 1, y: 0, z: 0 },
    limits: [-0.08, 2.35],
    kp: 190,
    kd: 18,
    maxTorque: 175,
  },
  {
    name: 'ankleR',
    parent: 'shinR',
    child: 'footR',
    anchorParent: { x: 0, y: -0.2, z: 0 },
    anchorChild: { x: 0, y: 0.036, z: -0.035 },
    kind: 'spherical',
    kp: 95,
    kd: 10,
    maxTorque: 85,
  },
];

export const STANDING_PELVIS_HEIGHT = 0.96;

export interface HumanoidRig {
  fighterId: FighterId;
  config: BodyConfig;
  parts: Record<BodyPartName, RAPIER.RigidBody>;
  colliders: Record<BodyPartName, RAPIER.Collider>;
  joints: Record<JointName, RAPIER.ImpulseJoint>;
  totalMass: number;
  hp: number;
  maxHp: number;
  stamina: number;
  staggerTimer: number;
  staggerStiffnessFloor: number;
  knockdownTimer: number;
  isKnockedDown: boolean;
  facingYaw: number;
  walkPhase: number;
  lastAction: Action;
}

export function createDefaultAction(facingYaw: number): Action {
  return {
    moveVelocityXZ: { x: 0, y: 0, z: 0 },
    facingYaw,
    pelvisHeightOffset: 0,
    torsoLeanPitch: 0.06,
    torsoTwistYaw: 0,
    jointTargets: {
      shoulderR: { eulerXYZ: { x: -0.55, y: 0.15, z: -0.2 } },
      elbowR: { eulerXYZ: { x: -1.15, y: 0, z: 0 } },
      wristR: { eulerXYZ: { x: 0.1, y: 0, z: 0 } },
      shoulderL: { eulerXYZ: { x: -0.45, y: -0.2, z: 0.25 } },
      elbowL: { eulerXYZ: { x: -1.25, y: 0, z: 0 } },
      wristL: { eulerXYZ: { x: 0, y: 0, z: 0 } },
    },
    intentLabel: 'Ready Guard',
    isAttacking: false,
    attackPhase: 'idle',
    guardPose: 'pflug',
  };
}

/**
 * Fast, zero-leak in-place reset of all 15 rigid bodies, velocities, and biomechanical state.
 */
export function resetHumanoidInPlace(
  rig: HumanoidRig,
  spawnGroundPos: Vec3,
  facingYaw: number,
): void {
  const pelvisOrigin: Vec3 = {
    x: spawnGroundPos.x,
    y: spawnGroundPos.y + STANDING_PELVIS_HEIGHT,
    z: spawnGroundPos.z,
  };
  const rootQuat = quatFromEulerYXZ(facingYaw, 0, 0);
  const zero = { x: 0, y: 0, z: 0 };

  for (const spec of HUMANOID_PARTS) {
    const body = rig.parts[spec.name];
    const worldOffset = rotateVec3ByQuat(spec.offsetFromPelvis, rootQuat);
    const pos = addVec3(pelvisOrigin, worldOffset);

    body.setTranslation(pos, true);
    body.setRotation(rootQuat, true);
    body.setLinvel(zero, true);
    body.setAngvel(zero, true);
    body.resetForces(true);
    body.resetTorques(true);
  }

  rig.hp = rig.maxHp;
  rig.stamina = 100;
  rig.staggerTimer = 0;
  rig.staggerStiffnessFloor = 1;
  rig.knockdownTimer = 0;
  rig.isKnockedDown = false;
  rig.facingYaw = facingYaw;
  rig.walkPhase = rig.fighterId === 'red' ? 0 : Math.PI;
  rig.lastAction = createDefaultAction(facingYaw);
}

export function spawnHumanoid(
  rapier: typeof RAPIER,
  world: RAPIER.World,
  fighterId: FighterId,
  spawnGroundPos: Vec3,
  facingYaw: number,
  config: BodyConfig,
  colliderRegistry: Map<number, ColliderMeta>,
): HumanoidRig {
  const pelvisOrigin: Vec3 = {
    x: spawnGroundPos.x,
    y: spawnGroundPos.y + STANDING_PELVIS_HEIGHT,
    z: spawnGroundPos.z,
  };
  const rootQuat = quatFromEulerYXZ(facingYaw, 0, 0);
  const bodyGroups = getFighterBodyCollisionGroups(fighterId);

  const parts = {} as Record<BodyPartName, RAPIER.RigidBody>;
  const colliders = {} as Record<BodyPartName, RAPIER.Collider>;
  let totalMass = 0;

  for (const spec of HUMANOID_PARTS) {
    const worldOffset = rotateVec3ByQuat(spec.offsetFromPelvis, rootQuat);
    const pos = addVec3(pelvisOrigin, worldOffset);

    const bodyDesc = rapier.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z)
      .setRotation(rootQuat)
      .setLinearDamping(0.35)
      .setAngularDamping(1.1)
      .setCanSleep(false);

    if (spec.name === 'handR' || spec.name === 'handL' || spec.name === 'head') {
      bodyDesc.setCcdEnabled(true);
    }

    const body = world.createRigidBody(bodyDesc);
    parts[spec.name] = body;
    totalMass += spec.mass;

    let colDesc: RAPIER.ColliderDesc;
    if (spec.shape === 'box' && spec.halfExtents) {
      colDesc = rapier.ColliderDesc.cuboid(
        spec.halfExtents.x,
        spec.halfExtents.y,
        spec.halfExtents.z,
      );
    } else if (spec.shape === 'sphere' && spec.radius) {
      colDesc = rapier.ColliderDesc.ball(spec.radius);
    } else {
      colDesc = rapier.ColliderDesc.capsule(
        spec.halfHeight ?? 0.12,
        spec.radius ?? 0.05,
      );
    }

    const isFoot = spec.name === 'footL' || spec.name === 'footR';
    colDesc
      .setMass(spec.mass)
      .setFriction(isFoot ? 1.35 : 0.45)
      .setRestitution(0.08)
      .setCollisionGroups(bodyGroups)
      .setActiveEvents(
        rapier.ActiveEvents.COLLISION_EVENTS |
          rapier.ActiveEvents.CONTACT_FORCE_EVENTS,
      )
      .setContactForceEventThreshold(0.5);

    const collider = world.createCollider(colDesc, body);
    colliders[spec.name] = collider;
    colliderRegistry.set(collider.handle, {
      kind: 'limb',
      fighterId,
      bodyPart: spec.name,
    });
  }

  const joints = {} as Record<JointName, RAPIER.ImpulseJoint>;
  for (const jSpec of HUMANOID_JOINTS) {
    const parentBody = parts[jSpec.parent];
    const childBody = parts[jSpec.child];
    let jData: RAPIER.JointData;
    if (jSpec.kind === 'revolute' && jSpec.axis) {
      jData = rapier.JointData.revolute(
        jSpec.anchorParent,
        jSpec.anchorChild,
        jSpec.axis,
      );
    } else {
      jData = rapier.JointData.spherical(jSpec.anchorParent, jSpec.anchorChild);
    }

    const joint = world.createImpulseJoint(jData, parentBody, childBody, true);
    joint.setContactsEnabled(false);
    if (jSpec.kind === 'revolute' && jSpec.limits) {
      (joint as RAPIER.RevoluteImpulseJoint).setLimits(
        jSpec.limits[0],
        jSpec.limits[1],
      );
    }
    joints[jSpec.name] = joint;
  }

  return {
    fighterId,
    config,
    parts,
    colliders,
    joints,
    totalMass,
    hp: 100,
    maxHp: 100,
    stamina: 100,
    staggerTimer: 0,
    staggerStiffnessFloor: 1,
    knockdownTimer: 0,
    isKnockedDown: false,
    facingYaw,
    walkPhase: fighterId === 'red' ? 0 : Math.PI,
    lastAction: createDefaultAction(facingYaw),
  };
}

export function getEffectiveStiffnessScale(rig: HumanoidRig): number {
  if (rig.hp <= 0) {
    // Fatal trauma -> natural ragdoll collapse
    return 0.025;
  }
  const base = rig.config.jointStiffnessScale;
  if (rig.staggerTimer > 0) {
    return base * rig.staggerStiffnessFloor;
  }
  return base;
}

export function computeHumanoidGroundStatus(
  rig: HumanoidRig,
  sampleGroundY: (x: number, z: number) => number,
): { groundedFeet: number; groundY: number; torsoUpY: number } {
  const footLPos = rig.parts.footL.translation();
  const footRPos = rig.parts.footR.translation();
  const pelvisPos = rig.parts.pelvis.translation();
  const groundL = sampleGroundY(footLPos.x, footLPos.z);
  const groundR = sampleGroundY(footRPos.x, footRPos.z);
  const groundPelvis = sampleGroundY(pelvisPos.x, pelvisPos.z);

  let groundedFeet = 0;
  if (footLPos.y - groundL < 0.22 && footLPos.y - groundL > -0.15) groundedFeet++;
  if (footRPos.y - groundR < 0.22 && footRPos.y - groundR > -0.15) groundedFeet++;

  const torsoRot = rig.parts.torso.rotation();
  const torsoUp = rotateVec3ByQuat({ x: 0, y: 1, z: 0 }, torsoRot);

  return {
    groundedFeet,
    groundY: groundPelvis,
    torsoUpY: torsoUp.y,
  };
}

/**
 * Step internal joint PD torque servos and active bipedal balance control at 240 Hz.
 */
export function applyHumanoidPDControl(
  rig: HumanoidRig,
  action: Action,
  dt: number,
  sampleGroundY: (x: number, z: number) => number,
): void {
  rig.lastAction = action;

  if (rig.staggerTimer > 0) {
    rig.staggerTimer = Math.max(0, rig.staggerTimer - dt);
    if (rig.staggerTimer <= 0) {
      rig.staggerStiffnessFloor = 1;
    }
  }

  const stiffnessScale = getEffectiveStiffnessScale(rig);
  const dampingScale =
    rig.hp <= 0 ? 0.15 : rig.config.jointDampingScale * Math.sqrt(Math.max(0.2, stiffnessScale));

  const pelvis = rig.parts.pelvis;
  const torso = rig.parts.torso;
  const pPos = pelvis.translation();
  const pVel = pelvis.linvel();
  const pRot: Quat = pelvis.rotation();
  const pAngVel = pelvis.angvel();

  const { groundedFeet, groundY, torsoUpY } = computeHumanoidGroundStatus(
    rig,
    sampleGroundY,
  );

  // Check knockdown state
  const heightAboveGround = pPos.y - groundY;
  if (rig.hp <= 0 || (heightAboveGround < 0.5 && torsoUpY < 0.45)) {
    rig.knockdownTimer += dt;
    if (rig.knockdownTimer > 0.45) {
      rig.isKnockedDown = true;
    }
  } else {
    rig.knockdownTimer = Math.max(0, rig.knockdownTimer - dt * 1.5);
    if (heightAboveGround > 0.72 && torsoUpY > 0.65) {
      rig.isKnockedDown = false;
    }
  }

  // Smoothly track desired facing yaw
  const yawDiff = angleWrap(action.facingYaw - rig.facingYaw);
  rig.facingYaw = angleWrap(rig.facingYaw + clamp(yawDiff, -6.5 * dt, 6.5 * dt));

  // Advance gait phase proportional to horizontal speed for natural leg stepping
  const horizSpeed = Math.hypot(pVel.x, pVel.z);
  const desiredSpeed = Math.hypot(action.moveVelocityXZ.x, action.moveVelocityXZ.z);
  const stepSpeed = Math.max(horizSpeed, desiredSpeed * 0.7);
  if (stepSpeed > 0.12 && groundedFeet > 0 && rig.hp > 0) {
    rig.walkPhase += stepSpeed * 5.2 * dt;
  } else {
    // Gently settle back to athletic fencing stance
    rig.walkPhase += (0 - Math.sin(rig.walkPhase)) * 2.5 * dt;
  }

  // 1. Active Bipedal Balance & Locomotion (disabled if dead or fully airborne/knocked down)
  const alive = rig.hp > 0;
  const canStand = alive && !rig.isKnockedDown && heightAboveGround < 1.38 && heightAboveGround > 0.32;
  const supportFactor = canStand
    ? (groundedFeet > 0 ? 1.0 : 0.45) * clamp(stiffnessScale, 0.08, 1.8)
    : 0;

  if (supportFactor > 0.01) {
    // Desired upright pelvis orientation facing opponent
    const targetPelvisQuat = quatFromEulerYXZ(rig.facingYaw, 0.03, 0);
    const pelvisErr = quatDeltaRotationVector(pRot, targetPelvisQuat);
    const pelvisTorque = clampMagVec3(
      {
        x: (pelvisErr.x * 460 - pAngVel.x * 42) * supportFactor,
        y: (pelvisErr.y * 380 - pAngVel.y * 34) * supportFactor,
        z: (pelvisErr.z * 460 - pAngVel.z * 42) * supportFactor,
      },
      360 * Math.max(0.5, stiffnessScale),
    );
    pelvis.applyTorqueImpulse(
      { x: pelvisTorque.x * dt, y: pelvisTorque.y * dt, z: pelvisTorque.z * dt },
      true,
    );

    // Upper torso stabilization in world frame (keeps chest square and prevents flop)
    const tRot: Quat = torso.rotation();
    const tAngVel = torso.angvel();
    const targetTorsoQuat = quatFromEulerYXZ(
      rig.facingYaw + action.torsoTwistYaw,
      action.torsoLeanPitch,
      0,
    );
    const torsoErr = quatDeltaRotationVector(tRot, targetTorsoQuat);
    const torsoTorque = clampMagVec3(
      {
        x: (torsoErr.x * 360 - tAngVel.x * 34) * supportFactor,
        y: (torsoErr.y * 340 - tAngVel.y * 30) * supportFactor,
        z: (torsoErr.z * 360 - tAngVel.z * 34) * supportFactor,
      },
      320 * Math.max(0.5, stiffnessScale),
    );
    torso.applyTorqueImpulse(
      { x: torsoTorque.x * dt, y: torsoTorque.y * dt, z: torsoTorque.z * dt },
      true,
    );

    // Virtual leg extension vertical support + footwork locomotion force
    const targetPelvisY = groundY + STANDING_PELVIS_HEIGHT + action.pelvisHeightOffset;
    const heightErr = targetPelvisY - pPos.y;
    const gravityComp = rig.totalMass * 9.81 * 0.72;
    const vertForce = clamp(
      (gravityComp + heightErr * 2100 - pVel.y * 230) * supportFactor,
      -450,
      rig.totalMass * 22.0,
    );

    const vxErr = action.moveVelocityXZ.x - pVel.x;
    const vzErr = action.moveVelocityXZ.z - pVel.z;
    const moveGain = 360 * supportFactor;
    const horizForce = clampMagVec3(
      { x: vxErr * moveGain, y: 0, z: vzErr * moveGain },
      620 * Math.max(0.4, supportFactor),
    );

    // Distribute support smoothly between pelvis (70%) and torso (30%) for crisp balance
    pelvis.applyImpulse(
      {
        x: horizForce.x * 0.75 * dt,
        y: vertForce * 0.72 * dt,
        z: horizForce.z * 0.75 * dt,
      },
      true,
    );
    torso.applyImpulse(
      {
        x: horizForce.x * 0.25 * dt,
        y: vertForce * 0.28 * dt,
        z: horizForce.z * 0.25 * dt,
      },
      true,
    );
  }

  // 2. Joint-Space Quaternion PD Torques across all 14 joints
  const strideAmp = clamp(stepSpeed * 0.36, 0, 0.52);
  const strideSin = Math.sin(rig.walkPhase);

  // Build procedural athletic leg targets (fencing lunge / walk cycle)
  const legDefaults: Partial<Record<JointName, Vec3>> = {
    spine: { x: action.torsoLeanPitch * 0.5, y: action.torsoTwistYaw * 0.5, z: 0 },
    neck: { x: -action.torsoLeanPitch * 0.35, y: -action.torsoTwistYaw * 0.4, z: 0 },
    hipL: { x: -0.18 + strideSin * strideAmp, y: 0.08, z: 0.08 },
    kneeL: { x: 0.28 + Math.max(0, -strideSin) * strideAmp * 1.15, y: 0, z: 0 },
    ankleL: { x: -0.1, y: 0, z: -0.05 },
    hipR: { x: -0.18 - strideSin * strideAmp, y: -0.08, z: -0.08 },
    kneeR: { x: 0.28 + Math.max(0, strideSin) * strideAmp * 1.15, y: 0, z: 0 },
    ankleR: { x: -0.1, y: 0, z: 0.05 },
  };

  for (const jSpec of HUMANOID_JOINTS) {
    const parentBody = rig.parts[jSpec.parent];
    const childBody = rig.parts[jSpec.child];

    const customTarget = action.jointTargets[jSpec.name];
    const euler = customTarget?.eulerXYZ ?? legDefaults[jSpec.name] ?? { x: 0, y: 0, z: 0 };
    const localKp = (customTarget?.stiffness ?? jSpec.kp) * stiffnessScale;
    const localKd = (customTarget?.damping ?? jSpec.kd) * dampingScale;

    const qParent: Quat = parentBody.rotation();
    const qChild: Quat = childBody.rotation();
    const qRelTarget = quatFromEulerXYZ(euler.x, euler.y, euler.z);
    const qWorldTarget = quatMultiply(qParent, qRelTarget);

    // Error vector in world space
    const rotErr = quatDeltaRotationVector(qChild, qWorldTarget);
    const relAngVel = subVec3(childBody.angvel(), parentBody.angvel());

    let torque: Vec3 = {
      x: rotErr.x * localKp - relAngVel.x * localKd,
      y: rotErr.y * localKp - relAngVel.y * localKd,
      z: rotErr.z * localKp - relAngVel.z * localKd,
    };

    // For revolute joints (elbows/knees), project torque onto joint hinge axis in world space
    if (jSpec.kind === 'revolute' && jSpec.axis) {
      const worldAxis = rotateVec3ByQuat(jSpec.axis, qParent);
      const proj =
        torque.x * worldAxis.x +
        torque.y * worldAxis.y +
        torque.z * worldAxis.z;
      torque = {
        x: worldAxis.x * proj,
        y: worldAxis.y * proj,
        z: worldAxis.z * proj,
      };
    }

    const maxT = jSpec.maxTorque * Math.max(0.1, stiffnessScale);
    const clampedTorque = clampMagVec3(torque, maxT);

    // Apply Newton's 3rd Law equal & opposite torque impulses
    const imp: Vec3 = {
      x: clampedTorque.x * dt,
      y: clampedTorque.y * dt,
      z: clampedTorque.z * dt,
    };
    childBody.applyTorqueImpulse(imp, true);
    parentBody.applyTorqueImpulse({ x: -imp.x, y: -imp.y, z: -imp.z }, true);
  }

  // 3. Numerical Safety Clamp across all 15 rigid bodies (prevents explosions / NaNs)
  for (const spec of HUMANOID_PARTS) {
    const b = rig.parts[spec.name];
    const lv = b.linvel();
    const av = b.angvel();
    const clampedLv = clampMagVec3(lv, 24);
    const clampedAv = clampMagVec3(av, 32);
    if (
      clampedLv.x !== lv.x ||
      clampedLv.y !== lv.y ||
      clampedLv.z !== lv.z
    ) {
      b.setLinvel(clampedLv, true);
    }
    if (
      clampedAv.x !== av.x ||
      clampedAv.y !== av.y ||
      clampedAv.z !== av.z
    ) {
      b.setAngvel(clampedAv, true);
    }
  }
}

/**
 * Extract approximate local relative joint rotation vectors for RL proprioception.
 */
export function readJointAngles(rig: HumanoidRig): Partial<Record<JointName, Vec3>> {
  const out: Partial<Record<JointName, Vec3>> = {};
  for (const jSpec of HUMANOID_JOINTS) {
    const qP = rig.parts[jSpec.parent].rotation();
    const qC = rig.parts[jSpec.child].rotation();
    const qRel = quatMultiply(quatConjugate(qP), qC);
    const angleVec = quatDeltaRotationVector({ x: 0, y: 0, z: 0, w: 1 }, qRel);
    out[jSpec.name] = angleVec;
  }
  return out;
}

export function getGuardLabel(guard: GuardPoseId): string {
  switch (guard) {
    case 'vom_tag':
      return 'Vom Tag (High)';
    case 'pflug':
      return 'Pflug (Mid)';
    case 'alber':
      return 'Alber (Low)';
    case 'ochs':
      return 'Ochs (Hanging)';
    case 'boxing_high':
      return 'High Shell';
    case 'parry_high':
      return 'Parry Bind';
  }
}
