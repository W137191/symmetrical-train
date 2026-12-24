/* 全局设定与数值：借鉴参考作品的做法——参数物理自洽、导演相位显式化、随机种子可复现 */
(function (global) {
  'use strict';

  var CONFIG = {
    SCENE_SCALE: 1 / 1200,   // 1 场景单位 = 1200 km
    TIME_SCALE: 60,          // 1 现实秒 = 60 推演秒
    TICK: 1,                 // 固定步长 1 推演秒
    MAX_DURATION: 21600,     // 6 小时结算
    LIGHT_SPEED: 299792.458,
    SEED: 20261211,          // 固定种子：同一局两次运行结果逐帧一致

    // 运动模型：真空里没有阻力，舰船靠「脉冲点火 + 惯性滑行」机动，
    // 而不是像飞机那样持续贴着目标飞。下列参数决定机动的粗暴程度。
    NAV: {
      leadCap: 1500,        // 前置量迭代的时间上限（秒），防止追不上时算出荒谬航向
      maxBurn: 0.85,        // 单次机动最多动用剩余 Δv 的比例，留余量刹车
      arriveK: 0.32,        // 到达时间系数：越大越提前开始减速
      arriveMin: 120,       // 到达时间下限（秒）
      arriveMax: 1800,      // 到达时间上限（秒）
      // 巡航速度上限 = 该系数 × 战场特征尺度 / 相位时长。
      // 取值要匹配全舰队最小的 Δv 预算：盾蜂/刺蜂只有 180~210 km/s，
      // 若巡航速度给到 22 km/s，几次超调掉头就把油烧光，之后只能惯性漂出画面。
      speedCap: 1.1,
      strafe: 0.16          // 交战横向机动占位比例
    },

    PHYS: {
      clamp: function (x, lo, hi) { return Math.max(lo, Math.min(hi, x)); },
      G0: 9.80665,
      LAMBDA: 248e-9,        // m，紫外激光波长
      OPTICS: 0.84,
      // 衍射极限光斑半径（m）：r = 1.22 λ L / D
      spotRadius: function (apertureM, rangeKm) {
        return 1.22 * this.LAMBDA * (rangeKm * 1000) / Math.max(0.1, apertureM);
      },
      // 辐照度（GW/m²）：I = η P / (π r²)
      irradiance: function (powerGW, apertureM, rangeKm) {
        var r = this.spotRadius(apertureM, rangeKm);
        return this.OPTICS * powerGW / (Math.PI * r * r);
      },
      // 烧蚀（mm/s）：阈值以下不生效
      ablation: function (irrGW, thresholdGW) {
        return irrGW <= thresholdGW ? 0 : (irrGW - thresholdGW) * 120;
      },
      // 照射稳定度：远距离光斑抖动与跟踪误差使有效照射率下降
      stability: function (rangeKm, maxKm) {
        return this.clamp(1 - Math.pow(rangeKm / maxKm, 1.4), 0.08, 1);
      }
    },

    // 导演相位：把「战术」从玄学 AI 变成显式剧本节点 + 自适应触发
    DIRECTOR: {
      igniteAt: 420,
      detectDelay: 45,
      standoffEarly: 78000,
      standoffLate: 36000,
      // 远距主炮组压制：点火后先在主炮组射程外以 LR-1 逐座敲掉激光主炮组
      suppressAt: 600,
      suppressHoldRange: 70000, // 压制阶段主力保持的距离（>主炮组 55000km 射程）
      suppressVolleyGap: 220,   // 补充齐射间隔
      suppressTimeout: 1500,    // 压制超时后强制推进
      suppressMaxPerVolley: 5,  // 单轮压制齐射枚数上限
      lr1Reserve: 5,            // 主攻预留：压制阶段每舰至少保留这么多 LR-1，否则打完主炮组就没弹打旗舰
      lr1TriggerAt: 2400,       // 压制完成后的主攻齐射时刻
      lr1Count: 12,
      razorStrikeAt: 3000,
      decoyRatio: 0.28,
      peelAt: 4200,
      brakeStartAt: 9000,
      captureDist: 48000,
      captureSpeed: 12,
      // 作战空域半径（km）：必须覆盖开局部署位置（红方自 -119000 km 冷漂接近），
      // 否则开局就会触发召回、把整支进攻舰队往回拽。
      // 画面取景不靠压缩战场尺度解决，而由渲染层的自适应相机负责。
      battlefieldRadius: 200000
    },

    // 旗舰：不再是小行星基地，而是我方旗舰「光矛-Ⅶ」，舰体同场对射
    BASE: {
      name: '旗舰「光矛-Ⅶ」',
      hull: 6200,
      radiusKm: 9,
      pointDefense: 0.42,
      turrets: [
        { name: '主炮组 A（舰艏）', powerGW: 30, apertureM: 32, threshold: 0.03, range: 55000, hull: 900, size: 3.2, offset: { x: 0, y: 5, z: 0 } },
        { name: '主炮组 B（左舷）', powerGW: 30, apertureM: 32, threshold: 0.03, range: 55000, hull: 900, size: 3.2, offset: { x: 5, y: 0, z: 0 } },
        { name: '主炮组 C（右舷）', powerGW: 30, apertureM: 32, threshold: 0.03, range: 55000, hull: 900, size: 3.2, offset: { x: 0, y: -4, z: 4 } }
      ],
      droneBays: 0   // 舰队对决：取消机库放艇，全部为可辨识的太空战舰
    },

    WEAPONS: {
      'SR-1': { name: 'SR-1 导弹', cruise: 105, accel: 1000, range: 42000, damage: 210, rKill: 2, life: 3600, seeker: 0.82 },
      'SR-1M': { name: 'SR-1M 蜂刺', cruise: 88, accel: 1400, range: 18000, damage: 74, rKill: 1, life: 2400, seeker: 0.74 },
      'LR-1': { name: 'LR-1 暗矛', cruise: 120, accel: 1600, range: 120000, damage: 460, rKill: 4, life: 5400, seeker: 0.9 },
      'DECOY': { name: '诱饵弹', cruise: 95, accel: 900, range: 30000, damage: 0, rKill: 3, life: 1800, seeker: 0 },
      // 动能弹：无制导、直线弹道、高初速，靠发射瞬间瞄准，靠动能穿甲
      'RG-1': { name: 'RG-1 轨道炮', cruise: 260, accel: 0, range: 34000, damage: 260, rKill: 2, life: 900, seeker: 0, kinetic: true },
      // 等离子团：飞得慢、可被近防拦截、命中后高热高伤，弱制导
      'PL-1': { name: 'PL-1 等离子团', cruise: 72, accel: 40, range: 18000, damage: 320, rKill: 3, life: 1200, seeker: 0.3, plasma: true },
      // 新增：范围破盾 / 电子压制雷。直接毁伤低于 PL-1 / SR-1，但空爆波及整片编队，
      // 剥离护盾并令范围内敌舰火控受扰 35 秒（激光输出 -25%），为队友创造输出窗口。
      'EMP-1': {
        name: 'EM-1 电磁脉冲雷', role: '范围破盾 / 电子压制',
        desc: '空爆 6500 km：剥离护盾并压制火控 35 秒；弹体厚重，近防拦截率 ×0.35',
        cruise: 86, accel: 900, range: 36000, damage: 95, rKill: 3, life: 1800, seeker: 0.58,
        emp: true, blastRadius: 6500, shieldStrip: 180, empDuration: 35,
        cooldown: 26, maxStock: 8, pdResist: 0.35,    // 发射冷却 26s；单舰上限 8；近防拦截概率 ×0.35
        equip: { '长矛级': 2, '磐石级': 2, '剃刀级': 1 } // 「军械补给」每次换装数量
      }
    },

    // 激光武器目录：可经「军械补给」换装的舰载主激光（伤害仍由 PHYS 辐照度公式推导，不手填 DPS）
    LASER_WEAPONS: {
      'LS-1': {
        name: 'LS-1 光矛舰载激光炮', role: '中距持续压制 / 点杀',
        desc: '12 GW · 22 m 口径 · 30,000 km 射程；无实弹，热量 ≥92 过热锁死，强制冷却 10 秒（降到 45 可提前解除）',
        beam: true, powerGW: 12, apertureM: 22, count: 1, threshold: 0.025, range: 30000,
        heatPerSec: 0.8, overheatAt: 92, unlockHeat: 45, lockTime: 10,
        equip: { '长矛级': 1, '磐石级': 1, '剃刀级': 1 }
      }
    },

    // 制导质量：真实导弹靠"可用过载"而非转向角速度截击目标。
    // turnRate rad/s = lateralAccel(m/s²) × 1000 / cruise(km/s)
    // fuse 为近炸引信杀伤半径（km）。注意本作的舰体在画面里按 SCENE_SCALE 放大显示，
    // 引信半径取同量级，否则"命中"在屏幕上永远看不见——这是表现尺度的一致性，不是真实引信。
    GUID: {
      'SR-1': { lateralAccel: 2600, fuse: 900, leadIter: 4, midcourse: true },    // ≈25 rad/s
      'SR-1M': { lateralAccel: 3200, fuse: 700, leadIter: 4, midcourse: true },   // ≈36 rad/s
      'LR-1': { lateralAccel: 1800, fuse: 1400, leadIter: 5, midcourse: true },   // ≈15 rad/s
      DECOY: { lateralAccel: 900, fuse: 900, leadIter: 3, midcourse: false },
      'PL-1': { lateralAccel: 520, fuse: 600, leadIter: 2, midcourse: false },    // ≈7 rad/s，慢而笨
      'RG-1': { lateralAccel: 0, fuse: 420, leadIter: 3, midcourse: false },      // 纯动能，需直接命中
      'EMP-1': { lateralAccel: 1500, fuse: 1100, leadIter: 4, midcourse: true }   // 慢速但有一定制导，近炸空爆
    },

    // 舰级：功率/口径/干湿质量/散热等为物理量，射程与伤害由公式派生。
    // size 为载人舰体视觉尺度基准：长矛级 1.55（基准舰）→ 实体约 310 m、磐石级 1.95（390 m）、
    // 剃刀级 1.02（205 m）、NPB-160 0.82（165 m）、补给艇 1.25（250 m）；只保留盾蜂/刺蜂为无人小艇。
    CLASSES: {
      '长矛级': {
        role: '主力舰', hull: 1600, shield: 450, dryT: 9242, propT: 13200,
        pJetTW: 129.5, accel: 0.0294, dv: 459, sensor: 72000, stealth: 0.30, size: 1.55,
        laser: { powerGW: 10, apertureM: 20, count: 1, threshold: 0.02, range: 26000 },
        pd: { powerGW: 2, apertureM: 8, count: 4, range: 2600 },
        radGW: 1850, radAreaKm2: 1.39, dropletT: 340, boilT: 0.42,
        missiles: [{ type: 'LR-1', count: 14, cooldown: 55 }, { type: 'SR-1', count: 60, cooldown: 16 }, { type: 'RG-1', count: 24, cooldown: 10 }, { type: 'PL-1', count: 10, cooldown: 12 }],
        pointDefense: 0.55, pdRange: 2600,
        droneBay: 6   // 舰载护航舰巢：可搭载 6 架无人辅助/攻击艇
      },
      '磐石级': {
        role: '主力舰', hull: 2400, shield: 900, dryT: 14472, propT: 54000,
        pJetTW: 189, accel: 0.0245, dv: 635, sensor: 78000, stealth: 0.18, size: 1.95,
        laser: { powerGW: 10, apertureM: 20, count: 2, threshold: 0.02, range: 26000 },
        pd: { powerGW: 2, apertureM: 8, count: 6, range: 3200 },
        radGW: 2700, radAreaKm2: 2.03, dropletT: 500, boilT: 0.55,
        missiles: [{ type: 'SR-1', count: 100, cooldown: 14 }, { type: 'RG-1', count: 30, cooldown: 11 }, { type: 'PL-1', count: 12, cooldown: 14 }],
        pointDefense: 0.78, pdRange: 3200,
        droneBay: 10  // 磐石级大型护航舰母舰：可搭载 10 架
      },
      '剃刀级': {
        role: '护卫舰', hull: 420, shield: 120, dryT: 2100, propT: 3400,
        pJetTW: 42, accel: 0.058, dv: 520, sensor: 56000, stealth: 0.45, size: 1.02,
        laser: { powerGW: 4, apertureM: 10, count: 1, threshold: 0.04, range: 12000 },
        pd: { powerGW: 1, apertureM: 5, count: 2, range: 1800 },
        radGW: 320, radAreaKm2: 0.28, dropletT: 70, boilT: 0.16,
        missiles: [{ type: 'SR-1', count: 24, cooldown: 12 }, { type: 'RG-1', count: 18, cooldown: 9 }, { type: 'PL-1', count: 8, cooldown: 12 }],
        pointDefense: 0.28, pdRange: 1800
      },
      '盾蜂': {
        role: '无人辅助舰', hull: 90, shield: 30, dryT: 500, propT: 320,
        pJetTW: 6, accel: 0.108, dv: 208, sensor: 34000, stealth: 0.20, size: 0.34,
        laser: { powerGW: 1.5, apertureM: 5, count: 1, threshold: 0.09, range: 3200 },
        pd: { powerGW: 1.5, apertureM: 5, count: 1, range: 1500 },
        radGW: 26, radAreaKm2: 0.02, dropletT: 14, boilT: 0.03,
        missiles: [], pointDefense: 0.85, pdRange: 1500
      },
      '刺蜂': {
        role: '无人攻击艇', hull: 70, shield: 0, dryT: 350, propT: 210,
        pJetTW: 4.8, accel: 0.127, dv: 179, sensor: 28000, stealth: 0.45, size: 0.30,
        laser: { powerGW: 1, apertureM: 4, count: 1, threshold: 0.12, range: 2200 },
        pd: { powerGW: 0, apertureM: 0, count: 0, range: 0 },
        radGW: 18, radAreaKm2: 0.015, dropletT: 10, boilT: 0.02,
        missiles: [{ type: 'SR-1M', count: 30, cooldown: 11 }],
        pointDefense: 0, pdRange: 0
      },
      '补给艇': {
        role: '后勤', hull: 600, shield: 150, dryT: 3600, propT: 2600,
        pJetTW: 90, accel: 0.12, dv: 380, sensor: 44000, stealth: 0.10, size: 1.25,
        laser: { powerGW: 0, apertureM: 0, count: 0, threshold: 1, range: 0 },
        pd: { powerGW: 1, apertureM: 4, count: 1, range: 1200 },
        radGW: 120, radAreaKm2: 0.12, dropletT: 60, boilT: 0.12,
        missiles: [], pointDefense: 0.18, pdRange: 1200,
        canTransfer: true, transferRate: 14, transferRange: 9000
      },
      'NPB-160': {
        role: '电子辅助舰', hull: 180, shield: 60, dryT: 430, propT: 260,
        pJetTW: 5, accel: 0.06, dv: 410, sensor: 80000, stealth: 0.25, size: 0.82,
        laser: { powerGW: 0, apertureM: 0, count: 0, threshold: 1, range: 0 },
        pd: { powerGW: 3, apertureM: 6, count: 2, range: 10000 },
        radGW: 40, radAreaKm2: 0.03, dropletT: 20, boilT: 0.04,
        missiles: [], pointDefense: 0.42, pdRange: 10000,
        decoys: 6, neutralBeam: true
      }
    },

    FACTIONS: {
      blue: { name: '星海联合舰队', short: '联合舰队', color: 0x8fd6c9 },
      red: { name: '赤潮劫掠舰队', short: '劫掠舰队', color: 0xe3a56f }
    },

    TACTICS: {
      // 占位线决定「接近 / 交战 / 规避」的距离带，取到中近程武器射程内，
      // 避免双方必须贴到十几公里才开始维持交战。
      blue: { holdRange: 24000, retreatHull: 0.22, stealthApproach: false, focusLowest: true, droneLeash: 26000 },
      red: { holdRange: 30000, retreatHull: 0.30, stealthApproach: true, splitForce: true, droneLeash: 30000 }
    },

    // 视觉尺度基准（场景单位）：舰船模型长度必须明显小于交战/占位距离（20~25 单位），
    // 否则 10~30 单位的舰体会在 24,000~30,000 km 的绕行圈内互相穿插、挤成一团。
    // 统一由 render 缩放、AI 防撞间距与 sim 旗舰避让共同读取，杜绝多处硬编码。
    VISUAL: {
      lenPerSize: 4.0,          // 每 1 点舰级 size 对应的整舰长度（场景单位）
      flagshipMult: 2.5,        // 旗舰整舰长度 = 2.5 × 主力舰（磐石级）
      flagshipRef: '磐石级',
      separationMargin: 1.35,   // 舰船中心间距 = 两舰半长之和 × 该余量
      flagshipRadiusRatio: 0.21 // 旗舰侧向舰体半径 ≈ 整舰长度 × 0.21（由 bulwark 实模宽长比折算）
    }
  };

  // 视觉长度换算单点出口：render 缩放、AI 防撞、HUD/测试都走这里
  CONFIG.visualLength = function (cls) {
    var c = CONFIG.CLASSES[cls];
    return CONFIG.VISUAL.lenPerSize * (c ? c.size : 1);
  };
  CONFIG.visualLengthKm = function (cls) {
    return CONFIG.visualLength(cls) / CONFIG.SCENE_SCALE;
  };
  CONFIG.flagshipLength = function () {
    return CONFIG.VISUAL.flagshipMult * CONFIG.visualLength(CONFIG.VISUAL.flagshipRef);
  };
  CONFIG.flagshipLengthKm = function () {
    return CONFIG.flagshipLength() / CONFIG.SCENE_SCALE;
  };
  // 旗舰近似为沿 X 轴（舰艏 -X / 舰艉 +X）的胶囊体：把点投影到舰体中轴线段，
  // 返回到中轴最近点的向量/距离与舰体半径，供 AI 避让与推演硬性防穿插共用。
  CONFIG.flagshipNearest = function (point, center) {
    var L = CONFIG.flagshipLengthKm();
    var R = L * CONFIG.VISUAL.flagshipRadiusRatio;
    var halfSeg = Math.max(0, L * 0.5 - R);
    var dx = point.x - center.x;
    var cx = Math.max(-halfSeg, Math.min(halfSeg, dx));
    var nx = dx - cx, ny = point.y - center.y, nz = point.z - center.z;
    var d = Math.sqrt(nx * nx + ny * ny + nz * nz);
    return { x: nx, y: ny, z: nz, dist: d, radius: R };
  };

  global.CONFIG = CONFIG;
})(window);
