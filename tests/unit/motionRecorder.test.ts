import { describe, expect, it } from 'vitest';
import {
  interpolateMotion,
  sampleKeyframe,
} from '../../src/spatial/motionRecorder';
import type { MotionKeyframe } from '../../src/types/simulator';

describe('sampleKeyframe', () => {
  it('always records the first keyframe when array is empty', () => {
    const kfs = sampleKeyframe([], [1, 2, 3], 0);
    expect(kfs).toEqual([{ t: 0, pos: [1, 2, 3] }]);
  });

  it('throttles samples within 1/30s and spatial delta <= 0.005', () => {
    const initial: MotionKeyframe[] = [{ t: 0, pos: [0, 0, 0] }];
    const throttled = sampleKeyframe(initial, [0.001, 0, 0], 0.01);
    expect(throttled).toBe(initial);
    expect(throttled).toHaveLength(1);
  });

  it('records sample when time interval >= 1/30s even if position is unchanged', () => {
    const initial: MotionKeyframe[] = [{ t: 0, pos: [0, 0, 0] }];
    const next = sampleKeyframe(initial, [0, 0, 0], 0.04);
    expect(next).toHaveLength(2);
    expect(next[1]).toEqual({ t: 0.04, pos: [0, 0, 0] });
  });

  it('records sample when spatial delta > 0.005 even if time interval is small', () => {
    const initial: MotionKeyframe[] = [{ t: 0, pos: [0, 0, 0] }];
    const next = sampleKeyframe(initial, [0.02, 0, 0], 0.005);
    expect(next).toHaveLength(2);
    expect(next[1].pos).toEqual([0.02, 0, 0]);
  });
});

describe('interpolateMotion', () => {
  const path: MotionKeyframe[] = [
    { t: 0, pos: [0, 0, 0] },
    { t: 1, pos: [2, 4, -2] },
    { t: 2, pos: [4, 0, 0] },
  ];

  it('handles empty and single-keyframe arrays safely', () => {
    expect(interpolateMotion([], 0.5, 1, true)).toEqual([0, 0, 0]);
    expect(
      interpolateMotion([{ t: 0, pos: [1, -1, 2] }], 0.5, 1, false),
    ).toEqual([1, -1, 2]);
  });

  it('linearly interpolates between surrounding keyframes', () => {
    const mid1 = interpolateMotion(path, 0.5, 2, false);
    expect(mid1[0]).toBeCloseTo(1, 6);
    expect(mid1[1]).toBeCloseTo(2, 6);
    expect(mid1[2]).toBeCloseTo(-1, 6);

    const mid2 = interpolateMotion(path, 1.5, 2, false);
    expect(mid2[0]).toBeCloseTo(3, 6);
    expect(mid2[1]).toBeCloseTo(2, 6);
    expect(mid2[2]).toBeCloseTo(-1, 6);
  });

  it('clamps to start/end when loop is false', () => {
    expect(interpolateMotion(path, -1, 2, false)).toEqual([0, 0, 0]);
    expect(interpolateMotion(path, 5, 2, false)).toEqual([4, 0, 0]);
  });

  it('loops seamlessly when loop is true', () => {
    const wrapped = interpolateMotion(path, 2.5, 2, true);
    expect(wrapped[0]).toBeCloseTo(1, 6);
    expect(wrapped[1]).toBeCloseTo(2, 6);
    expect(wrapped[2]).toBeCloseTo(-1, 6);

    // When durationSec > last.t, interpolates smoothly back toward first keyframe
    const wrapTail = interpolateMotion(path, 2.5, 3, true);
    expect(wrapTail[0]).toBeCloseTo(2, 6);
    expect(wrapTail[1]).toBeCloseTo(0, 6);
    expect(wrapTail[2]).toBeCloseTo(0, 6);
  });
});
