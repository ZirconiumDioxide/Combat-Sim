// Parametric weapon & gear factory with Compound Grip While Held (zero hilt flex),
// anti-tunneling thickened blade cores, selective own-CORE collision, two-handed compliant PD
// off-hand grips, 2.2m spears/polearms, flanged maces, steel bucklers, and physical disarms.

import type RAPIER from '@dimforge/rapier3d-compat';
import {
  type ColliderMeta,
  getFighterWeaponCollisionGroups,
} from './collisionGroups';
import { addVec3, clamp, crossVec3, lenVec3, rotateVec3ByQuat, subVec3 } from './math';
import type { FighterId, Quat, Vec3, WeaponPresetId, WeaponSpec } from './types';

export const WEAPON_SPECS: Record<WeaponPresetId, WeaponSpec> = {
  arming_sword: {
    id: 'arming_sword',
    label: 'Messer / Arming Sword',
    mass: 1.12,
    bladeLength: 0.78,
    bladeWidth: 0.048,
    bladeThickness: 0.012,
    hiltLength: 0.18,
    crossguardWidth: 0.22,
    centerOfMassY: 0.14,
    isBladed: true,
    isTwoHanded: false,
    hasShield: false,
    optimalRange: 1.38,
  },
  longsword: {
    id: 'longsword',
    label: 'Two-Handed Longsword',
    mass: 1.5,
    bladeLength: 0.97,
    bladeWidth: 0.044,
    bladeThickness: 0.011,
    hiltLength: 0.28,
    crossguardWidth: 0.29,
    centerOfMassY: 0.16,
    isBladed: true,
    isTwoHanded: true,
    offhandAnchorY: -0.16,
    hasShield: false,
    optimalRange: 1.65,
  },
  spear: {
    id: 'spear',
    label: 'Spear / Polearm (2H)',
    mass: 1.8,
    bladeLength: 0.34,
    shaftLength: 1.86,
    spearheadLength: 0.34,
    bladeWidth: 0.056,
    bladeThickness: 0.014,
    hiltLength: 1.86,
    crossguardWidth: 0.06,
    centerOfMassY: 0.38,
    isBladed: true,
    isTwoHanded: true,
    isPolearm: true,
    offhandAnchorY: 0.48,
    hasShield: false,
    optimalRange: 2.18,
  },
  sword_buckler: {
    id: 'sword_buckler',
    label: 'Sword & Buckler',
    mass: 1.1,
    bladeLength: 0.76,
    bladeWidth: 0.046,
    bladeThickness: 0.012,
    hiltLength: 0.18,
    crossguardWidth: 0.21,
    centerOfMassY: 0.13,
    isBladed: true,
    isTwoHanded: false,
    hasShield: true,
    shieldRadius: 0.175, // 0.35 m diameter steel buckler
    shieldMass: 1.25,
    shieldArmorRating: 0.95,
    optimalRange: 1.34,
  },
  mace: {
    id: 'mace',
    label: 'Flanged War Mace',
    mass: 1.5,
    bladeLength: 0.52,
    bladeWidth: 0.09,
    bladeThickness: 0.09,
    hiltLength: 0.2,
    crossguardWidth: 0.055,
    centerOfMassY: 0.42,
    isBladed: false,
    isBluntWeapon: true,
    armorPenetration: 0.84,
    isTwoHanded: false,
    hasShield: false,
    optimalRange: 1.24,
  },
  unarmed: {
    id: 'unarmed',
    label: 'Unarmed (Boxing Gloves)',
    mass: 0.45,
    bladeLength: 0,
    bladeWidth: 0,
    bladeThickness: 0,
    hiltLength: 0,
    crossguardWidth: 0,
    centerOfMassY: 0,
    isBladed: false,
    isTwoHanded: false,
    hasShield: false,
    optimalRange: 0.76,
  },
};

export const WEAPON_LIST: WeaponSpec[] = Object.values(WEAPON_SPECS);

export function getWeaponSpec(id: WeaponPresetId): WeaponSpec {
  return WEAPON_SPECS[id];
}

export interface WeaponWorldTransform {
  position: Vec3;
  rotation: Quat;
  linvel: Vec3;
  angvel: Vec3;
}

export interface EquippedWeaponRig {
  fighterId: FighterId;
  spec: WeaponSpec;
  massScale: number;
  /** True while weapon colliders are compound-attached directly to handR (zero hilt flex). */
  attachedToHand: boolean;
  /** Weapon origin offset in handR local space while compound-attached. */
  gripOffset: Vec3;
  /** Weapon orientation in handR local space while compound-attached. */
  gripQuat: Quat;
  /** Active carrier RigidBody: handR while held, or dynamically spawned looseBody when disarmed. */
  bladeBody: RAPIER.RigidBody | null;
  /** Separate loose dynamic RigidBody created ONLY when physically disarmed (null while held). */
  looseBody: RAPIER.RigidBody | null;
  bladeColliders: RAPIER.Collider[];
  /** Always null under compound grip; retained for schema compatibility. */
  handJoint: RAPIER.ImpulseJoint | null;
  shieldBody: RAPIER.RigidBody | null;
  shieldCollider: RAPIER.Collider | null;
  shieldJoint: RAPIER.ImpulseJoint | null;
  gloveColliders: RAPIER.Collider[];
  disarmed: boolean;
  offhandGripActive: boolean;
  accumulatedStress: number;
  lastExternalImpulseDir: Vec3;
  /** Total held weapon mass (kg) for inertia-scaled PD & gravity compensation. */
  weaponTotalMass: number;
  /** Held weapon center-of-mass vector in handR local coordinates (m). */
  weaponComInHand: Vec3;
  /** Approximate rotational inertia (kg·m^2) about handR wrist for critical damping. */
  weaponEffectiveInertia: number;
}

const SWORD_GRIP_LOCAL_OFFSET: Vec3 = { x: 0, y: -0.05, z: 0.03 };
const SWORD_GRIP_LOCAL_QUAT: Quat = {
  x: Math.sin(1.95 * 0.5),
  y: 0,
  z: 0,
  w: Math.cos(1.95 * 0.5),
};
const SPEAR_GRIP_LOCAL_OFFSET: Vec3 = { x: 0, y: -0.04, z: 0.04 };
const SPEAR_GRIP_LOCAL_QUAT: Quat = {
  x: Math.sin(1.75 * 0.5),
  y: 0,
  z: 0,
  w: Math.cos(1.75 * 0.5),
};
const SHIELD_GRIP_LOCAL_OFFSET: Vec3 = { x: 0, y: 0.02, z: 0.08 };

function mulQuat(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

function getGripFrame(spec: WeaponSpec): {
  offset: Vec3;
  quat: Quat;
  weaponAnchor: Vec3;
  originInHand: Vec3;
} {
  const offset = spec.isPolearm ? SPEAR_GRIP_LOCAL_OFFSET : SWORD_GRIP_LOCAL_OFFSET;
  const quat = spec.isPolearm ? SPEAR_GRIP_LOCAL_QUAT : SWORD_GRIP_LOCAL_QUAT;
  const weaponAnchor = spec.isPolearm
    ? { x: 0, y: -0.1, z: 0 }
    : { x: 0, y: -0.04, z: 0 };
  // Weapon origin p_w = 0 in handR local frame:
  // p_hand(p_w) = offset + rotate(p_w - weaponAnchor, quat) = originInHand + rotate(p_w, quat)
  const negAnchor = { x: -weaponAnchor.x, y: -weaponAnchor.y, z: -weaponAnchor.z };
  const originInHand = addVec3(offset, rotateVec3ByQuat(negAnchor, quat));
  return { offset, quat, weaponAnchor, originInHand };
}

interface WeaponColliderBlueprint {
  kind: 'blade' | 'spearhead' | 'macehead' | 'shaft' | 'crossguard' | 'hilt';
  collideWithOwnCore: boolean;
  localPosInWeapon: Vec3;
  mass: number;
  friction: number;
  restitution: number;
  activeEvents: boolean;
  contactThreshold: number;
  shape:
    | { type: 'cuboid'; hx: number; hy: number; hz: number }
    | { type: 'cylinder'; hh: number; r: number };
}

function buildWeaponColliderBlueprints(
  spec: WeaponSpec,
  effectiveMassScale: number,
): WeaponColliderBlueprint[] {
  const totalMass = spec.mass * effectiveMassScale;

  if (spec.isPolearm) {
    // Spear / Polearm (~1.8 kg, 2.2 m total: 1.86 m ash wood shaft + 0.34 m steel spearhead)
    const shaftLen = spec.shaftLength ?? 1.86;
    const headLen = spec.spearheadLength ?? 0.34;
    const shaftCenterY = 0.31; // butt at -0.62m, spearhead socket at +1.24m
    const headCenterY = shaftCenterY + shaftLen * 0.5 + headLen * 0.5;

    return [
      {
        kind: 'shaft',
        collideWithOwnCore: false, // long rear butt extends past hip; spearhead collides with own CORE
        localPosInWeapon: { x: 0, y: shaftCenterY, z: 0 },
        mass: totalMass * 0.62,
        friction: 0.42,
        restitution: 0.18,
        activeEvents: true,
        contactThreshold: 0.3,
        // Thickened anti-tunneling shaft radius (>= 0.024m)
        shape: { type: 'cylinder', hh: shaftLen * 0.5, r: 0.025 },
      },
      {
        kind: 'spearhead',
        collideWithOwnCore: true,
        localPosInWeapon: { x: 0, y: headCenterY, z: 0 },
        mass: totalMass * 0.38,
        friction: 0.24,
        restitution: 0.2,
        activeEvents: true,
        contactThreshold: 0.15,
        // Thickened anti-tunneling blade core (halfThickness >= 0.028m, halfWidth >= 0.034m)
        shape: {
          type: 'cuboid',
          hx: Math.max(0.028, spec.bladeThickness * 2.2),
          hy: headLen * 0.5,
          hz: Math.max(0.034, spec.bladeWidth * 0.65),
        },
      },
    ];
  }

  if (spec.isBluntWeapon) {
    // Weighted Flanged War Mace (~1.5 kg, 0.72 m total)
    const haftLen = 0.5;
    const haftCenterY = 0.19;
    const headCenterY = 0.51;

    return [
      {
        kind: 'shaft',
        collideWithOwnCore: false,
        localPosInWeapon: { x: 0, y: haftCenterY, z: 0 },
        mass: totalMass * 0.28,
        friction: 0.45,
        restitution: 0.18,
        activeEvents: true,
        contactThreshold: 0.25,
        shape: { type: 'cylinder', hh: haftLen * 0.5, r: 0.024 },
      },
      {
        kind: 'macehead',
        collideWithOwnCore: true,
        localPosInWeapon: { x: 0, y: headCenterY, z: 0 },
        mass: totalMass * 0.72,
        friction: 0.36,
        restitution: 0.26,
        activeEvents: true,
        contactThreshold: 0.15,
        shape: { type: 'cylinder', hh: 0.068, r: 0.052 },
      },
    ];
  }

  // Swords (Arming Sword, Longsword, Sword & Buckler):
  // Visual blade remains sleek in Three.js, while physics blade core is thickened
  // (halfThickness >= 0.028m, halfWidth >= 0.032m) to prevent single-substep rotational tunneling.
  const bladeHalfY = spec.bladeLength * 0.5;
  const bladeCenterY = spec.hiltLength * 0.35 + bladeHalfY;
  const guardY = spec.hiltLength * 0.35;

  return [
    {
      kind: 'blade',
      collideWithOwnCore: true,
      localPosInWeapon: { x: 0, y: bladeCenterY, z: 0 },
      mass: totalMass * 0.65,
      friction: 0.28,
      restitution: 0.22,
      activeEvents: true,
      contactThreshold: 0.2,
      shape: {
        type: 'cuboid',
        hx: Math.max(0.028, spec.bladeThickness * 2.4),
        hy: bladeHalfY,
        hz: Math.max(0.032, spec.bladeWidth * 0.72),
      },
    },
    {
      kind: 'crossguard',
      collideWithOwnCore: false,
      localPosInWeapon: { x: 0, y: guardY, z: 0 },
      mass: totalMass * 0.2,
      friction: 0.35,
      restitution: 0.2,
      activeEvents: true,
      contactThreshold: 0.2,
      shape: { type: 'cuboid', hx: 0.024, hy: 0.022, hz: spec.crossguardWidth * 0.5 },
    },
    {
      kind: 'hilt',
      collideWithOwnCore: false,
      localPosInWeapon: { x: 0, y: -spec.hiltLength * 0.15, z: 0 },
      mass: totalMass * 0.15,
      friction: 0.5,
      restitution: 0.15,
      activeEvents: false,
      contactThreshold: 0.5,
      shape: { type: 'cylinder', hh: spec.hiltLength * 0.5, r: 0.02 },
    },
  ];
}

function createWeaponCollidersOnBody(
  rapier: typeof RAPIER,
  world: RAPIER.World,
  targetBody: RAPIER.RigidBody,
  fighterId: FighterId,
  spec: WeaponSpec,
  effectiveMassScale: number,
  disarmed: boolean,
  originInBody: Vec3,
  rotInBody: Quat,
  colliderRegistry: Map<number, ColliderMeta>,
): {
  colliders: RAPIER.Collider[];
  totalMass: number;
  comInBody: Vec3;
  effectiveInertia: number;
} {
  const blueprints = buildWeaponColliderBlueprints(spec, effectiveMassScale);
  const activeEventsFlag =
    rapier.ActiveEvents.COLLISION_EVENTS |
    rapier.ActiveEvents.CONTACT_FORCE_EVENTS;

  const colliders: RAPIER.Collider[] = [];
  let totalMass = 0;
  let comX = 0;
  let comY = 0;
  let comZ = 0;
  let effectiveInertia = 0;

  for (const bp of blueprints) {
    const desc =
      bp.shape.type === 'cuboid'
        ? rapier.ColliderDesc.cuboid(bp.shape.hx, bp.shape.hy, bp.shape.hz)
        : rapier.ColliderDesc.cylinder(bp.shape.hh, bp.shape.r);

    const localPos = addVec3(originInBody, rotateVec3ByQuat(bp.localPosInWeapon, rotInBody));
    const groups = getFighterWeaponCollisionGroups(
      fighterId,
      disarmed,
      bp.collideWithOwnCore,
    );

    desc
      .setTranslation(localPos.x, localPos.y, localPos.z)
      .setRotation(rotInBody)
      .setMass(bp.mass)
      .setFriction(bp.friction)
      .setRestitution(bp.restitution)
      .setCollisionGroups(groups);

    if (bp.activeEvents) {
      desc
        .setActiveEvents(activeEventsFlag)
        .setContactForceEventThreshold(bp.contactThreshold);
    }

    const col = world.createCollider(desc, targetBody);
    colliderRegistry.set(col.handle, {
      kind: bp.kind,
      fighterId,
      weaponPreset: spec.id,
    });
    colliders.push(col);

    totalMass += bp.mass;
    comX += localPos.x * bp.mass;
    comY += localPos.y * bp.mass;
    comZ += localPos.z * bp.mass;

    const rSq =
      localPos.x * localPos.x +
      localPos.y * localPos.y +
      localPos.z * localPos.z;
    const lenHalf = bp.shape.type === 'cuboid' ? bp.shape.hy : bp.shape.hh;
    // Parallel-axis theorem: I = m * (r^2 + (2*L)^2 / 12) = m * (r^2 + L^2 / 3)
    effectiveInertia += bp.mass * (rSq + (lenHalf * lenHalf) / 3);
  }

  const invMass = totalMass > 1e-6 ? 1 / totalMass : 0;
  return {
    colliders,
    totalMass,
    comInBody: { x: comX * invMass, y: comY * invMass, z: comZ * invMass },
    effectiveInertia,
  };
}

/**
 * Returns the weapon's true world-space origin, orientation, linear velocity, and angular velocity
 * for both compound-gripped (held on handR) and disarmed (loose dynamic RigidBody) weapons.
 */
export function getWeaponWorldTransform(
  rig: EquippedWeaponRig,
): WeaponWorldTransform | null {
  if (!rig.bladeBody) return null;

  if (rig.attachedToHand) {
    const hPos = rig.bladeBody.translation();
    const hRot = rig.bladeBody.rotation();
    const hQuat: Quat = { x: hRot.x, y: hRot.y, z: hRot.z, w: hRot.w };
    const hLin = rig.bladeBody.linvel();
    const hAng = rig.bladeBody.angvel();

    const worldRot = mulQuat(hQuat, rig.gripQuat);
    const worldOffset = rotateVec3ByQuat(rig.gripOffset, hQuat);
    const worldPos = addVec3(hPos, worldOffset);
    const worldLin = addVec3(hLin, crossVec3(hAng, worldOffset));

    return {
      position: worldPos,
      rotation: worldRot,
      linvel: worldLin,
      angvel: { x: hAng.x, y: hAng.y, z: hAng.z },
    };
  }

  const bPos = rig.bladeBody.translation();
  const bRot = rig.bladeBody.rotation();
  const bLin = rig.bladeBody.linvel();
  const bAng = rig.bladeBody.angvel();
  return {
    position: { x: bPos.x, y: bPos.y, z: bPos.z },
    rotation: { x: bRot.x, y: bRot.y, z: bRot.z, w: bRot.w },
    linvel: { x: bLin.x, y: bLin.y, z: bLin.z },
    angvel: { x: bAng.x, y: bAng.y, z: bAng.z },
  };
}

export function attachEquipmentToFighter(
  rapier: typeof RAPIER,
  world: RAPIER.World,
  fighterId: FighterId,
  preset: WeaponPresetId,
  handR: RAPIER.RigidBody,
  handL: RAPIER.RigidBody,
  colliderRegistry: Map<number, ColliderMeta>,
  massScale = 1.0,
): EquippedWeaponRig {
  const spec = getWeaponSpec(preset);
  const effectiveMassScale = Math.max(0.5, Math.min(2.0, massScale));
  const grip = getGripFrame(spec);

  const rig: EquippedWeaponRig = {
    fighterId,
    spec,
    massScale: effectiveMassScale,
    attachedToHand: false,
    gripOffset: { ...grip.originInHand },
    gripQuat: { ...grip.quat },
    bladeBody: null,
    looseBody: null,
    bladeColliders: [],
    handJoint: null,
    shieldBody: null,
    shieldCollider: null,
    shieldJoint: null,
    gloveColliders: [],
    disarmed: false,
    offhandGripActive: spec.isTwoHanded,
    accumulatedStress: 0,
    lastExternalImpulseDir: { x: 0, y: 1, z: 0 },
    weaponTotalMass: 0,
    weaponComInHand: { x: 0, y: 0, z: 0 },
    weaponEffectiveInertia: 0,
  };

  // Unarmed: attach enlarged padded boxing glove colliders directly to both hands
  if (preset === 'unarmed') {
    const gloveGroups = getFighterWeaponCollisionGroups(fighterId, false, false);
    for (const [handBody, partName] of [
      [handR, 'handR'] as const,
      [handL, 'handL'] as const,
    ]) {
      handBody.enableCcd(true);
      const gloveDesc = rapier.ColliderDesc.ball(0.085)
        .setMass(0.35 * effectiveMassScale)
        .setFriction(0.65)
        .setRestitution(0.28)
        .setCollisionGroups(gloveGroups)
        .setActiveEvents(
          rapier.ActiveEvents.COLLISION_EVENTS |
            rapier.ActiveEvents.CONTACT_FORCE_EVENTS,
        )
        .setContactForceEventThreshold(0.5);
      const gloveCol = world.createCollider(gloveDesc, handBody);
      colliderRegistry.set(gloveCol.handle, {
        kind: 'fist',
        fighterId,
        bodyPart: partName,
        weaponPreset: preset,
      });
      rig.gloveColliders.push(gloveCol);
    }
    return rig;
  }

  // Compound Grip While Held: attach all weapon colliders directly onto handR with CCD enabled!
  // Zero hilt flex, zero mass-ratio joint lag, and Rapier automatically updates handR's combined
  // mass, center of mass, and rotational inertia tensor!
  handR.enableCcd(true);
  const built = createWeaponCollidersOnBody(
    rapier,
    world,
    handR,
    fighterId,
    spec,
    effectiveMassScale,
    false,
    rig.gripOffset,
    rig.gripQuat,
    colliderRegistry,
  );
  rig.bladeColliders = built.colliders;
  rig.bladeBody = handR;
  rig.attachedToHand = true;
  rig.weaponTotalMass = built.totalMass;
  rig.weaponComInHand = built.comInBody;
  rig.weaponEffectiveInertia = built.effectiveInertia;

  // Optional Steel Buckler Shield (0.35 m diameter) on Left Hand
  if (spec.hasShield && spec.shieldRadius) {
    const shieldGroups = getFighterWeaponCollisionGroups(fighterId, false, false);
    const activeEvents =
      rapier.ActiveEvents.COLLISION_EVENTS |
      rapier.ActiveEvents.CONTACT_FORCE_EVENTS;
    const identity = { x: 0, y: 0, z: 0, w: 1 };
    const handLPos = handL.translation();
    const handLRot = handL.rotation();
    const handLQuat: Quat = {
      x: handLRot.x,
      y: handLRot.y,
      z: handLRot.z,
      w: handLRot.w,
    };
    const shieldPos = addVec3(
      handLPos,
      rotateVec3ByQuat(SHIELD_GRIP_LOCAL_OFFSET, handLQuat),
    );

    const shieldBodyDesc = rapier.RigidBodyDesc.dynamic()
      .setTranslation(shieldPos.x, shieldPos.y, shieldPos.z)
      .setRotation(handLQuat)
      .setLinearDamping(0.3)
      .setAngularDamping(0.4)
      .setCcdEnabled(true);
    const shieldBody = world.createRigidBody(shieldBodyDesc);

    const shieldColDesc = rapier.ColliderDesc.cuboid(
      spec.shieldRadius,
      spec.shieldRadius,
      0.026,
    )
      .setMass((spec.shieldMass ?? 1.25) * effectiveMassScale)
      .setFriction(0.32)
      .setRestitution(0.35)
      .setCollisionGroups(shieldGroups)
      .setActiveEvents(activeEvents)
      .setContactForceEventThreshold(0.15);

    const shieldCol = world.createCollider(shieldColDesc, shieldBody);
    colliderRegistry.set(shieldCol.handle, {
      kind: 'shield',
      fighterId,
      weaponPreset: preset,
    });

    const shieldJointData = rapier.JointData.fixed(
      SHIELD_GRIP_LOCAL_OFFSET,
      identity,
      { x: 0, y: 0, z: 0 },
      identity,
    );
    const shieldJoint = world.createImpulseJoint(
      shieldJointData,
      handL,
      shieldBody,
      true,
    );
    shieldJoint.setContactsEnabled(false);

    rig.shieldBody = shieldBody;
    rig.shieldCollider = shieldCol;
    rig.shieldJoint = shieldJoint;
  }

  return rig;
}

/**
 * Compliant two-handed spring-damper off-hand grip force (Longsword pommel / Spear forward shaft).
 * Applies equal-and-opposite clamped PD attraction impulses between handL and the local grip anchor
 * in weapon world space (applied onto handR while compound-gripped), giving authentic two-handed
 * leverage & rotational stability without closed-chain rigid weld explosions.
 */
export function applyTwoHandedOffhandGrip(
  rig: EquippedWeaponRig,
  handL: RAPIER.RigidBody,
  dt: number,
): boolean {
  if (!rig.spec.isTwoHanded || rig.disarmed || !rig.bladeBody || !rig.attachedToHand) {
    return false;
  }

  const wTransform = getWeaponWorldTransform(rig);
  if (!wTransform) return false;

  const localAnchor: Vec3 = {
    x: 0,
    y: rig.spec.offhandAnchorY ?? -0.16,
    z: 0,
  };
  const worldOffset = rotateVec3ByQuat(localAnchor, wTransform.rotation);
  const anchorPos = addVec3(wTransform.position, worldOffset);

  const handPos = handL.translation();
  const posErr = subVec3(anchorPos, handPos);
  const dist = lenVec3(posErr);

  // If grip was released by a heavy collision, allow natural re-grip when off-hand returns near anchor
  const reacquireDist = rig.spec.isPolearm ? 0.36 : 0.28;
  if (!rig.offhandGripActive) {
    if (dist <= reacquireDist) {
      rig.offhandGripActive = true;
    } else {
      return false;
    }
  }

  // Automatic grip break if off-hand is forcefully wrenched far beyond natural arm reach
  const breakDist = rig.spec.isPolearm ? 1.15 : 0.82;
  if (dist > breakDist) {
    rig.offhandGripActive = false;
    return false;
  }

  const anchorVel = addVec3(wTransform.linvel, crossVec3(wTransform.angvel, worldOffset));
  const handVel = handL.linvel();
  const velErr = subVec3(anchorVel, handVel);

  const kp = rig.spec.isPolearm ? 450 : 260;
  const kd = rig.spec.isPolearm ? 24 : 16;
  const maxForce = rig.spec.isPolearm ? 92 : 56;

  let fx = posErr.x * kp + velErr.x * kd;
  let fy = posErr.y * kp + velErr.y * kd;
  let fz = posErr.z * kp + velErr.z * kd;
  const fMag = Math.hypot(fx, fy, fz);
  if (fMag > maxForce) {
    const scale = maxForce / fMag;
    fx *= scale;
    fy *= scale;
    fz *= scale;
  }

  const ix = fx * dt;
  const iy = fy * dt;
  const iz = fz * dt;

  // Equal and opposite impulses preserve momentum & create genuine two-handed lever torque on handR+weapon
  handL.applyImpulse({ x: ix, y: iy, z: iz }, true);
  rig.bladeBody.applyImpulseAtPoint(
    { x: -ix, y: -iy, z: -iz },
    anchorPos,
    true,
  );
  return true;
}

/**
 * Accumulate real external collision impulse onto a held weapon (blade clashes, shield blocks,
 * arena/prop impacts). Never fed from internal kinematics or |v_weapon - v_hand| so fast swings
 * of long weapons in empty air can never self-disarm.
 */
export function accumulateWeaponContactImpulse(
  rig: EquippedWeaponRig,
  externalImpulse: number,
  knockDirection: Vec3,
): void {
  if (rig.disarmed || !rig.attachedToHand || !rig.bladeBody) return;
  if (!Number.isFinite(externalImpulse) || externalImpulse <= 0) return;
  rig.accumulatedStress += externalImpulse;
  rig.lastExternalImpulseDir = {
    x: knockDirection.x,
    y: knockDirection.y,
    z: knockDirection.z,
  };
}

/**
 * Decay accumulated external weapon stress smoothly over time so isolated light taps do not
 * accumulate indefinitely across a bout.
 */
export function decayWeaponStress(rig: EquippedWeaponRig, dt: number): void {
  if (rig.accumulatedStress > 0) {
    rig.accumulatedStress = Math.max(0, rig.accumulatedStress - dt * 16.0);
  }
}

/**
 * Evaluate weapon disarm strictly from accumulated external contact impulses on the held weapon
 * (blade clashes, shield blocks, arena/prop strikes) — never from |v_weapon - v_hand|.
 */
export function checkDisarm(
  rapier: typeof RAPIER,
  world: RAPIER.World,
  rig: EquippedWeaponRig,
  colliderRegistry: Map<number, ColliderMeta>,
  disarmThreshold: number,
  knockDirection?: Vec3,
): boolean {
  if (rig.disarmed || !rig.attachedToHand || !rig.bladeBody) return false;
  if (rig.accumulatedStress < disarmThreshold) return false;
  const dir = knockDirection ?? rig.lastExternalImpulseDir;
  const disarmed = triggerPhysicalDisarm(
    rapier,
    world,
    rig,
    colliderRegistry,
    dir,
  );
  if (disarmed) {
    rig.accumulatedStress = 0;
  }
  return disarmed;
}

/**
 * Physically disarms a fighter by detaching the compound weapon colliders from handR,
 * spawning a separate loose dynamic RigidBody at the exact world transform and velocity,
 * expanding collision filters, and applying a knock-out impulse + spin.
 */
export function triggerPhysicalDisarm(
  rapier: typeof RAPIER,
  world: RAPIER.World,
  rig: EquippedWeaponRig,
  colliderRegistry: Map<number, ColliderMeta>,
  knockDirection: Vec3,
): boolean {
  if (rig.disarmed || !rig.attachedToHand || !rig.bladeBody) return false;

  const wTransform = getWeaponWorldTransform(rig);
  if (!wTransform) return false;

  // 1. Detach & remove compound weapon colliders from handR
  for (const col of rig.bladeColliders) {
    colliderRegistry.delete(col.handle);
    world.removeCollider(col, true);
  }
  rig.bladeColliders = [];

  // 2. Spawn loose dynamic weapon RigidBody at the exact world transform & velocity
  const looseBodyDesc = rapier.RigidBodyDesc.dynamic()
    .setTranslation(wTransform.position.x, wTransform.position.y, wTransform.position.z)
    .setRotation(wTransform.rotation)
    .setLinvel(wTransform.linvel.x, wTransform.linvel.y, wTransform.linvel.z)
    .setAngvel(wTransform.angvel)
    .setLinearDamping(rig.spec.isPolearm ? 0.3 : 0.25)
    .setAngularDamping(rig.spec.isPolearm ? 0.48 : 0.35)
    .setCcdEnabled(true);
  const looseBody = world.createRigidBody(looseBodyDesc);

  const identity: Quat = { x: 0, y: 0, z: 0, w: 1 };
  const built = createWeaponCollidersOnBody(
    rapier,
    world,
    looseBody,
    rig.fighterId,
    rig.spec,
    rig.massScale,
    true,
    { x: 0, y: 0, z: 0 },
    identity,
    colliderRegistry,
  );

  // 2. Spawn loose dynamic weapon RigidBody at the exact world transform & velocity
  const massFactor = Math.max(1.0, rig.weaponTotalMass);
  const knockLinDelta: Vec3 = {
    x: (knockDirection.x * 3.8 * massFactor) / Math.max(0.5, built.totalMass),
    y: (Math.max(2.2, knockDirection.y * 2.5 + 2.4) * massFactor) / Math.max(0.5, built.totalMass),
    z: (knockDirection.z * 3.8 * massFactor) / Math.max(0.5, built.totalMass),
  };
  const invI = 1 / Math.max(0.08, built.effectiveInertia);
  const knockAngDelta: Vec3 = {
    x: clamp((knockDirection.z || 0.6) * 0.85 * massFactor * invI, -12, 12),
    y: clamp(0.45 * massFactor * invI, -8, 8),
    z: clamp(-(knockDirection.x || 0.6) * 0.85 * massFactor * invI, -12, 12),
  };

  looseBody.recomputeMassPropertiesFromColliders();
  looseBody.setLinvel(
    {
      x: wTransform.linvel.x + knockLinDelta.x,
      y: wTransform.linvel.y + knockLinDelta.y,
      z: wTransform.linvel.z + knockLinDelta.z,
    },
    true,
  );
  looseBody.setAngvel(
    {
      x: wTransform.angvel.x + knockAngDelta.x,
      y: wTransform.angvel.y + knockAngDelta.y,
      z: wTransform.angvel.z + knockAngDelta.z,
    },
    true,
  );

  rig.looseBody = looseBody;
  rig.bladeBody = looseBody;
  rig.bladeColliders = built.colliders;
  rig.attachedToHand = false;
  rig.handJoint = null;
  rig.disarmed = true;
  rig.offhandGripActive = false;

  return true;
}

/**
 * Fast, zero-leak in-place reset of equipped weapons & shields, including destroying any
 * loose disarmed weapon RigidBody and cleanly re-attaching compound colliders onto handR.
 */
export function resetEquipmentInPlace(
  rapier: typeof RAPIER,
  world: RAPIER.World,
  rig: EquippedWeaponRig,
  handR: RAPIER.RigidBody,
  handL: RAPIER.RigidBody,
  colliderRegistry: Map<number, ColliderMeta>,
): void {
  const zero = { x: 0, y: 0, z: 0 };
  rig.accumulatedStress = 0;
  rig.lastExternalImpulseDir = { x: 0, y: 1, z: 0 };
  rig.offhandGripActive = rig.spec.isTwoHanded;

  const isWeaponized = rig.spec.id !== 'unarmed';
  if (isWeaponized && (rig.disarmed || !rig.attachedToHand || rig.looseBody)) {
    // Destroy loose body & unregister its colliders (zero WASM leaks!)
    for (const col of rig.bladeColliders) {
      colliderRegistry.delete(col.handle);
    }
    rig.bladeColliders = [];
    if (rig.looseBody) {
      world.removeRigidBody(rig.looseBody);
      rig.looseBody = null;
    }

    // Re-attach compound weapon colliders directly onto handR
    handR.enableCcd(true);
    const built = createWeaponCollidersOnBody(
      rapier,
      world,
      handR,
      rig.fighterId,
      rig.spec,
      rig.massScale,
      false,
      rig.gripOffset,
      rig.gripQuat,
      colliderRegistry,
    );
    rig.bladeColliders = built.colliders;
    rig.bladeBody = handR;
    rig.attachedToHand = true;
    rig.disarmed = false;
    rig.weaponTotalMass = built.totalMass;
    rig.weaponComInHand = built.comInBody;
    rig.weaponEffectiveInertia = built.effectiveInertia;
  }

  if (rig.shieldBody) {
    const handLPos = handL.translation();
    const handLRot = handL.rotation();
    const handLQuat: Quat = {
      x: handLRot.x,
      y: handLRot.y,
      z: handLRot.z,
      w: handLRot.w,
    };
    const shieldPos = addVec3(
      handLPos,
      rotateVec3ByQuat(SHIELD_GRIP_LOCAL_OFFSET, handLQuat),
    );

    rig.shieldBody.setTranslation(shieldPos, true);
    rig.shieldBody.setRotation(handLQuat, true);
    rig.shieldBody.setLinvel(zero, true);
    rig.shieldBody.setAngvel(zero, true);
    rig.shieldBody.resetForces(true);
    rig.shieldBody.resetTorques(true);
  }
}
