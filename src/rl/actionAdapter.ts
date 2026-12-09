// Smooth continuous biomechanical ActionAdapter (14 continuous outputs in [-1, 1])
// ZERO hardcoded martial arts macros — guards, cuts, thrusts, edge rotation & parries must emerge!

import { angleWrap, clamp } from '../sim/math';
import type { Action, Observation } from '../sim/types';

export const ACTION_DIM = 14;

// Continuous action indices:
//  0: forwardVel          [-1, 1] -> [-1.8, +2.4] m/s
//  1: strafeVel           [-1, 1] -> [-1.7, +1.7] m/s
//  2: turnRate            [-1, 1] -> [-2.6, +2.6] rad/s offset around opponent line
//  3: crouchOrLunge       [-1, 1] -> [-0.14, +0.06] m pelvis height offset
//  4: torsoLean           [-1, 1] -> [-0.18, +0.34] rad pitch
//  5: torsoTwist          [-1, 1] -> [-0.65, +0.65] rad yaw
//  6: shoulderPitch       [-1, 1] -> [-2.35, +0.15] rad (high overhead <-> low hanging)
//  7: shoulderYaw         [-1, 1] -> [-0.65, +0.85] rad (wide <-> cross-body)
//  8: shoulderRoll        [-1, 1] -> [-0.75, +0.75] rad (diagonal cut plane)
//  9: elbowFlex           [-1, 1] -> [-2.15, -0.08] rad (folded <-> extended thrust/cut)
// 10: wristPitch          [-1, 1] -> [-0.45, +1.35] rad (high guard <-> horizontal point)
// 11: wristRoll           [-1, 1] -> [-1.45, +1.45] rad (true edge vs flat rotation!)
// 12: offhandExtension    [-1, 1] -> [-1.85, -0.25] rad shoulderL pitch + elbow extension
// 13: offhandStrikeBrace  [-1, 1] -> lateral/extension control for boxing jabs & buckler guards

export class ActionAdapter {
  public readonly dim = ACTION_DIM;
  public alpha: number;
  /** Progressive DoF unlocking [0.0 -> 1.0]: scales lower-body crouch/lunge & torso athleticism. */
  public fullBodyUnlock: number;
  private smoothed = new Float32Array(ACTION_DIM);
  private prevSmoothed = new Float32Array(ACTION_DIM);
  private initialized = false;
  public lastActionEnergy = 0;

  constructor(smoothingAlpha = 0.65, fullBodyUnlock = 1.0) {
    this.alpha = clamp(smoothingAlpha, 0, 0.92);
    this.fullBodyUnlock = clamp(fullBodyUnlock, 0, 1);
  }

  public setFullBodyUnlock(unlock: number): void {
    this.fullBodyUnlock = clamp(unlock, 0, 1);
  }

  public reset(): void {
    this.smoothed.fill(0);
    this.prevSmoothed.fill(0);
    this.initialized = false;
    this.lastActionEnergy = 0;
  }

  public getSmoothedSnapshot(): Float32Array {
    return this.smoothed;
  }

  /**
   * Apply autoregressive smoothing a_hat_t = (1 - alpha) * a_t + alpha * a_hat_{t-1}
   * and translate raw continuous outputs into biomechanical joint targets & footwork velocity.
   */
  public decode(rawActions: Float32Array, obs: Observation, dt: number): Action {
    const a = this.alpha;
    const oneMinusA = 1 - a;

    let energySum = 0;
    let deltaSum = 0;

    for (let i = 0; i < ACTION_DIM; i++) {
      const clamped = clamp(Number.isFinite(rawActions[i]) ? rawActions[i] : 0, -1, 1);
      this.prevSmoothed[i] = this.smoothed[i];
      if (!this.initialized) {
        this.smoothed[i] = clamped;
      } else {
        this.smoothed[i] = oneMinusA * clamped + a * this.smoothed[i];
      }
      const s = this.smoothed[i];
      const ds = s - this.prevSmoothed[i];
      energySum += s * s;
      deltaSum += ds * ds;
    }
    this.initialized = true;
    // Smoothness + torque energy metric for Won et al. style -r_energy penalty
    this.lastActionEnergy = energySum / ACTION_DIM + deltaSum * 2.5;

    const s = this.smoothed;
    const unlock = clamp(this.fullBodyUnlock, 0, 1);

    // 1. Locomotion & facing (centered gently around current yaw with continuous turnRate)
    const curYaw = obs.proprio.facingYaw;
    const facingYaw = angleWrap(curYaw + s[2] * 2.8 * dt);
    const sinY = Math.sin(facingYaw);
    const cosY = Math.cos(facingYaw);

    const forwardSpeed = s[0] >= 0 ? s[0] * 2.35 : s[0] * 1.75;
    const strafeSpeed = s[1] * 1.65;

    // Forward = (+sinY, +cosY), Left = (+cosY, -sinY)
    const vx = sinY * forwardSpeed + cosY * strafeSpeed;
    const vz = cosY * forwardSpeed - sinY * strafeSpeed;

    // Progressive DoF Unlock (Heess et al. 2017): smoothly scales crouch/lunge depth & torso lean/twist
    const crouchScale = 0.2 + 0.8 * unlock;
    const leanScale = 0.28 + 0.72 * unlock;
    const twistScale = 0.4 + 0.6 * unlock;
    const pelvisHeightOffset = -0.02 - 0.04 * unlock + s[3] * (0.14 * crouchScale);
    const torsoLeanPitch = 0.06 + s[4] * (0.28 * leanScale);
    const torsoTwistYaw = s[5] * (0.65 * twistScale);

    // 2. Continuous primary arm & weapon orientation (NO discrete guard/attack macros)
    const shoulderPitch = -1.1 + s[6] * 1.25; // [-2.35, +0.15]
    const shoulderYaw = 0.1 + s[7] * 0.72; // [-0.62, +0.82]
    const shoulderRoll = s[8] * 0.72; // [-0.72, +0.72]
    const elbowFlex = -1.12 + s[9] * 1.02; // [-2.14, -0.10]
    const wristPitch = clamp(0.18 + s[10] * 0.67, -0.85, 0.85); // [-0.85, +0.85]
    const wristRoll = clamp(s[11] * 1.3, -1.3, 1.3); // [-1.3, +1.3] controls true edge vs flat!

    // 3. Continuous secondary / off-hand arm control (boxing jab, buckler guard, balance)
    const offShoulderPitch = -1.05 + s[12] * 0.8;
    const offShoulderYaw = -0.15 + s[13] * 0.55;
    const offShoulderRoll = 0.18 - s[13] * 0.28;
    const offElbowFlex = -1.1 + s[13] * 0.95; // [-2.05, -0.15]

    // Infer whether limb velocity is high purely for telemetry display (NOT affecting physics)
    const armDelta =
      Math.abs(s[6] - this.prevSmoothed[6]) +
      Math.abs(s[9] - this.prevSmoothed[9]) +
      Math.abs(s[13] - this.prevSmoothed[13]);
    const isAttacking = armDelta > 0.085;

    return {
      moveVelocityXZ: { x: vx, y: 0, z: vz },
      facingYaw,
      pelvisHeightOffset,
      torsoLeanPitch,
      torsoTwistYaw,
      jointTargets: {
        shoulderR: {
          eulerXYZ: { x: shoulderPitch, y: shoulderYaw, z: shoulderRoll },
          stiffness: 240,
          damping: 13,
        },
        elbowR: {
          eulerXYZ: { x: elbowFlex, y: 0, z: 0 },
          stiffness: 175,
          damping: 10,
        },
        wristR: {
          eulerXYZ: { x: wristPitch, y: 0, z: wristRoll },
          stiffness: 135,
          damping: 8,
        },
        shoulderL: {
          eulerXYZ: { x: offShoulderPitch, y: offShoulderYaw, z: offShoulderRoll },
          stiffness: 190,
          damping: 11,
        },
        elbowL: {
          eulerXYZ: { x: offElbowFlex, y: 0, z: 0 },
          stiffness: 150,
          damping: 9,
        },
        wristL: {
          eulerXYZ: { x: 0.1, y: 0, z: 0 },
          stiffness: 75,
          damping: 6,
        },
      },
      wristPitch,
      wristRoll,
      intentLabel: 'Neural Policy',
      isAttacking,
      attackPhase: isAttacking ? 'active' : 'idle',
      guardPose: 'pflug',
    };
  }
}
