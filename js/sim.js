/* 推演核心：确定性种子 + 物理派生 + 感知状态机 + 连续碰撞 + 导演相位 */
(function (global) {
  'use strict';

  function v(x, y, z) { return { x: x || 0, y: y || 0, z: z || 0 }; }
  function add(a, b) { return v(a.x + b.x, a.y + b.y, a.z + b.z); }
  function sub(a, b) { return v(a.x - b.x, a.y - b.y, a.z - b.z); }
  function mul(a, s) { return v(a.x * s, a.y * s, a.z * s); }
  function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  function len(a) { return Math.sqrt(dot(a, a)); }
  function dist(a, b) { return len(sub(a, b)); }
  function norm(a) { var m = len(a) || 1; return mul(a, 1 / m); }
  // 球面插值（slerp）：让舰艏 / 导弹沿最短弧平滑转向。
  // 旧写法 lerpDir = norm(a + (b-a)*t) 在 a、b 接近反向（180°掉头）时，
  // t≈0.5 处 a+(b-a)*t 模长趋近 0，norm 的 ||1 兜底返回零向量，舰艏瞬间"消失"再跳变，
  // 掉头时舰体抽动。slerp 沿大圆匀速转，彻底避免这个方向归零 bug。
  function lerpDir(a, b, t) {
    var dotAB = clamp(dot(a, b), -1, 1);
    var ang = Math.acos(dotAB);
    if (ang < 1e-6) return { x: a.x, y: a.y, z: a.z };
    var sinA = Math.sin(ang);
    // 只有「接近反向掉头（ang≈π）」才需要半圆插值兜底。
    // 旧判据写成 sinA < 1e-4 会把 ang≈0（已经对准目标）也误判成掉头，
    // 导致舰船 / 导弹每次对准 desired 就瞬间翻转 180° 再转回来，形成永久原地打转。
    if (ang > Math.PI - 1e-3) {
      // 半圆掉头的旋转平面：航向在水平面内时，绕竖直轴在 XZ 平面内掉头，
      // 避免旧写法把 perp 取成竖直向量、舰船在掉头途中翻成 90° 倒扣再转回来。
      var perp;
      var axz = Math.sqrt(a.x * a.x + a.z * a.z);
      if (axz > 0.1) {
        perp = { x: -a.z / axz, y: 0, z: a.x / axz };
      } else {
        var ref = Math.abs(a.x) < 0.9 ? v(1, 0, 0) : v(0, 1, 0);
        perp = norm(cross(a, ref));
        if (len(perp) < 0.5) perp = norm(cross(a, v(0, 0, 1)));
      }
      var c = Math.cos(t * Math.PI), s2 = Math.sin(t * Math.PI);
      return norm(v(a.x * c + perp.x * s2, a.y * c + perp.y * s2, a.z * c + perp.z * s2));
    }
    var k0 = Math.sin((1 - t) * ang) / sinA;
    var k1 = Math.sin(t * ang) / sinA;
    return norm(v(a.x * k0 + b.x * k1, a.y * k0 + b.y * k1, a.z * k0 + b.z * k1));
  }
  function cross(a, b) {
    return v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  }
  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function distSegPoint(a, b, p) {
    var ab = sub(b, a), ap = sub(p, a);
    var l2 = dot(ab, ab);
    var t = l2 < 1e-9 ? 0 : clamp(dot(ap, ab) / l2, 0, 1);
    return len(sub(add(a, mul(ab, t)), p));
  }

  // xorshift32：可复现随机源，同一 SEED 得到同一局推演
  function makeRng(seed) {
    var s = seed >>> 0 || 1;
    return function () {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  }

  var seq = 0;

  function Ship(cls, side, pos, name) {
    var c = CONFIG.CLASSES[cls];
    this.numId = ++seq;              // 数值 ID：渲染层派生喷流/粒子 seed 用，避免字符串相乘得 NaN
    this.id = 's' + this.numId;
    this.name = name;
    this.cls = cls;
    this.side = side;
    this.pos = v(pos.x, pos.y, pos.z);
    this.vel = v(0, 0, 0);
    this.heading = v(-1, 0, 0);
    this.desired = v(-1, 0, 0);
    this.throttle = 0;
    this.maxHull = c.hull;
    this.hull = c.hull;
    this.maxShield = c.shield;
    this.shield = c.shield;
    this.maxFuel = c.propT;
    this.fuel = c.propT;
    this.maxHeat = 100;
    this.heat = 18;
    this.coolant = c.dropletT;
    this.maxCoolant = c.dropletT;
    this.sensor = c.sensor;
    this.stealth = c.stealth;
    this.size = c.size;
    this.pointDefense = c.pointDefense;
    this.pdRange = c.pdRange;
    // 当前挂载表：初始来自舰级配置，「军械补给」可通过 equipWeapon() 动态追加新武器
    this.loadout = c.missiles.map(function (m) { return { type: m.type, count: m.count, cooldown: m.cooldown }; });
    this.stock = {};
    this.cooldown = {};
    this.loadout.forEach(function (m) { this.stock[m.type] = m.count; this.cooldown[m.type] = 0; }, this);
    this.decoysLeft = c.decoys || 0;
    this.decoyCooldown = 0;
    this.alive = true;
    this.state = '待命';
    this.targetId = null;
    // 玩家战术指令：AUTO 默认走 AI；FOCUS/HOLDFIRE/CHARGE/HOLD/WITHDRAW 覆盖决策
    this.order = 'AUTO';
    this.orderTargetId = null;
    this.partnerId = null;
    this.fireIntent = false;
    this.trail = [];
    this.history = [];
    // 感知状态机
    this.detectedByEnemy = false;
    this.detectTimer = 0;
    this.exposed = false;
    this.exposeTimer = 0;
    this.occluded = false;
    this.stealthPhase = 'COLD';
    /* ---- 子系统模型（照参考作品 qm/Xm 的分层结构）----
       参考作品把一次命中按部位分到艏甲/核心/散热翼/红外/喷嘴/燃料罐，
       再由 qm() 折算出功率上限 powerCap 与推力上限 thrustCap，失能则 crippled。
       这里用当前 sim 已有的舰级物理量等价实现：hull 仍是主血条，子系统作为
       「命中部位 → 战术折减」层，只有严重受损才明显影响战斗，守住既有平衡。 */
    this.bowHp = 1;            // 艏甲：击穿后核心伤害放大
    this.coreHp = 1;           // 核心：hull 的镜像读数（归零=解体），供分层显示
    this.radHp = 1;            // 散热翼：驱动散热与功率上限
    this.nozzleHp = 1;         // 喷嘴：驱动推力上限与姿态执行权限
    // 与 ship-viewer 建模 v2 的 4~6 个环绕喷嘴一致：大型舰 6（前2/后2/侧2），护航舰 4（前2/后2）
    this.nozzleCount = c.size >= 0.45 ? 6 : 4;
    this.nozzleGroups = { fore: 2, aft: 2, mid: this.nozzleCount === 6 ? 2 : 0 };
    this.attitudeAuthority = 1; // 喷嘴姿态执行权限（0~1），由 updateSubsystems 折算
    this.maneuver = { state: '待命', nozzleGroup: null, align: 1, slewing: false, lastReject: null };
    this.irHp = 1;             // 红外火控窗：致盲后火控精度下降
    this.irBlinded = false;    // 红外致盲标志
    this.powerCap = 1;         // 功率上限（qm 折算）
    this.thrustCap = 1;        // 推力上限（qm 折算）
    this.crippled = false;     // 失能：多子系统失效
    this.hits = [];            // 最近命中记录（参考作品 hits，供 xray 事件用）
    this.bowBreached = false;  // 艏甲是否已击穿
    this.radMelted = 0;        // 熔断的散热翼数（0~4，参考作品 radBoom）
    this.weaponDisabled = false; // 散热翼全毁 → 主激光哑火（参考 radAlive=0 → 无功率供武器）
    // 记账量：点蚀/辐照/废热，其中废热点蚀现在真正参与物理（见 updateShip / damage）
    this.ablationMm = 0;       // 累积船体点蚀深度（mm）
    this.irrad = 0;            // 最近一次受照光强（GW/m²）
    this.irradAt = -1e9;       // 受照时刻
    this.weaponHeatGW = 0;     // 本舰开火废热功率（GW）
    this.weaponHeatAccum = 0;  // 废热累积（驱动额外热负荷）
    // 舰载主激光实例副本：默认取舰级配置，「军械补给」可经 equipLaser() 换装而不改全局 CLASSES
    this.laser = c.laser ? { powerGW: c.laser.powerGW, apertureM: c.laser.apertureM, count: c.laser.count, threshold: c.laser.threshold, range: c.laser.range } : null;
    this.laserName = '标准主激光';
    this.laserSpecKey = null;
    this.laserOverheated = false;
    this.laserLockUntil = 0;
    this.laserAlive = this.laser ? this.laser.count : 0;
    this.pdCharge = 1;
    this.transferMode = 'NONE';
    this.transferDone = false;
    // 舰载护航舰机库：主力舰挂载护航舰，可放可收可损（参考 droneAir/Docked/Lost）
    this.droneBay = (c.droneBay || 0);
    this.droneDocked = 0;      // 当前在役载机数（assignDrones 关联后填充）
    this.droneLaunched = 0;    // 累计释放数
    this.droneLost = 0;        // 累计损失数
  }

  function Simulation(seed) {
    this.seed = seed == null ? CONFIG.SEED : seed;
    this.reset();
  }

  Simulation.prototype.reset = function () {
    seq = 0;
    this.rng = makeRng(this.seed);
    this.time = 0;
    this.finished = false;
    this.result = null;
    this.events = [];
    this.ships = [];
    this.missiles = [];
    this.decoys = [];
    this.debris = [];
    // 命中闪光与近防拦截闪光：只做表现层，供渲染消费
    this.sparks = [];
    this.transferLogAt = 0;
    // 旗舰主炮手动控制（光矛手控模式）：光束终点由 js/laser-control.js 每帧写入，供渲染层画光束
    this.manualBeam = null;
    this.stats = {
      launches: 0, hits: 0, missileDamage: 0, turretDamage: 0, laserDamage: 0,
      pumps: 0, pumpTonnes: 0, overheat: 0, boilDry: 0, baseDamage: 0,
      killsTurret: 0, killsMissile: 0, killsLaser: 0, decoys: 0,
      turretsKilled: 0, suppressionVolleys: 0,
      // 弹药损耗归因：命中率上不去时，先分清是"被拦/射程不够/目标先死/脱靶"哪一种
      mIntercepted: 0, mExpired: 0, mTargetLost: 0, mFlewOut: 0, mHitDecoy: 0,
      // 新增武器 EM-1 电磁脉冲雷的独立统计：空爆次数 / 波及舰数 / 额外剥离护盾
      empBursts: 0, empHits: 0, empShield: 0,
      minMissRange: {}
    };
    var b = CONFIG.BASE;
    // 每座主炮组作为独立可毁伤目标，带自己的血量与位置
    var turrets = b.turrets.map(function (t, i) {
      return {
        id: 't' + i, name: t.name, pos: add(v(0, 0, 0), t.offset), size: t.size,
        powerGW: t.powerGW, apertureM: t.apertureM, threshold: t.threshold, range: t.range,
        hull: t.hull, maxHull: t.hull, alive: true, side: 'blue', kind: 'turret'
      };
    });
    this.base = { id: 'base', name: b.name, pos: v(0, 0, 0), hull: b.hull, maxHull: b.hull, alive: true, turrets: turrets, deployed: 0, droneBays: b.droneBays, laserCharge: 0, occluded: false };
    // 导演相位
    this.director = {
      phase: 0, ignited: false, detected: false, suppressing: false, suppressed: false,
      suppressAt: 0, lastVolley: 0, lr1Fired: false, strike: false, peeled: false, braking: false
    };
    this.spawnFleets();
    this.log('info', '推演初始化 · 种子 ' + this.seed + ' · ' + CONFIG.FACTIONS.red.name + ' 自外缘冷漂接近 ' + b.name);
  };

  Simulation.prototype.rand = function (a, b) {
    var r = this.rng();
    if (a === undefined) return r;
    if (b === undefined) return r * a;
    return a + r * (b - a);
  };

  Simulation.prototype.spawnFleets = function () {
    var self = this;
    function put(cls, side, x, y, z, name) {
      var s = new Ship(cls, side, v(x, y, z), name);
      s.vel = v(side === 'red' ? 26 : -4, 0, 0);
      // 机头必须与初速同向：红方沿 +X 冲向旗舰，蓝方沿 -X 面向来敌。
      // 否则开局舰船会「倒着飞」——引擎在前、舰艏在后。
      s.heading = norm(v(side === 'red' ? 1 : -1, 0, 0));
      s.desired = v(s.heading.x, s.heading.y, s.heading.z);
      self.ships.push(s);
    }
    // 赤潮劫掠舰队：全主力舰编队，无旗舰、无无人艇
    put('长矛级', 'red', -119000, 5200, 16000, '长矛-01');
    put('长矛级', 'red', -121500, 7600, -12500, '长矛-02');
    put('长矛级', 'red', -124000, -2000, 2000, '长矛-03');
    put('剃刀级', 'red', -114000, 11000, 22000, '剃刀-11');
    put('剃刀级', 'red', -116000, 2000, -21000, '剃刀-12');
    put('剃刀级', 'red', -110500, -3000, 4000, '剃刀-13');
    put('剃刀级', 'red', -112500, 9000, -6000, '剃刀-14');
    put('剃刀级', 'red', -113500, -8000, 14000, '剃刀-15');
    put('剃刀级', 'red', -117000, 3000, -16000, '剃刀-16');
    put('补给艇', 'red', -132000, -1500, 3000, '游隼补给艇');
    put('NPB-160', 'red', -127000, 8000, -5000, '劫掠电子舰');
    // 星海联合舰队：旗舰「光矛-Ⅶ」坐镇，主力舰与护卫舰列阵对射
    // 初始位置全部避让旗舰舰体（旗舰长 ≈ 22,200 km，沿 X 轴占 ±11,100 km）并保持舰间距
    put('磐石级', 'blue', -17000, 2000, 9000, '磐石-01');
    put('长矛级', 'blue', -22000, 6400, -2000, '长矛-21');
    put('长矛级', 'blue', -24000, -4600, 2400, '长矛-22');
    put('剃刀级', 'blue', -28000, 6800, 12000, '剃刀-01');
    put('剃刀级', 'blue', -27000, -5200, -9000, '剃刀-02');
    put('剃刀级', 'blue', -21000, 1800, -14000, '剃刀-03');
    put('剃刀级', 'blue', -25000, -1800, 16000, '剃刀-04');
    put('补给艇', 'blue', 15000, -6000, 12000, '联合补给艇');
    put('NPB-160', 'blue', -17000, 9200, -6000, 'NPB-160 丙');
    put('NPB-160', 'blue', -13000, -8000, -4200, 'NPB-160 丁');
    // 机库关联保留（droneBays=0 时为空操作），不再有无人艇
    this.assignDrones();
  };

  /* 统一增援入口：游戏层呼叫增援 / 关卡追加兵力都走这里。
     舰艏与初速同向（与 spawnFleets 的 put 一致），避免「倒着飞」。 */
  Simulation.prototype.spawnShip = function (cls, side, pos, name) {
    var p = pos || { x: 0, y: 0, z: 0 };
    var s = new Ship(cls, side, v(p.x, p.y, p.z), name);
    if (!name) s.name = cls + '-' + s.numId;
    s.vel = v(side === 'red' ? 26 : -4, 0, 0);
    s.heading = norm(v(side === 'red' ? 1 : -1, 0, 0));
    s.desired = v(s.heading.x, s.heading.y, s.heading.z);
    this.ships.push(s);
    this.assignDrones();
    return s;
  };

  /* 机库关联：把护航舰挂到同阵营最近的主力舰名下（参考 droneDocked/droneAir/droneLost）。
     不改 AI 与机动，仅建立归属关系供遥测与战损统计使用。 */
  Simulation.prototype.assignDrones = function () {
    var self = this;
    var isDrone = function (s) { return s.cls === '盾蜂' || s.cls === '刺蜂'; };
    var isCarrier = function (s) { return s.cls === '长矛级' || s.cls === '磐石级'; };
    this.ships.filter(function (s) { return isDrone(s); }).forEach(function (d) {
      var best = null, bestD = Infinity;
      self.ships.forEach(function (m) {
        if (!isCarrier(m) || m.side !== d.side) return;
        var dd = dist(d.pos, m.pos);
        if (dd < bestD) { best = m; bestD = dd; }
      });
      if (best && best.droneDocked < best.droneBay) {
        d.carrierId = best.id;
        best.droneDocked++;
        best.droneLaunched++;   // 开局已释放，计入在役
      }
    });
  };

  Simulation.prototype.log = function (type, text) {
    // 照参考作品：日志按阵营着色。从文本开头匹配已知舰名推断阵营，
    // 不改任何 log() 调用点；匹配不到（导演相位等）则不着色。
    var side = null, nameLen = 0;
    for (var i = 0; i < this.ships.length; i++) {
      var s = this.ships[i];
      if (s.name && text.indexOf(s.name) === 0) { side = s.side; nameLen = s.name.length; break; }
    }
    this.events.push({ time: this.time, type: type, text: text, side: side, nameLen: nameLen });
    if (this.events.length > 500) this.events.shift();
  };

  // 玩家下达战术指令。只对己方（blue）存活舰生效，避免误操作敌方单位。
  // FOCUS 需要指定一个存活敌对目标；其余模式不需要目标。
  Simulation.prototype.issueOrder = function (id, order, targetId) {
    var ship = this.getTarget(id);
    if (!ship || !ship.alive || ship.side !== 'blue') return false;
    var MODES = ['AUTO', 'FOCUS', 'HOLDFIRE', 'CHARGE', 'HOLD', 'WITHDRAW'];
    if (MODES.indexOf(order) < 0) return false;
    ship.order = order;
    ship.orderTargetId = null;
    if (order === 'FOCUS') {
      var t = this.getTarget(targetId);
      if (!t || !t.alive || t.side === ship.side) { ship.order = 'AUTO'; return false; }
      ship.orderTargetId = t.id;
    }
    // 撤退是一次性意图：撤回 AUTO / 重新接敌需玩家再下令，这里不自动复位
    var LABEL = {
      AUTO: '自由交战', FOCUS: '集火 ' + (this.getTarget(ship.orderTargetId) || {}).name,
      HOLDFIRE: '停火待机', CHARGE: '突击接敌', HOLD: '据守牵制', WITHDRAW: '脱离战场'
    };
    this.log('order', ship.name + ' 受令：' + LABEL[order]);
    return true;
  };

  Simulation.prototype.getTarget = function (id) {
    if (id === 'base') return this.base;
    if (id && id[0] === 'd') return this.decoys.find(function (d) { return d.id === id; }) || null;
    if (id && id[0] === 't') return this.base.turrets.find(function (t) { return t.id === id && t.alive; }) || null;
    return this.ships.find(function (s) { return s.id === id; }) || null;
  };

  Simulation.prototype.aliveTurrets = function () {
    return this.base.turrets.filter(function (t) { return t.alive; });
  };

  // 感知：距离 + 隐身相位 + 暴露历史 + 遮挡；需要持续照射 detectDelay 才确认
  Simulation.prototype.sense = function (observer, target) {
    if (!target || !target.alive || target === observer) return false;
    var sensor = observer.sensor || 40000;
    var stealth = target.stealth * (target.stealthPhase === 'COLD' ? 1.45 : target.stealthPhase === 'BURN' ? 0.45 : 1);
    var heatSig = (target.heat / 100) * 0.12 * sensor;
    var range = sensor * (1 - stealth * 0.82) + heatSig;
    if (dist(observer.pos, target.pos) > range) return false;
    // 小行星遮挡：观察者在旗舰背面且目标在另一侧
    if (this.isOccluded(observer.pos, target.pos)) return false;
    var key = observer.id + '>' + target.id;
    this.detectMap = this.detectMap || {};
    this.detectMap[key] = (this.detectMap[key] || 0) + CONFIG.TICK;
    return this.detectMap[key] >= CONFIG.DIRECTOR.detectDelay;
  };

  Simulation.prototype.isOccluded = function (a, b) {
    var R = CONFIG.BASE.radiusKm;
    return distSegPoint(a, b, this.base.pos) < R && Math.min(dist(a, this.base.pos), dist(b, this.base.pos)) > R;
  };

  Simulation.prototype.detectedEnemies = function (ship) {
    var self = this;
    return this.ships.filter(function (s) {
      return s.alive && s.side !== ship.side && self.sense(ship, s);
    });
  };

  /* 子系统折算（照参考作品 qm）：由散热翼/喷嘴/艏甲/核心状态算出功率上限、
     推力上限与失能标志。只在子系统明显受损时才产生折减，健康时恒为 1，守住基线。 */
  Simulation.prototype.updateSubsystems = function (s) {
    // 散热能力：散热翼越完整、工质越足，功率上限越高（参考 powerCap = radAlive×液滴×过热）
    var coolFrac = s.maxCoolant > 0 ? s.coolant / s.maxCoolant : 1;
    // 散热翼全毁 → 无功率供主激光：武器哑火（用户要求 / 参考作品 radAlive=0 → powerCap 归零）。
    // 散热翼尚存时沿用温和降额 0.6+0.4*radHp，避免工质见底把战斗拖成持久战。
    s.weaponDisabled = s.radHp <= 0;
    var radFactor = s.weaponDisabled ? 0 : (0.6 + 0.4 * s.radHp);
    var coolantFactor = coolFrac < 0.12 ? 0.8 : 1;         // 工质见底轻降额（原本不耦合，别太狠）
    var heatFactor = s.heat >= 97 ? 0.75 : 1;              // 仅真正失超时降额，避免热-功率螺旋
    s.powerCap = s.weaponDisabled ? 0 : clamp(radFactor * coolantFactor * heatFactor, 0.4, 1);
    // 推力：核热推进推力主要受喷嘴/桁架限制，与武器功率解耦（避免工质见底→追不上→战斗拖长）
    var thrustFromNozzle = 0.3 + 0.7 * s.nozzleHp;         // nozzleHp 0→仍留 30%（非全断）
    s.thrustCap = clamp(thrustFromNozzle, 0, 1);
    if (s.nozzleHp <= 0) s.thrustCap = 0;
    // 姿态执行权限：喷嘴子系统越完整，舰艏转向与状态切换的授权越高
    s.attitudeAuthority = s.nozzleHp <= 0 ? 0 : clamp(0.35 + 0.65 * s.nozzleHp, 0, 1);
    // 失能：核心严重受损 + 艏甲击穿 + 散热翼熔断过半（参考 crippled 判据）
    s.crippled = s.coreHp < 0.15 && s.bowBreached && s.radHp < 0.4;
    // 核心读数跟随 hull（镜像），不额外扣血——避免二次扣血破坏平衡
    s.coreHp = clamp(s.hull / s.maxHull, 0, 1);
  };

  /* 部位判定（照参考作品 Xm 的思路）：激光命中时按入射方向与舰艏夹角选部位。
     从正面来 → 艏甲吸收；从侧后来 → 侧舷/散热翼/喷嘴更容易被打中。
     不改总伤害量，只决定伤害在子系统上的分摊与战术效应。 */
  Simulation.prototype.hitPart = function (target, sourcePos) {
    if (!sourcePos || !target.pos || target.kind === 'turret') return 'hull';
    var to = norm(sub(sourcePos, target.pos));             // 目标→来源方向
    var hd = target.heading || v(-1, 0, 0);
    var front = dot(to, hd);                               // +1 正面，-1 背面
    var roll = this.rand(0, 1);
    if (front > 0.55) return roll < 0.62 ? 'bow' : (roll < 0.82 ? 'ir' : 'hull');
    if (front < -0.55) return roll < 0.55 ? 'nozzle' : (roll < 0.8 ? 'rad' : 'hull');
    return roll < 0.45 ? 'rad' : (roll < 0.7 ? 'hull' : 'bow');
  };

  /* 子系统损伤分摊：总伤害 amount 不变，按命中部位给子系统记伤并触发战术效应。 */
  Simulation.prototype.applyPartDamage = function (target, amount, kind, sourcePos) {
    if (!target.heading || target.kind === 'turret') return;
    // 激光与导弹都按入射方位判定部位（参考作品各类命中均分部位）。
    // 主炮组伤害也计入，但幅度小一些。
    var part = this.hitPart(target, sourcePos);
    var scale = 1 / Math.max(1, target.maxHull);
    var mag = kind === 'missile' ? 2.2 : (kind === 'turret' ? 1.2 : 1.6);
    if (part === 'bow') {
      var before = target.bowHp;
      target.bowHp = Math.max(0, target.bowHp - amount * scale * mag * 0.9);
      if (before > 0 && target.bowHp <= 0) {
        target.bowBreached = true;
        this.log('warn', target.name + ' 艏甲重甲锥被烧穿，核心结构暴露');
      }
    } else if (part === 'rad') {
      target.radHp = Math.max(0, target.radHp - amount * scale * mag * 1.4);
      if (target.radHp < 0.5 && target.radMelted < 1) {
        target.radMelted = 1;
        this.log('warn', target.name + ' 散热翼受损，散热与功率上限下降');
      }
      if (target.radHp <= 0 && target.radMelted < 4) {
        target.radMelted = 4;
        target.weaponDisabled = true;
        this.log('warn', target.name + ' 散热翼总管全部熔断，主激光哑火（无法散热→反应堆降停）');
      }
    } else if (part === 'nozzle') {
      target.nozzleHp = Math.max(0, target.nozzleHp - amount * scale * mag * 1.6);
      if (target.nozzleHp <= 0 && !target.nozzleQuenched) {
        target.nozzleQuenched = true;
        this.log('warn', target.name + ' 主推喷嘴熔毁，推力丧失');
      }
    } else if (part === 'ir') {
      target.irHp = Math.max(0, target.irHp - amount * scale * mag * 2.2);
      if (target.irHp <= 0 && !target.irBlinded) {
        target.irBlinded = true;
        this.log('warn', target.name + ' 红外火控窗被照瞎，命中精度下降');
      }
    }
    target.hits.push({ t: this.time, part: part });
    if (target.hits.length > 12) target.hits.shift();
  };

  Simulation.prototype.damage = function (target, amount, sourceName, kind, sourcePos) {
    if (!target || !target.alive) return;
    // 命中闪光：只记录较大命中，激光的持续小伤害靠光束本身表现
    if (amount >= 18 && this.sparks.length < 90 && target.pos) {
      this.sparks.push({
        x: target.pos.x, y: target.pos.y, z: target.pos.z,
        side: target.side, shield: target.shield > 0, kind: kind,
        life: 1, r: Math.min(2.4, 0.6 + amount / 260)
      });
    }
    // 主炮组是独立目标：直接扣自身血量，命中即计入导弹伤害
    if (target.kind === 'turret') {
      target.hull -= amount;
      if (kind === 'missile') this.stats.missileDamage += amount;
      else if (kind === 'laser') this.stats.laserDamage += amount;
      if (target.hull <= 0) {
        target.hull = 0;
        target.alive = false;
        this.stats.turretsKilled++;
        this.log('kill', target.name + ' 被摧毁，激光火力永久失能（' + sourceName + '）');
      } else if (target.hull < target.maxHull * 0.4 && !target.criticalLogged) {
        target.criticalLogged = true;
        this.log('warn', target.name + ' 主镜阵受损，输出功率下降');
      }
      return;
    }
    var left = amount;
    if (target.shield > 0) {
      var absorbed = Math.min(target.shield, left * 0.72);
      target.shield -= absorbed;
      left -= absorbed;
    }
    // 艏甲先吸收，击穿后才伤及核心（原有的核心暴露效应，守基线不动）
    if (target.bowHp > 0 && kind === 'laser') {
      var armor = target.cls === '长矛级' || target.cls === '磐石级' ? 8 : 2;
      var toBow = left * 0.94;
      target.bowHp = Math.max(0, target.bowHp - toBow / (target.maxHull * armor));
      if (target.bowHp <= 0) {
        target.bowBreached = true;
        this.log('warn', target.name + ' 艏甲被烧穿，核心结构暴露');
      }
      left -= toBow;
    }
    // 新子系统分摊：按命中部位给散热翼/喷嘴/红外记伤，触发战术效应（不改总伤害量）
    if (target.heading) this.applyPartDamage(target, amount, kind, sourcePos);
    target.hull -= left;
    if (kind === 'missile') this.stats.missileDamage += amount;
    else if (kind === 'turret') this.stats.turretDamage += amount;
    else if (kind === 'laser') this.stats.laserDamage += amount;
    if (target === this.base) this.stats.baseDamage += amount;
    if (target.hull <= 0) {
      target.hull = 0;
      target.alive = false;
      this.debris.push({ id: 'x' + (++seq), pos: v(target.pos.x, target.pos.y, target.pos.z), side: target.side, size: target.size || 1.2, life: 600 });
      if (kind === 'turret') this.stats.killsTurret++;
      else if (kind === 'missile') this.stats.killsMissile++;
      else if (kind === 'laser') this.stats.killsLaser++;
      // 母舰解体：在役载机失联，记为损失（参考 droneLost）
      if (target.droneDocked > 0) {
        target.droneLost += target.droneDocked;
        target.droneDocked = 0;
      }
      // 护航舰自身被击毁：从其母舰在役载机里扣除
      if (target.carrierId) {
        var carrier = this.getTarget(target.carrierId);
        if (carrier && carrier.droneDocked > 0) {
          carrier.droneDocked--;
          carrier.droneLost++;
        }
      }
      this.log('kill', target.name + ' 结构解体（' + sourceName + '）');
    }
  };

  /* 新增武器 EM-1 电磁脉冲雷空爆：
     以命中点为中心，对 blastRadius 内所有敌方舰艇造成递减效果：
       1) 额外剥离护盾（shieldStrip × 衰减，不吃 damage() 的 72% 护盾吸收公式）
       2) 基础毁伤（damage × 衰减，仍走 damage() 正常管道）
       3) 电磁压制：empUntil 之前激光输出 ×0.75（updateShip 火控精度折减）
     主目标吃 100%，波及目标按距离从 100% 线性衰减到 40%。 */
  Simulation.prototype.empBurst = function (target, m) {
    var W = CONFIG.WEAPONS[m.type] || {};
    var radius = W.blastRadius || 6000;
    var duration = W.empDuration || 30;
    var stripBase = W.shieldStrip || 0;
    var dmgBase = W.damage || 0;
    var affected = 0, shieldTotal = 0;
    for (var i = 0; i < this.ships.length; i++) {
      var s = this.ships[i];
      if (!s.alive || s.side === m.side || s.kind === 'turret') continue;
      var d = dist(s.pos, target.pos);
      if (s !== target && d > radius) continue;
      var falloff = s === target ? 1 : Math.max(0.4, 1 - (d / radius) * 0.6);

      // 额外护盾剥离（EMP 特性）
      if (s.shield > 0 && stripBase > 0) {
        var sd = Math.min(s.shield, stripBase * falloff);
        s.shield -= sd;
        shieldTotal += sd;
      }
      // 基础毁伤走正常伤害管道（可触发子系统损伤与击毁日志）
      if (dmgBase > 0) this.damage(s, dmgBase * falloff, m.ownerName + '·电磁脉冲', 'missile', m.pos);
      if (s.alive) {
        s.empUntil = Math.max(s.empUntil || 0, this.time + duration);
        affected++;
      }
      // 表现：护盾命中用扩散环，无护盾用普通命中闪光
      if (this.sparks.length < 90) {
        this.sparks.push({
          x: s.pos.x, y: s.pos.y, z: s.pos.z, side: s.side,
          shield: s.shield > 0, kind: 'missile', life: 1, r: Math.min(2.4, 0.8 + falloff)
        });
      }
    }
    this.stats.empBursts++;
    this.stats.empHits += affected;
    this.stats.empShield += shieldTotal;
    if (affected > 0) {
      this.log('warn', m.name + ' 空爆：' + affected + ' 艘敌舰护盾紊乱，火控受扰 ' + Math.round(duration) + ' 秒');
    }
  };

  /* 装备/补给新武器：写入舰艇挂载表并补充库存（军械补给技能与外部装备入口共用）。
     返回实际新增枚数；超过单舰上限返回 0。 */
  Simulation.prototype.equipWeapon = function (ship, type, count, cooldown) {
    var w = CONFIG.WEAPONS[type];
    if (!ship || !ship.alive || !w) return 0;
    if (!ship.loadout) {
      ship.loadout = CONFIG.CLASSES[ship.cls].missiles.map(function (m) { return { type: m.type, count: m.count, cooldown: m.cooldown }; });
    }
    var have = ship.stock[type] || 0;
    var cap = w.maxStock || 99;
    var add = Math.min(count || 1, Math.max(0, cap - have));
    if (add <= 0) return 0;
    var spec = null;
    for (var i = 0; i < ship.loadout.length; i++) if (ship.loadout[i].type === type) spec = ship.loadout[i];
    if (!spec) {
      spec = { type: type, count: add, cooldown: cooldown || w.cooldown || 12 };
      // 新武器排在近程收尾弹（RG-1 / PL-1）之前，保证 AI 在中距就会使用
      var at = -1;
      for (var j = 0; j < ship.loadout.length; j++) {
        if (ship.loadout[j].type === 'RG-1' || ship.loadout[j].type === 'PL-1') { at = j; break; }
      }
      if (at >= 0) ship.loadout.splice(at, 0, spec); else ship.loadout.push(spec);
    } else {
      spec.count += add;
      if (cooldown) spec.cooldown = Math.min(spec.cooldown, cooldown);
    }
    ship.stock[type] = have + add;
    if (ship.cooldown[type] == null) ship.cooldown[type] = 0;
    return add;
  };

  /* 换装舰载主激光：只写入该舰的 laser 副本，不修改全局 CLASSES，也不影响其他舰。
     返回 true 表示换装成功；同一型号重复换装不重复扣费（由调用方判断）。 */
  Simulation.prototype.equipLaser = function (ship, type) {
    var spec = CONFIG.LASER_WEAPONS && CONFIG.LASER_WEAPONS[type];
    if (!ship || !ship.alive || !spec) return false;
    ship.laser = {
      powerGW: spec.powerGW, apertureM: spec.apertureM, count: spec.count,
      threshold: spec.threshold, range: spec.range,
      heatPerSec: spec.heatPerSec, overheatAt: spec.overheatAt, unlockHeat: spec.unlockHeat, lockTime: spec.lockTime
    };
    ship.laserName = spec.name;
    ship.laserSpecKey = type;
    ship.laserAlive = spec.count;
    ship.laserOverheated = false;
    ship.laserLockUntil = 0;
    ship.heat = Math.min(ship.heat || 0, (spec.unlockHeat != null ? spec.unlockHeat : 45) - 1);
    this.log('order', ship.name + ' 换装 ' + spec.name + '（' + spec.powerGW + ' GW · ' + spec.range + ' km）');
    return true;
  };

  Simulation.prototype.launchMissile = function (ship, target, type) {
    var w = CONFIG.WEAPONS[type];
    // 导演相位：饱和突击时按比例混编诱饵弹
    var isDecoy = type === 'DECOY';
    // 发射前先解出前置量并对准目标：真实火控是"瞄准了再打"。
    // 旧写法让有制导的弹沿舰艏朝向出筒，而舰艏此刻可能正对着制动方向，
    // 导弹要先花两百秒掉头，等它转过来时目标早跑出杀伤半径了。
    var tv = target.vel || v(0, 0, 0);
    var ttg = this.timeToGo(ship.pos, target.pos, tv, w.cruise, (CONFIG.GUID[type] || {}).leadIter || 4);
    var aim = v(target.pos.x + tv.x * ttg, target.pos.y + tv.y * ttg, target.pos.z + tv.z * ttg);
    var m = {
      id: 'm' + (++seq), side: ship.side, ownerId: ship.id, ownerName: ship.name, targetId: target.id,
      pos: v(ship.pos.x, ship.pos.y, ship.pos.z),
      vel: v(ship.vel.x, ship.vel.y, ship.vel.z),
      heading: norm(sub(aim, ship.pos)),
      speed: w.cruise, speedBoost: w.cruise * 1.6, accel: w.accel, range: w.range, damage: w.damage,
      rKill: w.rKill, seeker: w.seeker, age: 0, alive: true, name: w.name, decoy: isDecoy,
      type: type, kinetic: !!w.kinetic, plasma: !!w.plasma,
      // EM-1：空爆范围 / 额外护盾剥离 / 电磁压制时长
      emp: !!w.emp, blastRadius: w.blastRadius || 0, shieldStrip: w.shieldStrip || 0, empDuration: w.empDuration || 0
    };
    this.missiles.push(m);
    ship.stock[type]--;
    var list = ship.loadout || CONFIG.CLASSES[ship.cls].missiles;
    var spec = list.find(function (x) { return x.type === type; });
    ship.cooldown[type] = spec ? spec.cooldown : (w.cooldown || 8);
    ship.heat = Math.min(100, ship.heat + 5);
    ship.exposed = true;
    if (!isDecoy) this.stats.launches++;
    if (type === 'LR-1') this.log('hit', ship.name + ' 发射远程导弹 ' + w.name + ' 直扑 ' + (target.name || target));
  };

  Simulation.prototype.spawnDecoy = function (ship) {
    if (ship.decoysLeft <= 0 || ship.decoyCooldown > 0) return;
    ship.decoysLeft--;
    ship.decoyCooldown = 90;
    var d = { id: 'd' + (++seq), side: ship.side, pos: v(ship.pos.x + this.rand(-900, 900), ship.pos.y + this.rand(-400, 400), ship.pos.z + this.rand(-900, 900)), life: 420, alive: true, name: '诱饵云' };
    this.decoys.push(d);
    this.stats.decoys++;
    this.log('info', ship.name + ' 释放诱饵云');
  };

  // 远距压制齐射：由长矛级在主炮组射程外，对仍存活的主炮组逐一分配 LR-1
  Simulation.prototype.fireSuppressionVolley = function () {
    var D = CONFIG.DIRECTOR;
    // 压制阶段必须给主攻留弹。之前不设限，四轮齐射把 28 枚 LR-1 全部打在主炮组上，
    // 等进入主攻相位时攻方已无远程火力，旗舰受创归零、六小时只能对峙收场。
    var attackers = this.ships.filter(function (s) {
      return s.alive && s.side === 'red' && s.cls === '长矛级' && s.stock['LR-1'] > D.lr1Reserve;
    });
    var turrets = this.aliveTurrets();
    if (!attackers.length || !turrets.length) return;
    // 集中火力：优先攻击血量最低的主炮组，逐座清除
    var priority = turrets.slice().sort(function (a, b) { return a.hull - b.hull; });
    var fired = 0;
    var self = this;
    var ai = 0;
    var cap = D.suppressMaxPerVolley;
    while (fired < cap && ai < attackers.length * 6) {
      var a = attackers[ai % attackers.length];
      var t = priority[Math.floor(fired / 2) % priority.length];
      if (!a || !t || a.stock['LR-1'] <= D.lr1Reserve) { ai++; continue; }
      self.launchMissile(a, t, 'LR-1');
      fired++;
      ai++;
    }
    this.stats.suppressionVolleys++;
    this.director.lastVolley = this.time;
    if (fired > 0) this.log('warn', '远距压制齐射：' + fired + ' 枚 LR-1 自 ' + Math.round(dist(attackers[0].pos, this.base.pos)) + ' km 外直扑主炮组阵列');
  };

  Simulation.prototype.updateDirector = function () {
    var D = CONFIG.DIRECTOR, d = this.director;
    if (!d.ignited && this.time >= D.igniteAt) {
      d.ignited = true; d.phase = 1;
      this.ships.forEach(function (s) { if (s.side === 'red' && (s.cls === '长矛级' || s.cls === '剃刀级')) { s.stealthPhase = 'BURN'; s.exposed = true; } });
      this.log('warn', '导演相位 1：劫掠编队主推进点火，冷漂伪装终止');
    }
    if (!d.detected && d.ignited && this.time >= D.igniteAt + D.detectDelay) {
      d.detected = true; d.phase = 2;
      this.log('warn', '导演相位 2：内环哨兵确认异常热迹，守军进入战备');
    }
    // 相位 3：远距主炮组压制——点火后保持距离，用 LR-1 逐座敲掉激光主炮组
    if (!d.suppressing && d.ignited && this.time >= D.suppressAt) {
      d.suppressing = true; d.suppressed = false; d.suppressAt = this.time; d.phase = 3;
      this.log('warn', '导演相位 3：进入远距压制，主力保持在 ' + D.suppressHoldRange + ' km 外，先用 LR-1 敲掉激光主炮组');
      this.fireSuppressionVolley();
    }
    if (d.suppressing && !d.suppressed) {
      var left = this.aliveTurrets().length;
      // 补充齐射：每轮对存活主炮组再分配 LR-1
      if (left > 0 && this.time - d.lastVolley >= D.suppressVolleyGap) this.fireSuppressionVolley();
      // 压制完成或超时后，解除距离约束，进入主攻
      if (left === 0 || this.time - d.suppressAt >= D.suppressTimeout) {
        d.suppressed = true; d.phase = 4;
        var killed = this.stats.turretsKilled;
        this.log('warn', '导演相位 4：主炮组压制结束（摧毁 ' + killed + '/3 座），主力转入抵近主攻');
      }
    }
    if (this.time >= D.lr1TriggerAt && !d.lr1Fired) {
      d.lr1Fired = true;
      if (d.suppressed) {
        // 主攻齐射要按实际余量分配。压制阶段已经打掉的 LR-1 不能再凭空造出来，
        // 否则库存会变成负数（实测出现过 LR-1 剩余 -12）。
        var attackers = this.ships.filter(function (s) { return s.alive && s.side === 'red' && s.cls === '长矛级' && s.stock['LR-1'] > 0; });
        var want = D.lr1Count, fired = 0, ai = 0;
        while (fired < want && attackers.length && ai < want * 3) {
          var a = attackers[ai % attackers.length];
          if (a.stock['LR-1'] > 0) { this.launchMissile(a, this.base, 'LR-1'); fired++; }
          ai++;
        }
        if (fired) this.log('warn', '主攻 LR-1 齐射：' + fired + ' 枚导弹直扑旗舰舰桥');
      }
    }
    if (this.time >= D.razorStrikeAt && !d.strike) {
      d.strike = true; d.phase = 5;
      this.log('info', '导演相位 5：突击编队抵近，饱和 SR-1M 混编 ' + Math.round(D.decoyRatio * 100) + '% 诱饵弹');
    }
    if (this.time >= D.peelAt && !d.peeled) {
      d.peeled = true; d.phase = 6;
      this.log('info', '导演相位 6：剃刀级脱离掩护位，主力抵近至 ' + D.standoffLate + ' km');
    }
    if (this.time >= D.brakeStartAt && !d.braking) {
      d.braking = true; d.phase = 7;
      this.log('info', '导演相位 7：终端制动，进入占领判定');
    }
  };

  Simulation.prototype.updateShip = function (ship, dt) {
    var c = CONFIG.CLASSES[ship.cls];
    AI.decide(ship, this);
    // 子系统折算（qm）：先按上一帧的子系统状态算出功率/推力上限，供本帧开火与推进使用
    this.updateSubsystems(ship);
    // 上一帧开火产生的武器废热，本帧计入热负荷；随后清零，由本帧开火重新写入
    var prevWaste = ship.weaponHeatAccum || 0;
    ship.weaponHeatAccum = 0;
    // 过热时先限流，再算热平衡。原顺序是「AI 设 throttle → 按该 throttle 累加热量 →
    // 最后才把 throttle 压到 0.04」，于是每帧都按 AI 要求的高推力记一次热生成，
    // 热量永远降不下来，舰船一旦越过阈值就永久卡在失超、再也回不了战斗。
    if (ship.heat >= 88) ship.throttle = Math.min(ship.throttle, 0.06);
    // 隐身相位
    if (ship.throttle > 0.45) { ship.exposed = true; ship.exposeTimer = 60; ship.stealthPhase = 'BURN'; }
    else if (ship.exposeTimer > 0) { ship.exposeTimer -= dt; ship.stealthPhase = 'COLD'; }
    else { ship.exposed = ship.exposed && ship.side === 'red'; ship.stealthPhase = ship.exposed ? 'WARM' : 'COLD'; }
    ship.occluded = this.isOccluded(ship.pos, this.base.pos);

    var load = Math.pow(ship.throttle, 1.6);
    // 武器废热进热负荷（参考 beamWasteGW）：温和系数，健康开火时约 +10% 升温
    ship.heat += (0.5 + load * 0.55) * dt + prevWaste * 0.02 * dt;
    var dry = ship.coolant <= 0.01;
    // 工质耗尽后只剩壳体辐射。辐射功率随温度升高而增强（真实为 ∝T⁴，此处取线性负反馈），
    // 因此存在平衡温度。旧写法把干态散热写成常数 0.14，低于 0.5 的基础热生成，
    // 热量只涨不降，舰船一旦烧干工质就永久卡在「失超」，再也回不了战斗。
    var cooling = dry ? (0.16 + ship.heat * 0.006) : (0.58 + ship.radHp * 0.36);
    if (ship.heat > 70 && !dry) ship.coolant = Math.max(0, ship.coolant - c.boilT * dt * 0.05);
    if (ship.coolant <= 0.01 && !dry) { dry = true; this.stats.boilDry++; this.log('warn', ship.name + ' 液滴散热工质耗尽，仅剩壳体辐射'); }
    ship.heat = clamp(ship.heat - cooling * dt, 0, 100);
    if (ship.heat >= 100) {
      ship.state = '失超'; ship.throttle = Math.min(ship.throttle, 0.04);
      this.stats.overheat++;
      if (!ship.overheatLogged) { ship.overheatLogged = true; this.log('warn', ship.name + ' 过热失超，主推降额'); }
    } else if (ship.heat < 65) ship.overheatLogged = false;
    if (ship.nozzleHp <= 0) ship.throttle = 0;

    // 飞行 / 转向统一入口：AI 行为只产出 desired_heading 与 desiredSpeed，
    // 由 FlightControl 用 dt 完成指数平滑、限角速度转向、限加减速与位置积分；
    // 旧代码在这里直接改 heading / vel / pos，多个分支叠写导致掉头、折返与抖动。
    if (!global.FlightControl) throw new Error('FlightControl 未加载：请确认 js/flight-control.js 在 sim.js 前引入');
    FlightControl.update(ship, this, dt / (CONFIG.TIME_SCALE || 1));

    // 舰间输油：放宽为 Phase TRANSFER，距离/相对速度阈值大幅放松
    if (c.canTransfer && ship.partnerId) {
      var partner = this.getTarget(ship.partnerId);
      if (partner && partner.alive && dist(ship.pos, partner.pos) < c.transferRange && len(sub(ship.vel, partner.vel)) < 12) {
        var give = Math.min(c.transferRate * dt, ship.fuel - 60, partner.maxFuel - partner.fuel);
        if (give > 0) {
          ship.fuel -= give; partner.fuel += give;
          this.stats.pumps++; this.stats.pumpTonnes += give;
          ship.transferMode = 'TRANSFER'; partner.transferMode = 'RECEIVE';
          if (this.time - this.transferLogAt > 120) {
            this.transferLogAt = this.time;
            this.log('info', ship.name + ' → ' + partner.name + ' 靠泊泵注浆态氢');
          }
        } else if (!partner.transferDone) {
          partner.transferDone = true;
          this.log('info', ship.name + ' 完成对 ' + partner.name + ' 的输油，转入待命');
        }
      }
    }

    if (ship.decoysLeft > 0) {
      ship.decoyCooldown = Math.max(0, ship.decoyCooldown - dt);
      var incoming = this.missiles.some(function (m) { return m.alive && m.side !== ship.side && dist(m.pos, ship.pos) < 18000; });
      if (incoming) this.spawnDecoy(ship);
    }

    // 每步先清空光束记录，只有真正开火时才写入（供渲染层画光束）
    ship.beam = null;

    // 开火：由辐照度与距离公式决定有效射程，不再手填 dps
    // 主激光规格优先读 ship.laser（可换装 LS-1），否则读舰级默认 c.laser
    var ls = ship.laser || c.laser;
    if (ship.laserOverheated && ls && (ship.heat <= (ls.unlockHeat != null ? ls.unlockHeat : 45) ||
        this.time >= (ship.laserLockUntil || 0))) {
      ship.laserOverheated = false;
      this.log('info', ship.name + ' ' + (ship.laserName || '主激光') + ' 冷却完成 · 恢复照射');
    }
    // 散热翼实时归零也拦（被击毁发生在同帧稍晚时，weaponDisabled 标志要下一帧才更新）
    // 过热型武器允许在阈值上方 4 点内继续开火（随后锁死），普通激光仍为 92 上限
    var heatCeil = ls && ls.overheatAt != null ? ls.overheatAt + 4 : 92;
    if (ship.fireIntent && ship.targetId && ls && ship.laserAlive > 0 && ship.radHp > 0 &&
        !ship.weaponDisabled && !ship.laserOverheated && ship.heat < heatCeil) {
      var target = this.getTarget(ship.targetId);
      if (target && target.alive && this.sense(ship, target) && !this.isOccluded(ship.pos, target.pos)) {
        var d = dist(ship.pos, target.pos);
        if (d > ls.range) return;
        var irr = CONFIG.PHYS.irradiance(ls.powerGW, ls.apertureM, d);
        var ab = CONFIG.PHYS.ablation(irr, ls.threshold);
        if (ab > 0) {
          // 烧蚀换算为船体伤害；艏甲吸收大部分。
          // 功率上限 powerCap 参与：健康时恒为 1（与原公式一致，守基线），
          // 散热翼熔断/工质见底后才降额——这是参考作品 qm 的战术效应。
          var stab = CONFIG.PHYS.stability(d, ls.range);
          // 红外致盲后火控精度下降（参考 ir.blinded → jitterMult），伤害折减
          var accFactor = ship.irBlinded ? 0.68 : 1;
          // 电磁压制（EM-1 空爆）：火控精度进一步下降，激光输出 ×0.75
          if (ship.empUntil && ship.empUntil > this.time) accFactor *= 0.75;
          // 伤害侧用缓和区间 0.75~1：保留"散热翼受损→火力下降"的可观测效应，
          // 但不让功率腰斩把战斗拖成持久战（守既有节奏）。
          var dmgPowerCap = 0.75 + 0.25 * ship.powerCap;
          var effPower = ls.count * dmgPowerCap * accFactor;
          this.damage(target, ab * stab * effPower * 0.00034 * dt, ship.name, 'laser', ship.pos);
          ship.heat = Math.min(100, ship.heat + (ls.heatPerSec != null ? ls.heatPerSec : 0.6) * dt);
          // 受照光强驱动持续点蚀；本舰开火废热真正累加进热负荷（参考 beamWasteGW → 散热）
          if (target.ablationMm != null) {
            target.ablationMm += ab * stab * dt * 0.002;
            target.irrad = irr; target.irradAt = this.time;
          }
          ship.weaponHeatGW = ls.powerGW * ls.count * (1 - CONFIG.PHYS.OPTICS);
          // 本帧开火废热（下一帧计入热负荷），上限防止异常尖峰
          ship.weaponHeatAccum = Math.min(12, ship.weaponHeatGW);
          // 记录光束终点，渲染层据此画激光
          ship.beam = v(target.pos.x, target.pos.y, target.pos.z);
          // 换装激光的过热阈值：到达上限即锁死，冷却到 unlockHeat 才能再次照射
          if (ls.overheatAt != null && ship.heat >= ls.overheatAt) {
            ship.laserOverheated = true;
            ship.laserLockUntil = this.time + (ls.lockTime || 0);
            ship.beam = null;
            this.log('warn', ship.name + ' ' + (ship.laserName || '主激光') + ' 过热锁死 · 冷却至 ' + (ls.unlockHeat != null ? ls.unlockHeat : 45) + ' 后恢复');
          }
        }
      }
    }
    for (var k in ship.cooldown) ship.cooldown[k] = Math.max(0, ship.cooldown[k] - dt);

    if (!ship.history.length || this.time - ship.history[ship.history.length - 1].t > 60) {
      ship.history.push({ t: this.time, x: ship.pos.x, y: ship.pos.y, z: ship.pos.z });
      if (ship.history.length > 26) ship.history.shift();
    }
  };

  Simulation.prototype.updateBase = function (dt) {
    var self = this;
    if (!this.base.alive) return;
    this.base.turrets.forEach(function (t) {
      if (!t.alive) return; // 被压制的主炮组永久失能
      var target = null, best = t.range || 55000;
      self.ships.forEach(function (s) {
        if (!s.alive || s.side === 'blue' || !s.exposed) return;
        var d = dist(t.pos, s.pos);
        if (d < best && !self.isOccluded(t.pos, s.pos)) { best = d; target = s; }
      });
      if (target) {
        var power = t.powerGW * (t.hull < t.maxHull * 0.4 ? 0.55 : 1);
        var irr = CONFIG.PHYS.irradiance(power, t.apertureM, best);
        var ab = CONFIG.PHYS.ablation(irr, t.threshold);
        var stab = CONFIG.PHYS.stability(best, t.range);
        self.damage(target, ab * stab * 0.0014 * dt, t.name, 'turret', t.pos);
        target.heat = Math.min(100, target.heat + 0.3 * dt);
        // 记账（不影响伤害）：主炮组激光同样在舰体上留下点蚀与受照光强
        if (target.ablationMm != null) {
          target.ablationMm += ab * stab * dt * 0.002;
          target.irrad = irr; target.irradAt = self.time;
        }
      }
    });
    if (this.base.deployed < this.base.droneBays && this.time > 240 + this.base.deployed * 160) {
      this.base.deployed++;
      var n = '盾蜂-' + String(9 + this.base.deployed).padStart(2, '0');
      this.ships.push(new Ship('盾蜂', 'blue', v(this.rand(-3000, 3000), 1200, this.rand(-2000, 2000)), n));
      this.log('info', this.base.name + ' 舰载机库放出 ' + n);
    }
  };

  // 迭代求命中时间（time-to-go）：导弹飞得慢、目标跑得快，
  // 必须把"目标在我到达时会出现在哪"算到位，否则必然脱靶。
  Simulation.prototype.timeToGo = function (mp, tp, tv, speed, iter) {
    var t = 1, i;
    for (i = 0; i < (iter || 4); i++) {
      var dx = tp.x + tv.x * t - mp.x;
      var dy = tp.y + tv.y * t - mp.y;
      var dz = tp.z + tv.z * t - mp.z;
      var r = Math.sqrt(dx * dx + dy * dy + dz * dz);
      t = r / Math.max(1, speed);
      if (t > CONFIG.NAV.leadCap) { t = CONFIG.NAV.leadCap; break; }
    }
    return t;
  };

  Simulation.prototype.updateMissiles = function (dt) {
    var self = this;
    this.missiles.forEach(function (m) {
      if (!m.alive) return;
      m.age += dt;
      var target = self.getTarget(m.targetId);
      if (!target || !target.alive) {
        m.alive = false; self.stats.mTargetLost++; return;
      }
      var g = CONFIG.GUID[m.type] || { lateralAccel: 1200, fuse: 2, leadIter: 4 };
      // 助推段加速：按真实加速度累积，封顶到设计巡航速度
      if (m.accel > 0) m.speed = Math.min(m.speedBoost || m.speed, m.speed + m.accel * 0.001 * dt);

      var tv = target.vel || v(0, 0, 0);
      var ttg = self.timeToGo(m.pos, target.pos, tv, m.speed, g.leadIter);
      var lead = v(target.pos.x + tv.x * ttg, target.pos.y + tv.y * ttg, target.pos.z + tv.z * ttg);
      // 制导质量用「可用过载」换算成转向角速度：a_lat / v。
      // 旧写法直接拿 seeker 当插值系数，等于允许导弹瞬间折向，
      // 既不合理，也让"快弹难拦 / 慢弹可拦"的设计意图失效。
      var aLat = (g.lateralAccel || 1200) / 1000;              // km/s²
      var turnRate = m.seeker > 0 ? aLat / Math.max(1, m.speed) : 0;
      var want = norm(sub(lead, m.pos));
      var maxStep = turnRate * dt;
      var cur = m.heading;
      var cosA = clamp(dot(cur, want), -1, 1);
      var ang = Math.acos(cosA);
      if (ang > maxStep && ang > 1e-6) m.heading = lerpDir(cur, want, maxStep / ang);
      else m.heading = want;

      var next = add(m.pos, mul(m.heading, m.speed * dt));
      var segFrom = m.pos;

      // 点防先于命中判定：有能量与射界约束，NPB 中性束可在 10000 km 外拦截
      var defenders = self.ships.filter(function (s) {
        // 散热翼全毁 → 全舰武器哑火，近防炮同样失去供能，不再拦截来袭导弹
        return s.alive && s.side !== m.side && !s.weaponDisabled && s.radHp > 0 &&
          s.pointDefense > 0 && dist(s.pos, m.pos) < s.pdRange && s.pdCharge > 0.08;
      });
      // 旗舰舰体点防：导弹进入旗舰 2200 km 内由近防网拦截。
      // 拦截概率下调：原先旗舰 + 舰载近防合计能拦掉六成弹药，
      // 双方打光导弹也只有零星命中，三小时里大半时间在互相瞪眼。
      if (m.side === 'red' && dist(m.pos, self.base.pos) < 2200) {
        var bp = CONFIG.BASE.pointDefense * 0.055 * dt * (m.emp ? (CONFIG.WEAPONS[m.type].pdResist || 1) : 1);
        if (self.rand() < bp) {
          m.alive = false; self.stats.mIntercepted++;
          self.log('hit', self.base.name + ' 舰体近防拦截 ' + m.name);
          self.sparks.push({ x: m.pos.x, y: m.pos.y, z: m.pos.z, side: m.side, shield: false, kind: 'intercept', life: 1, r: 1.1 });
          return;
        }
      }
      for (var q = 0; q < defenders.length; q++) {
        var dq = defenders[q]; var cq = CONFIG.CLASSES[dq.cls];
        // 拦截概率下调：舰船留在战场后近防持续回能，合计能拦掉七成弹药，
        // 攻方火力被清空就只能对峙。近防应是"消耗突防弹药"而非"免疫"。
        var pq = dq.pointDefense * (cq.pd.range > 5000 ? 0.12 : 0.085) * dt * (m.emp ? (CONFIG.WEAPONS[m.type].pdResist || 1) : 1);
        if (self.rand() < pq) {
          m.alive = false; self.stats.mIntercepted++; dq.pdCharge = Math.max(0, dq.pdCharge - 0.12);
          self.log('hit', dq.name + ' 近防拦截 ' + m.name);
          self.sparks.push({ x: m.pos.x, y: m.pos.y, z: m.pos.z, side: m.side, shield: false, kind: 'intercept', life: 1, r: 1.0 });
          return;
        }
      }

      // 连续碰撞：线段-球判定，杜绝高速穿透
      m.pos = next;
      var radius = m.rKill + (g.fuse || 1.5);
      if (distSegPoint(segFrom, next, target.pos) < radius) {
        m.alive = false;
        if (!m.decoy) {
          // 新增武器：电磁脉冲雷命中后空爆，波及目标附近的敌对舰艇
          if (m.emp) self.empBurst(target, m);
          else self.damage(target, m.damage, m.ownerName, 'missile', m.pos);
          self.stats.hits++;
          if (target === self.base) self.log('warn', self.base.name + ' 承受直接命中 -' + m.damage);
        } else {
          self.log('info', '诱饵弹被 ' + m.ownerName + ' 消耗');
        }
        return;
      }
      // EM-1 为空爆压制弹，不会被诱饵云引偏
      if (!m.emp) {
        for (var j = 0; j < self.decoys.length; j++) {
          var dd = self.decoys[j];
          if (dd.alive && dd.side !== m.side && dist(m.pos, dd.pos) < 2600) {
            m.targetId = dd.id; m.onDecoy = true; self.stats.mHitDecoy++; break;
          }
        }
      }
      // 射程按已飞路程判定（旧写法 m.age*m.speed 忽略了助推段，会提前自毁）
      m.flown = (m.flown || 0) + m.speed * dt;
      if (m.flown > m.range) {
        m.alive = false;
        self.stats.mExpired++;
        self.stats.minMissRange[m.type] = Math.round(dist(m.pos, target.pos));
      }
    });
    this.missiles = this.missiles.filter(function (m) { return m.alive; });
  };

  Simulation.prototype.step = function (dt) {
    if (this.finished) return;
    this.time += dt;
    var self = this;
    this.updateDirector();
    this.ships.forEach(function (s) { if (s.alive) self.updateShip(s, dt); });
    this.updateBase(dt);
    this.updateMissiles(dt);
    this.ships.forEach(function (s) { if (s.alive) s.pdCharge = Math.min(1, s.pdCharge + 0.02 * dt); });

    this.decoys.forEach(function (d) { d.life -= dt; if (d.life <= 0) d.alive = false; });
    this.decoys = this.decoys.filter(function (d) { return d.alive; });
    this.debris.forEach(function (d) { d.life -= dt; });
    this.debris = this.debris.filter(function (d) { return d.life > 0; });
    this.sparks.forEach(function (s) { s.life -= dt / 0.9; });
    this.sparks = this.sparks.filter(function (s) { return s.life > 0; });

    var redAlive = this.ships.some(function (s) { return s.alive && s.side === 'red'; });
    var blueAlive = this.ships.some(function (s) { return s.alive && s.side === 'blue'; });
    if (!this.base.alive) this.finish('劫掠者获胜：旗舰失守');
    else if (!redAlive) this.finish('联盟获胜：劫掠编队全灭');
    else if (!blueAlive) this.finish('劫掠者获胜：守备舰队全灭');
    else if (this.time >= CONFIG.MAX_DURATION) {
      var d = this.director;
      var redCap = this.ships.filter(function (s) { return s.alive && s.side === 'red' && (s.cls === '长矛级' || s.cls === '剃刀级'); }).length;
      var blueCap = this.ships.filter(function (s) { return s.alive && s.side === 'blue' && (s.cls === '磐石级' || s.cls === '剃刀级'); }).length;
      if (redCap > 0 && blueCap === 0) this.finish('结局 A · 夺火成功：进攻方压制 旗舰');
      else if (redCap === 0 && (blueCap > 0 || this.base.alive)) this.finish('结局 B · 铁壁守成：防守方守住旗舰');
      else this.finish('结局 C · 长期对峙：双方均无力夺取旗舰');
    }
  };

  Simulation.prototype.finish = function (text) {
    if (this.finished) return;
    this.finished = true;
    this.result = text;
    this.log('warn', '推演结束 · ' + text);
  };

  global.Simulation = Simulation;
})(window);
