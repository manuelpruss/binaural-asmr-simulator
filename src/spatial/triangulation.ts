import type { HeadPose, Quat, TriangulationResult, Vec3 } from '../types/simulator';

export const EAR_OFFSET_X = 0.6;
export const SCENE_TO_METERS = 0.15;

const SPEED_OF_SOUND = 343;
const D_REF = 0.15;
const D_MIN = 0.06;
const ROLLOFF = 1.6;
const MAX_ITD_SEC = 0.0012;
const LPF_OPEN_HZ = 18000;
const LPF_SHADOW_HZ = 1400;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeQuat(q: Quat): Quat {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (len < 1e-8) {
    return [0, 0, 0, 1];
  }
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

export function rotateVecByQuat(v: Vec3, q: Quat): Vec3 {
  const [qx, qy, qz, qw] = normalizeQuat(q);
  const [vx, vy, vz] = v;

  // t = 2 * cross(q_xyz, v)
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);

  // v' = v + qw * t + cross(q_xyz, t)
  const cx = qy * tz - qz * ty;
  const cy = qz * tx - qx * tz;
  const cz = qx * ty - qy * tx;

  return [
    vx + qw * tx + cx,
    vy + qw * ty + cy,
    vz + qw * tz + cz,
  ];
}

function addVec3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function distVec3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function dotVec3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Computes real-time 3D dual-ear triangulation parameters for a sound source
 * relative to a movable/rotatable 3D head.
 *
 * Coordinate system: Right-handed Three.js (+Y up, +X right, -X left, -Z forward).
 */
export function computeBinauralParams(
  headPose: HeadPose,
  trackPos: Vec3,
): TriangulationResult {
  const { position: headPos, quaternion: headQuat } = headPose;

  const leftOffset = rotateVecByQuat([-EAR_OFFSET_X, 0, 0], headQuat);
  const rightOffset = rotateVecByQuat([EAR_OFFSET_X, 0, 0], headQuat);

  const leftEarWorld = addVec3(headPos, leftOffset);
  const rightEarWorld = addVec3(headPos, rightOffset);

  const headForward = rotateVecByQuat([0, 0, -1], headQuat);
  const headRight = rotateVecByQuat([1, 0, 0], headQuat);
  const headUp = rotateVecByQuat([0, 1, 0], headQuat);

  const distanceLeft = distVec3(trackPos, leftEarWorld) * SCENE_TO_METERS;
  const distanceRight = distVec3(trackPos, rightEarWorld) * SCENE_TO_METERS;

  const attL = D_REF / (D_REF + ROLLOFF * Math.max(0, distanceLeft - D_MIN));
  const attR = D_REF / (D_REF + ROLLOFF * Math.max(0, distanceRight - D_MIN));

  const dx = trackPos[0] - headPos[0];
  const dy = trackPos[1] - headPos[1];
  const dz = trackPos[2] - headPos[2];
  const distCenter = Math.hypot(dx, dy, dz);

  let lateral = 0;
  let frontness = 1;
  let azimuthDeg = 0;
  let elevationDeg = 0;

  if (distCenter > 1e-6) {
    const dir: Vec3 = [dx / distCenter, dy / distCenter, dz / distCenter];
    lateral = clamp(dotVec3(dir, headRight), -1, 1);
    frontness = clamp(dotVec3(dir, headForward), -1, 1);
    const upness = clamp(dotVec3(dir, headUp), -1, 1);

    azimuthDeg = Math.atan2(lateral, frontness) * (180 / Math.PI);
    elevationDeg = Math.asin(upness) * (180 / Math.PI);
  }

  // Contralateral head-shadowing gain attenuation
  const shadowL = lateral > 0 ? 1 - 0.55 * lateral : 1;
  const shadowR = lateral < 0 ? 1 - 0.55 * -lateral : 1;

  const gainLeft = clamp(attL * shadowL, 0, 1.5);
  const gainRight = clamp(attR * shadowR, 0, 1.5);

  // Contralateral head-shadowing low-pass filter cutoff
  const lpfFreqLeft =
    lateral > 0
      ? LPF_OPEN_HZ * Math.pow(LPF_SHADOW_HZ / LPF_OPEN_HZ, lateral)
      : LPF_OPEN_HZ;
  const lpfFreqRight =
    lateral < 0
      ? LPF_OPEN_HZ * Math.pow(LPF_SHADOW_HZ / LPF_OPEN_HZ, -lateral)
      : LPF_OPEN_HZ;

  // Interaural Time Difference (ITD)
  const minD = Math.min(distanceLeft, distanceRight);
  const delayLeftSec = Math.min(
    MAX_ITD_SEC,
    Math.max(0, (distanceLeft - minD) / SPEED_OF_SOUND),
  );
  const delayRightSec = Math.min(
    MAX_ITD_SEC,
    Math.max(0, (distanceRight - minD) / SPEED_OF_SOUND),
  );

  // Front/Back pinna high-shelf attenuation
  const pinnaShelfDb = frontness < 0 ? frontness * 5.0 : 0;

  return {
    leftEarWorld,
    rightEarWorld,
    distanceLeft,
    distanceRight,
    gainLeft,
    gainRight,
    delayLeftSec,
    delayRightSec,
    lpfFreqLeft,
    lpfFreqRight,
    pinnaShelfDb,
    lateral,
    frontness,
    azimuthDeg,
    elevationDeg,
  };
}
