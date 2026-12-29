import type {
  BeamSplitterConfig,
  ColorFilterGateConfig,
  FilterBandMode,
  MirrorConfig,
  OpticsChamberConfig,
  OverloadZoneConfig,
  QuartzGuideConfig,
  ReceiverConfig,
  RefractTankConfig,
  WavelengthSpec,
} from '../../types/level-schema.ts';
import type {
  ARTelemetryPrimitive,
  ChamberInputSnapshot,
  IPhysicsSolver,
  OpticalImpactPoint,
  OpticalRaySegment,
  OpticsFieldPayload,
  PhysicsSolveResult,
  QuartzGuideRuntimeStatus,
  Vec2XZ,
  WavelengthKey,
} from '../../types/physics-contract.ts';
import { solveImagingOptics } from './imaging-solver.ts';

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const EPS = 1e-7;
const MAX_TRACE_STEPS = 16;
const MAX_PRISM_TIR_BOUNCES = 4;
const MAX_BRANCH_DEPTH = 8;
const MAX_TOTAL_SEGMENTS_PER_WL = 32;

// ===== 纯 2D (X, Z) 向量几何工具 =====
const vAdd = (a: Vec2XZ, b: Vec2XZ): Vec2XZ => ({ x: a.x + b.x, z: a.z + b.z });
const vSub = (a: Vec2XZ, b: Vec2XZ): Vec2XZ => ({ x: a.x - b.x, z: a.z - b.z });
const vScale = (a: Vec2XZ, s: number): Vec2XZ => ({ x: a.x * s, z: a.z * s });
const vDot = (a: Vec2XZ, b: Vec2XZ): number => a.x * b.x + a.z * b.z;
const vCross = (a: Vec2XZ, b: Vec2XZ): number => a.x * b.z - a.z * b.x;
const vLen = (a: Vec2XZ): number => Math.hypot(a.x, a.z);
const vNorm = (a: Vec2XZ): Vec2XZ => {
  const l = vLen(a);
  return l < EPS ? { x: 0, z: 0 } : { x: a.x / l, z: a.z / l };
};
const reflect = (d: Vec2XZ, n: Vec2XZ): Vec2XZ => vSub(d, vScale(n, 2 * vDot(d, n)));

/**
 * 角度转单位方向向量：0°=+X(东), 90°=-Z(北), 180°=-X(西), 270°=+Z(南)
 */
export function dirFromDeg(deg: number): Vec2XZ {
  return {
    x: Math.cos(deg * DEG),
    z: -Math.sin(deg * DEG),
  };
}

/**
 * 方向向量转 [0, 360) 角度
 */
export function degFromDir(d: Vec2XZ): number {
  let a = Math.atan2(-d.z, d.x) * RAD;
  if (a < 0) a += 360;
  return a;
}

/**
 * 构造等边三棱镜 2D 顶点（基准顶角朝北 -Z，底边水平 +Z）
 */
export function buildPrismVerts(center: Vec2XZ, sideLen: number, rotDeg: number): Vec2XZ[] {
  const radius = sideLen / Math.sqrt(3);
  const baseAngles = [90, 210, 330];
  return baseAngles.map((a) => {
    const rad = (a + rotDeg) * DEG;
    return {
      x: center.x + radius * Math.cos(rad),
      z: center.z - radius * Math.sin(rad),
    };
  });
}

function buildTankVerts(tank: RefractTankConfig): Vec2XZ[] {
  return [
    { x: tank.xMin, z: tank.zMin },
    { x: tank.xMax, z: tank.zMin },
    { x: tank.xMax, z: tank.zMax },
    { x: tank.xMin, z: tank.zMax },
  ];
}

interface SegmentHit {
  t: number;
  u: number;
  point: Vec2XZ;
}

interface CircleHit {
  t: number;
  point: Vec2XZ;
}

interface PolygonHit extends SegmentHit {
  faceIndex: number;
  normalOut: Vec2XZ;
}

function raySegmentIntersect(o: Vec2XZ, d: Vec2XZ, a: Vec2XZ, b: Vec2XZ): SegmentHit | null {
  const s = vSub(b, a);
  const denom = vCross(d, s);
  if (Math.abs(denom) < EPS) return null;
  const qp = vSub(a, o);
  const t = vCross(qp, s) / denom;
  const u = vCross(qp, d) / denom;
  if (t > 1e-5 && u >= -1e-6 && u <= 1 + 1e-6) {
    return { t, u, point: vAdd(o, vScale(d, t)) };
  }
  return null;
}

function rayCircleIntersect(o: Vec2XZ, d: Vec2XZ, center: Vec2XZ, radius: number): CircleHit | null {
  const oc = vSub(o, center);
  const b = vDot(oc, d);
  const c = vDot(oc, oc) - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  let t = -b - sq;
  if (t <= 1e-5) t = -b + sq;
  if (t <= 1e-5) return null;
  return { t, point: vAdd(o, vScale(d, t)) };
}

function rayPolygonFaces(o: Vec2XZ, d: Vec2XZ, verts: Vec2XZ[]): PolygonHit | null {
  let cx = 0;
  let cz = 0;
  for (const v of verts) {
    cx += v.x;
    cz += v.z;
  }
  const center: Vec2XZ = { x: cx / verts.length, z: cz / verts.length };

  let best: PolygonHit | null = null;
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    const hit = raySegmentIntersect(o, d, a, b);
    if (!hit) continue;
    if (!best || hit.t < best.t) {
      const edge = vSub(b, a);
      let n = vNorm({ x: -edge.z, z: edge.x });
      const mid = vScale(vAdd(a, b), 0.5);
      if (vDot(n, vSub(mid, center)) < 0) {
        n = vScale(n, -1);
      }
      best = { ...hit, faceIndex: i, normalOut: n };
    }
  }
  return best;
}

export interface SnellResult {
  tir: boolean;
  dir: Vec2XZ;
  angleI: number;
  angleT?: number;
}

export function refractSnell(d: Vec2XZ, normalAgainstRay: Vec2XZ, n1: number, n2: number): SnellResult {
  const n = vDot(d, normalAgainstRay) < 0 ? normalAgainstRay : vScale(normalAgainstRay, -1);
  const cosI = Math.min(1, Math.max(0, -vDot(d, n)));
  const angleI = Math.acos(cosI) * RAD;
  const eta = n1 / n2;
  const sinT2 = eta * eta * Math.max(0, 1 - cosI * cosI);
  if (sinT2 >= 1 - EPS) {
    return { tir: true, dir: vNorm(reflect(d, n)), angleI };
  }
  const cosT = Math.sqrt(1 - sinT2);
  const dir = vNorm(vAdd(vScale(d, eta), vScale(n, eta * cosI - cosT)));
  return {
    tir: false,
    dir,
    angleI,
    angleT: Math.acos(Math.min(1, cosT)) * RAD,
  };
}

interface RuntimeMirror {
  config: MirrorConfig;
  pos: Vec2XZ;
  angleDeg: number;
  n: Vec2XZ;
  a: Vec2XZ;
  b: Vec2XZ;
}

interface RuntimeSplitter {
  config: BeamSplitterConfig;
  pos: Vec2XZ;
  angleDeg: number;
  n: Vec2XZ;
  a: Vec2XZ;
  b: Vec2XZ;
  splitRatio: number;
}

interface RuntimeTank {
  config: RefractTankConfig;
  filled: boolean;
  n: number;
  verts: Vec2XZ[];
}

interface RuntimeQuartz {
  config: QuartzGuideConfig;
  verts: Vec2XZ[];
  criticalAngleDeg: number;
}

interface RuntimeFilter {
  config: ColorFilterGateConfig;
  mode: FilterBandMode;
  n: Vec2XZ;
  a: Vec2XZ;
  b: Vec2XZ;
}

interface MirrorReflectionRecord {
  mirrorId: string;
  point: Vec2XZ;
  normal: Vec2XZ;
  inDir: Vec2XZ;
  outDir: Vec2XZ;
  angleI: number;
  wavelength: WavelengthKey;
}

interface TankRefractionRecord {
  tankId: string;
  point: Vec2XZ;
  normal: Vec2XZ;
  inDir: Vec2XZ;
  outDir: Vec2XZ;
  angleI: number;
  angleT: number;
  n: number;
}

interface RayBranchTask {
  origin: Vec2XZ;
  dir: Vec2XZ;
  energy: number;
  depth: number;
  insideMedium:
    | { kind: 'air' }
    | { kind: 'prism' }
    | { kind: 'tank'; tank: RuntimeTank }
    | { kind: 'quartz'; quartz: RuntimeQuartz };
  prismBounces: number;
  quartzBounces: number;
  enteredPrism: boolean;
  passedPrism: boolean;
  filteredBand: Exclude<WavelengthKey, 'W'> | null;
}

interface SingleRayTrace {
  wl: WavelengthSpec;
  segments: Array<{
    from: Vec2XZ;
    to: Vec2XZ;
    dirDeg: number;
    energy: number;
    insidePrism: boolean;
    hitType: OpticalRaySegment['hitType'];
    dispersed: boolean;
  }>;
  impacts: Array<{
    pos: Vec2XZ;
    normal: Vec2XZ;
    kind: OpticalImpactPoint['kind'];
    deviceId?: string;
    activated?: boolean;
    dispersed: boolean;
  }>;
  reflections: MirrorReflectionRecord[];
  tankRefractions: TankRefractionRecord[];
  hitMirrors: Set<string>;
  hitSplitters: Set<string>;
  hitTanks: Set<string>;
  hitQuartz: Set<string>;
  hitFilters: Set<string>;
  filterBlockedIds: Set<string>;
  quartzStatus: Record<string, QuartzGuideRuntimeStatus>;
  enteredPrism: boolean;
  passedPrism: boolean;
  hitOverloads: Set<string>;
  branchCount: number;
  receiverHits: Array<{
    receiver: ReceiverConfig;
    wlMatch: boolean;
    aligned: boolean;
    filterMatched: boolean;
    distToCenter: number;
  }>;
}

type ClosestHit =
  | { t: number; type: 'none' }
  | { t: number; type: 'wall'; id: string; point: Vec2XZ; a: Vec2XZ; b: Vec2XZ }
  | { t: number; type: 'mirror'; mirror: RuntimeMirror; point: Vec2XZ }
  | { t: number; type: 'splitter'; splitter: RuntimeSplitter; point: Vec2XZ }
  | { t: number; type: 'prism_enter'; point: Vec2XZ; normalOut: Vec2XZ }
  | { t: number; type: 'prism_exit'; point: Vec2XZ; normalOut: Vec2XZ }
  | { t: number; type: 'tank_enter'; tank: RuntimeTank; point: Vec2XZ; normalOut: Vec2XZ }
  | { t: number; type: 'tank_exit'; tank: RuntimeTank; point: Vec2XZ; normalOut: Vec2XZ }
  | { t: number; type: 'quartz_enter'; quartz: RuntimeQuartz; point: Vec2XZ; normalOut: Vec2XZ; faceIndex: number }
  | { t: number; type: 'quartz_exit'; quartz: RuntimeQuartz; point: Vec2XZ; normalOut: Vec2XZ; faceIndex: number }
  | { t: number; type: 'filter'; filter: RuntimeFilter; point: Vec2XZ }
  | { t: number; type: 'overload'; overload: OverloadZoneConfig; point: Vec2XZ }
  | { t: number; type: 'receiver'; receiver: ReceiverConfig; point: Vec2XZ };

const FILTER_MODE_BY_DETENT: readonly FilterBandMode[] = ['ALL', 'R', 'G', 'B'];

function filterModeToDetent(mode: FilterBandMode): number {
  const idx = FILTER_MODE_BY_DETENT.indexOf(mode);
  return idx >= 0 ? idx : 0;
}

function traceSingleWavelength(
  config: OpticsChamberConfig,
  wl: WavelengthSpec,
  mirrors: RuntimeMirror[],
  splitters: RuntimeSplitter[],
  prismVerts: Vec2XZ[] | null,
  tanks: RuntimeTank[],
  quartzGuides: RuntimeQuartz[],
  filters: RuntimeFilter[],
): SingleRayTrace {
  const segments: SingleRayTrace['segments'] = [];
  const impacts: SingleRayTrace['impacts'] = [];
  const reflections: MirrorReflectionRecord[] = [];
  const tankRefractions: TankRefractionRecord[] = [];
  const hitMirrors = new Set<string>();
  const hitSplitters = new Set<string>();
  const hitTanks = new Set<string>();
  const hitQuartz = new Set<string>();
  const hitFilters = new Set<string>();
  const filterBlockedIds = new Set<string>();
  const hitOverloads = new Set<string>();
  const receiverHits: SingleRayTrace['receiverHits'] = [];

  const quartzStatus: Record<string, QuartzGuideRuntimeStatus> = {};
  for (const q of quartzGuides) {
    quartzStatus[q.config.id] = {
      entered: false,
      tirCount: 0,
      leaked: false,
      internalAngleDeg: null,
      criticalAngleDeg: q.criticalAngleDeg,
    };
  }

  let enteredPrismAny = false;
  let passedPrismAny = false;
  let branchCount = 1;

  const queue: RayBranchTask[] = [
    {
      origin: { x: config.emitter.pos.x, z: config.emitter.pos.z },
      dir: dirFromDeg(config.emitter.dirDeg),
      energy: 1.0,
      depth: 0,
      insideMedium: { kind: 'air' },
      prismBounces: 0,
      quartzBounces: 0,
      enteredPrism: false,
      passedPrism: false,
      filteredBand: null,
    },
  ];

  while (queue.length > 0 && segments.length < MAX_TOTAL_SEGMENTS_PER_WL) {
    const task = queue.shift()!;
    let origin = task.origin;
    let dir = task.dir;
    let energy = task.energy;
    let insideMedium = task.insideMedium;
    let prismBounces = task.prismBounces;
    let quartzBounces = task.quartzBounces;
    let enteredPrism = task.enteredPrism;
    let filteredBand = task.filteredBand;
    const depth = task.depth;

    for (let step = 0; step < MAX_TRACE_STEPS && segments.length < MAX_TOTAL_SEGMENTS_PER_WL; step++) {
      let closest: ClosestHit = { t: Infinity, type: 'none' };

      if (insideMedium.kind === 'prism' && prismVerts) {
        const pHit = rayPolygonFaces(origin, dir, prismVerts);
        if (pHit && pHit.t < closest.t) {
          closest = { t: pHit.t, type: 'prism_exit', point: pHit.point, normalOut: pHit.normalOut };
        }
      } else if (insideMedium.kind === 'tank') {
        const tHit = rayPolygonFaces(origin, dir, insideMedium.tank.verts);
        if (tHit && tHit.t < closest.t) {
          closest = {
            t: tHit.t,
            type: 'tank_exit',
            tank: insideMedium.tank,
            point: tHit.point,
            normalOut: tHit.normalOut,
          };
        }
      } else if (insideMedium.kind === 'quartz') {
        const qHit = rayPolygonFaces(origin, dir, insideMedium.quartz.verts);
        if (qHit && qHit.t < closest.t) {
          closest = {
            t: qHit.t,
            type: 'quartz_exit',
            quartz: insideMedium.quartz,
            point: qHit.point,
            normalOut: qHit.normalOut,
            faceIndex: qHit.faceIndex,
          };
        }
      } else {
        // 1. 墙壁与隔断
        for (const w of config.walls) {
          const h = raySegmentIntersect(origin, dir, w.a, w.b);
          if (h && h.t < closest.t) {
            closest = { t: h.t, type: 'wall', id: w.id, point: h.point, a: w.a, b: w.b };
          }
        }
        // 2. 平面镜
        for (const m of mirrors) {
          const h = raySegmentIntersect(origin, dir, m.a, m.b);
          if (h && h.t < closest.t) {
            closest = { t: h.t, type: 'mirror', mirror: m, point: h.point };
          }
        }
        // 3. 50/50 分束器
        for (const sp of splitters) {
          const h = raySegmentIntersect(origin, dir, sp.a, sp.b);
          if (h && h.t < closest.t) {
            closest = { t: h.t, type: 'splitter', splitter: sp, point: h.point };
          }
        }
        // 4. 三棱镜入射面
        if (prismVerts) {
          const pHit = rayPolygonFaces(origin, dir, prismVerts);
          if (pHit && pHit.t < closest.t) {
            closest = { t: pHit.t, type: 'prism_enter', point: pHit.point, normalOut: pHit.normalOut };
          }
        }
        // 5. 高折射率屏蔽液槽
        for (const tank of tanks) {
          const tHit = rayPolygonFaces(origin, dir, tank.verts);
          if (tHit && tHit.t < closest.t) {
            closest = { t: tHit.t, type: 'tank_enter', tank, point: tHit.point, normalOut: tHit.normalOut };
          }
        }
        // 6. 石英导光柱
        for (const q of quartzGuides) {
          const qHit = rayPolygonFaces(origin, dir, q.verts);
          if (qHit && qHit.t < closest.t) {
            closest = {
              t: qHit.t,
              type: 'quartz_enter',
              quartz: q,
              point: qHit.point,
              normalOut: qHit.normalOut,
              faceIndex: qHit.faceIndex,
            };
          }
        }
        // 7. RGB 窄带滤色闸门
        for (const flt of filters) {
          const fHit = raySegmentIntersect(origin, dir, flt.a, flt.b);
          if (fHit && fHit.t < closest.t) {
            closest = { t: fHit.t, type: 'filter', filter: flt, point: fHit.point };
          }
        }
        // 8. 过载禁区
        for (const ovl of config.overloads) {
          const oHit = rayCircleIntersect(origin, dir, ovl.center, ovl.radius);
          if (oHit && oHit.t < closest.t) {
            closest = { t: oHit.t, type: 'overload', overload: ovl, point: oHit.point };
          }
        }
        // 9. 光电接收腔
        for (const rec of config.receivers) {
          const rHit = rayCircleIntersect(origin, dir, rec.pos, rec.radius);
          if (rHit && rHit.t < closest.t) {
            closest = { t: rHit.t, type: 'receiver', receiver: rec, point: rHit.point };
          }
        }
      }

      if (closest.type === 'none') break;

      const dispersed = enteredPrism || filteredBand !== null;
      let hitTypeForSegment: OpticalRaySegment['hitType'] = 'none';
      if (closest.type === 'wall') hitTypeForSegment = 'wall';
      else if (closest.type === 'mirror') {
        hitTypeForSegment = vDot(dir, closest.mirror.n) >= -EPS ? 'mirror_back' : 'mirror';
      } else if (closest.type === 'splitter') hitTypeForSegment = 'splitter';
      else if (closest.type === 'prism_enter') hitTypeForSegment = 'prism_enter';
      else if (closest.type === 'prism_exit') hitTypeForSegment = 'prism_exit';
      else if (closest.type === 'tank_enter') hitTypeForSegment = 'tank_enter';
      else if (closest.type === 'tank_exit') hitTypeForSegment = 'tank_exit';
      else if (closest.type === 'quartz_enter') hitTypeForSegment = 'quartz_enter';
      else if (closest.type === 'quartz_exit') hitTypeForSegment = 'quartz_exit';
      else if (closest.type === 'filter') {
        const blocked = closest.filter.mode !== 'ALL' && closest.filter.mode !== wl.key;
        hitTypeForSegment = blocked ? 'filter_blocked' : 'filter_pass';
      } else if (closest.type === 'overload') hitTypeForSegment = 'overload';
      else if (closest.type === 'receiver') hitTypeForSegment = 'receiver';

      segments.push({
        from: origin,
        to: closest.point,
        dirDeg: degFromDir(dir),
        energy,
        insidePrism: insideMedium.kind === 'prism',
        hitType: hitTypeForSegment,
        dispersed,
      });

      if (closest.type === 'wall') {
        const edge = vSub(closest.b, closest.a);
        let wn = vNorm({ x: -edge.z, z: edge.x });
        if (vDot(wn, dir) > 0) wn = vScale(wn, -1);
        impacts.push({
          pos: closest.point,
          normal: wn,
          kind: 'wall',
          deviceId: closest.id,
          dispersed,
        });
        break;
      }

      if (closest.type === 'overload') {
        hitOverloads.add(closest.overload.id);
        const ovlNormal = vNorm(vSub(closest.point, closest.overload.center));
        impacts.push({
          pos: closest.point,
          normal: ovlNormal,
          kind: 'overload',
          deviceId: closest.overload.id,
          activated: true,
          dispersed,
        });
        break;
      }

      if (closest.type === 'receiver') {
        const rec = closest.receiver;
        const recNormal = dirFromDeg(rec.normalDeg);
        const alignCos = -vDot(dir, recNormal);
        const wlMatch = rec.acceptWavelength === 'W' || rec.acceptWavelength === wl.key;
        const aligned = alignCos >= Math.cos(rec.maxAngleToleranceDeg * DEG);
        const filterMatched = rec.requireFilterBand ? filteredBand === rec.requireFilterBand : true;
        const distToCenter = Math.abs(vCross(vSub(rec.pos, origin), dir));
        const activated = wlMatch && aligned && filterMatched;
        receiverHits.push({ receiver: rec, wlMatch, aligned, filterMatched, distToCenter });
        impacts.push({
          pos: closest.point,
          normal: recNormal,
          kind: 'receiver',
          deviceId: rec.id,
          activated,
          dispersed,
        });
        break;
      }

      if (closest.type === 'mirror') {
        const m = closest.mirror;
        const dot = vDot(dir, m.n);
        if (dot >= -EPS) {
          impacts.push({
            pos: closest.point,
            normal: vScale(m.n, -1),
            kind: 'wall',
            deviceId: m.config.id,
            activated: false,
            dispersed,
          });
          break;
        }
        hitMirrors.add(m.config.id);
        const newDir = vNorm(reflect(dir, m.n));
        const angleI = Math.acos(Math.min(1, -dot)) * RAD;
        reflections.push({
          mirrorId: m.config.id,
          point: closest.point,
          normal: m.n,
          inDir: dir,
          outDir: newDir,
          angleI,
          wavelength: dispersed ? wl.key : 'W',
        });
        impacts.push({
          pos: closest.point,
          normal: m.n,
          kind: 'mirror',
          deviceId: m.config.id,
          activated: true,
          dispersed,
        });
        origin = vAdd(closest.point, vScale(newDir, 1e-4));
        dir = newDir;
        continue;
      }

      if (closest.type === 'splitter') {
        const sp = closest.splitter;
        hitSplitters.add(sp.config.id);
        const facingN = vDot(dir, sp.n) < 0 ? sp.n : vScale(sp.n, -1);
        const dot = vDot(dir, facingN);
        const reflDir = vNorm(reflect(dir, facingN));
        const angleI = Math.acos(Math.min(1, Math.max(0, -dot))) * RAD;
        reflections.push({
          mirrorId: sp.config.id,
          point: closest.point,
          normal: facingN,
          inDir: dir,
          outDir: reflDir,
          angleI,
          wavelength: dispersed ? wl.key : 'W',
        });
        impacts.push({
          pos: closest.point,
          normal: facingN,
          kind: 'splitter',
          deviceId: sp.config.id,
          activated: true,
          dispersed,
        });

        const ratio = sp.splitRatio;
        const nextEnergy = energy * ratio;

        // 反射支路入队（受最大分支深度与能量下限保护，防死循环）
        if (depth + 1 < MAX_BRANCH_DEPTH && nextEnergy >= 0.05 && Math.abs(dot) > 1e-3) {
          branchCount += 1;
          queue.push({
            origin: vAdd(closest.point, vScale(reflDir, 1e-4)),
            dir: reflDir,
            energy: nextEnergy,
            depth: depth + 1,
            insideMedium: { kind: 'air' },
            prismBounces,
            quartzBounces,
            enteredPrism,
            passedPrism: passedPrismAny,
            filteredBand,
          });
        }

        // 透射支路沿当前任务继续直线传播
        if (depth + 1 >= MAX_BRANCH_DEPTH || nextEnergy < 0.05) {
          break;
        }
        energy = energy * (1 - ratio);
        origin = vAdd(closest.point, vScale(dir, 1e-4));
        continue;
      }

      if (closest.type === 'filter') {
        const flt = closest.filter;
        hitFilters.add(flt.config.id);
        const mode = flt.mode;
        const passes = mode === 'ALL' || mode === wl.key;
        const facingN = vDot(dir, flt.n) < 0 ? flt.n : vScale(flt.n, -1);
        impacts.push({
          pos: closest.point,
          normal: facingN,
          kind: 'filter',
          deviceId: flt.config.id,
          activated: passes,
          dispersed,
        });
        if (!passes) {
          filterBlockedIds.add(flt.config.id);
          break;
        }
        if (mode !== 'ALL') {
          filteredBand = mode;
        }
        origin = vAdd(closest.point, vScale(dir, 1e-4));
        continue;
      }

      if (closest.type === 'prism_enter' && config.prism) {
        const res = refractSnell(dir, closest.normalOut, 1.0, wl.nPrism);
        impacts.push({
          pos: closest.point,
          normal: closest.normalOut,
          kind: 'prism',
          deviceId: config.prism.id,
          activated: true,
          dispersed: false,
        });
        enteredPrism = true;
        enteredPrismAny = true;
        origin = vAdd(closest.point, vScale(res.dir, 1e-4));
        dir = res.dir;
        insideMedium = { kind: 'prism' };
        continue;
      }

      if (closest.type === 'prism_exit' && config.prism) {
        const res = refractSnell(dir, closest.normalOut, wl.nPrism, 1.0);
        if (res.tir) {
          prismBounces++;
          if (prismBounces > MAX_PRISM_TIR_BOUNCES) break;
          origin = vAdd(closest.point, vScale(res.dir, 1e-4));
          dir = res.dir;
          continue;
        }
        passedPrismAny = true;
        impacts.push({
          pos: closest.point,
          normal: closest.normalOut,
          kind: 'prism',
          deviceId: config.prism.id,
          activated: true,
          dispersed: true,
        });
        origin = vAdd(closest.point, vScale(res.dir, 1e-4));
        dir = res.dir;
        insideMedium = { kind: 'air' };
        continue;
      }

      if (closest.type === 'tank_enter') {
        const tank = closest.tank;
        hitTanks.add(tank.config.id);
        const res = refractSnell(dir, closest.normalOut, 1.0, tank.n);
        tankRefractions.push({
          tankId: tank.config.id,
          point: closest.point,
          normal: closest.normalOut,
          inDir: dir,
          outDir: res.dir,
          angleI: res.angleI,
          angleT: res.angleT ?? res.angleI,
          n: tank.n,
        });
        impacts.push({
          pos: closest.point,
          normal: closest.normalOut,
          kind: 'tank',
          deviceId: tank.config.id,
          activated: tank.filled,
          dispersed,
        });
        origin = vAdd(closest.point, vScale(res.dir, 1e-4));
        dir = res.dir;
        insideMedium = { kind: 'tank', tank };
        continue;
      }

      if (closest.type === 'tank_exit') {
        const tank = closest.tank;
        const res = refractSnell(dir, closest.normalOut, tank.n, 1.0);
        if (res.tir) {
          origin = vAdd(closest.point, vScale(res.dir, 1e-4));
          dir = res.dir;
          continue;
        }
        impacts.push({
          pos: closest.point,
          normal: closest.normalOut,
          kind: 'tank',
          deviceId: tank.config.id,
          activated: tank.filled,
          dispersed,
        });
        origin = vAdd(closest.point, vScale(res.dir, 1e-4));
        dir = res.dir;
        insideMedium = { kind: 'air' };
        continue;
      }

      if (closest.type === 'quartz_enter') {
        const q = closest.quartz;
        hitQuartz.add(q.config.id);
        quartzStatus[q.config.id].entered = true;
        const res = refractSnell(dir, closest.normalOut, 1.0, q.config.nQuartz);
        impacts.push({
          pos: closest.point,
          normal: closest.normalOut,
          kind: 'quartz',
          deviceId: q.config.id,
          activated: true,
          dispersed,
        });
        origin = vAdd(closest.point, vScale(res.dir, 1e-4));
        dir = res.dir;
        insideMedium = { kind: 'quartz', quartz: q };
        continue;
      }

      if (closest.type === 'quartz_exit') {
        const q = closest.quartz;
        const st = quartzStatus[q.config.id];
        const res = refractSnell(dir, closest.normalOut, q.config.nQuartz, 1.0);
        const isTirFace = closest.faceIndex === q.config.tirFaceIndex;
        if (isTirFace && st.internalAngleDeg === null) {
          st.internalAngleDeg = res.angleI;
        }

        if (res.tir) {
          quartzBounces++;
          st.tirCount += 1;
          segments[segments.length - 1].hitType = 'quartz_tir';
          impacts.push({
            pos: closest.point,
            normal: vScale(closest.normalOut, -1),
            kind: 'quartz',
            deviceId: q.config.id,
            activated: true,
            dispersed,
          });
          if (quartzBounces > MAX_PRISM_TIR_BOUNCES) break;
          origin = vAdd(closest.point, vScale(res.dir, 1e-4));
          dir = res.dir;
          continue;
        }

        if (isTirFace) {
          // 关键导光斜面入射角 < 临界角 -> 折射漏光！
          st.leaked = true;
          segments[segments.length - 1].hitType = 'quartz_leak';
        }
        impacts.push({
          pos: closest.point,
          normal: closest.normalOut,
          kind: 'quartz',
          deviceId: q.config.id,
          activated: !isTirFace,
          dispersed,
        });
        origin = vAdd(closest.point, vScale(res.dir, 1e-4));
        dir = res.dir;
        insideMedium = { kind: 'air' };
        continue;
      }
    }
  }

  return {
    wl,
    segments,
    impacts,
    reflections,
    tankRefractions,
    hitMirrors,
    hitSplitters,
    hitTanks,
    hitQuartz,
    hitFilters,
    filterBlockedIds,
    quartzStatus,
    enteredPrism: enteredPrismAny,
    passedPrism: passedPrismAny,
    hitOverloads,
    branchCount,
    receiverHits,
  };
}

function harmonicStepForDevice(deviceId: string, fallbackIndex: number): number {
  if (deviceId === 'MIR-01') return 1;
  if (deviceId === 'MIR-02') return 2;
  if (deviceId === 'PRISM-01') return 3;
  if (deviceId === 'MIR-03') return 4;
  return fallbackIndex + 1;
}

function receiverColorHex(wl: WavelengthKey): number {
  if (wl === 'R') return 0xff3b30;
  if (wl === 'B') return 0x3b82f6;
  if (wl === 'G') return 0x22c55e;
  return 0xf8fafc;
}

function receiverColorName(wl: WavelengthKey): string {
  if (wl === 'R') return 'RED';
  if (wl === 'B') return 'BLUE';
  if (wl === 'G') return 'GREEN';
  return 'WHITE';
}

export class OpticsSolver implements IPhysicsSolver<OpticsChamberConfig, OpticsFieldPayload> {
  readonly discipline = 'optics' as const;

  solve(
    config: OpticsChamberConfig,
    input: ChamberInputSnapshot,
  ): PhysicsSolveResult<OpticsFieldPayload> {
    // 分派至成像与透镜求解族（OPT-02 / OPT-04 / OPT-08）
    if (
      config.solverMode === 'imaging' ||
      config.pinholeRig ||
      config.mirrorWallSymmetry ||
      config.lensRail
    ) {
      return solveImagingOptics(config, input);
    }

    const y = config.opticPlaneY;
    const socketMap = new Map((config.sockets ?? []).map((s) => [s.id, s.pos]));
    const occupiedSockets = new Set<string>();
    let mountedDeviceCount = 0;

    // 1. 解析平面镜（含 Q6B 自由卡口布设）
    const mirrors: RuntimeMirror[] = [];
    for (const m of config.mirrors) {
      const ctrl = input.controls[m.id];
      let pos = m.pos;
      if (m.mountable) {
        const sockId = ctrl && ctrl.mountedSocketId !== undefined ? ctrl.mountedSocketId : m.initSocketId ?? null;
        if (!sockId) continue;
        const sockPos = socketMap.get(sockId);
        if (!sockPos || occupiedSockets.has(sockId)) continue;
        occupiedSockets.add(sockId);
        mountedDeviceCount += 1;
        pos = sockPos;
      }
      const rawDeg = ctrl ? ctrl.detentIndex * m.stepDeg : m.initAngleDeg;
      const angleDeg = ((rawDeg % 360) + 360) % 360;
      const n = dirFromDeg(angleDeg);
      const tVec: Vec2XZ = { x: -n.z, z: n.x };
      mirrors.push({
        config: m,
        pos,
        angleDeg,
        n,
        a: vSub(pos, vScale(tVec, m.halfWidth)),
        b: vAdd(pos, vScale(tVec, m.halfWidth)),
      });
    }

    // 2. 解析 50/50 分束器（含 Q6B 自由卡口布设）
    const splitters: RuntimeSplitter[] = [];
    for (const sp of config.beamSplitters ?? []) {
      const ctrl = input.controls[sp.id];
      let pos = sp.pos;
      if (sp.mountable) {
        const sockId = ctrl && ctrl.mountedSocketId !== undefined ? ctrl.mountedSocketId : sp.initSocketId ?? null;
        if (!sockId) continue;
        const sockPos = socketMap.get(sockId);
        if (!sockPos || occupiedSockets.has(sockId)) continue;
        occupiedSockets.add(sockId);
        mountedDeviceCount += 1;
        pos = sockPos;
      }
      const wrap = sp.detentWrapDeg ?? 180;
      const rawDeg = ctrl ? ctrl.detentIndex * sp.stepDeg : sp.initAngleDeg;
      const angleDeg = ((rawDeg % wrap) + wrap) % wrap;
      const n = dirFromDeg(angleDeg);
      const tVec: Vec2XZ = { x: -n.z, z: n.x };
      splitters.push({
        config: sp,
        pos,
        angleDeg,
        n,
        a: vSub(pos, vScale(tVec, sp.halfWidth)),
        b: vAdd(pos, vScale(tVec, sp.halfWidth)),
        splitRatio: sp.splitRatio ?? 0.5,
      });
    }

    // 3. 解析三棱镜（支持固定与可旋模式）
    let prismVerts: Vec2XZ[] | null = null;
    if (config.prism) {
      let prismRotDeg = config.prism.rotDeg;
      if (!config.prism.fixed) {
        const ctrl = input.controls[config.prism.id];
        const stepDeg = config.prism.stepDeg ?? 5;
        const wrapDeg = config.prism.detentWrapDeg ?? 120;
        const raw = ctrl ? ctrl.detentIndex * stepDeg : (config.prism.initAngleDeg ?? config.prism.rotDeg);
        prismRotDeg = ((raw % wrapDeg) + wrapDeg) % wrapDeg;
      }
      prismVerts = buildPrismVerts(config.prism.center, config.prism.sideLen, prismRotDeg);
    }

    // 4. 解析高折射率屏蔽液槽（注液/排液切换）
    const tankFilled: Record<string, boolean> = {};
    const tanks: RuntimeTank[] = (config.refractTanks ?? []).map((tank) => {
      const ctrl = input.controls[tank.id];
      const filled = ctrl !== undefined ? ctrl.detentIndex > 0 : tank.initFilled;
      tankFilled[tank.id] = filled;
      return {
        config: tank,
        filled,
        n: filled ? tank.nFilled : (tank.nDrained ?? 1.0),
        verts: buildTankVerts(tank),
      };
    });

    // 5. 解析弯曲石英导光晶柱
    const quartzGuides: RuntimeQuartz[] = (config.quartzGuides ?? []).map((q) => ({
      config: q,
      verts: q.vertices,
      criticalAngleDeg: Math.asin(1 / q.nQuartz) * RAD,
    }));

    // 6. 解析 RGB 窄带滤色闸门
    const filters: RuntimeFilter[] = (config.colorFilters ?? []).map((flt) => {
      const ctrl = input.controls[flt.id];
      const detent = ctrl !== undefined ? ((ctrl.detentIndex % 4) + 4) % 4 : filterModeToDetent(flt.initMode);
      const mode = FILTER_MODE_BY_DETENT[detent];
      const n = dirFromDeg(flt.normalDeg);
      const tVec: Vec2XZ = { x: -n.z, z: n.x };
      return {
        config: flt,
        mode,
        n,
        a: vSub(flt.pos, vScale(tVec, flt.halfWidth)),
        b: vAdd(flt.pos, vScale(tVec, flt.halfWidth)),
      };
    });

    // 7. 逐波段精确追迹
    const traces = config.emitter.wavelengths.map((wl) =>
      traceSingleWavelength(config, wl, mirrors, splitters, prismVerts, tanks, quartzGuides, filters),
    );

    // 合并色散/滤色前的重叠白光光段为单条 'W' 光束；色散或滤色后分别输出 R/G/B 单色光束
    const segments: OpticalRaySegment[] = [];
    const impacts: OpticalImpactPoint[] = [];

    const primaryTrace = traces[0];
    if (primaryTrace) {
      for (const seg of primaryTrace.segments) {
        if (!seg.dispersed) {
          segments.push({
            from: [seg.from.x, y, seg.from.z],
            to: [seg.to.x, y, seg.to.z],
            dirDeg: seg.dirDeg,
            wavelength: 'W',
            nm: 550,
            energy: seg.energy,
            insidePrism: seg.insidePrism,
            hitType: seg.hitType,
          });
        }
      }
      for (const imp of primaryTrace.impacts) {
        if (!imp.dispersed) {
          impacts.push({
            pos: [imp.pos.x, y, imp.pos.z],
            normal: [imp.normal.x, 0, imp.normal.z],
            kind: imp.kind,
            wavelength: 'W',
            deviceId: imp.deviceId,
            activated: imp.activated,
          });
        }
      }
    }

    for (const tr of traces) {
      for (const seg of tr.segments) {
        if (seg.dispersed) {
          segments.push({
            from: [seg.from.x, y, seg.from.z],
            to: [seg.to.x, y, seg.to.z],
            dirDeg: seg.dirDeg,
            wavelength: tr.wl.key,
            nm: tr.wl.nm,
            energy: seg.energy * 0.85,
            insidePrism: seg.insidePrism,
            hitType: seg.hitType,
          });
        }
      }
      for (const imp of tr.impacts) {
        if (imp.dispersed) {
          impacts.push({
            pos: [imp.pos.x, y, imp.pos.z],
            normal: [imp.normal.x, 0, imp.normal.z],
            kind: imp.kind,
            wavelength: tr.wl.key,
            deviceId: imp.deviceId,
            activated: imp.activated,
          });
        }
      }
    }

    // 8. 统计接收腔状态
    const receiverStatus: OpticsFieldPayload['receiverStatus'] = {};
    for (const rec of config.receivers) {
      receiverStatus[rec.id] = {
        hit: false,
        wlMatch: false,
        aligned: false,
        errorMm: Number.POSITIVE_INFINITY,
        filterMatched: rec.requireFilterBand ? false : undefined,
      };
    }

    for (const tr of traces) {
      for (const rh of tr.receiverHits) {
        const st = receiverStatus[rh.receiver.id];
        if (!st) continue;
        const errMm = rh.distToCenter * 1000;
        const prevActivated =
          st.hit && st.wlMatch && st.aligned && (st.filterMatched === undefined || st.filterMatched);
        const currActivated = rh.wlMatch && rh.aligned && rh.filterMatched;
        st.hit = true;
        if (currActivated) {
          st.wlMatch = true;
          st.aligned = true;
          if (rh.receiver.requireFilterBand) st.filterMatched = true;
          st.errorMm = prevActivated ? Math.min(st.errorMm, errMm) : errMm;
        } else if (!prevActivated) {
          st.wlMatch = st.wlMatch || rh.wlMatch;
          st.aligned = st.aligned || rh.aligned;
          if (rh.receiver.requireFilterBand) {
            st.filterMatched = Boolean(st.filterMatched) || rh.filterMatched;
          }
          st.errorMm = Math.min(st.errorMm, errMm);
        }
      }
    }

    // 9. 统计过载禁区与滤色错误阻断
    const overloadIdSet = new Set<string>();
    const filterBlockedSet = new Set<string>();
    let maxBranchCount = 1;
    for (const tr of traces) {
      for (const ovlId of tr.hitOverloads) overloadIdSet.add(ovlId);
      for (const fltId of tr.filterBlockedIds) filterBlockedSet.add(fltId);
      if (tr.branchCount > maxBranchCount) maxBranchCount = tr.branchCount;
    }
    const overloadIds = Array.from(overloadIdSet);
    const filterBlockedIds = Array.from(filterBlockedSet);
    const hazardsTriggered = overloadIds.map((hazardId) => {
      const cfg = config.overloads.find((o) => o.id === hazardId);
      return {
        hazardId,
        lockSeconds: cfg ? cfg.lockSeconds : 2.0,
      };
    });

    // 10. 统计通光充能装置与谐波阶梯
    const energizedMirrorSet = new Set<string>();
    const energizedSplitterSet = new Set<string>();
    const energizedTankSet = new Set<string>();
    const energizedQuartzSet = new Set<string>();
    let prismEnergized = false;
    for (const tr of traces) {
      for (const mid of tr.hitMirrors) energizedMirrorSet.add(mid);
      for (const sid of tr.hitSplitters) energizedSplitterSet.add(sid);
      for (const tid of tr.hitTanks) energizedTankSet.add(tid);
      for (const qid of tr.hitQuartz) energizedQuartzSet.add(qid);
      if (tr.enteredPrism || tr.passedPrism) prismEnergized = true;
    }

    const energizedDevices: PhysicsSolveResult<OpticsFieldPayload>['energizedDevices'] = [];
    for (let i = 0; i < config.mirrors.length; i++) {
      const m = config.mirrors[i];
      if (energizedMirrorSet.has(m.id)) {
        energizedDevices.push({
          deviceId: m.id,
          level: 1.0,
          harmonicStep: harmonicStepForDevice(m.id, i),
        });
      }
    }
    if (prismEnergized && config.prism) {
      energizedDevices.push({
        deviceId: config.prism.id,
        level: 1.0,
        harmonicStep: harmonicStepForDevice(config.prism.id, config.mirrors.length),
      });
    }
    let nextStep = Math.max(config.mirrors.length + (config.prism ? 1 : 0), 4);
    for (const sp of splitters) {
      if (energizedSplitterSet.has(sp.config.id)) {
        nextStep += 1;
        energizedDevices.push({ deviceId: sp.config.id, level: 1.0, harmonicStep: nextStep });
      }
    }
    for (const tank of tanks) {
      if (energizedTankSet.has(tank.config.id)) {
        nextStep += 1;
        energizedDevices.push({ deviceId: tank.config.id, level: tank.filled ? 1.0 : 0.4, harmonicStep: nextStep });
      }
    }
    for (const q of quartzGuides) {
      if (energizedQuartzSet.has(q.config.id)) {
        nextStep += 1;
        const st = primaryTrace?.quartzStatus[q.config.id];
        energizedDevices.push({
          deviceId: q.config.id,
          level: st && st.tirCount > 0 && !st.leaked ? 1.0 : 0.35,
          harmonicStep: nextStep,
        });
      }
    }
    energizedDevices.sort((a, b) => a.harmonicStep - b.harmonicStep);

    // 11. 汇总石英导光柱状态
    const quartzStatusOut: Record<string, QuartzGuideRuntimeStatus> | undefined =
      quartzGuides.length > 0 && primaryTrace ? primaryTrace.quartzStatus : undefined;

    // 12. 统计通关目标与隐藏黑匣子（支持多主靶同步点亮，如 OPT-05 双翼、OPT-07 RGB 三波段）
    const mainReceivers = config.receivers.filter((r) => r.isMain);
    let mainActivated = mainReceivers.length > 0;
    let mainErrorMm: number | undefined;
    const blackBoxIdsActivated: string[] = [];
    const subObjectives: Record<string, boolean> = {
      prismEnergized,
    };

    if (quartzStatusOut) {
      for (const [qid, st] of Object.entries(quartzStatusOut)) {
        subObjectives[`${qid}_TIR`] = st.tirCount > 0 && !st.leaked;
        subObjectives[`${qid}_LEAK`] = st.leaked;
      }
    }
    if (filterBlockedIds.length > 0) {
      subObjectives.filterBlocked = true;
    }

    let worstMainErr = 0;
    for (const rec of config.receivers) {
      const st = receiverStatus[rec.id];
      const active = Boolean(
        st &&
          st.hit &&
          st.wlMatch &&
          st.aligned &&
          (st.filterMatched === undefined || st.filterMatched),
      );
      subObjectives[rec.id] = active;
      if (rec.isMain) {
        if (!active) {
          mainActivated = false;
        } else if (st && Number.isFinite(st.errorMm)) {
          worstMainErr = Math.max(worstMainErr, st.errorMm);
        }
      } else if (active && rec.blackBoxId) {
        blackBoxIdsActivated.push(rec.blackBoxId);
      }
    }
    if (mainActivated && mainReceivers.length > 0) {
      mainErrorMm = worstMainErr;
    }

    // 13. 构建 AR 战术目镜遥测图元
    const arTelemetry: ARTelemetryPrimitive[] = [];

    const reflectionByMirror = new Map<string, MirrorReflectionRecord>();
    for (const tr of traces) {
      for (const ref of tr.reflections) {
        if (!reflectionByMirror.has(ref.mirrorId)) {
          reflectionByMirror.set(ref.mirrorId, ref);
        }
      }
    }

    for (const m of mirrors) {
      arTelemetry.push({
        kind: 'normal_axis',
        origin: [m.pos.x, y, m.pos.z],
        dir: [m.n.x, 0, m.n.z],
        label: `${m.config.id} N ${Math.round(m.angleDeg)}°`,
      });
      const ref = reflectionByMirror.get(m.config.id);
      if (ref) {
        const roundedDeg = Number(ref.angleI.toFixed(1));
        arTelemetry.push({
          kind: 'angle_arc',
          center: [ref.point.x, y, ref.point.z],
          normalDir: [ref.normal.x, 0, ref.normal.z],
          rayDir: [-ref.inDir.x, 0, -ref.inDir.z],
          deg: roundedDeg,
          tag: `i=${roundedDeg}°`,
        });
        arTelemetry.push({
          kind: 'angle_arc',
          center: [ref.point.x, y, ref.point.z],
          normalDir: [ref.normal.x, 0, ref.normal.z],
          rayDir: [ref.outDir.x, 0, ref.outDir.z],
          deg: roundedDeg,
          tag: `r=${roundedDeg}°`,
        });
      }
    }

    for (const sp of splitters) {
      arTelemetry.push({
        kind: 'normal_axis',
        origin: [sp.pos.x, y, sp.pos.z],
        dir: [sp.n.x, 0, sp.n.z],
        label: `${sp.config.id} 50/50 ${Math.round(sp.angleDeg)}°`,
      });
    }

    // 液槽斯涅尔折射读数
    if (primaryTrace) {
      for (const tref of primaryTrace.tankRefractions) {
        arTelemetry.push({
          kind: 'target_badge',
          pos: [tref.point.x, y, tref.point.z],
          label: `${tref.tankId} n=${tref.n.toFixed(2)} | θ1=${tref.angleI.toFixed(1)}° → θ2=${tref.angleT.toFixed(1)}°`,
          colorHex: tref.n > 1.05 ? 0x38bdf8 : 0xf59e0b,
        });
      }
    }

    // 石英柱临界角全反射读数
    if (quartzStatusOut) {
      for (const q of quartzGuides) {
        const st = quartzStatusOut[q.config.id];
        const vA = q.verts[q.config.tirFaceIndex];
        const vB = q.verts[(q.config.tirFaceIndex + 1) % q.verts.length];
        const mid = vScale(vAdd(vA, vB), 0.5);
        arTelemetry.push({
          kind: 'target_badge',
          pos: [mid.x, y, mid.z],
          label:
            st.internalAngleDeg !== null
              ? `${q.config.id} θi=${st.internalAngleDeg.toFixed(1)}° / θc=${st.criticalAngleDeg.toFixed(1)}° ${st.leaked ? 'LEAK' : 'TIR OK'}`
              : `${q.config.id} θc=${st.criticalAngleDeg.toFixed(1)}° (n=${q.config.nQuartz.toFixed(2)})`,
          colorHex: st.leaked ? 0xef4444 : st.tirCount > 0 ? 0x22c55e : 0x38bdf8,
        });
      }
    }

    // RGB 滤色门读数
    for (const flt of filters) {
      arTelemetry.push({
        kind: 'target_badge',
        pos: [flt.config.pos.x, y, flt.config.pos.z],
        label: `${flt.config.id} [${flt.mode}]`,
        colorHex: flt.mode === 'ALL' ? 0xe2e8f0 : receiverColorHex(flt.mode),
      });
    }

    // 过载禁区扇形标记
    for (const ovl of config.overloads) {
      arTelemetry.push({
        kind: 'hazard_sector',
        center: [ovl.center.x, y, ovl.center.z],
        radius: ovl.radius,
        label: `${ovl.id} OVERLOAD`,
      });
    }

    // 光电接收腔目标徽标
    for (const rec of config.receivers) {
      arTelemetry.push({
        kind: 'target_badge',
        pos: [rec.pos.x, y, rec.pos.z],
        label: `${rec.id} ${rec.acceptNm}nm ${receiverColorName(rec.acceptWavelength)}`,
        colorHex: receiverColorHex(rec.acceptWavelength),
      });
    }

    const fieldPayload: OpticsFieldPayload = {
      segments,
      impacts,
      prismEnergized,
      receiverStatus,
      overloadHit: overloadIds.length > 0,
      overloadIds,
    };

    if (splitters.length > 0) fieldPayload.branchCount = maxBranchCount;
    if (tanks.length > 0) fieldPayload.tankFilled = tankFilled;
    if (quartzStatusOut) fieldPayload.quartzStatus = quartzStatusOut;
    if (filters.length > 0) fieldPayload.filterBlockedIds = filterBlockedIds;
    if ((config.sockets?.length ?? 0) > 0) fieldPayload.mountedDeviceCount = mountedDeviceCount;

    return {
      discipline: 'optics',
      fieldPayload,
      arTelemetry,
      energizedDevices,
      hazardsTriggered,
      objectives: {
        mainActivated,
        mainErrorMm,
        subObjectives,
        blackBoxIdsActivated,
      },
    };
  }
}
