/* 规则层：能见度、炮塔射界、齐射与部位损伤、鱼雷、胜负（纯计算，不改状态） */
window.IB = window.IB || {};
(function (IB) {
  'use strict';

  var H = IB.hex, C = IB.CONFIG;

  function landSet(state) {
    if (!state._landSet) state._landSet = new Set(state.land);
    return state._landSet;
  }
  function alive(state, side) {
    return state.units.filter(function (u) { return u.alive && (!side || u.side === side); });
  }
  function unitBy(state, id) {
    return state.units.find(function (u) { return u.id === id; }) || null;
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function d6(rng) { return 1 + Math.floor(rng() * 6); }

  /* ---------- 机动 ---------- */
  // 三段速度序列：第 N 回合取 (N-1)%3 段，再扣机关室与进水损伤
  function speedFor(state, u) {
    var base = u.speeds[(state.turn - 1) % 3];
    return Math.max(1, base - u.damage.engine - (u.damage.flood ? 1 : 0) - u.damage.speedLoss);
  }
  function turnCost(delta) {
    var a = Math.abs(delta);
    return a <= 1 ? 0 : (a === 2 ? 1 : 2); // 60° 免费 / 120° -1 格 / 180° -2 格
  }

  /* ---------- 索敌与夜战 ---------- */
  function detectRange(state, u) {
    var visual = state.weather.vis + u.nightVision;
    var radar = u.radar ? (5 + u.radar * 2) : 0;  // 雷达不受夜色限制
    return Math.max(visual, radar);
  }
  function illuminated(state, t) {
    return (state.illum || []).some(function (x) {
      return x.turns > 0 && H.dist(x, t) <= C.ILLUM_RADIUS;
    });
  }
  function glow(state, t) {
    var g = 0;
    if (t.damage.fire) g += 3;
    if (t.searchlight) g += 3;
    if (illuminated(state, t)) g += 3;
    return g;
  }
  function canSee(state, viewer, target) {
    if (H.dist(viewer, target) > detectRange(state, viewer) + glow(state, target)) return false;
    return !H.losBlocked(viewer, target, landSet(state));
  }
  function visibleSet(state, side) {
    var out = new Set();
    var friends = alive(state, side);
    alive(state).forEach(function (e) {
      if (e.side === side) return;
      for (var i = 0; i < friends.length; i++) {
        if (canSee(state, friends[i], e)) { out.add(e.id); break; }
      }
    });
    return out;
  }
  function refreshVision(state) {
    void landSet(state);
    ['us', 'ij'].forEach(function (side) {
      var vis = visibleSet(state, side);
      state.vis[side] = vis;
      alive(state).forEach(function (u) {
        if (u.side === side) return;
        u.seen[side] = vis.has(u.id);
        if (vis.has(u.id)) u.lastSeen[side] = { col: u.col, row: u.row, turn: state.turn };
      });
    });
  }

  /* ---------- 炮塔分组与射界 ---------- */
  // 同舰、同口径、射界允许且完好的炮塔合并为一次齐射
  function gunGroups(state, a, t) {
    var d = H.dist(a, t);
    if (d > C.GUN_RANGE || H.losBlocked(a, t, landSet(state))) return [];
    var rel = H.relDir(a, t, a.heading);
    var byCal = new Map();
    a.turrets.forEach(function (g) {
      if (!g.ok || g.arcs.indexOf(rel) < 0) return;
      var cur = byCal.get(g.cal) || { cal: g.cal, fire: 0, ids: [], dist: d, rel: rel };
      cur.fire += g.fire; cur.ids.push(g.id);
      byCal.set(g.cal, cur);
    });
    return Array.from(byCal.values());
  }

  /* ---------- 命中 DRM ---------- */
  function gunDRM(state, a, t, d) {
    var rows = [], total = 0;
    function add(v, label) { if (v) { rows.push({ v: v, label: label }); total += v; } }
    add(d <= 2 ? 2 : (d <= 4 ? 1 : (d <= 7 ? 0 : -(d - 7))), '距离 ' + d + ' 格');
    if (a.radar) add(a.radar, '雷达火控');
    var trel = H.relDir(t, a, t.heading);
    if ([1, 2, 4, 5].indexOf(trel) >= 0) add(1, 'T 字有利');
    if (t.damage.fire) add(3, '目标起火显眼');
    if (t.searchlight) add(2, '目标开探照灯');
    if (illuminated(state, t)) add(2, '照明区域');
    var ord = state.orders[t.id] || {};
    var ts = ord.speed || 0;
    if (ts >= 4) add(-1, '目标高速机动');
    if (a.nightVision) add(Math.min(2, Math.round(a.nightVision / 2)), '夜视观测');
    var smoke = (state._firedAt && state._firedAt[t.id]) || 0;
    if (smoke) add(-Math.min(3, smoke), '多舰集火烟雾');
    if (a.damage.bridge) add(-3, '本舰舰桥火控损坏');
    if (a.damage.turretDown.length) add(-Math.min(3, a.damage.turretDown.length), '本舰主炮损坏');
    if (a.damage.fire) add(-2, '本舰起火');
    var g = (state.gunnery || {})[a.id];
    if (!g || g.target !== t.id) add(-1, '首次校射');
    else add(Math.min(2, g.turns), '持续校射');
    var hasLamp = alive(state, a.side).some(function (f) {
      return f.id !== a.id && f.searchlight && H.dist(f, t) <= 3;
    });
    if (hasLamp) add(2, '友舰探照灯照射');
    add(state.weather.gunDRM, '气象 · ' + state.weather.name);
    // 困难难度的透明补偿：只给 AI 方的齐射 +1，抵消单机对战中玩家可反复微调指令的优势
    if (state.aiLevel === 'hard' && a.side === state.aiSide && C.AI_HARD_GUN_DRM) {
      add(C.AI_HARD_GUN_DRM, '困难 AI · 火控补偿');
    }
    return { total: total, rows: rows };
  }

  function resolveSalvo(state, a, t, group, rng) {
    var drm = gunDRM(state, a, t, group.dist);
    var d1 = d6(rng), d2 = d6(rng);
    var dr = d1 + d2 + drm.total;
    // 判定值 ≤4 视为脱靶；命中数随火力与判定值增长，但单组齐射最多 3 次命中。
    // 分母刻意偏大：让一次夜战能打满 8~12 个三分钟回合，而不是两三回合互秒。
    var hits = dr <= 4 ? 0 : clamp(Math.round(group.fire * dr / 100), 0, 3);
    return { d1: d1, d2: d2, dr: dr, drm: drm, hits: hits, group: group };
  }

  /* ---------- 逐命中部位判定 ---------- */
  function resolveHit(state, t, cal, rng) {
    var roll = d6(rng) + d6(rng);
    var calDRM = cal >= 14 ? 2 : (cal >= 8 ? 1 : (cal >= 5 ? 0 : -1));
    var v = clamp(roll + calDRM, 2, 12);
    var row = IB.HIT_TABLE.find(function (r) { return v >= r.lo && v <= r.hi; }) || IB.HIT_TABLE[0];
    var armor = t.armor[IB.PART_ARMOR[row.part]] || 0;
    // 穿甲阈值按口径放宽：5 英寸副炮打不穿战列舰水线，16 英寸主炮才容易穿透
    var pen = Math.floor(cal / 4);
    var threshold = 2 + Math.max(0, Math.floor((armor - pen) / 3));
    if (v < threshold) {
      return { roll: roll, v: v, part: 'hull', hull: 1, fire: false,
        text: '装甲挡下（' + IB.PART_NAME[row.part] + '），仅船体 -1' };
    }
    // 伤害按口径缩放：副炮只能擦伤重甲舰，主炮才打得穿大破 / 殉爆
    var scale = cal >= 14 ? 1 : (cal >= 8 ? 0.7 : 0.5);
    var hull = Math.max(1, Math.floor(row.hull * scale));
    return { roll: roll, v: v, part: row.part, hull: hull, fire: !!row.fire,
      text: row.text + '（' + IB.PART_NAME[row.part] + '）' };
  }

  /* ---------- 鱼雷 ---------- */
  function torpedoContact(state, torp, t, rng) {
    var ord = state.orders[t.id] || {};
    var chance = C.TORP_HIT_BASE - (ord.speed || 0) * 0.04 - (t.damage.fire ? 0 : 0);
    return rng() < clamp(chance, 0.2, 0.85);
  }
  function resolveTorpedoHit(state, torp, t, rng) {
    var v = d6(rng);
    var hull = Math.max(1, Math.round(torp.warhead / t.float) + (v >= 5 ? 1 : 0));
    return { hull: hull, speedLoss: v >= 4 ? 1 : 0, flood: true, fire: v === 6,
      text: '鱼雷命中（掷点 ' + v + '）· 装药 ' + torp.warhead + ' / 浮力 ' + t.float.toFixed(1) };
  }

  /* ---------- 胜负 ---------- */
  function vpValue(u) { return C.VP[u.cls] || 1; }
  function checkVictory(state) {
    var living = alive(state), sc = state.scenario;
    function down(ids) {
      return !!ids && ids.length > 0 && ids.every(function (id) {
        return !living.some(function (u) { return u.id === id; });
      });
    }
    var usLeft = living.filter(function (u) { return u.side === 'us'; }).length;
    var ijLeft = living.filter(function (u) { return u.side === 'ij'; }).length;
    if (down(sc.targets.us)) return { over: true, winner: 'us', reason: '敌方旗舰沉没，夜间炮击部队主力覆灭，瓜岛补给线保住了。' };
    if (down(sc.targets.ij)) return { over: true, winner: 'ij', reason: '敌方旗舰沉没，铁底湾夜战由日军掌握。' };
    if (ijLeft === 0) return { over: true, winner: 'us', reason: '敌方舰队全灭。' };
    if (usLeft === 0) return { over: true, winner: 'ij', reason: '己方舰队全灭。' };
    if (state.turn > state.maxTurn) {
      if (state.vp.us === state.vp.ij) return { over: true, winner: 'draw', reason: '第 ' + state.maxTurn + ' 回合结束，双方战果相当。' };
      return { over: true, winner: state.vp.us > state.vp.ij ? 'us' : 'ij',
        reason: '第 ' + state.maxTurn + ' 回合结束，按战果积分裁定：美军 ' + state.vp.us + ' : ' + state.vp.ij + ' 日军。' };
    }
    return null;
  }

  IB.rules = {
    landSet: landSet, alive: alive, unitBy: unitBy, clamp: clamp, d6: d6,
    speedFor: speedFor, turnCost: turnCost,
    detectRange: detectRange, illuminated: illuminated, glow: glow, canSee: canSee,
    visibleSet: visibleSet, refreshVision: refreshVision,
    gunGroups: gunGroups, gunDRM: gunDRM, resolveSalvo: resolveSalvo, resolveHit: resolveHit,
    torpedoContact: torpedoContact, resolveTorpedoHit: resolveTorpedoHit,
    vpValue: vpValue, checkVictory: checkVictory
  };
})(window.IB);
