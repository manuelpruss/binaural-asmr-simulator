import * as THREE from 'three';
import type { Track } from '../types/simulator';

export class TrackNodeMesh {
  public readonly trackId: string;
  public readonly group: THREE.Group;

  private readonly orbMesh: THREE.Mesh;
  private readonly orbMaterial: THREE.MeshStandardMaterial;
  private readonly auraMesh: THREE.Mesh;
  private readonly auraMaterial: THREE.MeshBasicMaterial;
  private readonly haloMesh: THREE.Mesh;
  private readonly haloMaterial: THREE.MeshBasicMaterial;

  private readonly dropLine: THREE.Line;
  private readonly dropLineGeo: THREE.BufferGeometry;
  private readonly dropLineMaterial: THREE.LineDashedMaterial;

  private readonly groundRing: THREE.Mesh;
  private readonly groundRingMaterial: THREE.MeshBasicMaterial;

  private readonly lockGroup: THREE.Group;
  private readonly lockMaterial: THREE.MeshStandardMaterial;
  private readonly lockRingMaterial: THREE.MeshBasicMaterial;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private basePos: [number, number, number] = [0, 0, 0];
  private isPlaying = false;
  private isSelected = false;
  private isHovered = false;
  private isMuted = false;
  private volume = 0.8;
  private shakeTimeRemaining = 0;

  constructor(track: Track) {
    this.trackId = track.id;
    this.group = new THREE.Group();
    this.group.name = `TrackNode_${track.id}`;

    const color = new THREE.Color(track.color);

    // 1. Core glowing orb
    const orbGeo = new THREE.SphereGeometry(0.16, 28, 24);
    this.orbMaterial = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.45,
      roughness: 0.22,
      metalness: 0.15,
    });
    this.orbMesh = new THREE.Mesh(orbGeo, this.orbMaterial);
    this.orbMesh.castShadow = true;
    this.orbMesh.userData.trackId = track.id;
    this.group.add(this.orbMesh);

    // 2. Soft outer aura sphere
    const auraGeo = new THREE.SphereGeometry(0.24, 20, 16);
    this.auraMaterial = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
    });
    this.auraMesh = new THREE.Mesh(auraGeo, this.auraMaterial);
    this.group.add(this.auraMesh);

    // 3. Hover / Selected halo ring
    const haloGeo = new THREE.RingGeometry(0.25, 0.295, 36);
    haloGeo.rotateX(-Math.PI / 2);
    this.haloMaterial = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.haloMesh = new THREE.Mesh(haloGeo, this.haloMaterial);
    this.group.add(this.haloMesh);

    // 4. Vertical dashed drop-line to y = 0
    this.dropLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, -track.position[1], 0),
    ]);
    this.dropLineMaterial = new THREE.LineDashedMaterial({
      color,
      dashSize: 0.08,
      gapSize: 0.06,
      transparent: true,
      opacity: 0.45,
    });
    this.dropLine = new THREE.Line(this.dropLineGeo, this.dropLineMaterial);
    this.dropLine.computeLineDistances();
    this.group.add(this.dropLine);

    // 5. Ground shadow / projection ring on y = 0
    const groundRingGeo = new THREE.RingGeometry(0.11, 0.16, 28);
    groundRingGeo.rotateX(-Math.PI / 2);
    this.groundRingMaterial = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.groundRing = new THREE.Mesh(groundRingGeo, this.groundRingMaterial);
    this.groundRing.position.set(0, -track.position[1] + 0.005, 0);
    this.group.add(this.groundRing);

    // 6. 3D Lock / Pin indicator (amber ring + pin/padlock icon above orb)
    this.lockGroup = new THREE.Group();
    this.lockGroup.visible = track.locked;

    this.lockMaterial = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.3,
    });

    this.lockRingMaterial = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const lockOrbitGeo = new THREE.TorusGeometry(0.23, 0.015, 10, 32);
    lockOrbitGeo.rotateX(Math.PI / 2);
    const lockOrbit = new THREE.Mesh(lockOrbitGeo, this.lockRingMaterial);
    this.lockGroup.add(lockOrbit);

    // Stylized 3D Pin / Padlock above the orb
    const pinHeadGeo = new THREE.SphereGeometry(0.055, 14, 12);
    const pinHead = new THREE.Mesh(pinHeadGeo, this.lockMaterial);
    pinHead.position.set(0, 0.31, 0);

    const pinNeedleGeo = new THREE.ConeGeometry(0.025, 0.09, 10);
    pinNeedleGeo.rotateX(Math.PI);
    const pinNeedle = new THREE.Mesh(pinNeedleGeo, this.lockMaterial);
    pinNeedle.position.set(0, 0.24, 0);

    this.lockGroup.add(pinHead, pinNeedle);
    this.group.add(this.lockGroup);

    this.geometries.push(
      orbGeo,
      auraGeo,
      haloGeo,
      this.dropLineGeo,
      groundRingGeo,
      lockOrbitGeo,
      pinHeadGeo,
      pinNeedleGeo,
    );
    this.materials.push(
      this.orbMaterial,
      this.auraMaterial,
      this.haloMaterial,
      this.dropLineMaterial,
      this.groundRingMaterial,
      this.lockMaterial,
      this.lockRingMaterial,
    );

    this.syncTrack(track, false, false);
  }

  public syncTrack(track: Track, isSelected: boolean, isHovered: boolean): void {
    this.basePos = [track.position[0], track.position[1], track.position[2]];
    this.isPlaying = track.isPlaying;
    this.isSelected = isSelected;
    this.isHovered = isHovered;
    this.isMuted = track.muted;
    this.volume = track.volume;

    const color = new THREE.Color(track.color);
    this.orbMaterial.color.copy(color);
    this.orbMaterial.emissive.copy(color);
    this.auraMaterial.color.copy(color);
    this.haloMaterial.color.copy(color);
    this.dropLineMaterial.color.copy(color);
    this.groundRingMaterial.color.copy(color);

    this.lockGroup.visible = track.locked;

    // Update drop-line & ground ring to always sit at world y = 0
    const posAttr = this.dropLineGeo.getAttribute(
      'position',
    ) as THREE.BufferAttribute;
    posAttr.setXYZ(1, 0, -track.position[1], 0);
    posAttr.needsUpdate = true;
    this.dropLine.computeLineDistances();

    this.groundRing.position.set(0, -track.position[1] + 0.005, 0);
  }

  public triggerLockedShake(): void {
    this.shakeTimeRemaining = 0.42;
  }

  public update(timeSec: number, dtSec: number): void {
    let shakeOffsetX = 0;
    if (this.shakeTimeRemaining > 0) {
      this.shakeTimeRemaining = Math.max(0, this.shakeTimeRemaining - dtSec);
      const decay = this.shakeTimeRemaining / 0.42;
      shakeOffsetX = Math.sin(this.shakeTimeRemaining * 55) * 0.075 * decay;
    }

    this.group.position.set(
      this.basePos[0] + shakeOffsetX,
      this.basePos[1],
      this.basePos[2],
    );

    // Subtle audio-reactive / playing pulse animation
    const activeAudio = this.isPlaying && !this.isMuted;
    const pulseWave = activeAudio
      ? 1 + Math.sin(timeSec * 6.0) * (0.06 + this.volume * 0.07)
      : 1 + Math.sin(timeSec * 2.0) * 0.02;

    const hoverBoost = this.isHovered ? 1.08 : 1.0;
    this.orbMesh.scale.setScalar(pulseWave * hoverBoost);

    const auraScale = activeAudio
      ? 1.05 + Math.sin(timeSec * 6.0 + 0.6) * 0.16
      : 1.0;
    this.auraMesh.scale.setScalar(auraScale);
    this.auraMaterial.opacity = activeAudio ? 0.28 : this.isHovered ? 0.22 : 0.12;

    this.orbMaterial.emissiveIntensity = activeAudio
      ? 0.72 + Math.sin(timeSec * 6.0) * 0.18
      : this.isSelected
        ? 0.55
        : 0.3;

    // Selected / Hover halo
    if (this.isSelected || this.isHovered) {
      this.haloMaterial.opacity = this.isSelected ? 0.85 : 0.48;
      const haloPulse = this.isSelected ? 1 + Math.sin(timeSec * 3.5) * 0.05 : 1;
      this.haloMesh.scale.setScalar(haloPulse);
    } else {
      this.haloMaterial.opacity = 0;
    }

    this.groundRingMaterial.opacity = this.isSelected ? 0.55 : 0.28;
    this.dropLineMaterial.opacity = this.isSelected ? 0.65 : 0.35;

    if (this.lockGroup.visible) {
      this.lockGroup.rotation.y = timeSec * 0.8;
    }
  }

  public getHitMesh(): THREE.Mesh {
    return this.orbMesh;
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
