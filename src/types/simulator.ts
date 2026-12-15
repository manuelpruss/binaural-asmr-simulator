export type Vec3 = [number, number, number];

/** Quaternion in [x, y, z, w] order */
export type Quat = [number, number, number, number];

export type SoundPresetId =
  | 'fly'
  | 'rain'
  | 'brush'
  | 'tapping'
  | 'crinkle'
  | 'drone'
  | 'file';

export type InteractionMode = 'move-tracks' | 'move-head';

export type HeadSubMode = 'rotate' | 'translate';

export type ThemeMode = 'light' | 'dark';

export type AudioStatus = 'locked' | 'running';

export type MotionState = 'idle' | 'recording' | 'playing';

export interface MotionKeyframe {
  t: number;
  pos: Vec3;
}

export interface Track {
  id: string;
  name: string;
  preset: SoundPresetId;
  color: string;
  position: Vec3;
  volume: number;
  muted: boolean;
  solo: boolean;
  isPlaying: boolean;
  locked: boolean;
  motionState: MotionState;
  keyframes: MotionKeyframe[];
  motionDuration: number;
  motionLoop: boolean;
  customAudioName?: string;
}

export interface HeadPose {
  position: Vec3;
  quaternion: Quat;
}

export interface TriangulationResult {
  leftEarWorld: Vec3;
  rightEarWorld: Vec3;
  distanceLeft: number;
  distanceRight: number;
  gainLeft: number;
  gainRight: number;
  delayLeftSec: number;
  delayRightSec: number;
  lpfFreqLeft: number;
  lpfFreqRight: number;
  pinnaShelfDb: number;
  lateral: number;
  frontness: number;
  azimuthDeg: number;
  elevationDeg: number;
}

export interface SimulatorSnapshot {
  tracks: Track[];
  headPose: HeadPose;
  masterVolume: number;
  masterMuted: boolean;
}
