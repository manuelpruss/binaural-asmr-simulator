import { useCallback, useEffect } from 'react';
import { audioEngine } from './audio/AudioEngine';
import { MixConsole } from './components/MixConsole';
import { TopBar } from './components/TopBar';
import { TrackPanel } from './components/TrackPanel';
import { TriangulationHUD } from './components/TriangulationHUD';
import { Viewport3D } from './components/Viewport3D';
import { type SimulatorState, useSimulatorStore } from './store/useSimulatorStore';

export function App() {
  const theme = useSimulatorStore((s) => s.theme);
  const tracks = useSimulatorStore((s) => s.tracks);
  const headPose = useSimulatorStore((s) => s.headPose);
  const masterVolume = useSimulatorStore((s) => s.masterVolume);
  const masterMuted = useSimulatorStore((s) => s.masterMuted);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    audioEngine.setOnStatusChange((status) => {
      useSimulatorStore.getState().setAudioStatus(status);
    });
  }, []);

  useEffect(() => {
    audioEngine.syncState({
      tracks,
      headPose,
      masterVolume,
      masterMuted,
    });
  }, [tracks, headPose, masterVolume, masterMuted]);

  const handleFrameSync = useCallback((state: SimulatorState) => {
    audioEngine.syncState({
      tracks: state.tracks,
      headPose: state.headPose,
      masterVolume: state.masterVolume,
      masterMuted: state.masterMuted,
    });
  }, []);

  return (
    <div className="app-shell" data-theme={theme}>
      <TopBar />

      <main className="workspace">
        <section className="viewport-card neu-raised" aria-label="3D Binaural Stage">
          <Viewport3D onFrameSync={handleFrameSync} />
          <TriangulationHUD />
        </section>

        <TrackPanel />
      </main>

      <MixConsole />
    </div>
  );
}

export default App;
