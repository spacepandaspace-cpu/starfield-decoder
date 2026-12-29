import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { QualityProfileConfig } from '../quality-profile';

export interface MirrorReflectorConfig {
  /** Width of the planar reflective aperture in meters */
  width: number;
  /** Height of the planar reflective aperture in meters */
  height: number;
  /** Subtle metallic silver-titanium mirror tint */
  color?: THREE.ColorRepresentation;
  /** Planar clip bias to prevent self-reflection acne */
  clipBias?: number;
  /** Optional parent Object3D (e.g. MIR-01 rotating yoke / OPTIC_SURFACE anchor) */
  parent?: THREE.Object3D;
  /** Optional local position offset relative to parent */
  localPosition?: THREE.Vector3;
  /** Optional local Euler rotation relative to parent */
  localRotation?: THREE.Euler;
}

interface MirrorSlot {
  deviceId: string;
  config: MirrorReflectorConfig;
  geometry: THREE.PlaneGeometry;
  reflector: Reflector;
  parent: THREE.Object3D;
  enabled: boolean;
}

/**
 * Manages real-time planar Reflector instances for chamber mirrors (MIR-01, MIR-02, MIR-03).
 * Supports runtime resolution switching (1024x1024 desktop / 512x512 tablet) and clean disposal.
 */
export class MirrorReflectorPool {
  public readonly group: THREE.Group;

  private readonly slots = new Map<string, MirrorSlot>();
  private reflectorSize: number;

  constructor(profile: QualityProfileConfig) {
    this.group = new THREE.Group();
    this.group.name = 'MirrorReflectorPool';
    this.reflectorSize = profile.reflectorSize;
  }

  /**
   * Registers (or replaces) a real-time planar Reflector for a mirror device (e.g. 'MIR-01').
   */
  public registerMirror(deviceId: string, config: MirrorReflectorConfig): Reflector {
    const existing = this.slots.get(deviceId);
    if (existing) {
      this.disposeSlot(existing);
      this.slots.delete(deviceId);
    }

    const geometry = new THREE.PlaneGeometry(config.width, config.height);
    const reflector = this.createReflectorMesh(geometry, config, deviceId);

    const parent = config.parent ?? this.group;
    if (config.localPosition) {
      reflector.position.copy(config.localPosition);
    }
    if (config.localRotation) {
      reflector.rotation.copy(config.localRotation);
    }
    parent.add(reflector);

    this.slots.set(deviceId, {
      deviceId,
      config: {
        ...config,
        localPosition: config.localPosition?.clone(),
        localRotation: config.localRotation?.clone(),
      },
      geometry,
      reflector,
      parent,
      enabled: true,
    });

    return reflector;
  }

  private createReflectorMesh(
    geometry: THREE.PlaneGeometry,
    config: MirrorReflectorConfig,
    deviceId: string,
  ): Reflector {
    const reflector = new Reflector(geometry, {
      color: config.color ?? 0xc8d4e0,
      textureWidth: this.reflectorSize,
      textureHeight: this.reflectorSize,
      clipBias: config.clipBias ?? 0.003,
    });
    reflector.name = `Reflector_${deviceId}`;
    return reflector;
  }

  public getReflector(deviceId: string): Reflector | undefined {
    return this.slots.get(deviceId)?.reflector;
  }

  public updateTransform(
    deviceId: string,
    position: THREE.Vector3,
    quaternion: THREE.Quaternion,
  ): void {
    const slot = this.slots.get(deviceId);
    if (!slot) return;
    slot.reflector.position.copy(position);
    slot.reflector.quaternion.copy(quaternion);
  }

  public setMirrorEnabled(deviceId: string, enabled: boolean): void {
    const slot = this.slots.get(deviceId);
    if (!slot) return;
    slot.enabled = enabled;
    slot.reflector.visible = enabled;
  }

  public setAllEnabled(enabled: boolean): void {
    for (const slot of this.slots.values()) {
      slot.enabled = enabled;
      slot.reflector.visible = enabled;
    }
  }

  /**
   * Rebuilds Reflector render targets at the new tier's resolution (1024² desktop / 512² tablet)
   * while preserving parent attachment, transforms, and visibility state.
   */
  public setQuality(profile: QualityProfileConfig): void {
    if (profile.reflectorSize === this.reflectorSize) {
      return;
    }
    this.reflectorSize = profile.reflectorSize;

    for (const slot of this.slots.values()) {
      const prevPos = slot.reflector.position.clone();
      const prevQuat = slot.reflector.quaternion.clone();
      const prevScale = slot.reflector.scale.clone();
      const prevVisible = slot.enabled;

      slot.parent.remove(slot.reflector);
      slot.reflector.dispose();

      const nextReflector = this.createReflectorMesh(slot.geometry, slot.config, slot.deviceId);
      nextReflector.position.copy(prevPos);
      nextReflector.quaternion.copy(prevQuat);
      nextReflector.scale.copy(prevScale);
      nextReflector.visible = prevVisible;

      slot.parent.add(nextReflector);
      slot.reflector = nextReflector;
    }
  }

  private disposeSlot(slot: MirrorSlot): void {
    slot.parent.remove(slot.reflector);
    slot.reflector.dispose();
    slot.geometry.dispose();
  }

  public dispose(): void {
    for (const slot of this.slots.values()) {
      this.disposeSlot(slot);
    }
    this.slots.clear();
  }
}
