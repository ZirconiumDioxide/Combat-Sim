// Pure math helpers for headless 3D physics simulation (zero Three.js / DOM dependencies)

import type { Quat, Vec3 } from './types';

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function addVec3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function subVec3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scaleVec3(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function dotVec3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function crossVec3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function lenSqVec3(v: Vec3): number {
  return v.x * v.x + v.y * v.y + v.z * v.z;
}

export function lenVec3(v: Vec3): number {
  return Math.sqrt(lenSqVec3(v));
}

export function normalizeVec3(v: Vec3): Vec3 {
  const l = lenVec3(v);
  if (l < 1e-8) return { x: 0, y: 0, z: 0 };
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

export function clampMagVec3(v: Vec3, maxMag: number): Vec3 {
  const lSq = lenSqVec3(v);
  if (lSq <= maxMag * maxMag) return v;
  const s = maxMag / Math.sqrt(lSq);
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function distXZ(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz);
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function quatIdentity(): Quat {
  return { x: 0, y: 0, z: 0, w: 1 };
}

export function quatConjugate(q: Quat): Quat {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

export function quatNormalize(q: Quat): Quat {
  const l = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
  if (l < 1e-8) return { x: 0, y: 0, z: 0, w: 1 };
  return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l };
}

export function quatMultiply(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

export function rotateVec3ByQuat(v: Vec3, q: Quat): Vec3 {
  const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
  const ix = qw * v.x + qy * v.z - qz * v.y;
  const iy = qw * v.y + qz * v.x - qx * v.z;
  const iz = qw * v.z + qx * v.y - qy * v.x;
  const iw = -qx * v.x - qy * v.y - qz * v.z;
  return {
    x: ix * qw + iw * -qx + iy * -qz - iz * -qy,
    y: iy * qw + iw * -qy + iz * -qx - ix * -qz,
    z: iz * qw + iw * -qz + ix * -qy - iy * -qx,
  };
}

export function quatFromAxisAngle(axis: Vec3, angleRad: number): Quat {
  const n = normalizeVec3(axis);
  const half = angleRad * 0.5;
  const s = Math.sin(half);
  return { x: n.x * s, y: n.y * s, z: n.z * s, w: Math.cos(half) };
}

// XYZ intrinsic / extrinsic Euler (roll X, yaw Y, pitch Z) helper -> YXZ (yaw, pitch, roll)
export function quatFromEulerYXZ(yaw: number, pitch: number, roll: number): Quat {
  const qY = quatFromAxisAngle({ x: 0, y: 1, z: 0 }, yaw);
  const qX = quatFromAxisAngle({ x: 1, y: 0, z: 0 }, pitch);
  const qZ = quatFromAxisAngle({ x: 0, y: 0, z: 1 }, roll);
  return quatNormalize(quatMultiply(quatMultiply(qY, qX), qZ));
}

export function quatFromEulerXYZ(x: number, y: number, z: number): Quat {
  const cx = Math.cos(x * 0.5);
  const sx = Math.sin(x * 0.5);
  const cy = Math.cos(y * 0.5);
  const sy = Math.sin(y * 0.5);
  const cz = Math.cos(z * 0.5);
  const sz = Math.sin(z * 0.5);
  return {
    x: sx * cy * cz + cx * sy * sz,
    y: cx * sy * cz - sx * cy * sz,
    z: cx * cy * sz + sx * sy * cz,
    w: cx * cy * cz - sx * sy * sz,
  };
}

/**
 * Shortest-arc rotation vector (axis * angle in radians) from qCurrent to qTarget in world space.
 */
export function quatDeltaRotationVector(qCurrent: Quat, qTarget: Quat): Vec3 {
  let qErr = quatMultiply(qTarget, quatConjugate(qCurrent));
  if (qErr.w < 0) {
    qErr = { x: -qErr.x, y: -qErr.y, z: -qErr.z, w: -qErr.w };
  }
  const sinHalf = Math.sqrt(qErr.x * qErr.x + qErr.y * qErr.y + qErr.z * qErr.z);
  if (sinHalf < 1e-6) {
    return { x: 2 * qErr.x, y: 2 * qErr.y, z: 2 * qErr.z };
  }
  const angle = 2 * Math.atan2(sinHalf, qErr.w);
  const invSin = angle / sinHalf;
  return { x: qErr.x * invSin, y: qErr.y * invSin, z: qErr.z * invSin };
}

export function isFiniteVec3(v: Vec3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

export function isFiniteQuat(q: Quat): boolean {
  return (
    Number.isFinite(q.x) &&
    Number.isFinite(q.y) &&
    Number.isFinite(q.z) &&
    Number.isFinite(q.w)
  );
}

export function angleWrap(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}
