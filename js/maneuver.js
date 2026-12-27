/* 战舰机动控制台（v0.38：确定性指令仲裁）
 *
 * 设计原则：
 *   1. 不使用任何随机数决定航向 / 状态；一切输出由几何、规则与有限状态确定。
 *   2. 单入口仲裁：AI 每帧只提交「意图」(state, desired, desiredSpeed, opts)，
 *      由 Maneuver.step() 统一做热滞回、驻留防抖、迁移校验与指令合成；
 *      产出的 ship.maneuver.cmd 是 FlightControl 唯一消费的权威指令。
 *   3. 拒绝即停推：状态迁移被拒时保持当前安全态、只做受限姿态调整，
 *      且 thrustAllowed=false，杜绝「校验拒绝但飞控仍点火」的失控。
 *   4. 指令朝向低通 + 每推演秒最大角变化限幅，消除期望方向 180° 瞬时翻转。
 *
 * 对外接口：
 *   Maneuver.PARAMS / RULES / TRANSITION_BLOCKS
 *   Maneuver.validate(ship, sim, nextState, desired)   （纯校验，兼容既有验收）
 *   Maneuver.plan(ship, dvDir)                         （顺推/反推喷嘴规划）
 *   Maneuver.request(ship, sim, nextState, desired, pl)（直接请求，兼容既有验收）
 *   Maneuver.step(ship, sim, intent)                   （运行时唯一仲裁入口）
 *   Maneuver.safeStateFor(ship)
 */
(function (global) {
  'use strict';

  var PARAMS = {
    coolEnterHeat: 84,          // 进入散热 / 冷漂阈值
    coolExitHeat: 62,           // 退出散热阈值（与进入阈值形成滞回）
    coolMinDwellSim: 45,        // 散热态最短驻留（推演秒）
    stateMinDwellSim: 45,       // 一般状态最短驻留（推演秒），抑制 A↔B 抖动
    pingPongWindowSim: 240,     // 近期来回切换判定窗口（推演秒）
    commandTauSim: 18,          // 指令朝向低通时间常数（推演秒）
    commandTauSpeedSim: 5,      // 指令速度低通时间常数（推演秒）：抑制加速/减速顿挫
    commandMaxStepDeg: 1.5,     // 指令朝向每推演秒最大变化（=90°/实时秒）
    rejectTurnScale: 0.6,       // 姿态调整（拒绝态）转向速率系数
    degradedTurnScale: 0.55     // 喷嘴降级时的转向速率系数
  };

  // 散热 / 失超 / 失能态：保持当前航向惯性滑行，不转向也不点火
  var FROZEN_STATES = {
    '散热': true, '工质耗尽 · 冷漂': true, '喷嘴失能 · 冷漂': true, '失超': true
  };

  function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  function len(a) { return Math.sqrt(dot(a, a)); }
  function norm(a) { var m = len(a) || 1; return { x: a.x / m, y: a.y / m, z: a.z / m }; }
  function clone(a) { return { x: a.x, y: a.y, z: a.z }; }
  function valid(a) {
    return !!a && isFinite(a.x) && isFinite(a.y) && isFinite(a.z) && len(a) > 1e-6;
  }
  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }

  /* 每个状态所需的喷嘴组与朝向约束：
     group   = fore(前对背/腹 +X 反推) / aft(后对背/腹 -X 助推) / lateral(中对左右舷 ±Z) / null(滑行)
     minAlign= 当前舰艏与目标朝向的最小点积，低于此值拒绝进入该机动状态（先姿态调整）
     axial   = forward(需顺航向) / retro(需反推减速) / any / coast */
  var RULES = {
    '推进':           { group: 'aft',     minAlign: 0.30, axial: 'forward' },
    '接近':           { group: 'aft',     minAlign: 0.30, axial: 'forward' },
    '交战':           { group: 'aft',     minAlign: 0.20, axial: 'any' },
    '规避':           { group: 'lateral', minAlign: 0.00, axial: 'any' },
    '减速占位':       { group: 'fore',    minAlign: 0.30, axial: 'retro' },
    '远距压制占位':   { group: 'fore',    minAlign: 0.25, axial: 'retro' },
    // 警戒 / 散热 / 靠泊 / 补给是停推或低速占位态，不要求反推喷嘴与速度反向
    '警戒待命':       { group: null,      minAlign: 0.00, axial: 'coast' },
    '散热':           { group: null,      minAlign: 0.00, axial: 'coast' },
    '工质耗尽 · 冷漂':{ group: null,      minAlign: 0.00, axial: 'coast' },
    '喷嘴失能 · 冷漂':{ group: null,      minAlign: 0.00, axial: 'coast' },
    '靠泊泵注':       { group: 'fore',    minAlign: 0.00, axial: 'any' },
    '待补给':         { group: 'fore',    minAlign: 0.00, axial: 'any' },
    '受令撤退':       { group: 'aft',     minAlign: 0.30, axial: 'forward' },
    '脱离战场':       { group: 'aft',     minAlign: 0.30, axial: 'forward' },
    '战场归位':       { group: 'aft',     minAlign: 0.30, axial: 'forward' },
    '静默滑行':       { group: null,      minAlign: 0.00, axial: 'coast' },
    '失超':           { group: null,      minAlign: 0.00, axial: 'safe' },
    '姿态调整':       { group: 'lateral', minAlign: 0.00, axial: 'any' }
  };

  // 不符合规则的机动状态迁移：命中即拦截，保持原安全状态
  var TRANSITION_BLOCKS = [
    {
      from: '失超', to: ['交战', '接近', '推进', '规避', '受令撤退', '脱离战场', '战场归位', '远距压制占位', '靠泊泵注'],
      code: 'OVERHEAT_LOCK', reason: '失超状态锁定：仅允许散热 / 冷漂，禁止推进类机动'
    },
    {
      from: '工质耗尽 · 冷漂', to: ['交战', '接近', '推进', '受令撤退', '远距压制占位'],
      code: 'COOLANT_LOCK', reason: '工质耗尽：仅允许冷漂等待补给，禁止推进类机动'
    },
    {
      from: '喷嘴失能 · 冷漂', to: ['交战', '接近', '推进', '规避', '受令撤退', '脱离战场', '战场归位', '远距压制占位'],
      code: 'NOZZLE_LOCK', reason: '喷嘴失能：仅允许冷漂等待修复，禁止推进类机动'
    },
    {
      from: '脱离战场', to: ['交战', '接近', '推进', '远距压制占位'],
      code: 'RETREAT_LOCK', reason: '已脱离战场：须先由指令解除撤退，禁止重新接敌'
    },
    {
      from: '受令撤退', to: ['交战', '接近', '推进', '远距压制占位'],
      code: 'ORDER_LOCK', reason: '撤退令生效中：禁止切换至接敌或推进状态'
    },
    {
      to: '静默滑行', when: function (ship, sim) { return sim.director.ignited; },
      code: 'SILENCE_EXPIRED', reason: '交战已点火暴露，禁止进入静默滑行'
    }
  ];

  function isCoastState(st) {
    var r = RULES[st];
    return !!r && !r.group;
  }

  function safeStateFor(ship) {
    if (!ship || ship.nozzleHp <= 0) return '喷嘴失能 · 冷漂';
    if (ship.heat >= 100) return '失超';
    if (ship.state && isCoastState(ship.state)) return ship.state;
    return '姿态调整';
  }

  /* 仅校验，不修改 ship。返回 { ok, code, reason, safeState, group, align, angleDeg } */
  function validate(ship, sim, nextState, desired, targetSpeed) {
    var rule = RULES[nextState];
    var safe = safeStateFor(ship);
    function reject(code, reason, extra) {
      return Object.assign({ ok: false, code: code, reason: reason, safeState: safe }, extra || {});
    }

    if (!rule) return reject('UNKNOWN_STATE', '未知机动状态：' + nextState);

    // 1. 喷嘴执行部件可用性（姿态与推力均由喷嘴提供）
    var auth = ship.attitudeAuthority != null ? ship.attitudeAuthority : 1;
    if (ship.nozzleHp <= 0 || auth <= 0.01) {
      if (isCoastState(nextState)) {
        return { ok: true, code: 'OK', reason: '喷嘴失能，仅允许滑行安全态', safeState: safe, group: null, align: 1, angleDeg: 0 };
      }
      return reject('NOZZLES_OFFLINE', '喷嘴组失能（nozzleHp=0），无法执行姿态或推力机动');
    }
    if (auth < 0.5 && rule.group) {
      if (nextState !== '姿态调整') {
        return reject('NOZZLES_DEGRADED', '喷嘴执行权限仅 ' + Math.round(auth * 100) + '%，禁止进入 ' + nextState + '，保持姿态调整');
      }
    }

    // 2. 当前朝向与目标朝向有效性
    if (!valid(ship.heading) || !valid(desired)) {
      return reject('INVALID_HEADING', '当前朝向或目标朝向非法（零向量 / NaN），拒绝机动');
    }
    var hd = norm(ship.heading), dd = norm(desired);
    // 物理对齐：主推/反推沿 ±舰艏，故以「所需 Δv 方向与 ±舰艏的对齐度」为准
    var spdT = targetSpeed != null ? targetSpeed : (ship.desiredSpeed != null ? ship.desiredSpeed : 0);
    var vv0 = valid(ship.vel) ? ship.vel : { x: 0, y: 0, z: 0 };
    var dvx = dd.x * spdT - vv0.x, dvy = dd.y * spdT - vv0.y, dvz = dd.z * spdT - vv0.z;
    var dvM = Math.sqrt(dvx * dvx + dvy * dvy + dvz * dvz);
    var align = dvM > 1e-6
      ? Math.abs(dot(hd, { x: dvx / dvM, y: dvy / dvM, z: dvz / dvM }))
      : 1;
    align = Math.max(0, Math.min(1, align));
    var angleDeg = Math.acos(align) * 180 / Math.PI;
    var info = { group: rule.group, align: +align.toFixed(4), angleDeg: +angleDeg.toFixed(1) };

    // 3. 状态迁移约束（仅在不同状态之间切换时校验）
    if (ship.state !== nextState) {
      for (var i = 0; i < TRANSITION_BLOCKS.length; i++) {
        var b = TRANSITION_BLOCKS[i];
        if (b.from && b.from !== ship.state) continue;
        if (b.to && b.to.indexOf(nextState) < 0) continue;
        if (b.when && !b.when(ship, sim)) continue;
        return reject(b.code, b.reason, info);
      }
    }

    // 4. 滑行 / 失超安全态无需推力，直接放行
    if (!rule.group) return Object.assign({ ok: true, code: 'OK', reason: '滑行安全态', safeState: safe }, info);

    // 5. 所需喷嘴组存在性（护航舰无中对左右舷喷嘴，横移降级为前后背腹对）
    var group = rule.group, minAlign = rule.minAlign;
    var counts = ship.nozzleGroups || { fore: 2, aft: 2, mid: 0 };
    if (group === 'lateral' && (!counts.mid || counts.mid < 2)) {
      group = 'aft'; minAlign = 0.30;
    }
    var groupKey = group === 'lateral' ? 'mid' : group;
    if (!counts[groupKey] || counts[groupKey] < 2) {
      return reject('NOZZLE_GROUP_MISSING', '缺少 ' + groupKey + ' 组喷嘴，无法执行 ' + nextState, info);
    }
    info.group = groupKey;

    // 6. 当前朝向与目标朝向匹配度：未转到位前禁止切换并点火
    if (align < minAlign) {
      return reject('HEADING_MISMATCH',
        '目标朝向与当前舰艏夹角 ' + angleDeg.toFixed(0) + '° 超过 ' + nextState +
        ' 允许阈值（' + Math.round(Math.acos(minAlign) * 180 / Math.PI) + '°），喷嘴先做姿态调整', info);
    }

    // 7. 反推 / 顺推喷嘴组按实际 Δv 方向选择，不再因状态名称而硬拦。
    var advisory = null;
    if (ship.speed > 2) {
      var vv = norm(ship.vel);
      var velDot = dot(vv, dd);
      if (rule.axial === 'retro' && velDot > -0.15) {
        advisory = '顺向微调（vel·Δv=' + velDot.toFixed(2) + '），改由 aft 助推组执行';
        info.group = 'aft';
      } else if (velDot < -0.15 && group === 'aft') {
        advisory = '反推制动，改由 fore 反推组执行';
        info.group = 'fore';
      }
    }

    return Object.assign({ ok: true, code: 'OK', reason: '喷嘴 ' + info.group + ' 组授权通过', safeState: safe, advisory: advisory }, info);
  }

  /* 由期望 Δv 方向规划「舰艏该朝哪」与「哪组喷嘴推力」：
     制动（Δv 与速度反向）保持顺航向 + fore 反推；推进朝 Δv + aft 助推。 */
  function plan(ship, dvDir) {
    var dd = valid(dvDir) ? norm(dvDir) : norm(ship.heading);
    var speed = ship.speed != null ? ship.speed : len(ship.vel || { x: 0, y: 0, z: 0 });
    var vv = speed > 0.1 && valid(ship.vel) ? norm(ship.vel) : null;
    var velDot = vv ? dot(vv, dd) : 1;
    if (vv && velDot < -0.15) {
      return { attitude: vv, thrustSign: -1, group: 'fore', mode: 'retro', velDot: velDot };
    }
    return { attitude: dd, thrustSign: 1, group: 'aft', mode: 'forward', velDot: velDot };
  }

  /* 直接请求接口（兼容既有单元测试与手动状态设置）。
     注意运行时请走 step()——它在拒绝时不会把状态翻到「姿态调整」造成抖动。 */
  function request(ship, sim, nextState, desired, pl) {
    var res = validate(ship, sim, nextState, desired);
    ship.maneuver = ship.maneuver || { state: ship.state, nozzleGroup: null, align: 1, slewing: false, lastReject: null };
    ship.maneuver.align = res.align != null ? res.align : ship.maneuver.align;
    ship.maneuver.requested = nextState;
    ship.maneuver.thrustSign = pl ? pl.thrustSign : 1;
    ship.maneuver.nozzleGroup = res.ok ? (pl ? pl.group : res.group) : null;
    ship.desired = valid(desired) ? norm(desired) : ship.desired;
    if (res.ok) {
      ship.state = nextState;
      ship.maneuver.state = nextState;
      ship.maneuver.slewing = false;
      ship.maneuver.lastReject = null;
    } else {
      ship.state = safeStateFor(ship);
      ship.maneuver.state = ship.state;
      ship.maneuver.slewing = true;
      ship.throttle = 0;
      ship.maneuver.lastReject = {
        code: res.code, reason: res.reason, from: ship.state, to: nextState,
        time: sim ? sim.time : 0
      };
    }
    return res;
  }

  // ---------- 以下为 v0.38 权威机动仲裁 ----------

  function ensureM(ship) {
    if (!ship.maneuver) {
      ship.maneuver = { state: ship.state || '待命', nozzleGroup: null, align: 1, slewing: false, lastReject: null };
    }
    var m = ship.maneuver;
    if (m.stateSince == null) m.stateSince = 0;
    if (m.exitAt == null) m.exitAt = {};
    if (!m.cmd) {
      m.cmd = {
        desired: clone(ship.heading || { x: 1, y: 0, z: 0 }),
        desiredSpeed: ship.speed || 0,
        thrustAllowed: false, turnRateScale: 1,
        group: null, thrustSign: 1, state: m.state, code: 'INIT'
      };
    }
    return m;
  }

  function angleBetween(a, b) { return Math.acos(clamp(dot(norm(a), norm(b)), -1, 1)); }
  function rotateToward(a, b, maxAngle) {
    var ang = angleBetween(a, b);
    if (ang < 1e-9 || maxAngle <= 0) return clone(norm(a));
    var step = Math.min(ang, maxAngle);
    var c = norm(a), d = norm(b);
    var cr = {
      x: c.y * d.z - c.z * d.y,
      y: c.z * d.x - c.x * d.z,
      z: c.x * d.y - c.y * d.x
    };
    var cl = len(cr);
    var axis = cl > 1e-7 ? { x: cr.x / cl, y: cr.y / cl, z: cr.z / cl } : { x: 0, y: 1, z: 0 };
    var co = Math.cos(step), si = Math.sin(step);
    var k = dot(axis, c) * (1 - co);
    return norm({
      x: c.x * co + (axis.y * c.z - axis.z * c.y) * si + axis.x * k,
      y: c.y * co + (axis.z * c.x - axis.x * c.z) * si + axis.y * k,
      z: c.z * co + (axis.x * c.y - axis.y * c.x) * si + axis.z * k
    });
  }

  /* 指令朝向低通：指数平滑 + 每推演秒角变化硬限幅。
     玩家指令切换（order 变化）时立即重置，保证操作响应不迟钝。 */
  function smoothDesired(ship, m, raw, sim, reset) {
    var target = norm(raw);
    var prev = valid(m.cmdDesired) ? norm(m.cmdDesired) : norm(ship.heading || target);
    if (reset) { m.cmdDesired = target; m.cmdAt = sim ? sim.time : 0; return target; }
    var now = sim ? sim.time : 0;
    var dt = clamp(now - (m.cmdAt || 0), 0, 10);
    m.cmdAt = now;
    var alpha = 1 - Math.exp(-dt / PARAMS.commandTauSim);
    var blended = rotateToward(prev, target, angleBetween(prev, target) * alpha);
    var maxStep = PARAMS.commandMaxStepDeg * Math.PI / 180 * Math.max(dt, 1e-3);
    var out = rotateToward(prev, blended, maxStep);
    m.cmdDesired = out;
    return out;
  }

  function commitState(ship, m, nextState, now) {
    if (ship.state !== nextState) {
      m.exitAt[ship.state] = now;
      m.stateSince = now;
      ship.state = nextState;
      m.state = nextState;
    }
  }

  function rejectState(ship, m, res, nextState, now) {
    m.slewing = true;
    m.lastReject = {
      code: res.code, reason: res.reason,
      from: ship.state, to: nextState, time: now
    };
  }

  /* 运行时唯一仲裁入口。intent = {
       state, desired, desiredSpeed, thrustAllowed(可选), turnRateScale(可选),
       holdRadius(可选), freeze(可选)
     } */
  function step(ship, sim, intent) {
    var m = ensureM(ship);
    var now = sim ? sim.time : 0;
    var F = global.FlightControl ? global.FlightControl.cfg() : null;
    var lim = global.FlightControl ? global.FlightControl.limitsFor(ship) : { minSpeed: 0, maxSpeed: 100 };
    var auth = ship.attitudeAuthority != null ? ship.attitudeAuthority : 1;
    var orderChanged = ship.order !== m.lastOrder;
    if (orderChanged) {
      m.lastOrder = ship.order;
      m.cmdDesired = null;
      m.exitAt = {};
      m.stateSince = now;
    }

    // 1. 外部安全态同步（sim 的失超、喷嘴失能直接写 ship.state）
    var forced = null;
    if (ship.nozzleHp <= 0 || auth <= 0.01) forced = '喷嘴失能 · 冷漂';
    else if (ship.heat >= 100) forced = '失超';
    if (forced && ship.state !== forced) commitState(ship, m, forced, now);

    // 2. 意图与热滞回：进入散热后必须降到 coolExitHeat 且满足最短驻留才允许退出
    var nextState = (intent && intent.state) || ship.state;
    var coolState = ship.coolant <= 0.01 ? '工质耗尽 · 冷漂' : '散热';
    var inCool = m.state === coolState || m.state === '失超' || m.state === '喷嘴失能 · 冷漂';
    if (now > 0 && ship.heat >= PARAMS.coolEnterHeat && nextState !== coolState &&
        ship.state !== '脱离战场' && ship.state !== '受令撤退' && !forced) {
      nextState = coolState;
    } else if (inCool && (ship.heat > PARAMS.coolExitHeat ||
               now - m.stateSince < PARAMS.coolMinDwellSim)) {
      // 退出散热必须同时满足「温度降到 exit 阈值」与「最短驻留」，避免刚降温就复燃抖动
      nextState = m.state;
    }

    var raw = (intent && valid(intent.desired)) ? norm(intent.desired) : norm(ship.heading || { x: 1, y: 0, z: 0 });
    var cmdDesired = smoothDesired(ship, m, raw, sim, orderChanged);

    // 3. 冻结态：散热 / 失超 / 失能只按当前航向惯性滑行，不点火、不转向
    var freeze = !!(intent && intent.freeze) || !!FROZEN_STATES[nextState] || !!FROZEN_STATES[ship.state];
    if (freeze) {
      cmdDesired = norm(ship.heading || { x: 1, y: 0, z: 0 });
      m.cmdDesired = cmdDesired;
    }

    // 4. 状态迁移校验（按所需 Δv 方向与 ±舰艏的对齐度）
    var vTgt = (intent && intent.desiredSpeed != null) ? intent.desiredSpeed : (ship.desiredSpeed || 0);
    var res = validate(ship, sim, nextState, cmdDesired, vTgt);
    var committed = false;
    if (!res.ok) {
      rejectState(ship, m, res, nextState, now);
    } else if (nextState !== ship.state) {
      // 防抖：若正在短时间内与刚离开的状态来回切换，保持当前态，待驻留期结束后再切
      var justLeft = m.exitAt[nextState];
      var pingPong = justLeft != null && (now - justLeft) < PARAMS.pingPongWindowSim &&
                     (now - m.stateSince) < PARAMS.stateMinDwellSim;
      if (pingPong) {
        // 防抖延迟不是安全拒绝：保留当前状态的推力权限，仅记录延迟原因
        m.deferred = {
          code: 'STATE_DWELL', reason: '状态 ' + nextState + ' 处于防抖驻留期，保持 ' + ship.state,
          from: ship.state, to: nextState, time: now
        };
      } else {
        commitState(ship, m, nextState, now);
        m.slewing = false;
        m.lastReject = null;
        committed = true;
      }
    } else {
      m.slewing = false;
      m.lastReject = null;
    }

    // 5. 指令合成：拒绝 / 滑行 / 冻结 / 失能 一律停推；转向速率按喷嘴权限受限
    var rule = RULES[ship.state] || RULES['姿态调整'];
    var noThrust = !res.ok || freeze || !rule.group || !!(intent && intent.thrustAllowed === false) ||
                   ship.fuel <= 0 || ship.nozzleHp <= 0 || ship.heat >= 88;
    var thrustSign = 1, group = res.ok ? (res.group || rule.group) : null;
    if (!noThrust) {
      // 实际推力方向按「期望速度 − 当前速度」与航向的关系决定，保持顺航向反推、不倒飞
      var v = valid(ship.vel) ? norm(ship.vel) : norm(ship.heading);
      var dv = {
        x: cmdDesired.x * (ship.desiredSpeed || lim.minSpeed) - (ship.vel ? ship.vel.x : 0),
        y: cmdDesired.y * (ship.desiredSpeed || lim.minSpeed) - (ship.vel ? ship.vel.y : 0),
        z: cmdDesired.z * (ship.desiredSpeed || lim.minSpeed) - (ship.vel ? ship.vel.z : 0)
      };
      var pl = plan(ship, dv);
      thrustSign = pl.thrustSign;
      group = pl.group;
    }
    var turnScale = !res.ok ? (res.code === 'HEADING_MISMATCH' ? 1 : PARAMS.rejectTurnScale)
      : (auth < 0.5 ? PARAMS.degradedTurnScale : 1);
    if (freeze) turnScale = 0;
    if (intent && intent.turnRateScale != null) turnScale = Math.min(turnScale, intent.turnRateScale);

    var spNow = ship.speed != null ? ship.speed : lim.minSpeed;
    var wantSpeed;
    if (noThrust) {
      wantSpeed = spNow;
    } else {
      var wantRaw = clamp(intent && intent.desiredSpeed != null ? intent.desiredSpeed : lim.minSpeed, lim.minSpeed, lim.maxSpeed);
      // 指令速度低通：抑制「急加急减」的顿挫；接近 0 时直接归零，保证悬停稳定
      if (m.cmdSpeed == null || orderChanged) { m.cmdSpeed = wantRaw; m.cmdSpeedAt = now; }
      else {
        var dtSp = clamp(now - (m.cmdSpeedAt || 0), 0, 10);
        m.cmdSpeedAt = now;
        if (wantRaw <= 0.05) m.cmdSpeed = 0;
        else m.cmdSpeed += (wantRaw - m.cmdSpeed) * (1 - Math.exp(-dtSp / Math.max(0.5, PARAMS.commandTauSpeedSim)));
      }
      wantSpeed = m.cmdSpeed;
    }

    var cmd = {
      desired: cmdDesired,
      desiredSpeed: wantSpeed,
      thrustAllowed: !noThrust,
      turnRateScale: clamp(turnScale, 0, 1),
      group: noThrust ? null : group,
      thrustSign: thrustSign,
      state: ship.state,
      code: res.ok ? 'OK' : res.code,
      committed: committed
    };
    m.cmd = cmd;
    m.align = +clamp(dot(norm(ship.heading || { x: 1, y: 0, z: 0 }), cmdDesired), -1, 1).toFixed(4);
    m.nozzleGroup = cmd.group;
    m.thrustSign = thrustSign;
    ship.desired = cmdDesired;
    ship.desiredSpeed = wantSpeed;
    // 热负荷用的推进需求也由控制台统一给出（禁止推力时严格为 0），
    // 不再由 AI 与飞控各写一次互相覆盖；飞控随后回写同口径的实际油门。
    var sp = ship.speed != null ? ship.speed : (valid(ship.vel) ? len(ship.vel) : 0);
    ship.throttle = noThrust ? 0
      : clamp(Math.abs(wantSpeed - sp) / Math.max(1e-3, lim.maxAccel || 1), 0, 1);
    return { ok: res.ok, code: cmd.code, reason: res.reason, cmd: cmd, safeState: res.safeState };
  }

  global.Maneuver = {
    PARAMS: PARAMS,
    RULES: RULES,
    TRANSITION_BLOCKS: TRANSITION_BLOCKS,
    validate: validate,
    plan: plan,
    request: request,
    step: step,
    smoothDesired: smoothDesired,
    safeStateFor: safeStateFor
  };
})(typeof window !== 'undefined' ? window : globalThis);
