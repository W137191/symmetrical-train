/* 战舰飞行 / 姿态控制模块（唯一允许写 ship.heading / ship.vel / ship.pos 的入口）
 * 牛顿真空模型（newton-v1）：速度独立积分，仅推力改变 vel；姿态旋转不改变速度。
 *
 * 设计约束：
 *   1. 各行为产出「期望速度矢量」= desired(方向) × desiredSpeed(大小)；
 *   2. 速度独立积分：仅推力改变 vel，姿态旋转不改变速度（无升力/无摩擦/无重力）；
 *   3. 主推沿 +heading（aft）/ 反推沿 -heading（fore），按所需 Δv 方向选最近一端；
 *      有效加速度 = maxAccel × cosθ（θ 为推力轴与 Δv 夹角，低于锥角不点火）；
 *      制动无需掉头，减速度与加速度同源（decelMult=1）；
 *   4. 姿态由 RCS 驱动：角加速度受限、无阻尼，到位用反向力矩停转；转向按角位移计工质；
 *   5. 推进剂：主推按 Δv 计费，燃料减少使加速度按 F/m 上升；速度无下限（可 0 悬停）；
 *   6. dt 有上限保护并内部细分子步，掉帧时一帧也不会转过头。
 *
 * 时间基准：FLIGHT 中的速率参数均为「实时秒」；本游戏推演时间被 TIME_SCALE 压缩，
 * 调用方传入实时帧 dt，位置积分内部用 dt × TIME_SCALE 还原推演世界时间。
 */
(function (global) {
  'use strict';

  var FALLBACK = {
    maxTurnRateDeg: 30,        // 基准姿态最大角速度（°/实时秒，按舰体 size 开方反比缩放）
    angAccelMult: 2,           // 角加速度上限 = 该舰角速度上限 × 2（°/s²）
    attGain: 8,                // 姿态 PD 比例增益（1/秒）
    coneCos: 0.2,              // 主推点火锥角余弦门槛：舰艏与所需 Δv 方向对齐后才点火
    rcsThrustRatio: 0.3,       // RCS 侧向平移推力 / 主推（任意方向可用，按 Δv 计费）
    rcsCostK: 0.125,           // 姿态工质成本系数：Δv_rcs ≈ 角位移/8
    turnSmoothTau: 0.35,       // 期望方向低通时间常数（实时秒）
    maxFrameDt: 0.1,           // 单帧 dt 上限保护（实时秒）
    maxSubstep: 0.025,         // 内部积分子步（实时秒）
    minSpeedRatio: 0,          // 真空无最低速度：允许任意低速滑行 / 刹停 / 悬停
    hoverMinSpeed: 0,
    maxSpeedCap: 42,           // km/s 软上限（玩法上限，非物理）
    minMaxSpeed: 24,           // km/s 保底 maxSpeed
    speedBudgetRatio: 0.085,   // per-class maxSpeed = min(cap, max(24, dv × ratio))
    accelMult: 1.0,            // maxAccel = max(minAccel, c.accel × TIME_SCALE × mult) × 质量比
    minAccel: 1.5,             // km/s²（实时）
    decelMult: 1.0,            // 反推与主推同一推力：减速度 = 加速度
    slowAngleDeg: 120,
    slowSpeedFactor: 0.55,
    pitchLimitY: 0.28,         // 战术机动平面约束：|heading.y| ≤ 0.28（约 16°）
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
  // 该舰姿态角速度上限（°/实时秒）：按舰体 size 开方反比，限 12~45°/s
  function turnRateDeg(ship) {
    var F = cfg(), c = global.CONFIG.CLASSES[ship.cls];
    return clamp(F.maxTurnRateDeg / Math.sqrt(Math.max(0.25, (c && c.size) || 1)), 12, 45);
  }
  // 真空无最低速度：任何状态都允许 0（滑行/刹停/悬停）
  function massScale(ship, c) {
    if (ship.fuel == null || !(c.dryT > 0)) return 1;
    return clamp((c.dryT + c.propT) / Math.max(1, c.dryT + Math.max(0, ship.fuel)), 1, 1.8);
  }
  function limitsFor(ship) {
    var F = cfg(), c = global.CONFIG.CLASSES[ship.cls];
    var ts = global.CONFIG.TIME_SCALE || 1;
    var maxSpeed = visualShipMaxSpeed(ship);
    var maxAccel = Math.max(F.minAccel, c.accel * ts * F.accelMult) * massScale(ship, c);
    var maxDecel = maxAccel * F.decelMult;
    return { maxSpeed: maxSpeed, minSpeed: 0, maxAccel: maxAccel, maxDecel: maxDecel };
  }

  function ensure(ship) {
    if (ship.flight && ship.flight.version === 'newton-v1') return ship.flight;
    var F = cfg(), lim = limitsFor(ship);
    var h = ship.heading && len(ship.heading) > 1e-6 ? norm(ship.heading) : { x: 1, y: 0, z: 0 };
    h = clampPitch(h, F.pitchLimitY);
    var v = ship.vel || { x: 0, y: 0, z: 0 };
    var sp = len(v);
    if (sp > lim.maxSpeed) sp = lim.maxSpeed;
    ship.heading = h;
    ship.speed = sp;
    ship.vel = sp > 0 ? mul(norm(v), sp) : { x: 0, y: 0, z: 0 };   // 速度矢量独立，不绑定航向
    ship.omega = 0;
    ship.angularVelocity = { x: 0, y: 0, z: 0 };
    ship.flight = {
      version: 'newton-v1',
      speed: sp,
      maxSpeed: lim.maxSpeed,
      minSpeed: lim.minSpeed,
      desiredHeading: clone(h),      // 期望速度方向（供 HUD/日志）
      desiredSpeed: sp,
      omega: 0,                      // 最近一次 update 的有符号偏航角速度（°/实时秒）
      omegaVec: { x: 0, y: 0, z: 0 },// 最近一次 update 的角速度向量（rad/实时秒）
      attOmega: { x: 0, y: 0, z: 0 },// 姿态角速度（rad/实时秒，带角惯性）
      axisSign: null,                // 主推/反推喷嘴选择滞回状态
      lastAngleDeg: 0,               // 目标速度方向与当前速度方向夹角（°）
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
    dt = Math.min(dt, F.maxFrameDt);
    var n = Math.max(1, Math.ceil(dt / Math.max(1e-4, F.maxSubstep)));
    var h = dt / n;
    if (h <= 0) return;
    var worldDt = h * ts;

    // 1) 权威指令：desired = 期望「速度方向」，desiredSpeed = 期望速度大小
    var cmd = ship.maneuver && ship.maneuver.cmd;
    var rawD = cmd && valid(cmd.desired) ? norm(cmd.desired)
      : (ship.desired && len(ship.desired) > 1e-6 ? norm(ship.desired) : clone(fl.desiredHeading));
    var reqSpeed = cmd && cmd.desiredSpeed != null ? cmd.desiredSpeed : ship.desiredSpeed;
    if (!(reqSpeed >= 0) || !isFinite(reqSpeed)) reqSpeed = 0;
    var targetSpeed = clamp(reqSpeed, 0, lim.maxSpeed);
    var thrustAllowed = !cmd || cmd.thrustAllowed !== false;
    var turnScale = cmd && cmd.turnRateScale != null ? clamp(cmd.turnRateScale, 0, 1) : 1;
    // 姿态速率按舰体尺度缩放：小型艇敏捷、主力舰沉稳（限 12~45°/s）
    var rateDeg = turnRateDeg(ship);
    var maxTurnRate = rateDeg * Math.PI / 180 * turnScale; // rad/实时秒
    var angAccel = rateDeg * F.angAccelMult * Math.PI / 180 * Math.max(0.15, turnScale);
    var startHeading = clone(ship.heading);
    var startYaw = yawDeg(startHeading);
    var om = fl.attOmega || { x: 0, y: 0, z: 0 };
    var fuelLeft = ship.fuel == null || ship.fuel > 0;
    var totalAng = 0, throttleAcc = 0, totalDv = 0, lastSign = 1, lastEff = 0;

    for (var i = 0; i < n; i++) {
      var vel = ship.vel;
      var tvx = rawD.x * targetSpeed, tvy = rawD.y * targetSpeed, tvz = rawD.z * targetSpeed;
      var dvx = tvx - vel.x, dvy = tvy - vel.y, dvz = tvz - vel.z;
      var dvMag = Math.sqrt(dvx * dvx + dvy * dvy + dvz * dvz);
      var u = dvMag > 1e-9 ? { x: dvx / dvMag, y: dvy / dvMag, z: dvz / dvMag } : clone(ship.heading);

      // 2) 选择喷嘴：舰艏同向用 aft 主推，反向用 fore 反推（制动无需掉头）；
      //    ±20° 滞回：Δv 方向接近侧向时不会在主推/反推之间来回翻转姿态目标
      var dotHU = dot(ship.heading, u);
      if (fl.axisSign == null) fl.axisSign = dotHU >= 0 ? 1 : -1;
      else if (dotHU * fl.axisSign < -0.15) fl.axisSign = -fl.axisSign;
      var sign = fl.axisSign;
      var targetHeading = dvMag > 1e-9 ? clampPitch(mul(u, sign), F.pitchLimitY) : clone(ship.heading);

      // 3) 姿态动力学：角加速度受限、无阻尼；到位后 RCS 反推停转
      var angErr = angleBetween(ship.heading, targetHeading);
      if (maxTurnRate > 0 && angErr > 1e-7) {
        var axis = shortestAxis(ship.heading, targetHeading);
        var wMag = Math.min(maxTurnRate, Math.sqrt(2 * angAccel * angErr), angErr * F.attGain);
        var tgx = axis.x * wMag, tgy = axis.y * wMag, tgz = axis.z * wMag;
        var ddx = tgx - om.x, ddy = tgy - om.y, ddz = tgz - om.z;
        var dl = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz);
        var mx = angAccel * h;
        if (dl > mx) { var kq = mx / dl; ddx *= kq; ddy *= kq; ddz *= kq; }
        om.x += ddx; om.y += ddy; om.z += ddz;
      } else {
        var oml0 = Math.sqrt(om.x * om.x + om.y * om.y + om.z * om.z);
        var mx0 = angAccel * h;
        if (oml0 > 1e-12) {
          var kk = oml0 > mx0 ? (oml0 - mx0) / oml0 : 0;
          om.x *= kk; om.y *= kk; om.z *= kk;
        }
      }
      var oml = Math.sqrt(om.x * om.x + om.y * om.y + om.z * om.z);
      if (maxTurnRate > 0 && oml > maxTurnRate) {
        var kc = maxTurnRate / oml; om.x *= kc; om.y *= kc; om.z *= kc; oml = maxTurnRate;
      }
      if (oml > 1e-9) {
        var step = Math.min(oml * h, Math.PI * 0.9);
        ship.heading = norm(rotateAbout(ship.heading, { x: om.x / oml, y: om.y / oml, z: om.z / oml }, step));
        ship.heading = clampPitch(ship.heading, F.pitchLimitY);
        totalAng += step;
      }

      // 4) 推力：主推沿 ±舰艏（cosθ 有效）；RCS 可提供受限侧向平移，无需等舰体转到位
      if (dvMag > 1e-9 && thrustAllowed && fuelLeft && lim.maxAccel > 1e-9) {
        var ax = mul(ship.heading, sign);
        var effMain = Math.max(0, dot(ax, u));
        var effTot = effMain > F.coneCos ? effMain : 0;
        var perp = Math.sqrt(Math.max(0, 1 - effMain * effMain));
        effTot = Math.min(1, effTot + F.rcsThrustRatio * perp);
        if (effTot > 1e-6) {
          var dvStep = Math.min(dvMag, lim.maxAccel * effTot * h);
          var nv = { x: vel.x + u.x * dvStep, y: vel.y + u.y * dvStep, z: vel.z + u.z * dvStep };
          var ns = len(nv);
          if (ns > lim.maxSpeed) nv = mul(nv, lim.maxSpeed / ns);
          var applied = Math.sqrt((nv.x - vel.x) * (nv.x - vel.x) + (nv.y - vel.y) * (nv.y - vel.y) + (nv.z - vel.z) * (nv.z - vel.z));
          if (applied > 1e-12) {
            ship.vel = nv;
            totalDv += applied;
            lastSign = sign; lastEff = effTot;
            var burn = c.propT * applied / Math.max(1, c.dv);
            if (ship.fuel != null) {
              ship.fuel = Math.max(0, ship.fuel - burn);
              if (ship.fuel <= 0) fuelLeft = false;
            }
            ship.dvUsed = (ship.dvUsed || 0) + applied;
            throttleAcc += effTot / n;
          }
        }
      }

      // 5) 位置积分：世界时间步；速度独立于姿态
      ship.pos.x += ship.vel.x * worldDt;
      ship.pos.y += ship.vel.y * worldDt;
      ship.pos.z += ship.vel.z * worldDt;
    }

    // 6) RCS 姿态工质：按累计角位移计费（转向不再免费）
    if (totalAng > 0 && ship.fuel != null && ship.fuel > 0) {
      var rcsDv = totalAng * F.rcsCostK;
      var rburn = c.propT * rcsDv / Math.max(1, c.dv);
      ship.fuel = Math.max(0, ship.fuel - rburn);
      ship.dvUsed = (ship.dvUsed || 0) + rcsDv;
    }

    // 7) 回写兼容字段
    var sp = len(ship.vel);
    fl.speed = sp;
    fl.desiredHeading = clone(rawD);
    fl.desiredSpeed = targetSpeed;
    fl.attOmega = om;
    fl.omega = dt > 0 ? wrapDeg(yawDeg(ship.heading) - startYaw) / dt : 0;
    fl.omegaVec = { x: om.x, y: om.y, z: om.z };
    fl.lastAngleDeg = sp > 1e-6 ? angleBetween(norm(ship.vel), rawD) * 180 / Math.PI : 0;
    ship.speed = sp;
    ship.omega = fl.omega;
    ship.angularVelocity = fl.omegaVec;
    ship.throttle = thrustAllowed ? clamp(throttleAcc, 0, 1) : 0;
    ship.thrustDir = lastSign < 0 ? mul(ship.heading, -1) : clone(ship.heading);
    if (ship.maneuver) {
      if (totalDv > 1e-9) {
        ship.maneuver.thrustSign = lastSign;
        ship.maneuver.nozzleGroup = lastSign > 0 ? 'aft' : 'fore';
      } else if (!thrustAllowed) {
        ship.maneuver.nozzleGroup = null;
      }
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
    turnRateDeg: turnRateDeg,
    update: update,
    selectTarget: selectTarget,
    snapshot: snapshot,
    wrapDeg: wrapDeg,
    rotateToward: rotateToward,
    clampPitch: clampPitch
  };
})(typeof window !== 'undefined' ? window : globalThis);
