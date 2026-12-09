// Articulated 15-part biomechanical humanoid rig with:
// - Stiff 3-axis wrist PD control (tight pitch/roll + stiff zero-target ulnar/radial yaw)
// - Inertia-scaled arm gains & analytical gravity compensation for crisp guard holds
// - Contact-normal inward-torque arrest to eliminate blade-through-body clipping
// - Ground-contact-gated locomotion & two-phase foot-planted stepping with 2-bone analytical leg IK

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
  crossVec3,
  dotVec3,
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
    kp: 240,
    kd: 14,
    maxTorque: 240,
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
  // Right Arm (dominant weapon arm: inertia-scaled & gravity-compensated for zero flail)
  {
    name: 'shoulderR',
    parent: 'torso',
    child: 'upperArmR',
    anchorParent: { x: -0.21, y: 0.175, z: 0 },
    anchorChild: { x: 0, y: 0.135, z: 0 },
    kind: 'spherical',
    kp: 185,
    kd: 16,
    maxTorque: 185,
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
    kp: 145,
    kd: 13,
    maxTorque: 145,
  },
  {
    name: 'wristR',
    parent: 'lowerArmR',
    child: 'handR',
    anchorParent: { x: 0, y: -0.125, z: 0 },
    anchorChild: { x: 0, y: 0.045, z: 0 },
    kind: 'spherical',
    kp: 125,
    kd: 12,
    maxTorque: 125,
  },
  // Left Leg
  {
    name: 'hipL',
    parent: 'pelvis',
    child: 'thighL',
    anchorParent: { x: 0.105, y: -0.09, z: 0 },
    anchorChild: { x: 0, y: 0.19, z: 0 },
    kind: 'spherical',
    kp: 220,
    kd: 13,
    maxTorque: 220,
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
    kp: 185,
    kd: 11,
    maxTorque: 185,
  },
  {
    name: 'ankleL',
    parent: 'shinL',
    child: 'footL',
    anchorParent: { x: 0, y: -0.2, z: 0 },
    anchorChild: { x: 0, y: 0.036, z: -0.035 },
    kind: 'spherical',
    kp: 85,
    kd: 3.4,
    maxTorque: 88,
  },
  // Right Leg
  {
    name: 'hipR',
    parent: 'pelvis',
    child: 'thighR',
    anchorParent: { x: -0.105, y: -0.09, z: 0 },
    anchorChild: { x: 0, y: 0.19, z: 0 },
    kind: 'spherical',
    kp: 220,
    kd: 13,
    maxTorque: 220,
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
    kp: 185,
    kd: 11,
    maxTorque: 185,
  },
  {
    name: 'ankleR',
    parent: 'shinR',
    child: 'footR',
    anchorParent: { x: 0, y: -0.2, z: 0 },
    anchorChild: { x: 0, y: 0.036, z: -0.035 },
    kind: 'spherical',
    kp: 85,
    kd: 3.4,
    maxTorque: 88,
  },
];

export const STANDING_PELVIS_HEIGHT = 0.94;

// Tight anatomical dominant-wrist limits (eliminates flail/whip)
export const WRIST_PITCH_LIMIT: readonly [number, number] = [-0.85, 0.85];
export const WRIST_YAW_LIMIT: readonly [number, number] = [-0.35, 0.35];
export const WRIST_ROLL_LIMIT: readonly [number, number] = [-1.3, 1.3];

export interface FootworkState {
  stanceFoot: 'left' | 'right';
  stanceWorldPos: Vec3;
  swingStartPos: Vec3;
  swingTargetPos: Vec3;
  swingProgress: number; // [0..1]
  isStepping: boolean;
  leftFootGrounded: boolean;
  rightFootGrounded: boolean;
}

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
  /** Short inward-torque dampener after hitting opponent armor/torso to stop blade clipping */
  weaponArrestTimer: number;
  /** Outward unit normal pointing FROM opponent INTO attacker's weapon */
  weaponArrestNormal: Vec3;
  /** Grounded two-phase stance vs. swing footwork controller state */
  footwork: FootworkState;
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

// Asymmetric fencing stance offsets in pelvis-heading local space (+Z forward, +X left)
const STANCE_LEAD_LEFT_LOCAL: Vec3 = { x: 0.135, y: 0, z: 0.19 };
const STANCE_REAR_RIGHT_LOCAL: Vec3 = { x: -0.145, y: 0, z: -0.19 };

function computeInitialFootworkState(
  spawnGroundPos: Vec3,
  facingYaw: number,
): FootworkState {
  const yawQuat = quatFromEulerYXZ(facingYaw, 0, 0);
  const leftWorld = addVec3(
    { x: spawnGroundPos.x, y: spawnGroundPos.y + 0.036, z: spawnGroundPos.z },
    rotateVec3ByQuat(STANCE_LEAD_LEFT_LOCAL, yawQuat),
  );
  const rightWorld = addVec3(
    { x: spawnGroundPos.x, y: spawnGroundPos.y + 0.036, z: spawnGroundPos.z },
    rotateVec3ByQuat(STANCE_REAR_RIGHT_LOCAL, yawQuat),
  );
  return {
    stanceFoot: 'left',
    stanceWorldPos: leftWorld,
    swingStartPos: rightWorld,
    swingTargetPos: rightWorld,
    swingProgress: 0,
    isStepping: false,
    leftFootGrounded: true,
    rightFootGrounded: true,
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

  rig.colliders.footL.setFriction(1.55);
  rig.colliders.footR.setFriction(1.55);

  rig.hp = rig.maxHp;
  rig.stamina = 100;
  rig.staggerTimer = 0;
  rig.staggerStiffnessFloor = 1;
  rig.knockdownTimer = 0;
  rig.isKnockedDown = false;
  rig.facingYaw = facingYaw;
  rig.walkPhase = rig.fighterId === 'red' ? 0 : Math.PI;
  rig.weaponArrestTimer = 0;
  rig.weaponArrestNormal = { x: 0, y: 0, z: 0 };
  rig.footwork = computeInitialFootworkState(spawnGroundPos, facingYaw);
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

  const parts = {} as Record<BodyPartName, RAPIER.RigidBody>;
  const colliders = {} as Record<BodyPartName, RAPIER.Collider>;
  let totalMass = 0;

  for (const spec of HUMANOID_PARTS) {
    const worldOffset = rotateVec3ByQuat(spec.offsetFromPelvis, rootQuat);
    const pos = addVec3(pelvisOrigin, worldOffset);

    const bodyDesc = rapier.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z)
      .setRotation(rootQuat)
      .setLinearDamping(0.32)
      .setAngularDamping(1.1)
      .setCanSleep(false);

    if (
      spec.name === 'handR' ||
      spec.name === 'handL' ||
      spec.name === 'head' ||
      spec.name === 'torso'
    ) {
      bodyDesc.setCcdEnabled(true);
    }

    const body = world.createRigidBody(bodyDesc);
    if (
      spec.name === 'upperArmR' ||
      spec.name === 'lowerArmR' ||
      spec.name === 'handR' ||
      spec.name === 'upperArmL' ||
      spec.name === 'lowerArmL' ||
      spec.name === 'handL' ||
      spec.name === 'footL' ||
      spec.name === 'footR'
    ) {
      // Realistic musculoskeletal rotational inertia floor prevents thin-capsule/box axial spin
      // instabilities under crisp 240Hz/360Hz shoulder/elbow/wrist/ankle PD servos
      const iFloor =
        spec.name === 'upperArmR' || spec.name === 'upperArmL'
          ? 0.058
          : spec.name === 'lowerArmR' || spec.name === 'lowerArmL'
            ? 0.044
            : spec.name === 'footL' || spec.name === 'footR'
              ? 0.028
              : 0.034;
      body.setAdditionalMassProperties(
        0.04,
        { x: 0, y: 0, z: 0 },
        { x: iFloor, y: iFloor, z: iFloor },
        { x: 0, y: 0, z: 0, w: 1 },
        true,
      );
    }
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
    const partGroups = getFighterBodyCollisionGroups(fighterId, spec.name);
    colDesc
      .setMass(spec.mass)
      .setFriction(isFoot ? 1.55 : 0.45)
      .setRestitution(0.08)
      .setCollisionGroups(partGroups)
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
    weaponArrestTimer: 0,
    weaponArrestNormal: { x: 0, y: 0, z: 0 },
    footwork: computeInitialFootworkState(spawnGroundPos, facingYaw),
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
): {
  groundedFeet: number;
  leftFootGrounded: boolean;
  rightFootGrounded: boolean;
  groundY: number;
  torsoUpY: number;
} {
  const footLPos = rig.parts.footL.translation();
  const footRPos = rig.parts.footR.translation();
  const pelvisPos = rig.parts.pelvis.translation();
  const groundL = sampleGroundY(footLPos.x, footLPos.z);
  const groundR = sampleGroundY(footRPos.x, footRPos.z);
  const groundPelvis = sampleGroundY(pelvisPos.x, pelvisPos.z);

  // Foot half-height is 0.036m, length 0.22m (heel/toe pitch lifts center up to ~0.095m while sole touches floor)
  const leftFootGrounded = footLPos.y - groundL < 0.125 && footLPos.y - groundL > -0.1;
  const rightFootGrounded = footRPos.y - groundR < 0.125 && footRPos.y - groundR > -0.1;
  const groundedFeet = (leftFootGrounded ? 1 : 0) + (rightFootGrounded ? 1 : 0);

  const torsoRot = rig.parts.torso.rotation();
  const torsoUp = rotateVec3ByQuat({ x: 0, y: 1, z: 0 }, torsoRot);

  return {
    groundedFeet,
    leftFootGrounded,
    rightFootGrounded,
    groundY: groundPelvis,
    torsoUpY: torsoUp.y,
  };
}

/**
 * Analytical 2-bone leg IK in pelvis-local coordinates (thighLen = 0.39m, shinLen = 0.40m).
 * Right-hand rule (+X left, +Y up, +Z forward):
 * - negative hipX swings thigh forward (+Z)
 * - positive kneeX bends shin backward (-Z)
 * - positive hipZ abducts leg to left (+X)
 */
function solveAnalyticalLegIK(
  hipWorldPos: Vec3,
  targetFootWorld: Vec3,
  pelvisInvQuat: Quat,
  footYawLocal: number,
): { hip: Vec3; knee: Vec3; ankle: Vec3 } {
  const diffWorld = subVec3(targetFootWorld, hipWorldPos);
  const local = rotateVec3ByQuat(diffWorld, pelvisInvQuat);

  const L1 = 0.39; // hip -> knee
  const L2 = 0.4; // knee -> ankle
  const rawDist = Math.hypot(local.x, local.y, local.z);
  const d = clamp(rawDist, 0.24, L1 + L2 - 0.015);

  const cosKneeInner = clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1);
  const kneeBend = clamp(Math.PI - Math.acos(cosKneeInner), 0.1, 2.05);

  const cosAlpha = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
  const alpha = Math.acos(cosAlpha);

  const downDist = Math.max(0.18, -local.y);
  const phi = Math.atan2(local.z, downDist); // + when foot is forward (+Z)
  const hipPitch = clamp(-(phi + alpha), -1.25, 0.85);
  const hipRoll = clamp(Math.atan2(local.x, downDist), -0.42, 0.42);
  const anklePitch = clamp(-(hipPitch + kneeBend), -0.65, 0.65);
  const ankleRoll = clamp(-hipRoll * 0.72, -0.35, 0.35);

  // Keep hip yaw subtle so the knee hinges cleanly in the sagittal plane,
  // and place fencing foot turnout on ankle yaw so the sole lands flat on the floor!
  const hipYaw = clamp(footYawLocal * 0.22, -0.18, 0.18);
  const ankleYaw = clamp(footYawLocal - hipYaw, -0.55, 0.55);

  return {
    hip: { x: hipPitch, y: hipYaw, z: hipRoll },
    knee: { x: kneeBend, y: 0, z: 0 },
    ankle: { x: anklePitch, y: ankleYaw, z: ankleRoll },
  };
}

export interface HumanoidPDOptions {
  /** Softens conflicting left-arm PD torques while compliant 2H spring-damper grip is active */
  offhandGripActive?: boolean;
  /** Held primary weapon mass (kg) for inertia-scaled gains & analytical gravity compensation */
  heldWeaponMass?: number;
  /** Held primary weapon rotational inertia (kg·m^2) about handR wrist */
  heldWeaponInertia?: number;
  /** Held primary weapon center-of-mass in handR local space */
  heldWeaponComInHand?: Vec3;
  /** Current arena floor friction coefficient (scales grounded foot traction) */
  floorFriction?: number;
}

/**
 * Step internal joint PD torque servos, inertia-scaled/gravity-compensated weapon arm control,
 * contact-normal torque arrest, and grounded foot-planted bipedal locomotion.
 */
export function applyHumanoidPDControl(
  rig: HumanoidRig,
  action: Action,
  dt: number,
  sampleGroundY: (x: number, z: number) => number,
  options?: HumanoidPDOptions,
): void {
  rig.lastAction = action;

  if (rig.staggerTimer > 0) {
    rig.staggerTimer = Math.max(0, rig.staggerTimer - dt);
    if (rig.staggerTimer <= 0) {
      rig.staggerStiffnessFloor = 1;
    }
  }
  if (rig.weaponArrestTimer > 0) {
    rig.weaponArrestTimer = Math.max(0, rig.weaponArrestTimer - dt);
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

  const groundStatus = computeHumanoidGroundStatus(rig, sampleGroundY);
  const { groundedFeet, leftFootGrounded, rightFootGrounded, groundY, torsoUpY } = groundStatus;
  rig.footwork.leftFootGrounded = leftFootGrounded;
  rig.footwork.rightFootGrounded = rightFootGrounded;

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

  // Smoothly track desired facing yaw (gated when airborne so suspended fighters don't spin freely)
  const yawDiff = angleWrap(action.facingYaw - rig.facingYaw);
  const yawRateLimit = groundedFeet > 0 ? 6.5 : 1.5;
  rig.facingYaw = angleWrap(rig.facingYaw + clamp(yawDiff, -yawRateLimit * dt, yawRateLimit * dt));

  const horizSpeed = Math.hypot(pVel.x, pVel.z);
  const desiredSpeed = Math.hypot(action.moveVelocityXZ.x, action.moveVelocityXZ.z);
  const stepSpeed = Math.max(horizSpeed, desiredSpeed * 0.75);
  if (stepSpeed > 0.12 && groundedFeet > 0 && rig.hp > 0) {
    rig.walkPhase += stepSpeed * 5.2 * dt;
  } else {
    rig.walkPhase += (0 - Math.sin(rig.walkPhase)) * 2.5 * dt;
  }

  // 1. Two-Phase Foot-Planted Stepping State Machine & Analytical 2-Bone Leg IK
  const alive = rig.hp > 0;
  const hasGroundContact = groundedFeet > 0;
  const floorFriction = clamp(options?.floorFriction ?? 0.95, 0.08, 1.8);
  const fw = rig.footwork;

  const yawQuat = quatFromEulerYXZ(rig.facingYaw, 0, 0);
  const idealLOffset = rotateVec3ByQuat(STANCE_LEAD_LEFT_LOCAL, yawQuat);
  const idealROffset = rotateVec3ByQuat(STANCE_REAR_RIGHT_LOCAL, yawQuat);
  const idealLWorld: Vec3 = {
    x: pPos.x + idealLOffset.x,
    y: sampleGroundY(pPos.x + idealLOffset.x, pPos.z + idealLOffset.z) + 0.036,
    z: pPos.z + idealLOffset.z,
  };
  const idealRWorld: Vec3 = {
    x: pPos.x + idealROffset.x,
    y: sampleGroundY(pPos.x + idealROffset.x, pPos.z + idealROffset.z) + 0.036,
    z: pPos.z + idealROffset.z,
  };

  const footLBody = rig.parts.footL;
  const footRBody = rig.parts.footR;
  const footLPos = footLBody.translation();
  const footRPos = footRBody.translation();

  if (alive && !rig.isKnockedDown && hasGroundContact) {
    const stanceBody = fw.stanceFoot === 'left' ? footLBody : footRBody;
    const swingBody = fw.stanceFoot === 'left' ? footRBody : footLBody;
    const stancePos = stanceBody.translation();
    const swingPos = swingBody.translation();
    const idealStance = fw.stanceFoot === 'left' ? idealLWorld : idealRWorld;
    const idealSwing = fw.stanceFoot === 'left' ? idealRWorld : idealLWorld;

    const stanceDrift = Math.hypot(
      fw.stanceWorldPos.x - idealStance.x,
      fw.stanceWorldPos.z - idealStance.z,
    );
    const swingDrift = Math.hypot(
      swingPos.x - idealSwing.x,
      swingPos.z - idealSwing.z,
    );

    // If stance foot anchor fell far behind actual body (e.g., after a heavy shove), re-anchor cleanly
    if (
      Math.hypot(fw.stanceWorldPos.x - stancePos.x, fw.stanceWorldPos.z - stancePos.z) > 0.42
    ) {
      fw.stanceWorldPos = {
        x: stancePos.x,
        y: sampleGroundY(stancePos.x, stancePos.z) + 0.036,
        z: stancePos.z,
      };
    }

    if (!fw.isStepping) {
      const shouldStep =
        (desiredSpeed > 0.14 && (stanceDrift > 0.11 || swingDrift > 0.14)) ||
        stanceDrift > 0.44 ||
        swingDrift > 0.46;

      if (shouldStep) {
        // Anchor stance foot firmly at its current planted contact point
        fw.stanceWorldPos = {
          x: stancePos.x,
          y: sampleGroundY(stancePos.x, stancePos.z) + 0.036,
          z: stancePos.z,
        };
        fw.swingStartPos = { x: swingPos.x, y: swingPos.y, z: swingPos.z };

        // Project stride target ahead in desired movement direction
        const leadDist = clamp(desiredSpeed * 0.22, 0, 0.34);
        const dirScale = desiredSpeed > 0.08 ? leadDist / desiredSpeed : 0;
        const tx = idealSwing.x + action.moveVelocityXZ.x * dirScale;
        const tz = idealSwing.z + action.moveVelocityXZ.z * dirScale;
        fw.swingTargetPos = {
          x: tx,
          y: sampleGroundY(tx, tz) + 0.036,
          z: tz,
        };
        fw.swingProgress = 0;
        fw.isStepping = true;
      }
    } else {
      const stepFreq = clamp(2.4 + Math.max(desiredSpeed, horizSpeed) * 1.15, 2.4, 4.1);
      fw.swingProgress += dt * stepFreq;
      const swingGrounded =
        fw.stanceFoot === 'left' ? rightFootGrounded : leftFootGrounded;
      if ((fw.swingProgress >= 0.92 && swingGrounded) || fw.swingProgress >= 1.15) {
        // Plant swing foot cleanly onto the ground -> swap stance/swing roles!
        fw.stanceFoot = fw.stanceFoot === 'left' ? 'right' : 'left';
        const newStanceBody = fw.stanceFoot === 'left' ? footLBody : footRBody;
        const newStancePos = newStanceBody.translation();
        fw.stanceWorldPos = {
          x: newStancePos.x,
          y: sampleGroundY(newStancePos.x, newStancePos.z) + 0.036,
          z: newStancePos.z,
        };
        // Foot-strike horizontal heel-bite absorbs landing momentum proportionally to floor friction
        if (floorFriction > 0.2) {
          const nsv = newStanceBody.linvel();
          const bite = clamp(1 - floorFriction * 0.65, 0.25, 0.95);
          newStanceBody.setLinvel({ x: nsv.x * bite, y: nsv.y, z: nsv.z * bite }, true);
        }
        fw.swingProgress = 0;
        fw.isStepping = false;
      }
    }

    // Dynamic stance vs swing foot friction (high grip on planted stance foot, clean lift on swing foot)
    const stanceCol = fw.stanceFoot === 'left' ? rig.colliders.footL : rig.colliders.footR;
    const swingCol = fw.stanceFoot === 'left' ? rig.colliders.footR : rig.colliders.footL;
    const plantedFriction = clamp(1.55 + floorFriction * 0.5, 0.35, 2.0);
    stanceCol.setFriction(plantedFriction);
    swingCol.setFriction(fw.isStepping ? 0.32 : plantedFriction * 0.92);

    // Passive sole-tread ground-bite damping on the planted stance foot (ZERO forward propulsion —
    // purely opposes horizontal sliding velocity on the planted sole proportional to floor friction,
    // so gritty floors plant firmly while slippery oil still allows authentic sliding!)
    const stanceGrounded =
      fw.stanceFoot === 'left' ? leftFootGrounded : rightFootGrounded;
    if (stanceGrounded && floorFriction > 0.15) {
      const sv = stanceBody.linvel();
      const slipSpeed = Math.hypot(sv.x, sv.z);
      if (slipSpeed > 0.008) {
        const slipDecay = Math.exp(-95.0 * floorFriction * dt);
        stanceBody.setLinvel(
          { x: sv.x * slipDecay, y: sv.y, z: sv.z * slipDecay },
          true,
        );
      }
      // Subtle sole-contact pin damping resists drag from moving pelvis while planted
      const dxAnchor = fw.stanceWorldPos.x - stancePos.x;
      const dzAnchor = fw.stanceWorldPos.z - stancePos.z;
      const anchorErr = Math.hypot(dxAnchor, dzAnchor);
      if (anchorErr > 0.004 && anchorErr < 0.22) {
        const gripK = 140 * clamp(floorFriction, 0.15, 1.4);
        const fxPin = clamp(dxAnchor * gripK, -65, 65);
        const fzPin = clamp(dzAnchor * gripK, -65, 65);
        stanceBody.applyImpulse({ x: fxPin * dt, y: 0, z: fzPin * dt }, true);
      }
    }
  } else {
    fw.isStepping = false;
    fw.swingProgress = 0;
  }

  // 2. Active Bipedal Balance & Ground-Contact-Gated Locomotion
  // CRITICAL: Zero mid-air horizontal propulsion when groundedFeet === 0!
  const canStand =
    alive && !rig.isKnockedDown && heightAboveGround < 1.38 && heightAboveGround > 0.32;
  const balanceFactor = canStand
    ? (hasGroundContact ? 1.0 : 0.25) * clamp(stiffnessScale, 0.08, 1.8)
    : 0;

  if (balanceFactor > 0.01) {
    // Desired upright pelvis orientation facing opponent (stability-bounded damping vs pelvis inertia)
    const targetPelvisQuat = quatFromEulerYXZ(rig.facingYaw, 0.03, 0);
    const pelvisErr = quatDeltaRotationVector(pRot, targetPelvisQuat);
    const pelvisTorque = clampMagVec3(
      {
        x: (pelvisErr.x * 320 - pAngVel.x * 16) * balanceFactor,
        y: (pelvisErr.y * 280 - pAngVel.y * 15) * balanceFactor,
        z: (pelvisErr.z * 320 - pAngVel.z * 16) * balanceFactor,
      },
      320 * Math.max(0.5, stiffnessScale),
    );
    pelvis.applyTorqueImpulse(
      { x: pelvisTorque.x * dt, y: pelvisTorque.y * dt, z: pelvisTorque.z * dt },
      true,
    );

    // Upper torso stabilization in world frame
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
        x: (torsoErr.x * 310 - tAngVel.x * 20) * balanceFactor,
        y: (torsoErr.y * 290 - tAngVel.y * 18) * balanceFactor,
        z: (torsoErr.z * 310 - tAngVel.z * 20) * balanceFactor,
      },
      320 * Math.max(0.5, stiffnessScale),
    );
    torso.applyTorqueImpulse(
      { x: torsoTorque.x * dt, y: torsoTorque.y * dt, z: torsoTorque.z * dt },
      true,
    );

    // Vertical leg support & horizontal propulsion STRICTLY gated on ground foot contact!
    if (hasGroundContact) {
      // Athletic fenced stance pelvis height (~0.895m vs 0.952m straight leg) ensures knees carry
      // crisp ~18° bend without buckling while keeping the stance foot planted on the floor!
      const stanceWeightDrop = fw.isStepping
        ? -0.02 * Math.sin(Math.PI * clamp(fw.swingProgress, 0, 1))
        : 0;
      const targetPelvisY =
        groundY + 0.895 + action.pelvisHeightOffset + stanceWeightDrop;
      const heightErr = targetPelvisY - pPos.y;
      const gravityComp = rig.totalMass * 9.81 * 0.98;
      const vertForce = clamp(
        (gravityComp + heightErr * 2800 - pVel.y * 280) * balanceFactor,
        -450,
        rig.totalMass * 24.0,
      );

      // Synchronized ground push-off propulsion scaled by floor friction & foot contact
      const frictionTraction = clamp(floorFriction, 0.15, 1.35);
      const footContactScale = groundedFeet >= 2 ? 1.0 : 0.88;
      const pushOffEnvelope = fw.isStepping
        ? 0.78 + 0.44 * Math.sin(Math.PI * clamp(fw.swingProgress, 0, 1))
        : 0.85;
      const vxErr = action.moveVelocityXZ.x - pVel.x;
      const vzErr = action.moveVelocityXZ.z - pVel.z;
      const moveGain = 350 * balanceFactor * frictionTraction * footContactScale * pushOffEnvelope;
      const horizForce = clampMagVec3(
        { x: vxErr * moveGain, y: 0, z: vzErr * moveGain },
        580 * frictionTraction * Math.max(0.4, balanceFactor),
      );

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
  }

  // 3. Compute Analytical 2-Bone Leg IK Targets for Left & Right Legs
  const pelvisInvQuat = quatConjugate(pRot);
  const hipLWorld = addVec3(pPos, rotateVec3ByQuat({ x: 0.105, y: -0.09, z: 0 }, pRot));
  const hipRWorld = addVec3(pPos, rotateVec3ByQuat({ x: -0.105, y: -0.09, z: 0 }, pRot));

  let targetFootL = idealLWorld;
  let targetFootR = idealRWorld;

  if (alive && !rig.isKnockedDown && hasGroundContact) {
    const u = clamp(fw.swingProgress, 0, 1);
    const smoothU = u * u * (3 - 2 * u);
    const swingLift = fw.isStepping ? 0.115 * Math.sin(Math.PI * u) : 0;
    const swingWorld: Vec3 = fw.isStepping
      ? {
          x: fw.swingStartPos.x + (fw.swingTargetPos.x - fw.swingStartPos.x) * smoothU,
          y:
            fw.swingStartPos.y +
            (fw.swingTargetPos.y - fw.swingStartPos.y) * smoothU +
            swingLift,
          z: fw.swingStartPos.z + (fw.swingTargetPos.z - fw.swingStartPos.z) * smoothU,
        }
      : fw.stanceFoot === 'left'
        ? idealRWorld
        : idealLWorld;

    if (fw.stanceFoot === 'left') {
      targetFootL = fw.stanceWorldPos;
      targetFootR = swingWorld;
    } else {
      targetFootR = fw.stanceWorldPos;
      targetFootL = swingWorld;
    }
  }

  // Lead left foot points nearly forward (+0.08 rad); rear right foot angles ~38° out (-0.66 rad)
  const ikL = solveAnalyticalLegIK(hipLWorld, targetFootL, pelvisInvQuat, 0.08);
  const ikR = solveAnalyticalLegIK(hipRWorld, targetFootR, pelvisInvQuat, -0.66);

  const legDefaults: Partial<Record<JointName, Vec3>> = {
    spine: { x: action.torsoLeanPitch * 0.5, y: action.torsoTwistYaw * 0.5, z: 0 },
    neck: { x: -action.torsoLeanPitch * 0.35, y: -action.torsoTwistYaw * 0.4, z: 0 },
    hipL: ikL.hip,
    kneeL: ikL.knee,
    ankleL: ikL.ankle,
    hipR: ikR.hip,
    kneeR: ikR.knee,
    ankleR: ikR.ankle,
  };

  // 4. Momentum-Conserving Analytical Gravity Compensation on Weapon Arm:
  // Supports held weapon + dominant arm weight at their exact world CoMs while transferring
  // the equal-and-opposite downward reaction load into torso (conserving total weight on the feet
  // with ZERO steady-state guard droop and ZERO explicit-Euler wrist torque instability!)
  const offhandGripActive = Boolean(options?.offhandGripActive);
  const heldMass = Math.max(0, options?.heldWeaponMass ?? 0);
  const heldInertia = Math.max(0, options?.heldWeaponInertia ?? 0);
  const heldComInHand = options?.heldWeaponComInHand ?? { x: 0, y: 0, z: 0 };

  const handRBody = rig.parts.handR;
  const handRPos = handRBody.translation();
  const handRRot: Quat = handRBody.rotation();
  const lowerArmRBody = rig.parts.lowerArmR;
  const upperArmRBody = rig.parts.upperArmR;
  const weaponComWorld =
    heldMass > 0
      ? addVec3(handRPos, rotateVec3ByQuat(heldComInHand, handRRot))
      : handRPos;

  const canCompensateGravity =
    alive && !rig.isKnockedDown && rig.staggerTimer <= 0 && stiffnessScale > 0.35;

  if (canCompensateGravity) {
    const compScale = clamp(stiffnessScale, 0.5, 1.0);
    let totalReactionY = 0;

    if (heldMass > 0) {
      const jyWeapon = heldMass * 9.81 * dt * compScale;
      handRBody.applyImpulseAtPoint({ x: 0, y: jyWeapon, z: 0 }, weaponComWorld, true);
      totalReactionY += jyWeapon;
    }
    const jyHand = 0.6 * 9.81 * dt * compScale;
    const jyLower = 1.6 * 9.81 * dt * compScale;
    const jyUpper = 2.3 * 9.81 * dt * compScale;
    handRBody.applyImpulse({ x: 0, y: jyHand, z: 0 }, true);
    lowerArmRBody.applyImpulse({ x: 0, y: jyLower, z: 0 }, true);
    upperArmRBody.applyImpulse({ x: 0, y: jyUpper, z: 0 }, true);
    totalReactionY += jyHand + jyLower + jyUpper;

    if (offhandGripActive) {
      const jyHandL = 0.6 * 9.81 * dt * compScale;
      const jyLowerL = 1.6 * 9.81 * dt * compScale;
      const jyUpperL = 2.3 * 9.81 * dt * compScale;
      rig.parts.handL.applyImpulse({ x: 0, y: jyHandL, z: 0 }, true);
      rig.parts.lowerArmL.applyImpulse({ x: 0, y: jyLowerL, z: 0 }, true);
      rig.parts.upperArmL.applyImpulse({ x: 0, y: jyUpperL, z: 0 }, true);
      totalReactionY += jyHandL + jyLowerL + jyUpperL;
    }

    // Equal & opposite downward load transferred through shoulder girdle into torso
    torso.applyImpulse({ x: 0, y: -totalReactionY, z: 0 }, true);
  }

  // 5. Joint-Space Quaternion PD Torques + Reduced-Inertia Stability Bounds + Torque Arrest
  for (const jSpec of HUMANOID_JOINTS) {
    const parentBody = rig.parts[jSpec.parent];
    const childBody = rig.parts[jSpec.child];

    const customTarget = action.jointTargets[jSpec.name];
    let euler = customTarget?.eulerXYZ ?? legDefaults[jSpec.name] ?? { x: 0, y: 0, z: 0 };

    const qParent: Quat = parentBody.rotation();
    const qChild: Quat = childBody.rotation();
    const qParentConj = quatConjugate(qParent);

    // Dominant wrist supports tight anatomical pitch [-0.85, 0.85], roll [-1.3, 1.3],
    // and stiff zero-target ulnar/radial yaw [-0.35, 0.35] so blades NEVER flop sideways!
    if (jSpec.name === 'wristR') {
      const rawPitch = action.wristPitch ?? euler.x;
      const rawRoll = action.wristRoll ?? euler.z;
      euler = {
        x: clamp(rawPitch, WRIST_PITCH_LIMIT[0], WRIST_PITCH_LIMIT[1]),
        y: clamp(euler.y, WRIST_YAW_LIMIT[0], WRIST_YAW_LIMIT[1]),
        z: clamp(rawRoll, WRIST_ROLL_LIMIT[0], WRIST_ROLL_LIMIT[1]),
      };
    }

    // Soften conflicting left-arm PD torques while two-handed spring-damper grip is engaged
    const isSoftenedOffhandJoint =
      offhandGripActive &&
      (jSpec.name === 'shoulderL' || jSpec.name === 'elbowL' || jSpec.name === 'wristL');
    const kpGripMult = isSoftenedOffhandJoint ? 0.22 : 1.0;
    const kdGripMult = isSoftenedOffhandJoint ? 0.65 : 1.0;
    const maxTorqueGripMult = isSoftenedOffhandJoint ? 0.35 : 1.0;

    // Bounded inertia-scaled weapon-arm gains strictly respecting explicit dt reduced-inertia
    // stability (kd * dt / I_eff <= 0.45 -> critically damped, zero sign-flipping buzz or NaN!)
    let armKpScale = 1.0;
    let armKdScale = 1.0;
    let armMaxTScale = 1.0;
    let kpCap = 999;
    let kdCap = 99;
    if (heldMass > 0) {
      const weaponLoad = clamp(heldMass * 0.22 + heldInertia * 0.3, 0, 1.0);
      if (jSpec.name === 'wristR') {
        armKpScale = 1.0 + weaponLoad * 0.25;
        armKdScale = 1.0 + weaponLoad * 0.15;
        armMaxTScale = 1.0 + weaponLoad * 0.4;
        kpCap = 108;
        kdCap = 2.6;
      } else if (jSpec.name === 'elbowR') {
        armKpScale = 1.0 + weaponLoad * 0.3;
        armKdScale = 1.0 + weaponLoad * 0.2;
        armMaxTScale = 1.0 + weaponLoad * 0.45;
        kpCap = 185;
        kdCap = 5.0;
      } else if (jSpec.name === 'shoulderR') {
        armKpScale = 1.0 + weaponLoad * 0.4;
        armKdScale = 1.0 + weaponLoad * 0.25;
        armMaxTScale = 1.0 + weaponLoad * 0.55;
        kpCap = 260;
        kdCap = 8.5;
      }
    } else if (jSpec.name === 'wristR' || jSpec.name === 'wristL') {
      kpCap = 72;
      kdCap = 2.2;
    } else if (jSpec.name === 'shoulderR' || jSpec.name === 'shoulderL') {
      kpCap = 220;
      kdCap = 5.8;
    } else if (jSpec.name === 'elbowR' || jSpec.name === 'elbowL') {
      kpCap = 165;
      kdCap = 4.0;
    }

    const baseKp = (customTarget?.stiffness ?? jSpec.kp) * stiffnessScale * kpGripMult;
    const localKp = Math.min(kpCap, baseKp * armKpScale);
    const localKd = Math.min(
      kdCap,
      (customTarget?.damping ?? jSpec.kd) * dampingScale * kdGripMult * armKdScale,
    );

    const qRelTarget = quatFromEulerXYZ(euler.x, euler.y, euler.z);
    const qWorldTarget = quatMultiply(qParent, qRelTarget);

    // Error vector & relative angular velocity
    const rotErr = quatDeltaRotationVector(qChild, qWorldTarget);
    const relAngVel = subVec3(childBody.angvel(), parentBody.angvel());

    let torque: Vec3;
    if (jSpec.name === 'wristR') {
      // Stiff 3-axis forearm-local PD on dominant wrist:
      // - Pitch (X): crisp guard & cut tracking
      // - Ulnar/Radial Yaw (Y): stiff zero-tracking spring/damper locking blade into forearm plane
      // - Roll (Z): reduced-inertia-bounded axial roll tracking for crisp edge alignment
      const localErr = rotateVec3ByQuat(rotErr, qParentConj);
      const localVel = rotateVec3ByQuat(relAngVel, qParentConj);

      const qRelCur = quatMultiply(qParentConj, qChild);
      const curLocal = quatDeltaRotationVector({ x: 0, y: 0, z: 0, w: 1 }, qRelCur);

      const yawKp = Math.min(98, localKp * 1.15);
      const yawKd = Math.min(2.8, localKd * 1.08);
      const rollKp = Math.min(68, localKp * 0.82);
      const rollKd = Math.min(1.75, localKd * 0.72);

      let tx = localErr.x * localKp - localVel.x * localKd;
      let ty = localErr.y * yawKp - localVel.y * yawKd;
      let tz = localErr.z * rollKp - localVel.z * rollKd;

      // Smooth anatomical limit restoring springs (strictly stability-bounded)
      const limitK = Math.min(78, localKp * 0.95);
      if (curLocal.x > WRIST_PITCH_LIMIT[1]) {
        tx -= (curLocal.x - WRIST_PITCH_LIMIT[1]) * limitK;
      } else if (curLocal.x < WRIST_PITCH_LIMIT[0]) {
        tx -= (curLocal.x - WRIST_PITCH_LIMIT[0]) * limitK;
      }
      if (curLocal.y > WRIST_YAW_LIMIT[1]) {
        ty -= (curLocal.y - WRIST_YAW_LIMIT[1]) * limitK * 1.1;
      } else if (curLocal.y < WRIST_YAW_LIMIT[0]) {
        ty -= (curLocal.y - WRIST_YAW_LIMIT[0]) * limitK * 1.1;
      }
      if (curLocal.z > WRIST_ROLL_LIMIT[1]) {
        tz -= (curLocal.z - WRIST_ROLL_LIMIT[1]) * limitK * 0.85;
      } else if (curLocal.z < WRIST_ROLL_LIMIT[0]) {
        tz -= (curLocal.z - WRIST_ROLL_LIMIT[0]) * limitK * 0.85;
      }

      torque = rotateVec3ByQuat({ x: tx, y: ty, z: tz }, qParent);
    } else {
      torque = {
        x: rotErr.x * localKp - relAngVel.x * localKd,
        y: rotErr.y * localKp - relAngVel.y * localKd,
        z: rotErr.z * localKp - relAngVel.z * localKd,
      };
    }

    // Contact-Normal Inward-Torque Arrest: after striking opponent armor/torso, damp arm torques
    // that try to drive handR deeper INTO the opponent along -weaponArrestNormal
    if (
      rig.weaponArrestTimer > 0 &&
      (jSpec.name === 'shoulderR' || jSpec.name === 'elbowR' || jSpec.name === 'wristR')
    ) {
      const jointWorldPos = addVec3(
        parentBody.translation(),
        rotateVec3ByQuat(jSpec.anchorParent, qParent),
      );
      const armVec = subVec3(handRPos, jointWorldPos);
      const pushDir = crossVec3(torque, armVec);
      const n = rig.weaponArrestNormal;
      const intoDot = dotVec3(pushDir, { x: -n.x, y: -n.y, z: -n.z });
      if (intoDot > 0) {
        torque = {
          x: torque.x * 0.1,
          y: torque.y * 0.1,
          z: torque.z * 0.1,
        };
      }
    }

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

    const maxT =
      jSpec.maxTorque *
      Math.max(0.1, stiffnessScale) *
      maxTorqueGripMult *
      armMaxTScale;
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

  // 5. Numerical Safety Clamp across all 15 rigid bodies (prevents explosions / NaNs)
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
