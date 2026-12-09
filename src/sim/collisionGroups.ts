// Collision group bitmasks and collider metadata registry for Rapier3D
// Splits fighter bodies into CORE (torso, head, pelvis, legs) vs ARM (upperArm, lowerArm, hand)
// so a fighter's own held blade physically collides with their own CORE (preventing self-clipping)
// while ignoring their own ARM (so gripping never jams).

import type { BodyPartName, FighterId, WeaponPresetId } from './types';

export const GROUP_ARENA = 1 << 0;
export const GROUP_PROPS = 1 << 1;
export const GROUP_RED_CORE = 1 << 2;
export const GROUP_RED_ARM = 1 << 3;
export const GROUP_RED_WEAPON = 1 << 4;
export const GROUP_BLUE_CORE = 1 << 5;
export const GROUP_BLUE_ARM = 1 << 6;
export const GROUP_BLUE_WEAPON = 1 << 7;

export const GROUP_RED_BODY = GROUP_RED_CORE | GROUP_RED_ARM;
export const GROUP_BLUE_BODY = GROUP_BLUE_CORE | GROUP_BLUE_ARM;
export const GROUP_ALL = 0xffff;

const ARM_PARTS: ReadonlySet<BodyPartName> = new Set<BodyPartName>([
  'upperArmL',
  'lowerArmL',
  'handL',
  'upperArmR',
  'lowerArmR',
  'handR',
]);

export function isArmBodyPart(partName?: BodyPartName): boolean {
  return partName !== undefined && ARM_PARTS.has(partName);
}

/**
 * Pack 16-bit membership mask and 16-bit filter mask into Rapier's 32-bit interaction group.
 */
export function makeCollisionGroups(membership: number, filter: number): number {
  return (((membership & 0xffff) << 16) | (filter & 0xffff)) >>> 0;
}

export function getFighterBodyCollisionGroups(
  fighterId: FighterId,
  partName?: BodyPartName,
): number {
  const isArm = isArmBodyPart(partName);
  if (fighterId === 'red') {
    if (isArm) {
      // Arms ignore own body & own held weapon so gripping/guards never jam
      return makeCollisionGroups(
        GROUP_RED_ARM,
        GROUP_ARENA | GROUP_PROPS | GROUP_BLUE_CORE | GROUP_BLUE_ARM | GROUP_BLUE_WEAPON,
      );
    }
    // Core (pelvis, torso, head, legs) collides with own held weapon blade to prevent own-body clipping
    return makeCollisionGroups(
      GROUP_RED_CORE,
      GROUP_ARENA |
        GROUP_PROPS |
        GROUP_BLUE_CORE |
        GROUP_BLUE_ARM |
        GROUP_BLUE_WEAPON |
        GROUP_RED_WEAPON,
    );
  }

  if (isArm) {
    return makeCollisionGroups(
      GROUP_BLUE_ARM,
      GROUP_ARENA | GROUP_PROPS | GROUP_RED_CORE | GROUP_RED_ARM | GROUP_RED_WEAPON,
    );
  }
  return makeCollisionGroups(
    GROUP_BLUE_CORE,
    GROUP_ARENA |
      GROUP_PROPS |
      GROUP_RED_CORE |
      GROUP_RED_ARM |
      GROUP_RED_WEAPON |
      GROUP_BLUE_WEAPON,
  );
}

/**
 * Weapon collision groups.
 * - Held primary blades (`collideWithOwnCore = true`) collide with own CORE (torso/head/pelvis/legs)
 *   to block blade-through-own-torso clipping while ignoring own ARM.
 * - Hilts, crossguards, shields, and boxing gloves ignore own CORE so close guards never jam.
 * - Disarmed loose weapons collide with all fighters & arena geometry.
 */
export function getFighterWeaponCollisionGroups(
  fighterId: FighterId,
  disarmed = false,
  collideWithOwnCore = false,
): number {
  if (fighterId === 'red') {
    const filter = disarmed
      ? GROUP_ARENA |
        GROUP_PROPS |
        GROUP_RED_CORE |
        GROUP_RED_ARM |
        GROUP_BLUE_CORE |
        GROUP_BLUE_ARM |
        GROUP_BLUE_WEAPON
      : GROUP_ARENA |
        GROUP_PROPS |
        GROUP_BLUE_CORE |
        GROUP_BLUE_ARM |
        GROUP_BLUE_WEAPON |
        (collideWithOwnCore ? GROUP_RED_CORE : 0);
    return makeCollisionGroups(GROUP_RED_WEAPON, filter);
  }

  const filter = disarmed
    ? GROUP_ARENA |
      GROUP_PROPS |
      GROUP_BLUE_CORE |
      GROUP_BLUE_ARM |
      GROUP_RED_CORE |
      GROUP_RED_ARM |
      GROUP_RED_WEAPON
    : GROUP_ARENA |
      GROUP_PROPS |
      GROUP_RED_CORE |
      GROUP_RED_ARM |
      GROUP_RED_WEAPON |
      (collideWithOwnCore ? GROUP_BLUE_CORE : 0);
  return makeCollisionGroups(GROUP_BLUE_WEAPON, filter);
}

export function getArenaCollisionGroups(): number {
  return makeCollisionGroups(GROUP_ARENA, GROUP_ALL);
}

export function getPropCollisionGroups(): number {
  return makeCollisionGroups(GROUP_PROPS, GROUP_ALL);
}

export interface ColliderMeta {
  kind:
    | 'limb'
    | 'blade'
    | 'spearhead'
    | 'macehead'
    | 'shaft'
    | 'crossguard'
    | 'hilt'
    | 'shield'
    | 'fist'
    | 'arena'
    | 'prop';
  fighterId?: FighterId;
  bodyPart?: BodyPartName;
  weaponPreset?: WeaponPresetId;
  propId?: string;
}
