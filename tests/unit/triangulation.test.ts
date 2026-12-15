import { describe, expect, it } from 'vitest';
import {
  EAR_OFFSET_X,
  SCENE_TO_METERS,
  computeBinauralParams,
} from '../../src/spatial/triangulation';
import type { HeadPose } from '../../src/types/simulator';

const DEFAULT_HEAD: HeadPose = {
  position: [0, 0, 0],
  quaternion: [0, 0, 0, 1],
};

describe('computeBinauralParams', () => {
  it('computes default world ear positions using EAR_OFFSET_X', () => {
    const res = computeBinauralParams(DEFAULT_HEAD, [0, 0, -2]);
    expect(res.leftEarWorld).toEqual([-EAR_OFFSET_X, 0, 0]);
    expect(res.rightEarWorld).toEqual([EAR_OFFSET_X, 0, 0]);
    expect(SCENE_TO_METERS).toBe(0.15);
  });

  it('produces symmetric L/R values when track is directly in front', () => {
    const res = computeBinauralParams(DEFAULT_HEAD, [0, 0, -2]);
    expect(res.distanceLeft).toBeCloseTo(res.distanceRight, 6);
    expect(res.gainLeft).toBeCloseTo(res.gainRight, 6);
    expect(res.delayLeftSec).toBe(0);
    expect(res.delayRightSec).toBe(0);
    expect(res.lpfFreqLeft).toBeCloseTo(18000, 3);
    expect(res.lpfFreqRight).toBeCloseTo(18000, 3);
    expect(res.lateral).toBeCloseTo(0, 6);
    expect(res.frontness).toBeCloseTo(1, 6);
    expect(res.azimuthDeg).toBeCloseTo(0, 4);
    expect(res.pinnaShelfDb).toBe(0);
  });

  it('applies negative pinna high-shelf attenuation when track is behind head', () => {
    const res = computeBinauralParams(DEFAULT_HEAD, [0, 0, 2]);
    expect(res.distanceLeft).toBeCloseTo(res.distanceRight, 6);
    expect(res.gainLeft).toBeCloseTo(res.gainRight, 6);
    expect(res.frontness).toBeCloseTo(-1, 6);
    expect(res.pinnaShelfDb).toBeCloseTo(-5, 4);
  });

  it('favors left ear in ILD, ITD, and LPF when track is on the left (-X)', () => {
    const res = computeBinauralParams(DEFAULT_HEAD, [-2, 0, 0]);
    expect(res.distanceLeft).toBeLessThan(res.distanceRight);
    expect(res.gainLeft).toBeGreaterThan(res.gainRight);
    expect(res.delayLeftSec).toBeLessThan(res.delayRightSec);
    expect(res.lpfFreqLeft).toBeGreaterThan(res.lpfFreqRight);
    expect(res.lateral).toBeCloseTo(-1, 6);
    expect(res.azimuthDeg).toBeCloseTo(-90, 4);
  });

  it('favors right ear in ILD, ITD, and LPF when track is on the right (+X)', () => {
    const res = computeBinauralParams(DEFAULT_HEAD, [2, 0, 0]);
    expect(res.distanceRight).toBeLessThan(res.distanceLeft);
    expect(res.gainRight).toBeGreaterThan(res.gainLeft);
    expect(res.delayRightSec).toBeLessThan(res.delayLeftSec);
    expect(res.lpfFreqRight).toBeGreaterThan(res.lpfFreqLeft);
    expect(res.lateral).toBeCloseTo(1, 6);
    expect(res.azimuthDeg).toBeCloseTo(90, 4);
  });

  it('shifts L/R balance accurately when head rotates in yaw', () => {
    const s = Math.sin(Math.PI / 4);
    const c = Math.cos(Math.PI / 4);
    // +90 deg yaw around +Y: head's right ear (+X) rotates to -Z
    const headTurnedLeft: HeadPose = {
      position: [0, 0, 0],
      quaternion: [0, s, 0, c],
    };
    const resRightEar = computeBinauralParams(headTurnedLeft, [0, 0, -2]);
    expect(resRightEar.lateral).toBeCloseTo(1, 5);
    expect(resRightEar.gainRight).toBeGreaterThan(resRightEar.gainLeft);
    expect(resRightEar.delayRightSec).toBeLessThan(resRightEar.delayLeftSec);

    // -90 deg yaw around +Y: head's left ear (-X) rotates to -Z
    const headTurnedRight: HeadPose = {
      position: [0, 0, 0],
      quaternion: [0, -s, 0, c],
    };
    const resLeftEar = computeBinauralParams(headTurnedRight, [0, 0, -2]);
    expect(resLeftEar.lateral).toBeCloseTo(-1, 5);
    expect(resLeftEar.gainLeft).toBeGreaterThan(resLeftEar.gainRight);
    expect(resLeftEar.delayLeftSec).toBeLessThan(resLeftEar.delayRightSec);
  });

  it('accounts for head translation in world ear coordinates', () => {
    const translatedHead: HeadPose = {
      position: [1.5, 0.5, 0],
      quaternion: [0, 0, 0, 1],
    };
    const res = computeBinauralParams(translatedHead, [1.5, 0.5, -1.5]);
    expect(res.leftEarWorld[0]).toBeCloseTo(1.5 - EAR_OFFSET_X, 6);
    expect(res.rightEarWorld[0]).toBeCloseTo(1.5 + EAR_OFFSET_X, 6);
    expect(res.gainLeft).toBeCloseTo(res.gainRight, 6);
    expect(res.lateral).toBeCloseTo(0, 6);
  });

  it('handles coincident track and head positions without NaN and computes elevation', () => {
    const coincident = computeBinauralParams(DEFAULT_HEAD, [0, 0, 0]);
    expect(Number.isFinite(coincident.gainLeft)).toBe(true);
    expect(Number.isFinite(coincident.gainRight)).toBe(true);
    expect(coincident.gainLeft).toBeCloseTo(coincident.gainRight, 6);

    const overhead = computeBinauralParams(DEFAULT_HEAD, [0, 2, 0]);
    expect(overhead.elevationDeg).toBeCloseTo(90, 4);
  });
});
