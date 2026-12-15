import * as THREE from 'three';
import type { Track, Vec3 } from '../types/simulator';

const ARC_SEGMENTS = 24;
const TRAIL_SAMPLES = 72;

export class MotionTrailMesh {
  public readonly trackId: string;
  public readonly group: THREE.Group;

  private readonly trailLine: THREE.Line;
  private readonly trailGeo: THREE.BufferGeometry;
  private readonly trailMaterial: THREE.LineBasicMaterial;

  private readonly playbackBead: THREE.Mesh;
  private readonly beadMaterial: THREE.MeshBasicMaterial;

  private readonly leftArcLine: THREE.Line;
  private readonly leftArcGeo: THREE.BufferGeometry;
  private readonly leftArcMaterial: THREE.LineBasicMaterial;

  private readonly rightArcLine: THREE.Line;
  private readonly rightArcGeo: THREE.BufferGeometry;
  private readonly rightArcMaterial: THREE.LineBasicMaterial;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private lastKeyframeCount = -1;
  private lastKeyframeTime = -1;
  private lastLoopFlag = false;

  // Scratch vectors to avoid per-frame allocations
  private readonly pStart = new THREE.Vector3();
  private readonly pMid = new THREE.Vector3();
  private readonly pEnd = new THREE.Vector3();
  private readonly curvePoint = new THREE.Vector3();

  constructor(track: Track) {
    this.trackId = track.id;
    this.group = new THREE.Group();
    this.group.name = `MotionTrail_${track.id}`;

    const color = new THREE.Color(track.color);

    // 1. CatmullRomCurve3 trajectory trail
    this.trailGeo = new THREE.BufferGeometry();
    const initialTrailPositions = new Float32Array((TRAIL_SAMPLES + 1) * 3);
    this.trailGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(initialTrailPositions, 3),
    );
    this.trailMaterial = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.65,
    });
    this.trailLine = new THREE.Line(this.trailGeo, this.trailMaterial);
    this.trailLine.visible = false;
    this.group.add(this.trailLine);

    // 2. Moving playback bead along trail
    const beadGeo = new THREE.SphereGeometry(0.065, 14, 12);
    this.beadMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
    });
    this.playbackBead = new THREE.Mesh(beadGeo, this.beadMaterial);
    this.playbackBead.visible = false;
    this.group.add(this.playbackBead);

    // 3. Left-ear triangulation arc (Cyan-ish / Track blended)
    this.leftArcGeo = new THREE.BufferGeometry();
    this.leftArcGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array((ARC_SEGMENTS + 1) * 3), 3),
    );
    this.leftArcMaterial = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.0,
    });
    this.leftArcLine = new THREE.Line(this.leftArcGeo, this.leftArcMaterial);
    this.leftArcLine.visible = false;
    this.group.add(this.leftArcLine);

    // 4. Right-ear triangulation arc (Indigo-ish)
    this.rightArcGeo = new THREE.BufferGeometry();
    this.rightArcGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array((ARC_SEGMENTS + 1) * 3), 3),
    );
    this.rightArcMaterial = new THREE.LineBasicMaterial({
      color: 0x818cf8,
      transparent: true,
      opacity: 0.0,
    });
    this.rightArcLine = new THREE.Line(this.rightArcGeo, this.rightArcMaterial);
    this.rightArcLine.visible = false;
    this.group.add(this.rightArcLine);

    this.geometries.push(
      this.trailGeo,
      beadGeo,
      this.leftArcGeo,
      this.rightArcGeo,
    );
    this.materials.push(
      this.trailMaterial,
      this.beadMaterial,
      this.leftArcMaterial,
      this.rightArcMaterial,
    );
  }

  public syncTrail(track: Track, isSelected: boolean): void {
    const color = new THREE.Color(track.color);
    this.trailMaterial.color.copy(color);
    this.trailMaterial.opacity = isSelected ? 0.85 : 0.42;

    const kfCount = track.keyframes.length;
    if (kfCount < 2) {
      this.trailLine.visible = false;
      this.playbackBead.visible = false;
      this.lastKeyframeCount = kfCount;
      return;
    }

    const lastT = track.keyframes[kfCount - 1].t;
    if (
      kfCount !== this.lastKeyframeCount ||
      lastT !== this.lastKeyframeTime ||
      track.motionLoop !== this.lastLoopFlag
    ) {
      this.lastKeyframeCount = kfCount;
      this.lastKeyframeTime = lastT;
      this.lastLoopFlag = track.motionLoop;

      const points = track.keyframes.map(
        (kf) => new THREE.Vector3(kf.pos[0], kf.pos[1], kf.pos[2]),
      );
      const curve = new THREE.CatmullRomCurve3(
        points,
        track.motionLoop && points.length >= 3,
        'catmullrom',
        0.5,
      );

      const posAttr = this.trailGeo.getAttribute(
        'position',
      ) as THREE.BufferAttribute;
      for (let i = 0; i <= TRAIL_SAMPLES; i++) {
        const u = i / TRAIL_SAMPLES;
        curve.getPoint(u, this.curvePoint);
        posAttr.setXYZ(
          i,
          this.curvePoint.x,
          this.curvePoint.y,
          this.curvePoint.z,
        );
      }
      posAttr.needsUpdate = true;
      this.trailGeo.computeBoundingSphere();
    }

    this.trailLine.visible = true;

    // Show moving playback bead when playing back motion
    if (track.motionState === 'playing') {
      this.playbackBead.visible = true;
      this.playbackBead.position.set(
        track.position[0],
        track.position[1],
        track.position[2],
      );
    } else {
      this.playbackBead.visible = false;
    }
  }

  public syncTriangulationArcs(
    visible: boolean,
    trackPos: Vec3,
    leftEarWorld: Vec3,
    rightEarWorld: Vec3,
    gainLeft: number,
    gainRight: number,
  ): void {
    if (!visible) {
      this.leftArcLine.visible = false;
      this.rightArcLine.visible = false;
      return;
    }

    this.leftArcLine.visible = true;
    this.rightArcLine.visible = true;

    this.updateArcGeometry(this.leftArcGeo, trackPos, leftEarWorld, 0.22);
    this.updateArcGeometry(this.rightArcGeo, trackPos, rightEarWorld, 0.22);

    this.leftArcMaterial.opacity = Math.min(0.95, Math.max(0.12, gainLeft * 0.75));
    this.rightArcMaterial.opacity = Math.min(0.95, Math.max(0.12, gainRight * 0.75));
  }

  private updateArcGeometry(
    geo: THREE.BufferGeometry,
    from: Vec3,
    to: Vec3,
    lift: number,
  ): void {
    this.pStart.set(from[0], from[1], from[2]);
    this.pEnd.set(to[0], to[1], to[2]);
    const dist = this.pStart.distanceTo(this.pEnd);

    this.pMid
      .addVectors(this.pStart, this.pEnd)
      .multiplyScalar(0.5);
    this.pMid.y += Math.min(0.45, dist * 0.14 + lift * 0.35);

    const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i <= ARC_SEGMENTS; i++) {
      const t = i / ARC_SEGMENTS;
      const inv = 1 - t;
      // Quadratic Bezier: (1-t)^2 * P0 + 2(1-t)t * P1 + t^2 * P2
      const x =
        inv * inv * this.pStart.x +
        2 * inv * t * this.pMid.x +
        t * t * this.pEnd.x;
      const y =
        inv * inv * this.pStart.y +
        2 * inv * t * this.pMid.y +
        t * t * this.pEnd.y;
      const z =
        inv * inv * this.pStart.z +
        2 * inv * t * this.pMid.z +
        t * t * this.pEnd.z;
      posAttr.setXYZ(i, x, y, z);
    }
    posAttr.needsUpdate = true;
  }

  public dispose(): void {
    for (const geo of this.geometries) {
      geo.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose();
    }
  }
}
