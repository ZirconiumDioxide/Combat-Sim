// Strict headless simulation interfaces (zero Three.js or DOM imports)

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export type FighterId = 'red' | 'blue';

export type BodyPartName =
  | 'pelvis'
  | 'torso'
  | 'head'
  | 'upperArmL'
  | 'lowerArmL'
  | 'handL'
  | 'upperArmR'
  | 'lowerArmR'
  | 'handR'
  | 'thighL'
  | 'shinL'
  | 'footL'
  | 'thighR'
  | 'shinR'
  | 'footR';

export type JointName =
  | 'spine'
  | 'neck'
  | 'shoulderL'
  | 'elbowL'
  | 'wristL'
  | 'shoulderR'
  | 'elbowR'
  | 'wristR'
  | 'hipL'
  | 'kneeL'
  | 'ankleL'
  | 'hipR'
  | 'kneeR'
  | 'ankleR';

export type WeaponPresetId =
  | 'arming_sword'
  | 'longsword'
  | 'spear'
  | 'sword_buckler'
  | 'mace'
  | 'unarmed';

export type RulesetId =
  | 'hema_blossfechten'
  | 'hema_harnischfechten'
  | 'unarmed_boxing'
  | 'ring_out';

export type ArenaId =
  | 'flat_duel'
  | 'pillars_obstacles'
  | 'elevated_ring'
  | 'interactive_props';

export type GuardPoseId =
  | 'vom_tag'
  | 'pflug'
  | 'alber'
  | 'ochs'
  | 'boxing_high'
  | 'parry_high';

export type ManualManeuverId =
  | 'overhead_cut'
  | 'thrust'
  | 'flat_slap'
  | 'high_force_shove'
  | 'parry_bind';

export interface BodyPartSpec {
  name: BodyPartName;
  mass: number;
  shape: 'capsule' | 'box' | 'sphere';
  halfHeight?: number;
  radius?: number;
  halfExtents?: Vec3;
  offsetFromPelvis: Vec3;
  damageMultiplier: number;
  defaultArmor: number;
}

export interface BodyConfig {
  height: number;
  totalMass: number;
  jointStiffnessScale: number;
  jointDampingScale: number;
  armorProfile: Partial<Record<BodyPartName, number>>;
}

export interface WeaponSpec {
  id: WeaponPresetId;
  label: string;
  mass: number;
  bladeLength: number;
  bladeWidth: number;
  bladeThickness: number;
  hiltLength: number;
  crossguardWidth: number;
  centerOfMassY: number;
  isBladed: boolean;
  isBluntWeapon?: boolean;
  armorPenetration?: number;
  isTwoHanded: boolean;
  isPolearm?: boolean;
  shaftLength?: number;
  spearheadLength?: number;
  offhandAnchorY?: number;
  hasShield: boolean;
  shieldRadius?: number;
  shieldMass?: number;
  shieldArmorRating?: number;
  optimalRange: number;
}

export interface EquipmentConfig {
  preset: WeaponPresetId;
  disarmThreshold: number;
}

export interface ArenaStaticBox {
  id: string;
  kind: 'floor' | 'pillar' | 'step' | 'platform' | 'platform_base';
  position: Vec3;
  halfExtents: Vec3;
  friction: number;
  restitution: number;
}

export interface ArenaDynamicProp {
  id: string;
  kind: 'crate' | 'barrel' | 'table';
  position: Vec3;
  halfExtents: Vec3;
  radius?: number;
  halfHeight?: number;
  mass: number;
  friction: number;
  restitution: number;
}

export interface ArenaConfig {
  id: ArenaId;
  name: string;
  description: string;
  floorY: number;
  playableHalfWidth: number;
  playableHalfDepth: number;
  ringOutYThreshold?: number;
  ringOutRadius?: number;
  spawnDistance: number;
  staticBoxes: ArenaStaticBox[];
  dynamicProps: ArenaDynamicProp[];
}

export type BoutPhase =
  | 'ACTIVE'
  | 'AFTERBLOW_WINDOW'
  | 'CLEAN_HIT'
  | 'DOUBLE_HIT'
  | 'KNOCKDOWN'
  | 'RING_OUT'
  | 'CLINCH_RESET';

export interface Ruleset {
  id: RulesetId;
  name: string;
  shortName: string;
  description: string;
  defaultArena: ArenaId;
  defaultLoadout: WeaponPresetId;
  forceUnarmed: boolean;
  armored: boolean;
  armorMap: Partial<Record<BodyPartName, number>>;
  cutLethality: number;
  thrustLethality: number;
  bluntLethality: number;
  afterblowEnabled: boolean;
  afterblowWindowSec: number;
  cleanHitScore: number;
  doubleHitPenalty: number;
  knockdownEnabled: boolean;
  ringOutEnabled: boolean;
  clinchResetEnabled: boolean;
  clinchDistance: number;
  clinchDurationSec: number;
  upperBodyOnly: boolean;
}

export type HitType =
  | 'CUT'
  | 'THRUST'
  | 'BLUNT'
  | 'FLAT_SLAP'
  | 'ARMOR_DEFLECT'
  | 'PARRY'
  | 'DISARM';

export interface CombatEvent {
  id: number;
  time: number;
  type: HitType;
  attacker: FighterId;
  defender: FighterId;
  bodyPart?: BodyPartName;
  position: Vec3;
  normal: Vec3;
  forceVector: Vec3;
  impactSpeed: number;
  edgeAlignment: number;
  axialAlignment: number;
  impulse: number;
  damage: number;
  label: string;
  heavy: boolean;
}

export interface JointTarget {
  eulerXYZ: Vec3;
  stiffness?: number;
  damping?: number;
}

export interface Action {
  moveVelocityXZ: Vec3;
  facingYaw: number;
  pelvisHeightOffset: number;
  torsoLeanPitch: number;
  torsoTwistYaw: number;
  jointTargets: Partial<Record<JointName, JointTarget>>;
  wristPitch?: number;
  wristRoll?: number;
  intentLabel: string;
  isAttacking: boolean;
  attackPhase: 'idle' | 'windup' | 'active' | 'recovery';
  guardPose: GuardPoseId;
}

export interface ProprioObservation {
  pelvisPos: Vec3;
  pelvisVel: Vec3;
  pelvisQuat: Quat;
  torsoUpY: number;
  facingYaw: number;
  hp: number;
  maxHp: number;
  stamina: number;
  staggerRemaining: number;
  stiffnessScale: number;
  weaponHeld: boolean;
  hasPrimaryWeapon: boolean;
  hasOffhandItem: boolean;
  weaponPos: Vec3 | null;
  weaponVel: Vec3 | null;
  bladeContactForce: Vec3;
  bladeContactMagnitude: number;
  jointAngles: Partial<Record<JointName, Vec3>>;
  groundedFeet: number;
}

export interface EntityObservation {
  opponentPelvisPos: Vec3;
  opponentPelvisVel: Vec3;
  opponentTorsoPos: Vec3;
  opponentHeadPos: Vec3;
  opponentWeaponPos: Vec3 | null;
  opponentWeaponVel: Vec3 | null;
  opponentIsAttacking: boolean;
  opponentAttackPhase: 'idle' | 'windup' | 'active' | 'recovery';
  opponentAlive: boolean;
  nearbyProps: Array<{ id: string; kind: string; pos: Vec3; vel: Vec3 }>;
}

export interface HeightmapObservation {
  origin: Vec3;
  yaw: number;
  gridSize: number;
  cellSpacing: number;
  heights: number[];
}

export interface Observation {
  fighterId: FighterId;
  timestamp: number;
  visualDelayMs: number;
  proprio: ProprioObservation;
  terrainHeightmap: HeightmapObservation;
  entities: EntityObservation;
  weaponPreset: WeaponPresetId;
  rulesetId: RulesetId;
  arenaBounds: { halfWidth: number; halfDepth: number; floorY: number };
}

export interface AgentController {
  readonly name: string;
  reset(): void;
  decide(obs: Observation, dt: number): Action;
}

export interface SimConfig {
  rulesetId: RulesetId;
  arenaId: ArenaId;
  redLoadout: WeaponPresetId;
  blueLoadout: WeaponPresetId;
  jointStiffnessScale: number;
  disarmThreshold: number;
  observationLatencyMs: number;
  seed: number;
  /** Optional physics substep rate in Hz (default 240 for headless RL/tests; 360 for live interactive rendering) */
  physicsHz?: number;
  floorFrictionOverride?: number;
  weaponMassScale?: number;
}

export interface BodyTransformSnapshot {
  id: string;
  kind:
    | 'limb'
    | 'weapon_blade'
    | 'weapon_shield'
    | 'arena_static'
    | 'arena_prop';
  fighterId?: FighterId;
  partName?: BodyPartName;
  weaponPreset?: WeaponPresetId;
  propKind?: 'crate' | 'barrel' | 'table';
  armorRating?: number;
  position: Vec3;
  rotation: Quat;
  linvel: Vec3;
  angvel?: Vec3;
  halfExtents?: Vec3;
  radius?: number;
  halfHeight?: number;
  bladeLength?: number;
  hiltLength?: number;
  crossguardWidth?: number;
  disarmed?: boolean;
}

export interface FighterStatusSnapshot {
  id: FighterId;
  hp: number;
  maxHp: number;
  score: number;
  weaponHeld: boolean;
  hasOffhandItem?: boolean;
  offhandGripActive?: boolean;
  weaponPreset: WeaponPresetId;
  staggerRemaining: number;
  stiffnessScale: number;
  isKnockedDown: boolean;
  intentLabel: string;
  guardPose: GuardPoseId;
  attackPhase: 'idle' | 'windup' | 'active' | 'recovery';
  pelvisPos: Vec3;
  headPos: Vec3;
}

export interface WorldSnapshot {
  simTime: number;
  stepCount: number;
  boutPhase: BoutPhase;
  boutBannerText: string;
  afterblowRemaining: number;
  clinchDuration: number;
  roundNumber: number;
  red: FighterStatusSnapshot;
  blue: FighterStatusSnapshot;
  bodies: BodyTransformSnapshot[];
  recentEvents: CombatEvent[];
  activeForceVectors: Array<{
    origin: Vec3;
    vector: Vec3;
    kind: 'parry' | 'hit' | 'disarm';
    ttl: number;
  }>;
  redHeightmap: HeightmapObservation | null;
  jointDebugLines: Array<{ from: Vec3; to: Vec3; fighterId: FighterId }>;
  armoredVisuals: boolean;
}
