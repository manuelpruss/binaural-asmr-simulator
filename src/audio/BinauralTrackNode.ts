import { computeBinauralParams } from '../spatial/triangulation';
import type {
  HeadPose,
  Quat,
  SoundPresetId,
  TriangulationResult,
  Vec3,
} from '../types/simulator';
import {
  createProceduralSource,
  type ProceduralSourceHandle,
} from './ProceduralSounds';

const RAMP_TIME_CONSTANT = 0.015;

function sanitizeVec3(v: Vec3): Vec3 {
  return [
    Number.isFinite(v[0]) ? v[0] : 0,
    Number.isFinite(v[1]) ? v[1] : 0,
    Number.isFinite(v[2]) ? v[2] : 0,
  ];
}

function sanitizeQuat(q: Quat): Quat {
  if (
    Number.isFinite(q[0]) &&
    Number.isFinite(q[1]) &&
    Number.isFinite(q[2]) &&
    Number.isFinite(q[3])
  ) {
    return q;
  }
  return [0, 0, 0, 1];
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function safeDisconnect(node: AudioNode): void {
  try {
    node.disconnect();
  } catch {
    // Already disconnected
  }
}

export class BinauralTrackNode {
  public readonly trackId: string;
  private readonly ctx: AudioContext;

  public readonly pinnaFilter: BiquadFilterNode;
  public readonly lpfL: BiquadFilterNode;
  public readonly lpfR: BiquadFilterNode;
  public readonly delayL: DelayNode;
  public readonly delayR: DelayNode;
  public readonly gainL: GainNode;
  public readonly gainR: GainNode;
  public readonly merger: ChannelMergerNode;
  public readonly trackMixGain: GainNode;

  private preset: SoundPresetId;
  private customBuffer?: AudioBuffer;
  private sourceHandle: ProceduralSourceHandle | null = null;
  private isPlaying = false;
  private disposed = false;

  constructor(
    ctx: AudioContext,
    masterBus: AudioNode,
    trackId: string,
    preset: SoundPresetId,
    customBuffer?: AudioBuffer,
  ) {
    this.ctx = ctx;
    this.trackId = trackId;
    this.preset = preset;
    this.customBuffer = customBuffer;

    this.pinnaFilter = ctx.createBiquadFilter();
    this.pinnaFilter.type = 'highshelf';
    this.pinnaFilter.frequency.value = 5500;
    this.pinnaFilter.gain.value = 0;

    this.lpfL = ctx.createBiquadFilter();
    this.lpfL.type = 'lowpass';
    this.lpfL.frequency.value = 18000;
    this.lpfL.Q.value = 0.707;

    this.lpfR = ctx.createBiquadFilter();
    this.lpfR.type = 'lowpass';
    this.lpfR.frequency.value = 18000;
    this.lpfR.Q.value = 0.707;

    this.delayL = ctx.createDelay(0.05);
    this.delayL.delayTime.value = 0;

    this.delayR = ctx.createDelay(0.05);
    this.delayR.delayTime.value = 0;

    this.gainL = ctx.createGain();
    this.gainL.gain.value = 1;

    this.gainR = ctx.createGain();
    this.gainR.gain.value = 1;

    this.merger = ctx.createChannelMerger(2);

    this.trackMixGain = ctx.createGain();
    this.trackMixGain.gain.value = 0;

    // Wire graph:
    // Pinna HighShelf -> (LPF L -> Delay L -> Gain L, LPF R -> Delay R -> Gain R)
    // -> ChannelMerger(2) -> TrackMixGain -> MasterBus
    this.pinnaFilter.connect(this.lpfL);
    this.lpfL.connect(this.delayL);
    this.delayL.connect(this.gainL);
    this.gainL.connect(this.merger, 0, 0);

    this.pinnaFilter.connect(this.lpfR);
    this.lpfR.connect(this.delayR);
    this.delayR.connect(this.gainR);
    this.gainR.connect(this.merger, 0, 1);

    this.merger.connect(this.trackMixGain);
    this.trackMixGain.connect(masterBus);
  }

  private ensureSourceStarted(): void {
    if (this.disposed) return;

    if (this.sourceHandle) {
      if (this.preset === 'file' && this.sourceHandle.resume) {
        this.sourceHandle.resume();
      }
      return;
    }

    const handle = createProceduralSource(
      this.ctx,
      this.preset,
      this.customBuffer,
    );
    handle.output.connect(this.pinnaFilter);
    this.sourceHandle = handle;
  }

  private pauseOrStopSource(): void {
    if (!this.sourceHandle) return;
    if (this.preset === 'file' && this.sourceHandle.pause) {
      this.sourceHandle.pause();
    } else {
      this.sourceHandle.dispose();
      this.sourceHandle = null;
    }
  }

  public setPreset(preset: SoundPresetId, customBuffer?: AudioBuffer): void {
    if (this.disposed) return;
    const bufferChanged = customBuffer !== undefined && customBuffer !== this.customBuffer;
    if (preset === this.preset && !bufferChanged) return;

    this.preset = preset;
    if (customBuffer !== undefined) {
      this.customBuffer = customBuffer;
    }

    if (this.sourceHandle) {
      this.sourceHandle.dispose();
      this.sourceHandle = null;
    }

    if (this.isPlaying) {
      this.ensureSourceStarted();
    }
  }

  public setCustomBuffer(buffer: AudioBuffer): void {
    if (this.disposed) return;
    this.customBuffer = buffer;
    if (this.preset === 'file') {
      if (this.sourceHandle) {
        this.sourceHandle.dispose();
        this.sourceHandle = null;
      }
      if (this.isPlaying) {
        this.ensureSourceStarted();
      }
    }
  }

  public updateSpatial(headPose: HeadPose, trackPos: Vec3): TriangulationResult {
    const safeHeadPose: HeadPose = {
      position: sanitizeVec3(headPose.position),
      quaternion: sanitizeQuat(headPose.quaternion),
    };
    const safeTrackPos = sanitizeVec3(trackPos);
    const params = computeBinauralParams(safeHeadPose, safeTrackPos);
    if (this.disposed || this.ctx.state === 'closed') return params;

    const now = this.ctx.currentTime;
    this.pinnaFilter.gain.setTargetAtTime(
      finiteOr(params.pinnaShelfDb, 0),
      now,
      RAMP_TIME_CONSTANT,
    );
    this.lpfL.frequency.setTargetAtTime(
      finiteOr(params.lpfFreqLeft, 18000),
      now,
      RAMP_TIME_CONSTANT,
    );
    this.lpfR.frequency.setTargetAtTime(
      finiteOr(params.lpfFreqRight, 18000),
      now,
      RAMP_TIME_CONSTANT,
    );
    this.delayL.delayTime.setTargetAtTime(
      finiteOr(params.delayLeftSec, 0),
      now,
      RAMP_TIME_CONSTANT,
    );
    this.delayR.delayTime.setTargetAtTime(
      finiteOr(params.delayRightSec, 0),
      now,
      RAMP_TIME_CONSTANT,
    );
    this.gainL.gain.setTargetAtTime(
      finiteOr(params.gainLeft, 0),
      now,
      RAMP_TIME_CONSTANT,
    );
    this.gainR.gain.setTargetAtTime(
      finiteOr(params.gainRight, 0),
      now,
      RAMP_TIME_CONSTANT,
    );

    return params;
  }

  public updateMix(effectiveGain: number, isPlaying: boolean): void {
    if (this.disposed || this.ctx.state === 'closed') return;

    const now = this.ctx.currentTime;
    const safeGain = Number.isFinite(effectiveGain)
      ? Math.max(0, effectiveGain)
      : 0;
    const targetGain = isPlaying ? safeGain : 0;
    this.trackMixGain.gain.setTargetAtTime(targetGain, now, RAMP_TIME_CONSTANT);

    if (isPlaying && !this.isPlaying) {
      this.isPlaying = true;
      this.ensureSourceStarted();
    } else if (!isPlaying && this.isPlaying) {
      this.isPlaying = false;
      this.pauseOrStopSource();
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.isPlaying = false;

    if (this.sourceHandle) {
      this.sourceHandle.dispose();
      this.sourceHandle = null;
    }

    safeDisconnect(this.pinnaFilter);
    safeDisconnect(this.lpfL);
    safeDisconnect(this.lpfR);
    safeDisconnect(this.delayL);
    safeDisconnect(this.delayR);
    safeDisconnect(this.gainL);
    safeDisconnect(this.gainR);
    safeDisconnect(this.merger);
    safeDisconnect(this.trackMixGain);
  }
}
