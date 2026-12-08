// Collision group bitmasks and collider metadata registry for Rapier3D

import type { BodyPartName, FighterId, WeaponPresetId } from './types';

export const GROUP_ARENA = 1 << 0;
export const GROUP_PROPS = 1 << 1;
export const GROUP_RED_BODY = 1 << 2;
export const GROUP_RED_WEAPON = 1 << 3;
export const GROUP_BLUE_BODY = 1 << 4;
export const GROUP_BLUE_WEAPON = 1 << 5;
export const GROUP_ALL = 0xffff;

/**
 * Pack 16-bit membership mask and 16-bit filter mask into Rapier's 32-bit interaction group.
 */
export function makeCollisionGroups(membership: number, filter: number): number {
  return (((membership & 0xffff) << 16) | (filter & 0xffff)) >>> 0;
}

export function getFighterBodyCollisionGroups(fighterId: FighterId): number {
  if (fighterId === 'red') {
    // Collides with arena, props, blue body, blue weapon (NEVER self limbs or held self weapon)
    return makeCollisionGroups(
      GROUP_RED_BODY,
      GROUP_ARENA | GROUP_PROPS | GROUP_BLUE_BODY | GROUP_BLUE_WEAPON,
    );
  }
  return makeCollisionGroups(
    GROUP_BLUE_BODY,
    GROUP_ARENA | GROUP_PROPS | GROUP_RED_BODY | GROUP_RED_WEAPON,
  );
}

export function getFighterWeaponCollisionGroups(
  fighterId: FighterId,
  disarmed = false,
): number {
  if (fighterId === 'red') {
    const filter = disarmed
      ? GROUP_ARENA | GROUP_PROPS | GROUP_RED_BODY | GROUP_BLUE_BODY | GROUP_BLUE_WEAPON
      : GROUP_ARENA | GROUP_PROPS | GROUP_BLUE_BODY | GROUP_BLUE_WEAPON;
    return makeCollisionGroups(GROUP_RED_WEAPON, filter);
  }
  const filter = disarmed
    ? GROUP_ARENA | GROUP_PROPS | GROUP_BLUE_BODY | GROUP_RED_BODY | GROUP_RED_WEAPON
    : GROUP_ARENA | GROUP_PROPS | GROUP_RED_BODY | GROUP_RED_WEAPON;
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
