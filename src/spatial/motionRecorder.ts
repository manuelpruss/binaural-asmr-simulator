import type { MotionKeyframe, Vec3 } from '../types/simulator';

const MIN_SAMPLE_INTERVAL_SEC = 1 / 30;
const MIN_SAMPLE_DELTA = 0.005;

/**
 * Samples a 3D position keyframe, throttled to ~30 Hz or when spatial
 * movement exceeds 0.005 scene units. Returns a new array if sampled,
 * or the existing array reference if throttled.
 */
export function sampleKeyframe(
  keyframes: MotionKeyframe[],
  pos: Vec3,
  elapsedSec: number,
): MotionKeyframe[] {
  const safeTime = Math.max(0, elapsedSec);
  const clonedPos: Vec3 = [pos[0], pos[1], pos[2]];

  if (keyframes.length === 0) {
    return [{ t: safeTime, pos: clonedPos }];
  }

  const last = keyframes[keyframes.length - 1];
  const dt = safeTime - last.t;
  const dist = Math.hypot(
    clonedPos[0] - last.pos[0],
    clonedPos[1] - last.pos[1],
    clonedPos[2] - last.pos[2],
  );

  if (dt >= MIN_SAMPLE_INTERVAL_SEC || dist > MIN_SAMPLE_DELTA) {
    return [
      ...keyframes,
      {
        t: Math.max(last.t, safeTime),
        pos: clonedPos,
      },
    ];
  }

  return keyframes;
}

function lerpVec3(a: Vec3, b: Vec3, alpha: number): Vec3 {
  return [
    a[0] + (b[0] - a[0]) * alpha,
    a[1] + (b[1] - a[1]) * alpha,
    a[2] + (b[2] - a[2]) * alpha,
  ];
}

/**
 * Smoothly interpolates a 3D position along recorded keyframes at `timeSec`.
 */
export function interpolateMotion(
  keyframes: MotionKeyframe[],
  timeSec: number,
  durationSec: number,
  loop: boolean,
): Vec3 {
  if (keyframes.length === 0) {
    return [0, 0, 0];
  }
  if (keyframes.length === 1) {
    const p = keyframes[0].pos;
    return [p[0], p[1], p[2]];
  }

  const first = keyframes[0];
  const last = keyframes[keyframes.length - 1];
  const effectiveDuration = durationSec > 0 ? durationSec : last.t;

  if (effectiveDuration <= 0) {
    return [first.pos[0], first.pos[1], first.pos[2]];
  }

  const t = loop
    ? ((timeSec % effectiveDuration) + effectiveDuration) % effectiveDuration
    : Math.max(0, Math.min(effectiveDuration, timeSec));

  if (t <= first.t) {
    return [first.pos[0], first.pos[1], first.pos[2]];
  }

  if (t >= last.t) {
    if (loop && effectiveDuration > last.t) {
      const wrapSpan = effectiveDuration - last.t;
      const alpha = (t - last.t) / wrapSpan;
      return lerpVec3(last.pos, first.pos, alpha);
    }
    return [last.pos[0], last.pos[1], last.pos[2]];
  }

  // Binary search for surrounding keyframes [low, high]
  let low = 0;
  let high = keyframes.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (keyframes[mid].t <= t) {
      low = mid;
    } else {
      high = mid;
    }
  }

  const kfA = keyframes[low];
  const kfB = keyframes[high];
  const span = kfB.t - kfA.t;
  const alpha = span > 1e-9 ? (t - kfA.t) / span : 0;

  return lerpVec3(kfA.pos, kfB.pos, alpha);
}
