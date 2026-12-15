import { useSimulatorStore } from '../store/useSimulatorStore';

export function MixConsole() {
  const tracks = useSimulatorStore((s) => s.tracks);
  const selectedTrackId = useSimulatorStore((s) => s.selectedTrackId);
  const selectTrack = useSimulatorStore((s) => s.selectTrack);

  return (
    <footer className="mix-console neu-raised-sm" aria-label="Mix Overview">
      <div className="mix-pills">
        {tracks.map((track) => {
          const isSelected = track.id === selectedTrackId;
          return (
            <button
              key={track.id}
              type="button"
              className="mix-pill neu-btn"
              aria-pressed={isSelected}
              onClick={() => selectTrack(track.id)}
              style={{
                opacity: track.muted ? 0.5 : 1,
              }}
            >
              <span
                className="track-color-dot"
                style={{ backgroundColor: track.color }}
              />
              <span>{track.name}</span>
              <span style={{ color: 'var(--text-muted)' }}>
                {track.muted ? 'M' : `${Math.round(track.volume * 100)}%`}
              </span>
            </button>
          );
        })}
      </div>

      <div className="shortcut-hints">
        <span>
          <strong>T</strong> Tracks
        </span>
        <span>
          <strong>H</strong> Head
        </span>
        <span>
          <strong>Space</strong> Play/Pause
        </span>
        <span>
          <strong>Shift+Drag</strong> Elevation
        </span>
      </div>
    </footer>
  );
}
