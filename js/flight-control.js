/* 战舰飞行 / 转向控制模块（唯一允许写 ship.heading / ship.vel / ship.pos 的入口）
 *
 * 设计约束：
 *   1. 各行为（追击 / 绕行 / 避障 / 分离 / 靠泊）只产出 desired_heading 与 desiredSpeed；
 *   2. desired_heading 先按 dt 做指数平滑低通，再以 maxTurnRate 限角速度转向；
 *   3. 速度方向严格跟随朝向（vel = heading × speed），速度按加/减速度上限积分，
 *      保持在 [minSpeed, maxSpeed] 内，速度不倒退；
 *      minSpeed 状态相关：战斗/导航保留巡航地板，悬停/靠泊/待命/冷漂=0 可真正刹停；
 *      悬停/恒速绕圈稳态 |ds|≈0，不消耗推进剂；
 *   4. 角度一律归一到 [-180°, 180°] 取最短弧；夹角 > slowAngleDeg 只减速不掉头；
 *   5. dt 有上限保护并内部细分子步，掉帧时一帧也不会转过头。
 *
 * 时间基准：FLIGHT 中的速率参数均为「实时秒」；本游戏推演时间被 TIME_SCALE 压缩，
 * 调用方传入实时帧 dt，位置积分内部用 dt × TIME_SCALE 还原推演世界时间。
 */
(function (global) {
  'use strict';

  var FALLBACK = {
    maxTurnRateDeg: 90,        // 最大转向角速度（°/实时秒）
    maxTurnPerFrameDeg: 85,    // 单次 update 总转角硬上限，保证相邻帧 velocity 不反向
    turnSmoothTau: 0.35,       // desired_heading 指数平滑时间常数（实时秒）
    maxFrameDt: 0.1,           // 单帧 dt 上限保护（实时秒）
    maxSubstep: 0.025,         // 内部积分子步（实时秒）
    minSpeedRatio: 0.3,        // 战斗/导航巡航地板 = maxSpeed × 0.3（维持防撞间距）
    hoverMinSpeed: 0,          // 悬停/靠泊/待命/冷漂态最低速度 = 0（真空可真正刹停悬停）
    maxSpeedCap: 42,           // km/s 全局上限
    minMaxSpeed: 24,           // km/s 保底 maxSpeed
    speedBudgetRatio: 0.085,   // per-class maxSpeed = min(cap, max(24, dv × ratio))
    accelMult: 1.0,            // maxAccel = max(minAccel, c.accel × TIME_SCALE × mult)
    minAccel: 1.5,             // km/s²（实时）
    decelMult: 1.6,            // maxDecel = maxAccel × decelMult
    slowAngleDeg: 120,         // 夹角超过该值开始减速（不反转）
    slowSpeedFactor: 0.55,     // 大角度时目标速度上限 = maxSpeed × 0.55（且 ≥ minSpeed）
    pitchLimitY: 0.28,         // 航向俯仰上限 |heading.y| ≤ 0.28（约 16°）
    targetHoldSec: 2.0,        // 目标最短保持时间（实时秒）
    targetSwitchThreshold: 0.12, // 新目标评分优势超过该阈值才允许提前换目标
    debug: false
  };

  function cfg() {
    if (!global.CONFIG) throw new Error('CONFIG 未加载');
    if (!global.CONFIG.FLIGHT) global.CONFIG.FLIGHT = {};
    var F = global.CONFIG.FLIGHT;
    for (var k in FALLBACK) if (F[k] == null) F[k] = FALLBACK[k];
    return F;
  }

  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function clone(v) { return { x: v.x, y: v.y, z: v.z }; }
  function len(v) { return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z); }
  function valid(v) { return !!v && isFinite(v.x) && isFinite(v.y) && isFinite(v.z) && len(v) > 1e-6; }
  function norm(v) { var m = len(v) || 1; return { x: v.x / m, y: v.y / m, z: v.z / m }; }
  function mul(v, s) { return { x: v.x * s, y: v.y * s, z: v.z * s }; }
  function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  function cross(a, b) {
    return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
  }
  function angleBetween(a, b) { return Math.acos(clamp(dot(a, b), -1, 1)); }
  function wrapDeg(d) { d = ((d + 180) % 360 + 360) % 360 - 180; return d; }
  function yawDeg(v) { return Math.atan2(v.z, v.x) * 180 / Math.PI; }

  // 限制航向俯仰：只压缩 y 分量并重新单位化，不改变水平朝向
  function clampPitch(v, maxY) {
    var m = len(v);
    if (m < 1e-9) return { x: 1, y: 0, z: 0 };
    var x = v.x / m, y = v.y / m, z = v.z / m;
    if (Math.abs(y) <= maxY) return { x: x, y: y, z: z };
    var yc = y > 0 ? maxY : -maxY;
    var h = Math.sqrt(x * x + z * z);
    if (h < 1e-6) return { x: Math.sqrt(Math.max(0, 1 - yc * yc)), y: yc, z: 0 };
    var k = Math.sqrt(Math.max(0, 1 - yc * yc)) / h;
    return { x: x * k, y: yc, z: z * k };
  }

  // 最短弧旋转轴：一般情况取 a×b；严格反向时优先绕竖直轴做水平掉头
  function shortestAxis(a, b) {
    var c = cross(a, b);
    var cl = len(c);
    if (cl > 1e-7) return { x: c.x / cl, y: c.y / cl, z: c.z / cl };
    var axz = Math.sqrt(a.x * a.x + a.z * a.z);
    if (axz > 1e-3) return { x: 0, y: 1, z: 0 };
    return { x: 1, y: 0, z: 0 };
  }

  // Rodrigues 旋转：v 绕单位轴 axis 旋转 angle 弧度
  function rotateAbout(v, axis, angle) {
    var c = Math.cos(angle), s = Math.sin(angle);
    var cr = cross(axis, v);
    var d = dot(axis, v) * (1 - c);
    return {
      x: v.x * c + cr.x * s + axis.x * d,
      y: v.y * c + cr.y * s + axis.y * d,
      z: v.z * c + cr.z * s + axis.z * d
    };
  }

  // 沿最短弧把 a 转向 b，最多转 maxAngle 弧度；返回单位向量
  function rotateToward(a, b, maxAngle) {
    var ang = angleBetween(a, b);
    if (ang < 1e-9 || maxAngle <= 0) return clone(a);
    var step = Math.min(ang, maxAngle);
    var axis = shortestAxis(a, b);
    return norm(rotateAbout(a, axis, step));
  }

  function visualShipMaxSpeed(ship) {
    var F = cfg(), c = global.CONFIG.CLASSES[ship.cls];
    return Math.min(F.maxSpeedCap, Math.max(F.minMaxSpeed, c.dv * F.speedBudgetRatio));
  }
  // 允许真正刹停到 0 的状态（真空悬停/靠泊/待命/冷漂）；其余保留巡航地板以维持防撞
  var HOVER_STATES = {
    '靠泊泵注': 1, '待补给': 1, '警戒待命': 1, '静默滑行': 1,
    '散热': 1, '工质耗尽 · 冷漂': 1, '喷嘴失能 · 冷漂': 1, '失超': 1
  };
  function limitsFor(ship) {
    var F = cfg(), c = global.CONFIG.CLASSES[ship.cls];
    var ts = global.CONFIG.TIME_SCALE || 1;
    var maxSpeed = visualShipMaxSpeed(ship);
    var minSpeed = (ship.state && HOVER_STATES[ship.state]) ? F.hoverMinSpeed : maxSpeed * F.minSpeedRatio;
    var maxAccel = Math.max(F.minAccel, c.accel * ts * F.accelMult);
    var maxDecel = maxAccel * F.decelMult;
    return { maxSpeed: maxSpeed, minSpeed: minSpeed, maxAccel: maxAccel, maxDecel: maxDecel };
  }

  function ensure(ship) {
    if (ship.flight && ship.flight.version === 'steer-v1') return ship.flight;
    var F = cfg(), lim = limitsFor(ship);
    var h = ship.heading && len(ship.heading) > 1e-6 ? norm(ship.heading) : { x: 1, y: 0, z: 0 };
    h = clampPitch(h, F.pitchLimitY);
    var v = ship.vel || { x: 0, y: 0, z: 0 };
    var sp = len(v);
    if (!(sp > 1e-6)) sp = lim.minSpeed;
    sp = clamp(sp, lim.minSpeed, lim.maxSpeed);
    ship.heading = h;
    ship.speed = sp;
    ship.vel = mul(h, sp);
    ship.omega = 0;
    ship.angularVelocity = { x: 0, y: 0, z: 0 };
    ship.flight = {
      version: 'steer-v1',
      speed: sp,
      maxSpeed: lim.maxSpeed,
      minSpeed: lim.minSpeed,
      desiredHeading: clone(h),      // 指数平滑后的期望航向
      desiredSpeed: sp,
      omega: 0,                      // 最近一次 update 的有符号偏航角速度（°/实时秒）
      omegaVec: { x: 0, y: 0, z: 0 },// 最近一次 update 的角速度向量（rad/实时秒）
      lastAngleDeg: 0,               // 当前 heading 与 desired_heading 夹角（°）
      targetLockId: ship.targetId || null,
      targetLockAt: 0,
      targetSeenAt: 0,
      targetScore: null
    };
    if (!ship.desired || len(ship.desired) < 1e-6) ship.desired = clone(h);
    if (!(ship.desiredSpeed >= 0)) ship.desiredSpeed = sp;
    return ship.flight;
  }

  /* 目标选择滞后：当前目标保持 targetHoldSec 实时秒后才允许因评分变化切换；
     短时丢失视野（在 targetHoldSec 内）也保持原目标，避免左右横跳。 */
  function selectTarget(ship, sim, enemies, pickFn, scoreFn) {
    var F = cfg(), fl = ensure(ship);
    var ts = global.CONFIG.TIME_SCALE || 1;
    var holdSim = F.targetHoldSec * ts;
    var now = sim ? sim.time : 0;
    var cur = ship.targetId ? enemies.find(function (e) { return e.id === ship.targetId; }) : null;

    function scoreOf(t) {
      if (scoreFn) return scoreFn(t);
      if (!t) return -1e9;
      return (t.maxHull ? t.hull / t.maxHull : 1);
    }

    if (!cur) {
      // 当前目标不在可见列表：若其仍存活且丢失时间未超过保持期，维持原目标
      var last = ship.targetId && sim && sim.getTarget ? sim.getTarget(ship.targetId) : null;
      if (last && last.alive && last.side !== ship.side && fl.targetSeenAt != null && (now - fl.targetSeenAt) <= holdSim) {
        return last;
      }
      var pickLost = pickFn ? pickFn() : (enemies[0] || null);
      if (!pickLost) return null;
      ship.targetId = pickLost.id;
      fl.targetLockId = pickLost.id; fl.targetLockAt = now; fl.targetSeenAt = now; fl.targetScore = scoreOf(pickLost);
      return pickLost;
    }

    fl.targetSeenAt = now;
    var pick = pickFn ? pickFn() : cur;
    if (!pick || pick.id === cur.id) return cur;
    if (now - fl.targetLockAt < holdSim) return cur;
    var curScore = fl.targetLockId === cur.id && fl.targetScore != null ? fl.targetScore : scoreOf(cur);
    var newScore = scoreOf(pick);
    if (newScore - curScore < F.targetSwitchThreshold) return cur;
    ship.targetId = pick.id;
    fl.targetLockId = pick.id; fl.targetLockAt = now; fl.targetSeenAt = now; fl.targetScore = newScore;
    return pick;
  }

  function update(ship, sim, dtFrame) {
    var F = cfg(), fl = ensure(ship), lim = limitsFor(ship), c = global.CONFIG.CLASSES[ship.cls];
    var ts = global.CONFIG.TIME_SCALE || 1;
    fl.maxSpeed = lim.maxSpeed; fl.minSpeed = lim.minSpeed;

    var dt = Number(dtFrame);
    if (!(dt > 0)) dt = 0;
    dt = Math.min(dt, F.maxFrameDt);          // 掉帧上限保护
    var n = Math.max(1, Math.ceil(dt / Math.max(1e-4, F.maxSubstep)));
    var h = dt / n;                           // 固定子步（实时秒）
    if (h <= 0) return;

    // 1) 机动控制台的权威指令（无控制台时回退到 ship.desired，兼容合成单元测试）
    var cmd = ship.maneuver && ship.maneuver.cmd;
    var raw = cmd && valid(cmd.desired) ? norm(cmd.desired)
      : (ship.desired && len(ship.desired) > 1e-6 ? norm(ship.desired) : clone(fl.desiredHeading));
    raw = clampPitch(raw, F.pitchLimitY);
    var reqSpeed = cmd && cmd.desiredSpeed != null ? cmd.desiredSpeed : ship.desiredSpeed;
    if (!(reqSpeed >= 0) || !isFinite(reqSpeed)) reqSpeed = fl.speed;
    var targetSpeed = clamp(reqSpeed, lim.minSpeed, lim.maxSpeed);
    var thrustAllowed = !cmd || cmd.thrustAllowed !== false;
    var turnScale = cmd && cmd.turnRateScale != null ? clamp(cmd.turnRateScale, 0, 1) : 1;

    var startHeading = clone(ship.heading);
    var startYaw = yawDeg(startHeading);
    var startSpeed = fl.speed;
    var accel = lim.maxAccel, decel = lim.maxDecel;
    if (ship.fuel != null && ship.fuel <= 0) { accel = 0; decel = 0; }
    var maxTurnRate = F.maxTurnRateDeg * Math.PI / 180 * turnScale; // rad/实时秒
    var maxTurnPerSub = maxTurnRate * h;
    var turnBudget = F.maxTurnPerFrameDeg * Math.PI / 180;    // 单次 update 总转角硬上限
    var totalTurn = 0;
    var omegaAcc = { x: 0, y: 0, z: 0 };
    var worldDt = h * ts;                                     // 推演世界时间步
    var throttleAcc = 0, lastDs = 0;
    var angDeg = fl.lastAngleDeg || 0;

    for (var i = 0; i < n; i++) {
      // 2) desired_heading 指数平滑低通：alpha = 1 - exp(-dt/τ)
      var curD = fl.desiredHeading;
      var angD = angleBetween(curD, raw);
      if (angD > 1e-9) {
        var alpha = 1 - Math.exp(-h / Math.max(1e-4, F.turnSmoothTau));
        fl.desiredHeading = clampPitch(rotateToward(curD, raw, angD * alpha), F.pitchLimitY);
      }

      // 3) 当前航向与平滑后期望的夹角（弧度→度，0..180）
      angDeg = angleBetween(ship.heading, fl.desiredHeading) * 180 / Math.PI;
      fl.lastAngleDeg = angDeg;

      // 4) 大角度只减速不掉头：目标速度压到 slowSpeedFactor 倍，但不低于 minSpeed
      var tgt = targetSpeed;
      if (angDeg > F.slowAngleDeg) tgt = Math.max(lim.minSpeed, Math.min(tgt, lim.maxSpeed * F.slowSpeedFactor));

      // 5) 限速积分（加/减速度上限）；机动控制台禁止推力时惯性滑行、油门为 0
      var ds = thrustAllowed ? clamp(tgt - fl.speed, -decel * h, accel * h) : 0;
      if (ship.fuel != null && ship.fuel <= 0 && ds > 0) ds = 0;
      fl.speed = clamp(fl.speed + ds, lim.minSpeed, lim.maxSpeed);
      lastDs = ds;
      if (thrustAllowed && accel > 1e-9) throttleAcc += clamp(Math.abs(ds) / (accel * h), 0, 1) / n;

      // 6) 限角速度转向：单步 ≤ maxTurnRate*h，且总转角 ≤ 单帧硬上限
      var remainBudget = Math.max(0, turnBudget - totalTurn);
      var step = Math.min(angDeg * Math.PI / 180, maxTurnPerSub, remainBudget);
      if (step > 1e-12) {
        var axis = shortestAxis(ship.heading, fl.desiredHeading);
        var nextH = clampPitch(rotateAbout(ship.heading, axis, step), F.pitchLimitY);
        ship.heading = norm(nextH);
        totalTurn += step;
        omegaAcc.x += axis.x * step; omegaAcc.y += axis.y * step; omegaAcc.z += axis.z * step;
      }

      // 7) 速度方向严格跟随朝向；位置积分用世界时间步
      var vel = mul(ship.heading, fl.speed);
      ship.pos.x += vel.x * worldDt;
      ship.pos.y += vel.y * worldDt;
      ship.pos.z += vel.z * worldDt;

      // 8) 燃料按实际 Δv 消耗（与既有物理公式一致）
      if (ds !== 0 && ship.fuel != null && ship.fuel > 0) {
        var dvSpent = Math.abs(ds);
        var burn = c.propT * dvSpent / Math.max(1, c.dv);
        ship.fuel = Math.max(0, ship.fuel - burn);
        ship.dvUsed = (ship.dvUsed || 0) + dvSpent;
      }
    }

    // 9) 回写对外兼容字段（渲染 / HUD / 武器读取）
    ship.flight.desiredSpeed = targetSpeed;
    ship.flight.omega = dt > 0 ? wrapDeg(yawDeg(ship.heading) - startYaw) / dt : 0;
    ship.flight.omegaVec = dt > 0 ? { x: omegaAcc.x / dt, y: omegaAcc.y / dt, z: omegaAcc.z / dt } : { x: 0, y: 0, z: 0 };
    ship.omega = ship.flight.omega;
    ship.angularVelocity = ship.flight.omegaVec;
    ship.speed = fl.speed;
    ship.vel = mul(ship.heading, fl.speed);
    ship.throttle = thrustAllowed ? clamp(throttleAcc, 0, 1) : 0;
    ship.thrustDir = lastDs < -1e-9 ? mul(ship.heading, -1) : clone(ship.heading);
    if (ship.maneuver) {
      // 有推力时按实际 Δv 符号回写喷嘴组；无推力时保持控制台给出的组但不点火
      if (lastDs > 1e-9) { ship.maneuver.thrustSign = 1; ship.maneuver.nozzleGroup = 'aft'; }
      else if (lastDs < -1e-9) { ship.maneuver.thrustSign = -1; ship.maneuver.nozzleGroup = 'fore'; }
      else if (!thrustAllowed) ship.maneuver.nozzleGroup = null;
    }

    // 10) 防御性校验：相邻两帧速度方向不得反向（点积必须 ≥ 0）
    var prevV = mul(startHeading, startSpeed);
    if (dot(prevV, ship.vel) < -1e-9) {
      ship.heading = startHeading;
      ship.vel = prevV;
      ship.flight.omega = 0;
      ship.flight.omegaVec = { x: 0, y: 0, z: 0 };
    }
  }

  function snapshot(ship) {
    var fl = ensure(ship);
    var yawH = yawDeg(ship.heading), yawD = yawDeg(fl.desiredHeading);
    return {
      t: ship.simTime != null ? ship.simTime : null,
      heading: yawH,
      desired: yawD,
      angle: wrapDeg(yawD - yawH),
      angleAbs: fl.lastAngleDeg,
      speed: fl.speed,
      omega: ship.omega,
      minSpeed: fl.minSpeed,
      maxSpeed: fl.maxSpeed
    };
  }

  global.FlightControl = {
    PARAMS: FALLBACK,
    cfg: cfg,
    ensure: ensure,
    limitsFor: limitsFor,
    update: update,
    selectTarget: selectTarget,
    snapshot: snapshot,
    wrapDeg: wrapDeg,
    rotateToward: rotateToward,
    clampPitch: clampPitch
  };
})(typeof window !== 'undefined' ? window : globalThis);
