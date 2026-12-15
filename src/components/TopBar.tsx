import { useEffect, useRef } from 'react';
import {
  Headphones,
  Move,
  Moon,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Sun,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { useSimulatorStore } from '../store/useSimulatorStore';

export function TopBar() {
  const tracks = useSimulatorStore((s) => s.tracks);
  const interactionMode = useSimulatorStore((s) => s.interactionMode);
  const headSubMode = useSimulatorStore((s) => s.headSubMode);
  const theme = useSimulatorStore((s) => s.theme);
  const masterVolume = useSimulatorStore((s) => s.masterVolume);
  const masterMuted = useSimulatorStore((s) => s.masterMuted);
  const audioStatus = useSimulatorStore((s) => s.audioStatus);

  const setInteractionMode = useSimulatorStore((s) => s.setInteractionMode);
  const setHeadSubMode = useSimulatorStore((s) => s.setHeadSubMode);
  const resetHeadPose = useSimulatorStore((s) => s.resetHeadPose);
  const toggleTheme = useSimulatorStore((s) => s.toggleTheme);
  const setMasterVolume = useSimulatorStore((s) => s.setMasterVolume);
  const toggleMasterMute = useSimulatorStore((s) => s.toggleMasterMute);
  const toggleTrackPlay = useSimulatorStore((s) => s.toggleTrackPlay);

  const isAnyPlaying = tracks.some((t) => t.isPlaying);

  const leftMeterRef = useRef<HTMLDivElement>(null);
  const rightMeterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let rafId = 0;

    const updateMeters = () => {
      const { left, right } = audioEngine.getMasterLevels();
      if (leftMeterRef.current) {
        const clampedL = Math.min(1, Math.max(0, left));
        leftMeterRef.current.setAttribute('data-level', clampedL.toFixed(4));
        leftMeterRef.current.setAttribute('aria-valuenow', clampedL.toFixed(4));
        leftMeterRef.current.style.setProperty('--meter-level', String(clampedL));
      }
      if (rightMeterRef.current) {
        const clampedR = Math.min(1, Math.max(0, right));
        rightMeterRef.current.setAttribute('data-level', clampedR.toFixed(4));
        rightMeterRef.current.setAttribute('aria-valuenow', clampedR.toFixed(4));
        rightMeterRef.current.style.setProperty('--meter-level', String(clampedR));
      }
      rafId = requestAnimationFrame(updateMeters);
    };

    rafId = requestAnimationFrame(updateMeters);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handleMasterPlay = () => {
    void audioEngine.unlock();
    if (isAnyPlaying) {
      for (const track of tracks) {
        if (track.isPlaying) {
          toggleTrackPlay(track.id);
        }
      }
    } else {
      for (const track of tracks) {
        if (!track.isPlaying) {
          toggleTrackPlay(track.id);
        }
      }
    }
  };

  return (
    <header className="top-bar neu-raised">
      <div className="top-bar-group">
        <div className="brand-title">
          <Headphones size={18} color="var(--accent-primary)" />
          <span>Binaural 3D ASMR</span>
        </div>
        <span className="status-pill neu-well" title="Web Audio Engine Status">
          <span
            className={`status-dot ${audioStatus === 'running' ? 'live' : ''}`}
          />
          {audioStatus === 'running' ? 'Live' : 'Ready'}
        </span>
      </div>

      <div className="top-bar-group">
        <div
          className="segmented-control neu-well"
          role="group"
          aria-label="Interaction Mode"
        >
          <button
            type="button"
            data-testid="mode-move-tracks"
            className="neu-btn neu-btn-pill"
            aria-pressed={interactionMode === 'move-tracks'}
            onClick={() => setInteractionMode('move-tracks')}
            title="Move Tracks (T)"
          >
            <Move size={14} />
            <span>Move Tracks</span>
          </button>
          <button
            type="button"
            data-testid="mode-move-head"
            className="neu-btn neu-btn-pill"
            aria-pressed={interactionMode === 'move-head'}
            onClick={() => setInteractionMode('move-head')}
            title="Move Head (H)"
          >
            <User size={14} />
            <span>Move Head</span>
          </button>
        </div>

        {interactionMode === 'move-head' && (
          <div
            className="segmented-control neu-well"
            role="group"
            aria-label="Head Submode"
          >
            <button
              type="button"
              data-testid="head-submode-rotate"
              className="neu-btn neu-btn-pill"
              aria-pressed={headSubMode === 'rotate'}
              onClick={() => setHeadSubMode('rotate')}
            >
              <RotateCw size={14} />
              <span>Rotate</span>
            </button>
            <button
              type="button"
              data-testid="head-submode-translate"
              className="neu-btn neu-btn-pill"
              aria-pressed={headSubMode === 'translate'}
              onClick={() => setHeadSubMode('translate')}
            >
              <Move size={14} />
              <span>Translate</span>
            </button>
          </div>
        )}

        <button
          type="button"
          data-testid="reset-head-btn"
          className="neu-btn neu-btn-pill"
          onClick={resetHeadPose}
          title="Reset Head Pose"
        >
          <RotateCcw size={14} />
          <span>Reset Head</span>
        </button>
      </div>

      <div className="top-bar-group">
        <button
          type="button"
          data-testid="master-play-btn"
          className="neu-btn neu-btn-pill neu-btn-accent"
          aria-pressed={isAnyPlaying}
          onClick={handleMasterPlay}
          title="Master Play / Pause"
        >
          {isAnyPlaying ? <Pause size={15} /> : <Play size={15} />}
          <span>{isAnyPlaying ? 'Pause' : 'Play'}</span>
        </button>

        <button
          type="button"
          className="neu-btn neu-btn-icon neu-btn-pill"
          aria-pressed={masterMuted}
          onClick={toggleMasterMute}
          title={masterMuted ? 'Unmute Master' : 'Mute Master'}
        >
          {masterMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>

        <div style={{ width: 88 }}>
          <input
            type="range"
            data-testid="master-volume-slider"
            className="neu-slider"
            aria-label="Master Volume"
            min={0}
            max={1}
            step={0.01}
            value={masterVolume}
            onChange={(e) => setMasterVolume(Number(e.target.value))}
          />
        </div>

        <div className="ear-meters neu-well" aria-label="Binaural Ear Meters">
          <div
            ref={leftMeterRef}
            data-testid="ear-meter-left"
            data-level="0.0000"
            role="meter"
            aria-label="Left Ear Level"
            aria-valuemin={0}
            aria-valuemax={1}
            aria-valuenow={0}
            className="ear-meter"
          >
            <span>L</span>
            <div className="ear-meter-track">
              <div className="ear-meter-fill" />
            </div>
          </div>
          <div
            ref={rightMeterRef}
            data-testid="ear-meter-right"
            data-level="0.0000"
            role="meter"
            aria-label="Right Ear Level"
            aria-valuemin={0}
            aria-valuemax={1}
            aria-valuenow={0}
            className="ear-meter"
          >
            <span>R</span>
            <div className="ear-meter-track">
              <div className="ear-meter-fill" />
            </div>
          </div>
        </div>

        <button
          type="button"
          data-testid="theme-toggle"
          className="neu-btn neu-btn-icon neu-btn-pill"
          onClick={toggleTheme}
          aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
          title={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
        >
          {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
        </button>
      </div>
    </header>
  );
}
