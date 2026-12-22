/* 状态机：双盲指令 → 七阶段同时结算 → 下一回合；含存档与可复现随机 */
window.IB = window.IB || {};
(function (IB) {
  'use strict';

  var H = IB.hex, R = IB.rules, C = IB.CONFIG;
  var VERSION = 1;

  function nextRandom(state) {
    state.rngState = (Math.imul(state.rngState, 1664525) + 1013904223) >>> 0;
    return state.rngState / 4294967296;
  }
  function rngFor(state) { return function () { return nextRandom(state); }; }
  function pickWeighted(state, list) {
    var total = list.reduce(function (s, x) { return s + x.weight; }, 0);
    var r = nextRandom(state) * total;
    for (var i = 0; i < list.length; i++) { r -= list[i].weight; if (r <= 0) return list[i]; }
    return list[list.length - 1];
  }
  function log(state, text, kind, side) {
    var e = { turn: state.turn, side: side || 'sys', kind: kind || 'info', text: text };
    state.log.push(e);
    state.report.push(e);
    if (state.log.length > 400) state.log.splice(0, state.log.length - 400);
  }
  function stage(state, name, text) {
    log(state, '── ' + name + ' ──' + (text ? '　' + text : ''), 'phase');
  }

  /* ---------- 建局 ---------- */
  function buildUnit(def) {
    var t = IB.TEMPLATES[def.sheet];
    return {
      id: def.id, side: def.side, sheet: def.sheet, name: def.name, code: def.code || '',
      cls: t.cls, className: IB.CLASS_INFO[t.cls].name, flag: !!def.flag,
      col: def.col, row: def.row, heading: def.heading || 0,
      hull: t.hull, maxHull: t.hull, float: t.float, armor: Object.assign({}, t.armor),
      speeds: t.speeds.slice(), detect: t.detect, radar: t.radar, nightVision: t.nightVision,
      note: t.note,
      turrets: t.turrets.map(function (g) {
        return { id: g.id, name: g.name, fire: g.fire, cal: g.cal, arcs: g.arcs.slice(), ok: true };
      }),
      torp: t.torp ? Object.assign({}, t.torp, { maxAmmo: t.torp.ammo, cooldown: 0 }) : null,
      damage: { engine: 0, speedLoss: 0, bridge: false, rudder: false,
        turretDown: [], torpDown: 0, fire: false, flood: false },
      searchlight: false, steps: 0, alive: true,
      seen: { us: def.side === 'us', ij: def.side === 'ij' },
      lastSeen: { us: null, ij: null }
    };
  }
  function create(opts) {
    opts = opts || {};
    var sc = IB.useScenario(opts.scenario || 'guadalcanal');
    var state = {
      version: VERSION, scenarioId: sc.id, scenario: sc, scenarioName: sc.name,
      playerSide: opts.playerSide || 'us', aiLevel: opts.aiLevel || 'normal',
      aiSide: (opts.playerSide || 'us') === 'us' ? 'ij' : 'us',
      turn: 1, phase: 'orders', maxTurn: sc.maxTurn,
      weather: IB.WEATHER[0], rngState: (opts.seed >>> 0) || (Date.now() >>> 0),
      cp: { us: C.CP_BASE, ij: C.CP_BASE }, vp: { us: 0, ij: 0 },
      units: sc.units.map(buildUnit), torpedoes: [], illum: [], contacts: [],
      land: sc.land.slice(), islandLabel: sc.islandLabel, islandSub: sc.islandSub,
      orders: {}, vis: { us: new Set(), ij: new Set() },
      gunnery: {}, _firedAt: {}, torpSeq: 0,
      log: [], report: [], eventSeen: {},
      over: false, winner: null, reason: '', _landSet: null
    };
    R.landSet(state);
    log(state, '《' + sc.name + '》开始。玩家执 ' + IB.FACTIONS[state.playerSide].short +
      '，对手由 AI 指挥。尺度：1 格 ' + C.SCALE.hex + ' / 1 回合 ' + C.SCALE.turn + '。', 'phase');
    enterOrders(state, true);
    return state;
  }

  /* ---------- 指令阶段 ---------- */
  function defaultOrders(state, u) {
    return { speed: Math.min(2, R.speedFor(state, u)), turn: 0, fireTarget: null,
      torpDir: null, torpCount: 0, searchlight: false, dc: false };
  }
  function enterOrders(state, first) {
    if (!first) state.weather = pickWeighted(state, IB.WEATHER);
    state.phase = 'orders';
    state.cp.us = C.CP_BASE; state.cp.ij = C.CP_BASE;
    state._firedAt = {}; state.report = []; state.contacts = [];
    state.orders = {};
    R.alive(state).forEach(function (u) {
      u.searchlight = false; u.steps = 0;
      state.orders[u.id] = defaultOrders(state, u);
    });
    R.refreshVision(state);
    stage(state, 'B 指令阶段', '气象：' + state.weather.name + '（' + state.weather.desc + '）；目视基数 ' + state.weather.vis + ' 格');
    log(state, '第 ' + state.turn + ' 回合 · 速度序列取第 ' + ((state.turn - 1) % 3 + 1) +
      ' 段；双方同时下达指令，敌情：' + IB.FACTIONS[state.playerSide].short + '发现 ' +
      state.vis[state.playerSide].size + ' 个目标。', 'info');
    var ev = state.scenario.events && state.scenario.events[state.turn];
    if (ev && !state.eventSeen[state.turn]) { state.eventSeen[state.turn] = true; log(state, ev, 'event'); }
  }
  function setOrders(state, id, patch) {
    var u = R.unitBy(state, id);
    if (!u || !u.alive || state.phase !== 'orders' || state.over) return false;
    var o = state.orders[id] || defaultOrders(state, u);
    state.orders[id] = Object.assign({}, o, patch);
    // 航速不得超过本回合可用值
    state.orders[id].speed = Math.max(0, Math.min(state.orders[id].speed, R.speedFor(state, u)));
    return true;
  }
  function suggestOrders(state) {
    if (!IB.ai || !IB.ai.planFor) return 0;
    // 建议指令始终使用基础规划；AI 难度只增强对手
    var plan = IB.ai.planFor(state, state.playerSide, 'normal');
    var n = 0;
    Object.keys(plan).forEach(function (id) {
      if (setOrders(state, id, plan[id])) n++;
    });
    return n;
  }
  function addIllumination(state, side, col, row) {
    if (state.phase !== 'orders' || state.over) return { ok: false, msg: '当前不是指令阶段' };
    if (state.cp[side] < 1) return { ok: false, msg: '指挥点不足' };
    state.cp[side] -= 1;
    state.illum.push({ col: col, row: row, turns: C.ILLUM_TURNS, side: side });
    R.refreshVision(state);
    log(state, IB.FACTIONS[side].short + ' 发射照明弹：' + G.coord(col, row) +
      ' 半径 ' + C.ILLUM_RADIUS + ' 格，持续 ' + C.ILLUM_TURNS + ' 回合。', 'cmd', side);
    return { ok: true };
  }
  function coord(col, row) { return String.fromCharCode(65 + col) + '-' + (row + 1); }

  /* ---------- 伤害落账 ---------- */
  function sink(state, u, credit) {
    if (!u.alive) return;
    u.alive = false; u.hull = 0;
    state.vp[credit] += R.vpValue(u);
    log(state, '【沉没】' + u.name + '（' + u.code + '）船体格归零，' +
      IB.FACTIONS[credit].short + ' +' + R.vpValue(u) + ' VP', 'sink', credit);
  }
  function applyHit(state, t, hit, credit, rng) {
    if (!t.alive) return;
    t.hull -= hit.hull;
    if (hit.fire) t.damage.fire = true;
    switch (hit.part) {
      case 'bridge': t.damage.bridge = true; break;
      case 'rudder': t.damage.rudder = true; break;
      case 'engine': t.damage.engine = Math.min(3, t.damage.engine + 1); break;
      case 'magazine': t.damage.fire = true; break;
      case 'turret': {
        var ok = t.turrets.filter(function (g) { return g.ok; });
        if (ok.length) {
          var g = ok[Math.floor(rng() * ok.length)];
          g.ok = false; t.damage.turretDown.push(g.id);
        }
        break;
      }
      case 'torp':
        if (t.torp) { t.torp.tubes = Math.max(0, t.torp.tubes - 1); t.damage.torpDown++; }
        break;
    }
    if (t.hull <= 0) sink(state, t, credit);
  }

  /* ---------- 七阶段结算 ---------- */
  function executeTurn(state) {
    if (state.over || state.phase !== 'orders') return false;
    var rng = rngFor(state);
    var i, u, o;

    // A 增援（本版剧本无增援）
    stage(state, 'A 增援阶段', '无增援');

    // B 指令：AI 同时写指令（双盲，玩家在此之前看不到 AI 的指令）
    if (IB.ai && IB.ai.writeOrders) IB.ai.writeOrders(state);
    var aiSide = state.playerSide === 'us' ? 'ij' : 'us';
    log(state, IB.FACTIONS[state.playerSide].short + '与' + IB.FACTIONS[aiSide].short +
      '指令已封存，开始同时结算。', 'info');
    R.alive(state).forEach(function (x) {
      var ord = state.orders[x.id] || {};
      var delta = R.clamp(ord.turn || 0, -3, 3);
      x.heading = H.turnHeading(x.heading, delta);
      x.searchlight = !!ord.searchlight;
      x.steps = Math.max(0, Math.min(ord.speed || 0, R.speedFor(state, x)) -
        R.turnCost(delta) - (x.damage.rudder ? 1 : 0));
      if (delta) log(state, x.name + ' 转向 ' + (delta > 0 ? '右' : '左') + ' ' +
        (Math.abs(delta) * 60) + '°，舰艏朝 ' + H.DIR_NAME[x.heading] + '。', 'move', x.side);
      if (x.searchlight) log(state, x.name + ' 打开探照灯（自身暴露）。', 'cmd', x.side);
    });
    stage(state, 'B 指令阶段', '航向与航速已同步封存');

    // C 鱼雷发射：按指令中的绝对方向布设扇面鱼雷算子
    var launched = 0;
    var spread = [0, -1, 1, -2, 2];
    R.alive(state).forEach(function (x) {
      var ord = state.orders[x.id] || {};
      if (!ord.torpCount || !x.torp || x.torp.ammo <= 0 || ord.torpDir == null) return;
      var baseDir = ((ord.torpDir % 6) + 6) % 6;
      var n = Math.min(ord.torpCount, x.torp.tubes, x.torp.ammo);
      for (var k = 0; k < n; k++) {
        var dir = H.turnHeading(baseDir, spread[k] || 0);
        state.torpedoes.push({
          id: 'tp' + (++state.torpSeq), side: x.side, col: x.col, row: x.row, dir: dir,
          speed: x.torp.speed, range: x.torp.range, warhead: x.torp.warhead,
          from: x.name, tried: false, dead: false
        });
      }
      x.torp.ammo -= n;
      // 装填计时不因连续发射被反复重置，否则每回合开火的舰永远等不到备雷补充
      if (!x.torp.cooldown) x.torp.cooldown = x.torp.reload;
      x.lastTorpTurn = state.turn;
      launched += n;
      log(state, x.name + ' 向' + H.DIR_NAME[baseDir] + '发射 ' + n + ' 枚扇面鱼雷（余 ' +
        x.torp.ammo + ' 枚，装填 ' + x.torp.reload + ' 回合）。', 'torp', x.side);
    });
    stage(state, 'C 鱼雷发射阶段', launched ? '共布设 ' + launched + ' 枚鱼雷' : '本回合无雷击');

    // D 移动执行：舰与鱼雷逐格同步推进
    // 每个子步在「移动前 / 舰移动后 / 雷移动后 / 换位穿越」四种情形各判定一次接触，
    // 覆盖迎面相撞、追及、以及舰与雷在同一子步内交错而过的情形
    function checkTorpContact(tp) {
      if (tp.dead || tp.tried) return;
      var victim = R.alive(state).find(function (v) {
        return v.side !== tp.side && v.col === tp.col && v.row === tp.row;
      });
      if (!victim) return;
      tp.tried = true; tp.dead = true;
      if (R.torpedoContact(state, tp, victim, rng)) {
        state.contacts.push({ targetId: victim.id, warhead: tp.warhead, from: tp.from, side: tp.side });
        log(state, '【雷击接触】' + tp.from + '发射的鱼雷进入 ' + victim.name + ' 所在格。', 'torp', tp.side);
      } else {
        log(state, tp.from + '的鱼雷擦过 ' + victim.name + '，未命中。', 'torp', tp.side);
      }
    }
    var maxSteps = 1;
    R.alive(state).forEach(function (x) { maxSteps = Math.max(maxSteps, x.steps); });
    state.torpedoes.forEach(function (tp) { maxSteps = Math.max(maxSteps, tp.speed); });
    for (var s = 0; s < maxSteps; s++) {
      // ① 移动前：上回合遗留 / 本回合新布设的在航鱼雷已占据敌舰格
      state.torpedoes.forEach(checkTorpContact);

      var occ = new Set(), shipFrom = {};
      R.alive(state).forEach(function (x) {
        occ.add(H.key(x.col, x.row));
        shipFrom[x.id] = H.key(x.col, x.row);
      });
      var intents = R.alive(state).filter(function (x) { return s < x.steps; }).map(function (x) {
        return { u: x, to: H.step(x.col, x.row, x.heading) };
      });
      var claim = new Map();
      intents.forEach(function (it) {
        var k = H.key(it.to.col, it.to.row);
        claim.set(k, (claim.get(k) || 0) + 1);
      });
      intents.forEach(function (it) {
        var k = H.key(it.to.col, it.to.row);
        if (!H.inBounds(it.to.col, it.to.row) || state._landSet.has(k)) return;
        if (occ.has(k) || claim.get(k) > 1) return;   // 堵舰 / 抢格：本子步不动
        it.u.col = it.to.col; it.u.row = it.to.row;
      });
      // ② 舰移动后：舰驶入在航鱼雷所在格（含本子步不再推进的鱼雷）
      state.torpedoes.forEach(checkTorpContact);

      var torpFrom = {};
      state.torpedoes.forEach(function (tp) {
        if (tp.dead || tp.tried || s >= tp.speed) return;
        torpFrom[tp.id] = H.key(tp.col, tp.row);
        var nx = H.step(tp.col, tp.row, tp.dir);
        tp.col = nx.col; tp.row = nx.row; tp.range--;
        if (!H.inBounds(tp.col, tp.row) || state._landSet.has(H.key(tp.col, tp.row)) || tp.range <= 0) {
          tp.dead = true;
        }
      });
      // ③ 雷移动后：鱼雷驶入敌舰所在格
      state.torpedoes.forEach(checkTorpContact);
      // ④ 换位穿越：鱼雷 A→B 的同时敌舰 B→A，中途相遇
      state.torpedoes.forEach(function (tp) {
        var from = torpFrom[tp.id];
        if (!from || tp.dead || tp.tried) return;
        var to = H.key(tp.col, tp.row);
        var victim = R.alive(state).find(function (v) {
          return v.side !== tp.side && shipFrom[v.id] === to && H.key(v.col, v.row) === from;
        });
        if (!victim) return;
        tp.tried = true; tp.dead = true;
        if (R.torpedoContact(state, tp, victim, rng)) {
          state.contacts.push({ targetId: victim.id, warhead: tp.warhead, from: tp.from, side: tp.side });
          log(state, '【雷击穿越】' + tp.from + '的鱼雷与 ' + victim.name + ' 航迹交错命中。', 'torp', tp.side);
        } else {
          log(state, tp.from + '的鱼雷与 ' + victim.name + ' 交错而过，未命中。', 'torp', tp.side);
        }
      });
    }
    state.torpedoes = state.torpedoes.filter(function (tp) { return !tp.dead; });
    R.refreshVision(state);
    stage(state, 'D 移动执行阶段', '双方舰艇与 ' + state.torpedoes.length + ' 枚在航鱼雷同步推进完毕');

    // E 炮击实行：先收集全部齐射、计算完伤害，再统一落账（同时开火）
    var shots = [];
    R.alive(state).forEach(function (a) {
      var ord = state.orders[a.id] || {};
      if (!ord.fireTarget) return;
      var t = R.unitBy(state, ord.fireTarget);
      if (!t || !t.alive || t.side === a.side) return;
      if (!state.vis[a.side].has(t.id)) {
        log(state, a.name + ' 计划射击 ' + t.name + '，但结算时已失去接触。', 'gun', a.side);
        return;
      }
      var groups = R.gunGroups(state, a, t);
      if (!groups.length) {
        log(state, a.name + ' 对 ' + t.name + ' 无可用炮塔（射界或视线不足）。', 'gun', a.side);
        return;
      }
      groups.forEach(function (g) { shots.push({ a: a, t: t, g: g }); });
    });
    // 同步集火烟雾：按「本回合同时指向该目标的齐射批次」统计
    var batch = {};
    shots.forEach(function (x) { batch[x.t.id] = (batch[x.t.id] || 0) + 1; });
    state._firedAt = {};
    Object.keys(batch).forEach(function (k) { state._firedAt[k] = Math.max(0, batch[k] - 1); });

    var pending = [];
    shots.forEach(function (x) {
      var res = R.resolveSalvo(state, x.a, x.t, x.g, rng);
      var hits = [];
      for (i = 0; i < res.hits; i++) hits.push(R.resolveHit(state, x.t, x.g.cal, rng));
      pending.push({ a: x.a, t: x.t, res: res, hits: hits });
      var gg = state.gunnery[x.a.id];
      state.gunnery[x.a.id] = { target: x.t.id, turns: (gg && gg.target === x.t.id) ? gg.turns + 1 : 1 };
    });
    pending.forEach(function (p) {
      var head = p.a.name + ' → ' + p.t.name + '　' + p.res.group.cal + ' 英寸齐射（2D6 ' +
        p.res.d1 + '+' + p.res.d2 + ' ' + (p.res.drm.total >= 0 ? '+' : '') + p.res.drm.total +
        ' = ' + p.res.dr + '）';
      if (!p.hits.length) { log(state, head + '：未命中。', 'gun', p.a.side); return; }
      log(state, head + '：' + p.hits.length + ' 次命中。' +
        p.res.drm.rows.map(function (r) { return r.label + (r.v > 0 ? '+' : '') + r.v; }).join('，'), 'gun', p.a.side);
      p.hits.forEach(function (hit) {
        applyHit(state, p.t, hit, p.a.side, rng);
        log(state, '　└ ' + p.t.name + ' ' + hit.text + '（掷点 ' + hit.v + '，船体 -' +
          hit.hull + '，余 ' + Math.max(0, p.t.hull) + '/' + p.t.maxHull + '）', 'hit', p.a.side);
      });
    });
    stage(state, 'E 炮击实行阶段', shots.length ? '共 ' + shots.length + ' 组齐射同时结算' : '本回合无炮击');

    // F 雷击影响
    state.contacts.forEach(function (c) {
      var t = R.unitBy(state, c.targetId);
      if (!t || !t.alive) return;
      var fake = { warhead: c.warhead };
      var res = R.resolveTorpedoHit(state, fake, t, rng);
      t.hull -= res.hull;
      t.damage.flood = true;
      if (res.fire) t.damage.fire = true;
      t.damage.speedLoss = Math.min(3, t.damage.speedLoss + res.speedLoss);
      log(state, '【雷击结算】' + t.name + ' ' + res.text + '，船体 -' + res.hull +
        '，进水' + (res.fire ? '、起火' : '') + (res.speedLoss ? '、航速 -' + res.speedLoss : '') +
        '（余 ' + Math.max(0, t.hull) + '/' + t.maxHull + '）', 'hit', c.side);
      if (t.hull <= 0) sink(state, t, c.side);
    });
    stage(state, 'F 雷击影响阶段', state.contacts.length ? state.contacts.length + ' 枚鱼雷命中' : '无雷击命中');

    // G 灭火整备
    R.alive(state).slice().forEach(function (x) {
      var ord = state.orders[x.id] || {};
      if (ord.dc && state.cp[x.side] > 0) {
        state.cp[x.side] -= 1;
        var fixed = [];
        if (x.damage.fire) { x.damage.fire = false; fixed.push('火势扑灭'); }
        if (x.damage.flood) { x.damage.flood = false; fixed.push('进水止住'); }
        if (x.damage.turretDown.length) {
          var gid = x.damage.turretDown.pop();
          var g = x.turrets.find(function (q) { return q.id === gid; });
          if (g) { g.ok = true; fixed.push(g.name + '修复'); }
        } else if (x.damage.bridge) { x.damage.bridge = false; fixed.push('火控修复'); }
        else if (x.damage.engine > 0) { x.damage.engine--; fixed.push('机关室修复'); }
        else if (x.damage.rudder) { x.damage.rudder = false; fixed.push('舵机修复'); }
        x.damage.speedLoss = Math.max(0, x.damage.speedLoss - 1);
        log(state, x.name + ' 紧急损管：' + (fixed.length ? fixed.join('、') : '无待修损伤') + '。', 'cmd', x.side);
      }
      if (x.damage.fire) {
        x.hull -= 1;
        if (rng() < 0.45) { x.damage.fire = false; log(state, x.name + ' 火势已控制（仍 -1 船体格）。', 'dmg', x.side); }
        else log(state, x.name + ' 持续燃烧，船体 -1。', 'dmg', x.side);
      }
      if (x.damage.flood) {
        x.hull -= 1;
        if (rng() < 0.40) { x.damage.flood = false; log(state, x.name + ' 进水已止住（仍 -1 船体格）。', 'dmg', x.side); }
        else log(state, x.name + ' 持续进水，船体 -1。', 'dmg', x.side);
      }
      if (x.torp && x.torp.cooldown > 0) {
        x.torp.cooldown--;
        if (x.torp.cooldown === 0) {
          x.torp.ammo = Math.min(x.torp.maxAmmo, x.torp.ammo + Math.max(1, x.torp.tubes));
          log(state, x.name + ' 鱼雷装填完毕，备雷 ' + x.torp.ammo + ' 枚。', 'info', x.side);
        }
      }
      if (x.hull <= 0) sink(state, x, x.side === 'us' ? 'ij' : 'us');
    });
    state.illum.forEach(function (x) { x.turns--; });
    state.illum = state.illum.filter(function (x) { return x.turns > 0; });
    state.contacts = [];
    stage(state, 'G 灭火整备阶段', '结算火势、进水、损管与装填');

    // 胜负与下一回合（保留本回合实际指令，供困难 AI 做航迹预测）
    state.lastOrders = JSON.parse(JSON.stringify(state.orders));
    var v = R.checkVictory(state);
    if (v) { endGame(state, v); return true; }
    state.turn += 1;
    if (state.turn > state.maxTurn) {
      var v2 = R.checkVictory(state);
      if (v2) { endGame(state, v2); return true; }
    }
    enterOrders(state, false);
    return true;
  }

  function endGame(state, v) {
    state.over = true; state.winner = v.winner; state.reason = v.reason;
    log(state, '【战役结束】' + v.reason, 'sink');
  }

  /* ---------- 存档 ---------- */
  function serialize(state) {
    var o = Object.assign({}, state);
    o.vis = { us: Array.from(state.vis.us), ij: Array.from(state.vis.ij) };
    delete o._landSet; delete o.scenario;
    return JSON.stringify(o);
  }
  function restore(json) {
    try {
      var s = JSON.parse(json);
      if (!s || s.version !== VERSION || !s.units) return null;
      s.scenarioId = s.scenarioId || 'guadalcanal';
      s.scenario = IB.useScenario(s.scenarioId);
      s.scenarioName = s.scenarioName || s.scenario.name;
      s.vis = { us: new Set(s.vis.us || []), ij: new Set(s.vis.ij || []) };
      s.illum = s.illum || []; s.torpedoes = s.torpedoes || []; s.contacts = [];
      s.aiSide = s.aiSide || (s.playerSide === 'us' ? 'ij' : 'us');  // 旧存档兼容
      s.orders = s.orders || {}; s.gunnery = s.gunnery || {}; s._firedAt = {};
      s.report = s.report || []; s.log = s.log || []; s.eventSeen = s.eventSeen || {};
      s._landSet = null;
      R.landSet(s); R.refreshVision(s);
      return s;
    } catch (e) { return null; }
  }

  var G = {
    VERSION: VERSION, nextRandom: nextRandom, rngFor: rngFor, log: log, coord: coord,
    create: create, buildUnit: buildUnit, enterOrders: enterOrders,
    defaultOrders: defaultOrders, setOrders: setOrders, suggestOrders: suggestOrders,
    addIllumination: addIllumination, applyHit: applyHit, sink: sink,
    executeTurn: executeTurn, endGame: endGame,
    serialize: serialize, restore: restore
  };
  IB.game = G;
})(window.IB);
