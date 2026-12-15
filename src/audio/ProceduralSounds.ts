import type { SoundPresetId } from '../types/simulator';

export interface ProceduralSourceHandle {
  output: AudioNode;
  dispose: () => void;
  pause?: () => void;
  resume?: () => void;
}

const PINK_NOISE_SECONDS = 4;
const pinkNoiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

/**
 * Generates (and caches per AudioContext) a 4-second Pink Noise AudioBuffer
 * using Paul Kellet's refined 7-stage filter with a smooth loop crossfade.
 */
export function getPinkNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = pinkNoiseCache.get(ctx);
  if (cached) {
    return cached;
  }

  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.floor(sampleRate * PINK_NOISE_SECONDS));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;

  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    data[i] = Math.max(-1, Math.min(1, pink * 0.11));
  }

  // Smooth loop seam over 256 samples
  const fadeSamples = Math.min(256, Math.floor(length / 4));
  for (let i = 0; i < fadeSamples; i++) {
    const t = i / fadeSamples;
    const tailIdx = length - fadeSamples + i;
    data[i] = data[i] * t + data[tailIdx] * (1 - t);
  }

  pinkNoiseCache.set(ctx, buffer);
  return buffer;
}

function safeStop(node: AudioScheduledSourceNode): void {
  try {
    node.stop();
  } catch {
    // Already stopped or not started
  }
}

function safeDisconnect(node: AudioNode): void {
  try {
    node.disconnect();
  } catch {
    // Already disconnected
  }
}

/**
 * 1. 'fly' (Mosca / Fly Buzz):
 * Dual detuned sawtooth oscillators (152 Hz & 155 Hz) + highpass (110 Hz)
 * + bandpass (440 Hz, Q=2.2) + organic pitch/cutoff LFOs (5.5 Hz, 12.5 Hz)
 * + 0.4 Hz wing-flutter AM.
 */
function createFlySynth(ctx: AudioContext): ProceduralSourceHandle {
  const osc1 = ctx.createOscillator();
  osc1.type = 'sawtooth';
  osc1.frequency.value = 152;

  const osc2 = ctx.createOscillator();
  osc2.type = 'sawtooth';
  osc2.frequency.value = 155;

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 110;

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 440;
  bp.Q.value = 2.2;

  const amGain = ctx.createGain();
  amGain.gain.value = 0.28;

  // LFO 1: 5.5 Hz organic pitch & cutoff wobble
  const lfo1 = ctx.createOscillator();
  lfo1.type = 'sine';
  lfo1.frequency.value = 5.5;

  const lfo1PitchGain = ctx.createGain();
  lfo1PitchGain.gain.value = 10;
  lfo1.connect(lfo1PitchGain);
  lfo1PitchGain.connect(osc1.frequency);
  lfo1PitchGain.connect(osc2.frequency);

  const lfo1FilterGain = ctx.createGain();
  lfo1FilterGain.gain.value = 60;
  lfo1.connect(lfo1FilterGain);
  lfo1FilterGain.connect(bp.frequency);

  // LFO 2: 12.5 Hz rapid buzz flutter
  const lfo2 = ctx.createOscillator();
  lfo2.type = 'sine';
  lfo2.frequency.value = 12.5;

  const lfo2PitchGain = ctx.createGain();
  lfo2PitchGain.gain.value = 6;
  lfo2.connect(lfo2PitchGain);
  lfo2PitchGain.connect(osc1.frequency);
  lfo2PitchGain.connect(osc2.frequency);

  const lfo2FilterGain = ctx.createGain();
  lfo2FilterGain.gain.value = 40;
  lfo2.connect(lfo2FilterGain);
  lfo2FilterGain.connect(bp.frequency);

  // Wing-flutter AM: 0.4 Hz
  const flutterLfo = ctx.createOscillator();
  flutterLfo.type = 'sine';
  flutterLfo.frequency.value = 0.4;

  const flutterDepth = ctx.createGain();
  flutterDepth.gain.value = 0.14;
  flutterLfo.connect(flutterDepth);
  flutterDepth.connect(amGain.gain);

  osc1.connect(hp);
  osc2.connect(hp);
  hp.connect(bp);
  bp.connect(amGain);

  const now = ctx.currentTime;
  osc1.start(now);
  osc2.start(now);
  lfo1.start(now);
  lfo2.start(now);
  flutterLfo.start(now);

  return {
    output: amGain,
    dispose: () => {
      safeStop(osc1);
      safeStop(osc2);
      safeStop(lfo1);
      safeStop(lfo2);
      safeStop(flutterLfo);
      safeDisconnect(osc1);
      safeDisconnect(osc2);
      safeDisconnect(lfo1);
      safeDisconnect(lfo2);
      safeDisconnect(flutterLfo);
      safeDisconnect(lfo1PitchGain);
      safeDisconnect(lfo1FilterGain);
      safeDisconnect(lfo2PitchGain);
      safeDisconnect(lfo2FilterGain);
      safeDisconnect(flutterDepth);
      safeDisconnect(hp);
      safeDisconnect(bp);
      safeDisconnect(amGain);
    },
  };
}

/**
 * 2. 'rain' (Lluvia):
 * Looped Pink Noise through lowpass (2800 Hz) + highpass (180 Hz)
 * + subtle randomized droplet micro-pings.
 */
function createRainSynth(ctx: AudioContext): ProceduralSourceHandle {
  const pinkBuffer = getPinkNoiseBuffer(ctx);
  const noise = ctx.createBufferSource();
  noise.buffer = pinkBuffer;
  noise.loop = true;

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2800;

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 180;

  const rainBedGain = ctx.createGain();
  rainBedGain.gain.value = 0.52;

  const output = ctx.createGain();
  output.gain.value = 1.0;

  noise.connect(lp);
  lp.connect(hp);
  hp.connect(rainBedGain);
  rainBedGain.connect(output);

  noise.start(ctx.currentTime);

  let disposed = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;

  const scheduleDroplet = () => {
    if (disposed || ctx.state === 'closed') return;
    const nextMs = 90 + Math.random() * 190;
    timerId = setTimeout(() => {
      if (disposed || ctx.state === 'closed') return;
      if (ctx.state === 'running') {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        const freq = 1200 + Math.random() * 2200;
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.7, now + 0.045);

        const dropGain = ctx.createGain();
        const peak = 0.03 + Math.random() * 0.05;
        dropGain.gain.setValueAtTime(0.0001, now);
        dropGain.gain.linearRampToValueAtTime(peak, now + 0.004);
        dropGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

        osc.onended = () => {
          safeDisconnect(osc);
          safeDisconnect(dropGain);
        };
        osc.connect(dropGain);
        dropGain.connect(output);
        osc.start(now);
        osc.stop(now + 0.065);
      }

      scheduleDroplet();
    }, nextMs);
  };

  scheduleDroplet();

  return {
    output,
    dispose: () => {
      disposed = true;
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      safeStop(noise);
      safeDisconnect(noise);
      safeDisconnect(lp);
      safeDisconnect(hp);
      safeDisconnect(rainBedGain);
      safeDisconnect(output);
    },
  };
}

/**
 * 3. 'brush' (Susurro / Brocha):
 * Looped Pink Noise through dual bandpass filters (950 Hz, 2400 Hz)
 * swept by 0.25 Hz breathing LFO.
 */
function createBrushSynth(ctx: AudioContext): ProceduralSourceHandle {
  const pinkBuffer = getPinkNoiseBuffer(ctx);
  const noise = ctx.createBufferSource();
  noise.buffer = pinkBuffer;
  noise.loop = true;

  const bp1 = ctx.createBiquadFilter();
  bp1.type = 'bandpass';
  bp1.frequency.value = 950;
  bp1.Q.value = 1.1;

  const bp2 = ctx.createBiquadFilter();
  bp2.type = 'bandpass';
  bp2.frequency.value = 2400;
  bp2.Q.value = 1.1;

  const brushGain = ctx.createGain();
  brushGain.gain.value = 0.55;

  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 0.25;

  const lfoBp1Gain = ctx.createGain();
  lfoBp1Gain.gain.value = 280;
  lfo.connect(lfoBp1Gain);
  lfoBp1Gain.connect(bp1.frequency);

  const lfoBp2Gain = ctx.createGain();
  lfoBp2Gain.gain.value = 450;
  lfo.connect(lfoBp2Gain);
  lfoBp2Gain.connect(bp2.frequency);

  const lfoAmpGain = ctx.createGain();
  lfoAmpGain.gain.value = 0.16;
  lfo.connect(lfoAmpGain);
  lfoAmpGain.connect(brushGain.gain);

  noise.connect(bp1);
  noise.connect(bp2);
  bp1.connect(brushGain);
  bp2.connect(brushGain);

  const now = ctx.currentTime;
  noise.start(now);
  lfo.start(now);

  return {
    output: brushGain,
    dispose: () => {
      safeStop(noise);
      safeStop(lfo);
      safeDisconnect(noise);
      safeDisconnect(lfo);
      safeDisconnect(lfoBp1Gain);
      safeDisconnect(lfoBp2Gain);
      safeDisconnect(lfoAmpGain);
      safeDisconnect(bp1);
      safeDisconnect(bp2);
      safeDisconnect(brushGain);
    },
  };
}

/**
 * 4. 'tapping' (Tapping Madera):
 * Scheduled rhythmic percussive taps (~420 ms +/- jitter) with
 * 380-520 Hz pitch-drop osc + 8 ms filtered noise transient.
 */
function createTappingSynth(ctx: AudioContext): ProceduralSourceHandle {
  const pinkBuffer = getPinkNoiseBuffer(ctx);
  const output = ctx.createGain();
  output.gain.value = 1.0;

  let disposed = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  const activeTransients = new Set<AudioScheduledSourceNode>();

  const triggerTap = () => {
    if (disposed || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    // Wooden body resonance oscillator (380-520 Hz with fast pitch drop)
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const baseFreq = 380 + Math.random() * 140;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.45, now + 0.045);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.linearRampToValueAtTime(0.45, now + 0.002);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

    activeTransients.add(osc);
    osc.onended = () => {
      activeTransients.delete(osc);
      safeDisconnect(osc);
      safeDisconnect(oscGain);
    };
    osc.connect(oscGain);
    oscGain.connect(output);
    osc.start(now);
    osc.stop(now + 0.095);

    // 8 ms filtered noise transient
    const clickSrc = ctx.createBufferSource();
    clickSrc.buffer = pinkBuffer;
    const maxOffset = Math.max(0, pinkBuffer.duration - 0.05);
    const offset = Math.random() * maxOffset;

    const clickBp = ctx.createBiquadFilter();
    clickBp.type = 'bandpass';
    clickBp.frequency.value = 1800;
    clickBp.Q.value = 1.5;

    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(0.0001, now);
    clickGain.gain.linearRampToValueAtTime(0.35, now + 0.001);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.008);

    activeTransients.add(clickSrc);
    clickSrc.onended = () => {
      activeTransients.delete(clickSrc);
      safeDisconnect(clickSrc);
      safeDisconnect(clickBp);
      safeDisconnect(clickGain);
    };
    clickSrc.connect(clickBp);
    clickBp.connect(clickGain);
    clickGain.connect(output);
    clickSrc.start(now, offset, 0.015);
  };

  const scheduleNextTap = () => {
    if (disposed || ctx.state === 'closed') return;
    const jitter = (Math.random() * 2 - 1) * 0.15;
    const intervalMs = 420 * (1 + jitter);
    timerId = setTimeout(() => {
      if (disposed || ctx.state === 'closed') return;
      if (ctx.state === 'running') {
        triggerTap();
      }
      scheduleNextTap();
    }, intervalMs);
  };

  triggerTap();
  scheduleNextTap();

  return {
    output,
    dispose: () => {
      disposed = true;
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      for (const node of Array.from(activeTransients)) {
        safeStop(node);
        safeDisconnect(node);
      }
      activeTransients.clear();
      safeDisconnect(output);
    },
  };
}

/**
 * 5. 'crinkle' (Papel):
 * Highpass (2200 Hz) noise gated by stochastic micro-burst envelopes.
 */
function createCrinkleSynth(ctx: AudioContext): ProceduralSourceHandle {
  const pinkBuffer = getPinkNoiseBuffer(ctx);
  const noise = ctx.createBufferSource();
  noise.buffer = pinkBuffer;
  noise.loop = true;

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 2200;

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 3800;
  bp.Q.value = 1.2;

  const gateGain = ctx.createGain();
  gateGain.gain.value = 0.02;

  noise.connect(hp);
  hp.connect(bp);
  bp.connect(gateGain);
  noise.start(ctx.currentTime);

  let disposed = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;

  const scheduleBurst = () => {
    if (disposed || ctx.state === 'closed') return;
    const intervalMs = 40 + Math.random() * 70;
    timerId = setTimeout(() => {
      if (disposed || ctx.state === 'closed') return;
      if (ctx.state === 'running') {
        const now = ctx.currentTime;
        const peak = 0.25 + Math.random() * 0.35;
        const decaySec = 0.015 + Math.random() * 0.03;

        bp.frequency.setTargetAtTime(2600 + Math.random() * 3600, now, 0.005);
        gateGain.gain.cancelScheduledValues(now);
        gateGain.gain.setValueAtTime(0.02, now);
        gateGain.gain.linearRampToValueAtTime(peak, now + 0.003);
        gateGain.gain.exponentialRampToValueAtTime(0.02, now + decaySec);
      }

      scheduleBurst();
    }, intervalMs);
  };

  scheduleBurst();

  return {
    output: gateGain,
    dispose: () => {
      disposed = true;
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      safeStop(noise);
      safeDisconnect(noise);
      safeDisconnect(hp);
      safeDisconnect(bp);
      safeDisconnect(gateGain);
    },
  };
}

/**
 * 6. 'drone' (Drone Cálido):
 * Three detuned sine/triangle oscillators (110 Hz, 164.81 Hz, 220.4 Hz)
 * through 650 Hz lowpass with 0.08 Hz LFO breathing.
 */
function createDroneSynth(ctx: AudioContext): ProceduralSourceHandle {
  const osc1 = ctx.createOscillator();
  osc1.type = 'sine';
  osc1.frequency.value = 110;

  const osc2 = ctx.createOscillator();
  osc2.type = 'triangle';
  osc2.frequency.value = 164.81;

  const osc3 = ctx.createOscillator();
  osc3.type = 'sine';
  osc3.frequency.value = 220.4;

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 650;
  lp.Q.value = 0.8;

  const droneGain = ctx.createGain();
  droneGain.gain.value = 0.24;

  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 0.08;

  const lfoFilterGain = ctx.createGain();
  lfoFilterGain.gain.value = 160;
  lfo.connect(lfoFilterGain);
  lfoFilterGain.connect(lp.frequency);

  const lfoAmpGain = ctx.createGain();
  lfoAmpGain.gain.value = 0.07;
  lfo.connect(lfoAmpGain);
  lfoAmpGain.connect(droneGain.gain);

  osc1.connect(lp);
  osc2.connect(lp);
  osc3.connect(lp);
  lp.connect(droneGain);

  const now = ctx.currentTime;
  osc1.start(now);
  osc2.start(now);
  osc3.start(now);
  lfo.start(now);

  return {
    output: droneGain,
    dispose: () => {
      safeStop(osc1);
      safeStop(osc2);
      safeStop(osc3);
      safeStop(lfo);
      safeDisconnect(osc1);
      safeDisconnect(osc2);
      safeDisconnect(osc3);
      safeDisconnect(lfo);
      safeDisconnect(lfoFilterGain);
      safeDisconnect(lfoAmpGain);
      safeDisconnect(lp);
      safeDisconnect(droneGain);
    },
  };
}

/**
 * 7. 'file' (AudioBufferSourceNode loop=true with clean pause/resume)
 */
function createFileSource(
  ctx: AudioContext,
  customBuffer?: AudioBuffer,
): ProceduralSourceHandle {
  const out = ctx.createGain();
  out.gain.value = 1.0;

  if (!customBuffer) {
    return {
      output: out,
      dispose: () => safeDisconnect(out),
    };
  }

  let source: AudioBufferSourceNode | null = null;
  let isPaused = false;
  let startedAt = 0;
  let pausedOffset = 0;

  const startFromOffset = (offset: number) => {
    const src = ctx.createBufferSource();
    src.buffer = customBuffer;
    src.loop = true;
    src.connect(out);
    const safeOffset =
      customBuffer.duration > 0 ? offset % customBuffer.duration : 0;
    src.start(ctx.currentTime, safeOffset);
    startedAt = ctx.currentTime - safeOffset;
    source = src;
    isPaused = false;
  };

  startFromOffset(0);

  return {
    output: out,
    pause: () => {
      if (isPaused || !source) return;
      const elapsed = Math.max(0, ctx.currentTime - startedAt);
      pausedOffset =
        customBuffer.duration > 0 ? elapsed % customBuffer.duration : 0;
      safeStop(source);
      safeDisconnect(source);
      source = null;
      isPaused = true;
    },
    resume: () => {
      if (!isPaused) return;
      startFromOffset(pausedOffset);
    },
    dispose: () => {
      if (source) {
        safeStop(source);
        safeDisconnect(source);
        source = null;
      }
      safeDisconnect(out);
    },
  };
}

export function createProceduralSource(
  ctx: AudioContext,
  preset: SoundPresetId,
  customBuffer?: AudioBuffer,
): ProceduralSourceHandle {
  switch (preset) {
    case 'fly':
      return createFlySynth(ctx);
    case 'rain':
      return createRainSynth(ctx);
    case 'brush':
      return createBrushSynth(ctx);
    case 'tapping':
      return createTappingSynth(ctx);
    case 'crinkle':
      return createCrinkleSynth(ctx);
    case 'drone':
      return createDroneSynth(ctx);
    case 'file':
      return createFileSource(ctx, customBuffer);
  }
}
