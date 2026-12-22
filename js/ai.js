/* 舰船主控 AI：读取导演相位 + 感知结果，输出战术意图；锁定目标后保持稳定 */
(function (global) {
  'use strict';

  function v(x, y, z) { return { x: x, y: y, z: z }; }
  function dist(a, b) { var x = a.x - b.x, y = a.y - b.y, z = a.z - b.z; return Math.sqrt(x * x + y * y + z * z); }
  function norm(v) { var m = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) || 1; return { x: v.x / m, y: v.y / m, z: v.z / m }; }
  function toward(a, b) { return norm({ x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }); }
  function away(a, b) { return norm({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }); }
  function orbit(ship, target) {
    var d = toward(ship.pos, target.pos);
    var side = norm({ x: -d.z, y: (ship.id.charCodeAt(1) % 2 ? 0.12 : -0.12), z: d.x });
    return norm({ x: d.x * 0.2 + side.x * 0.9, y: d.y * 0.2 + side.y * 0.9, z: d.z * 0.2 + side.z * 0.9 });
  }

  /* 真空机动：脉冲点火 + 惯性滑行 + 中途刹车
   * 旧实现是「离目标远就全速冲、冲过头再全速掉头」的开关式控制，
   * 转向本身要花时间，掉头期间推力还在往错方向做功耗油，
   * 于是每次超调幅度越来越大，最终燃油烧光、整队以几十 km/s 漂出战场。
   * 这里改为速度反馈：先算出"这条距离该用多大速度飞"，再只对
   * 「期望速度 − 当前速度」这个差值点火，差值归零就停车滑行。 */
  function navTo(ship, point, opts) {
    var NAV = CONFIG.NAV;
    var c = CONFIG.CLASSES[ship.cls];
    var a = c.accel;                       // km/s²
    var d = { x: point.x - ship.pos.x, y: point.y - ship.pos.y, z: point.z - ship.pos.z };
    var r = Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z);
    var dir = r > 1 ? { x: d.x / r, y: d.y / r, z: d.z / r } : ship.heading;

    // 时间预算：加减速对称剖面至少需要 T ≥ 2√(r/a)，取 2.4 倍留控制余量
    var T = Math.sqrt(Math.max(r, 1) / Math.max(1e-6, a)) * 2.4;
    T = Math.max(NAV.arriveMin, Math.min(NAV.arriveMax, T));

    // 期望速度：对称剖面峰值 2r/T，再受战场速度上限约束
    var cap = opts.speedCap;
    var vWant = Math.min(2 * r / T, cap);
    if (opts.stop) vWant = 0;
    var vx = dir.x * vWant, vy = dir.y * vWant, vz = dir.z * vWant;

    var dvx = vx - ship.vel.x, dvy = vy - ship.vel.y, dvz = vz - ship.vel.z;
    var dv = Math.sqrt(dvx * dvx + dvy * dvy + dvz * dvz);

    // 剩余 Δv 预算决定能烧多久，避免把油用光后无法刹车
    var budget = Math.max(0, (ship.fuel / c.propT) * c.dv * NAV.maxBurn);
    var tBurn = budget > 0.01 ? Math.min(T, budget / Math.max(1e-6, dv)) : 0;

    if (dv < 0.35) { // 速度已经贴合期望：滑行，保持舰艏朝期望速度方向
      ship.throttle = 0;
      ship.desired = vWant > 0.05 ? dir : ship.heading;
      return { dv: dv, vWant: vWant, r: r };
    }
    ship.desired = { x: dvx / dv, y: dvy / dv, z: dvz / dv };
    ship.throttle = tBurn > 0 ? clamp01(dv / (a * tBurn)) : 0.05;
    return { dv: dv, vWant: vWant, r: r };
  }
  function clamp01(x) { return Math.max(0.05, Math.min(1, x)); }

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

  // 绕目标球面机动航路点：保持距离 radius，在过目标的一个平面内匀速绕行。
  // 关键约束：绕行切向速度 ω·r 必须落在该舰能力范围内。
  // 早期版本对 0.3 尺寸的小艇给出 ω=0.0073，配 5880 km 半径等于要求它
  // 以 43 km/s 侧向绕圈——永远追不上，只会持续全速加速直到烧光燃料漂走。
  function orbitWaypoint(ship, tp, radius, sim, omega) {
    var ax = ship.pos.x - tp.x, ay = ship.pos.y - tp.y, az = ship.pos.z - tp.z;
    var m = Math.sqrt(ax * ax + ay * ay + az * az) || 1;
    var ux = ax / m, uy = ay / m, uz = az / m;
    var rx = -uz, ry = 0, rz = ux;
    var rm = Math.sqrt(rx * rx + ry * ry + rz * rz);
    if (rm < 1e-3) { rx = 1; ry = 0; rz = 0; rm = 1; }
    rx /= rm; ry /= rm; rz /= rm;
    var wx = uy * rz - uz * ry, wy = uz * rx - ux * rz, wz = ux * ry - uy * rx;
    var seed = ship.id.charCodeAt(1) || 1;
    var ang = (seed % 2 ? 1 : -1) * (sim.time * omega + seed * 0.61);
    var ca = Math.cos(ang), sa = Math.sin(ang);
    return {
      x: tp.x + (ux * ca + wx * sa) * radius,
      y: tp.y + (uy * ca + wy * sa) * radius,
      z: tp.z + (uz * ca + wz * sa) * radius
    };
  }

  // 把航路点夹回作战空域内，任何机动目标都不允许落在战场之外
  function leash(p, base, R) {
    var dx = p.x - base.x, dy = p.y - base.y, dz = p.z - base.z;
    var d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d <= R || d < 1) return p;
    var k = R / d;
    return { x: base.x + dx * k, y: base.y + dy * k, z: base.z + dz * k };
  }
  function stableTarget(ship, enemies, tac) {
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
    // 无人艇的 Δv 只有 180~210 km/s，正确定位是守在基地外围的防空/突击圈，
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

    // 活动中心：无人艇锚定己方主力，其余单位锚定基地。
    // 二者的活动半径不同——无人艇的 Δv 只够在小范围内机动。
    var BOUND = CONFIG.DIRECTOR.battlefieldRadius;
    var isDrone = c.role === '无人攻击艇' || c.role === '无人辅助舰';
    var center = isDrone ? anchorOf(ship, sim, BOUND) : sim.base.pos;
    var leashR = isDrone ? Math.min(BOUND, tac.droneLeash || 28000) : BOUND;
    var dCenter = dist(ship.pos, center);

    // 0. 边界兜底：漂出活动范围的舰船一律召回。
    //    没有这一条，一次机动失误就会让舰船以几十 km/s 一路飞出取景范围，
    //    画面变成"只剩基地的空战场"。
    if (dCenter > leashR && ship.state !== '脱离战场') {
      ship.state = '战场归位';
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
      navTo(ship, home, { speedCap: cap * 1.1 });
      return;
    } else if (dCenter > leashR * 0.8 && ship.throttle > 0.5) {
      // 接近边线时不再往外加速
      ship.throttle = 0.2;
    }

    // 1. 燃料告急 / 补给艇主动靠泊
    if (c.canTransfer) {
      var needy = null, best = Infinity;
      sim.ships.forEach(function (s) {
        if (!s.alive || s.side !== ship.side || s === ship || s.transferDone) return;
        var r = s.fuel / CONFIG.CLASSES[s.cls].propT;
        var d = dist(ship.pos, s.pos);
        if (r < 0.92 && d < 160000 && d < best) { best = d; needy = s; }
      });
      if (needy) {
        ship.state = '靠泊泵注'; ship.partnerId = needy.id;
        // 靠泊要先对齐相对速度，否则会以几十 km/s 冲过去再折回来
        navTo(ship, needy.pos, { speedCap: cap * 0.55, stop: best < 4200 });
        return;
      }
    } else if (fuelRatio < 0.34) {
      var tanker = null, bd = Infinity;
      sim.ships.forEach(function (s) {
        if (!s.alive || s.side !== ship.side || !CONFIG.CLASSES[s.cls].canTransfer) return;
        var d = dist(ship.pos, s.pos);
        if (s.fuel > 200 && d < bd) { bd = d; tanker = s; }
      });
      if (tanker) {
        ship.state = '待补给'; ship.partnerId = tanker.id;
        navTo(ship, tanker.pos, { speedCap: cap * 0.7, stop: bd < 5200 });
        return;
      }
    }

    // 2. 过热 / 工质耗尽：停推滑行散热，同时收敛回活动中心，避免在远处绕大圈回不来
    //    玩家明确下达撤退令时跳过散热分支，否则"受令撤退"会被"散热"覆盖，指令等于没生效。
    if (ship.heat > 84 && order !== 'WITHDRAW') {
      ship.state = ship.coolant <= 0.01 ? '工质耗尽 · 冷漂' : '散热';
      var coolR = isDrone ? 9000 : 24000;
      var coolWp = leashTo(orbitWaypoint(ship, center, coolR, sim, orbitOmega(ship, c, coolR, cap * 0.4)), center, leashR);
      navTo(ship, coolWp, { speedCap: cap * 0.3 });
      return;
    }

    // 3. 战损撤退：脱离点必须固定。若写成"当前位置+远离方向×距离"，
    //    目标点会随舰船前进而前移，变成永远追不到的移动点，舰船只会一路加速漂出战场。
    if (hullRatio < tac.retreatHull || ship.nozzleHp <= 0 || order === 'WITHDRAW') {
      ship.state = order === 'WITHDRAW' && hullRatio >= tac.retreatHull ? '受令撤退' : '脱离战场';
      if (ship.nozzleHp <= 0) { ship.throttle = 0; ship.desired = ship.heading; return; }
      if (!ship.retreatPoint) {
        var awayDir = away(ship.pos, sim.base.pos);
        ship.retreatPoint = leashTo({
          x: sim.base.pos.x + awayDir.x * 90000,
          y: sim.base.pos.y + awayDir.y * 90000,
          z: sim.base.pos.z + awayDir.z * 90000
        }, sim.base.pos, BOUND * 0.9);
        ship.retreatAt = sim.time;
      }
      // 撤到边线后原地待命，不再继续往外跑
      var far = dist(ship.pos, ship.retreatPoint) < 9000 || sim.time - ship.retreatAt > 1800;
      navTo(ship, ship.retreatPoint, { speedCap: cap * 1.05, stop: far });
      return;
    }

    // 4. 感知到敌人：锁定后保持稳定，按武器射程分层站位
    var enemies = sim.detectedEnemies(ship);
    if (enemies.length) {
      var target = stableTarget(ship, enemies, tac);
      // 集火指令：锁定玩家指定目标（存活、敌对），覆盖 AI 的威胁排序
      if (order === 'FOCUS' && ship.orderTargetId) {
        var forced = sim.getTarget(ship.orderTargetId);
        if (forced && forced.alive && forced.side !== ship.side) target = forced;
      }
      // 停火指令：保持占位但不点火开火（近防仍自动工作）
      ship.fireIntent = order !== 'HOLDFIRE';
      var d = dist(ship.pos, target.pos);
      var hold = tac.holdRange;
      if (c.role === '主力舰') hold *= sim.director.phase >= 6 ? 0.62 : 1.05;
      if (c.role === '无人攻击艇') hold *= 0.42;
      if (c.role === '无人辅助舰') hold *= 0.16;
      // 突击=压近占位线激进接敌；据守=拉远占位线保持距离
      if (order === 'CHARGE') hold *= 0.55;
      else if (order === 'HOLD') hold *= 1.6;
      // 横向绕行角速度：按该舰巡航能力封顶，艇级快、主力舰慢
      var omega = orbitOmega(ship, c, hold, cap);
      if (d > hold * 1.25) {
        ship.state = '接近';
        navTo(ship, leashTo(target.pos, center, leashR), { speedCap: cap });
      } else if (d < hold * 0.55) {
        ship.state = '规避';
        // 脱离点要固定且落在活动范围内，否则又是追不上的移动目标
        if (!ship.evasivePoint || dist(ship.pos, ship.evasivePoint) < 7000) {
          ship.evasivePoint = leashTo(orbitWaypoint(ship, target.pos, hold * 1.05, sim, omega), center, leashR);
        }
        navTo(ship, ship.evasivePoint, { speedCap: cap * 0.95 });
      } else {
        ship.state = '交战';
        navTo(ship, leashTo(orbitWaypoint(ship, target.pos, hold, sim, omega), center, leashR),
          { speedCap: cap * 0.72 });
      }
      fireAt(ship, sim, target, d, c, tac, D);
      return;
    }

    // 5. 未发现目标：按导演相位推进
    var objective;
    if (ship.side === 'red') {
      var flank = (ship.id.charCodeAt(1) % 2 ? 1 : -1);
      var standoff = D.standoffEarly;
      if (sim.director.suppressing && !sim.director.suppressed) {
        // 压制阶段：停在炮台射程之外，用速度反馈贴着占位线，不再全速冲过头
        var holdX = sim.base.pos.x - D.suppressHoldRange;
        ship.state = '远距压制占位';
        navTo(ship, { x: holdX, y: ship.pos.y + flank * 1800, z: ship.pos.z },
          { speedCap: cap * 0.9, stop: Math.abs(holdX - ship.pos.x) < 3000 });
        return;
      } else {
        if (sim.director.phase >= 6) standoff = D.standoffLate;
        objective = {
          x: sim.base.pos.x + (tac.splitForce ? flank * standoff * 0.18 : 0),
          y: sim.base.pos.y + (tac.splitForce ? 6000 : 0),
          z: sim.base.pos.z + (tac.splitForce ? flank * standoff * 0.14 : 0)
        };
      }
    } else {
      objective = {
        x: sim.base.pos.x - 26000,
        y: sim.base.pos.y + (ship.id.charCodeAt(1) % 3 - 1) * 7000,
        z: sim.base.pos.z + (ship.id.charCodeAt(1) % 2 ? 12000 : -12000)
      };
    }
    var od = dist(ship.pos, objective);
    if (od < 2600) { ship.state = '警戒待命'; navTo(ship, objective, { speedCap: cap * 0.3, stop: true }); return; }
    ship.state = (tac.stealthApproach && !sim.director.ignited && c.stealth > 0.28) ? '静默滑行'
      : (od < 14000 ? '减速占位' : '推进');
    navTo(ship, objective, {
      speedCap: ship.state === '静默滑行' ? cap * 0.22 : cap
    });
    if (ship.state === '静默滑行') ship.stealthPhase = 'COLD';
  }

  /* 开火决策：按交战距离挑武器，避免用 LR-1 打近距、也避免远距干等 */
  function fireAt(ship, sim, target, d, c, tac, D) {
    var intensity = sim.director.strike ? 1 : sim.director.phase >= 4 ? 0.75 : 0.4;
    if (sim.rand() >= intensity) return;
    for (var i = 0; i < c.missiles.length; i++) {
      var w = c.missiles[i];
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
