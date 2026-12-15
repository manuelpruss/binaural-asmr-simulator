import { computeEffectiveTrackGain } from '../store/useSimulatorStore';
import type { AudioStatus, SimulatorSnapshot } from '../types/simulator';
import { BinauralTrackNode } from './BinauralTrackNode';

const RAMP_TIME_CONSTANT = 0.015;
const ANALYSER_FFT_SIZE = 256;

export interface AudioEngineOptions {
  onStatusChange?: (status: AudioStatus) => void;
  createContext?: () => AudioContext;
}

function defaultCreateAudioContext(): AudioContext {
  const globalObj = globalThis as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioCtx = globalObj.AudioContext ?? globalObj.webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API is not supported in this environment.');
  }
  return new AudioCtx();
}

function safeDisconnect(node: AudioNode | null): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // Already disconnected
  }
}

function isContextClosed(ctx: AudioContext): boolean {
  return ctx.state === 'closed';
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterBus: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private splitter: ChannelSplitterNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;
  private bufferL: Float32Array<ArrayBuffer> | null = null;
  private bufferR: Float32Array<ArrayBuffer> | null = null;
  private byteBufferL: Uint8Array<ArrayBuffer> | null = null;
  private byteBufferR: Uint8Array<ArrayBuffer> | null = null;

  private readonly trackNodes = new Map<string, BinauralTrackNode>();
  private readonly customBuffers = new Map<string, AudioBuffer>();
  private lastSnapshot: SimulatorSnapshot | null = null;
  private status: AudioStatus = 'locked';
  private disposeGeneration = 0;

  private onStatusChange?: (status: AudioStatus) => void;
  private readonly createContext: () => AudioContext;

  constructor(options?: AudioEngineOptions) {
    this.onStatusChange = options?.onStatusChange;
    this.createContext = options?.createContext ?? defaultCreateAudioContext;
  }

  public setOnStatusChange(cb: (status: AudioStatus) => void): void {
    this.onStatusChange = cb;
  }

  public getStatus(): AudioStatus {
    return this.status;
  }

  private setStatus(nextStatus: AudioStatus): void {
    if (this.status === nextStatus) return;
    this.status = nextStatus;
    this.onStatusChange?.(nextStatus);
  }

  private ensureContext(): AudioContext {
    if (this.ctx) {
      if (this.ctx.state !== 'closed') {
        return this.ctx;
      }
      this.teardownGraph(false);
    }

    const ctx = this.createContext();
    this.ctx = ctx;

    const masterBus = ctx.createGain();
    masterBus.gain.value = 1;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 12;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.15;

    const masterGain = ctx.createGain();
    const rawMaster = this.lastSnapshot
      ? this.lastSnapshot.masterMuted
        ? 0
        : this.lastSnapshot.masterVolume
      : 0.85;
    masterGain.gain.value = Number.isFinite(rawMaster)
      ? Math.min(1, Math.max(0, rawMaster))
      : 0;

    const splitter = ctx.createChannelSplitter(2);
    const analyserL = ctx.createAnalyser();
    analyserL.fftSize = ANALYSER_FFT_SIZE;
    const analyserR = ctx.createAnalyser();
    analyserR.fftSize = ANALYSER_FFT_SIZE;

    // Master graph:
    // MasterBus -> DynamicsCompressor (Limiter) -> MasterGain -> Destination
    //                                                         \-> Splitter(2) -> Analyser L & R
    masterBus.connect(limiter);
    limiter.connect(masterGain);
    masterGain.connect(ctx.destination);
    masterGain.connect(splitter);
    splitter.connect(analyserL, 0);
    splitter.connect(analyserR, 1);

    this.masterBus = masterBus;
    this.limiter = limiter;
    this.masterGain = masterGain;
    this.splitter = splitter;
    this.analyserL = analyserL;
    this.analyserR = analyserR;
    this.bufferL = new Float32Array(analyserL.fftSize);
    this.bufferR = new Float32Array(analyserR.fftSize);
    this.byteBufferL = new Uint8Array(analyserL.fftSize);
    this.byteBufferR = new Uint8Array(analyserR.fftSize);

    if (ctx.state === 'running') {
      this.setStatus('running');
    }

    return ctx;
  }

  public async unlock(): Promise<void> {
    const ctx = this.ensureContext();
    if (isContextClosed(ctx)) {
      this.setStatus('locked');
      return;
    }
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (this.ctx !== ctx || isContextClosed(ctx)) {
      this.setStatus('locked');
      return;
    }
    this.setStatus(ctx.state === 'running' ? 'running' : 'locked');

    if (this.lastSnapshot) {
      this.syncState(this.lastSnapshot);
    }
  }

  public syncState(snapshot: SimulatorSnapshot): void {
    this.lastSnapshot = snapshot;

    if (
      !this.ctx ||
      !this.masterBus ||
      !this.masterGain ||
      this.ctx.state === 'closed'
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const rawMaster = snapshot.masterMuted ? 0 : snapshot.masterVolume;
    const targetMaster = Number.isFinite(rawMaster)
      ? Math.min(1, Math.max(0, rawMaster))
      : 0;
    this.masterGain.gain.setTargetAtTime(
      targetMaster,
      now,
      RAMP_TIME_CONSTANT,
    );

    const activeIds = new Set(snapshot.tracks.map((t) => t.id));
    for (const [id, node] of this.trackNodes.entries()) {
      if (!activeIds.has(id)) {
        node.dispose();
        this.trackNodes.delete(id);
        this.customBuffers.delete(id);
      }
    }

    for (const track of snapshot.tracks) {
      let node = this.trackNodes.get(track.id);
      const customBuffer = this.customBuffers.get(track.id);

      if (!node) {
        node = new BinauralTrackNode(
          this.ctx,
          this.masterBus,
          track.id,
          track.preset,
          customBuffer,
        );
        this.trackNodes.set(track.id, node);
      } else {
        node.setPreset(track.preset, customBuffer);
      }

      const effectiveGain = computeEffectiveTrackGain(track, snapshot.tracks);
      node.updateSpatial(snapshot.headPose, track.position);
      node.updateMix(effectiveGain, track.isPlaying);
    }
  }

  public async loadCustomAudio(trackId: string, file: File): Promise<void> {
    const ctx = this.ensureContext();
    if (isContextClosed(ctx)) {
      return;
    }
    const generation = this.disposeGeneration;
    const arrayBuffer = await file.arrayBuffer();
    if (
      generation !== this.disposeGeneration ||
      this.ctx !== ctx ||
      isContextClosed(ctx)
    ) {
      return;
    }
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    if (
      generation !== this.disposeGeneration ||
      this.ctx !== ctx ||
      isContextClosed(ctx)
    ) {
      return;
    }
    this.customBuffers.set(trackId, audioBuffer);

    const node = this.trackNodes.get(trackId);
    if (node) {
      node.setCustomBuffer(audioBuffer);
    }
  }

  public getTrackNode(trackId: string): BinauralTrackNode | undefined {
    return this.trackNodes.get(trackId);
  }

  public getMasterLevels(): { left: number; right: number } {
    if (!this.analyserL || !this.analyserR) {
      return { left: 0, right: 0 };
    }

    return {
      left: this.computeAnalyserRms(
        this.analyserL,
        this.bufferL,
        this.byteBufferL,
      ),
      right: this.computeAnalyserRms(
        this.analyserR,
        this.bufferR,
        this.byteBufferR,
      ),
    };
  }

  private computeAnalyserRms(
    analyser: AnalyserNode,
    floatBuf: Float32Array<ArrayBuffer> | null,
    byteBuf: Uint8Array<ArrayBuffer> | null,
  ): number {
    if (typeof analyser.getFloatTimeDomainData === 'function' && floatBuf) {
      analyser.getFloatTimeDomainData(floatBuf);
      let sumSq = 0;
      for (let i = 0; i < floatBuf.length; i++) {
        const sample = floatBuf[i];
        sumSq += sample * sample;
      }
      const rms = Math.sqrt(sumSq / floatBuf.length);
      return Number.isFinite(rms) ? Math.min(1, Math.max(0, rms)) : 0;
    }

    if (typeof analyser.getByteTimeDomainData === 'function' && byteBuf) {
      analyser.getByteTimeDomainData(byteBuf);
      let sumSq = 0;
      for (let i = 0; i < byteBuf.length; i++) {
        const normalized = (byteBuf[i] - 128) / 128;
        sumSq += normalized * normalized;
      }
      const rms = Math.sqrt(sumSq / byteBuf.length);
      return Number.isFinite(rms) ? Math.min(1, Math.max(0, rms)) : 0;
    }

    return 0;
  }

  private teardownGraph(closeContext: boolean): void {
    for (const node of this.trackNodes.values()) {
      node.dispose();
    }
    this.trackNodes.clear();
    this.customBuffers.clear();

    safeDisconnect(this.masterBus);
    safeDisconnect(this.limiter);
    safeDisconnect(this.masterGain);
    safeDisconnect(this.splitter);
    safeDisconnect(this.analyserL);
    safeDisconnect(this.analyserR);

    this.masterBus = null;
    this.limiter = null;
    this.masterGain = null;
    this.splitter = null;
    this.analyserL = null;
    this.analyserR = null;
    this.bufferL = null;
    this.bufferR = null;
    this.byteBufferL = null;
    this.byteBufferR = null;

    if (this.ctx) {
      if (closeContext && typeof this.ctx.close === 'function') {
        this.ctx.close().catch(() => {});
      }
      this.ctx = null;
    }

    this.setStatus('locked');
  }

  public dispose(): void {
    this.disposeGeneration++;
    this.teardownGraph(true);
  }
}

export const audioEngine = new AudioEngine();
