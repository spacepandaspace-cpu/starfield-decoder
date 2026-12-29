import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { OpticsChamberConfig } from '../../core/types/level-schema';

export interface AssetNodeDescriptor {
  name: string;
  type: 'empty' | 'mesh';
  tris?: number;
  translation?: [number, number, number];
  attributes?: string[];
  children?: AssetNodeDescriptor[];
}

export interface ManifestAssetEntry {
  file: string;
  path: string;
  size_bytes: number;
  size_mb: number;
  sha256: string;
  triangles?: number;
  bbox_min_m?: [number, number, number];
  bbox_max_m?: [number, number, number];
  size_m?: [number, number, number];
  has_texcoord_1_uv2?: boolean;
  node_tree?: AssetNodeDescriptor[];
  format?: string;
  resolution?: [number, number];
}

export interface AssetBatch {
  batch: string;
  generated: string;
  blender?: string;
  format?: string;
  assets: ManifestAssetEntry[];
}

export interface AssetManifest {
  project: string;
  generated_at: string;
  total_assets: number;
  runtime_root: string;
  batches: Record<string, AssetBatch>;
}

export interface VoiceClipEntry {
  audio_id: string;
  role_id: string;
  role: string;
  file: string;
  duration_s: number;
  size_bytes: number;
  text: string;
}

export interface VoiceManifest {
  version: string;
  model: string;
  total_clips: number;
  total_duration_s: number;
  total_size_bytes: number;
  clips: VoiceClipEntry[];
}

export interface LoadedAssetReport {
  file: string;
  path: string;
  kind: 'glb' | 'hdr' | 'webp';
  ok: boolean;
  ms: number;
  triangles?: number;
  hasUv2?: boolean;
  missingNodes?: string[];
  error?: string;
}

export interface AssetBudgetReport {
  mode: string;
  firstScreenBytes: number;
  firstScreenMB: number;
  loadedFiles: string[];
  within10MbBudget: boolean;
  currentTotalBytes: number;
  currentTotalMB: number;
  allLoadedFiles: string[];
}

const TEN_MB_BYTES = 10 * 1024 * 1024;

export function getRequiredAssetsForChamber(config: OpticsChamberConfig): {
  models: string[];
  envTextures: string[];
} {
  const models: string[] = ['L2_chamber_vintage_stone.glb'];
  const envTextures: string[] = ['env/lightmap_chamber_2k.webp'];

  if (config.pinholeRig) {
    models.push('L3_hunyuan_pinhole_rig.glb');
  } else if (config.mirrorWallSymmetry) {
    models.push('L3_hunyuan_mirror_wall_04.glb');
  } else if (config.lensRail) {
    models.push('L3_hunyuan_lens_assembly.glb', 'L3_hunyuan_airlock_stargate.glb');
  } else {
    models.push('L3_hunyuan_mirror_turntable.glb', 'L3_hunyuan_airlock_stargate.glb');
    if (config.prism) {
      models.push('L3_hunyuan_prism_60.glb');
    }
    if (config.beamSplitters && config.beamSplitters.length > 0) {
      models.push('L3_hunyuan_splitter_50.glb');
    }
    if (
      (config.refractTanks && config.refractTanks.length > 0) ||
      (config.quartzGuides && config.quartzGuides.length > 0)
    ) {
      models.push('L3_hunyuan_refract_tank.glb');
    }
    if (config.overloads.length > 0) {
      models.push('L3_hunyuan_hazard_overload.glb');
    }
  }
  return { models, envTextures };
}

export class V2AssetLoader {
  private readonly gltfLoader = new GLTFLoader();
  private readonly rgbeLoader = new RGBELoader();
  private readonly texLoader = new THREE.TextureLoader();

  private manifest: AssetManifest | null = null;
  private voiceManifest: VoiceManifest | null = null;
  private readonly entryMap = new Map<string, ManifestAssetEntry>();
  private readonly gltfCache = new Map<string, GLTF>();
  private readonly textureCache = new Map<string, THREE.Texture>();
  private readonly inFlightModels = new Map<string, Promise<GLTF>>();
  private readonly inFlightTextures = new Map<string, Promise<THREE.Texture>>();

  private readonly loadedBytesByFile = new Map<string, number>();
  private firstScreenSnapshot: {
    mode: string;
    bytes: number;
    files: string[];
  } | null = null;
  private idlePrefetchTimer: number | null = null;

  async loadManifest(url = './assets/models/asset_manifest.json'): Promise<AssetManifest> {
    if (this.manifest) return this.manifest;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch asset_manifest.json (${res.status})`);
    }
    const data = (await res.json()) as AssetManifest;
    this.manifest = data;
    this.entryMap.clear();
    for (const batch of Object.values(data.batches)) {
      for (const item of batch.assets) {
        this.entryMap.set(item.file, item);
      }
    }
    return data;
  }

  async loadVoiceManifest(url = './assets/voice/voice_manifest.json'): Promise<VoiceManifest> {
    if (this.voiceManifest) return this.voiceManifest;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch voice_manifest.json (${res.status})`);
    }
    const data = (await res.json()) as VoiceManifest;
    this.voiceManifest = data;
    return data;
  }

  getAllEntries(): ManifestAssetEntry[] {
    return Array.from(this.entryMap.values());
  }

  getEntry(file: string): ManifestAssetEntry | undefined {
    return this.entryMap.get(file);
  }

  async loadModel(file: string): Promise<GLTF> {
    const cached = this.gltfCache.get(file);
    if (cached) return cached;
    const inflight = this.inFlightModels.get(file);
    if (inflight) return inflight;

    const entry = this.entryMap.get(file);
    if (!entry) {
      throw new Error(`Asset not found in manifest: ${file}`);
    }
    this.recordLoadedAssetBytes(file, entry.size_bytes);

    const promise = this.gltfLoader
      .loadAsync(`./${entry.path}`)
      .then((gltf) => {
        this.gltfCache.set(file, gltf);
        this.inFlightModels.delete(file);
        return gltf;
      })
      .catch((err) => {
        this.inFlightModels.delete(file);
        throw err;
      });
    this.inFlightModels.set(file, promise);
    return promise;
  }

  async loadEnvTexture(file: string): Promise<THREE.Texture> {
    const cached = this.textureCache.get(file);
    if (cached) return cached;
    const inflight = this.inFlightTextures.get(file);
    if (inflight) return inflight;

    const entry = this.entryMap.get(file);
    if (!entry) {
      throw new Error(`Env asset not found in manifest: ${file}`);
    }
    this.recordLoadedAssetBytes(file, entry.size_bytes);

    const url = `./${entry.path}`;
    const promise = (file.endsWith('.hdr') ? this.rgbeLoader.loadAsync(url) : this.texLoader.loadAsync(url))
      .then((tex) => {
        if (file.endsWith('.hdr') || file.includes('cloudsea')) {
          tex.mapping = THREE.EquirectangularReflectionMapping;
        }
        if (file.endsWith('.webp')) {
          tex.colorSpace = THREE.SRGBColorSpace;
        }
        this.textureCache.set(file, tex);
        this.inFlightTextures.delete(file);
        return tex;
      })
      .catch((err) => {
        this.inFlightTextures.delete(file);
        throw err;
      });
    this.inFlightTextures.set(file, promise);
    return promise;
  }

  public isModelCached(file: string): boolean {
    return this.gltfCache.has(file);
  }

  public recordVoiceAssetBytes(audioFile: string, sizeBytes: number): void {
    this.recordLoadedAssetBytes(`voice/${audioFile}`, sizeBytes);
  }

  private recordLoadedAssetBytes(key: string, sizeBytes: number): void {
    if (!this.loadedBytesByFile.has(key) && Number.isFinite(sizeBytes) && sizeBytes > 0) {
      this.loadedBytesByFile.set(key, sizeBytes);
    }
  }

  private computeCurrentLoadedBytes(): { bytes: number; files: string[] } {
    let bytes = 0;
    const files: string[] = [];
    for (const [k, b] of this.loadedBytesByFile.entries()) {
      bytes += b;
      files.push(k);
    }
    return { bytes, files };
  }

  /**
   * 锁定“首屏可交互 / 过场首帧启动”资产包体快照（严格遵守 PRD V2.0 §8 首屏 ≤ 10.0 MB 硬红线）
   */
  public lockFirstScreenSnapshot(mode: string, forceUpdate = false): AssetBudgetReport {
    if (!this.firstScreenSnapshot || forceUpdate) {
      const cur = this.computeCurrentLoadedBytes();
      this.firstScreenSnapshot = {
        mode,
        bytes: cur.bytes,
        files: [...cur.files],
      };
    }
    return this.getAssetBudgetReport();
  }

  public getAssetBudgetReport(): AssetBudgetReport {
    const cur = this.computeCurrentLoadedBytes();
    const snap = this.firstScreenSnapshot ?? {
      mode: 'pending',
      bytes: cur.bytes,
      files: cur.files,
    };
    const firstScreenMB = Math.round((snap.bytes / (1024 * 1024)) * 1000) / 1000;
    const currentTotalMB = Math.round((cur.bytes / (1024 * 1024)) * 1000) / 1000;
    return {
      mode: snap.mode,
      firstScreenBytes: snap.bytes,
      firstScreenMB,
      loadedFiles: [...snap.files],
      within10MbBudget: snap.bytes <= TEN_MB_BYTES,
      currentTotalBytes: cur.bytes,
      currentTotalMB,
      allLoadedFiles: cur.files,
    };
  }

  /**
   * 阶段 C：局内稳定渲染后通过 requestIdleCallback（Safari 降级 setTimeout）静默逐个预取下一关 GLB
   */
  public scheduleIdlePrefetch(modelFiles: string[], delayMs = 1500): void {
    if (typeof window === 'undefined') return;
    if (this.idlePrefetchTimer !== null) {
      window.clearTimeout(this.idlePrefetchTimer);
      this.idlePrefetchTimer = null;
    }

    const queue = modelFiles.filter((f) => this.entryMap.has(f) && !this.gltfCache.has(f));
    if (queue.length === 0) return;

    const runNext = (idx: number) => {
      if (idx >= queue.length) return;
      const scheduleIdle =
        (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
          .requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 180));

      scheduleIdle(
        () => {
          const target = queue[idx];
          if (this.gltfCache.has(target)) {
            runNext(idx + 1);
            return;
          }
          void this.loadModel(target)
            .catch(() => {
              // 静默忽略后台预取网络抖动，正式切关时会自动重试
            })
            .finally(() => {
              runNext(idx + 1);
            });
        },
        { timeout: 2000 },
      );
    };

    this.idlePrefetchTimer = window.setTimeout(() => {
      this.idlePrefetchTimer = null;
      runNext(0);
    }, delayMs);
  }

  async verifyAllRuntimeAssets(): Promise<LoadedAssetReport[]> {
    await this.loadManifest();
    const reports: LoadedAssetReport[] = [];

    for (const entry of this.getAllEntries()) {
      const t0 = performance.now();
      const kind: 'glb' | 'hdr' | 'webp' = entry.file.endsWith('.glb')
        ? 'glb'
        : entry.file.endsWith('.hdr')
          ? 'hdr'
          : 'webp';

      try {
        if (kind === 'glb') {
          const gltf = await this.loadModel(entry.file);
          const sceneNodes = new Set<string>();
          let triangles = 0;
          let meshCount = 0;
          let uv2Count = 0;

          gltf.scene.traverse((obj) => {
            if (obj.name) sceneNodes.add(obj.name);
            if (obj instanceof THREE.Mesh) {
              meshCount++;
              const geom = obj.geometry;
              if (geom.index) {
                triangles += geom.index.count / 3;
              } else if (geom.attributes.position) {
                triangles += geom.attributes.position.count / 3;
              }
              if (geom.attributes.uv1) {
                uv2Count++;
              }
            }
          });

          const expectedNames: string[] = [];
          const collectNames = (nodes?: AssetNodeDescriptor[]) => {
            if (!nodes) return;
            for (const n of nodes) {
              expectedNames.push(n.name);
              collectNames(n.children);
            }
          };
          collectNames(entry.node_tree);
          const missingNodes = expectedNames.filter((n) => !sceneNodes.has(n));

          reports.push({
            file: entry.file,
            path: entry.path,
            kind,
            ok: missingNodes.length === 0,
            ms: Math.round(performance.now() - t0),
            triangles: Math.round(triangles),
            hasUv2: meshCount > 0 && uv2Count === meshCount,
            missingNodes: missingNodes.length > 0 ? missingNodes : undefined,
          });
        } else {
          await this.loadEnvTexture(entry.file);
          reports.push({
            file: entry.file,
            path: entry.path,
            kind,
            ok: true,
            ms: Math.round(performance.now() - t0),
          });
        }
      } catch (err) {
        reports.push({
          file: entry.file,
          path: entry.path,
          kind,
          ok: false,
          ms: Math.round(performance.now() - t0),
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return reports;
  }
}
