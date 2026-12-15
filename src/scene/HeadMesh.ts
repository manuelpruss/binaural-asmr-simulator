import * as THREE from 'three';
import { EAR_OFFSET_X } from '../spatial/triangulation';
import type { HeadPose, HeadSubMode, ThemeMode } from '../types/simulator';

export class HeadMesh {
  public readonly group: THREE.Group;
  public readonly leftEarAnchor: THREE.Object3D;
  public readonly rightEarAnchor: THREE.Object3D;

  private readonly headBodyMaterial: THREE.MeshStandardMaterial;
  private readonly accentMaterial: THREE.MeshStandardMaterial;
  private readonly earPinnaMaterial: THREE.MeshStandardMaterial;
  private readonly leftPulseMaterial: THREE.MeshBasicMaterial;
  private readonly rightPulseMaterial: THREE.MeshBasicMaterial;
  private readonly leftPulseRing: THREE.Mesh;
  private readonly rightPulseRing: THREE.Mesh;

  private readonly gizmoGroup: THREE.Group;
  private readonly rotateGizmoGroup: THREE.Group;
  private readonly translateGizmoGroup: THREE.Group;
  private readonly gizmoPrimaryMaterial: THREE.MeshBasicMaterial;
  private readonly gizmoSecondaryMaterial: THREE.MeshBasicMaterial;

  private readonly hitMeshes: THREE.Object3D[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(initialTheme: ThemeMode = 'light') {
    this.group = new THREE.Group();
    this.group.name = 'HeadListenerGroup';

    this.headBodyMaterial = new THREE.MeshStandardMaterial({
      color: initialTheme === 'light' ? 0xdde3ec : 0x2d3544,
      roughness: 0.32,
      metalness: 0.08,
    });

    this.accentMaterial = new THREE.MeshStandardMaterial({
      color: initialTheme === 'light' ? 0x5b7cfa : 0x38bdf8,
      emissive: initialTheme === 'light' ? 0x2b45a8 : 0x0c4a6e,
      emissiveIntensity: 0.35,
      roughness: 0.25,
      metalness: 0.2,
    });

    this.earPinnaMaterial = new THREE.MeshStandardMaterial({
      color: initialTheme === 'light' ? 0xcfd7e4 : 0x3b4559,
      roughness: 0.38,
      metalness: 0.1,
    });

    this.leftPulseMaterial = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.rightPulseMaterial = new THREE.MeshBasicMaterial({
      color: 0x818cf8,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.gizmoPrimaryMaterial = new THREE.MeshBasicMaterial({
      color: initialTheme === 'light' ? 0x5b7cfa : 0x38bdf8,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.gizmoSecondaryMaterial = new THREE.MeshBasicMaterial({
      color: initialTheme === 'light' ? 0x64748b : 0x94a3b8,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.materials.push(
      this.headBodyMaterial,
      this.accentMaterial,
      this.earPinnaMaterial,
      this.leftPulseMaterial,
      this.rightPulseMaterial,
      this.gizmoPrimaryMaterial,
      this.gizmoSecondaryMaterial,
    );

    // 1. Cranium (sculpted slightly elongated along Z)
    const craniumGeo = new THREE.SphereGeometry(0.46, 40, 32);
    craniumGeo.scale(0.92, 1.06, 1.08);
    const cranium = new THREE.Mesh(craniumGeo, this.headBodyMaterial);
    cranium.position.set(0, 0.14, 0.03);
    cranium.castShadow = true;
    cranium.receiveShadow = true;
    this.group.add(cranium);
    this.hitMeshes.push(cranium);
    this.geometries.push(craniumGeo);

    // 2. Jaw & Chin (tapered lower contour)
    const jawGeo = new THREE.CylinderGeometry(0.32, 0.2, 0.36, 28);
    jawGeo.scale(0.88, 1, 1.02);
    const jaw = new THREE.Mesh(jawGeo, this.headBodyMaterial);
    jaw.position.set(0, -0.14, -0.02);
    jaw.castShadow = true;
    this.group.add(jaw);
    this.hitMeshes.push(jaw);
    this.geometries.push(jawGeo);

    // 3. Neck column
    const neckGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.34, 24);
    const neck = new THREE.Mesh(neckGeo, this.headBodyMaterial);
    neck.position.set(0, -0.42, 0.06);
    neck.castShadow = true;
    this.group.add(neck);
    this.hitMeshes.push(neck);
    this.geometries.push(neckGeo);

    // 4. Nose ridge pointing along -Z forward
    const noseGeo = new THREE.ConeGeometry(0.085, 0.22, 16);
    noseGeo.rotateX(-Math.PI / 2);
    const nose = new THREE.Mesh(noseGeo, this.headBodyMaterial);
    nose.position.set(0, 0.04, -0.5);
    nose.castShadow = true;
    this.group.add(nose);
    this.hitMeshes.push(nose);
    this.geometries.push(noseGeo);

    // 5. Minimalist brow/visor accent facing -Z so forward direction is unmistakable
    const visorGeo = new THREE.TorusGeometry(0.39, 0.016, 12, 36, Math.PI * 0.72);
    visorGeo.rotateX(Math.PI / 2);
    visorGeo.rotateZ(-Math.PI * 0.86);
    const visor = new THREE.Mesh(visorGeo, this.accentMaterial);
    visor.position.set(0, 0.16, -0.06);
    this.group.add(visor);
    this.geometries.push(visorGeo);

    // 6. Left Ear (-X) and Right Ear (+X) at exact EAR_OFFSET_X = 0.6
    this.leftEarAnchor = new THREE.Object3D();
    this.leftEarAnchor.name = 'leftEarAnchor';
    this.leftEarAnchor.position.set(-EAR_OFFSET_X, 0, 0);
    this.group.add(this.leftEarAnchor);

    this.rightEarAnchor = new THREE.Object3D();
    this.rightEarAnchor.name = 'rightEarAnchor';
    this.rightEarAnchor.position.set(EAR_OFFSET_X, 0, 0);
    this.group.add(this.rightEarAnchor);

    const earOuterGeo = new THREE.TorusGeometry(0.11, 0.036, 16, 28);
    earOuterGeo.rotateY(Math.PI / 2);
    earOuterGeo.scale(1, 1.35, 0.85);

    const earInnerGeo = new THREE.SphereGeometry(0.065, 16, 16);
    earInnerGeo.scale(0.45, 0.85, 0.75);

    const pulseRingGeo = new THREE.RingGeometry(0.15, 0.185, 32);
    pulseRingGeo.rotateY(Math.PI / 2);

    this.geometries.push(earOuterGeo, earInnerGeo, pulseRingGeo);

    // Left Ear visual
    const leftEarOuter = new THREE.Mesh(earOuterGeo, this.earPinnaMaterial);
    leftEarOuter.position.set(-0.46, 0.02, 0.02);
    const leftEarInner = new THREE.Mesh(earInnerGeo, this.accentMaterial);
    leftEarInner.position.set(-0.47, 0.02, 0.02);
    this.leftPulseRing = new THREE.Mesh(pulseRingGeo, this.leftPulseMaterial);
    this.leftPulseRing.position.set(-EAR_OFFSET_X, 0, 0);
    this.group.add(leftEarOuter, leftEarInner, this.leftPulseRing);
    this.hitMeshes.push(leftEarOuter);

    // Right Ear visual
    const rightEarOuter = new THREE.Mesh(earOuterGeo, this.earPinnaMaterial);
    rightEarOuter.position.set(0.46, 0.02, 0.02);
    const rightEarInner = new THREE.Mesh(earInnerGeo, this.accentMaterial);
    rightEarInner.position.set(0.47, 0.02, 0.02);
    this.rightPulseRing = new THREE.Mesh(pulseRingGeo, this.rightPulseMaterial);
    this.rightPulseRing.position.set(EAR_OFFSET_X, 0, 0);
    this.group.add(rightEarOuter, rightEarInner, this.rightPulseRing);
    this.hitMeshes.push(rightEarOuter);

    // 7. HeadTransformGizmo (visible only when interactionMode === 'move-head')
    this.gizmoGroup = new THREE.Group();
    this.gizmoGroup.name = 'HeadTransformGizmo';
    this.gizmoGroup.visible = false;
    this.group.add(this.gizmoGroup);

    this.rotateGizmoGroup = new THREE.Group();
    const yawRingGeo = new THREE.TorusGeometry(0.92, 0.014, 12, 64);
    yawRingGeo.rotateX(Math.PI / 2);
    const yawRing = new THREE.Mesh(yawRingGeo, this.gizmoPrimaryMaterial);

    const pitchRingGeo = new THREE.TorusGeometry(0.86, 0.01, 10, 56);
    pitchRingGeo.rotateY(Math.PI / 2);
    const pitchRing = new THREE.Mesh(pitchRingGeo, this.gizmoSecondaryMaterial);

    const forwardTickGeo = new THREE.ConeGeometry(0.055, 0.14, 12);
    forwardTickGeo.rotateX(-Math.PI / 2);
    const forwardTick = new THREE.Mesh(forwardTickGeo, this.gizmoPrimaryMaterial);
    forwardTick.position.set(0, 0, -0.96);

    this.rotateGizmoGroup.add(yawRing, pitchRing, forwardTick);
    this.gizmoGroup.add(this.rotateGizmoGroup);
    this.geometries.push(yawRingGeo, pitchRingGeo, forwardTickGeo);

    this.translateGizmoGroup = new THREE.Group();
    const transRingGeo = new THREE.RingGeometry(0.84, 0.9, 48);
    transRingGeo.rotateX(-Math.PI / 2);
    const transRing = new THREE.Mesh(transRingGeo, this.gizmoPrimaryMaterial);
    this.translateGizmoGroup.add(transRing);

    const arrowGeo = new THREE.ConeGeometry(0.05, 0.14, 12);
    const arrowDirs: Array<{ pos: [number, number, number]; rot: [number, number, number] }> = [
      { pos: [0, 0, -0.98], rot: [-Math.PI / 2, 0, 0] },
      { pos: [0, 0, 0.98], rot: [Math.PI / 2, 0, 0] },
      { pos: [-0.98, 0, 0], rot: [0, 0, Math.PI / 2] },
      { pos: [0.98, 0, 0], rot: [0, 0, -Math.PI / 2] },
      { pos: [0, 0.85, 0], rot: [0, 0, 0] },
    ];
    for (const dir of arrowDirs) {
      const arrow = new THREE.Mesh(arrowGeo, this.gizmoPrimaryMaterial);
      arrow.position.set(...dir.pos);
      arrow.rotation.set(...dir.rot);
      this.translateGizmoGroup.add(arrow);
    }
    this.gizmoGroup.add(this.translateGizmoGroup);
    this.geometries.push(transRingGeo, arrowGeo);
  }

  public setPose(pose: HeadPose): void {
    this.group.position.set(pose.position[0], pose.position[1], pose.position[2]);
    this.group.quaternion.set(
      pose.quaternion[0],
      pose.quaternion[1],
      pose.quaternion[2],
      pose.quaternion[3],
    );
  }

  public setGizmoVisible(visible: boolean, subMode: HeadSubMode): void {
    this.gizmoGroup.visible = visible;
    this.rotateGizmoGroup.visible = visible && subMode === 'rotate';
    this.translateGizmoGroup.visible = visible && subMode === 'translate';
  }

  public setTheme(theme: ThemeMode): void {
    const isLight = theme === 'light';
    this.headBodyMaterial.color.setHex(isLight ? 0xdde3ec : 0x2d3544);
    this.earPinnaMaterial.color.setHex(isLight ? 0xcfd7e4 : 0x3b4559);
    this.accentMaterial.color.setHex(isLight ? 0x5b7cfa : 0x38bdf8);
    this.accentMaterial.emissive.setHex(isLight ? 0x2b45a8 : 0x0c4a6e);
    this.gizmoPrimaryMaterial.color.setHex(isLight ? 0x5b7cfa : 0x38bdf8);
    this.gizmoSecondaryMaterial.color.setHex(isLight ? 0x64748b : 0x94a3b8);
  }

  public update(timeSec: number, leftActivity: number, rightActivity: number): void {
    const basePulse = 1 + Math.sin(timeSec * 2.4) * 0.04;
    const leftScale = basePulse + Math.min(0.45, leftActivity * 0.35);
    const rightScale = basePulse + Math.min(0.45, rightActivity * 0.35);

    this.leftPulseRing.scale.setScalar(leftScale);
    this.rightPulseRing.scale.setScalar(rightScale);

    this.leftPulseMaterial.opacity = 0.22 + Math.min(0.65, leftActivity * 0.55);
    this.rightPulseMaterial.opacity = 0.22 + Math.min(0.65, rightActivity * 0.55);
  }

  public getHitMeshes(): THREE.Object3D[] {
    return this.hitMeshes;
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
