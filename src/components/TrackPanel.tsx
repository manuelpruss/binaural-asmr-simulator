import { useRef } from 'react';
import {
  Circle,
  Lock,
  Pause,
  Play,
  Plus,
  Repeat,
  Square,
  Trash2,
  Unlock,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { useSimulatorStore } from '../store/useSimulatorStore';
import type { SoundPresetId, Track } from '../types/simulator';

const PRESET_OPTIONS: { value: SoundPresetId; label: string }[] = [
  { value: 'fly', label: 'Mosca (Fly Buzz)' },
  { value: 'rain', label: 'Lluvia Suave (Rain)' },
  { value: 'brush', label: 'Susurro / Brocha' },
  { value: 'tapping', label: 'Tapping Madera' },
  { value: 'crinkle', label: 'Papel / Crinkle' },
  { value: 'drone', label: 'Drone Cálido' },
  { value: 'file', label: 'Audio Local (File)' },
];

interface TrackCardProps {
  track: Track;
  index: number;
  isSelected: boolean;
}

function TrackCard({ track, index, isSelected }: TrackCardProps) {
  const selectTrack = useSimulatorStore((s) => s.selectTrack);
  const setTrackPreset = useSimulatorStore((s) => s.setTrackPreset);
  const toggleTrackPlay = useSimulatorStore((s) => s.toggleTrackPlay);
  const toggleTrackLock = useSimulatorStore((s) => s.toggleTrackLock);
  const toggleTrackMute = useSimulatorStore((s) => s.toggleTrackMute);
  const toggleTrackSolo = useSimulatorStore((s) => s.toggleTrackSolo);
  const setTrackVolume = useSimulatorStore((s) => s.setTrackVolume);
  const removeTrack = useSimulatorStore((s) => s.removeTrack);
  const startMotionRecording = useSimulatorStore((s) => s.startMotionRecording);
  const stopMotionRecording = useSimulatorStore((s) => s.stopMotionRecording);
  const toggleMotionPlayback = useSimulatorStore((s) => s.toggleMotionPlayback);
  const toggleMotionLoop = useSimulatorStore((s) => s.toggleMotionLoop);
  const clearMotionRecording = useSimulatorStore((s) => s.clearMotionRecording);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      await audioEngine.unlock();
      await audioEngine.loadCustomAudio(track.id, file);
      setTrackPreset(track.id, 'file', file.name);
    } catch (err) {
      console.warn('Failed to load custom audio file:', err);
    } finally {
      input.value = '';
    }
  };

  return (
    <div
      data-testid={`track-card-${index}`}
      className={`track-card neu-raised-sm ${isSelected ? 'selected' : ''}`}
      onClick={() => selectTrack(track.id)}
    >
      <div className="track-card-top">
        <div className="track-title-wrap">
          <span
            className="track-color-dot"
            style={{ backgroundColor: track.color }}
          />
          <span className="track-name" title={track.name}>
            {track.name}
          </span>
        </div>

        <button
          type="button"
          data-testid="track-delete-btn"
          className="neu-btn neu-btn-icon neu-btn-danger"
          onClick={(e) => {
            e.stopPropagation();
            removeTrack(track.id);
          }}
          aria-label={`Delete ${track.name}`}
          title="Delete Track"
        >
          <Trash2 size={14} />
        </button>
      </div>

      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <select
          data-testid="track-preset-select"
          className="neu-select"
          aria-label="Sound Preset"
          value={track.preset}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            const nextPreset = e.target.value as SoundPresetId;
            setTrackPreset(
              track.id,
              nextPreset,
              nextPreset === 'file' ? track.customAudioName : undefined,
            );
          }}
        >
          {PRESET_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        {track.preset === 'file' && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
            <button
              type="button"
              className="neu-btn neu-btn-icon"
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
              title="Upload Audio File"
              aria-label="Upload Audio File"
            >
              <Upload size={14} />
            </button>
          </>
        )}
      </div>

      <div className="track-controls-row">
        <div className="track-btn-group">
          <button
            type="button"
            data-testid="track-play-btn"
            className="neu-btn neu-btn-icon neu-btn-accent"
            aria-pressed={track.isPlaying}
            onClick={(e) => {
              e.stopPropagation();
              void audioEngine.unlock();
              toggleTrackPlay(track.id);
            }}
            title={track.isPlaying ? 'Pause Track' : 'Play Track'}
          >
            {track.isPlaying ? <Pause size={14} /> : <Play size={14} />}
          </button>

          <button
            type="button"
            data-testid="track-lock-btn"
            className="neu-btn neu-btn-icon neu-btn-amber"
            aria-pressed={track.locked}
            onClick={(e) => {
              e.stopPropagation();
              toggleTrackLock(track.id);
            }}
            title={track.locked ? 'Unlock Position' : 'Lock / Pin Position'}
          >
            {track.locked ? <Lock size={14} /> : <Unlock size={14} />}
          </button>

          <button
            type="button"
            data-testid="track-mute-btn"
            className="neu-btn neu-btn-icon neu-btn-danger"
            aria-pressed={track.muted}
            onClick={(e) => {
              e.stopPropagation();
              toggleTrackMute(track.id);
            }}
            title={track.muted ? 'Unmute Track' : 'Mute Track'}
          >
            {track.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>

          <button
            type="button"
            data-testid="track-solo-btn"
            className="neu-btn neu-btn-indigo"
            aria-pressed={track.solo}
            onClick={(e) => {
              e.stopPropagation();
              toggleTrackSolo(track.id);
            }}
            title={track.solo ? 'Unsolo Track' : 'Solo Track'}
            style={{ padding: '5px 9px', fontSize: '0.72rem', fontWeight: 700 }}
          >
            S
          </button>
        </div>

        <span
          style={{
            fontSize: '0.7rem',
            color: 'var(--text-muted)',
            fontFamily: 'monospace',
          }}
        >
          [{track.position[0].toFixed(1)}, {track.position[1].toFixed(1)},{' '}
          {track.position[2].toFixed(1)}]
        </span>
      </div>

      <label
        className="track-volume-row"
        onClick={(e) => e.stopPropagation()}
      >
        <span>Vol</span>
        <input
          type="range"
          data-testid="track-volume-slider"
          className="neu-slider"
          aria-label="Track Volume"
          min={0}
          max={1}
          step={0.01}
          value={track.volume}
          onChange={(e) => setTrackVolume(track.id, Number(e.target.value))}
        />
        <span style={{ minWidth: 32, textAlign: 'right' }}>
          {Math.round(track.volume * 100)}%
        </span>
      </label>

      <div className="track-motion-row">
        <div className="track-btn-group">
          <button
            type="button"
            data-testid="track-record-btn"
            className="neu-btn neu-btn-icon neu-btn-recording"
            aria-pressed={track.motionState === 'recording'}
            disabled={track.locked}
            onClick={(e) => {
              e.stopPropagation();
              if (track.motionState === 'recording') {
                stopMotionRecording(track.id);
              } else {
                startMotionRecording(track.id);
              }
            }}
            title={
              track.motionState === 'recording'
                ? 'Stop Recording Motion'
                : 'Record 3D Motion'
            }
          >
            {track.motionState === 'recording' ? (
              <Square size={13} />
            ) : (
              <Circle size={13} fill="currentColor" />
            )}
          </button>

          <button
            type="button"
            data-testid="track-motion-play-btn"
            className="neu-btn neu-btn-icon neu-btn-accent"
            aria-pressed={track.motionState === 'playing'}
            disabled={track.keyframes.length === 0 || track.locked}
            onClick={(e) => {
              e.stopPropagation();
              toggleMotionPlayback(track.id);
            }}
            title={
              track.motionState === 'playing'
                ? 'Pause Motion'
                : 'Play Recorded Motion'
            }
          >
            {track.motionState === 'playing' ? (
              <Pause size={13} />
            ) : (
              <Play size={13} />
            )}
          </button>

          <button
            type="button"
            data-testid="track-motion-loop-btn"
            className="neu-btn neu-btn-icon neu-btn-accent"
            aria-pressed={track.motionLoop}
            onClick={(e) => {
              e.stopPropagation();
              toggleMotionLoop(track.id);
            }}
            title="Loop Motion"
          >
            <Repeat size={13} />
          </button>

          <button
            type="button"
            data-testid="track-motion-clear-btn"
            className="neu-btn neu-btn-icon neu-btn-danger"
            disabled={track.keyframes.length === 0}
            onClick={(e) => {
              e.stopPropagation();
              clearMotionRecording(track.id);
            }}
            title="Clear Recorded Motion"
          >
            <Trash2 size={13} />
          </button>
        </div>

        <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
          {track.motionState === 'recording'
            ? 'REC…'
            : track.keyframes.length > 0
              ? `${track.keyframes.length} pts`
              : 'No path'}
        </span>
      </div>
    </div>
  );
}

export function TrackPanel() {
  const tracks = useSimulatorStore((s) => s.tracks);
  const selectedTrackId = useSimulatorStore((s) => s.selectedTrackId);
  const addTrack = useSimulatorStore((s) => s.addTrack);

  return (
    <aside className="track-panel neu-raised" aria-label="Tracks & Mix">
      <div className="track-panel-header">
        <span style={{ fontSize: '0.9rem', fontWeight: 700 }}>
          Sound Tracks ({tracks.length})
        </span>
        <button
          type="button"
          data-testid="add-track-btn"
          className="neu-btn neu-btn-pill neu-btn-primary"
          onClick={() => addTrack('rain')}
        >
          <Plus size={15} />
          <span>Add Track</span>
        </button>
      </div>

      <div className="track-list">
        {tracks.map((track, idx) => (
          <TrackCard
            key={track.id}
            track={track}
            index={idx}
            isSelected={track.id === selectedTrackId}
          />
        ))}
      </div>
    </aside>
  );
}
