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
      // 远距炮台压制：点火后先在炮台射程外以 LR-1 逐座敲掉激光炮台
      suppressAt: 600,
      suppressHoldRange: 70000, // 压制阶段主力保持的距离（>炮台 55000km 射程）
      suppressVolleyGap: 220,   // 补充齐射间隔
      suppressTimeout: 1500,    // 压制超时后强制推进
      suppressMaxPerVolley: 5,  // 单轮压制齐射枚数上限
      lr1Reserve: 5,            // 主攻预留：压制阶段每舰至少保留这么多 LR-1，否则打完炮台就没弹打基地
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

    BASE: {
      name: '岩藓-7 采矿枢纽',
      hull: 6200,
      radiusKm: 9,
      pointDefense: 0.42,
      turrets: [
        { name: '激光炮台 A（北脊）', powerGW: 30, apertureM: 32, threshold: 0.03, range: 55000, hull: 900, size: 3.2, offset: { x: 0, y: 5, z: 0 } },
        { name: '激光炮台 B（东脊）', powerGW: 30, apertureM: 32, threshold: 0.03, range: 55000, hull: 900, size: 3.2, offset: { x: 5, y: 0, z: 0 } },
        { name: '激光炮台 C（南脊）', powerGW: 30, apertureM: 32, threshold: 0.03, range: 55000, hull: 900, size: 3.2, offset: { x: 0, y: -4, z: 4 } }
      ],
      droneBays: 6
    },

    WEAPONS: {
      'SR-1': { name: 'SR-1 导弹', cruise: 105, accel: 1000, range: 42000, damage: 210, rKill: 2, life: 3600, seeker: 0.82 },
      'SR-1M': { name: 'SR-1M 蜂刺', cruise: 88, accel: 1400, range: 18000, damage: 74, rKill: 1, life: 2400, seeker: 0.74 },
      'LR-1': { name: 'LR-1 暗矛', cruise: 120, accel: 1600, range: 120000, damage: 460, rKill: 4, life: 5400, seeker: 0.9 },
      'DECOY': { name: '诱饵弹', cruise: 95, accel: 900, range: 30000, damage: 0, rKill: 3, life: 1800, seeker: 0 },
      // 动能弹：无制导、直线弹道、高初速，靠发射瞬间瞄准，靠动能穿甲
      'RG-1': { name: 'RG-1 轨道炮', cruise: 260, accel: 0, range: 34000, damage: 260, rKill: 2, life: 900, seeker: 0, kinetic: true },
      // 等离子团：飞得慢、可被近防拦截、命中后高热高伤，弱制导
      'PL-1': { name: 'PL-1 等离子团', cruise: 72, accel: 40, range: 18000, damage: 320, rKill: 3, life: 1200, seeker: 0.3, plasma: true }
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
      'RG-1': { lateralAccel: 0, fuse: 420, leadIter: 3, midcourse: false }       // 纯动能，需直接命中
    },

    // 舰级：功率/口径/干湿质量/散热等为物理量，射程与伤害由公式派生
    CLASSES: {
      '长矛级': {
        role: '主力舰', hull: 1600, shield: 450, dryT: 9242, propT: 13200,
        pJetTW: 129.5, accel: 0.0294, dv: 459, sensor: 62000, stealth: 0.30, size: 1.55,
        laser: { powerGW: 10, apertureM: 20, count: 1, threshold: 0.02, range: 26000 },
        pd: { powerGW: 2, apertureM: 8, count: 4, range: 2600 },
        radGW: 1850, radAreaKm2: 1.39, dropletT: 340, boilT: 0.42,
        missiles: [{ type: 'LR-1', count: 14, cooldown: 55 }, { type: 'SR-1', count: 60, cooldown: 16 }, { type: 'RG-1', count: 24, cooldown: 10 }, { type: 'PL-1', count: 10, cooldown: 12 }],
        pointDefense: 0.55, pdRange: 2600,
        droneBay: 6   // 舰载无人机巢：可搭载 6 架无人辅助/攻击艇
      },
      '磐石级': {
        role: '主力舰', hull: 2400, shield: 900, dryT: 14472, propT: 54000,
        pJetTW: 189, accel: 0.0245, dv: 635, sensor: 68000, stealth: 0.18, size: 1.85,
        laser: { powerGW: 10, apertureM: 20, count: 2, threshold: 0.02, range: 26000 },
        pd: { powerGW: 2, apertureM: 8, count: 6, range: 3200 },
        radGW: 2700, radAreaKm2: 2.03, dropletT: 500, boilT: 0.55,
        missiles: [{ type: 'SR-1', count: 100, cooldown: 14 }, { type: 'RG-1', count: 30, cooldown: 11 }, { type: 'PL-1', count: 12, cooldown: 14 }],
        pointDefense: 0.78, pdRange: 3200,
        droneBay: 10  // 磐石级大型无人机母舰：可搭载 10 架
      },
      '剃刀级': {
        role: '护卫舰', hull: 420, shield: 120, dryT: 2100, propT: 3400,
        pJetTW: 42, accel: 0.058, dv: 520, sensor: 42000, stealth: 0.45, size: 0.92,
        laser: { powerGW: 4, apertureM: 10, count: 1, threshold: 0.04, range: 12000 },
        pd: { powerGW: 1, apertureM: 5, count: 2, range: 1800 },
        radGW: 320, radAreaKm2: 0.28, dropletT: 70, boilT: 0.16,
        missiles: [{ type: 'SR-1', count: 24, cooldown: 12 }, { type: 'RG-1', count: 18, cooldown: 9 }, { type: 'PL-1', count: 8, cooldown: 12 }],
        pointDefense: 0.28, pdRange: 1800
      },
      '盾蜂': {
        role: '无人辅助舰', hull: 90, shield: 30, dryT: 500, propT: 320,
        pJetTW: 6, accel: 0.108, dv: 208, sensor: 24000, stealth: 0.20, size: 0.34,
        laser: { powerGW: 1.5, apertureM: 5, count: 1, threshold: 0.09, range: 3200 },
        pd: { powerGW: 1.5, apertureM: 5, count: 1, range: 1500 },
        radGW: 26, radAreaKm2: 0.02, dropletT: 14, boilT: 0.03,
        missiles: [], pointDefense: 0.85, pdRange: 1500
      },
      '刺蜂': {
        role: '无人攻击艇', hull: 70, shield: 0, dryT: 350, propT: 210,
        pJetTW: 4.8, accel: 0.127, dv: 179, sensor: 19000, stealth: 0.55, size: 0.30,
        laser: { powerGW: 1, apertureM: 4, count: 1, threshold: 0.12, range: 2200 },
        pd: { powerGW: 0, apertureM: 0, count: 0, range: 0 },
        radGW: 18, radAreaKm2: 0.015, dropletT: 10, boilT: 0.02,
        missiles: [{ type: 'SR-1M', count: 30, cooldown: 11 }],
        pointDefense: 0, pdRange: 0
      },
      '补给艇': {
        role: '后勤', hull: 600, shield: 150, dryT: 3600, propT: 2600,
        pJetTW: 22, accel: 0.012, dv: 380, sensor: 34000, stealth: 0.10, size: 1.2,
        laser: { powerGW: 0, apertureM: 0, count: 0, threshold: 1, range: 0 },
        pd: { powerGW: 1, apertureM: 4, count: 1, range: 1200 },
        radGW: 120, radAreaKm2: 0.12, dropletT: 60, boilT: 0.12,
        missiles: [], pointDefense: 0.18, pdRange: 1200,
        canTransfer: true, transferRate: 14, transferRange: 9000
      },
      'NPB-160': {
        role: '电子辅助舰', hull: 180, shield: 60, dryT: 430, propT: 260,
        pJetTW: 5, accel: 0.06, dv: 410, sensor: 72000, stealth: 0.25, size: 0.52,
        laser: { powerGW: 0, apertureM: 0, count: 0, threshold: 1, range: 0 },
        pd: { powerGW: 3, apertureM: 6, count: 2, range: 10000 },
        radGW: 40, radAreaKm2: 0.03, dropletT: 20, boilT: 0.04,
        missiles: [], pointDefense: 0.42, pdRange: 10000,
        decoys: 6, neutralBeam: true
      }
    },

    FACTIONS: {
      blue: { name: '矿业承包联盟', short: '联盟', color: 0x8fd6c9 },
      red: { name: '自由劫掠联合体', short: '劫掠者', color: 0xe3a56f }
    },

    TACTICS: {
      blue: { holdRange: 14000, retreatHull: 0.22, stealthApproach: false, focusLowest: true, droneLeash: 26000 },
      red: { holdRange: 22000, retreatHull: 0.30, stealthApproach: true, splitForce: true, droneLeash: 30000 }
    }
  };

  global.CONFIG = CONFIG;
})(window);
