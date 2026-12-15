import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { interpolateMotion } from '../spatial/motionRecorder';
import { computeBinauralParams } from '../spatial/triangulation';
import {
  computeEffectiveTrackGain,
  type SimulatorState,
  useSimulatorStore,
} from '../store/useSimulatorStore';
import type { ThemeMode, Vec3 } from '../types/simulator';
import { HeadMesh } from './HeadMesh';
import { MotionTrailMesh } from './MotionTrailMesh';
import { TrackNodeMesh } from './TrackNodeMesh';

export interface BinauralSceneOptions {
  onFrameSync?: (state: SimulatorState) => void;
}

const LIGHT_BG = 0xe6eaf0;
const DARK_BG = 0x1e222a;

type DragState =
  | { kind: 'none' }
  | {
      kind: 'track';
      trackId: string;
      plane: THREE.Plane;
      offset: THREE.Vector3;
      lastClientY: number;
      wasShift: boolean;
    }
  | {
      kind: 'head-translate';
      plane: THREE.Plane;
      offset: THREE.Vector3;
      lastClientY: number;
      wasShift: boolean;
    }
  | {
      kind: 'head-rotate';
      lastClientX: number;
      lastClientY: number;
    };

export class BinauralScene {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;

  private readonly headMesh: HeadMesh;
  private readonly trackNodes = new Map<string, TrackNodeMesh>();
  private readonly motionTrails = new Map<string, MotionTrailMesh>();

  private readonly gridGroup: THREE.Group;
  private readonly gridMaterials: THREE.LineBasicMaterial[] = [];
  private readonly gridGeometries: THREE.BufferGeometry[] = [];

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly intersectPoint = new THREE.Vector3();
  private readonly leftEarWorldVec = new THREE.Vector3();
  private readonly rightEarWorldVec = new THREE.Vector3();

  private dragState: DragState = { kind: 'none' };
  private hoveredTrackId: string | null = null;
  private currentTheme: ThemeMode;

  private readonly recordingStartTimes = new Map<string, number>();
  private readonly playbackStartTimes = new Map<string, number>();

  private rafId: number | null = null;
  private lastFrameMs = performance.now();
  private startMs = performance.now();
  private isDisposed = false;

  private readonly onFrameSync?: (state: SimulatorState) => void;

  // Bound event handlers
  private readonly handlePointerDownBound: (e: PointerEvent) => void;
  private readonly handlePointerMoveBound: (e: PointerEvent) => void;
  private readonly handlePointerUpBound: (e: PointerEvent) => void;

  constructor(canvas: HTMLCanvasElement, options: BinauralSceneOptions = {}) {
    this.canvas = canvas;
    this.onFrameSync = options.onFrameSync;

    const initialState = useSimulatorStore.getState();
    this.currentTheme = initialState.theme;

    // 1. Renderer
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    // 2. Scene & Theme Backdrop/Fog
    this.scene = new THREE.Scene();
    const bgHex = this.currentTheme === 'light' ? LIGHT_BG : DARK_BG;
    this.scene.background = new THREE.Color(bgHex);
    this.scene.fog = new THREE.FogExp2(bgHex, 0.045);

    // 3. Camera (Default: [0, 2.2, 5.2] looking at [0, 0.1, 0])
    const width = Math.max(1, canvas.clientWidth || 800);
    const height = Math.max(1, canvas.clientHeight || 600);
    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    this.camera.position.set(0, 2.2, 5.2);
    this.renderer.setSize(width, height, false);

    // 4. OrbitControls
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.target.set(0, 0.1, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 2.0;
    this.controls.maxDistance = 14.0;
    this.controls.maxPolarAngle = Math.PI * 0.85;
    this.controls.update();

    // 5. 3-Point Studio Lighting
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x64748b, 0.9);
    hemiLight.position.set(0, 8, 0);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfffaf0, 1.35);
    keyLight.position.set(-4, 7, 5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 22;
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xc7d2fe, 0.55);
    fillLight.position.set(5, 3, 4);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.7);
    rimLight.position.set(0, 4, -6);
    this.scene.add(rimLight);

    // 6. Concentric Polar Spatial Grid at y = 0
    this.gridGroup = this.buildPolarGrid(this.currentTheme);
    this.scene.add(this.gridGroup);

    // 7. Central Sculpted HeadMesh
    this.headMesh = new HeadMesh(this.currentTheme);
    this.headMesh.setPose(initialState.headPose);
    this.headMesh.setGizmoVisible(
      initialState.interactionMode === 'move-head',
      initialState.headSubMode,
    );
    this.scene.add(this.headMesh.group);

    // 8. Pointer Listeners
    this.handlePointerDownBound = this.onPointerDown.bind(this);
    this.handlePointerMoveBound = this.onPointerMove.bind(this);
    this.handlePointerUpBound = this.onPointerUp.bind(this);

    this.canvas.addEventListener('pointerdown', this.handlePointerDownBound);
    window.addEventListener('pointermove', this.handlePointerMoveBound);
    window.addEventListener('pointerup', this.handlePointerUpBound);
    window.addEventListener('pointercancel', this.handlePointerUpBound);

    // 9. Start animation loop
    this.animate();
  }

  private buildPolarGrid(theme: ThemeMode): THREE.Group {
    const group = new THREE.Group();
    group.name = 'SpatialPolarGrid';

    const ringColor = theme === 'light' ? 0x94a3b8 : 0x475569;
    const axisColor = theme === 'light' ? 0x64748b : 0x334155;

    const ringMat = new THREE.LineBasicMaterial({
      color: ringColor,
      transparent: true,
      opacity: theme === 'light' ? 0.35 : 0.45,
    });
    const axisMat = new THREE.LineBasicMaterial({
      color: axisColor,
      transparent: true,
      opacity: theme === 'light' ? 0.28 : 0.38,
    });
    this.gridMaterials.push(ringMat, axisMat);

    const radii = [1.5, 3.0, 4.5, 6.0];
    const segments = 72;
    for (const r of radii) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= segments; i++) {
        const theta = (i / segments) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(theta) * r, 0, Math.sin(theta) * r));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      this.gridGeometries.push(geo);
      group.add(new THREE.Line(geo, ringMat));
    }

    // 8 radial ticks
    const maxR = 6.2;
    for (let i = 0; i < 8; i++) {
      const theta = (i / 8) * Math.PI * 2;
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(Math.cos(theta) * 0.75, 0, Math.sin(theta) * 0.75),
        new THREE.Vector3(Math.cos(theta) * maxR, 0, Math.sin(theta) * maxR),
      ]);
      this.gridGeometries.push(geo);
      group.add(new THREE.Line(geo, axisMat));
    }

    return group;
  }

  public setTheme(theme: ThemeMode): void {
    if (this.currentTheme === theme) return;
    this.currentTheme = theme;

    const bgHex = theme === 'light' ? LIGHT_BG : DARK_BG;
    this.scene.background = new THREE.Color(bgHex);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setHex(bgHex);
    }

    this.headMesh.setTheme(theme);

    const isLight = theme === 'light';
    if (this.gridMaterials.length >= 2) {
      this.gridMaterials[0].color.setHex(isLight ? 0x94a3b8 : 0x475569);
      this.gridMaterials[0].opacity = isLight ? 0.35 : 0.45;
      this.gridMaterials[1].color.setHex(isLight ? 0x64748b : 0x334155);
      this.gridMaterials[1].opacity = isLight ? 0.28 : 0.38;
    }
  }

  public resize(width: number, height: number): void {
    if (this.isDisposed) return;
    const safeW = Math.max(1, width);
    const safeH = Math.max(1, height);
    this.camera.aspect = safeW / safeH;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(safeW, safeH, false);
  }

  private updateRaycasterFromEvent(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    this.pointerNdc.x = ((e.clientX - rect.left) / w) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / h) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.button !== 0 || this.isDisposed) return;
    this.updateRaycasterFromEvent(e);

    const state = useSimulatorStore.getState();

    if (state.interactionMode === 'move-tracks') {
      const hitMeshes = Array.from(this.trackNodes.values()).map((n) =>
        n.getHitMesh(),
      );
      const hits = this.raycaster.intersectObjects(hitMeshes, false);

      if (hits.length > 0) {
        const trackId = hits[0].object.userData.trackId as string | undefined;
        if (trackId) {
          state.selectTrack(trackId);
          const track = state.tracks.find((t) => t.id === trackId);
          if (!track) return;

          if (track.locked) {
            this.trackNodes.get(trackId)?.triggerLockedShake();
            this.canvas.style.cursor = 'not-allowed';
            return;
          }

          this.controls.enabled = false;
          const plane = new THREE.Plane(
            new THREE.Vector3(0, 1, 0),
            -track.position[1],
          );
          const offset = new THREE.Vector3();
          if (this.raycaster.ray.intersectPlane(plane, this.intersectPoint)) {
            offset.set(
              track.position[0] - this.intersectPoint.x,
              0,
              track.position[2] - this.intersectPoint.z,
            );
          }

          this.dragState = {
            kind: 'track',
            trackId,
            plane,
            offset,
            lastClientY: e.clientY,
            wasShift: e.shiftKey,
          };
          this.canvas.style.cursor = 'grabbing';
          this.canvas.setPointerCapture?.(e.pointerId);
        }
      }
      return;
    }

    // interactionMode === 'move-head'
    const headHits = this.raycaster.intersectObjects(
      this.headMesh.getHitMeshes(),
      false,
    );
    if (headHits.length > 0) {
      this.controls.enabled = false;
      if (state.headSubMode === 'rotate') {
        this.dragState = {
          kind: 'head-rotate',
          lastClientX: e.clientX,
          lastClientY: e.clientY,
        };
      } else {
        const plane = new THREE.Plane(
          new THREE.Vector3(0, 1, 0),
          -state.headPose.position[1],
        );
        const offset = new THREE.Vector3();
        if (this.raycaster.ray.intersectPlane(plane, this.intersectPoint)) {
          offset.set(
            state.headPose.position[0] - this.intersectPoint.x,
            0,
            state.headPose.position[2] - this.intersectPoint.z,
          );
        }
        this.dragState = {
          kind: 'head-translate',
          plane,
          offset,
          lastClientY: e.clientY,
          wasShift: e.shiftKey,
        };
      }
      this.canvas.style.cursor = 'grabbing';
      this.canvas.setPointerCapture?.(e.pointerId);
    }
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.isDisposed) return;
    const state = useSimulatorStore.getState();

    if (this.dragState.kind === 'track') {
      const dragTrackId = this.dragState.trackId;
      const track = state.tracks.find((t) => t.id === dragTrackId);
      if (!track || track.locked) {
        this.endDrag();
        return;
      }

      if (e.shiftKey) {
        // Adjust Y elevation smoothly based on vertical pointer delta
        const dy = e.clientY - this.dragState.lastClientY;
        const dist = this.camera.position.distanceTo(
          new THREE.Vector3(...track.position),
        );
        const nextY = Math.max(
          -1.5,
          Math.min(3.5, track.position[1] - dy * dist * 0.0025),
        );
        state.updateTrackPosition(track.id, [
          track.position[0],
          nextY,
          track.position[2],
        ]);
        this.dragState.plane.constant = -nextY;
      } else {
        this.updateRaycasterFromEvent(e);
        if (this.dragState.wasShift) {
          // Re-anchor XZ offset cleanly when releasing Shift
          if (
            this.raycaster.ray.intersectPlane(
              this.dragState.plane,
              this.intersectPoint,
            )
          ) {
            this.dragState.offset.set(
              track.position[0] - this.intersectPoint.x,
              0,
              track.position[2] - this.intersectPoint.z,
            );
          }
        }
        if (
          this.raycaster.ray.intersectPlane(
            this.dragState.plane,
            this.intersectPoint,
          )
        ) {
          const nextX = Math.max(
            -6,
            Math.min(6, this.intersectPoint.x + this.dragState.offset.x),
          );
          const nextZ = Math.max(
            -6,
            Math.min(6, this.intersectPoint.z + this.dragState.offset.z),
          );
          state.updateTrackPosition(track.id, [
            nextX,
            track.position[1],
            nextZ,
          ]);
        }
      }

      this.dragState.lastClientY = e.clientY;
      this.dragState.wasShift = e.shiftKey;
      return;
    }

    if (this.dragState.kind === 'head-rotate') {
      const dx = e.clientX - this.dragState.lastClientX;
      const dy = e.clientY - this.dragState.lastClientY;
      this.dragState.lastClientX = e.clientX;
      this.dragState.lastClientY = e.clientY;

      const currentQuat = new THREE.Quaternion(
        state.headPose.quaternion[0],
        state.headPose.quaternion[1],
        state.headPose.quaternion[2],
        state.headPose.quaternion[3],
      );

      const yawQuat = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        dx * 0.008,
      );
      const pitchQuat = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(1, 0, 0),
        dy * 0.006,
      );

      currentQuat.premultiply(yawQuat).multiply(pitchQuat).normalize();
      state.setHeadPose({
        quaternion: [
          currentQuat.x,
          currentQuat.y,
          currentQuat.z,
          currentQuat.w,
        ],
      });
      return;
    }

    if (this.dragState.kind === 'head-translate') {
      const headPos = state.headPose.position;
      if (e.shiftKey) {
        const dy = e.clientY - this.dragState.lastClientY;
        const dist = this.camera.position.distanceTo(
          new THREE.Vector3(...headPos),
        );
        const nextY = Math.max(
          -1.5,
          Math.min(2.5, headPos[1] - dy * dist * 0.0025),
        );
        state.setHeadPose({ position: [headPos[0], nextY, headPos[2]] });
        this.dragState.plane.constant = -nextY;
      } else {
        this.updateRaycasterFromEvent(e);
        if (this.dragState.wasShift) {
          if (
            this.raycaster.ray.intersectPlane(
              this.dragState.plane,
              this.intersectPoint,
            )
          ) {
            this.dragState.offset.set(
              headPos[0] - this.intersectPoint.x,
              0,
              headPos[2] - this.intersectPoint.z,
            );
          }
        }
        if (
          this.raycaster.ray.intersectPlane(
            this.dragState.plane,
            this.intersectPoint,
          )
        ) {
          const nextX = Math.max(
            -4,
            Math.min(4, this.intersectPoint.x + this.dragState.offset.x),
          );
          const nextZ = Math.max(
            -4,
            Math.min(4, this.intersectPoint.z + this.dragState.offset.z),
          );
          state.setHeadPose({ position: [nextX, headPos[1], nextZ] });
        }
      }
      this.dragState.lastClientY = e.clientY;
      this.dragState.wasShift = e.shiftKey;
      return;
    }

    // Hover feedback when not dragging
    if (e.target !== this.canvas) return;
    this.updateRaycasterFromEvent(e);

    if (state.interactionMode === 'move-tracks') {
      const hitMeshes = Array.from(this.trackNodes.values()).map((n) =>
        n.getHitMesh(),
      );
      const hits = this.raycaster.intersectObjects(hitMeshes, false);
      if (hits.length > 0) {
        const trackId = hits[0].object.userData.trackId as string | undefined;
        this.hoveredTrackId = trackId ?? null;
        const track = state.tracks.find((t) => t.id === trackId);
        this.canvas.style.cursor = track?.locked ? 'not-allowed' : 'grab';
      } else {
        this.hoveredTrackId = null;
        this.canvas.style.cursor = 'default';
      }
    } else {
      this.hoveredTrackId = null;
      const headHits = this.raycaster.intersectObjects(
        this.headMesh.getHitMeshes(),
        false,
      );
      this.canvas.style.cursor = headHits.length > 0 ? 'grab' : 'default';
    }
  }

  private onPointerUp(e: PointerEvent): void {
    if (this.dragState.kind !== 'none') {
      if (this.canvas.hasPointerCapture?.(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }
      this.endDrag();
    }
  }

  private endDrag(): void {
    this.dragState = { kind: 'none' };
    this.controls.enabled = true;
    this.canvas.style.cursor = 'default';
  }

  private animate(): void {
    if (this.isDisposed) return;
    this.rafId = requestAnimationFrame(() => this.animate());

    const nowMs = performance.now();
    const dtSec = Math.min(0.1, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    const elapsedSec = (nowMs - this.startMs) / 1000;
    this.lastFrameMs = nowMs;

    let state = useSimulatorStore.getState();

    // 1. Sync theme if changed in store
    if (state.theme !== this.currentTheme) {
      this.setTheme(state.theme);
    }

    // 2. Advance Motion Recording & Playback
    for (const track of state.tracks) {
      if (track.motionState === 'recording') {
        if (!this.recordingStartTimes.has(track.id)) {
          this.recordingStartTimes.set(track.id, elapsedSec);
        }
        const recStart = this.recordingStartTimes.get(track.id)!;
        state.recordMotionSample(
          track.id,
          track.position,
          elapsedSec - recStart,
        );
      } else {
        this.recordingStartTimes.delete(track.id);
      }

      if (track.motionState === 'playing' && track.keyframes.length >= 2) {
        if (!this.playbackStartTimes.has(track.id)) {
          this.playbackStartTimes.set(track.id, elapsedSec);
        }
        const pbStart = this.playbackStartTimes.get(track.id)!;
        const pbTime = elapsedSec - pbStart;

        const isDraggingThis =
          this.dragState.kind === 'track' &&
          this.dragState.trackId === track.id;

        if (!isDraggingThis) {
          if (
            !track.motionLoop &&
            track.motionDuration > 0 &&
            pbTime >= track.motionDuration
          ) {
            const endPos = interpolateMotion(
              track.keyframes,
              track.motionDuration,
              track.motionDuration,
              false,
            );
            state.updateTrackPosition(track.id, endPos);
            state.toggleMotionPlayback(track.id);
            this.playbackStartTimes.delete(track.id);
          } else {
            const nextPos = interpolateMotion(
              track.keyframes,
              pbTime,
              track.motionDuration,
              track.motionLoop,
            );
            state.updateTrackPosition(track.id, nextPos);
          }
        }
      } else {
        this.playbackStartTimes.delete(track.id);
      }
    }

    // Re-read state after any motion updates
    state = useSimulatorStore.getState();

    // 3. Sync HeadMesh & compute live ear world anchors
    this.headMesh.setPose(state.headPose);
    this.headMesh.setGizmoVisible(
      state.interactionMode === 'move-head',
      state.headSubMode,
    );
    this.headMesh.group.updateMatrixWorld(true);
    this.headMesh.leftEarAnchor.getWorldPosition(this.leftEarWorldVec);
    this.headMesh.rightEarAnchor.getWorldPosition(this.rightEarWorldVec);

    const leftEarWorld: Vec3 = [
      this.leftEarWorldVec.x,
      this.leftEarWorldVec.y,
      this.leftEarWorldVec.z,
    ];
    const rightEarWorld: Vec3 = [
      this.rightEarWorldVec.x,
      this.rightEarWorldVec.y,
      this.rightEarWorldVec.z,
    ];

    // 4. Reconcile TrackNodeMesh & MotionTrailMesh instances
    const activeIds = new Set(state.tracks.map((t) => t.id));
    for (const [id, node] of this.trackNodes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(node.group);
        node.dispose();
        this.trackNodes.delete(id);
      }
    }
    for (const [id, trail] of this.motionTrails.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(trail.group);
        trail.dispose();
        this.motionTrails.delete(id);
      }
    }

    let leftEarActivity = 0;
    let rightEarActivity = 0;

    for (const track of state.tracks) {
      let node = this.trackNodes.get(track.id);
      if (!node) {
        node = new TrackNodeMesh(track);
        this.trackNodes.set(track.id, node);
        this.scene.add(node.group);
      }
      const isSelected = state.selectedTrackId === track.id;
      const isHovered = this.hoveredTrackId === track.id;
      node.syncTrack(track, isSelected, isHovered);
      node.update(elapsedSec, dtSec);

      let trail = this.motionTrails.get(track.id);
      if (!trail) {
        trail = new MotionTrailMesh(track);
        this.motionTrails.set(track.id, trail);
        this.scene.add(trail.group);
      }
      trail.syncTrail(track, isSelected);

      const tri = computeBinauralParams(state.headPose, track.position);
      const showArcs = isSelected || (track.isPlaying && !track.muted);
      trail.syncTriangulationArcs(
        showArcs,
        track.position,
        leftEarWorld,
        rightEarWorld,
        tri.gainLeft,
        tri.gainRight,
      );

      if (track.isPlaying && !state.masterMuted) {
        const effGain =
          computeEffectiveTrackGain(track, state.tracks) * state.masterVolume;
        leftEarActivity += tri.gainLeft * effGain;
        rightEarActivity += tri.gainRight * effGain;
      }
    }

    this.headMesh.update(elapsedSec, leftEarActivity, rightEarActivity);

    // 5. Optional AudioEngine sync hook
    this.onFrameSync?.(state);

    // 6. Controls & Render
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.canvas.removeEventListener('pointerdown', this.handlePointerDownBound);
    window.removeEventListener('pointermove', this.handlePointerMoveBound);
    window.removeEventListener('pointerup', this.handlePointerUpBound);
    window.removeEventListener('pointercancel', this.handlePointerUpBound);

    this.controls.dispose();
    this.headMesh.dispose();

    for (const node of this.trackNodes.values()) {
      node.dispose();
    }
    this.trackNodes.clear();

    for (const trail of this.motionTrails.values()) {
      trail.dispose();
    }
    this.motionTrails.clear();

    for (const geo of this.gridGeometries) {
      geo.dispose();
    }
    for (const mat of this.gridMaterials) {
      mat.dispose();
    }

    this.renderer.dispose();
  }
}
