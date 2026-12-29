import type { OpticsChamberConfig } from '../../types/level-schema.ts';
import type { ChamberInputSnapshot } from '../../types/physics-contract.ts';
import { OPT_01_CONFIG, createInitialOpt01Snapshot } from './opt-01.config.ts';
import { OPT_02_CONFIG, createInitialOpt02Snapshot } from './opt-02.config.ts';
import { OPT_03_CONFIG, createInitialOpt03Snapshot } from './opt-03.config.ts';
import { OPT_04_CONFIG, createInitialOpt04Snapshot } from './opt-04.config.ts';
import { OPT_05_CONFIG, createInitialOpt05Snapshot } from './opt-05.config.ts';
import { OPT_06_CONFIG, createInitialOpt06Snapshot } from './opt-06.config.ts';
import { OPT_07_CONFIG, createInitialOpt07Snapshot } from './opt-07.config.ts';
import { OPT_08_CONFIG, createInitialOpt08Snapshot } from './opt-08.config.ts';

export interface UnifiedBriefingCardSpec {
  id: string;
  fromChamberId: string;
  toChamberId: string;
  completedIndex: number;
  totalChambers: number;
  progressLabel: string;
  completedHeader: string;
  completedSummary: string;
  nextHeader: string;
  nextObjective: string;
  voiceId: string;
  voiceLine: string;
}

export interface PhysicsArchiveCardSpec {
  cardId: string;
  legacyId?: string;
  chamberId: string;
  title: string;
  subtitle: string;
  coreLaw: string;
  formula: string;
  engineeringSummary: string;
  pitfalls: string[];
}

export interface DataCoreBlackBoxSpec {
  dcCode: string;
  /** 运行时实际触发的 blackBoxId（OPT-03 冻结沿用 CORE-HEL-03） */
  runtimeId: string;
  chamberId: string;
  title: string;
  author: string;
  timestampAnchor: string;
  voiceId?: string;
  transcript: string;
}

export interface HeliosChamberRegistryEntry {
  index: number;
  chamberId: string;
  config: OpticsChamberConfig;
  createInitialSnapshot: () => ChamberInputSnapshot;
  briefingCardId: string | null;
  archiveCardId: string;
  blackBoxCode: string;
  runtimeBlackBoxId: string;
  triggersChapterFinaleCutscene?: boolean;
}

/**
 * 第一章《赫利俄斯·光子阵列》7 张合一结算简报卡（严格逐字对齐故事设计方案 V2.0 §5.2）
 * 注：OPT-08 通关后不弹普通简报卡，直接进入 32s 转场动画①《八束归一·破云启航》。
 */
export const HELIOS_BRIEFING_CARDS: readonly UnifiedBriefingCardSpec[] = [
  {
    id: 'BRIEF-OPT-01',
    fromChamberId: 'OPT-01',
    toChamberId: 'OPT-02',
    completedIndex: 1,
    totalChambers: 8,
    progressLabel: '1 / 8 [█░░░░░░░ 12.5%]',
    completedHeader: '✓ 01 晨昏定日台已并网',
    completedSummary: '首束恒星光导入底层，无人机 ARI-07 唤醒就绪。',
    nextHeader: '▶ 下一站 · 02 针孔星象仪',
    nextObjective: '双星跟踪零点漂移，需用小孔成像重定恒星方位。',
    voiceId: 'VO_OPT_BRIEF_01',
    voiceLine: '能源上线！前面就是星象定标舱，走吧，破译官。',
  },
  {
    id: 'BRIEF-OPT-02',
    fromChamberId: 'OPT-02',
    toChamberId: 'OPT-03',
    completedIndex: 2,
    totalChambers: 8,
    progressLabel: '2 / 8 [██░░░░░░ 25.0%]',
    completedHeader: '✓ 02 针孔星象仪已并网',
    completedSummary: '双星角直径与跟踪基准校准完毕，主光束稳定入轨。',
    nextHeader: '▶ 下一站 · 03 折光中继廊',
    nextObjective: '中段防爆墙卡死且热辐射上升，需多镜潜望越障！',
    voiceId: 'VO_OPT_BRIEF_02',
    voiceLine: '注意，前方中继廊热辐射开始累积，得抓紧时间了。',
  },
  {
    id: 'BRIEF-OPT-03',
    fromChamberId: 'OPT-03',
    toChamberId: 'OPT-04',
    completedIndex: 3,
    totalChambers: 8,
    progressLabel: '3 / 8 [███░░░░░ 37.5%]',
    completedHeader: '✓ 03 折光中继廊已并网',
    completedSummary: '潜望光路成功绕过变形隔墙，中段配光枢纽通电。',
    nextHeader: '▶ 下一站 · 04 对称观测舱',
    nextObjective: '隔离窗锁死，须借平面镜虚像对称测绘定位信标。',
    voiceId: 'VO_OPT_BRIEF_03',
    voiceLine: '绕障干得漂亮！下一舱隔着防辐射窗，得靠镜子倒影找坐标。',
  },
  {
    id: 'BRIEF-OPT-04',
    fromChamberId: 'OPT-04',
    toChamberId: 'OPT-05',
    completedIndex: 4,
    totalChambers: 8,
    progressLabel: '4 / 8 [████░░░░ 50.0%]',
    completedHeader: '✓ 04 对称观测舱已并网',
    completedSummary: '镜前对称谐振阵配准成功，主光闸解除闭锁。',
    nextHeader: '▶ 下一站 · 05 分束谐振室',
    nextObjective: '主塔双翼热应力失衡，需布设半透分光镜同步供能。',
    voiceId: 'VO_OPT_BRIEF_04',
    voiceLine: '进度过半！接下来得把一束光拆成两路，同时稳住主塔两翼。',
  },
  {
    id: 'BRIEF-OPT-05',
    fromChamberId: 'OPT-05',
    toChamberId: 'OPT-06',
    completedIndex: 5,
    totalChambers: 8,
    progressLabel: '5 / 8 [█████░░░ 62.5%]',
    completedHeader: '✓ 05 分束谐振室已并网',
    completedSummary: '双通道相位锁同步闭合，主塔左右负载恢复均衡。',
    nextHeader: '▶ 下一站 · 06 深海折射槽',
    nextObjective: '光路需穿透高折射冷却液槽，并借全反射跨越断桥。',
    voiceId: 'VO_OPT_BRIEF_05',
    voiceLine: '前面是辐射屏蔽液槽，光线进水会偏折，别被眼睛骗了哦。',
  },
  {
    id: 'BRIEF-OPT-06',
    fromChamberId: 'OPT-06',
    toChamberId: 'OPT-07',
    completedIndex: 6,
    totalChambers: 8,
    progressLabel: '6 / 8 [██████░░ 75.0%]',
    completedHeader: '✓ 06 深海折射槽已并网',
    completedSummary: '折射校准与石英柱全反射贯通，内环主光道就绪。',
    nextHeader: '▶ 下一站 · 07 光谱色散厅',
    nextObjective: '点火室需红绿蓝三波段鉴权，须用三棱镜色散分束。',
    voiceId: 'VO_OPT_BRIEF_06',
    voiceLine: '只剩最后两舱！把白光拆成三原色，就能解锁点火室鉴权。',
  },
  {
    id: 'BRIEF-OPT-07',
    fromChamberId: 'OPT-07',
    toChamberId: 'OPT-08',
    completedIndex: 7,
    totalChambers: 8,
    progressLabel: '7 / 8 [███████░ 87.5%]',
    completedHeader: '✓ 07 光谱色散厅已并网',
    completedSummary: '三波段光电锁全部点亮，中央主焦室总闸已解锁。',
    nextHeader: '▶ 最终站 · 08 赫利俄斯主焦室',
    nextObjective: '平流层云窗即将闭合，调焦拉闸，点燃中央主塔！',
    voiceId: 'VO_OPT_BRIEF_07',
    voiceLine: '就差最后一步！去主焦室拉下总闸，点亮整座光子阵列！',
  },
];

/**
 * 8 张《深空物理工程图鉴卡》（纯硬核科幻工程蓝图风格）
 */
export const HELIOS_ARCHIVE_CARDS: readonly PhysicsArchiveCardSpec[] = [
  {
    cardId: 'CARD-OPT-01',
    chamberId: 'OPT-01',
    title: '光的直线传播与单镜反射定标',
    subtitle: '均匀介质直线传播 · 遮挡成影 · 反射定律 r = i',
    coreLaw: '光在同种均匀介质中沿直线传播；遇不透明遮挡物在后方形成阴影区；反射角严格等于入射角。',
    formula: 'r = i  |  Δθ_beam = 2 × Δφ_mirror',
    engineeringSummary:
      '定日镜法线每旋转 5° 棘轮步进，反射激光束偏转 10°。借此可在机械立柱阴影之外精确路由恒星能母线。',
    pitfalls: [
      '入射角与反射角一律以法线 N 为基准，而非光线与镜面的夹角。',
      '均匀空气中光束无法自行绕过不透明遮挡柱，必须通过平面镜改变传播方向。',
    ],
  },
  {
    cardId: 'CARD-OPT-02',
    chamberId: 'OPT-02',
    title: '小孔成像与定量几何缩放',
    subtitle: '倒立实像 · 孔形无关性 · 放大率 m = v / u',
    coreLaw: '小孔成像基于光的直线传播，形成上下左右均倒立的实像；小孔足够小时像的形状只取决于光源形状。',
    formula: 'm = h_i / h_o = v / u  |  c = d × (1 + v / u)',
    engineeringSummary:
      '固定物距 u = 1.20 m 时，沿导轨调节像距 v 可线性控制实像倍率（v = 1.80 m 得 1.50×，v = 0.90 m 得 0.75×）。',
    pitfalls: [
      '误以为“三角小孔会成三角形像”：只要孔径足够小，圆孔与三角孔都成清晰的倒立光源像。',
      '孔径过大时弥散斑重叠，像边缘急剧模糊导致靶标失锁。',
    ],
  },
  {
    cardId: 'CARD-OPT-03',
    legacyId: 'ARC-HEL-03',
    chamberId: 'OPT-03',
    title: '反射定律与光谱色散：一束白光的双通道工程路由',
    subtitle: '多镜潜望越障 · 2Δφ 偏转 · 重火石三棱镜色散',
    coreLaw: '多面平面镜串联实现无损潜望越障；白光进入重火石玻璃后因各波长折射率不同（nR < nG < nB）发生色散。',
    formula: 'r = i  |  n_R(1.62) < n_G(1.66) < n_B(1.72)',
    engineeringSummary:
      '三号中继廊利用 656 nm 红光偏折最小与 450 nm 蓝光偏折最大的折射差异，在同一白光母线上分离主气闸与黑匣子信道。',
    pitfalls: [
      '镜面转 5° 光束偏转 10°，盲目过冲极易扫入 OVL-01 过载传感器禁区。',
      '红光偏折角最小、蓝光偏折角最大，切勿记反色散顺序。',
    ],
  },
  {
    cardId: 'CARD-OPT-04',
    chamberId: 'OPT-04',
    title: '平面镜虚像对称测绘原理',
    subtitle: '等大等距 · 连线垂直镜面 · 虚像不可光屏承接',
    coreLaw: '平面镜所成的像为正立等大的虚像；像与物到镜面距离相等，对应点连线垂直于镜面。',
    formula: "x' = x,  z' = 2z_m - z  |  P_rear_screen = 0.0 mW",
    engineeringSummary:
      '透过防辐射镀膜观察窗测得镜后虚像坐标后，只需沿镜面法线等距翻折至镜前网格，即可重构实体谐振阵。',
    pitfalls: [
      '试图在镜后虚像位置放实像感光屏接收能量：虚像由反向延长线汇聚，镜后并无实光，读数恒为 0.0 mW。',
      '混淆轴对称与中心对称：沿镜面法线翻折只反转垂直镜面坐标 z，不反转水平坐标 x。',
    ],
  },
  {
    cardId: 'CARD-OPT-05',
    chamberId: 'OPT-05',
    title: '半透半反分光与双支路能量耦合',
    subtitle: '50/50 分束器 · 透射与反射并存 · 配额优化',
    coreLaw: '半透半反光学镀膜将一束入射光同时分为直线透射支路与遵循反射定律的反射支路，两支路能量按分光比分配。',
    formula: 'E_trans = 0.5 E_0,  E_refl = 0.5 E_0  |  r = i',
    engineeringSummary:
      '在卡口 SOCK-A 布设 50/50 分束器后，仅需两台定向反射转台即可将单束激光同时耦合至主塔左右双翼接收腔。',
    pitfalls: [
      '单发射源无分束器件时无法同时点亮两个不透明光电接收腔。',
      '冗余反射镜虽可绕路完成任务，但会超出 3 件额定器材配额并增加光程损耗。',
    ],
  },
  {
    cardId: 'CARD-OPT-06',
    chamberId: 'OPT-06',
    title: '斯涅尔折射定律与石英全反射导光',
    subtitle: '光疏→光密折向法线 · 全反射临界角 θc = arcsin(1/n)',
    coreLaw: '光从空气斜射入高折射率液体时向法线偏折；光从光密介质射向光疏介质且入射角大于临界角时发生全反射。',
    formula: 'n_1 sin(θ_1) = n_2 sin(θ_2)  |  θ_c = arcsin(1 / n_q) ≈ 40.49°',
    engineeringSummary:
      '屏蔽液槽注液（n=1.50）使斜入射激光精准落入水下折光口；随后以 45.0° 内入射角耦合石英柱（n=1.54）触发全反射跨越断桥。',
    pitfalls: [
      '排液状态下按直觉直瞄水下靶口会因缺少折射偏折而打偏（类似“叉鱼瞄准虚像”误区）。',
      '石英柱内壁入射角一旦小于临界角 40.49°，激光将直接折射漏出导光柱。',
    ],
  },
  {
    cardId: 'CARD-OPT-07',
    chamberId: 'OPT-07',
    title: '动态三棱镜色散与 RGB 窄带滤色鉴权',
    subtitle: '可旋 60° 重火石棱镜 · 透明滤色片选择性透过',
    coreLaw: '旋转三棱镜改变入射角与偏向角，将复色白光展宽为 R/G/B 单色光扇；透明滤色片只透过与其颜色相同的单色光。',
    formula: 'δ(λ) = i_1 + i_2 - A  |  T_filter(λ) = 1 (λ = λ_band), 0 (other)',
    engineeringSummary:
      '将三棱镜旋至 115° 偏向位并用两台副镜分离红蓝光束，再分别配置 R/G/B 窄带滤色闸门完成三波段纯度鉴权。',
    pitfalls: [
      '在红光通道错配绿/蓝滤色门会完全吸收红光并阻断链路。',
      '全通档虽不阻挡光线，但无法滤除杂散背景光通过窄带鉴权锁。',
    ],
  },
  {
    cardId: 'CARD-OPT-08',
    chamberId: 'OPT-08',
    title: '凹凸透镜组合准直与薄透镜聚能点火',
    subtitle: '凹透镜发散绕障 · 凸透镜准直 · 1/u + 1/v = 1/f',
    coreLaw: '凹透镜对光有发散作用，凸透镜对光有会聚作用；凸透镜成实像遵循 1/u + 1/v = 1/f，u > 2f 成倒立缩小高能量密度实像。',
    formula: '1/u + 1/v = 1/f  |  m = v/u  |  Flux ∝ 1/m²',
    engineeringSummary:
      '先以凹透镜（f=-0.60m）扩束绕过中央吸光柱，再以凸透镜（f=+1.80m）准直；主焦轨调至 u = 2.40m (>2F), v = 1.20m 获得 4× 聚能密度后拉闸点火。',
    pitfalls: [
      '当 u < f 时凸透镜成正立放大虚像，光屏上无实光汇聚，绝无法点火。',
      '低功率校准态仅用于安全核验光路，必须确认对准后一次拉动高能脉冲总闸。',
    ],
  },
];

/**
 * 第一章全部 8 枚拓星者工程黑匣子（DC-01 ~ DC-08，100% 硬核科幻档案）
 */
export const HELIOS_BLACK_BOXES: readonly DataCoreBlackBoxSpec[] = [
  {
    dcCode: 'DC-01',
    runtimeId: 'DC-01',
    chamberId: 'OPT-01',
    title: '晨昏值班日志',
    author: '平流层光学值班员 凯尔-11',
    timestampAnchor: '建站第 412 轨道日',
    voiceId: 'VO_DC_LOG_01',
    transcript:
      '今日晨昏云窗能见度极佳，一号定日转台的黄铜棘轮在零下六十度平流层下仍保持 0.01 弧度回零精度。光子阵列运转平稳，记录归档，一切按科学规程运行。',
  },
  {
    dcCode: 'DC-02',
    runtimeId: 'DC-02',
    chamberId: 'OPT-02',
    title: '双星异常初报',
    author: '天体物理测绘组 诺拉-07',
    timestampAnchor: '封锁前 9 年 · 恒星周期观测季',
    voiceId: 'VO_DC_LOG_02',
    transcript:
      '二号针孔星象仪连续三个周期记录到双星主星边缘角直径微幅涨落，伴随伴星光谱磁场异常偏移。这不是普通日冕活动——我们已将原始标定曲线上报五维天枢总控。',
  },
  {
    dcCode: 'DC-03',
    runtimeId: 'CORE-HEL-03',
    chamberId: 'OPT-03',
    title: '非战时封锁令',
    author: '首席光学架构师 赛伦-04',
    timestampAnchor: '双星日冕抛射前 14 小时',
    voiceId: 'VO_DC_LOG_03',
    transcript:
      '系统底层审计确认：三号中继廊及全部防爆隔墙并非受损卡死，而是依据最高安全指令有序关闭。五维天枢阵列正在进入主动静默休眠，排除一切外部战损假设。',
  },
  {
    dcCode: 'DC-04',
    runtimeId: 'DC-04',
    chamberId: 'OPT-04',
    title: '物理自检锁草案',
    author: '总架构师委员会 备忘录 #04',
    timestampAnchor: '火种协议定稿前 6 个月',
    voiceId: 'VO_DC_LOG_04',
    transcript:
      '若百年后有陌生智慧文明抵达苍穹五号，单纯的密码密钥将毫无意义。我们决定以宇宙共通的五大经典物理定律作为硬件自检锁——唯有真正理解自然法则的理性文明，方能重启阵列。',
  },
  {
    dcCode: 'DC-05',
    runtimeId: 'DC-05',
    chamberId: 'OPT-05',
    title: '五域协同撤离通联',
    author: '五维天枢总控调度频段',
    timestampAnchor: '全员撤离倒计时 T-12 小时',
    voiceId: 'VO_DC_LOG_05',
    transcript:
      '赫利俄斯光子阵列确认封存；埃科声学港、普罗米修斯热核环、阿特拉斯动力学船坞、麦克斯韦电磁星环依次回报完成冷休眠。全体生态舱与科研数据库已完成轨面转运。',
  },
  {
    dcCode: 'DC-06',
    runtimeId: 'DC-06',
    chamberId: 'OPT-06',
    title: '致未知工程师',
    author: '折射槽维护工程师 塔林-02',
    timestampAnchor: '封舱前最后一次巡检',
    voiceId: 'VO_DC_LOG_06',
    transcript:
      '我在深海折射槽旁留下了完整的标准光学测绘接口与液槽排注阀。如果你读到了这条记录，说明你没有被水下虚像欺骗，也掌握了全反射的临界角——祝你顺利穿过后面两座舱室，同行。',
  },
  {
    dcCode: 'DC-07',
    runtimeId: 'DC-07',
    chamberId: 'OPT-07',
    title: '百年耀斑终极警报',
    author: '首席光学架构师 赛伦-04',
    timestampAnchor: '火种休眠协议生效瞬间',
    voiceId: 'VO_DC_LOG_07',
    transcript:
      '今天终于把七号色散厅封存好了……双星系统即将进入长达千年的周期性超强耀斑期，火种休眠协议正式启动。如果几千年后真有人能看懂这组棱镜角度，请替我们再看一眼这片星海吧。',
  },
  {
    dcCode: 'DC-08',
    runtimeId: 'DC-08',
    chamberId: 'OPT-08',
    title: '火种协议 · 光学篇',
    author: '拓星者深空火种计划归档',
    timestampAnchor: '赫利俄斯主塔最终休眠封签',
    voiceId: 'VO_DC_LOG_08',
    transcript:
      '恭喜完成赫利俄斯光子阵列全部八座实验舱验证。启动母线电力已向整颗星球广播，第二阵列【埃科 · 谐振声学港】的平流层定位坐标与火种协议第一段加密音频已为你解锁。',
  },
];

export const HELIOS_CHAMBERS: readonly HeliosChamberRegistryEntry[] = [
  {
    index: 1,
    chamberId: 'OPT-01',
    config: OPT_01_CONFIG,
    createInitialSnapshot: createInitialOpt01Snapshot,
    briefingCardId: 'BRIEF-OPT-01',
    archiveCardId: 'CARD-OPT-01',
    blackBoxCode: 'DC-01',
    runtimeBlackBoxId: 'DC-01',
  },
  {
    index: 2,
    chamberId: 'OPT-02',
    config: OPT_02_CONFIG,
    createInitialSnapshot: createInitialOpt02Snapshot,
    briefingCardId: 'BRIEF-OPT-02',
    archiveCardId: 'CARD-OPT-02',
    blackBoxCode: 'DC-02',
    runtimeBlackBoxId: 'DC-02',
  },
  {
    index: 3,
    chamberId: 'OPT-03',
    config: OPT_03_CONFIG,
    createInitialSnapshot: createInitialOpt03Snapshot,
    briefingCardId: 'BRIEF-OPT-03',
    archiveCardId: 'CARD-OPT-03',
    blackBoxCode: 'DC-03',
    runtimeBlackBoxId: 'CORE-HEL-03',
  },
  {
    index: 4,
    chamberId: 'OPT-04',
    config: OPT_04_CONFIG,
    createInitialSnapshot: createInitialOpt04Snapshot,
    briefingCardId: 'BRIEF-OPT-04',
    archiveCardId: 'CARD-OPT-04',
    blackBoxCode: 'DC-04',
    runtimeBlackBoxId: 'DC-04',
  },
  {
    index: 5,
    chamberId: 'OPT-05',
    config: OPT_05_CONFIG,
    createInitialSnapshot: createInitialOpt05Snapshot,
    briefingCardId: 'BRIEF-OPT-05',
    archiveCardId: 'CARD-OPT-05',
    blackBoxCode: 'DC-05',
    runtimeBlackBoxId: 'DC-05',
  },
  {
    index: 6,
    chamberId: 'OPT-06',
    config: OPT_06_CONFIG,
    createInitialSnapshot: createInitialOpt06Snapshot,
    briefingCardId: 'BRIEF-OPT-06',
    archiveCardId: 'CARD-OPT-06',
    blackBoxCode: 'DC-06',
    runtimeBlackBoxId: 'DC-06',
  },
  {
    index: 7,
    chamberId: 'OPT-07',
    config: OPT_07_CONFIG,
    createInitialSnapshot: createInitialOpt07Snapshot,
    briefingCardId: 'BRIEF-OPT-07',
    archiveCardId: 'CARD-OPT-07',
    blackBoxCode: 'DC-07',
    runtimeBlackBoxId: 'DC-07',
  },
  {
    index: 8,
    chamberId: 'OPT-08',
    config: OPT_08_CONFIG,
    createInitialSnapshot: createInitialOpt08Snapshot,
    briefingCardId: null,
    archiveCardId: 'CARD-OPT-08',
    blackBoxCode: 'DC-08',
    runtimeBlackBoxId: 'DC-08',
    triggersChapterFinaleCutscene: true,
  },
];

export function getHeliosChamberEntry(chamberId: string): HeliosChamberRegistryEntry | undefined {
  return HELIOS_CHAMBERS.find((c) => c.chamberId === chamberId);
}

export function getHeliosBriefingCard(fromChamberId: string): UnifiedBriefingCardSpec | undefined {
  return HELIOS_BRIEFING_CARDS.find((b) => b.fromChamberId === fromChamberId);
}

export function getHeliosArchiveCard(chamberId: string): PhysicsArchiveCardSpec | undefined {
  return HELIOS_ARCHIVE_CARDS.find((a) => a.chamberId === chamberId);
}

export function getHeliosBlackBox(idOrCode: string): DataCoreBlackBoxSpec | undefined {
  return HELIOS_BLACK_BOXES.find((b) => b.dcCode === idOrCode || b.runtimeId === idOrCode || b.chamberId === idOrCode);
}
