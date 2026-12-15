import { Compass, Lock } from 'lucide-react';
import { computeBinauralParams } from '../spatial/triangulation';
import { useSimulatorStore } from '../store/useSimulatorStore';

export function TriangulationHUD() {
  const tracks = useSimulatorStore((s) => s.tracks);
  const selectedTrackId = useSimulatorStore((s) => s.selectedTrackId);
  const headPose = useSimulatorStore((s) => s.headPose);
  const updateTrackPosition = useSimulatorStore((s) => s.updateTrackPosition);

  const selectedTrack =
    tracks.find((t) => t.id === selectedTrackId) ?? tracks[0] ?? null;

  const params = selectedTrack
    ? computeBinauralParams(headPose, selectedTrack.position)
    : null;

  return (
    <aside className="telemetry-hud neu-glass" data-testid="telemetry-hud">
      <div className="telemetry-header">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Compass size={14} color="var(--accent-primary)" />
          <span>Triangulation HUD</span>
        </span>
        {selectedTrack?.locked && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              color: 'var(--accent-amber)',
            }}
          >
            <Lock size={12} />
            <span>Pinned</span>
          </span>
        )}
      </div>

      {selectedTrack && params ? (
        <>
          <div className="telemetry-coords" data-testid="telemetry-coords">
            X: {selectedTrack.position[0].toFixed(2)} &nbsp; Y:{' '}
            {selectedTrack.position[1].toFixed(2)} &nbsp; Z:{' '}
            {selectedTrack.position[2].toFixed(2)}
            <br />
            Azimuth: {params.azimuthDeg.toFixed(1)}° &nbsp;|&nbsp; Elev:{' '}
            {params.elevationDeg.toFixed(1)}°
          </div>

          <div className="telemetry-metrics">
            <span>
              L Ear: {params.distanceLeft.toFixed(2)}m (
              {Math.round(params.gainLeft * 100)}%)
            </span>
            <span>
              R Ear: {params.distanceRight.toFixed(2)}m (
              {Math.round(params.gainRight * 100)}%)
            </span>
          </div>

          <label className="elevation-row">
            <span>Y</span>
            <input
              type="range"
              data-testid="elevation-slider"
              className="neu-slider"
              aria-label="Track Elevation Y"
              min={-2.5}
              max={2.5}
              step={0.05}
              value={selectedTrack.position[1]}
              disabled={selectedTrack.locked}
              onChange={(e) => {
                if (selectedTrack.locked) return;
                const nextY = Number(e.target.value);
                updateTrackPosition(selectedTrack.id, [
                  selectedTrack.position[0],
                  nextY,
                  selectedTrack.position[2],
                ]);
              }}
            />
            <span style={{ minWidth: 38, textAlign: 'right' }}>
              {selectedTrack.position[1].toFixed(2)}
            </span>
          </label>
        </>
      ) : (
        <div className="telemetry-coords" data-testid="telemetry-coords">
          No track selected
        </div>
      )}
    </aside>
  );
}
