/* 战舰机动控制层：以环绕式喷嘴为朝向 / 推力的核心执行部件。
 * 任何机动状态切换前都经过 validate()：校验当前朝向、目标朝向、喷嘴组可用性与
 * 状态迁移约束；不匹配或违规时阻止切换，保持安全状态，并返回明确拒绝原因。
 * 对外接口：Maneuver.RULES / Maneuver.validate(ship, sim, nextState, desired) /
 *          Maneuver.request(ship, sim, nextState, desired) /
 *          Maneuver.safeStateFor(ship) */
(function (global) {
  'use strict';

  function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  function len(a) { return Math.sqrt(dot(a, a)); }
  function norm(a) { var m = len(a) || 1; return { x: a.x / m, y: a.y / m, z: a.z / m }; }
  function valid(a) {
    return !!a && isFinite(a.x) && isFinite(a.y) && isFinite(a.z) && len(a) > 1e-6;
  }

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
    // 推进类状态被拒时退到明确的「姿态调整」安全态，避免显示「推进」却 throttle=0 的语义混乱
    if (ship.state && isCoastState(ship.state)) return ship.state;
    return '姿态调整';
  }

  /* 仅校验，不修改 ship。返回 { ok, code, reason, safeState, group, align, angleDeg } */
  function validate(ship, sim, nextState, desired) {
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
      // 喷嘴受损时仍允许最低限度的姿态调整，但禁止高要求机动
      if (nextState !== '姿态调整') {
        return reject('NOZZLES_DEGRADED', '喷嘴执行权限仅 ' + Math.round(auth * 100) + '%，禁止进入 ' + nextState + '，保持姿态调整');
      }
    }

    // 2. 当前朝向与目标朝向有效性
    if (!valid(ship.heading) || !valid(desired)) {
      return reject('INVALID_HEADING', '当前朝向或目标朝向非法（零向量 / NaN），拒绝机动');
    }
    var hd = norm(ship.heading), dd = norm(desired);
    var align = Math.max(-1, Math.min(1, dot(hd, dd)));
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
    //    AI 的「减速占位」是按距离命名的，近距离微调时 Δv 仍可能顺向；
    //    此时由 aft 助推组执行即可，只有「舰艏与目标朝向不一致」才拒绝切换。
    var advisory = null;
    if (ship.speed > 2) {
      var vv = norm(ship.vel);
      var velDot = dot(vv, dd); // <0 反推制动，>0 顺向加速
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
     - 制动（Δv 与速度反向）：舰艏保持顺航向（velocity 方向），fore 反推组沿 -heading 施力，
       不要求 180° 掉头，杜绝「倒着飞」。
     - 推进（Δv 与速度同向或静止）：舰艏朝 Δv 方向，aft 助推组沿 +heading 施力。 */
  function plan(ship, dvDir) {
    var dd = valid(dvDir) ? norm(dvDir) : norm(ship.heading);
    var speed = ship.speed != null ? ship.speed : len(ship.vel || { x: 0, y: 0, z: 0 });
    // 制动判据门槛从 2 km/s 降到 0.1 km/s：旧阈值让「接近停船」时在 2 km/s 处
    // 从「舰艏顺航向 + fore 反推」突然切到「舰艏掉头 180° + aft 推进」，
    // 每次抵达占位点/靠泊减速到 2 km/s 都会原地掉头，形成持续打转与航向翻转。
    // 只要还有 >0.1 km/s 的航速，一律保持顺航向用反推组制动；更低速已进入停推死区。
    var vv = speed > 0.1 && valid(ship.vel) ? norm(ship.vel) : null;
    var velDot = vv ? dot(vv, dd) : 1;
    if (vv && velDot < -0.15) {
      return { attitude: vv, thrustSign: -1, group: 'fore', mode: 'retro', velDot: velDot };
    }
    return { attitude: dd, thrustSign: 1, group: 'aft', mode: 'forward', velDot: velDot };
  }

  /* 校验并执行状态切换。拒绝时保持 ship.state（安全状态）、停推，仅让喷嘴继续转向目标朝向，
     并记录拒绝原因到 ship.maneuver.lastReject，供遥测 / 验证脚本读取。
     pl 为 plan() 返回的推力规划；缺省时按 +heading 推进。 */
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
      // 保持安全状态：不清空已有安全态，停推避免 "朝向不对还点火"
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

  global.Maneuver = {
    RULES: RULES,
    TRANSITION_BLOCKS: TRANSITION_BLOCKS,
    validate: validate,
    plan: plan,
    request: request,
    safeStateFor: safeStateFor
  };
})(window);
