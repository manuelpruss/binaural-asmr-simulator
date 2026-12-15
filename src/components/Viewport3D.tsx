import { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import { BinauralScene } from '../scene/BinauralScene';
import { type SimulatorState, useSimulatorStore } from '../store/useSimulatorStore';

export interface Viewport3DProps {
  onFrameSync?: (state: SimulatorState) => void;
  className?: string;
}

export function Viewport3D({ onFrameSync, className }: Viewport3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<BinauralScene | null>(null);
  const onFrameSyncRef = useRef(onFrameSync);
  onFrameSyncRef.current = onFrameSync;

  const theme = useSimulatorStore((s) => s.theme);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const scene = new BinauralScene(canvas, {
      onFrameSync: (state) => onFrameSyncRef.current?.(state),
    });
    sceneRef.current = scene;

    const rect = container.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      scene.resize(rect.width, rect.height);
    }

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          scene.resize(width, height);
        }
      }
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const store = useSimulatorStore.getState();

      if (e.code === 'KeyT') {
        store.setInteractionMode('move-tracks');
      } else if (e.code === 'KeyH') {
        store.setInteractionMode('move-head');
      } else if (e.code === 'Space') {
        if (target && (target.tagName === 'BUTTON' || target.closest('button'))) {
          return;
        }
        e.preventDefault();
        void audioEngine.unlock();
        if (store.selectedTrackId) {
          store.toggleTrackPlay(store.selectedTrackId);
        } else if (store.tracks.length > 0) {
          store.toggleTrackPlay(store.tracks[0].id);
        } else {
          store.toggleMasterMute();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
      }}
    >
      <canvas
        ref={canvasRef}
        data-testid="viewport-canvas"
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          outline: 'none',
          touchAction: 'none',
        }}
      />
    </div>
  );
}
