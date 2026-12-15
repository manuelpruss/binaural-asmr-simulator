import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../../src/audio/AudioEngine';
import {
  createProceduralSource,
  getPinkNoiseBuffer,
} from '../../src/audio/ProceduralSounds';
import type {
  SimulatorSnapshot,
  SoundPresetId,
  Track,
} from '../../src/types/simulator';

interface SetTargetCall {
  target: number;
  startTime: number;
  timeConstant: number;
}

class MockAudioParam {
  public value: number;
  public readonly setTargetCalls: SetTargetCall[] = [];

  constructor(initial = 0) {
    this.value = initial;
  }

  setValueAtTime(value: number): void {
    this.value = value;
  }

  linearRampToValueAtTime(value: number): void {
    this.value = value;
  }

  exponentialRampToValueAtTime(value: number): void {
    this.value = value;
  }

  setTargetAtTime(
    target: number,
    startTime: number,
    timeConstant: number,
  ): void {
    this.value = target;
    this.setTargetCalls.push({ target, startTime, timeConstant });
  }

  cancelScheduledValues(): void {
    // no-op
  }
}

class MockAudioNode {
  public connections: MockAudioNode[] = [];
  public disconnected = false;

  connect(dest: MockAudioNode | MockAudioParam): MockAudioNode | void {
    if (dest instanceof MockAudioNode) {
      this.connections.push(dest);
      return dest;
    }
    return undefined;
  }

  disconnect(): void {
    this.disconnected = true;
    this.connections = [];
  }
}

class MockGainNode extends MockAudioNode {
  public readonly gain = new MockAudioParam(1);
}

class MockBiquadFilterNode extends MockAudioNode {
  public type: BiquadFilterType = 'lowpass';
  public readonly frequency = new MockAudioParam(350);
  public readonly Q = new MockAudioParam(1);
  public readonly gain = new MockAudioParam(0);
}

class MockDelayNode extends MockAudioNode {
  public readonly delayTime = new MockAudioParam(0);
}

class MockOscillatorNode extends MockAudioNode {
  public type: OscillatorType = 'sine';
  public readonly frequency = new MockAudioParam(440);
  public started = false;
  public stopped = false;
  public onended: (() => void) | null = null;

  start(): void {
    this.started = true;
  }

  stop(): void {
    this.stopped = true;
    this.onended?.();
  }
}

class MockAudioBuffer {
  public readonly sampleRate: number;
  public readonly length: number;
  public readonly duration: number;
  private readonly channels: Float32Array[];

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.sampleRate = sampleRate;
    this.length = length;
    this.duration = length / sampleRate;
    this.channels = Array.from(
      { length: numberOfChannels },
      () => new Float32Array(length),
    );
  }

  getChannelData(channel: number): Float32Array {
    return this.channels[channel];
  }
}

class MockAudioBufferSourceNode extends MockAudioNode {
  public buffer: MockAudioBuffer | null = null;
  public loop = false;
  public started = false;
  public stopped = false;
  public onended: (() => void) | null = null;

  start(): void {
    this.started = true;
  }

  stop(): void {
    this.stopped = true;
    this.onended?.();
  }
}

class MockDynamicsCompressorNode extends MockAudioNode {
  public readonly threshold = new MockAudioParam(-24);
  public readonly knee = new MockAudioParam(30);
  public readonly ratio = new MockAudioParam(12);
  public readonly attack = new MockAudioParam(0.003);
  public readonly release = new MockAudioParam(0.25);
}

class MockAnalyserNode extends MockAudioNode {
  public fftSize = 256;
  public mockSamples: Float32Array | null = null;

  getFloatTimeDomainData(array: Float32Array): void {
    if (this.mockSamples) {
      for (let i = 0; i < array.length; i++) {
        array[i] = this.mockSamples[i % this.mockSamples.length];
      }
      return;
    }
    array.fill(0);
  }
}

class MockAudioContext {
  public state: AudioContextState = 'suspended';
  public currentTime = 0;
  public sampleRate = 44100;
  public readonly destination = new MockAudioNode();
  public closed = false;

  public readonly createdOscillators: MockOscillatorNode[] = [];
  public readonly createdBufferSources: MockAudioBufferSourceNode[] = [];
  public readonly createdAnalysers: MockAnalyserNode[] = [];
  public readonly createdGains: MockGainNode[] = [];

  createGain(): MockGainNode {
    const gain = new MockGainNode();
    this.createdGains.push(gain);
    return gain;
  }

  createBiquadFilter(): MockBiquadFilterNode {
    return new MockBiquadFilterNode();
  }

  createDelay(): MockDelayNode {
    return new MockDelayNode();
  }

  createChannelMerger(): MockAudioNode {
    return new MockAudioNode();
  }

  createChannelSplitter(): MockAudioNode {
    return new MockAudioNode();
  }

  createDynamicsCompressor(): MockDynamicsCompressorNode {
    return new MockDynamicsCompressorNode();
  }

  createAnalyser(): MockAnalyserNode {
    const analyser = new MockAnalyserNode();
    this.createdAnalysers.push(analyser);
    return analyser;
  }

  createOscillator(): MockOscillatorNode {
    const osc = new MockOscillatorNode();
    this.createdOscillators.push(osc);
    return osc;
  }

  createBuffer(
    numberOfChannels: number,
    length: number,
    sampleRate: number,
  ): MockAudioBuffer {
    return new MockAudioBuffer(numberOfChannels, length, sampleRate);
  }

  createBufferSource(): MockAudioBufferSourceNode {
    const src = new MockAudioBufferSourceNode();
    this.createdBufferSources.push(src);
    return src;
  }

  async decodeAudioData(): Promise<MockAudioBuffer> {
    return new MockAudioBuffer(1, 44100, 44100);
  }

  async resume(): Promise<void> {
    this.state = 'running';
  }

  async close(): Promise<void> {
    this.closed = true;
    this.state = 'closed';
  }
}

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: 'track-1',
    name: 'Mosca',
    preset: 'fly',
    color: '#6366f1',
    position: [-1.6, 0.35, -0.4],
    volume: 0.8,
    muted: false,
    solo: false,
    isPlaying: true,
    locked: false,
    motionState: 'idle',
    keyframes: [],
    motionDuration: 0,
    motionLoop: true,
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<SimulatorSnapshot> = {}): SimulatorSnapshot {
  return {
    tracks: [makeTrack()],
    headPose: {
      position: [0, 0, 0],
      quaternion: [0, 0, 0, 1],
    },
    masterVolume: 0.85,
    masterMuted: false,
    ...overrides,
  };
}

describe('ProceduralSounds & AudioEngine', () => {
  const enginesToDispose: AudioEngine[] = [];

  afterEach(() => {
    while (enginesToDispose.length > 0) {
      enginesToDispose.pop()?.dispose();
    }
  });

  it('generates and caches a 4-second Pink Noise AudioBuffer', () => {
    const ctx = new MockAudioContext();
    const buf1 = getPinkNoiseBuffer(ctx as unknown as BaseAudioContext);
    const buf2 = getPinkNoiseBuffer(ctx as unknown as BaseAudioContext);

    expect(buf1).toBe(buf2);
    expect(buf1.length).toBe(44100 * 4);

    const samples = buf1.getChannelData(0);
    let min = Infinity;
    let max = -Infinity;
    let outOfBounds = 0;
    let nonFiniteCount = 0;
    let hasNonZero = false;
    for (let i = 0; i < samples.length; i++) {
      const sample = samples[i];
      if (!Number.isFinite(sample)) {
        nonFiniteCount++;
        continue;
      }
      if (sample < -1 || sample > 1) {
        outOfBounds++;
      }
      if (sample < min) min = sample;
      if (sample > max) max = sample;
      if (Math.abs(sample) > 1e-6) {
        hasNonZero = true;
      }
    }
    expect(nonFiniteCount).toBe(0);
    expect(outOfBounds).toBe(0);
    expect(min).toBeGreaterThanOrEqual(-1);
    expect(max).toBeLessThanOrEqual(1);
    expect(hasNonZero).toBe(true);
  });

  it('creates and cleanly disposes all 6 procedural ASMR presets', () => {
    const presets: SoundPresetId[] = [
      'fly',
      'rain',
      'brush',
      'tapping',
      'crinkle',
      'drone',
    ];

    for (const preset of presets) {
      const ctx = new MockAudioContext();
      const handle = createProceduralSource(
        ctx as unknown as AudioContext,
        preset,
      );
      expect(handle.output).toBeDefined();
      handle.dispose();

      for (const osc of ctx.createdOscillators) {
        expect(osc.stopped).toBe(true);
        expect(osc.disconnected).toBe(true);
      }
      for (const src of ctx.createdBufferSources) {
        expect(src.stopped).toBe(true);
        expect(src.disconnected).toBe(true);
      }
    }
  });

  it('unlocks AudioContext, emits status callback, and applies pending snapshot', async () => {
    const mockCtx = new MockAudioContext();
    const statuses: string[] = [];
    const engine = new AudioEngine({
      createContext: () => mockCtx as unknown as AudioContext,
      onStatusChange: (status) => statuses.push(status),
    });
    enginesToDispose.push(engine);

    const snapshot = makeSnapshot();
    engine.syncState(snapshot);
    expect(engine.getStatus()).toBe('locked');

    await engine.unlock();
    expect(mockCtx.state).toBe('running');
    expect(engine.getStatus()).toBe('running');
    expect(statuses).toEqual(['running']);
    expect(engine.getTrackNode('track-1')).toBeDefined();
  });

  it('routes L/R gain, ITD delay, LPF cutoff, and pinna shelf from computeBinauralParams', async () => {
    const mockCtx = new MockAudioContext();
    const engine = new AudioEngine({
      createContext: () => mockCtx as unknown as AudioContext,
    });
    enginesToDispose.push(engine);

    // Track on Left (-X)
    engine.syncState(
      makeSnapshot({
        tracks: [makeTrack({ id: 't1', position: [-2.0, 0, -0.2] })],
      }),
    );
    await engine.unlock();

    const node = engine.getTrackNode('t1')!;
    expect(node).toBeDefined();

    const gainLParam = node.gainL.gain as unknown as MockAudioParam;
    const gainRParam = node.gainR.gain as unknown as MockAudioParam;
    const delayLParam = node.delayL.delayTime as unknown as MockAudioParam;
    const delayRParam = node.delayR.delayTime as unknown as MockAudioParam;
    const lpfLParam = node.lpfL.frequency as unknown as MockAudioParam;
    const lpfRParam = node.lpfR.frequency as unknown as MockAudioParam;
    const pinnaParam = node.pinnaFilter.gain as unknown as MockAudioParam;

    expect(gainLParam.value).toBeGreaterThan(gainRParam.value);
    expect(delayLParam.value).toBeLessThan(delayRParam.value);
    expect(lpfLParam.value).toBeGreaterThan(lpfRParam.value);
    expect(
      gainLParam.setTargetCalls.some((c) => c.timeConstant === 0.015),
    ).toBe(true);

    // Move track to Right (+X) and slightly behind (+Z)
    engine.syncState(
      makeSnapshot({
        tracks: [makeTrack({ id: 't1', position: [2.0, 0, 1.0] })],
      }),
    );

    expect(gainRParam.value).toBeGreaterThan(gainLParam.value);
    expect(delayRParam.value).toBeLessThan(delayLParam.value);
    expect(lpfRParam.value).toBeGreaterThan(lpfLParam.value);
    expect(pinnaParam.value).toBeLessThan(0);
  });

  it('enforces solo, mute, play, and master mute gating', async () => {
    const mockCtx = new MockAudioContext();
    const engine = new AudioEngine({
      createContext: () => mockCtx as unknown as AudioContext,
    });
    enginesToDispose.push(engine);
    await engine.unlock();

    const trackA = makeTrack({ id: 'a', volume: 0.7, isPlaying: true });
    const trackB = makeTrack({
      id: 'b',
      preset: 'rain',
      volume: 0.6,
      isPlaying: true,
      solo: true,
    });

    engine.syncState(makeSnapshot({ tracks: [trackA, trackB] }));

    const nodeA = engine.getTrackNode('a')!;
    const nodeB = engine.getTrackNode('b')!;
    expect((nodeA.trackMixGain.gain as unknown as MockAudioParam).value).toBe(0);
    expect((nodeB.trackMixGain.gain as unknown as MockAudioParam).value).toBe(
      0.6,
    );

    // Mute soloed track B -> both 0
    engine.syncState(
      makeSnapshot({
        tracks: [trackA, { ...trackB, muted: true }],
      }),
    );
    expect((nodeB.trackMixGain.gain as unknown as MockAudioParam).value).toBe(0);

    // Remove track A -> disposed
    engine.syncState(makeSnapshot({ tracks: [trackB] }));
    expect(engine.getTrackNode('a')).toBeUndefined();
    expect((nodeA.trackMixGain as unknown as MockGainNode).disconnected).toBe(true);
  });

  it('decodes custom audio files and attaches looped AudioBufferSourceNode', async () => {
    const mockCtx = new MockAudioContext();
    const decodeSpy = vi.spyOn(mockCtx, 'decodeAudioData');
    const engine = new AudioEngine({
      createContext: () => mockCtx as unknown as AudioContext,
    });
    enginesToDispose.push(engine);
    await engine.unlock();

    const fakeFile = {
      arrayBuffer: async () => new ArrayBuffer(16),
    } as unknown as File;

    await engine.loadCustomAudio('custom-1', fakeFile);
    expect(decodeSpy).toHaveBeenCalledTimes(1);

    engine.syncState(
      makeSnapshot({
        tracks: [makeTrack({ id: 'custom-1', preset: 'file', isPlaying: true })],
      }),
    );

    const loopedSource = mockCtx.createdBufferSources.find(
      (s) => s.loop === true && s.started === true,
    );
    expect(loopedSource).toBeDefined();
  });

  it('computes normalized L/R RMS levels from AnalyserNodes and disposes cleanly', async () => {
    const mockCtx = new MockAudioContext();
    const engine = new AudioEngine({
      createContext: () => mockCtx as unknown as AudioContext,
    });
    await engine.unlock();

    expect(mockCtx.createdAnalysers).toHaveLength(2);
    mockCtx.createdAnalysers[0].mockSamples = new Float32Array([0.5, -0.5]);
    mockCtx.createdAnalysers[1].mockSamples = new Float32Array([0.25, -0.25]);

    const levels = engine.getMasterLevels();
    expect(levels.left).toBeCloseTo(0.5, 4);
    expect(levels.right).toBeCloseTo(0.25, 4);

    engine.dispose();
    expect(mockCtx.closed).toBe(true);
    expect(engine.getStatus()).toBe('locked');
    expect(engine.getMasterLevels()).toEqual({ left: 0, right: 0 });
  });

  it('never passes NaN or Infinity to AudioParam.setTargetAtTime and cleans up customBuffer on track removal', async () => {
    const mockCtx = new MockAudioContext();
    const engine = new AudioEngine({
      createContext: () => mockCtx as unknown as AudioContext,
    });
    enginesToDispose.push(engine);
    await engine.unlock();

    const fakeFile = {
      arrayBuffer: async () => new ArrayBuffer(16),
    } as unknown as File;
    await engine.loadCustomAudio('custom-nan', fakeFile);

    engine.syncState(
      makeSnapshot({
        masterVolume: Number.NaN,
        headPose: {
          position: [Number.NaN, Infinity, -Infinity],
          quaternion: [Number.NaN, 0, Infinity, 1],
        },
        tracks: [
          makeTrack({
            id: 'custom-nan',
            preset: 'file',
            position: [Infinity, Number.NaN, -Infinity],
            volume: Number.NaN,
            isPlaying: true,
          }),
        ],
      }),
    );

    const node = engine.getTrackNode('custom-nan')!;
    expect(node).toBeDefined();

    const allParams: MockAudioParam[] = [
      ...mockCtx.createdGains.map((g) => g.gain),
      node.pinnaFilter.gain as unknown as MockAudioParam,
      node.lpfL.frequency as unknown as MockAudioParam,
      node.lpfR.frequency as unknown as MockAudioParam,
      node.delayL.delayTime as unknown as MockAudioParam,
      node.delayR.delayTime as unknown as MockAudioParam,
      node.gainL.gain as unknown as MockAudioParam,
      node.gainR.gain as unknown as MockAudioParam,
      node.trackMixGain.gain as unknown as MockAudioParam,
    ];

    for (const param of allParams) {
      expect(Number.isFinite(param.value)).toBe(true);
      for (const call of param.setTargetCalls) {
        expect(Number.isFinite(call.target)).toBe(true);
        expect(Number.isFinite(call.startTime)).toBe(true);
        expect(Number.isFinite(call.timeConstant)).toBe(true);
      }
    }

    // Also verify Infinity masterVolume / volume
    engine.syncState(
      makeSnapshot({
        masterVolume: Infinity,
        tracks: [
          makeTrack({
            id: 'custom-nan',
            preset: 'file',
            volume: Infinity,
            isPlaying: true,
          }),
        ],
      }),
    );
    for (const param of allParams) {
      expect(Number.isFinite(param.value)).toBe(true);
      for (const call of param.setTargetCalls) {
        expect(Number.isFinite(call.target)).toBe(true);
      }
    }

    // Verify Analyser RMS guards against NaN/Infinity samples
    mockCtx.createdAnalysers[0].mockSamples = new Float32Array([Number.NaN, Infinity]);
    expect(engine.getMasterLevels().left).toBe(0);

    // Removing the track should dispose its node and delete its cached custom buffer
    const sourcesBeforeRemoval = mockCtx.createdBufferSources.length;
    engine.syncState(makeSnapshot({ tracks: [] }));
    expect(engine.getTrackNode('custom-nan')).toBeUndefined();

    // Re-adding the same ID with preset 'file' should NOT start a buffer source since customBuffer was deleted
    engine.syncState(
      makeSnapshot({
        tracks: [makeTrack({ id: 'custom-nan', preset: 'file', isPlaying: true })],
      }),
    );
    expect(mockCtx.createdBufferSources.length).toBe(sourcesBeforeRemoval);
  });

  it('does not repopulate customBuffers if dispose() is called during loadCustomAudio and skips syncState when closed', async () => {
    const mockCtx = new MockAudioContext();
    let resolveDecode!: (buf: MockAudioBuffer) => void;
    const decodePromise = new Promise<MockAudioBuffer>((resolve) => {
      resolveDecode = resolve;
    });
    mockCtx.decodeAudioData = () => decodePromise;

    const engine = new AudioEngine({
      createContext: () => mockCtx as unknown as AudioContext,
    });
    enginesToDispose.push(engine);
    await engine.unlock();

    const fakeFile = {
      arrayBuffer: async () => new ArrayBuffer(16),
    } as unknown as File;

    const loadPromise = engine.loadCustomAudio('race-track', fakeFile);
    await Promise.resolve();
    // Dispose before decode resolves
    engine.dispose();
    resolveDecode(new MockAudioBuffer(1, 44100, 44100));
    await loadPromise;

    // Unlock a fresh context and sync 'race-track' -> should NOT have the stale buffer
    const sourcesBefore = mockCtx.createdBufferSources.length;
    await engine.unlock();
    engine.syncState(
      makeSnapshot({
        tracks: [makeTrack({ id: 'race-track', preset: 'file', isPlaying: true })],
      }),
    );
    expect(mockCtx.createdBufferSources.length).toBe(sourcesBefore);

    // Closed context guard in syncState: should not throw or schedule params
    mockCtx.state = 'closed';
    engine.syncState(
      makeSnapshot({
        tracks: [makeTrack({ id: 'after-close', preset: 'fly', isPlaying: true })],
      }),
    );
    expect(engine.getTrackNode('after-close')).toBeUndefined();
  });
});
