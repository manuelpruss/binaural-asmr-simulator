import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeEffectiveTrackGain,
  createInitialSimulatorData,
  useSimulatorStore,
} from '../../src/store/useSimulatorStore';

describe('useSimulatorStore', () => {
  beforeEach(() => {
    useSimulatorStore.setState(createInitialSimulatorData());
  });

  it('initializes with default Mosca (Fly Buzz) track and expected defaults', () => {
    const state = useSimulatorStore.getState();
    expect(state.tracks).toHaveLength(1);
    const mosca = state.tracks[0];
    expect(mosca.preset).toBe('fly');
    expect(mosca.name).toContain('Mosca');
    expect(mosca.position).toEqual([-1.6, 0.35, -0.4]);
    expect(mosca.isPlaying).toBe(false);
    expect(mosca.locked).toBe(false);
    expect(state.selectedTrackId).toBe(mosca.id);
    expect(state.interactionMode).toBe('move-tracks');
    expect(state.theme).toBe('light');
    expect(state.audioStatus).toBe('locked');
  });

  it('enforces lock/pin guard on updateTrackPosition', () => {
    const store = useSimulatorStore.getState();
    const id = store.tracks[0].id;

    store.updateTrackPosition(id, [1.2, 0.5, -0.8]);
    expect(useSimulatorStore.getState().tracks[0].position).toEqual([
      1.2, 0.5, -0.8,
    ]);

    store.toggleTrackLock(id);
    expect(useSimulatorStore.getState().tracks[0].locked).toBe(true);

    // Attempt to move locked track must be ignored
    store.updateTrackPosition(id, [3.0, 1.0, 2.0]);
    expect(useSimulatorStore.getState().tracks[0].position).toEqual([
      1.2, 0.5, -0.8,
    ]);

    // Unlocking allows movement again
    store.toggleTrackLock(id);
    store.updateTrackPosition(id, [2.0, 0.1, 0.5]);
    expect(useSimulatorStore.getState().tracks[0].position).toEqual([
      2.0, 0.1, 0.5,
    ]);
  });

  it('supports adding, removing, and computing solo/mute effective gains', () => {
    const store = useSimulatorStore.getState();
    const firstId = store.tracks[0].id;
    const secondId = store.addTrack('rain', { position: [1.5, 0.2, 0] });

    let tracks = useSimulatorStore.getState().tracks;
    expect(tracks).toHaveLength(2);
    expect(useSimulatorStore.getState().selectedTrackId).toBe(secondId);

    // Normal unmuted gains
    expect(computeEffectiveTrackGain(tracks[0], tracks)).toBe(0.8);
    expect(computeEffectiveTrackGain(tracks[1], tracks)).toBe(0.75);

    // Mute first track
    store.toggleTrackMute(firstId);
    tracks = useSimulatorStore.getState().tracks;
    expect(computeEffectiveTrackGain(tracks[0], tracks)).toBe(0);
    expect(computeEffectiveTrackGain(tracks[1], tracks)).toBe(0.75);

    // Unmute first, solo second
    store.toggleTrackMute(firstId);
    store.toggleTrackSolo(secondId);
    tracks = useSimulatorStore.getState().tracks;
    expect(computeEffectiveTrackGain(tracks[0], tracks)).toBe(0);
    expect(computeEffectiveTrackGain(tracks[1], tracks)).toBe(0.75);

    // Muting a soloed track silences it
    store.toggleTrackMute(secondId);
    tracks = useSimulatorStore.getState().tracks;
    expect(computeEffectiveTrackGain(tracks[1], tracks)).toBe(0);

    // Removing selected track falls back selection to remaining track
    store.removeTrack(secondId);
    expect(useSimulatorStore.getState().tracks).toHaveLength(1);
    expect(useSimulatorStore.getState().selectedTrackId).toBe(firstId);
  });

  it('handles motion recording, playback, loop, and clear lifecycle', () => {
    const store = useSimulatorStore.getState();
    const id = store.tracks[0].id;

    store.startMotionRecording(id);
    expect(useSimulatorStore.getState().tracks[0].motionState).toBe('recording');
    expect(useSimulatorStore.getState().tracks[0].keyframes).toHaveLength(1);

    store.recordMotionSample(id, [0.5, 0.35, -0.4], 0.5);
    store.recordMotionSample(id, [1.5, 0.35, -0.4], 1.0);
    store.stopMotionRecording(id);

    let track = useSimulatorStore.getState().tracks[0];
    expect(track.motionState).toBe('idle');
    expect(track.keyframes).toHaveLength(3);
    expect(track.motionDuration).toBe(1.0);

    store.toggleMotionPlayback(id);
    expect(useSimulatorStore.getState().tracks[0].motionState).toBe('playing');

    store.toggleMotionLoop(id);
    expect(useSimulatorStore.getState().tracks[0].motionLoop).toBe(false);

    store.clearMotionRecording(id);
    track = useSimulatorStore.getState().tracks[0];
    expect(track.motionState).toBe('idle');
    expect(track.keyframes).toHaveLength(0);
    expect(track.motionDuration).toBe(0);
  });

  it('handles head pose, mode switching, theme toggle, and master mix controls', () => {
    const store = useSimulatorStore.getState();

    store.setHeadPose({ position: [0.5, 0.2, -0.3] });
    expect(useSimulatorStore.getState().headPose.position).toEqual([
      0.5, 0.2, -0.3,
    ]);
    store.resetHeadPose();
    expect(useSimulatorStore.getState().headPose).toEqual({
      position: [0, 0, 0],
      quaternion: [0, 0, 0, 1],
    });

    store.setInteractionMode('move-head');
    store.setHeadSubMode('translate');
    expect(useSimulatorStore.getState().interactionMode).toBe('move-head');
    expect(useSimulatorStore.getState().headSubMode).toBe('translate');

    store.toggleTheme();
    expect(useSimulatorStore.getState().theme).toBe('dark');
    store.setTheme('light');
    expect(useSimulatorStore.getState().theme).toBe('light');

    store.setMasterVolume(1.5);
    expect(useSimulatorStore.getState().masterVolume).toBe(1);
    store.setMasterVolume(-0.2);
    expect(useSimulatorStore.getState().masterVolume).toBe(0);
    store.toggleMasterMute();
    expect(useSimulatorStore.getState().masterMuted).toBe(true);

    store.setAudioStatus('running');
    expect(useSimulatorStore.getState().audioStatus).toBe('running');
  });

  it('enforces lock/pin guard on motion recording, sampling, playback, and lock toggle', () => {
    const store = useSimulatorStore.getState();
    const id = store.tracks[0].id;

    // Record valid keyframes while unlocked
    store.startMotionRecording(id);
    store.recordMotionSample(id, [0.5, 0.35, -0.4], 0.5);
    store.stopMotionRecording(id);
    expect(useSimulatorStore.getState().tracks[0].keyframes).toHaveLength(2);

    // Lock track: startMotionRecording and toggleMotionPlayback must be no-ops
    store.toggleTrackLock(id);
    expect(useSimulatorStore.getState().tracks[0].locked).toBe(true);

    store.startMotionRecording(id);
    let track = useSimulatorStore.getState().tracks[0];
    expect(track.motionState).toBe('idle');
    expect(track.keyframes).toHaveLength(2);
    expect(track.motionDuration).toBe(0.5);

    store.toggleMotionPlayback(id);
    expect(useSimulatorStore.getState().tracks[0].motionState).toBe('idle');

    // Unlock, start recording, then lock mid-recording -> stops recording and blocks further samples
    store.toggleTrackLock(id);
    store.startMotionRecording(id);
    store.recordMotionSample(id, [1.0, 0.35, -0.4], 0.4);
    expect(useSimulatorStore.getState().tracks[0].motionState).toBe('recording');
    expect(useSimulatorStore.getState().tracks[0].keyframes).toHaveLength(2);

    store.toggleTrackLock(id);
    track = useSimulatorStore.getState().tracks[0];
    expect(track.locked).toBe(true);
    expect(track.motionState).toBe('idle');

    store.recordMotionSample(id, [2.0, 0.35, -0.4], 0.8);
    expect(useSimulatorStore.getState().tracks[0].keyframes).toHaveLength(2);

    // Unlock, start playback, then lock mid-playback -> stops playback
    store.toggleTrackLock(id);
    store.toggleMotionPlayback(id);
    expect(useSimulatorStore.getState().tracks[0].motionState).toBe('playing');

    store.toggleTrackLock(id);
    expect(useSimulatorStore.getState().tracks[0].motionState).toBe('idle');
  });

  it('guards setTrackVolume and setMasterVolume against NaN and non-finite inputs', () => {
    const store = useSimulatorStore.getState();
    const id = store.tracks[0].id;

    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      store.setTrackVolume(id, bad);
      const trackVol = useSimulatorStore.getState().tracks[0].volume;
      expect(Number.isFinite(trackVol)).toBe(true);
      expect(trackVol).toBeGreaterThanOrEqual(0);
      expect(trackVol).toBeLessThanOrEqual(1);

      store.setMasterVolume(bad);
      const masterVol = useSimulatorStore.getState().masterVolume;
      expect(Number.isFinite(masterVol)).toBe(true);
      expect(masterVol).toBeGreaterThanOrEqual(0);
      expect(masterVol).toBeLessThanOrEqual(1);
    }
  });
});
