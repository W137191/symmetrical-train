/* 游戏状态机：四阶段回合、行动指令、状态结算、胜负、存档 */
window.NW = window.NW || {};
(function (NW) {
  'use strict';

  var H = NW.hex, R = NW.rules, C = NW.CONFIG;
  var VERSION = 1;
  var STATUS_NAME = { fire: '起火', flood: '进水' };
  var KIND_NAME = { gun: '炮击', torp: '雷击', air: '航空攻击' };

  /* ---------- 可复现随机数（线性同余，状态可存档） ---------- */
  function nextRandom(state) {
    state.rngState = (Math.imul(state.rngState, 1664525) + 1013904223) >>> 0;
    return state.rngState / 4294967296;
  }
  function rngFor(state) { return function () { return nextRandom(state); }; }
  function pickWeighted(state, list) {
    var total = list.reduce(function (s, x) { return s + x.weight; }, 0);
    var r = nextRandom(state) * total;
    for (var i = 0; i < list.length; i++) {
      r -= list[i].weight;
      if (r <= 0) return list[i];
    }
    return list[list.length - 1];
  }

  /* ---------- 日志 ---------- */
  function log(state, text, kind, side) {
    state.log.push({
      turn: state.turn, phase: state.phase, side: side || 'sys',
      kind: kind || 'info', text: text
    });
    if (state.log.length > 240) state.log.splice(0, state.log.length - 240);
  }

  /* ---------- 建局 ---------- */
  function buildUnit(def) {
    var cls = NW.CLASSES[def.cls], F = NW.FACTIONS[def.side];
    var u = {
      id: def.id, side: def.side, name: def.name, code: def.code || '',
      cls: def.cls, className: cls.name, glyph: cls.glyph, flag: !!def.flag,
      note: def.note || '', col: def.col, row: def.row,
      hp: def.hp || cls.hp, maxHp: cls.hp, armor: cls.armor,
      fire: cls.fire, gunRange: cls.gunRange, acc: cls.acc, eva: cls.eva,
      mp: cls.mp, detect: def.detect || cls.detect, aa: cls.aa,
      torp: cls.torp, torpRange: cls.torpRange,
      ammo: cls.ammo, maxAmmo: cls.ammo,
      air: cls.air, maxAir: cls.air, airRange: cls.airRange, airPower: cls.airPower,
      asw: cls.asw, sub: cls.sub, immobile: cls.immobile,
      moved: false, fired: false, submerged: !!cls.sub, exposed: false,
      smoke: false, focus: false, status: [],
      seen: { us: def.side === 'us', ij: def.side === 'ij' },
      lastSeen: { us: null, ij: null }, alive: true
    };
    void F;
    // 剧本可对单舰做特化（如防空战列舰、受损轻母），覆盖值同时同步上限
    ['armor', 'fire', 'gunRange', 'acc', 'eva', 'mp', 'detect', 'aa',
      'torp', 'torpRange', 'airRange', 'airPower', 'asw'].forEach(function (k) {
      if (def[k] != null) u[k] = def[k];
    });
    if (def.maxHp != null) u.maxHp = def.maxHp;
    if (def.hp != null) u.hp = Math.min(def.hp, u.maxHp);
    if (def.ammo != null) { u.ammo = def.ammo; u.maxAmmo = def.ammo; }
    if (def.air != null) { u.air = def.air; u.maxAir = def.air; }
    return u;
  }

  function create(opts) {
    opts = opts || {};
    var sc = NW.useScenario(opts.scenario || 'midway');
    var vr = sc.victory || { cvRemainingToWin: 1, maxTurn: C.MAX_TURN };
    var state = {
      version: VERSION,
      scenarioId: sc.id, scenarioName: sc.name,
      events: sc.events || NW.EVENTS,
      briefHtml: sc.brief || NW.BRIEF_HTML,
      rulesNote: sc.rulesNote || '',
      victoryRule: vr, maxTurn: vr.maxTurn || C.MAX_TURN,
      islandLabel: sc.islandLabel || null, islandSub: sc.islandSub || '',
      turn: 1, phase: 'us', mode: opts.mode || 'ai',
      weather: NW.WEATHER[1], rngState: (opts.seed >>> 0) || (Date.now() >>> 0),
      cp: { us: 0, ij: 0 }, vp: { us: 0, ij: 0 },
      units: sc.units.map(buildUnit),
      land: sc.land.slice(),
      scout: { us: [], ij: [] },
      intelReveal: { us: (sc.intelReveal.us || []).slice(), ij: [] },
      vis: { us: new Set(), ij: new Set() },
      intelHint: sc.intelHint,
      log: [], eventSeen: {}, over: false, winner: null, reason: '',
      aiState: { acted: {}, pass: 0 },
      _landSet: null
    };
    log(state, '《' + sc.name + '》作战开始。美军以情报设伏，日军以精锐航空队求战。', 'phase');
    enterTurn(state, true);
    log(state, '第 1 回合 · 美军行动阶段。', 'phase');
    return state;
  }

  /* ---------- 回合与阶段 ---------- */
  function enterTurn(state, first) {
    if (!first) state.weather = pickWeighted(state, NW.WEATHER);
    if (state.turn > 1) state.intelReveal = { us: [], ij: [] }; // 首回合情报只有效一回合
    state.cp.us = C.CP_BASE + NW.FACTIONS.us.cp;
    state.cp.ij = C.CP_BASE + NW.FACTIONS.ij.cp;
    state.scout = { us: [], ij: [] };
    state.aiState = { acted: {}, pass: 0 };
    state.units.forEach(function (u) {
      u.moved = false; u.fired = false; u.smoke = false;
      u.focus = false; u.exposed = false;
    });
    R.refreshVision(state);
    log(state, '—— 第 ' + state.turn + ' 回合 · 索敌阶段 ——　气象：' + state.weather.name + '（' + state.weather.desc + '）', 'phase');
    var nUs = state.vis.us.size, nIj = state.vis.ij.size;
    log(state, '接触报告：美军发现 ' + nUs + ' 个敌目标，日军发现 ' + nIj + ' 个敌目标。指挥点 美军 ' + state.cp.us + ' / 日军 ' + state.cp.ij + '。', 'info');
    if (state.turn === 1 && state.intelReveal.us.length) {
      log(state, '【情报通报】密码破译与巡逻机确认敌方 ' + state.intelReveal.us.length +
        ' 艘航母方位，美军已完成设伏。', 'event');
    }
    var ev = state.events && state.events[state.turn];
    if (ev && !state.eventSeen[state.turn]) {
      state.eventSeen[state.turn] = true;
      log(state, ev, 'event');
    }
    state.phase = 'us';
  }

  function doRefit(state) {
    var lines = [];
    state.units.slice().forEach(function (u) {
      if (!u.alive) return;
      if (u.maxAmmo > 0 && u.ammo < u.maxAmmo) u.ammo = Math.min(u.maxAmmo, u.ammo + C.RELOAD_AMMO);
      if (u.maxAir > 0 && u.air < u.maxAir) {
        var reload = u.cls === 'BASE' ? C.RELOAD_BASE_AIR : (C.RELOAD_AIR + NW.FACTIONS[u.side].airReload);
        u.air = Math.min(u.maxAir, u.air + reload);
      }
      if (u.status.length) {
        var left = [];
        u.status.forEach(function (s) {
          var dmg = s === 'fire' ? 3 : 2;
          u.hp -= dmg;
          lines.push(u.name + ' ' + STATUS_NAME[s] + ' -' + dmg);
          if (nextRandom(state) < 0.45) lines.push(u.name + ' ' + (s === 'fire' ? '火势已控制' : '进水已止住'));
          else left.push(s);
        });
        u.status = left;
      }
      if (u.hp <= 0) sink(state, u, u.side === 'us' ? 'ij' : 'us', '战损沉没');
    });
    R.refreshVision(state);
    log(state, '—— 整备阶段 ——　补充鱼雷与预备机' + (lines.length ? '；' + lines.join('，') : '；各舰状态正常') + '。', 'phase');
  }

  function sink(state, u, creditSide, how) {
    if (!u.alive) return;
    u.alive = false; u.hp = 0;
    var v = R.vpValue(u);
    state.vp[creditSide] += v;
    log(state, '【击沉】' + u.name + '（' + u.code + '）' + (how ? ' · ' + how : '') + '　' + NW.FACTIONS[creditSide].short + ' +' + v + ' VP', 'sink', creditSide);
    R.refreshVision(state);
  }

  function endGame(state, v) {
    state.over = true; state.winner = v.winner; state.reason = v.reason;
    log(state, '【战役结束】' + v.reason, 'sink');
  }

  function checkEnd(state) {
    var v = R.checkVictory(state);
    if (v) { endGame(state, v); return true; }
    return false;
  }

  /* 推进阶段：美军行动 → 日军行动 → 整备 →（自动索敌）→ 下一回合美军行动 */
  function advance(state) {
    if (state.over) return;
    if (state.phase === 'us') {
      state.phase = 'ij';
      state.aiState = { acted: {}, pass: 0 };
      log(state, '—— 日军行动阶段 ——', 'phase');
      return;
    }
    if (state.phase === 'ij') {
      state.phase = 'refit';
      doRefit(state);
      if (checkEnd(state)) return;
      if (state.turn >= state.maxTurn) {
        state.turn = C.MAX_TURN + 1;
        checkEnd(state);
        return;
      }
      state.turn += 1;
      enterTurn(state, false);
      log(state, '第 ' + state.turn + ' 回合 · 美军行动阶段。', 'phase');
      return;
    }
    // 异常阶段（读档 / 兼容）直接回到美军行动
    state.phase = 'us';
  }

  /* ---------- 行动 ---------- */
  function ownPhase(state, u) { return !state.over && state.phase === u.side && u.alive; }
  function fail(msg) { return { ok: false, msg: msg }; }
  function ok(extra) { return Object.assign({ ok: true }, extra || {}); }

  function moveUnit(state, id, col, row) {
    var u = state.units.find(function (x) { return x.id === id; });
    if (!u || !u.alive) return fail('单位不存在');
    if (!ownPhase(state, u)) return fail('当前不是该舰的行动阶段');
    if (u.immobile) return fail('固定设施无法机动');
    if (u.moved) return fail('本回合已机动');
    var reach = R.reachable(state, u);
    var k = H.key(col, row);
    if (!reach.has(k)) return fail('目标格超出机动范围或不可通行');
    u.col = col; u.row = row; u.moved = true;
    log(state, u.name + ' 机动至 ' + coordName(col, row) + '（消耗 ' + reach.get(k) + ' 机动点）。', 'move', u.side);
    R.refreshVision(state);
    return ok();
  }

  function attack(state, id, targetId, kind) {
    var u = state.units.find(function (x) { return x.id === id; });
    var t = state.units.find(function (x) { return x.id === targetId; });
    if (!u || !u.alive || !t || !t.alive) return fail('目标无效');
    if (!ownPhase(state, u)) return fail('当前不是该舰的行动阶段');
    if (!R.canFire(state, u, kind)) return fail('该武器不可用或本回合已开火');
    var targets = R.targetsFor(state, u, kind);
    if (targets.indexOf(t) < 0) return fail('目标不在射程内、未接触或视线被阻挡');

    var res = R.resolve(state, u, t, kind, rngFor(state));
    if (kind === 'air') u.air = Math.max(0, u.air - res.airCost - res.airLoss);
    if (kind === 'torp') u.ammo = Math.max(0, u.ammo - res.ammoCost);
    u.fired = true;
    u.focus = false;
    if (u.sub) u.exposed = true;

    var extra = '';
    if (kind === 'air') extra = '（出击 ' + res.airCost + ' 架，战损 ' + res.airLoss + ' 架，余 ' + u.air + ' 架）';
    if (kind === 'torp') extra = '（余 ' + u.ammo + ' 枚鱼雷）';
    var head = u.name + ' → ' + t.name + '　' + KIND_NAME[kind] + '（命中率 ' + res.chance + '%）';
    if (res.hit) {
      t.hp -= res.dmg;
      if (res.crit && t.status.indexOf(res.status) < 0) t.status.push(res.status);
      log(state, head + '：命中，造成 ' + res.dmg + ' 点伤害' + (res.crit ? '　【暴击 · ' + STATUS_NAME[res.status] + '】' : '') + extra, kind, u.side);
      if (t.hp <= 0) sink(state, t, u.side, '被' + u.name + '击沉');
    } else {
      log(state, head + '：未命中' + extra, kind, u.side);
    }
    R.refreshVision(state);
    checkEnd(state);
    return ok({ res: res });
  }

  /* ---------- 战术指令 ---------- */
  function spendCp(state, side, cost) {
    if (state.phase !== side) return '当前不是该阵营的行动阶段';
    if (state.cp[side] < cost) return '指挥点不足';
    state.cp[side] -= cost;
    return null;
  }
  function scout(state, side, col, row) {
    var err = spendCp(state, side, 1);
    if (err) return fail(err);
    var list = H.within({ col: col, row: row }, C.SCOUT_RADIUS)
      .map(function (h) { return H.key(h.col, h.row); });
    state.scout[side] = Array.from(new Set(state.scout[side].concat(list)));
    R.refreshVision(state);
    var n = state.vis[side].size;
    log(state, NW.FACTIONS[side].short + ' 航空侦察：' + coordName(col, row) + ' 周边 ' + C.SCOUT_RADIUS + ' 格，当前接触目标 ' + n + ' 个。', 'cmd', side);
    return ok();
  }
  function damageControl(state, side, id) {
    var u = state.units.find(function (x) { return x.id === id; });
    if (!u || !u.alive || u.side !== side) return fail('请选择己方存活单位');
    if (u.hp >= u.maxHp && !u.status.length) return fail('该舰无需损管');
    var err = spendCp(state, side, 1);
    if (err) return fail(err);
    u.hp = Math.min(u.maxHp, u.hp + 10);
    var had = u.status.map(function (s) { return STATUS_NAME[s]; }).join('、');
    u.status = [];
    log(state, u.name + ' 紧急损管：耐久恢复至 ' + u.hp + '/' + u.maxHp + (had ? '，' + had + '已排除' : '') + '。', 'cmd', side);
    return ok();
  }
  function smoke(state, side, id) {
    var u = state.units.find(function (x) { return x.id === id; });
    if (!u || !u.alive || u.side !== side) return fail('请选择己方存活单位');
    if (u.smoke) return fail('该舰已处于烟幕掩护下');
    var err = spendCp(state, side, 1);
    if (err) return fail(err);
    u.smoke = true;
    log(state, u.name + ' 施放烟幕：本回合规避 +20。', 'cmd', side);
    return ok();
  }
  function focusFire(state, side, id) {
    var u = state.units.find(function (x) { return x.id === id; });
    if (!u || !u.alive || u.side !== side) return fail('请选择己方存活单位');
    if (u.fired) return fail('该舰本回合已开火');
    if (u.focus) return fail('该舰已标定集中射击');
    var err = spendCp(state, side, 1);
    if (err) return fail(err);
    u.focus = true;
    log(state, u.name + ' 集中射击标定：下一次攻击命中 +15。', 'cmd', side);
    return ok();
  }
  function toggleSubmerge(state, id) {
    var u = state.units.find(function (x) { return x.id === id; });
    if (!u || !u.alive || !u.sub) return fail('仅潜艇可改变潜航状态');
    if (!ownPhase(state, u)) return fail('当前不是该舰的行动阶段');
    u.submerged = !u.submerged;
    if (u.submerged) u.exposed = false;
    log(state, u.name + (u.submerged ? ' 下潜潜航。' : ' 上浮水面。'), 'cmd', u.side);
    R.refreshVision(state);
    return ok();
  }
  function finishUnit(state, id) {
    var u = state.units.find(function (x) { return x.id === id; });
    if (!u || !u.alive) return fail('单位不存在');
    u.moved = true; u.fired = true;
    return ok();
  }

  /* ---------- 工具 ---------- */
  function coordName(col, row) {
    return String.fromCharCode(65 + col) + '-' + (row + 1);
  }
  function serialize(state) {
    var o = Object.assign({}, state);
    o.vis = { us: Array.from(state.vis.us), ij: Array.from(state.vis.ij) };
    delete o._landSet;
    return JSON.stringify(o);
  }
  function restore(json) {
    try {
      var s = JSON.parse(json);
      if (!s || s.version !== VERSION || !s.units) return null;
      s.scenarioId = s.scenarioId || 'midway';
      var sc = NW.SCENARIOS[s.scenarioId] || NW.SCENARIOS.midway;
      NW.useScenario(s.scenarioId);
      s.scenarioName = s.scenarioName || sc.name;
      s.events = s.events || sc.events || NW.EVENTS;
      s.briefHtml = s.briefHtml || sc.brief || NW.BRIEF_HTML;
      s.rulesNote = s.rulesNote || sc.rulesNote || '';
      s.victoryRule = s.victoryRule || sc.victory || { cvRemainingToWin: 1, maxTurn: C.MAX_TURN };
      s.maxTurn = s.maxTurn || s.victoryRule.maxTurn || C.MAX_TURN;
      s.islandLabel = s.islandLabel || sc.islandLabel || null;
      s.islandSub = s.islandSub || sc.islandSub || '';
      s.intelHint = s.intelHint || sc.intelHint;
      s.eventSeen = s.eventSeen || {};
      s.vis = { us: new Set(s.vis.us || []), ij: new Set(s.vis.ij || []) };
      s._landSet = null;
      R.refreshVision(s);
      return s;
    } catch (e) { return null; }
  }
  function phaseIndex(state) {
    return { intel: 0, us: 1, ij: 2, refit: 3 }[state.phase] || 1;
  }

  NW.game = {
    VERSION: VERSION, STATUS_NAME: STATUS_NAME, KIND_NAME: KIND_NAME,
    create: create, advance: advance, log: log, sink: sink, checkEnd: checkEnd,
    moveUnit: moveUnit, attack: attack, scout: scout, damageControl: damageControl,
    smoke: smoke, focusFire: focusFire, toggleSubmerge: toggleSubmerge,
    finishUnit: finishUnit, coordName: coordName, phaseIndex: phaseIndex,
    serialize: serialize, restore: restore, rngFor: rngFor, nextRandom: nextRandom,
    ownPhase: ownPhase, fail: fail, ok: ok
  };
})(window.NW);
