#!/usr/bin/env node
/**
 * 《星域解码》V2.0 M1 标杆关【OPT-03 折光中继廊（含三棱镜色散分支与隐藏黑匣子）】
 * 100% 真实几何光学与 5° 步进机械档位全量穷举验算脚本
 *
 * 坐标系：俯视 2D 光学平面 (x, z)，固定光轴高度 Y = 1.35 m
 * 角度定义：theta = 0° 指向 +X (东), 90° 指向 -Z (北/气闸门), 180° 指向 -X (西), 270° 指向 +Z (南/观景甲板)
 * 方向向量：d(theta) = (cos(theta), -sin(theta))
 */

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const EPS = 1e-7;

// ===== 向量基础 =====
const vAdd = (a, b) => ({ x: a.x + b.x, z: a.z + b.z });
const vSub = (a, b) => ({ x: a.x - b.x, z: a.z - b.z });
const vScale = (a, s) => ({ x: a.x * s, z: a.z * s });
const vDot = (a, b) => a.x * b.x + a.z * b.z;
const vCross = (a, b) => a.x * b.z - a.z * b.x;
const vLen = (a) => Math.hypot(a.x, a.z);
const vNorm = (a) => {
  const l = vLen(a);
  return l < EPS ? { x: 0, z: 0 } : { x: a.x / l, z: a.z / l };
};
const dirFromDeg = (deg) => ({
  x: Math.cos(deg * DEG),
  z: -Math.sin(deg * DEG),
});
const degFromDir = (d) => {
  let a = Math.atan2(-d.z, d.x) * RAD;
  if (a < 0) a += 360;
  return a;
};
const reflect = (d, n) => vSub(d, vScale(n, 2 * vDot(d, n)));

// ===== 射线与线段求交 =====
function raySegmentIntersect(o, d, a, b) {
  const r = d;
  const s = vSub(b, a);
  const denom = vCross(r, s);
  if (Math.abs(denom) < EPS) return null;
  const qp = vSub(a, o);
  const t = vCross(qp, s) / denom;
  const u = vCross(qp, r) / denom;
  if (t > 1e-5 && u >= -1e-6 && u <= 1 + 1e-6) {
    return { t, u, point: vAdd(o, vScale(d, t)) };
  }
  return null;
}

// ===== 射线与圆求交 =====
function rayCircleIntersect(o, d, center, radius) {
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

// ===== 射线与凸多边形（三棱镜）求交 =====
function rayPolygonFaces(o, d, verts) {
  // verts 顺时针或逆时针，自动计算外法线
  // 计算中心判断外法线朝向
  const cx = verts.reduce((s, v) => s + v.x, 0) / verts.length;
  const cz = verts.reduce((s, v) => s + v.z, 0) / verts.length;
  const center = { x: cx, z: cz };

  let best = null;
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

// ===== 斯涅尔折射（严格物理） =====
// d: 单位入射方向; nOut: 指向介质外部的单位法线; n1: 当前介质折射率; n2: 目标介质折射率
function refractSnell(d, normalAgainstRay, n1, n2) {
  // 确保 normalAgainstRay 与 d 反向（dot < 0）
  const n = vDot(d, normalAgainstRay) < 0 ? normalAgainstRay : vScale(normalAgainstRay, -1);
  const cosI = -vDot(d, n);
  const eta = n1 / n2;
  const sinT2 = eta * eta * Math.max(0, 1 - cosI * cosI);
  if (sinT2 >= 1 - EPS) {
    // 全反射
    return { tir: true, dir: vNorm(reflect(d, n)) };
  }
  const cosT = Math.sqrt(1 - sinT2);
  const dir = vNorm(vAdd(vScale(d, eta), vScale(n, eta * cosI - cosT)));
  return { tir: false, dir, angleI: Math.acos(Math.min(1, cosI)) * RAD, angleT: Math.acos(Math.min(1, cosT)) * RAD };
}

// ===== 构造三棱镜顶点 =====
function buildPrismVerts(center, sideLen, rotDeg) {
  // 基准等边三角形：顶角朝北 (-Z)，底边水平 (+Z)
  const R = sideLen / Math.sqrt(3);
  const baseAngles = [90, 210, 330]; // 90°=北, 210°=西南, 330°=东南
  return baseAngles.map((a) => {
    const rad = (a + rotDeg) * DEG;
    return {
      x: center.x + R * Math.cos(rad),
      z: center.z - R * Math.sin(rad),
    };
  });
}

// ===== 关卡几何定义 =====
const CHAMBER = { xMin: -6.0, xMax: 6.0, zMin: -4.5, zMax: 4.5 };

const EMITTER = {
  id: 'EMIT-01',
  pos: { x: -4.8, z: 2.5 },
  dirDeg: 0, // 正东 (+X)
  wavelengths: [
    { key: 'R', nm: 656, nPrism: 1.620 },
    { key: 'G', nm: 546, nPrism: 1.660 },
    { key: 'B', nm: 450, nPrism: 1.720 },
  ],
};

// 三台 5° 步进棘轮平面镜
const MIRRORS_BASE = [
  { id: 'MIR-01', pos: { x: -1.8, z: 2.5 }, halfWidth: 0.36, initAngle: 165 },
  { id: 'MIR-02', pos: { x: -1.8, z: -2.2 }, halfWidth: 0.36, initAngle: 295 },
  // MIR-03 放置在三棱镜东南下游，承接色散后的 R/G/B 三束光
  { id: 'MIR-03', pos: { x: 2.55, z: -0.20 }, halfWidth: 0.45, initAngle: 150 },
];

// 重火石玻璃等边三棱镜（固定精密基座，整体顺时针旋转 -25° 使 0° 水平入射角 i1 = 55°）
const PRISM = {
  id: 'PRISM-01',
  center: { x: 1.10, z: -2.20 },
  sideLen: 0.80,
  rotDeg: -25, // 左腰面原法线 150°，转 -25° 后变为 125°，与 180°(入射反向) 夹角 55°
  verts: null,
};
PRISM.verts = buildPrismVerts(PRISM.center, PRISM.sideLen, PRISM.rotDeg);

// 隔断墙与遮光柱（以线段集合表示）
const WALL_SEGMENTS = [
  // 舱室四壁
  { id: 'WALL-N', a: { x: -6.0, z: -4.5 }, b: { x: 6.0, z: -4.5 } },
  { id: 'WALL-S', a: { x: -6.0, z: 4.5 }, b: { x: 6.0, z: 4.5 } },
  { id: 'WALL-W', a: { x: -6.0, z: -4.5 }, b: { x: -6.0, z: 4.5 } },
  { id: 'WALL-E', a: { x: 6.0, z: -4.5 }, b: { x: 6.0, z: 4.5 } },
  // 中央吸光隔断墙 WALL-A（阻断 MIR-01 直接斜射东/东北侧的捷径）
  { id: 'WALL-A-N', a: { x: -0.60, z: 0.30 }, b: { x: 1.20, z: 0.30 } },
  { id: 'WALL-A-S', a: { x: -0.60, z: 0.70 }, b: { x: 1.20, z: 0.70 } },
  { id: 'WALL-A-W', a: { x: -0.60, z: 0.30 }, b: { x: -0.60, z: 0.70 } },
  { id: 'WALL-A-E', a: { x: 1.20, z: 0.30 }, b: { x: 1.20, z: 0.70 } },
  // 北侧遮光挡板 WALL-B（防止 MIR-02 绕过三棱镜直接将白光射向主接收腔）
  { id: 'WALL-B-W', a: { x: 2.30, z: -4.50 }, b: { x: 2.30, z: -2.40 } },
  { id: 'WALL-B-E', a: { x: 2.60, z: -4.50 }, b: { x: 2.60, z: -2.40 } },
  { id: 'WALL-B-S', a: { x: 2.30, z: -2.40 }, b: { x: 2.60, z: -2.40 } },
];

// 高敏过载传感器禁区 OVL-01（装在 WALL-A 西南角外沿）
// 当 MIR-01 误转至 120°（反射角 60°）时，光束沿 (0.5, -0.866) 从 (-1.8, 2.5) 出发，
// t = 2.0m 到达 (-0.80, 0.768)，精准触发 OVL-01！
const OVERLOAD_ZONE = {
  id: 'OVL-01',
  center: { x: -0.80, z: 0.77 },
  radius: 0.24,
};

// ===== 单条波长射线追踪 =====
function traceSingleRay(wl, mirrorAngles, receivers = []) {
  const mirrors = MIRRORS_BASE.map((m, idx) => {
    const phi = mirrorAngles[idx];
    const n = dirFromDeg(phi);
    const tVec = { x: -n.z, z: n.x }; // 切向单位向量
    return {
      ...m,
      angle: phi,
      n,
      a: vSub(m.pos, vScale(tVec, m.halfWidth)),
      b: vAdd(m.pos, vScale(tVec, m.halfWidth)),
    };
  });

  let origin = { ...EMITTER.pos };
  let dir = dirFromDeg(EMITTER.dirDeg);
  let insidePrism = false;
  let prismBounces = 0;

  const segments = [];
  const events = [];
  let hitOverload = false;
  let hitReceiver = null;
  const hitMirrors = [];
  let passedPrism = false;

  for (let step = 0; step < 16; step++) {
    let closest = { t: Infinity, type: 'none' };

    if (insidePrism) {
      // 在三棱镜内部，只与三棱镜出射面求交
      const pHit = rayPolygonFaces(origin, dir, PRISM.verts);
      if (pHit && pHit.t < closest.t) {
        closest = { ...pHit, type: 'prism_exit' };
      }
    } else {
      // 1. 墙壁与隔断
      for (const w of WALL_SEGMENTS) {
        const h = raySegmentIntersect(origin, dir, w.a, w.b);
        if (h && h.t < closest.t) closest = { ...h, type: 'wall', id: w.id };
      }
      // 2. 平面镜
      for (let i = 0; i < mirrors.length; i++) {
        const m = mirrors[i];
        const h = raySegmentIntersect(origin, dir, m.a, m.b);
        if (h && h.t < closest.t) closest = { ...h, type: 'mirror', mirror: m, mirrorIdx: i };
      }
      // 3. 三棱镜入射面
      const pHit = rayPolygonFaces(origin, dir, PRISM.verts);
      if (pHit && pHit.t < closest.t) {
        closest = { ...pHit, type: 'prism_enter' };
      }
      // 4. 过载禁区
      const oHit = rayCircleIntersect(origin, dir, OVERLOAD_ZONE.center, OVERLOAD_ZONE.radius);
      if (oHit && oHit.t < closest.t) {
        closest = { ...oHit, type: 'overload', id: OVERLOAD_ZONE.id };
      }
      // 5. 光电接收腔（圆孔 + 方向校验）
      for (const rec of receivers) {
        const rHit = rayCircleIntersect(origin, dir, rec.pos, rec.radius);
        if (rHit && rHit.t < closest.t) {
          closest = { ...rHit, type: 'receiver', receiver: rec };
        }
      }
    }

    if (closest.type === 'none') break;

    segments.push({
      from: origin,
      to: closest.point,
      dirDeg: degFromDir(dir),
      wl: wl.key,
      insidePrism,
      hitType: closest.type,
    });

    if (closest.type === 'wall') {
      events.push({ type: 'wall', id: closest.id, point: closest.point });
      break;
    }

    if (closest.type === 'overload') {
      hitOverload = true;
      events.push({ type: 'overload', id: closest.id, point: closest.point });
      break;
    }

    if (closest.type === 'receiver') {
      const rec = closest.receiver;
      // 严格波长滤波 + 准直入射角容差（≤ 15°）
      const recNormal = dirFromDeg(rec.normalDeg);
      const alignCos = -vDot(dir, recNormal);
      const wlMatch = rec.acceptWavelength === wl.key;
      const distToCenter = Math.abs(vCross(vSub(rec.pos, origin), dir));
      if (wlMatch && alignCos >= Math.cos(15 * DEG)) {
        hitReceiver = { id: rec.id, distToCenter, point: closest.point, dirDeg: degFromDir(dir) };
      }
      events.push({ type: 'receiver', id: rec.id, wlMatch, distToCenter, point: closest.point });
      break;
    }

    if (closest.type === 'mirror') {
      const m = closest.mirror;
      const dot = vDot(dir, m.n);
      if (dot >= -EPS) {
        // 击中吸光背板或掠射，光束终止
        events.push({ type: 'mirror_back', id: m.id, point: closest.point });
        break;
      }
      hitMirrors.push(m.id);
      const newDir = vNorm(reflect(dir, m.n));
      events.push({
        type: 'mirror_reflect',
        id: m.id,
        point: closest.point,
        inDeg: degFromDir(dir),
        outDeg: degFromDir(newDir),
        angleI: Math.acos(Math.min(1, -dot)) * RAD,
      });
      origin = vAdd(closest.point, vScale(newDir, 1e-4));
      dir = newDir;
      continue;
    }

    if (closest.type === 'prism_enter') {
      const res = refractSnell(dir, closest.normalOut, 1.0, wl.nPrism);
      events.push({
        type: 'prism_enter',
        point: closest.point,
        angleI: res.angleI,
        angleT: res.angleT,
      });
      origin = vAdd(closest.point, vScale(res.dir, 1e-4));
      dir = res.dir;
      insidePrism = true;
      continue;
    }

    if (closest.type === 'prism_exit') {
      const res = refractSnell(dir, closest.normalOut, wl.nPrism, 1.0);
      if (res.tir) {
        prismBounces++;
        if (prismBounces > 4) break;
        origin = vAdd(closest.point, vScale(res.dir, 1e-4));
        dir = res.dir;
        continue;
      }
      passedPrism = true;
      events.push({
        type: 'prism_exit',
        point: closest.point,
        angleI: res.angleI,
        angleT: res.angleT,
        outDeg: degFromDir(res.dir),
      });
      origin = vAdd(closest.point, vScale(res.dir, 1e-4));
      dir = res.dir;
      insidePrism = false;
      continue;
    }
  }

  return { segments, events, hitOverload, hitReceiver, hitMirrors, passedPrism };
}

// ===== 第一步：根据精确 5° 标定档位，反推主接收腔与隐藏黑匣子的 0.000m 精确安装坐标 =====
const DESIGN_MAIN_ANGLES = [135, 315, 100];   // MIR-01=135°, MIR-02=315°, MIR-03=100° -> 红光进主接收腔
const DESIGN_HIDDEN_ANGLES = [135, 315, 70];  // MIR-01=135°, MIR-02=315°, MIR-03=70°  -> 蓝光进隐藏黑匣子

const rMainPreview = traceSingleRay(EMITTER.wavelengths[0], DESIGN_MAIN_ANGLES, []);
const gMainPreview = traceSingleRay(EMITTER.wavelengths[1], DESIGN_MAIN_ANGLES, []);
const bMainPreview = traceSingleRay(EMITTER.wavelengths[2], DESIGN_MAIN_ANGLES, []);
const bHiddenPreview = traceSingleRay(EMITTER.wavelengths[2], DESIGN_HIDDEN_ANGLES, []);

const rMir3Event = rMainPreview.events.find((e) => e.type === 'mirror_reflect' && e.id === 'MIR-03');
const bMir3HiddenEvent = bHiddenPreview.events.find((e) => e.type === 'mirror_reflect' && e.id === 'MIR-03');

if (!rMir3Event || !bMir3HiddenEvent) {
  console.error('设计初值未命中 MIR-03，请调整 MIR-03 位置！', { rMainPreview: rMainPreview.events, bHiddenPreview: bHiddenPreview.events });
  process.exit(1);
}

// 沿 MIR-03 反射红光延伸 3.30m 安装主光电接收腔 REC-MAIN（北东气闸门侧）
const L_MAIN = 3.30;
const rOutDir = dirFromDeg(rMir3Event.outDeg);
const REC_MAIN = {
  id: 'REC-MAIN',
  acceptWavelength: 'R',
  pos: {
    x: Number((rMir3Event.point.x + rOutDir.x * L_MAIN).toFixed(4)),
    z: Number((rMir3Event.point.z + rOutDir.z * L_MAIN).toFixed(4)),
  },
  normalDeg: Number(((rMir3Event.outDeg + 180) % 360).toFixed(2)),
  radius: 0.14,
};

// 沿 MIR-03 反射蓝光延伸 2.80m 安装隐藏黑匣子光电锁 REC-BLACKBOX（东侧壁龛）
const L_BB = 2.80;
const bOutDir = dirFromDeg(bMir3HiddenEvent.outDeg);
const REC_BLACKBOX = {
  id: 'REC-BLACKBOX',
  acceptWavelength: 'B',
  pos: {
    x: Number((bMir3HiddenEvent.point.x + bOutDir.x * L_BB).toFixed(4)),
    z: Number((bMir3HiddenEvent.point.z + bOutDir.z * L_BB).toFixed(4)),
  },
  normalDeg: Number(((bMir3HiddenEvent.outDeg + 180) % 360).toFixed(2)),
  radius: 0.14,
};

const RECEIVERS = [REC_MAIN, REC_BLACKBOX];

console.log('=== 1. 标定几何坐标与光学路径明细 ===');
console.log('三棱镜顶点:', PRISM.verts.map((v) => `(${v.x.toFixed(4)}, ${v.z.toFixed(4)})`).join('  '));
console.log('主光电接收腔 REC-MAIN:', REC_MAIN);
console.log('隐藏黑匣子锁 REC-BLACKBOX:', REC_BLACKBOX);

// ===== 第二步：精确验证主解与隐藏解的命中误差 =====
function verifyCombo(label, angles) {
  console.log(`\n--- ${label}: MIR-01=${angles[0]}°, MIR-02=${angles[1]}°, MIR-03=${angles[2]}° ---`);
  for (const wl of EMITTER.wavelengths) {
    const res = traceSingleRay(wl, angles, RECEIVERS);
    const pExit = res.events.find((e) => e.type === 'prism_exit');
    const m3 = res.events.find((e) => e.type === 'mirror_reflect' && e.id === 'MIR-03');
    console.log(
      `  [${wl.key} ${wl.nm}nm n=${wl.nPrism}] ` +
      `mirrors=${res.hitMirrors.join('->')} | ` +
      `prismExit=${pExit ? pExit.outDeg.toFixed(2) + '°' : 'N/A'} | ` +
      `MIR03Hit=${m3 ? `(${m3.point.x.toFixed(3)},${m3.point.z.toFixed(3)})->${m3.outDeg.toFixed(2)}°` : 'MISS'} | ` +
      `overload=${res.hitOverload} | ` +
      `receiver=${res.hitReceiver ? `${res.hitReceiver.id} (err=${(res.hitReceiver.distToCenter * 1000).toFixed(3)} mm)` : 'NONE'}`
    );
  }
}

verifyCombo('主解（点亮主光电接收腔）', DESIGN_MAIN_ANGLES);
verifyCombo('隐藏解（激活蓝光黑匣子）', DESIGN_HIDDEN_ANGLES);
verifyCombo('初始待机状态', MIRRORS_BASE.map((m) => m.initAngle));

// 验证过载传感器禁区触发与安全路径
console.log('\n=== 2. 过载禁区 OVL-01 触发与安全路径验算 ===');
const overloadAngles = [];
for (let a1 = 0; a1 < 360; a1 += 5) {
  const res = traceSingleRay(EMITTER.wavelengths[0], [a1, 295, 150], RECEIVERS);
  if (res.hitOverload) overloadAngles.push(a1);
}
console.log('MIR-01 触发 OVL-01 的 5° 档位集合:', overloadAngles.map((a) => `${a}°`).join(', '));
const safePath = [165, 160, 155, 150, 145, 140, 135];
const safePathOverload = safePath.filter((a) => overloadAngles.includes(a));
console.log('MIR-01 正确短路径 (165° -> 135°) 误触过载档位:', safePathOverload.length === 0 ? '无（100%安全）' : safePathOverload);

// ===== 第三步：暴力全量穷举 72^3 = 373,248 种 5° 档位组合 =====
console.log('\n=== 3. 全量 5° 档位空间穷举验算 (72 × 72 × 72 = 373,248 组合) ===');
const t0 = Date.now();
const mainSolutions = [];
const hiddenSolutions = [];
const shortcuts = [];

for (let a1 = 0; a1 < 360; a1 += 5) {
  // 快速剪枝检查：若 a1 射向墙壁/过载且不命中任何其他光学元件或接收腔，仍需严格跑完，不能漏捷径
  for (let a2 = 0; a2 < 360; a2 += 5) {
    // 先跑 a1, a2 对红光和蓝光是否连 MIR-03 都没碰到
    const rProbe = traceSingleRay(EMITTER.wavelengths[0], [a1, a2, 0], RECEIVERS);
    const bProbe = traceSingleRay(EMITTER.wavelengths[2], [a1, a2, 0], RECEIVERS);
    const touchesM3 =
      rProbe.hitMirrors.includes('MIR-03') ||
      rProbe.events.some((e) => e.id === 'MIR-03') ||
      bProbe.hitMirrors.includes('MIR-03') ||
      bProbe.events.some((e) => e.id === 'MIR-03');

    if (!touchesM3) {
      // 检查是否绕过 MIR-03 直接命中接收腔
      if (rProbe.hitReceiver?.id === 'REC-MAIN') {
        shortcuts.push({ type: 'MAIN_BYPASS_M3', angles: [a1, a2, 0], mirrors: rProbe.hitMirrors, passedPrism: rProbe.passedPrism });
      }
      if (bProbe.hitReceiver?.id === 'REC-BLACKBOX') {
        shortcuts.push({ type: 'BB_BYPASS_M3', angles: [a1, a2, 0], mirrors: bProbe.hitMirrors, passedPrism: bProbe.passedPrism });
      }
      continue;
    }

    for (let a3 = 0; a3 < 360; a3 += 5) {
      const rRes = traceSingleRay(EMITTER.wavelengths[0], [a1, a2, a3], RECEIVERS);
      if (rRes.hitReceiver?.id === 'REC-MAIN') {
        mainSolutions.push({
          angles: [a1, a2, a3],
          errMm: rRes.hitReceiver.distToCenter * 1000,
          mirrors: rRes.hitMirrors,
          passedPrism: rRes.passedPrism,
        });
        if (!rRes.passedPrism || rRes.hitMirrors.length < 3) {
          shortcuts.push({ type: 'MAIN_SHORTCUT', angles: [a1, a2, a3], mirrors: rRes.hitMirrors, passedPrism: rRes.passedPrism });
        }
      }

      const bRes = traceSingleRay(EMITTER.wavelengths[2], [a1, a2, a3], RECEIVERS);
      if (bRes.hitReceiver?.id === 'REC-BLACKBOX') {
        hiddenSolutions.push({
          angles: [a1, a2, a3],
          errMm: bRes.hitReceiver.distToCenter * 1000,
          mirrors: bRes.hitMirrors,
          passedPrism: bRes.passedPrism,
        });
        if (!bRes.passedPrism || bRes.hitMirrors.length < 3) {
          shortcuts.push({ type: 'BB_SHORTCUT', angles: [a1, a2, a3], mirrors: bRes.hitMirrors, passedPrism: bRes.passedPrism });
        }
      }
    }
  }
}

const elapsed = Date.now() - t0;
console.log(`穷举耗时: ${elapsed} ms`);
console.log(`主解数量: ${mainSolutions.length}`, mainSolutions);
console.log(`隐藏黑匣子解数量: ${hiddenSolutions.length}`, hiddenSolutions);
console.log(`非法绕过捷径数量: ${shortcuts.length}`, shortcuts);

// ===== 第四步：硬性断言检查 =====
const pass =
  mainSolutions.length === 1 &&
  hiddenSolutions.length === 1 &&
  shortcuts.length === 0 &&
  overloadAngles.length > 0 &&
  safePathOverload.length === 0 &&
  mainSolutions[0].errMm < 1.0 &&
  hiddenSolutions[0].errMm < 1.0 &&
  REC_MAIN.pos.x > CHAMBER.xMin && REC_MAIN.pos.x < CHAMBER.xMax &&
  REC_MAIN.pos.z > CHAMBER.zMin && REC_MAIN.pos.z < CHAMBER.zMax &&
  REC_BLACKBOX.pos.x > CHAMBER.xMin && REC_BLACKBOX.pos.x < CHAMBER.xMax &&
  REC_BLACKBOX.pos.z > CHAMBER.zMin && REC_BLACKBOX.pos.z < CHAMBER.zMax;

console.log('\n=== 4. 最终验算结论 ===');
console.log(pass ? '✅ ALL CHECKS PASSED — 唯一主解、唯一隐藏解、零捷径、过载禁区有效、全部坐标在舱内！' : '❌ CHECK FAILED — 需要微调布局参数！');
if (!pass) process.exit(1);
