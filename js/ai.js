/* 日军（或玩家参考用）AI：双盲阶段为整支舰队写指令 */
window.IB = window.IB || {};
(function (IB) {
  'use strict';

  var H = IB.hex, R = IB.rules, C = IB.CONFIG;

  function shortestTurn(cur, desired) {
    var d = ((desired - cur) % 6 + 6) % 6;
    return d > 3 ? d - 6 : d;
  }
  function isFlagTarget(state, side, t) {
    var ids = (state.scenario.targets || {})[side] || [];
    return ids.indexOf(t.id) >= 0;
  }
  function pickTarget(state, side, u, known, used) {
    var best = null, bs = -1e9;
    known.forEach(function (t) {
      var s = (C.VP[t.cls] || 1) * 4 - H.dist(u, t) * 1.5 +
        (isFlagTarget(state, side, t) ? 12 : 0) +
        (1 - t.hull / t.maxHull) * 10 + (t.damage.fire ? 3 : 0) -
        (used[t.id] || 0) * 4;   // 分散火力，避免全舰队挤在同一目标上吃满集火烟雾
      if (s > bs) { bs = s; best = t; }
    });
    return best;
  }
  // 鱼雷提前量：t.heading 已是上回合转向生效后的当前舰艏，不能再叠加 lastOrders.turn，
  // 否则会把目标往错误方向多推一档，扇面整体打偏。
  function leadAim(state, u, t, steps) {
    var po = (state.lastOrders || {})[t.id];
    var lead = Math.max(1, Math.min(steps, Math.round((po ? po.speed : 3) / 2) || 1));
    var p = { col: t.col, row: t.row };
    for (var i = 0; i < lead; i++) p = H.step(p.col, p.row, t.heading);
    if (!H.inBounds(p.col, p.row)) p = { col: t.col, row: t.row };
    var d = H.dirTo(u, p);
    return d < 0 ? u.heading : d;
  }
  function predict(state, t) {
    // 困难难度：按「保持当前航向 + 上回合航速」推定对手下一位置
    var po = (state.lastOrders || {})[t.id];
    if (!po) return { col: t.col, row: t.row };
    var p = { col: t.col, row: t.row };
    for (var i = 0; i < Math.min(po.speed || 0, 3); i++) p = H.step(p.col, p.row, t.heading);
    if (!H.inBounds(p.col, p.row)) return { col: t.col, row: t.row };
    return p;
  }
  function evaluateHeading(state, u, target, delta, desired) {
    var nh = H.turnHeading(u.heading, delta);
    var fake = Object.assign({}, u, { heading: nh });
    var groups = target ? R.gunGroups(state, fake, target) : [];
    var fire = groups.reduce(function (s, g) { return s + g.fire; }, 0);
    var rel = target ? H.relDir(u, target, nh) : 0;
    var broadside = (rel === 1 || rel === 2 || rel === 4 || rel === 5);
    var torpUsable = !!(u.torp && u.torp.ammo > 0);
    var score = fire * 0.6 - Math.abs(delta) * 1.5 - H.headingDiff(nh, desired) * 2;
    // 侧对目标便于雷击，但会把侧舷卖给对方主炮（T 字有利），权重不可压过火力
    if (torpUsable && broadside && target && H.dist(u, target) <= u.torp.range) score += 4;
    if (torpUsable && broadside) score += 1;
    return { delta: delta, heading: nh, score: score, fire: fire, rel: rel,
      broadside: broadside, groups: groups };
  }

  /* 为 side 生成一整套指令（不修改 state，供 AI 与「建议指令」共用） */
  function planFor(state, side, level) {
    // 困难难度只作用于 AI 对手；玩家点「建议指令」永远用基础规划，避免难度变成「双方一起变强」
    var hard = (level || state.aiLevel) === 'hard';
    var foes = R.alive(state).filter(function (u) { return u.side !== side; });
    var known = foes.filter(function (u) { return state.vis[side].has(u.id); });
    var ghosts = foes.filter(function (u) {
      var g = u.lastSeen[side];
      return g && state.turn - g.turn <= C.GHOST_TURNS;
    });
    var fallback = { col: side === 'ij' ? H.COLS - 2 : 1, row: 5 };
    var plan = {}, used = {};

    R.alive(state, side).forEach(function (u) {
      var o = Object.assign({}, IB.game.defaultOrders(state, u));
      o.speed = R.speedFor(state, u);
      var target = pickTarget(state, side, u, known, used);
      if (target) used[target.id] = (used[target.id] || 0) + 1;
      var aim = null;
      if (target) aim = hard ? predict(state, target) : { col: target.col, row: target.row };
      else if (ghosts.length) aim = ghosts[0].lastSeen[side];
      else aim = fallback;

      // 期望航向：直指目标；近距且有鱼雷时侧对目标占领雷击阵位
      var desired = H.dirTo(u, aim);
      if (desired < 0) desired = u.heading;
      if (u.torp && u.torp.ammo > 0 && target && H.dist(u, target) <= 5) {
        desired = H.turnHeading(desired, 2);
      }

      var best = null;
      for (var d = -3; d <= 3; d++) {
        var ev = evaluateHeading(state, u, target, d, desired);
        if (!best || ev.score > best.score) best = ev;
      }
      o.turn = best.delta;

      if (target && best.groups.length) o.fireTarget = target.id;

      // 鱼雷：按目标的绝对方位（含提前量）发射扇面，两回合一轮以免刷屏
      if (u.torp && u.torp.ammo > 0 && target) {
        var dist = H.dist(u, target);
        var maxR = Math.min(u.torp.range, hard ? 8 : 7);
        // 困难 AI 的「连续雷击」只对远程重雷部队（九三式）有利；
        // 美舰短程鱼雷连发只会浪费备雷，仍按两回合一轮稳步装填
        var longLance = u.torp.range >= 8 && u.torp.warhead >= 8;
        var aggressive = hard && longLance;
        var cooled = state.turn - (u.lastTorpTurn || -9) >= (aggressive ? 1 : 2);
        if (dist >= 2 && dist <= maxR && cooled) {
          o.torpDir = leadAim(state, u, target, hard ? 2 : 1);
          o.torpCount = Math.min(u.torp.tubes, aggressive ? 4 : (hard ? 3 : 2), u.torp.ammo);
        }
      }

      // 探照灯：非主力舰、有近距目标时开灯（会暴露自己）
      if (target && !u.flag && u.cls !== 'DD' && H.dist(u, target) <= 4) o.searchlight = true;
      // 损管：起火 / 进水 / 主炮损坏优先（G 阶段消耗指挥点）
      if (u.damage.fire || u.damage.flood || u.damage.turretDown.length || u.damage.bridge) o.dc = true;

      plan[u.id] = o;
    });
    return plan;
  }

  /* 双盲阶段：AI 写入自己的指令，必要时打一发照明弹 */
  function writeOrders(state) {
    var side = state.playerSide === 'us' ? 'ij' : 'us';
    var plan = planFor(state, side, state.aiLevel);
    Object.keys(plan).forEach(function (id) { IB.game.setOrders(state, id, plan[id]); });

    if (state.cp[side] >= 1 && state.vis[side].size < 2) {
      var foes = R.alive(state).filter(function (u) { return u.side !== side; });
      var vis = foes.filter(function (u) { return state.vis[side].has(u.id); });
      var ghost = foes.find(function (u) {
        var g = u.lastSeen[side];
        return g && state.turn - g.turn <= C.GHOST_TURNS;
      });
      var c = vis[0] || (ghost && ghost.lastSeen[side]) ||
        { col: side === 'ij' ? H.COLS - 4 : 3, row: 5 };
      IB.game.addIllumination(state, side, c.col, c.row);
    }
    return plan;
  }

  IB.ai = { planFor: planFor, writeOrders: writeOrders, shortestTurn: shortestTurn };
})(window.IB);
