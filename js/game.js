/* ============================================================
   game.js — 状态机、结构化指令、单回合结算、美军 AI、战报生成
   一回合七段：机动 → 索敌 → 炮战 → 雷击推进 → 美军还击 → 损管 → 时间推进
   ============================================================ */
(function (SN) {
'use strict';

const E = SN.engine;
SN.game = SN.game || {};
const G = SN.game;

function log(state, tag, text) {
  state.logs.push({ turn: state.turn, clock: fmtClock(state.clockMin), tag: tag, text: text });
  if (state.logs.length > 240) state.logs.shift();
}
function fmtClock(totalMin) {
  const h = Math.floor(totalMin / 60) % 24, m = totalMin % 60;
  return SN.pad2(h) + ':' + SN.pad2(m);
}
function aliveEnemies(state) {
  return state.enemies.filter(function (e) { return e.alive; });
}
function nearestEnemy(state, from) {
  const list = aliveEnemies(state);
  if (!list.length) return null;
  let best = list[0], bd = E.distance(from.x, from.y, best.x, best.y);
  for (let i = 1; i < list.length; i++) {
    const d = E.distance(from.x, from.y, list[i].x, list[i].y);
    if (d < bd) { bd = d; best = list[i]; }
  }
  return best;
}
function throttleSpeed(ship, throttle) {
  const base = { stop: 0, slow: Math.round(ship.maxSpeed * 0.25),
                 half: Math.round(ship.maxSpeed * 0.55), full: ship.maxSpeed }[throttle];
  if (base == null) return ship.speed;
  let s = base - (ship.speedMod || 0);
  if ((ship.flooded || 0) >= 1) s -= 4;
  return Math.max(0, s);
}
function isIlluminated(pos, state) {
  return state.illum.some(function (z) {
    return E.distance(pos.x, pos.y, z.x, z.y) <= z.r;
  });
}
function modText(mods) {
  if (!mods.length) return '无修正';
  return mods.map(function (m) { return (m.label + (m.val > 0 ? '+' : '') + m.val); }).join('、');
}

/* ---------- 战损施加 ---------- */
function applyDamage(state, ship, key, textOverride, who) {
  const def = SN.DAMAGE_TABLE[key];
  if (!def) return;
  ship.damage.push({ name: def.name, severity: def.severity,
                     text: textOverride || def.effect, turn: state.turn });
  switch (key) {
    case 'waterline': ship.flooded = (ship.flooded || 0) + 1; break;
    case 'flooding': ship.flooded = (ship.flooded || 0) + 1; break;
    case 'turretJam': ship.gunsState = 'jam'; break;
    case 'fcDamage': ship.fcPenalty = (ship.fcPenalty || 0) + 2; break;
    case 'rudderJam': ship.rudderState = 'jam'; break;
    case 'torpExplode':
      ship.torpState = 'lost'; ship.struct -= 3;
      ship.flooded = (ship.flooded || 0) + 2;
      break;
    case 'speedDrop': ship.speedMod = (ship.speedMod || 0) + 4; break;
  }
  if ((ship.flooded || 0) >= 2) ship.speedMod = Math.max(ship.speedMod || 0, 6);
  ship.struct -= def.severity;
  log(state, 'damage', '【' + def.name + '】' + (who ? who + '：' : '') +
      (textOverride || def.effect) + '。');
  if (ship.struct <= 0) {
    ship.alive = false;
    log(state, 'sys', (who ? who + '：' : '') + '结构完整度归零，' +
        (ship === state.own ? '下达弃舰命令，舰体停止机动。' : '舰体翻转沉没。'));
  }
}

/* ---------- 建局 ---------- */
G.newGame = function (shipId) {
  const spec = SN.PLAYABLE.find(function (s) { return s.id === shipId; }) || SN.PLAYABLE[0];
  const own = Object.assign({}, spec, {
    x: 0, y: 0, heading: 180,
    speed: spec.speed,
    gunsState: 'normal', torpState: 'ready', searchlightState: 'ok', rudderState: 'ok',
    flooded: 0, speedMod: 0, fcPenalty: 0, struct: spec.struct,
    maxStruct: spec.struct, damage: [], alive: true
  });
  const enemies = SN.US_SHIPS.map(function (s) {
    return Object.assign({}, s, {
      contact: 'radar', rangeReport: null, aiState: 'patrol',
      flooded: 0, speedMod: 0, fcPenalty: 0, searchlight: false,
      alive: true, damage: []
    });
  });
  // 僚舰序列：单纵阵，位于旗舰航向后方，间距 750 米
  const allies = SN.alliesFor(shipId).map(function (a) {
    const back = (own.heading + 180) % 360;
    const r = back * Math.PI / 180;
    const d = a.followOffset * 750;
    return Object.assign({}, a, {
      x: own.x + d * Math.sin(r), y: own.y + d * Math.cos(r),
      heading: own.heading, speed: Math.min(18, a.speed),
      gunsState:'normal', torpState:'ready', rudderState:'ok',
      flooded: 0, speedMod: 0, fcPenalty: 0, struct: a.struct, maxStruct: a.struct,
      damage: [], alive: true, _torpCd: 0
    });
  });
  const state = {
    seed: (Date.now() & 0x7fffffff) || 19420809,
    clockMin: 95, turn: 1, phase: 'orders', result: null, kills: 0,
    own: own, allies: allies, enemies: enemies, torps: [], illum: [], logs: [],
    orders: null, visibility: '极暗'
  };
  state._rng = E.makeRng(state.seed);
  log(state, 'sys', '第八舰队单纵阵，向萨沃岛以南摸进。夜况极暗，雷雨刚过。');
  log(state, 'ally', '僚舰就位：' + allies.map(function (a) { return a.name; }).join('、') + '，随旗舰保持单纵阵。');
  log(state, 'radar', '雷达荧光屏方位030检出多股杂波，距离约8500米。测距仪报数待确认。');
  log(state, 'sys', '战报日志启动。等待旗舰下达第一道指令。');
  return state;
};

/* ---------- 指令 ---------- */
G.defaultOrders = function (state) {
  const t = nearestEnemy(state, state.own);
  return {
    throttle: 'half', rudder: 0, formation: 'column', search: 'silent',
    fire: 'none', targetId: t ? t.id : null,
    torp: 'none', lead: 'straight',
    damageCtrl: false, evade: false
  };
};
G.issueOrders = function (state, orders) {
  state.orders = Object.assign(G.defaultOrders(state), orders || {});
};

/* ---------- 提前量建议 ---------- */
G.expectedLead = function (targetBearing, targetHeading) {
  const d = E.angleDiff(targetBearing, targetHeading);
  if (d < 35 || d > 145) return 'straight';
  const signed = ((targetHeading - targetBearing + 540) % 360) - 180;
  return signed > 0 ? 'right' : 'left';
};
const LEAD_NAME = { straight: '直航', left: '左偏', right: '右偏' };

/* ============================================================
   单回合结算
   ============================================================ */
G.resolveTurn = function (state) {
  if (state.phase === 'over') return state;
  const o = state.orders || G.defaultOrders(state);
  const own = state.own;
  const rng = state._rng;

  /* --- 段 1：机动 --- */
  const newSpeed = throttleSpeed(own, o.throttle);
  const rudder = own.rudderState === 'jam' ? 0 : o.rudder;
  const newHeading = E.turnTo(own.heading, rudder, Math.max(newSpeed, 8));
  if (o.evade) {
    // 规避运动：在舵令基础上叠加不规则之字机动
    const zig = (rng() < 0.5 ? -1 : 1) * 12;
    own.x = E.advance({ x: own.x, y: own.y }, E.normDeg(newHeading + zig), newSpeed, SN.TURN_SECONDS).x;
    own.y = E.advance({ x: own.x, y: own.y }, E.normDeg(newHeading + zig), newSpeed, SN.TURN_SECONDS).y;
    own.heading = E.normDeg(newHeading + zig);
    log(state, 'info', '规避运动：车钟' + throttleName(o.throttle) + '，' +
        (o.rudder < 0 ? '左舵' + Math.abs(o.rudder) : o.rudder > 0 ? '右舵' + o.rudder : '正舵') +
        '，叠加之字机动。');
  } else {
    const p = E.advance({ x: own.x, y: own.y }, newHeading, newSpeed, SN.TURN_SECONDS);
    own.x = p.x; own.y = p.y; own.heading = newHeading;
    log(state, 'info', '车钟' + throttleName(o.throttle) + '，' +
        (o.rudder < 0 ? '左舵' + Math.abs(o.rudder) : o.rudder > 0 ? '右舵' + o.rudder : '正舵') +
        '，航速' + newSpeed + '节，航向' + Math.round(own.heading) + '°。');
  }
  own.speed = newSpeed;
  if (own.rudderState === 'jam' && o.rudder) log(state, 'damage', '舵机卡死，舵令无效，维持原航向。');
  if (o.formation === 'crossT') log(state, 'info', '战术：丁字战法（T字头），集中舷侧火力。');
  else if (o.formation === 'circle') log(state, 'info', '战术：轮形阵，环形防御。');
  else log(state, 'info', '战术：单纵阵，旗舰领队。');
  own.searchlight = (o.search === 'light' && own.searchlightState === 'ok');
  if (o.search === 'light') log(state, 'info', own.searchlight ? '探照灯照射，敌我双方均可目视。' : '探照灯受损，无法点亮。');
  if (o.search === 'flare') {
    const z = E.polar(own.x, own.y, own.heading, 5500);
    state.illum.push({ x: z.x, y: z.y, r: 4200, turns: 3 });
    log(state, 'info', '水侦投掷照明弹，方位' + Math.round(own.heading) + '、距离5500米形成照明区。');
  }

  /* --- 段 1b：僚舰机动（单纵阵跟随旗舰） --- */
  allyMovePhase(state, o);

  /* --- 段 2：索敌 / 更新接触 --- */
  const obs = { radar: 1, searchlight: own.searchlight, nightVision: own.nightVision, _jitter: rng };
  aliveEnemies(state).forEach(function (en) {
    const dist = E.distance(own.x, own.y, en.x, en.y);
    const det = E.detect(obs, dist, en.searchlight);
    if (isIlluminated(en, state)) det.level = 'visual';
    const prev = en.contact;
    en.contact = det.level;
    en.rangeReport = det.rangeReport;
    if (prev !== 'visual' && det.level === 'visual') {
      log(state, 'visual', '目视确认：方位' + Math.round(E.bearing(own.x, own.y, en.x, en.y)) +
          '，识别为' + en.typeName + '「' + en.name + '」号。');
    } else if (prev === 'radar' && det.level === 'radar' && Math.abs((en.rangeReport||0) - dist) < dist * 0.5) {
      // 保持雷达接触，不重复刷屏
    }
  });

  /* --- 段 3：本舰炮战 --- */
  if (o.fire !== 'none') {
    let target = state.enemies.find(function (e) { return e.id === o.targetId && e.alive; });
    if (!target) target = nearestEnemy(state, own);
    if (target) {
      fireGun(state, own, target, o, false);
      state._ownFiredTurn = state.turn; // 炮口焰暴露方位（鱼雷发射不暴露）
    }
  }

  /* --- 段 4：雷击推进（先推进存量，再发射新雷） --- */
  advanceTorps(state);
  if (o.torp === 'fire') {
    if (own.torpState === 'ready') {
      let target = state.enemies.find(function (e) { return e.id === o.targetId && e.alive; });
      if (!target) target = nearestEnemy(state, own);
      if (target) {
        launchTorps(state, own, target, o.lead, 'own');
        own.torpState = 'reloading';
        log(state, 'torp', SN.TERM.type89 + '雷击齐射：' + own.torpTubes + '具发射管，' +
            '预判航向' + LEAD_NAME[o.lead] + '。隐蔽性极高，命中前敌无预警。');
      }
    } else {
      log(state, 'sys', '鱼雷状态' + (own.torpState === 'lost' ? '丧失（殉爆）' : '装填中') + '，无法齐射。');
    }
  }

  /* --- 段 4b：僚舰炮击与雷击 --- */
  allyCombatPhase(state, o);

  /* --- 段 5：美军还击 --- */
  enemyPhase(state);

  /* --- 段 6：损管 --- */
  if (o.damageCtrl) {
    if ((own.flooded || 0) > 0) {
      own.flooded -= 1;
      own.speedMod = Math.max(0, (own.speedMod || 0) - 2);
      log(state, 'info', '损管：注排水，侧舷进水减轻，航速限制放宽。');
    } else {
      log(state, 'info', '损管：注排水作业完成，无进水舱室。');
    }
  }
  // 进水持续恶化：未注排水的进水舱持续吞噬结构完整度（双方通用）
  if ((own.flooded || 0) > 0 && !o.damageCtrl) {
    own.struct -= own.flooded;
    if (own.flooded >= 2) log(state, 'damage', '进水未制止，舱室持续浸水，结构完整度下降。');
    if (own.struct <= 0 && own.alive) {
      own.alive = false; own.damage.push({ name:'弃舰', severity:3, text:'进水失控，弃舰', turn:state.turn });
      log(state, 'sys', '本舰进水失控，结构完整度归零，下达弃舰命令。');
    }
  }
  aliveEnemies(state).forEach(function (en) {
    if ((en.flooded || 0) > 0) {
      en.struct -= en.flooded;
      if (en.struct <= 0 && en.alive) {
        en.alive = false;
        en.damage.push({ name:'弃舰', severity:3, text:'进水失控沉没', turn:state.turn });
        state.kills += 1;
        log(state, 'sys', '敌舰『' + en.name + '』号进水失控，舰体沉没。');
      }
    }
  });
  // 僚舰进水恶化（友军自动损管能力较差）
  state.allies.forEach(function (a) {
    if (!a.alive) return;
    if ((a.flooded || 0) > 0) {
      if (a.flooded >= 2 && rng() < 0.5) a.flooded -= 1; // 僚舰损管注排水
      else a.struct -= a.flooded;
      if (a.struct <= 0 && a.alive) {
        a.alive = false;
        a.damage.push({ name:'弃舰', severity:3, text:'进水失控沉没', turn:state.turn });
        log(state, 'ally', '僚舰『' + a.name + '』号进水失控，舰体沉没，脱离队列。');
      }
    }
    if (a.torpState === 'reloading') {
      a._reload = (a._reload || 0) + 1;
      if (a._reload >= 3) { a.torpState = 'ready'; a._reload = 0; }
    }
  });
  // 装填计时
  if (own.torpState === 'reloading') {
    own._reload = (own._reload || 0) + 1;
    if (own._reload >= 3) { own.torpState = 'ready'; own._reload = 0;
      log(state, 'sys', '鱼雷发射管装填完毕，鱼雷待发。'); }
  }

  /* --- 段 7：时间推进 / 胜负 --- */
  state.illum.forEach(function (z) { z.turns -= 1; });
  state.illum = state.illum.filter(function (z) { return z.turns > 0; });
  state.clockMin += 1;
  state.turn += 1;
  if (!own.alive) { state.phase = 'over'; state.result = 'lose'; log(state, 'sys', '本舰丧失战斗力，推演终止。'); }
  else if (aliveEnemies(state).length === 0) { state.phase = 'over'; state.result = 'win';
    log(state, 'sys', '美军巡逻舰队全部失去战斗力，铁底湾制海权确立，推演终止。'); }
  else if (state.turn > 40) { state.phase = 'over'; state.result = state.kills >= 3 ? 'win' : 'lose';
    log(state, 'sys', '到达推演时限，按战果裁定。'); }
  return state;
};

function throttleName(t) {
  return { stop: '停车', slow: '微速', half: '半速', full: '全速' }[t] || '半速';
}

/* ---------- 本舰/僚舰/美舰炮战共用 ---------- */
function fireGun(state, shooter, target, o, isEnemy, isAlly) {
  const range = Math.round(E.distance(shooter.x, shooter.y, target.x, target.y));
  const visual = isEnemy ? (state.own.searchlight || isIlluminated(target, state) || range <= SN.VISUAL_RANGE)
                         : (target.contact === 'visual' || isIlluminated(target, state));
  let fc;
  if (isEnemy) {
    // 美军夜战夜间火控不成熟（史实：误将日军识别为友军），基础大幅削弱
    fc = shooter.radar >= 2 ? -1 : -3;
    if (state.own.searchlight) fc += 3; // 己方开灯成靶子
    if (enemyEngagedCount(state) >= 3) fc += 1; // 多舰集火协同
  } else {
    fc = shooter.fcBonus - (shooter.fcPenalty || 0);
  }
  const sol = E.fireSolution({
    rng: state._rng, fcBonus: fc, visual: visual,
    searchlight: !isEnemy && o.search === 'light', illum: isIlluminated(target, state),
    formation: isEnemy ? 'column' : o.formation,
    fireMode: isEnemy ? 'salvo' : (o.fire === 'ranging' && !isAlly ? 'ranging' : 'salvo'),
    range: range,
    ownEvasive: isEnemy ? false : (isAlly ? false : o.evade),
    targetEvasive: isEnemy ? !!(state.orders && state.orders.evade) : (target.aiState === 'evade'),
    fcDamaged: (shooter.fcPenalty || 0) > 0, targetLight: false
  });
  const side = isEnemy ? '敌军' : (isAlly ? '僚舰' : '本舰');
  const tag = isEnemy ? 'enemygun' : (isAlly ? 'allygun' : 'gun');
  const mode = isEnemy ? '齐射' : (o.fire === 'ranging' && !isAlly ? '试射' : '齐射');
  log(state, tag,
      side + '『' + shooter.name + '』' + mode +
      '：2d6=' + sol.d1 + '+' + sol.d2 + '=' + sol.sum + '；' + modText(sol.mods) +
      ' → 判定值' + sol.total + '，' +
      (sol.result === 'hit' ? '命中。' : sol.result === 'straddle' ? '夹叉（跨射），溅水柱跨越目标。' : '未命中，弹着水花偏离。'));
  if (sol.result === 'hit') {
    const pen = E.penetration({ rng: state._rng, caliber: shooter.caliber, range: range });
    log(state, tag,
        '穿甲判定：2d6=' + pen.d1 + '+' + pen.d2 + '=' + pen.sum + '；' + modText(pen.mods) +
        ' → ' + pen.total + '，' + pen.text + '。');
    applyDamage(state, target, pen.key, null, side + '炮击');
    if (!target.alive && !isEnemy) state.kills += 1;
  } else if (sol.result === 'straddle') {
    // 夹叉常伴随至近弹
    if (rngRoll(state._rng) < 0.45) applyDamage(state, target, 'nearMiss', null, side + '至近弹');
  }
}
function rngRoll(rng) { return rng(); }
function enemyEngagedCount(state) {
  return state.enemies.filter(function (e) { return e.alive && e.aiState === 'engaged'; }).length;
}

/* ---------- 僚舰机动：按旗舰阵型保持阵位 ---------- */
function allyMovePhase(state, o) {
  const own = state.own;
  state.allies.forEach(function (a) {
    if (!a.alive) return;
    // 记录速度向量供鱼雷碰撞插值
    const h = a.heading * Math.PI / 180;
    a._vx = Math.sin(h) * a.speed * SN.KNOT_MPS;
    a._vy = Math.cos(h) * a.speed * SN.KNOT_MPS;
    if (a.rudderState === 'jam') return;

    let slot;
    const back = (own.heading + 180) * Math.PI / 180;
    if (o.formation === 'circle') {
      // 轮形阵：环绕旗舰 evenly 分布
      const n = state.allies.filter(function (x) { return x.alive; }).length || 1;
      const ang = (a.followOffset / n) * Math.PI * 2;
      slot = { x: own.x + Math.sin(ang) * 900, y: own.y + Math.cos(ang) * 900 };
    } else if (o.formation === 'crossT') {
      // 丁字战法：横列于旗舰侧翼
      const side = a.followOffset % 2 ? 1 : -1;
      const rank = Math.ceil(a.followOffset / 2);
      slot = { x: own.x + Math.sin(back) * rank * 700 + Math.cos(own.heading*Math.PI/180) * side * rank * 700,
               y: own.y + Math.cos(back) * rank * 700 - Math.sin(own.heading*Math.PI/180) * side * rank * 700 };
    } else {
      // 单纵阵：旗舰航向后方依次排开
      const d = a.followOffset * 750;
      slot = { x: own.x + Math.sin(back) * d, y: own.y + Math.cos(back) * d };
    }
    const dist = E.distance(a.x, a.y, slot.x, slot.y);
    let spd = Math.min(a.speed, Math.max(12, own.speed + 2));
    if ((a.flooded || 0) >= 2) spd = Math.max(8, spd - 6);
    if (dist > 60) {
      const brg = E.bearing(a.x, a.y, slot.x, slot.y);
      const move = Math.min(dist, spd * SN.KNOT_MPS * SN.TURN_SECONDS);
      const p = E.polar(a.x, a.y, brg, move);
      a.x = p.x; a.y = p.y; a.heading = brg; a.speed = spd;
    } else {
      a.heading = own.heading; a.speed = spd;
    }
  });
}

/* ---------- 僚舰战斗：自动索敌、炮击、雷击 ---------- */
function allyCombatPhase(state, o) {
  const own = state.own;
  const exposed = own.searchlight || state._ownFiredTurn === state.turn ||
                  state.kills > 0 || aliveEnemies(state).some(function (en) {
                    return E.distance(own.x, own.y, en.x, en.y) < 6000;
                  });
  if (!exposed) return; // 敌情未暴露，全队保持雷达静默

  let fireBudget = 4;
  state.allies.forEach(function (a) {
    if (!a.alive) return;
    // 找最近敌舰
    let target = null, bd = Infinity;
    aliveEnemies(state).forEach(function (en) {
      const d = E.distance(a.x, a.y, en.x, en.y);
      if (d < bd) { bd = d; target = en; }
    });
    if (!target) return;
    const range = bd;
    // 炮击：抵近至 12000 米内，受开火预算限制
    if (range < 12000 && fireBudget > 0 && a.gunsState !== 'jam') {
      fireGun(state, a, target, o, false, true);
      fireBudget -= 1;
    }
    // 雷击：九三式，抵近 8000 米内，冷却完毕，驱逐舰/雷击型优先
    if (range < 8000 && a.torpState === 'ready' && (a._torpCd || 0) <= 0 && state._rng() < 0.5) {
      const lead = G.expectedLead(E.bearing(a.x, a.y, target.x, target.y), target.heading);
      launchTorps(state, a, target, lead, 'ally');
      a.torpState = 'reloading';
      a._torpCd = 3;
      log(state, 'allytorp', '僚舰『' + a.name + '』' + SN.TERM.type89 + '雷击齐射，' +
          a.torpTubes + '具发射管，预判航向' + LEAD_NAME[lead] + '。');
    }
    if (a._torpCd) a._torpCd -= 1;
  });
}

/* ---------- 鱼雷发射与推进 ---------- */
function launchTorps(state, shooter, target, lead, from) {
  const bearing = E.bearing(shooter.x, shooter.y, target.x, target.y);
  const offset = (lead === 'left' ? -11 : lead === 'right' ? 11 : 0);
  const h = E.normDeg(bearing + offset);
  const friendly = from === 'own' || from === 'ally';
  const n = friendly ? shooter.torpTubes : Math.min(shooter.type === 'DD' ? 4 : 2, 4);
  for (let i = 0; i < n; i++) {
    const spread = (i - (n - 1) / 2) * 1.4;
    state.torps.push({
      x: shooter.x, y: shooter.y, heading: E.normDeg(h + spread),
      speed: friendly ? SN.TORP_SPEED : 38,
      from: from, ownerId: shooter.id, life: 9,
      lead: lead, targetId: target.id
    });
  }
}
function advanceTorps(state) {
  const SUB = 7;
  const survivors = [];
  state.torps.forEach(function (t) {
    const startX = t.x, startY = t.y;
    const p = E.advance({ x: t.x, y: t.y }, t.heading, t.speed, SN.TURN_SECONDS);
    const moved = E.distance(startX, startY, p.x, p.y);
    let hitShip = null, bestD = Infinity;
    const friendly = t.from === 'own' || t.from === 'ally';
    const targets = friendly ? aliveEnemies(state) : [state.own];
    for (let s = 0; s <= SUB; s++) {
      const f = s / SUB;
      const tx = startX + (p.x - startX) * f, ty = startY + (p.y - startY) * f;
      for (let k = 0; k < targets.length; k++) {
        const tg = targets[k];
        if (!tg.alive) continue;
        // 目标在本回合内线性移动
        const vx = tg._vx || 0, vy = tg._vy || 0;
        const tgx = tg.x + vx * f * SN.TURN_SECONDS, tgy = tg.y + vy * f * SN.TURN_SECONDS;
        const d = E.distance(tx, ty, tgx, tgy);
        if (d < bestD) { bestD = d; hitShip = tg; }
      }
    }
    t.x = p.x; t.y = p.y; t.life -= 1;
    t._dist = (t._dist || 0) + moved;
    if (bestD <= 110 && hitShip) {
      // 命中解算
      const rangeAtHit = Math.round(E.distance(startX, startY, hitShip.x, hitShip.y));
      if (friendly) {
        const targetHeading = hitShip.heading;
        const tb = E.bearing(startX, startY, hitShip.x, hitShip.y);
        const expected = G.expectedLead(tb, targetHeading);
        const shooter = t.from === 'ally'
          ? state.allies.find(function (a) { return a.id === t.ownerId; })
          : state.own;
        const tBonus = shooter ? (shooter.torpBonus || 0) : 0;
        const tag = t.from === 'ally' ? 'allytorp' : 'torp';
        const who = t.from === 'ally' ? '僚舰『' + (shooter ? shooter.name : '') + '』' : '本舰';
        const sol = E.torpedoSolution({
          rng: state._rng, torpBonus: tBonus,
          leadMatch: t.lead === expected, range: rangeAtHit,
          targetEvasive: hitShip.aiState === 'evade', targetSpeed: hitShip.speed
        });
        if (sol.hit) {
          log(state, tag, who + SN.TERM.type89 + '：2d6=' + sol.d1 + '+' + sol.d2 + '=' + sol.sum +
              '；' + modText(sol.mods) + ' → 判定值' + sol.total + '，雷击命中「' + hitShip.name + '」号。');
          const heavy = state._rng() < 0.35;
          applyDamage(state, hitShip, heavy ? 'torpExplode' : 'waterline',
              heavy ? '鱼雷发射管殉爆，舰体重创' : '水线击穿，大量海水涌入', who + '九三式雷击');
          if (!hitShip.alive) state.kills += 1;
        } else if (sol.near) {
          log(state, tag, who + '九三式：判定值' + sol.total + '，至近弹擦过「' + hitShip.name + '」号舰体，航迹暴露。');
        } else {
          log(state, tag, who + '九三式：判定值' + sol.total + '，雷击未中，航迹暴露。');
        }
      } else {
        // 敌雷击本舰
        const sol = E.torpedoSolution({
          rng: state._rng, torpBonus: 0, leadMatch: true, range: rangeAtHit,
          targetEvasive: state.orders && state.orders.evade, targetSpeed: state.own.speed
        });
        if (sol.hit) {
          log(state, 'enemytorp', '敌鱼雷命中本舰：判定值' + sol.total + '。');
          applyDamage(state, state.own, state._rng() < 0.25 ? 'rudderJam' : 'waterline',
              null, '敌雷击');
        } else {
          log(state, 'enemytorp', '敌鱼雷擦过本舰舰体，航迹暴露。');
        }
      }
      return; // 命中后鱼雷消耗
    }
    if (t.life > 0 && t._dist <= SN.TORP_RANGE + 1500) survivors.push(t);
    else log(state, 'sys', (friendly ? '九三式' : '敌') + '鱼雷航程终止，航迹消失。');
  });
  state.torps = survivors;
}

/* ---------- 美军 AI ---------- */
function enemyPhase(state) {
  const own = state.own;
  const list = aliveEnemies(state);
  // 史实：美军夜战识别混乱，非所有舰能及时协同开火
  let fireBudget = 3;
  list.forEach(function (en) {
    // 记录本回合速度向量，供鱼雷碰撞插值
    const h = en.heading * Math.PI / 180;
    en._vx = Math.sin(h) * en.speed * SN.KNOT_MPS;
    en._vy = Math.cos(h) * en.speed * SN.KNOT_MPS;

    const dist = E.distance(en.x, en.y, own.x, own.y);
    const brg = E.bearing(en.x, en.y, own.x, own.y);
    // 九三式鱼雷发射隐蔽，命中前不暴露；美军靠炮口焰/探照灯/极近抵近/既成战果发现
    const muzzleFlash = state._ownFiredTurn === state.turn;
    const suspicious = own.searchlight || muzzleFlash || dist < 4500 || state.kills > 0;

    if (en.aiState === 'patrol' && suspicious) {
      en.aiState = 'alert';
      en._alertTurn = state.turn;
      log(state, 'enemyradar', '美军『' + en.name + '』号转入警戒：SG雷达捕捉不明回波，炮手进入战位。');
    }
    // 警觉后须再经一回合确认才交战；雷达性能好的舰反应更快
    if (en.aiState === 'alert' && dist < 11000 && (state.turn - (en._alertTurn || state.turn)) >= (en.radar >= 2 ? 0 : 1)) {
      en.aiState = 'engaged';
      log(state, 'enemyradar', '美军『' + en.name + '』号确认敌情，转入交战。');
    }

    // 机动决策
    let rudder = 0, spd = en.speed;
    if (en.aiState === 'engaged') {
      const diff = ((brg - en.heading + 540) % 360) - 180;
      rudder = Math.max(-25, Math.min(25, diff));
      spd = en.flooded >= 2 ? 12 : 22;
      en.heading = E.turnTo(en.heading, rudder, spd);
      const p = E.advance({ x: en.x, y: en.y }, en.heading, spd, SN.TURN_SECONDS);
      en.x = p.x; en.y = p.y; en.speed = spd;
      if (en.type === 'CA' && state._rng() < 0.18) en.searchlight = !en.searchlight;
      // 炮击：每回合仅有限舰只完成火控解算并开火（夜战指挥混乱）
      if (dist < 15000 && fireBudget > 0) {
        fireGun(state, en, own, null, true);
        fireBudget -= 1;
      }
      // 驱逐舰近距雷击
      if (en.type === 'DD' && dist < 3200 && state._rng() < 0.35 && !en._torpCd) {
        launchTorps(state, en, own, 'straight', 'enemy');
        en._torpCd = 3;
        log(state, 'enemytorp', '敌驱逐舰『' + en.name + '』号发射鱼雷，航迹暴露。');
      }
    } else if (en.aiState === 'alert') {
      const diff = ((brg - en.heading + 540) % 360) - 180;
      en.heading = E.turnTo(en.heading, Math.max(-15, Math.min(15, diff)), 18);
      const p = E.advance({ x: en.x, y: en.y }, en.heading, 18, SN.TURN_SECONDS);
      en.x = p.x; en.y = p.y; en.speed = 18;
    } else {
      const p = E.advance({ x: en.x, y: en.y }, en.heading, en.speed, SN.TURN_SECONDS);
      en.x = p.x; en.y = p.y;
    }
    if (en._torpCd) { en._torpCd -= 1; if (en._torpCd <= 0) delete en._torpCd; }
  });
}

/* ---------- 供 UI 读取的态势面板数据 ---------- */
G.snapshot = function (state) {
  const own = state.own;
  const targetId = state.orders && state.orders.targetId;
  const target = (targetId && state.enemies.find(function (e) { return e.id === targetId && e.alive; }))
                 || nearestEnemy(state, own);
  let bearingTxt = '——', distTxt = '——', statusTxt = '无接触', countTxt = '未知', rangeTxt = null;
  if (target) {
    const d = E.distance(own.x, own.y, target.x, target.y);
    bearingTxt = String(Math.round(E.bearing(own.x, own.y, target.x, target.y))).padStart(3, '0');
    distTxt = Math.round(d) + '米';
    statusTxt = target.contact === 'visual' ? '目视确认' : target.contact === 'radar' ? '雷达接触' : '模糊暗影';
    rangeTxt = target.rangeReport;
  }
  const visualCount = state.enemies.filter(function (e) { return e.alive && e.contact === 'visual'; }).length;
  const radarCount = state.enemies.filter(function (e) { return e.alive && e.contact === 'radar'; }).length;
  if (visualCount > 0) countTxt = '已目视确认 ' + visualCount + ' 艘';
  else if (radarCount > 0) countTxt = '未知（' + radarCount + ' 股回波）';
  return {
    clock: fmtClock(state.clockMin), visibility: state.visibility,
    own: own, target: target, bearingTxt: bearingTxt, distTxt: distTxt,
    statusTxt: statusTxt, countTxt: countTxt, rangeTxt: rangeTxt,
    turn: state.turn, phase: state.phase, result: state.result, kills: state.kills
  };
};

G.fmtClock = fmtClock;
G.aliveEnemies = aliveEnemies;

})(window.SN);
