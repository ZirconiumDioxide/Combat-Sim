// Parametric weapon & gear factory with CCD-enabled blades, two-handed compliant PD off-hand grips,
// 2.2m spears/polearms, steel bucklers, boxing gloves, and physical disarms

import type RAPIER from '@dimforge/rapier3d-compat';
import {
  type ColliderMeta,
  getFighterWeaponCollisionGroups,
} from './collisionGroups';
import { addVec3, crossVec3, lenVec3, rotateVec3ByQuat, subVec3 } from './math';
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

export interface EquippedWeaponRig {
  fighterId: FighterId;
  spec: WeaponSpec;
  massScale: number;
  bladeBody: RAPIER.RigidBody | null;
  bladeColliders: RAPIER.Collider[];
  handJoint: RAPIER.ImpulseJoint | null;
  shieldBody: RAPIER.RigidBody | null;
  shieldCollider: RAPIER.Collider | null;
  shieldJoint: RAPIER.ImpulseJoint | null;
  gloveColliders: RAPIER.Collider[];
  disarmed: boolean;
  offhandGripActive: boolean;
  accumulatedStress: number;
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

function getGripFrame(spec: WeaponSpec): { offset: Vec3; quat: Quat; weaponAnchor: Vec3 } {
  if (spec.isPolearm) {
    return {
      offset: SPEAR_GRIP_LOCAL_OFFSET,
      quat: SPEAR_GRIP_LOCAL_QUAT,
      weaponAnchor: { x: 0, y: -0.1, z: 0 },
    };
  }
  return {
    offset: SWORD_GRIP_LOCAL_OFFSET,
    quat: SWORD_GRIP_LOCAL_QUAT,
    weaponAnchor: { x: 0, y: -0.04, z: 0 },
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
  const weaponGroups = getFighterWeaponCollisionGroups(fighterId, false);
  const rig: EquippedWeaponRig = {
    fighterId,
    spec,
    massScale: effectiveMassScale,
    bladeBody: null,
    bladeColliders: [],
    handJoint: null,
    shieldBody: null,
    shieldCollider: null,
    shieldJoint: null,
    gloveColliders: [],
    disarmed: false,
    offhandGripActive: spec.isTwoHanded,
    accumulatedStress: 0,
  };

  // Unarmed: attach enlarged padded boxing glove colliders directly to both hands
  if (preset === 'unarmed') {
    for (const [handBody, partName] of [
      [handR, 'handR'] as const,
      [handL, 'handL'] as const,
    ]) {
      handBody.enableCcd(true);
      const gloveDesc = rapier.ColliderDesc.ball(0.085)
        .setMass(0.35 * effectiveMassScale)
        .setFriction(0.65)
        .setRestitution(0.28)
        .setCollisionGroups(weaponGroups)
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

  const grip = getGripFrame(spec);
  const handPos = handR.translation();
  const handRot = handR.rotation();
  const handQuat: Quat = { x: handRot.x, y: handRot.y, z: handRot.z, w: handRot.w };
  const worldBladeQuat = mulQuat(handQuat, grip.quat);
  const worldGripPos = addVec3(handPos, rotateVec3ByQuat(grip.offset, handQuat));

  const bladeBodyDesc = rapier.RigidBodyDesc.dynamic()
    .setTranslation(worldGripPos.x, worldGripPos.y, worldGripPos.z)
    .setRotation(worldBladeQuat)
    .setLinearDamping(spec.isPolearm ? 0.3 : 0.25)
    .setAngularDamping(spec.isPolearm ? 0.48 : 0.35)
    .setCcdEnabled(true);

  const bladeBody = world.createRigidBody(bladeBodyDesc);
  rig.bladeBody = bladeBody;

  const activeEvents =
    rapier.ActiveEvents.COLLISION_EVENTS |
    rapier.ActiveEvents.CONTACT_FORCE_EVENTS;
  const totalMass = spec.mass * effectiveMassScale;

  if (spec.isPolearm) {
    // Spear / Polearm (~1.8 kg, 2.2 m total: 1.86 m ash wood shaft + 0.34 m steel spearhead)
    // Grip sits ~0.62 m from butt end so forward reach is ~1.58 m while retaining authentic polearm inertia!
    const shaftLen = spec.shaftLength ?? 1.86;
    const headLen = spec.spearheadLength ?? 0.34;
    const shaftCenterY = 0.31; // butt at -0.62m, spearhead socket at +1.24m
    const headCenterY = shaftCenterY + shaftLen * 0.5 + headLen * 0.5;

    // 1. Wooden shaft collider (blunt / low damage)
    const shaftDesc = rapier.ColliderDesc.cylinder(shaftLen * 0.5, 0.017)
      .setTranslation(0, shaftCenterY, 0)
      .setMass(totalMass * 0.62)
      .setFriction(0.42)
      .setRestitution(0.18)
      .setCollisionGroups(weaponGroups)
      .setActiveEvents(activeEvents)
      .setContactForceEventThreshold(0.3);
    const shaftCol = world.createCollider(shaftDesc, bladeBody);
    colliderRegistry.set(shaftCol.handle, {
      kind: 'shaft',
      fighterId,
      weaponPreset: preset,
    });
    rig.bladeColliders.push(shaftCol);

    // 2. Leaf-bladed steel spearhead tip collider (high axial thrust lethality, CCD-backed)
    const headDesc = rapier.ColliderDesc.cuboid(
      Math.max(0.012, spec.bladeThickness * 0.9),
      headLen * 0.5,
      spec.bladeWidth * 0.55,
    )
      .setTranslation(0, headCenterY, 0)
      .setMass(totalMass * 0.38)
      .setFriction(0.24)
      .setRestitution(0.2)
      .setCollisionGroups(weaponGroups)
      .setActiveEvents(activeEvents)
      .setContactForceEventThreshold(0.15);
    const headCol = world.createCollider(headDesc, bladeBody);
    colliderRegistry.set(headCol.handle, {
      kind: 'spearhead',
      fighterId,
      weaponPreset: preset,
    });
    rig.bladeColliders.push(headCol);
  } else {
    // 1. Blade collider (+Y = length, +Z = true edge normal, +-X = flat)
    const bladeHalfY = spec.bladeLength * 0.5;
    const bladeCenterY = spec.hiltLength * 0.35 + bladeHalfY;
    const bladeDesc = rapier.ColliderDesc.cuboid(
      Math.max(0.011, spec.bladeThickness * 0.9),
      bladeHalfY,
      spec.bladeWidth * 0.55,
    )
      .setTranslation(0, bladeCenterY, 0)
      .setMass(totalMass * 0.65)
      .setFriction(0.28)
      .setRestitution(0.22)
      .setCollisionGroups(weaponGroups)
      .setActiveEvents(activeEvents)
      .setContactForceEventThreshold(0.2);

    const bladeCol = world.createCollider(bladeDesc, bladeBody);
    colliderRegistry.set(bladeCol.handle, {
      kind: 'blade',
      fighterId,
      weaponPreset: preset,
    });
    rig.bladeColliders.push(bladeCol);

    // 2. Crossguard (quillons) collider along Z (plane of edge) and X to catch opponent cuts
    const guardY = spec.hiltLength * 0.35;
    const guardDesc = rapier.ColliderDesc.cuboid(
      0.018,
      0.018,
      spec.crossguardWidth * 0.5,
    )
      .setTranslation(0, guardY, 0)
      .setMass(totalMass * 0.2)
      .setFriction(0.35)
      .setRestitution(0.2)
      .setCollisionGroups(weaponGroups)
      .setActiveEvents(activeEvents)
      .setContactForceEventThreshold(0.2);

    const guardCol = world.createCollider(guardDesc, bladeBody);
    colliderRegistry.set(guardCol.handle, {
      kind: 'crossguard',
      fighterId,
      weaponPreset: preset,
    });
    rig.bladeColliders.push(guardCol);

    // 3. Hilt & pommel collider
    const hiltDesc = rapier.ColliderDesc.cylinder(spec.hiltLength * 0.5, 0.018)
      .setTranslation(0, -spec.hiltLength * 0.15, 0)
      .setMass(totalMass * 0.15)
      .setFriction(0.5)
      .setRestitution(0.15)
      .setCollisionGroups(weaponGroups);

    const hiltCol = world.createCollider(hiltDesc, bladeBody);
    colliderRegistry.set(hiltCol.handle, {
      kind: 'hilt',
      fighterId,
      weaponPreset: preset,
    });
    rig.bladeColliders.push(hiltCol);
  }

  // Dominant hand attached via firm fixed joint (disarmable); off-hand uses compliant PD spring-damper
  // (NEVER weld both hands rigidly to avoid closed kinematic chain solver jitter!)
  const identity = { x: 0, y: 0, z: 0, w: 1 };
  const jointData = rapier.JointData.fixed(
    grip.offset,
    grip.quat,
    grip.weaponAnchor,
    identity,
  );
  const handJoint = world.createImpulseJoint(jointData, handR, bladeBody, true);
  handJoint.setContactsEnabled(false);
  rig.handJoint = handJoint;

  // Optional Steel Buckler Shield (0.35 m diameter) on Left Hand
  if (spec.hasShield && spec.shieldRadius) {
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
      0.024,
    )
      .setMass((spec.shieldMass ?? 1.25) * effectiveMassScale)
      .setFriction(0.32)
      .setRestitution(0.35)
      .setCollisionGroups(weaponGroups)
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
 * on bladeBody, giving authentic two-handed leverage & rotational stability without closed-chain
 * rigid weld explosions. Automatically releases if disarmed or stretched beyond breakDistance.
 */
export function applyTwoHandedOffhandGrip(
  rig: EquippedWeaponRig,
  handL: RAPIER.RigidBody,
  dt: number,
): boolean {
  if (!rig.spec.isTwoHanded || !rig.offhandGripActive || rig.disarmed || !rig.bladeBody) {
    return false;
  }

  const bladeBody = rig.bladeBody;
  const bPos = bladeBody.translation();
  const bRot = bladeBody.rotation();
  const bQuat: Quat = { x: bRot.x, y: bRot.y, z: bRot.z, w: bRot.w };

  const localAnchor: Vec3 = {
    x: 0,
    y: rig.spec.offhandAnchorY ?? -0.16,
    z: 0,
  };
  const worldOffset = rotateVec3ByQuat(localAnchor, bQuat);
  const anchorPos = addVec3(bPos, worldOffset);

  const handPos = handL.translation();
  const posErr = subVec3(anchorPos, handPos);
  const dist = lenVec3(posErr);

  // Automatic grip break if off-hand is forcefully wrenched past break distance
  const breakDist = rig.spec.isPolearm ? 0.72 : 0.55;
  if (dist > breakDist) {
    rig.offhandGripActive = false;
    return false;
  }

  const bLin = bladeBody.linvel();
  const bAng = bladeBody.angvel();
  const anchorVel = addVec3(bLin, crossVec3(bAng, worldOffset));
  const handVel = handL.linvel();
  const velErr = subVec3(anchorVel, handVel);

  const kp = rig.spec.isPolearm ? 380 : 420;
  const kd = rig.spec.isPolearm ? 26 : 24;
  const maxForce = rig.spec.isPolearm ? 68 : 65;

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

  // Equal and opposite impulses preserve momentum & create genuine two-handed lever torque on the weapon
  handL.applyImpulse({ x: ix, y: iy, z: iz }, true);
  bladeBody.applyImpulseAtPoint(
    { x: -ix, y: -iy, z: -iz },
    anchorPos,
    true,
  );
  return true;
}

/**
 * Physically disarms a fighter by removing the hand-weapon constraint, releasing off-hand grip,
 * expanding collision filters, and applying a knock-out impulse + spin to the loose weapon.
 */
export function triggerPhysicalDisarm(
  world: RAPIER.World,
  rig: EquippedWeaponRig,
  knockDirection: Vec3,
): boolean {
  if (rig.disarmed || !rig.bladeBody || !rig.handJoint) return false;

  world.removeImpulseJoint(rig.handJoint, true);
  rig.handJoint = null;
  rig.disarmed = true;
  rig.offhandGripActive = false;

  const disarmedGroups = getFighterWeaponCollisionGroups(rig.fighterId, true);
  for (const col of rig.bladeColliders) {
    col.setCollisionGroups(disarmedGroups);
  }

  rig.bladeBody.applyImpulse(
    {
      x: knockDirection.x * 3.5,
      y: Math.max(1.8, knockDirection.y * 2.5 + 2.2),
      z: knockDirection.z * 3.5,
    },
    true,
  );
  rig.bladeBody.applyTorqueImpulse(
    {
      x: (knockDirection.z || 0.6) * 0.65,
      y: 0.35,
      z: -(knockDirection.x || 0.6) * 0.65,
    },
    true,
  );

  return true;
}

/**
 * Fast, zero-leak in-place reset of equipped weapons & shields, including cleanly re-attaching
 * any weapon that was physically disarmed during the previous bout.
 */
export function resetEquipmentInPlace(
  rapier: typeof RAPIER,
  world: RAPIER.World,
  rig: EquippedWeaponRig,
  handR: RAPIER.RigidBody,
  handL: RAPIER.RigidBody,
): void {
  const zero = { x: 0, y: 0, z: 0 };
  const identity = { x: 0, y: 0, z: 0, w: 1 };
  rig.accumulatedStress = 0;
  rig.offhandGripActive = rig.spec.isTwoHanded;

  if (rig.bladeBody) {
    const grip = getGripFrame(rig.spec);
    const handPos = handR.translation();
    const handRot = handR.rotation();
    const handQuat: Quat = { x: handRot.x, y: handRot.y, z: handRot.z, w: handRot.w };

    const worldBladeQuat = mulQuat(handQuat, grip.quat);
    const worldGripPos = addVec3(handPos, rotateVec3ByQuat(grip.offset, handQuat));

    rig.bladeBody.setTranslation(worldGripPos, true);
    rig.bladeBody.setRotation(worldBladeQuat, true);
    rig.bladeBody.setLinvel(zero, true);
    rig.bladeBody.setAngvel(zero, true);
    rig.bladeBody.resetForces(true);
    rig.bladeBody.resetTorques(true);

    if (rig.disarmed || !rig.handJoint) {
      const jointData = rapier.JointData.fixed(
        grip.offset,
        grip.quat,
        grip.weaponAnchor,
        identity,
      );
      const handJoint = world.createImpulseJoint(jointData, handR, rig.bladeBody, true);
      handJoint.setContactsEnabled(false);
      rig.handJoint = handJoint;
      rig.disarmed = false;

      const heldGroups = getFighterWeaponCollisionGroups(rig.fighterId, false);
      for (const col of rig.bladeColliders) {
        col.setCollisionGroups(heldGroups);
      }
    }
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
