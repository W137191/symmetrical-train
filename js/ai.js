/* 舰船主控 AI：读取导演相位 + 感知结果，输出战术意图；锁定目标后保持稳定 */
(function (global) {
  'use strict';

  function v(x, y, z) { return { x: x, y: y, z: z }; }
  function dist(a, b) { var x = a.x - b.x, y = a.y - b.y, z = a.z - b.z; return Math.sqrt(x * x + y * y + z * z); }
  function norm(v) { var m = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) || 1; return { x: v.x / m, y: v.y / m, z: v.z / m }; }
  function toward(a, b) { return norm({ x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }); }
  function away(a, b) { return norm({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }); }
  // 稳定唯一编号：用于绕行相位/方向与编队槽位，必须全舰队唯一。
  // 旧代码用 ship.id.charCodeAt(1) 取 id 第一位数字，s1/s10/s11… 同号，
  // 导致多舰共享同一绕行相位与编队槽位、挤在同一位置互相穿插。
  function shipSeed(ship) { return (ship && ship.numId) || 1; }
  function orbit(ship, target) {
    var d = toward(ship.pos, target.pos);
    var side = norm({ x: -d.z, y: (shipSeed(ship) % 2 ? 0.12 : -0.12), z: d.x });
    return norm({ x: d.x * 0.2 + side.x * 0.9, y: d.y * 0.2 + side.y * 0.9, z: d.z * 0.2 + side.z * 0.9 });
  }

  /* 真空机动：脉冲点火 + 惯性滑行 + 中途刹车
   * 旧实现是「离目标远就全速冲、冲过头再全速掉头」的开关式控制，
   * 转向本身要花时间，掉头期间推力还在往错方向做功耗油，
   * 于是每次超调幅度越来越大，最终燃油烧光、整队以几十 km/s 漂出战场。
   * 这里改为速度反馈：先算出"这条距离该用多大速度飞"，再只对
   * 「期望速度 − 当前速度」这个差值点火，差值归零就停车滑行。 */
  // 多舰防重叠：按「两舰半长之和 × 余量」对邻近舰累加排斥速度，直接参与速度反馈，
  // 而不是只微调远处航路点（那样对实际 Δv 几乎没影响）。靠泊 / 补给跳过舰间排斥，
  // 但旗舰舰体始终是硬障碍——任何舰船都不允许穿过或贴在旗舰上。
  // 确定性引导状态：低通后的避让向量、连续绕行相位、平滑占位半径
  function guidanceOf(ship) {
    if (!ship.guidance) ship.guidance = {};
    return ship.guidance;
  }
  function orderChangedOf(ship, g) {
    if (g.order !== ship.order) { g.order = ship.order; return true; }
    return false;
  }
  function lowpass3(prev, raw, alpha) {
    if (!prev) return raw;
    return {
      x: prev.x + (raw.x - prev.x) * alpha,
      y: prev.y + (raw.y - prev.y) * alpha,
      z: prev.z + (raw.z - prev.z) * alpha
    };
  }

  /* 预测式避让：按最近会遇点（CPA）提前侧向绕行，而不是贴身才沿径向猛弹开。
     旧实现只用瞬时距离做平方根增益，两舰一接近就产生接近 180° 的期望方向翻转；
     现在叠加「未来 30 推演秒最近距离」+ 低通滤波，转向连续、可预测，同时保持零穿插。 */
  function separationVelocity(ship, sim, c, state, cap) {
    var docking = state === '靠泊泵注' || state === '待补给';
    var margin = CONFIG.VISUAL.separationMargin || 1.35;
    var lenA = CONFIG.visualLengthKm(ship.cls);
    // 牛顿惯性下 Δv 受推力限制：中等前瞻 + 相对速度感知的安全半径，避免长期强侧推抖动
    var Tlook = 480;
    var sx = 0, sy = 0, sz = 0;
    var g = guidanceOf(ship);
    g.urgent = [];

    sim.ships.forEach(function (o) {
      if (!o.alive || o === ship) return;
      var rx = ship.pos.x - o.pos.x, ry = ship.pos.y - o.pos.y, rz = ship.pos.z - o.pos.z;
      var vx = (ship.vel ? ship.vel.x : 0) - (o.vel ? o.vel.x : 0);
      var vy = (ship.vel ? ship.vel.y : 0) - (o.vel ? o.vel.y : 0);
      var vz = (ship.vel ? ship.vel.z : 0) - (o.vel ? o.vel.z : 0);
      var vv = vx * vx + vy * vy + vz * vz;
      var relSpeed = Math.sqrt(vv);
      var baseSafe = (lenA + CONFIG.visualLengthKm(o.cls)) * 0.5 * (docking ? 1.25 : Math.max(margin, 1.55));
      // 高速时按 12 推演秒的额外缓冲扩大安全半径，低速不触发
      var safe = baseSafe + relSpeed * 18;
      var t = vv > 1e-6
        ? Math.max(0, Math.min(Tlook, -(rx * vx + ry * vy + rz * vz) / vv))
        : 0;
      var fx = rx + vx * t, fy = ry + vy * t, fz = rz + vz * t;
      var df = Math.sqrt(fx * fx + fy * fy + fz * fz);
      var d0 = Math.sqrt(rx * rx + ry * ry + rz * rz);
      var w = df < safe ? (safe - df) / safe * 1.25 : 0;
      if (d0 < safe) {
        w = Math.max(w, (safe - d0) / safe * 2.0);
        g.urgent.push({ dir: d0 > 1e-3 ? { x: rx / d0, y: ry / d0, z: rz / d0 } : { x: 0, y: 1, z: 0 },
                        w: (safe - d0) / safe, safe: safe });
      }
      if (w <= 0.06) return;
      // 会遇点近于阈值时，绕行方向取当前相对位置的垂向旁路（确定性侧选，不随机）
      var dir;
      if (df > 1e-3) dir = { x: fx / df, y: fy / df, z: fz / df };
      else if (d0 > 1e-3) dir = { x: rx / d0, y: ry / d0, z: rz / d0 };
      else dir = { x: 0, y: (shipSeed(ship) % 2 ? 1 : -1), z: 0 };
      var mag = cap * (docking ? 1.1 : 1.05) * Math.pow(w, 0.5);
      sx += dir.x * mag; sy += dir.y * mag; sz += dir.z * mag;
      // 对向会遇：沿相对速度的固定侧向（左舷）绕行，双方自然分到相反侧，
      // 不靠径向急转，避免「迎面→180° 翻向」的突变
      var closing = -(rx * vx + ry * vy + rz * vz);
      if (closing > 0 && df < safe * 1.5) {
        var rvH = Math.sqrt(vx * vx + vz * vz) || 1;
        var lw = (safe * 1.5 - df) / (safe * 1.5) * Math.min(1, closing / Math.max(1, cap * 2));
        sx += (-vz / rvH) * cap * 0.9 * lw;
        sz += (vx / rvH) * cap * 0.9 * lw;
      }
    });

    // 旗舰胶囊体预测避让：把相对速度投影到胶囊法向，提前绕开舰体
    if (sim.base && sim.base.alive) {
      var near = CONFIG.flagshipNearest(ship.pos, sim.base.pos);
      var bSafe = near.radius + lenA * 0.5 * 1.25;
      var nvx = ship.vel ? ship.vel.x : 0, nvy = ship.vel ? ship.vel.y : 0, nvz = ship.vel ? ship.vel.z : 0;
      var nvv = nvx * nvx + nvy * nvy + nvz * nvz;
      var bt = nvv > 1e-6
        ? Math.max(0, Math.min(Tlook, -(near.x * nvx + near.y * nvy + near.z * nvz) / nvv))
        : 0;
      var px = near.x + nvx * bt, py = near.y + nvy * bt, pz = near.z + nvz * bt;
      var bd = Math.sqrt(px * px + py * py + pz * pz);
      var bw = bd < bSafe ? (bSafe - bd) / bSafe : 0;
      if (near.dist < bSafe) bw = Math.max(bw, (bSafe - near.dist) / bSafe * 1.4);
      if (bw > 0) {
        var bmag = cap * (0.3 + 0.9 * bw * bw);
        var bx, by, bz;
        if (bd > 1e-3) { bx = px / bd; by = py / bd; bz = pz / bd; }
        else if (near.dist > 1e-3) { bx = near.x / near.dist; by = near.y / near.dist; bz = near.z / near.dist; }
        else { bx = 0; by = 1; bz = 0; }
        sx += bx * bmag; sy += by * bmag; sz += bz * bmag;
      }
    }

    // 低通滤波（12 推演秒）：即使几何关系突变，避让向量也不会单帧翻面
    var alpha = 1 - Math.exp(-1 / 12);
    g.sep = lowpass3(g.sep, { x: sx, y: sy, z: sz }, alpha);
    var m = Math.sqrt(g.sep.x * g.sep.x + g.sep.y * g.sep.y + g.sep.z * g.sep.z);
    var lim = cap * (docking ? 1.5 : 1.25);
    if (m > lim) {
      var k = lim / m;
      g.sep.x *= k; g.sep.y *= k; g.sep.z *= k;
    }
    return g.sep;
  }

  /* 定点占位（真空版）：
     - opts.stop（靠泊/补给/警戒悬停）：进入 holdRadius 后目标速度 0，刹停后零推力惯性保持，
       稳态 |ds|=0 不烧油；外圈按制动曲线接近，避免冲过掉头。
     - 绕圈（非 stop）：恒定切向速度，半径误差只修正「方向」不修正「速度大小」，
       转向为运动学侧滑（|ds|≈0），故稳态绕圈不消耗推进剂。 */
  function stationKeep(ship, point, opts, cap, T) {
    var lim = FlightControl.limitsFor(ship);
    var holdR = opts.holdRadius || 2600;
    var dx = point.x - ship.pos.x, dz = point.z - ship.pos.z;
    var r = Math.sqrt(dx * dx + dz * dz);
    var vy = (point.y - ship.pos.y) * 0.002;
    if (opts.stop) {
      var vApp = r > holdR
        ? Math.min(cap, Math.sqrt(Math.max(0, 2 * lim.maxAccel * (r - holdR) * 0.75)))
        : 0;
      var ax = r > 1e-3 ? dx / r : 0, az = r > 1e-3 ? dz / r : 0;
      return { desired: norm({ x: ax, y: vy, z: az }), speed: vApp, r: r };
    }
    var sign = (shipSeed(ship) % 2) ? 1 : -1;
    var rx = r > 1e-3 ? dx / r : 1, rz = r > 1e-3 ? dz / r : 0;
    var tx = -rz * sign, tz = rx * sign;
    var vTan = Math.min(cap * 0.5, Math.max(0.5, cap * 0.35));
    var err = r - holdR;
    var radial = Math.max(-0.6, Math.min(0.6, err * 0.002));
    var vx = tx * vTan - rx * radial * vTan;
    var vz = tz * vTan - rz * radial * vTan;
    return { desired: norm({ x: vx, y: vy, z: vz }), speed: vTan, r: r };
  }
  function vWantOf(ship, r, cap, T, opts) {
    var a = CONFIG.CLASSES[ship.cls].accel;
    var vBrake = Math.sqrt(Math.max(0, 2 * a * Math.max(0, r - (opts.holdRadius || 2600)) * 0.75));
    return Math.min(2 * r / Math.max(1, T), cap, vBrake);
  }

  function navTo(ship, sim, point, opts, state) {
    var NAV = CONFIG.NAV;
    var c = CONFIG.CLASSES[ship.cls];
    var a = c.accel;                       // km/s²
    var d = { x: point.x - ship.pos.x, y: point.y - ship.pos.y, z: point.z - ship.pos.z };
    var r = Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z);
    var dir = r > 1 ? { x: d.x / r, y: d.y / r, z: d.z / r } : ship.heading;
    var T = Math.sqrt(Math.max(r, 1) / Math.max(1e-6, a)) * 2.4;
    T = Math.max(NAV.arriveMin, Math.min(NAV.arriveMax, T));
    var cap = opts.speedCap;
    var vBrake = Math.sqrt(Math.max(0, 2 * a * r * 0.75));
    var vWant = opts.stop ? 0 : Math.min(2 * r / T, cap, vBrake);

    // 靠泊 / 定点占位 / 一般导航分别合成唯一期望速度，再统一交给机动控制台仲裁
    var sep = separationVelocity(ship, sim, c, state, cap);
    var bv = opts.baseVel;
    var bx = bv && isFinite(bv.x) ? bv.x : 0, by = bv && isFinite(bv.y) ? bv.y : 0, bz = bv && isFinite(bv.z) ? bv.z : 0;
    var vx, vy, vz, mag;
    if (opts.stop) {
      var keep = stationKeep(ship, point, opts, cap, T);
      vx = keep.desired.x * keep.speed + (bv ? bx : 0) + sep.x;
      vy = keep.desired.y * keep.speed + (bv ? by : 0) + sep.y;
      vz = keep.desired.z * keep.speed + (bv ? bz : 0) + sep.z;
    } else {
      vx = dir.x * vWant + sep.x + bx;
      vy = dir.y * vWant + sep.y + by;
      vz = dir.z * vWant + sep.z + bz;
    }
    // 最小角度投影：已进入安全区时只补足向外的径向分量，既不硬推位置也不瞬翻航向
    var urgent = guidanceOf(ship).urgent || [];
    for (var ui = 0; ui < urgent.length; ui++) {
      var u = urgent[ui], ud = u.dir;
      var radial = vx * ud.x + vy * ud.y + vz * ud.z;
      var need = -radial + cap * 0.45 * u.w;
      if (need > 0) { vx += ud.x * need; vy += ud.y * need; vz += ud.z * need; }
    }
    mag = Math.sqrt(vx * vx + vy * vy + vz * vz);
    var desired = mag > 0.05
      ? { x: vx / mag, y: vy / mag, z: vz / mag }
      : { x: ship.heading.x, y: ship.heading.y, z: ship.heading.z };
    var maxPitch = (state === '靠泊泵注' || state === '待补给') ? 0.55 : 0.28;
    desired = clampPitch(desired, maxPitch, ship.heading);

    // 唯一权威入口：控制台决定状态迁移、停推与指令低通；飞控只负责积分
    var res = global.Maneuver ? Maneuver.step(ship, sim, {
      state: state, desired: desired, desiredSpeed: Math.max(FlightControl.limitsFor(ship).minSpeed, mag),
      thrustAllowed: opts.thrustAllowed
    }) : null;
    if (!global.Maneuver && state) ship.state = state;
    ship.flightCmd = {
      state: state || ship.state, desired: desired, speed: mag,
      vWant: vWant, r: r, code: res ? res.code : 'OK'
    };
    return { dv: mag, vWant: vWant, r: r, desired: desired, throttle: ship.throttle };
  }

  /* 轨道速度制导（牛顿模型专用）：直接输出「期望速度矢量」
     = 目标速度 + 恒定切向轨道速度 + 平滑径向修正 + 避让，
     取代「追逐移动航点」——避免航点逼近时目标速度骤降再骤升的顿挫节奏。 */
  function orbitNav(ship, sim, target, radius, cap, state) {
    var c = CONFIG.CLASSES[ship.cls];
    var dx = ship.pos.x - target.pos.x, dz = ship.pos.z - target.pos.z;
    var r = Math.sqrt(dx * dx + dz * dz) || 1;
    var rx = dx / r, rz = dz / r;
    var sign = (shipSeed(ship) % 2) ? 1 : -1;
    var tx = -rz * sign, tz = rx * sign;
    var lim = FlightControl.limitsFor(ship);
    var vOrb = Math.max(0.6, Math.min(cap * 0.85, lim.maxSpeed * 0.5));
    var vRad = Math.max(-cap * 0.5, Math.min(cap * 0.5, (r - radius) * 0.0012));
    var sep = separationVelocity(ship, sim, c, state, cap);
    var bv = target.vel || { x: 0, y: 0, z: 0 };
    var vx = bv.x + tx * vOrb + rx * vRad + sep.x;
    var vy = (target.pos.y - ship.pos.y) * 0.0006 + sep.y;
    var vz = bv.z + tz * vOrb + rz * vRad + sep.z;
    // 近距紧急径向投影：贴近安全区时强制补足向外分量，避免轨道交会穿插
    var urgent = guidanceOf(ship).urgent || [];
    for (var ui = 0; ui < urgent.length; ui++) {
      var uu = urgent[ui], ud = uu.dir;
      var radial = vx * ud.x + vy * ud.y + vz * ud.z;
      var need = -radial + cap * 0.55 * uu.w;
      if (need > 0) { vx += ud.x * need; vy += ud.y * need; vz += ud.z * need; }
    }
    var mag = Math.sqrt(vx * vx + vy * vy + vz * vz);
    var desired = mag > 0.05 ? { x: vx / mag, y: vy / mag, z: vz / mag } : ship.heading;
    desired = clampPitch(desired, 0.28, ship.heading);
    var res = global.Maneuver ? Maneuver.step(ship, sim, {
      state: state, desired: desired, desiredSpeed: mag
    }) : null;
    if (!global.Maneuver && state) ship.state = state;
    ship.flightCmd = {
      state: state || ship.state, desired: desired, speed: mag,
      vWant: vOrb, r: r, code: res ? res.code : 'OK'
    };
    return { dv: mag, vWant: vOrb, r: r, desired: desired, throttle: ship.throttle };
  }
  function clamp01(x) { return Math.max(0, Math.min(1, x)); }
  function relSpeed(a, b) {
    var dx = (a.vel ? a.vel.x : 0) - (b.vel ? b.vel.x : 0);
    var dy = (a.vel ? a.vel.y : 0) - (b.vel ? b.vel.y : 0);
    var dz = (a.vel ? a.vel.z : 0) - (b.vel ? b.vel.z : 0);
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  // 限制期望航向的俯仰分量：战术机动以 XZ 平面为主，残余的小幅垂直速度修正
  // 不应让舰艏突然指向 90° 上下（视觉上像乱飞/俯冲）。|y| 上限默认约 16°。
  function clampPitch(d, maxY, fallback) {
    var m = Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z);
    if (m < 1e-6) return fallback || { x: 1, y: 0, z: 0 };
    var x = d.x / m, y = d.y / m, z = d.z / m;
    if (Math.abs(y) <= maxY) return { x: x, y: y, z: z };
    var h = Math.sqrt(x * x + z * z);
    if (h < 1e-4) return fallback || { x: 1, y: 0, z: 0 };
    var k = Math.sqrt(Math.max(0, 1 - maxY * maxY)) / h;
    return { x: x * k, y: y > 0 ? maxY : -maxY, z: z * k };
  }

  // 战场特征速度：由作战空域尺度与相位时长推出，再按该舰 Δv 预算封顶。
  // 巡航速度不能只看"战场多大"，还要看"这艘船总共能改多少速度"：
  // 盾蜂/刺蜂全舰只有 180~210 km/s 的 Δv，若按主力舰的 22 km/s 巡航，
  // 几次掉头修正就把推进剂烧光，之后只能以惯性漂出取景范围。
  function fieldSpeed(sim, c, mult) {
    var NAV = CONFIG.NAV;
    var scale = CONFIG.DIRECTOR.battlefieldRadius;
    var dur = Math.max(600, CONFIG.DIRECTOR.brakeStartAt);
    var roleMult = c.role === '无人攻击艇' ? 1.15 : 1;
    var nominal = (scale / dur) * NAV.speedCap * (mult || 1) * roleMult;
    var budget = c.dv * 0.075;
    return Math.min(nominal, budget);
  }

  // 绕行角速度：切向速度 ω·r 不得超过该舰巡航速度上限的一半，
  // 否则航路点永远追不上，舰船只会持续全速加速直到烧光燃料。
  function orbitOmega(ship, c, radius, cap) {
    var want = 0.0022 / Math.max(0.4, c.size);
    var limit = (cap * 0.5) / Math.max(1000, radius);
    return Math.min(want, limit);
  }
  function pickTarget(ship, enemies, tac) {
    if (tac.focusLowest) {
      return enemies.reduce(function (a, b) { return (a.hull / a.maxHull) < (b.hull / b.maxHull) ? a : b; });
    }
    // 按威胁排序：原表用的是 '护卫舰' 这种角色名，而 CLASSES 的键是 '剃刀级'，
    // 查表永远拿到 undefined，等于所有目标优先级相同、随机打。
    var priority = { '磐石级': 6, '长矛级': 6, '剃刀级': 4, 'NPB-160': 5, '盾蜂': 2, '刺蜂': 1, '补给艇': 3 };
    return enemies.reduce(function (a, b) { return (priority[b.cls] || 0) > (priority[a.cls] || 0) ? b : a; });
  }

  // 绕目标轨道航路点：以世界 XZ 平面为基准、按舰号唯一相位分布，并保持本舰当前高度。
  // 旧实现用「当前舰-目标径向向量」现算平面基，航向目标随自身位置滚动，
  // 且种子取 id 第一位导致多舰共享相位/方向，舰群挤成一团互相穿插；
  // 现改为水平圆周 + 唯一相位槽位（相邻相位差 0.618 rad）。
  // 高度固定在本舰当前 y，水平半径按 rH = √(r² − Δy²) 反算，使 3D 距离仍等于 r，
  // 舰船不再为了对齐目标高度在末端垂直俯冲/仰冲，舰艏始终保持接近水平。
  function orbitWaypoint(ship, tp, radius, sim, omega) {
    var seed = shipSeed(ship);
    var dirSign = seed % 2 ? 1 : -1;
    var g = guidanceOf(ship);
    var dt = sim ? Math.max(0, sim.time - (g.orbitAt || 0)) : 0;
    g.orbitAt = sim ? sim.time : 0;
    // 连续积分绕行相位：相位/半径/角速度变化时航路点不会瞬移
    if (g.orbitPhase == null) g.orbitPhase = seed * 0.6180339887;
    g.orbitPhase += omega * dt;
    var ang = dirSign * g.orbitPhase;
    var dy = ship.pos.y - tp.y;
    var rH = Math.sqrt(Math.max(radius * radius * 0.35, radius * radius - dy * dy));
    var wobble = Math.sin(ang * 0.5 + seed * 1.37) * radius * 0.01;
    return {
      x: tp.x + Math.cos(ang) * rH,
      y: ship.pos.y + wobble,
      z: tp.z + Math.sin(ang) * rH
    };
  }

  // 接近入轨点：沿「目标→本舰」的当前水平径向，停在目标外 radius 处，高度保持本舰当前值。
  // 这样舰船始终朝目标径向接近（CHARGE 语义明确、不会偏离或从目标正上/下方垂直俯冲），
  // 到达占位带后再切换到本舰唯一相位的绕行槽位。
  function entryWaypoint(ship, tp, radius) {
    var dx = ship.pos.x - tp.x, dz = ship.pos.z - tp.z;
    var m = Math.sqrt(dx * dx + dz * dz);
    if (m < 1e-3) {
      var a = (shipSeed(ship) % 2 ? 1 : -1) * shipSeed(ship) * 0.618;
      dx = Math.cos(a); dz = Math.sin(a); m = 1;
    }
    return { x: tp.x + dx / m * radius, y: ship.pos.y, z: tp.z + dz / m * radius };
  }

  // 把航路点夹回作战空域内，任何机动目标都不允许落在战场之外
  function leash(p, base, R) {
    var dx = p.x - base.x, dy = p.y - base.y, dz = p.z - base.z;
    var d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d <= R || d < 1) return p;
    var k = R / d;
    return { x: base.x + dx * k, y: base.y + dy * k, z: base.z + dz * k };
  }
  function stableTarget(ship, enemies, tac, sim) {
    if (global.FlightControl && global.FlightControl.selectTarget) {
      var pickFn = function () { return pickTarget(ship, enemies, tac); };
      var scoreFn;
      if (tac && tac.focusLowest) {
        // 集火最残血：血量越低评分越高
        scoreFn = function (t) { return t.maxHull ? 1 - t.hull / t.maxHull : 0.5; };
      } else {
        // 威胁优先：主力舰 > 电子舰 > 护卫舰 > 补给艇
        var PR = { '磐石级': 1.0, '长矛级': 0.95, 'NPB-160': 0.72, '剃刀级': 0.56, '补给艇': 0.3, '盾蜂': 0.2, '刺蜂': 0.1 };
        scoreFn = function (t) { return (PR[t.cls] || 0.3) + 0.05 * (t.maxHull ? t.hull / t.maxHull : 1); };
      }
      var chosen = FlightControl.selectTarget(ship, sim, enemies, pickFn, scoreFn);
      if (chosen) return chosen;
    }
    var cur = enemies.find(function (s) { return s.id === ship.targetId; });
    if (cur) return cur;
    var pick = pickTarget(ship, enemies, tac);
    ship.targetId = pick.id;
    return pick;
  }

  // 己方锚点：无人艇的 Δv 只有 180~210 km/s，横跨十万公里战场在物理上飞不完。
  // 因此无人艇必须锚定在己方主力附近作战。但锚点本身也要锁在战场内——
  // 否则主力舰一撤退，无人艇就会跟着追出几十万公里，把推进剂烧光。
  function anchorOf(ship, sim, BOUND) {
    var base = sim.base.pos;
    var a = ship.anchorId ? sim.ships.find(function (s) { return s.id === ship.anchorId && s.alive; }) : null;
    if (!a) {
      var best = null, bd = Infinity;
      sim.ships.forEach(function (s) {
        if (!s.alive || s.side !== ship.side || s === ship) return;
        var role = CONFIG.CLASSES[s.cls].role;
        if (role !== '主力舰' && role !== '护卫舰') return;
        var d = dist(ship.pos, s.pos);
        if (d < bd) { bd = d; best = s; }
      });
      a = best;
      if (a) ship.anchorId = a.id;
    }
    var p = a ? a.pos : base;
    // 锚点不能直接跟着某艘主力舰跑。实测过：蓝方磐石级失超后漂到 26.7 万公里外，
    // 13 艘盾蜂一路追到 15 万公里处集体烧光燃料——整局在赶路，一艘没参战。
    // 无人艇的 Δv 只有 180~210 km/s，正确定位是守在旗舰外围的防空/突击圈，
    // 半径取战术配置的 droneLeash（与近防、突防距离同量级），并以战场边界兜底。
    var leashR = (CONFIG.TACTICS[ship.side] || {}).droneLeash || 28000;
    return leashTo(p, base, Math.min(leashR * 1.25, BOUND * 0.5));
  }

  // 把点收束到锚点半径内（用于无人艇活动范围）
  function leashTo(p, center, R) {
    var dx = p.x - center.x, dy = p.y - center.y, dz = p.z - center.z;
    var d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d <= R || d < 1) return p;
    var k = R / d;
    return { x: center.x + dx * k, y: center.y + dy * k, z: center.z + dz * k };
  }

  function decide(ship, sim) {
    var c = CONFIG.CLASSES[ship.cls];
    var tac = CONFIG.TACTICS[ship.side];
    var D = CONFIG.DIRECTOR;
    var fuelRatio = ship.fuel / c.propT;
    var hullRatio = ship.hull / ship.maxHull;
    var cap = fieldSpeed(sim, c, 1);
    // 玩家战术指令覆盖：order 由 UI 下达，默认 AUTO 时完全走原 AI，守既有基线。
    // FOCUS 锁定玩家指定目标 / HOLDFIRE 停火 / WITHDRAW 撤退 / CHARGE·HOLD 改站位。
    var order = ship.order || 'AUTO';
    ship.fireIntent = false;
    ship.desired = ship.heading;
    ship.desiredSpeed = ship.speed != null ? ship.speed : 0;

    // 活动中心：无人艇锚定己方主力，其余单位锚定旗舰。
    // 二者的活动半径不同——无人艇的 Δv 只够在小范围内机动。
    var BOUND = CONFIG.DIRECTOR.battlefieldRadius;
    var isDrone = c.role === '无人攻击艇' || c.role === '无人辅助舰';
    var center = isDrone ? anchorOf(ship, sim, BOUND) : sim.base.pos;
    var leashR = isDrone ? Math.min(BOUND, tac.droneLeash || 28000) : BOUND;
    var dCenter = dist(ship.pos, center);

    // 0. 边界兜底：漂出活动范围的舰船一律召回。
    //    没有这一条，一次机动失误就会让舰船以几十 km/s 一路飞出取景范围，
    //    画面变成"只剩旗舰的空战场"。
    if (dCenter > leashR && ship.state !== '脱离战场') {
      ship.targetId = null;
      // 归位点必须是范围内的固定点。若写成"回一半距离"，当舰已在 45 万公里外时
      // 目标点仍在 22 万公里外——又是一个追不到的移动靶，舰船只会一路烧油。
      var home = isDrone
        ? leashTo(center, sim.base.pos, BOUND * 0.85)
        : leashTo({
            x: sim.base.pos.x + (ship.pos.x - sim.base.pos.x) * 0.45,
            y: sim.base.pos.y + (ship.pos.y - sim.base.pos.y) * 0.45,
            z: sim.base.pos.z + (ship.pos.z - sim.base.pos.z) * 0.45
          }, sim.base.pos, BOUND * 0.6);
      navTo(ship, sim, home, { speedCap: cap * 1.1 }, '战场归位');
      return;
    } else if (dCenter > leashR * 0.8 && ship.throttle > 0.5) {
      // 接近边线时不再往外加速
      ship.throttle = 0.2;
    }

    // 1. 燃料告急 / 补给艇主动靠泊
    if (c.canTransfer) {
      var needy = null, best = Infinity;
      // 先沿用手头伙伴：燃料缺口舰很多且会移动，每帧选「最近缺油舰」会不断换目标、
      // 在两三艘之间来回追却永远靠不上泊；伙伴未加满（<99%）前保持同一目标。
      if (ship.partnerId) {
        var cur = sim.ships.find(function (s) { return s.id === ship.partnerId; });
        if (cur && cur.alive && cur.side === ship.side && !cur.transferDone) {
          var rr = cur.fuel / CONFIG.CLASSES[cur.cls].propT;
          var dd = dist(ship.pos, cur.pos);
          if (rr < 0.99 && dd < 160000) { needy = cur; best = dd; }
        }
      }
      if (!needy) sim.ships.forEach(function (s) {
        if (!s.alive || s.side !== ship.side || s === ship || s.transferDone) return;
        var r = s.fuel / CONFIG.CLASSES[s.cls].propT;
        var d = dist(ship.pos, s.pos);
        if (r < 0.92 && d < 160000 && d < best) { best = d; needy = s; }
      });
      if (needy) {
        ship.partnerId = needy.id;
        // 靠泊要先对齐相对速度，否则会以几十 km/s 冲过去再折回来。
        // 停止条件带滞回：已经进入靠泊制动区间后，直到拉远到 9000 km 以上才重新加速，
        // 避免 4200 km 阈值附近来回切换目标方向（期望航向反复 180° 翻转导致原地打转）。
        // 制动提前量按相对速度的刹车距离计算：相对速度差 30~45 km/s 时刹车要飞上万公里，
        // 若只在 4200 km 才停推，必然冲过伙伴再掉头，永远靠不上泊。
        var relN = relSpeed(ship, needy);
        if (ship.state !== '靠泊泵注') ship.dockBrake = false;
        var trigN = 8200 + relN * relN / (2 * Math.max(0.005, c.accel)) * 0.8;
        if (!ship.dockBrake && (best < 8200 || (ship.state === '靠泊泵注' && best < trigN))) ship.dockBrake = true;
        if (ship.dockBrake && best > 9600 && relN < 1.5) ship.dockBrake = false;
        navTo(ship, sim, needy.pos, { speedCap: cap * 0.95, stop: !!ship.dockBrake, holdRadius: 7000, baseVel: needy.vel }, '靠泊泵注');
        return;
      }
      ship.partnerId = null;
    } else if (fuelRatio < 0.34) {
      var tanker = null, bd = Infinity;
      // 求援目标同样保持粘性，避免在多个补给艇之间来回切换
      if (ship.partnerId) {
        var curT = sim.ships.find(function (s) { return s.id === ship.partnerId; });
        if (curT && curT.alive && curT.side === ship.side && CONFIG.CLASSES[curT.cls].canTransfer && curT.fuel > 200) {
          tanker = curT; bd = dist(ship.pos, curT.pos);
        }
      }
      if (!tanker) sim.ships.forEach(function (s) {
        if (!s.alive || s.side !== ship.side || !CONFIG.CLASSES[s.cls].canTransfer) return;
        var d = dist(ship.pos, s.pos);
        if (s.fuel > 200 && d < bd) { bd = d; tanker = s; }
      });
      if (tanker) {
        ship.partnerId = tanker.id;
        var relT = relSpeed(ship, tanker);
        if (ship.state !== '待补给') ship.tankerBrake = false;
        var trigT = 8000 + relT * relT / (2 * Math.max(0.005, c.accel)) * 0.8;
        if (!ship.tankerBrake && (bd < 8000 || (ship.state === '待补给' && bd < trigT))) ship.tankerBrake = true;
        if (ship.tankerBrake && bd > 9600 && relT < 1.5) ship.tankerBrake = false;
        navTo(ship, sim, tanker.pos, { speedCap: cap * 0.85, stop: !!ship.tankerBrake, holdRadius: 7000, baseVel: tanker.vel }, '待补给');
        return;
      }
    }

    // 2. 过热 / 工质耗尽：停推滑行散热，保持当前航向，不点燃也不原地转向。
    //    进入阈值 84、退出阈值 62 且最短驻留 45 推演秒，由 Maneuver.step 统一仲裁；
    //    杜绝「散热 ↔ 交战」每几步来回翻转与拒绝后仍点火。
    var inCool = ship.state === '散热' || ship.state === '工质耗尽 · 冷漂';
    if ((ship.heat > 84 || (inCool && ship.heat > 62)) && order !== 'WITHDRAW') {
      var coolState = ship.coolant <= 0.01 ? '工质耗尽 · 冷漂' : '散热';
      var curH = ship.heading;
      if (global.Maneuver) {
        Maneuver.step(ship, sim, { state: coolState, desired: curH, desiredSpeed: ship.speed, freeze: true, thrustAllowed: false });
      } else {
        ship.state = coolState; ship.desired = curH;
      }
      return;
    }

    // 3. 战损撤退：脱离点必须固定。若写成"当前位置+远离方向×距离"，
    //    目标点会随舰船前进而前移，变成永远追不到的移动点，舰船只会一路加速漂出战场。
    if (hullRatio < tac.retreatHull || ship.nozzleHp <= 0 || order === 'WITHDRAW') {
      var retreatState = order === 'WITHDRAW' && hullRatio >= tac.retreatHull ? '受令撤退' : '脱离战场';
      if (ship.nozzleHp <= 0) {
        if (global.Maneuver) Maneuver.step(ship, sim, { state: '喷嘴失能 · 冷漂', desired: ship.heading, freeze: true, thrustAllowed: false });
        else ship.state = '喷嘴失能 · 冷漂';
        return;
      }
      if (!ship.retreatPoint) {
        var awayDir = away(ship.pos, sim.base.pos);
        ship.retreatPoint = leashTo({
          x: sim.base.pos.x + awayDir.x * 90000,
          y: ship.pos.y,   // 同高度水平撤离，避免大仰角/俯冲
          z: sim.base.pos.z + awayDir.z * 90000
        }, sim.base.pos, BOUND * 0.9);
        ship.retreatAt = sim.time;
      }
      // 撤到边线后原地待命，不再继续往外跑
      var far = dist(ship.pos, ship.retreatPoint) < 9000 || sim.time - ship.retreatAt > 1800;
      navTo(ship, sim, ship.retreatPoint, { speedCap: cap * 1.05, stop: far }, retreatState);
      return;
    }

    // 4. 感知到敌人：锁定后保持稳定，按武器射程分层站位
    var enemies = sim.detectedEnemies(ship);
    if (enemies.length) {
      var target = stableTarget(ship, enemies, tac, sim);
      // 集火指令：锁定玩家指定目标（存活、敌对），覆盖 AI 的威胁排序
      if (order === 'FOCUS' && ship.orderTargetId) {
        var forced = sim.getTarget(ship.orderTargetId);
        if (forced && forced.alive && forced.side !== ship.side) target = forced;
      }
      // 停火指令：保持占位但不点火开火（近防仍自动工作）
      ship.fireIntent = order !== 'HOLDFIRE';
      var d = dist(ship.pos, target.pos);
      var hold = tac.holdRange;
      // 末段不再把主力舰压到十几公里贴身肉搏，保持与中近程武器射程匹配的交战带
      if (c.role === '主力舰') hold *= sim.director.phase >= 6 ? 0.82 : 1.10;
      if (c.role === '无人攻击艇') hold *= 0.95;
      if (c.role === '无人辅助舰') hold *= 0.22;
      // 突击=压近占位线激进接敌；据守=拉远占位线保持距离
      if (order === 'CHARGE') hold *= 0.55;
      else if (order === 'HOLD') hold *= 1.6;
      // 占位半径低通（90 推演秒）：导演相位 / 指令切换时轨道半径渐变，航路点不瞬移
      var g = guidanceOf(ship);
      if (g.hold == null || orderChangedOf(ship, g)) g.hold = hold;
      else g.hold += (hold - g.hold) * (1 - Math.exp(-1 / 90));
      hold = g.hold;
      // 横向绕行角速度：按该舰巡航能力封顶，艇级快、主力舰慢
      var omega = orbitOmega(ship, c, hold, cap);
      if (d > hold * 1.25) {
        // 接近目标是「当前径向的入轨点」而不是目标质心或远端槽位：
        // 避免垂直俯冲与多舰直线撞向同一目标，同时保证 CHARGE 压近时航向确实指向目标。
        var slotIn = leashTo(entryWaypoint(ship, target.pos, hold * 1.15), center, leashR);
        navTo(ship, sim, slotIn, { speedCap: cap }, '接近');
      } else if (d < hold * 0.55) {
        // 规避：直接指令外扩轨道速度（恒定切向 + 径向修正），不再追移动航点
        if (!ship.evasivePoint || dist(ship.pos, ship.evasivePoint) < 7000) {
          ship.evasivePoint = leashTo(orbitWaypoint(ship, target.pos, hold * 1.05, sim, omega), center, leashR);
        }
        orbitNav(ship, sim, target, hold * 1.05, cap * 0.95, '规避');
      } else {
        orbitNav(ship, sim, target, hold, cap * 0.72, '交战');
      }
      fireAt(ship, sim, target, d, c, tac, D);
      return;
    }

    // 5. 未发现目标：按导演相位推进
    var objective;
    if (ship.side === 'red') {
      var flank = (shipSeed(ship) % 2 ? 1 : -1);
      var standoff = D.standoffEarly;
      if (sim.director.suppressing && !sim.director.suppressed) {
        // 压制阶段：停在主炮组射程之外，用速度反馈贴着占位线，不再全速冲过头
        var holdX = sim.base.pos.x - D.suppressHoldRange;
        navTo(ship, sim, { x: holdX, y: ship.pos.y, z: ship.pos.z },
          { speedCap: cap * 0.9, stop: Math.abs(holdX - ship.pos.x) < 3000 }, '远距压制占位');
        return;
      } else {
        if (sim.director.phase >= 6) standoff = D.standoffLate;
        // 按唯一舰号分配弧形编队槽位：4 列 × 2~3 排，相邻槽位 ≥ 1.2 万 km（≈ 10 场景单位），
        // 远大于舰体长度；旧写法同 flank 的舰全部共享 1 个点，靠硬碰撞互相推挤、原地乱抖。
        var rIdx = shipSeed(ship) - 1;
        var fl = rIdx % 2 ? 1 : -1;
        var rank = Math.floor(rIdx / 2);
        var rCol = rank % 3, rRow = Math.floor(rank / 3);
        var ang = fl * (0.14 + rCol * 0.26);
        var rRad = standoff + rRow * 15000;
        objective = {
          x: sim.base.pos.x - Math.cos(ang) * rRad,
          y: ship.pos.y,   // 保持当前高度水平占位，不再俯冲/爬升到固定高度
          z: sim.base.pos.z + Math.sin(ang) * rRad * 0.55
        };
      }
    } else {
      // 我方警戒编队：旗舰舰艏前方 4 列 × 3 排固定槽位，间距 1.3~1.4 万 km，
      // 避免多舰抢占同一占位点后在硬防撞约束下互相推挤、挤成一团。
      var bIdx = shipSeed(ship) - 1;
      var bCol = bIdx % 4, bRow = Math.floor(bIdx / 4) % 3;
      objective = {
        x: sim.base.pos.x - 22000 - bRow * 14000,
        y: ship.pos.y,   // 保持当前高度水平布阵，避免近距垂直俯冲
        z: sim.base.pos.z + (bCol - 1.5) * 13000
      };
    }
    var od = dist(ship.pos, objective);
    // 抵达占位点后进入制动待命；滞回区间 2600→9000 km，避免制动滑出阈值后
    // 立刻反向加速回来、反复翻转期望航向的极限环。
    if (od < 2600 || (ship.state === '警戒待命' && od < 9000)) {
      navTo(ship, sim, objective, { speedCap: cap * 0.3, stop: true }, '警戒待命');
      return;
    }
    // 占位切换带滞回：进入减速占位 ≤12000 km，退回推进 ≥17000 km，
    // 避免在速度下限附近反复跨越同一阈值造成状态乒乓
    var enterBrake = od < 12000;
    var leaveBrake = od > 17000;
    var brakeState = ship.state === '减速占位' ? !leaveBrake : enterBrake;
    var cruiseState = (tac.stealthApproach && !sim.director.ignited && c.stealth > 0.28) ? '静默滑行'
      : (brakeState ? '减速占位' : '推进');
    navTo(ship, sim, objective, {
      speedCap: cruiseState === '静默滑行' ? cap * 0.22 : cap
    }, cruiseState);
    if (ship.state === '静默滑行') ship.stealthPhase = 'COLD';
  }

  /* 开火决策：按交战距离挑武器，避免用 LR-1 打近距、也避免远距干等 */
  function fireAt(ship, sim, target, d, c, tac, D) {
    var intensity = sim.director.strike ? 1 : sim.director.phase >= 4 ? 0.75 : 0.4;
    if (sim.rand() >= intensity) return;
    // 读取舰艇当前挂载表（含「军械补给」动态换装的新武器）
    var loadout = ship.loadout || c.missiles;
    for (var i = 0; i < loadout.length; i++) {
      var w = loadout[i];
      if (w.type === 'LR-1' && !sim.director.lr1Fired) continue;
      if (ship.stock[w.type] <= 0 || ship.cooldown[w.type] > 0) continue;
      var wr = CONFIG.WEAPONS[w.type].range;
      if (d >= wr) continue;
      // 距离分层：远距用远程弹，近距省下 LR-1；无制导动能弹只在较近时打，免得白飞
      if (w.type === 'LR-1' && d < wr * 0.35 && ship.stock['SR-1'] > 0) continue;
      if (CONFIG.WEAPONS[w.type].seeker === 0 && d > wr * 0.7) continue;
      var type = w.type;
      if (sim.director.strike && sim.rand() < D.decoyRatio) {
        type = 'DECOY';
        ship.stock['DECOY'] = (ship.stock['DECOY'] || 0) + 1;
      }
      sim.launchMissile(ship, target, type);
      return;
    }
  }

  global.AI = { decide: decide };
})(window);
