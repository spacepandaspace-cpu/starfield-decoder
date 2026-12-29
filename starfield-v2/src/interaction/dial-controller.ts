import * as THREE from 'three';
import type { Q25TuningParams } from '../core/types/save-contract';
import type { DualCameraRig } from './dual-camera-rig';
import type { DeviceRigManager, MirrorHitPart } from '../render/scene/device-rig';

export type EffectiveDragAction = 'dial_ring' | 'frame_drag';

export interface PartInteractionState {
  mirrorId: string | null;
  part: MirrorHitPart | null;
  effectiveAction: EffectiveDragAction | null;
  dragging: boolean;
}

export interface DialControllerCallbacks {
  onSelectMirror: (mirrorId: string) => void;
  onExitMacro: () => void;
  onStepAngle: (mirrorId: string, deltaSteps: number) => void;
  onUserGesture: () => void;
  onPartInteractionChange?: (state: PartInteractionState) => void;
  onCustomAction?: (action: string, value?: number | string) => void;
  onDragPinholeScreenX?: (worldX: number) => void;
  onDragLensRailX?: (kind: 'lens_focus_u' | 'lens_target_d', worldX: number) => void;
}

/**
 * Q25 智能分区双模合一拨盘控制器 + M2-2 多关 3D 机构直点/导轨直拖交互器
 */
export class DialController {
  private readonly canvas: HTMLCanvasElement;
  private readonly cameraRig: DualCameraRig;
  private deviceRigs: DeviceRigManager;
  private readonly callbacks: DialControllerCallbacks;
  private params: Q25TuningParams;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.14);
  private readonly opticPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.35);
  private readonly hitPoint = new THREE.Vector3();

  private pointerDownPos = { x: 0, y: 0 };
  private pointerDownTime = 0;
  private lastTapTime = 0;

  private draggingMirrorId: string | null = null;
  private draggingPart: MirrorHitPart | null = null;
  private draggingPinholeScreen = false;
  private draggingLensRailKind: 'lens_focus_u' | 'lens_target_d' | null = null;
  private activeDragAction: EffectiveDragAction = 'dial_ring';
  private lastPolarAngleRad = 0;
  private accumDeg = 0;
  private lastClientX = 0;

  private lastHoverKey = '';
  private edgeArmedAt = 0;
  private lastEdgeImpulseAt = 0;
  private edgePullAccum = 0;
  private lastPinchDist = 0;

  constructor(
    canvas: HTMLCanvasElement,
    cameraRig: DualCameraRig,
    deviceRigs: DeviceRigManager,
    initialParams: Q25TuningParams,
    callbacks: DialControllerCallbacks,
  ) {
    this.canvas = canvas;
    this.cameraRig = cameraRig;
    this.deviceRigs = deviceRigs;
    this.params = { ...initialParams };
    this.callbacks = callbacks;

    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: true });
    this.canvas.addEventListener('touchstart', this.onTouchStart, { passive: true });
    this.canvas.addEventListener('touchmove', this.onTouchMove, { passive: true });
    this.canvas.addEventListener('touchend', this.onTouchEnd, { passive: true });
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('keydown', this.onKeyDown);
  }

  setDeviceRigs(nextRigs: DeviceRigManager): void {
    this.draggingMirrorId = null;
    this.draggingPart = null;
    this.draggingPinholeScreen = false;
    this.draggingLensRailKind = null;
    this.deviceRigs = nextRigs;
    this.lastHoverKey = '';
    this.canvas.style.cursor = '';
  }

  setParams(next: Partial<Q25TuningParams>): void {
    this.params = { ...this.params, ...next };
  }

  getParams(): Q25TuningParams {
    return { ...this.params };
  }

  private resolveEffectiveAction(part: MirrorHitPart): EffectiveDragAction {
    if (this.params.mode === 'dial_ring') return 'dial_ring';
    if (this.params.mode === 'frame_drag') return 'frame_drag';
    return part === 'vernier' ? 'dial_ring' : 'frame_drag';
  }

  private updateNdc(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  }

  private pickMirrorPart(clientX: number, clientY: number): { mirrorId: string; part: MirrorHitPart } | null {
    this.updateNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.cameraRig.camera);
    const hits = this.raycaster.intersectObjects(this.deviceRigs.interactiveMeshes, false);
    for (const hit of hits) {
      const top = hit.object;
      const mirrorId = top.userData.mirrorId as string | undefined;
      if (!mirrorId) continue;
      const rig = this.deviceRigs.mirrors.get(mirrorId);
      if (!rig || !rig.root.visible) continue;
      const part: MirrorHitPart =
        top.userData.partType === 'vernier' || top.userData.isVernierRing ? 'vernier' : 'frame';
      return { mirrorId, part };
    }
    return null;
  }

  private pickCustomInteractive(clientX: number, clientY: number): THREE.Object3D | null {
    if (this.deviceRigs.customInteractiveMeshes.length === 0) return null;
    this.updateNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.cameraRig.camera);
    const hits = this.raycaster.intersectObjects(this.deviceRigs.customInteractiveMeshes, false);
    return hits.length > 0 ? hits[0].object : null;
  }

  private emitPartState(state: PartInteractionState): void {
    const key = `${state.mirrorId ?? ''}|${state.part ?? ''}|${state.effectiveAction ?? ''}|${state.dragging ? 1 : 0}`;
    if (key === this.lastHoverKey) return;
    this.lastHoverKey = key;

    if (state.dragging) {
      this.canvas.style.cursor = 'grabbing';
    } else if (state.effectiveAction === 'dial_ring') {
      this.canvas.style.cursor = 'grab';
    } else if (state.effectiveAction === 'frame_drag') {
      this.canvas.style.cursor = 'ew-resize';
    } else if (state.mirrorId) {
      this.canvas.style.cursor = 'pointer';
    } else {
      this.canvas.style.cursor = '';
    }

    this.callbacks.onPartInteractionChange?.(state);
  }

  private onPointerDown = (ev: PointerEvent): void => {
    this.callbacks.onUserGesture();
    if (ev.button === 2 && this.cameraRig.getMode() === 'macro') {
      this.callbacks.onExitMacro();
      return;
    }
    if (ev.button !== 0) return;

    this.pointerDownPos = { x: ev.clientX, y: ev.clientY };
    this.pointerDownTime = performance.now();
    this.lastClientX = ev.clientX;

    // 检测 OPT-02 导轨成像屏或 OPT-08 主焦凸透镜/点火靶屏水平直拖
    const customHit = this.pickCustomInteractive(ev.clientX, ev.clientY);
    if (customHit) {
      const kind = customHit.userData.interactiveKind as string | undefined;
      if (kind === 'pinhole_screen') {
        this.draggingPinholeScreen = true;
        this.cameraRig.setOrbitEnabled(false);
        this.canvas.style.cursor = 'ew-resize';
        return;
      }
      if (kind === 'lens_focus_u' || kind === 'lens_target_d') {
        this.draggingLensRailKind = kind;
        this.cameraRig.setOrbitEnabled(false);
        this.canvas.style.cursor = 'ew-resize';
        return;
      }
    }

    const focusedId = this.cameraRig.getFocusedDeviceId();
    if (this.cameraRig.getMode() === 'macro' && focusedId) {
      const picked = this.pickMirrorPart(ev.clientX, ev.clientY);
      if (picked && picked.mirrorId === focusedId) {
        const rig = this.deviceRigs.mirrors.get(focusedId);
        if (rig) {
          this.draggingMirrorId = focusedId;
          this.draggingPart = picked.part;
          this.activeDragAction = this.resolveEffectiveAction(picked.part);
          this.accumDeg = 0;
          this.cameraRig.setOrbitEnabled(false);

          if (this.activeDragAction === 'dial_ring') {
            this.updateNdc(ev.clientX, ev.clientY);
            this.raycaster.setFromCamera(this.pointerNdc, this.cameraRig.camera);
            if (this.raycaster.ray.intersectPlane(this.groundPlane, this.hitPoint)) {
              const dx = this.hitPoint.x - rig.worldPos.x;
              const dz = this.hitPoint.z - rig.worldPos.z;
              this.lastPolarAngleRad = Math.atan2(-dz, dx);
            }
          }

          this.emitPartState({
            mirrorId: focusedId,
            part: picked.part,
            effectiveAction: this.activeDragAction,
            dragging: true,
          });
        }
      }
    } else {
      // 全景态也允许直接按住底座黄铜游标外环直拖快调（尤其方便 OPT-01 零文字直觉上手！）
      const picked = this.pickMirrorPart(ev.clientX, ev.clientY);
      if (picked && picked.part === 'vernier') {
        const rig = this.deviceRigs.mirrors.get(picked.mirrorId);
        if (rig) {
          this.draggingMirrorId = picked.mirrorId;
          this.draggingPart = 'vernier';
          this.activeDragAction = 'dial_ring';
          this.accumDeg = 0;
          this.cameraRig.setOrbitEnabled(false);

          this.updateNdc(ev.clientX, ev.clientY);
          this.raycaster.setFromCamera(this.pointerNdc, this.cameraRig.camera);
          if (this.raycaster.ray.intersectPlane(this.groundPlane, this.hitPoint)) {
            const dx = this.hitPoint.x - rig.worldPos.x;
            const dz = this.hitPoint.z - rig.worldPos.z;
            this.lastPolarAngleRad = Math.atan2(-dz, dx);
          }
          this.emitPartState({
            mirrorId: picked.mirrorId,
            part: 'vernier',
            effectiveAction: 'dial_ring',
            dragging: true,
          });
        }
      }
    }
  };

  private onPointerMove = (ev: PointerEvent): void => {
    if (this.draggingPinholeScreen) {
      this.updateNdc(ev.clientX, ev.clientY);
      this.raycaster.setFromCamera(this.pointerNdc, this.cameraRig.camera);
      if (this.raycaster.ray.intersectPlane(this.opticPlane, this.hitPoint)) {
        this.callbacks.onDragPinholeScreenX?.(this.hitPoint.x);
      }
      return;
    }
    if (this.draggingLensRailKind) {
      this.updateNdc(ev.clientX, ev.clientY);
      this.raycaster.setFromCamera(this.pointerNdc, this.cameraRig.camera);
      if (this.raycaster.ray.intersectPlane(this.opticPlane, this.hitPoint)) {
        this.callbacks.onDragLensRailX?.(this.draggingLensRailKind, this.hitPoint.x);
      }
      return;
    }

    if (!this.draggingMirrorId) {
      const focusedId = this.cameraRig.getFocusedDeviceId();
      if (this.cameraRig.getMode() === 'macro' && focusedId) {
        const picked = this.pickMirrorPart(ev.clientX, ev.clientY);
        if (picked && picked.mirrorId === focusedId) {
          this.emitPartState({
            mirrorId: focusedId,
            part: picked.part,
            effectiveAction: this.resolveEffectiveAction(picked.part),
            dragging: false,
          });
        } else {
          this.emitPartState({ mirrorId: null, part: null, effectiveAction: null, dragging: false });
        }
      } else {
        const picked = this.pickMirrorPart(ev.clientX, ev.clientY);
        if (picked) {
          this.emitPartState({
            mirrorId: picked.mirrorId,
            part: picked.part,
            effectiveAction: picked.part === 'vernier' ? 'dial_ring' : null,
            dragging: false,
          });
        } else {
          const custom = this.pickCustomInteractive(ev.clientX, ev.clientY);
          this.emitPartState({ mirrorId: null, part: null, effectiveAction: null, dragging: false });
          if (custom) {
            const cKind = custom.userData.interactiveKind as string | undefined;
            this.canvas.style.cursor =
              cKind === 'pinhole_screen' || cKind === 'lens_focus_u' || cKind === 'lens_target_d'
                ? 'ew-resize'
                : 'pointer';
          }
        }
      }
      return;
    }

    const rig = this.deviceRigs.mirrors.get(this.draggingMirrorId);
    if (!rig) return;

    const stepDeg = rig.stepDeg || this.params.stepDeg || 5;

    if (this.activeDragAction === 'dial_ring') {
      this.updateNdc(ev.clientX, ev.clientY);
      this.raycaster.setFromCamera(this.pointerNdc, this.cameraRig.camera);
      if (this.raycaster.ray.intersectPlane(this.groundPlane, this.hitPoint)) {
        const dx = this.hitPoint.x - rig.worldPos.x;
        const dz = this.hitPoint.z - rig.worldPos.z;
        const curRad = Math.atan2(-dz, dx);
        let deltaRad = curRad - this.lastPolarAngleRad;
        if (deltaRad > Math.PI) deltaRad -= Math.PI * 2;
        if (deltaRad < -Math.PI) deltaRad += Math.PI * 2;
        this.lastPolarAngleRad = curRad;
        this.accumDeg += THREE.MathUtils.radToDeg(deltaRad) * this.params.sensitivity;
      }
    } else {
      const dx = ev.clientX - this.lastClientX;
      this.lastClientX = ev.clientX;
      const speedFactor = Math.abs(dx) > 10 ? 1.32 : 0.72;
      this.accumDeg += dx * 0.28 * speedFactor * this.params.sensitivity;
    }

    if (Math.abs(this.accumDeg) >= stepDeg) {
      const steps = Math.trunc(this.accumDeg / stepDeg);
      this.accumDeg -= steps * stepDeg;
      this.callbacks.onStepAngle(this.draggingMirrorId, steps);
    }
  };

  private onPointerUp = (ev: PointerEvent): void => {
    if (this.draggingPinholeScreen || this.draggingLensRailKind) {
      this.draggingPinholeScreen = false;
      this.draggingLensRailKind = null;
      this.cameraRig.setOrbitEnabled(true);
      this.canvas.style.cursor = '';
      return;
    }

    const moveDist = Math.hypot(ev.clientX - this.pointerDownPos.x, ev.clientY - this.pointerDownPos.y);
    const dt = performance.now() - this.pointerDownTime;
    const isTap = moveDist <= 8 && dt <= 380;

    if (this.draggingMirrorId) {
      const prevId = this.draggingMirrorId;
      const prevPart = this.draggingPart;
      this.draggingMirrorId = null;
      this.draggingPart = null;
      this.cameraRig.setOrbitEnabled(true);
      this.emitPartState({
        mirrorId: prevId,
        part: prevPart,
        effectiveAction: prevPart ? this.resolveEffectiveAction(prevPart) : null,
        dragging: false,
      });
      // 全景态轻点游标环（未发生拖拽移动）同样支持切入微距特写！
      if (isTap && this.cameraRig.getMode() !== 'macro') {
        this.callbacks.onSelectMirror(prevId);
      }
      return;
    }

    if (!isTap) return;

    const picked = this.pickMirrorPart(ev.clientX, ev.clientY);
    if (picked) {
      this.callbacks.onSelectMirror(picked.mirrorId);
      return;
    }

    const custom = this.pickCustomInteractive(ev.clientX, ev.clientY);
    if (custom) {
      const kind = custom.userData.interactiveKind as string | undefined;
      if (kind === 'pinhole_source') {
        this.callbacks.onCustomAction?.('pinhole-rot');
        return;
      }
      if (kind === 'pinhole_aperture') {
        this.callbacks.onCustomAction?.('pinhole-ap-cycle');
        return;
      }
      if (kind === 'mirror_beacon') {
        this.callbacks.onCustomAction?.('mw-select', custom.userData.deviceId as string);
        return;
      }
      if (kind === 'mirror_grid_slot') {
        this.callbacks.onCustomAction?.('mw-place-slot', custom.userData.slotIndex as number);
        return;
      }
      if (kind === 'mirror_rear_screen') {
        this.callbacks.onCustomAction?.('mw-rear-screen');
        return;
      }
      if (kind === 'color_filter') {
        this.callbacks.onCustomAction?.('cycle-filter', custom.userData.deviceId as string);
        return;
      }
      if (kind === 'q6b_socket') {
        this.callbacks.onCustomAction?.('q6b-mount', custom.userData.socketId as string);
        return;
      }
      if (kind === 'refract_tank_valve') {
        this.callbacks.onCustomAction?.('tank-toggle');
        return;
      }
      if (kind === 'lens_slot') {
        const slotId = custom.userData.deviceId as string;
        this.callbacks.onCustomAction?.(slotId === 'LENS-SLOT-1' ? 'lens-slot1' : 'lens-slot2');
        return;
      }
      if (kind === 'q7b_pulse_lever') {
        this.callbacks.onCustomAction?.('q7b-pulse');
        return;
      }
    }

    if (this.cameraRig.getMode() === 'macro') {
      const now = performance.now();
      if (now - this.lastTapTime < 340) {
        this.callbacks.onExitMacro();
        this.lastTapTime = 0;
      } else {
        this.lastTapTime = now;
      }
    }
  };

  private onKeyDown = (ev: KeyboardEvent): void => {
    this.callbacks.onUserGesture();
    if (ev.key === 'Escape' && this.cameraRig.getMode() === 'macro') {
      this.callbacks.onExitMacro();
      return;
    }
    const focusedId = this.cameraRig.getFocusedDeviceId();
    if (!focusedId) return;
    if (ev.key === 'ArrowLeft' || ev.key === 'a' || ev.key === 'A') {
      this.callbacks.onStepAngle(focusedId, 1);
    } else if (ev.key === 'ArrowRight' || ev.key === 'd' || ev.key === 'D') {
      this.callbacks.onStepAngle(focusedId, -1);
    }
  };

  private handleZoomOutImpulse(impulseMagnitude: number): void {
    if (this.cameraRig.getMode() !== 'macro') {
      this.edgeArmedAt = 0;
      this.edgePullAccum = 0;
      return;
    }

    const now = performance.now();
    if (!this.cameraRig.isAtMacroMaxDistance(0.15)) {
      this.edgeArmedAt = 0;
      this.edgePullAccum = 0;
      return;
    }

    if (this.edgeArmedAt === 0 || now - this.lastEdgeImpulseAt > 450) {
      this.edgeArmedAt = now;
      this.lastEdgeImpulseAt = now;
      this.edgePullAccum = 0;
      return;
    }

    this.lastEdgeImpulseAt = now;
    if (now - this.edgeArmedAt >= 70) {
      this.edgePullAccum += impulseMagnitude;
      if (this.edgePullAccum >= 32) {
        this.edgeArmedAt = 0;
        this.edgePullAccum = 0;
        this.callbacks.onExitMacro();
      }
    }
  }

  private onWheel = (ev: WheelEvent): void => {
    this.callbacks.onUserGesture();
    if (ev.deltaY > 0) {
      const magnitude = ev.ctrlKey ? ev.deltaY * 3.2 : ev.deltaY * 0.55;
      this.handleZoomOutImpulse(magnitude);
    } else if (ev.deltaY < 0) {
      this.edgeArmedAt = 0;
      this.edgePullAccum = 0;
    }
  };

  private onTouchStart = (ev: TouchEvent): void => {
    if (ev.touches.length === 2) {
      const dx = ev.touches[0].clientX - ev.touches[1].clientX;
      const dy = ev.touches[0].clientY - ev.touches[1].clientY;
      this.lastPinchDist = Math.hypot(dx, dy);
    }
  };

  private onTouchMove = (ev: TouchEvent): void => {
    if (ev.touches.length === 2 && this.lastPinchDist > 0) {
      const dx = ev.touches[0].clientX - ev.touches[1].clientX;
      const dy = ev.touches[0].clientY - ev.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const shrink = this.lastPinchDist - dist;
      this.lastPinchDist = dist;
      if (shrink > 1.5) {
        this.handleZoomOutImpulse(shrink * 1.4);
      } else if (shrink < -2) {
        this.edgeArmedAt = 0;
        this.edgePullAccum = 0;
      }
    }
  };

  private onTouchEnd = (ev: TouchEvent): void => {
    if (ev.touches.length < 2) {
      this.lastPinchDist = 0;
    }
  };

  dispose(): void {
    this.canvas.style.cursor = '';
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('touchstart', this.onTouchStart);
    this.canvas.removeEventListener('touchmove', this.onTouchMove);
    this.canvas.removeEventListener('touchend', this.onTouchEnd);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('keydown', this.onKeyDown);
  }
}
