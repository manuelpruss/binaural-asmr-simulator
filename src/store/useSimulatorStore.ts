import { create } from 'zustand';
import { sampleKeyframe } from '../spatial/motionRecorder';
import type {
  AudioStatus,
  HeadPose,
  HeadSubMode,
  InteractionMode,
  SoundPresetId,
  ThemeMode,
  Track,
  Vec3,
} from '../types/simulator';

export interface AddTrackOptions {
  name?: string;
  position?: Vec3;
  color?: string;
  customAudioName?: string;
}

export interface SimulatorState {
  tracks: Track[];
  headPose: HeadPose;
  interactionMode: InteractionMode;
  headSubMode: HeadSubMode;
  theme: ThemeMode;
  masterVolume: number;
  masterMuted: boolean;
  selectedTrackId: string | null;
  audioStatus: AudioStatus;

  addTrack: (preset?: SoundPresetId, options?: AddTrackOptions) => string;
  removeTrack: (id: string) => void;
  updateTrackPosition: (id: string, pos: Vec3) => void;
  setTrackVolume: (id: string, volume: number) => void;
  toggleTrackMute: (id: string) => void;
  toggleTrackSolo: (id: string) => void;
  toggleTrackPlay: (id: string) => void;
  toggleTrackLock: (id: string) => void;
  setTrackPreset: (
    id: string,
    preset: SoundPresetId,
    customAudioName?: string,
  ) => void;
  startMotionRecording: (id: string) => void;
  recordMotionSample: (id: string, pos: Vec3, elapsedSec: number) => void;
  stopMotionRecording: (id: string, durationSec?: number) => void;
  toggleMotionPlayback: (id: string) => void;
  toggleMotionLoop: (id: string) => void;
  clearMotionRecording: (id: string) => void;
  setHeadPose: (pose: Partial<HeadPose>) => void;
  resetHeadPose: () => void;
  setInteractionMode: (mode: InteractionMode) => void;
  setHeadSubMode: (subMode: HeadSubMode) => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setMasterVolume: (volume: number) => void;
  toggleMasterMute: () => void;
  selectTrack: (id: string | null) => void;
  setAudioStatus: (status: AudioStatus) => void;
}

const PRESET_META: Record<SoundPresetId, { name: string; color: string }> = {
  fly: { name: 'Mosca (Fly Buzz)', color: '#6366f1' },
  rain: { name: 'Lluvia Suave', color: '#38bdf8' },
  brush: { name: 'Susurro / Brocha', color: '#ec4899' },
  tapping: { name: 'Tapping Madera', color: '#f59e0b' },
  crinkle: { name: 'Papel / Crinkle', color: '#10b981' },
  drone: { name: 'Drone Cálido', color: '#8b5cf6' },
  file: { name: 'Audio Local', color: '#14b8a6' },
};

const DEFAULT_HEAD_POSE: HeadPose = {
  position: [0, 0, 0],
  quaternion: [0, 0, 0, 1],
};

let nextTrackCounter = 1;

function createTrackId(): string {
  const id = `track-${nextTrackCounter}`;
  nextTrackCounter += 1;
  return id;
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.min(1, Math.max(0, val));
}

export function computeEffectiveTrackGain(
  track: Track,
  allTracks: Track[],
): number {
  const anySolo = allTracks.some((t) => t.solo);
  const audible = anySolo ? track.solo && !track.muted : !track.muted;
  return audible ? track.volume : 0;
}

function createInitialMoscaTrack(): Track {
  return {
    id: 'track-mosca-default',
    name: 'Mosca (Fly Buzz)',
    preset: 'fly',
    color: PRESET_META.fly.color,
    position: [-1.6, 0.35, -0.4],
    volume: 0.8,
    muted: false,
    solo: false,
    isPlaying: false,
    locked: false,
    motionState: 'idle',
    keyframes: [],
    motionDuration: 0,
    motionLoop: true,
  };
}

export function createInitialSimulatorData() {
  const defaultTrack = createInitialMoscaTrack();
  return {
    tracks: [defaultTrack],
    headPose: {
      position: [...DEFAULT_HEAD_POSE.position] as Vec3,
      quaternion: [...DEFAULT_HEAD_POSE.quaternion] as HeadPose['quaternion'],
    },
    interactionMode: 'move-tracks' as InteractionMode,
    headSubMode: 'rotate' as HeadSubMode,
    theme: 'light' as ThemeMode,
    masterVolume: 0.85,
    masterMuted: false,
    selectedTrackId: defaultTrack.id,
    audioStatus: 'locked' as AudioStatus,
  };
}

export const useSimulatorStore = create<SimulatorState>((set, get) => ({
  ...createInitialSimulatorData(),

  addTrack: (preset = 'rain', options) => {
    const id = createTrackId();
    const meta = PRESET_META[preset];
    const index = get().tracks.length;
    const angle = (index * 2.1) % (Math.PI * 2);
    const defaultPos: Vec3 = [
      Number((Math.cos(angle) * 1.8).toFixed(2)),
      0.25,
      Number((Math.sin(angle) * 1.4 - 0.3).toFixed(2)),
    ];

    const newTrack: Track = {
      id,
      name: options?.name ?? options?.customAudioName ?? meta.name,
      preset,
      color: options?.color ?? meta.color,
      position: options?.position ? [...options.position] : defaultPos,
      volume: 0.75,
      muted: false,
      solo: false,
      isPlaying: false,
      locked: false,
      motionState: 'idle',
      keyframes: [],
      motionDuration: 0,
      motionLoop: true,
      ...(options?.customAudioName
        ? { customAudioName: options.customAudioName }
        : {}),
    };

    set((state) => ({
      tracks: [...state.tracks, newTrack],
      selectedTrackId: id,
    }));

    return id;
  },

  removeTrack: (id) =>
    set((state) => {
      const remaining = state.tracks.filter((t) => t.id !== id);
      const selectedTrackId =
        state.selectedTrackId === id
          ? (remaining[0]?.id ?? null)
          : state.selectedTrackId;
      return { tracks: remaining, selectedTrackId };
    }),

  updateTrackPosition: (id, pos) =>
    set((state) => ({
      tracks: state.tracks.map((t) => {
        if (t.id !== id) return t;
        // Lock/Pin guard: locked tracks cannot be moved
        if (t.locked) return t;
        return { ...t, position: [pos[0], pos[1], pos[2]] };
      }),
    })),

  setTrackVolume: (id, volume) =>
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === id ? { ...t, volume: clamp01(volume) } : t,
      ),
    })),

  toggleTrackMute: (id) =>
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === id ? { ...t, muted: !t.muted } : t,
      ),
    })),

  toggleTrackSolo: (id) =>
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === id ? { ...t, solo: !t.solo } : t,
      ),
    })),

  toggleTrackPlay: (id) =>
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === id ? { ...t, isPlaying: !t.isPlaying } : t,
      ),
    })),

  toggleTrackLock: (id) =>
    set((state) => ({
      tracks: state.tracks.map((t) => {
        if (t.id !== id) return t;
        const nextLocked = !t.locked;
        if (nextLocked && t.motionState !== 'idle') {
          const lastT =
            t.keyframes.length > 0 ? t.keyframes[t.keyframes.length - 1].t : 0;
          return {
            ...t,
            locked: true,
            motionState: 'idle',
            motionDuration:
              t.motionState === 'recording'
                ? Math.max(t.motionDuration, lastT)
                : t.motionDuration,
          };
        }
        return { ...t, locked: nextLocked };
      }),
    })),

  setTrackPreset: (id, preset, customAudioName) =>
    set((state) => ({
      tracks: state.tracks.map((t) => {
        if (t.id !== id) return t;
        const meta = PRESET_META[preset];
        return {
          ...t,
          preset,
          color: meta.color,
          name: preset === 'file' ? (customAudioName ?? meta.name) : meta.name,
          customAudioName: preset === 'file' ? customAudioName : undefined,
        };
      }),
    })),

  startMotionRecording: (id) =>
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === id && !t.locked
          ? {
              ...t,
              motionState: 'recording',
              keyframes: [{ t: 0, pos: [...t.position] as Vec3 }],
              motionDuration: 0,
            }
          : t,
      ),
    })),

  recordMotionSample: (id, pos, elapsedSec) =>
    set((state) => ({
      tracks: state.tracks.map((t) => {
        if (t.id !== id || t.locked || t.motionState !== 'recording') return t;
        const nextKeyframes = sampleKeyframe(t.keyframes, pos, elapsedSec);
        if (nextKeyframes === t.keyframes) return t;
        return { ...t, keyframes: nextKeyframes };
      }),
    })),

  stopMotionRecording: (id, durationSec) =>
    set((state) => ({
      tracks: state.tracks.map((t) => {
        if (t.id !== id || t.motionState !== 'recording') return t;
        const lastT =
          t.keyframes.length > 0 ? t.keyframes[t.keyframes.length - 1].t : 0;
        const motionDuration = Math.max(lastT, durationSec ?? lastT);
        return {
          ...t,
          motionState: 'idle',
          motionDuration,
        };
      }),
    })),

  toggleMotionPlayback: (id) =>
    set((state) => ({
      tracks: state.tracks.map((t) => {
        if (t.id !== id) return t;
        if (t.motionState === 'playing') {
          return { ...t, motionState: 'idle' };
        }
        if (t.locked || t.keyframes.length < 2) {
          return { ...t, motionState: 'idle' };
        }
        const lastT = t.keyframes[t.keyframes.length - 1].t;
        return {
          ...t,
          motionState: 'playing',
          motionDuration: t.motionDuration > 0 ? t.motionDuration : lastT,
        };
      }),
    })),

  toggleMotionLoop: (id) =>
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === id ? { ...t, motionLoop: !t.motionLoop } : t,
      ),
    })),

  clearMotionRecording: (id) =>
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === id
          ? {
              ...t,
              motionState: 'idle',
              keyframes: [],
              motionDuration: 0,
            }
          : t,
      ),
    })),

  setHeadPose: (pose) =>
    set((state) => ({
      headPose: {
        position: pose.position
          ? ([...pose.position] as Vec3)
          : state.headPose.position,
        quaternion: pose.quaternion
          ? ([...pose.quaternion] as HeadPose['quaternion'])
          : state.headPose.quaternion,
      },
    })),

  resetHeadPose: () =>
    set({
      headPose: {
        position: [...DEFAULT_HEAD_POSE.position] as Vec3,
        quaternion: [...DEFAULT_HEAD_POSE.quaternion] as HeadPose['quaternion'],
      },
    }),

  setInteractionMode: (interactionMode) => set({ interactionMode }),

  setHeadSubMode: (headSubMode) => set({ headSubMode }),

  setTheme: (theme) => set({ theme }),

  toggleTheme: () =>
    set((state) => ({ theme: state.theme === 'light' ? 'dark' : 'light' })),

  setMasterVolume: (masterVolume) => set({ masterVolume: clamp01(masterVolume) }),

  toggleMasterMute: () =>
    set((state) => ({ masterMuted: !state.masterMuted })),

  selectTrack: (selectedTrackId) => set({ selectedTrackId }),

  setAudioStatus: (audioStatus) => set({ audioStatus }),
}));
