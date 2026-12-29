import * as THREE from 'three';
import type { OpticsChamberConfig } from '../../core/types/level-schema';
import type { V2AssetLoader } from '../assets/asset-loader';

interface CutawayEntry {
  mesh: THREE.Mesh;
  materials: THREE.MeshStandardMaterial[];
  trimMaterials: THREE.MeshStandardMaterial[];
  edgeMat: THREE.LineBasicMaterial;
  currentAlpha: number;
  targetAlpha: number;
}

/**
 * L2 硬表面暗室舱体 + UV2 Cycles 离线烘焙 Lightmap + 精确物理隔断墙 (WALL-A/B) + 前景自动消隐器
 */
export class ModularChamberLayer {
  readonly group = new THREE.Group();
  private skylightBlades: THREE.Object3D | null = null;
  private skylightOpenProgress = 0;
  private skylightTarget = 0.3;
  private readonly occluders: CutawayEntry[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpTarget = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();

  constructor() {
    this.group.name = 'L2_MODULAR_CHAMBER';
  }

  async init(loader: V2AssetLoader, config: OpticsChamberConfig): Promise<void> {
    // 1. 加载已验收的暗室母版 GLB 并绑定 UV2 lightmap_chamber_2k.webp
    const chamberGltf = await loader.loadModel('L2_chamber_vintage_stone.glb');
    const lightmapTex = await loader.loadEnvTexture('env/lightmap_chamber_2k.webp');
    lightmapTex.flipY = false;

    const chamberRoot = chamberGltf.scene.clone(true);
    // 放大并拉远房间壳体（地板/墙壁/天花板等比放大至 1.55×，地板顶面保持 y=0.00m 严丝合缝），
    // 室内光学器件尺寸与坐标 100% 不变，为全景环绕留出宽敞自由的观景空间（24.8m × 24.8m × 11.6m）
    const roomScale = 1.55;
    chamberRoot.scale.set(roomScale, roomScale, roomScale);
    chamberRoot.position.set(0, 0, -6.0 * roomScale);

    chamberRoot.traverse((obj) => {
      if (obj.name === 'SKYLIGHT_BLADES') {
        this.skylightBlades = obj;
      }
      if (obj instanceof THREE.Mesh) {
        obj.receiveShadow = true;
        obj.castShadow = obj.name !== 'FLOOR_STONE_RAILS' && obj.name !== 'CONDUIT_FLOOR_ARMORED';
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const clonedMats: THREE.MeshStandardMaterial[] = [];
        for (let i = 0; i < mats.length; i++) {
          const m = mats[i].clone();
          if (m instanceof THREE.MeshStandardMaterial) {
            if (obj.geometry.attributes.uv1) {
              m.lightMap = lightmapTex;
              m.lightMapIntensity = 1.05;
            }
            m.transparent = false;
            m.opacity = 1.0;
            m.depthWrite = true;
            m.needsUpdate = true;
            clonedMats.push(m);
          }
          if (Array.isArray(obj.material)) {
            obj.material[i] = m;
          } else {
            obj.material = m;
          }
        }
        // P0: 外舱墙体 WALL_CORRUGATED_STONE 严禁全局透明降权，保持 100% 实体不透明以消除背景重影
      }
    });
    this.group.add(chamberRoot);

    // 2. 精确按 OPT_03_CONFIG 米制图纸构建硬表面倒角吸光隔断墙 (WALL-A & WALL-B)
    // 使用倒角斜切工业几何体（ExtrudeGeometry with bevel，绝非裸 BoxGeometry）
    this.buildOpticalPartitions(config);

    // 3. 地面微纳激光测绘标线网格（强化实验室尺度感）
    this.buildFloorOpticGrid(config);
  }

  private buildOpticalPartitions(config: OpticsChamberConfig): void {
    const partitionGroup = new THREE.Group();
    partitionGroup.name = 'OPTICAL_PARTITIONS';

    const absorberMatBase = new THREE.MeshStandardMaterial({
      color: 0x162030,
      metalness: 0.52,
      roughness: 0.62,
      transparent: true,
      opacity: 1.0,
    });

    const trimMatBase = new THREE.MeshStandardMaterial({
      color: 0x8b6f3d,
      metalness: 0.78,
      roughness: 0.34,
    });

    for (const box of config.wallBoxes) {
      const w = box.xMax - box.xMin;
      const d = box.zMax - box.zMin;
      const h = box.height;
      const cx = (box.xMin + box.xMax) * 0.5;
      const cz = (box.zMin + box.zMax) * 0.5;

      // 带倒角的工业吸光隔断墙体 (ExtrudeGeometry bevel)
      const bevel = 0.04;
      const shape = new THREE.Shape();
      const hw = Math.max(0.05, w * 0.5 - bevel);
      const hd = Math.max(0.05, d * 0.5 - bevel);
      shape.moveTo(-hw, -hd);
      shape.lineTo(hw, -hd);
      shape.lineTo(hw, hd);
      shape.lineTo(-hw, hd);
      shape.closePath();

      const extrudeGeom = new THREE.ExtrudeGeometry(shape, {
        depth: h - bevel * 2,
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 2,
      });
      extrudeGeom.rotateX(-Math.PI / 2);

      const mat = absorberMatBase.clone();
      mat.transparent = false;
      mat.opacity = 1.0;
      mat.depthWrite = true;
      const wallMesh = new THREE.Mesh(extrudeGeom, mat);
      wallMesh.name = box.id;
      wallMesh.position.set(cx, bevel, cz);
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      partitionGroup.add(wallMesh);

      // 清晰硬表面工业边缘轮廓线（与墙体同步，绝不出现“墙体消失只剩浮空薄片”）
      const edgeGeom = new THREE.EdgesGeometry(extrudeGeom, 28);
      const edgeMat = new THREE.LineBasicMaterial({
        color: 0x64748b,
        transparent: true,
        opacity: 0.85,
      });
      const edgeLines = new THREE.LineSegments(edgeGeom, edgeMat);
      wallMesh.add(edgeLines);

      // 光学平面 Y=1.35m 处的拉丝黄铜工业警示导槽（与墙体共用消隐状态）
      const trimShape = new THREE.Shape();
      trimShape.moveTo(-w * 0.5 - 0.015, -d * 0.5 - 0.015);
      trimShape.lineTo(w * 0.5 + 0.015, -d * 0.5 - 0.015);
      trimShape.lineTo(w * 0.5 + 0.015, d * 0.5 + 0.015);
      trimShape.lineTo(-w * 0.5 - 0.015, d * 0.5 + 0.015);
      trimShape.closePath();
      const trimGeom = new THREE.ExtrudeGeometry(trimShape, {
        depth: 0.045,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.008,
        bevelSegments: 1,
      });
      trimGeom.rotateX(-Math.PI / 2);
      const trimMat = trimMatBase.clone();
      const trimMesh = new THREE.Mesh(trimGeom, trimMat);
      trimMesh.position.set(cx, config.opticPlaneY - 0.022, cz);
      partitionGroup.add(trimMesh);

      if (box.occluder) {
        this.registerOccluder(wallMesh, [mat], [trimMat], edgeMat);
      }
    }

    this.group.add(partitionGroup);
  }

  private buildFloorOpticGrid(config: OpticsChamberConfig): void {
    const { xMin, xMax, zMin, zMax } = config.bounds;
    const pts: number[] = [];
    for (let x = Math.ceil(xMin); x <= Math.floor(xMax); x += 1) {
      pts.push(x, 0.012, zMin, x, 0.012, zMax);
    }
    for (let z = Math.ceil(zMin); z <= Math.floor(zMax); z += 1) {
      pts.push(xMin, 0.012, z, xMax, 0.012, z);
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.12,
    });
    const grid = new THREE.LineSegments(geom, mat);
    grid.name = 'FLOOR_METRIC_GRID';
    this.group.add(grid);
  }

  private registerOccluder(
    mesh: THREE.Mesh,
    materials: THREE.MeshStandardMaterial[],
    trimMaterials: THREE.MeshStandardMaterial[],
    edgeMat: THREE.LineBasicMaterial
  ): void {
    this.occluders.push({
      mesh,
      materials,
      trimMaterials,
      edgeMat,
      currentAlpha: 1.0,
      targetAlpha: 1.0,
    });
  }

  setSkylightOpen(ratio: number): void {
    this.skylightTarget = THREE.MathUtils.clamp(ratio, 0, 1);
  }

  /**
   * 前景自动消隐检测（仅影响视觉 Alpha，绝不改变物理遮挡判定）：
   * - 全景态 (!isMacroMode)：WALL-A / WALL-B 严禁消隐，始终保持 100% 实体不透明
   * - 微距态 (isMacroMode)：仅当隔断墙确实挡住当前聚焦转台时淡化至最低 0.48（≥0.45），轮廓线与黄铜导槽同步
   */
  update(dt: number, camera: THREE.Camera, focusPoint: THREE.Vector3, isMacroMode = false): void {
    // 顶部可控百叶天窗旋转动画
    this.skylightOpenProgress += (this.skylightTarget - this.skylightOpenProgress) * Math.min(1, dt * 3.5);
    if (this.skylightBlades) {
      this.skylightBlades.rotation.x = this.skylightOpenProgress * 0.52;
    }

    if (this.occluders.length === 0) return;

    for (const o of this.occluders) {
      o.targetAlpha = 1.0;
    }

    if (isMacroMode) {
      const camPos = camera.position;
      this.tmpRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
      const meshes = this.occluders.map((o) => o.mesh);

      const offsets = [0, -0.35, 0.35];
      for (const off of offsets) {
        this.tmpTarget.copy(focusPoint).addScaledVector(this.tmpRight, off);
        this.tmpDir.subVectors(this.tmpTarget, camPos);
        const dist = this.tmpDir.length();
        if (dist < 0.2) continue;
        this.tmpDir.divideScalar(dist);

        this.raycaster.set(camPos, this.tmpDir);
        this.raycaster.near = 0.2;
        this.raycaster.far = dist - 0.35;

        const hits = this.raycaster.intersectObjects(meshes, false);
        for (const hit of hits) {
          const entry = this.occluders.find((o) => o.mesh === hit.object);
          if (entry) {
            entry.targetAlpha = 0.48;
          }
        }
      }
    }

    for (const o of this.occluders) {
      const rate = o.targetAlpha < o.currentAlpha ? 1 / 0.22 : 1 / 0.3;
      o.currentAlpha += (o.targetAlpha - o.currentAlpha) * Math.min(1, dt * rate * 3.0);
      if (Math.abs(o.currentAlpha - o.targetAlpha) < 0.005) {
        o.currentAlpha = o.targetAlpha;
      }
      const isTranslucent = o.currentAlpha < 0.99;
      for (const mat of o.materials) {
        mat.transparent = isTranslucent;
        mat.opacity = o.currentAlpha;
        mat.depthWrite = !isTranslucent;
      }
      for (const tMat of o.trimMaterials) {
        tMat.transparent = isTranslucent;
        tMat.opacity = o.currentAlpha;
        tMat.depthWrite = !isTranslucent;
      }
      o.edgeMat.opacity = isTranslucent ? 0.92 : 0.72;
      o.edgeMat.color.setHex(isTranslucent ? 0x38bdf8 : 0x64748b);
    }
  }

  dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
  }
}
